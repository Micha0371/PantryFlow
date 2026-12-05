const fs=require('node:fs');
const path=require('node:path');
const {spawn,fork,execFileSync}=require('node:child_process');
const core=require('./core.cjs');
const locks=require('../e2e-lock.cjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function lines(dir,file) { const p=path.join(dir,file);return fs.existsSync(p)?fs.readFileSync(p,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s)):[]; }
function renderPrompt(config) {
  const task=fs.readFileSync(path.join(__dirname,core.scenarios[config.scenario].prompt),'utf8');
  const instructions=fs.readFileSync(path.join(__dirname,'instructions.md'),'utf8');
  const body=config.participant==='human' ? task.slice(task.indexOf('## Your task'))+'\nUse the disposable local account supplied by the facilitator; do not enter personal data.\n' : task;
  return `${body}\n## Controls and reporting\n${instructions}\nCommand prefix (run from pantry-flow): node scripts/usability/ui.cjs ${config.id}\nBudget: ${core.scenarios[config.scenario].budget} commands.\n`;
}
function comparison(results) {
  if(results.length<2)throw new Error('Compare at least two completed run IDs');
  const first=results[0];
  if(results.some(r=>r.status!=='completed'||!r.protocolValid||!r.verification))throw new Error('An incomplete/invalid run cannot be compared');
  if(results.some(r=>r.comparisonKey!==first.comparisonKey))throw new Error('Scenario, tool, participant or device settings differ; do not pool these runs');
  const median=values=>{const a=[...values].sort((a,b)=>a-b),mid=Math.floor(a.length/2);return a.length%2?a[mid]:(a[mid-1]+a[mid])/2;};
  const summary={};for(const key of ['commands','taps','typedCharacters','screenshots','elapsedSeconds']) { const v=results.map(r=>r.metrics[key]);summary[key]={median:median(v),min:Math.min(...v),max:Math.max(...v)}; }
  return {runs:results.map(r=>({id:r.id,apkSha256:r.apkSha256,dataChecksPassed:r.verification.dataChecksPassed,crashObserved:r.crashObserved,observerReportPresent:r.observerReportPresent,metrics:r.metrics})),summary,elapsedMeaning:'Model/participant plus harness elapsed time; not a human performance benchmark. Different APKs are identified per run, not averaged into a performance grade.'};
}
async function start(scenario,id,options) {
  if(!core.scenarios[scenario])throw new Error('Choose a scenario A–K');
  const allowed=new Set(['--serial','--participant','--observer']);if(options.length%2||options.some((v,i)=>i%2===0&&!allowed.has(v)))throw new Error('Options: --serial <id> --participant <ai|human> --observer <model-version-settings-label>');
  const opts=Object.fromEntries(Array.from({length:options.length/2},(_,i)=>[options[i*2],options[i*2+1]]));
  if(opts['--participant']&&!['ai','human'].includes(opts['--participant']))throw new Error('Participant is ai or human');
  const dir=core.runPath(id),base=path.dirname(dir);fs.mkdirSync(base,{recursive:true});
  if(!fs.realpathSync(base).startsWith(fs.realpathSync(path.join(core.appRoot,'.verification'))+path.sep))throw new Error('Unsafe evidence directory');
  fs.mkdirSync(dir); // Never overwrite or resume a prior run silently.
  const lock=locks.lockFile();locks.acquireRunLock(lock,process.pid,locks.isAlive,core.appRoot);
  let proxy,watch,previous={},cfg,failed,ready=false,proxyReady=false,seedStarted=false,interrupted=false;
  const onSignal=()=>{interrupted=true;};process.on('SIGINT',onSignal);process.on('SIGTERM',onSignal);const env={...process.env,PANTRY_E2E_RUNNER_PID:String(process.pid)};
  const adb=process.env.ADB||(process.platform==='win32'?path.join(process.env.LOCALAPPDATA||'','Android/Sdk/platform-tools/adb.exe'):'adb');
  const run=(exe,args,timeout=30000)=>execFileSync(exe,args,{cwd:core.appRoot,env,timeout,stdio:['ignore','pipe','pipe'],encoding:'utf8'});
  const fixture=mode=>run(process.execPath,['--import','tsx',path.join(__dirname,'fixtures.ts'),mode,dir],90000);
  let serial=opts['--serial'];
  const device=(...args)=>run(adb,['-s',serial,...args]);
  const stop=async child=>{
    if(!child||child.exitCode!==null||child.signalCode!==null)return;
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{child.kill('SIGKILL');reject(new Error('Child cleanup timed out'));},5000);
      child.once('exit',()=>{clearTimeout(timer);resolve();});child.kill();
    });
  };
  try {
    if(!serial){const devices=run(adb,['devices']).split(/\r?\n/).filter(s=>/^emulator-\d+\s+device$/.test(s));if(devices.length!==1)throw new Error('Use --serial to select one running emulator');serial=devices[0].split(/\s/)[0];}
    if(!/^[a-zA-Z0-9_.:-]+$/.test(serial))throw new Error('Invalid serial');
    const installed=device('shell','pm','path',core.APP).trim().split(/\r?\n/).find(s=>s.endsWith('/base.apk'))?.replace(/^package:/,'');
    if(!installed?.startsWith('/data/app/'))throw new Error('Install the local test APK com.pantryflow.test first');
    device('pull',installed,path.join(dir,'installed.apk'));
    for(const key of ['font_scale'])previous[key]=device('shell','settings','get','system',key).trim();
    for(const key of ['window_animation_scale','transition_animation_scale','animator_duration_scale'])previous[key]=device('shell','settings','get','global',key).trim();
    const spec=core.scenarios[scenario];
    const toolFiles=['core.cjs','run.cjs','ui.cjs','fixtures.ts','oracle.cjs','instructions.md','scenarios.json',spec.prompt];
    const digest=core.hash(toolFiles.map(f=>fs.readFileSync(path.join(__dirname,f),'utf8')).join('\n'));
    cfg={id,scenario,pid:process.pid,serial,adb,participant:opts['--participant']||'ai',observer:opts['--observer']||null,previousDeviceSettings:previous,status:'preparing',protocolVersion:1,startedAt:new Date().toISOString(),
      harnessCommit:run('git',['rev-parse','HEAD']).trim(),harnessDigest:digest,apkSha256:core.hash(fs.readFileSync(path.join(dir,'installed.apk'))),apkSourceCommit:null,
      device:{sdk:device('shell','getprop','ro.build.version.sdk').trim(),model:device('shell','getprop','ro.product.model').trim(),size:device('shell','wm','size').trim(),locale:device('shell','getprop','persist.sys.locale').trim()},
      fontScale:spec.fontScale,animations:1,seed:spec.seed,budget:spec.budget};
    core.write(dir,'run.json',cfg);
    proxy=fork(path.join(__dirname,'../e2e-proxy.cjs'),{cwd:core.appRoot,env,stdio:['ignore','ignore','ignore','ipc']});
    await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Local proxy startup timed out')),10000);proxy.once('message',()=>{clearTimeout(t);resolve();});proxy.once('error',()=>{clearTimeout(t);reject(new Error('Local proxy failed'));});proxy.once('exit',()=>{clearTimeout(t);reject(new Error('Local proxy exited'));});});
    proxyReady=true;seedStarted=true;fixture('seed');if(spec.mailWatcher){fixture('mark');watch=spawn(process.execPath,['--import','tsx',path.join(__dirname,'fixtures.ts'),'watch',dir],{cwd:core.appRoot,env,stdio:'ignore'});}
    device('shell','pm','clear',core.APP);device('shell','settings','put','system','font_scale',String(spec.fontScale));
    for(const key of ['window_animation_scale','transition_animation_scale','animator_duration_scale'])device('shell','settings','put','global',key,'1');
    device('logcat','-c');device('shell','monkey','-p',core.APP,'-c','android.intent.category.LAUNCHER','1');
    cfg.status='ready';core.write(dir,'run.json',cfg);fs.writeFileSync(path.join(dir,'participant.md'),renderPrompt(cfg));ready=true;
    console.log(`Ready: ${scenario}, ${id}. Participant prompt: ${path.join(dir,'participant.md')}. Finish from another terminal: node scripts/usability/run.cjs finish ${id}`);
    const deadline=Date.now()+30*60*1000;
    while(!fs.existsSync(path.join(dir,'finish.json'))){if(interrupted)throw new Error('Run interrupted');if(Date.now()>deadline)throw new Error('Run deadline reached');if(watch&&watch.exitCode!==null)throw new Error('Mail watcher exited');await sleep(500);}
    const finish=core.read(dir,'finish.json');if(finish.abort)throw new Error('Run aborted');
    fixture('verify');
  } catch(e) {failed=e.message;} finally {
    // Cleanup attempts are independent; one failed restore never skips the others.
    try{if(proxyReady){const response=await fetch('http://127.0.0.1:54329/__test/restore',{method:'POST',signal:AbortSignal.timeout(5000)});if(!response.ok)throw new Error();}}catch{if(proxyReady)failed||='Fault cleanup failed';}
    for(const [key,value]of Object.entries(previous))try{device('shell','settings',value==='null'?'delete':'put',key==='font_scale'?'system':'global',key,...(value==='null'?[]:[value]));}catch{failed||='Device settings restore failed';}
    if(ready)try{fs.writeFileSync(path.join(dir,'device-logcat.txt'),core.sanitizeDiagnostics(device('logcat','-d','-v','threadtime')));}catch{failed||='Diagnostic capture failed';}
    try{await stop(watch);}catch{failed||='Mail watcher cleanup failed';}
    try{if(seedStarted)fixture('cleanup');}catch{failed||='Local fixture cleanup failed';}
    try{await stop(proxy);}catch{failed||='Proxy cleanup failed';}
    if(cfg){
      const actions=lines(dir,'actions.jsonl'),events=lines(dir,'harness.jsonl');
      const valid=(cfg.participant==='human'||!!cfg.observer)&&!fs.existsSync(path.join(dir,'mail-harness-error.json'))&&!events.some(e=>e.event==='command-error-after-action')&&(!core.scenarios[scenario].faultSchedule||['fault-on','fault-off'].every(e=>events.some(x=>x.event===e)));
      let verification=fs.existsSync(path.join(dir,'verification.json'))?core.read(dir,'verification.json'):null;
      const logs=fs.existsSync(path.join(dir,'device-logcat.txt'))?fs.readFileSync(path.join(dir,'device-logcat.txt'),'utf8'):'';
      const crashObserved=/FATAL EXCEPTION[\s\S]{0,800}Process: com\.pantryflow\.test|Fatal signal[^\n]*[\s\S]{0,800}com\.pantryflow\.test/.test(logs);
      if(!logs.trim()&&ready)failed||='Empty device log';
      const metrics=core.summarize(actions),mark=actions.find(a=>a.command==='mark'&&a.detail.name==='signed-in');
      const result={id,status:failed?'incomplete':'completed',infrastructureError:failed||null,protocolValid:valid,scenario,apkSha256:cfg.apkSha256,
        comparisonKey:core.hash(JSON.stringify({scenario,digest:cfg.harnessDigest,device:cfg.device,font:cfg.fontScale,animations:1,participant:cfg.participant,observer:cfg.participant==='ai'?cfg.observer:null})),
        metrics,afterSignIn:mark?core.summarize(actions.filter(a=>a.step>mark.step)):null,verification,crashObserved,
        observerReportPresent:fs.existsSync(path.join(dir,'observer.md')),endedAt:new Date().toISOString()};
      cfg.status=result.status;core.write(dir,'run.json',cfg);core.write(dir,'result.json',result);
      console.log(JSON.stringify({id,status:result.status,protocolValid:valid,dataChecksPassed:verification?.dataChecksPassed??null,crashObserved,output:dir}));
    }
    locks.releaseRunLock(lock,process.pid);process.removeListener('SIGINT',onSignal);process.removeListener('SIGTERM',onSignal);
  }
  if(failed)throw new Error(failed);
}
async function main() {
  const [cmd,...args]=process.argv.slice(2);
  if(cmd==='list'){console.log(Object.entries(core.scenarios).map(([k,v])=>`${k}: seed=${v.seed}, font=${v.fontScale}, budget=${v.budget}`).join('\n'));return;}
  if(cmd==='start')return start(args[0],args[1],args.slice(2));
  if(cmd==='finish'||cmd==='abort') {const dir=core.runPath(args[0]);const cfg=core.read(dir,'run.json');if(cfg.status!=='ready'||!locks.isAlive(cfg.pid))throw new Error('No ready controller');core.write(dir,'finish.json',{abort:cmd==='abort'});console.log('Controller notified; read result.json after cleanup.');return;}
  if(cmd==='status'){console.log(JSON.stringify(core.read(core.runPath(args[0]),'run.json'),null,2));return;}
  if(cmd==='compare'){console.log(JSON.stringify(comparison(args.map(id=>core.read(core.runPath(id),'result.json'))),null,2));return;}
  throw new Error('Usage: run.cjs list | start <A-K> <new-id> [--serial <id>] [--participant ai|human] | finish/abort/status <id> | compare <id> <id>...');
}
module.exports={renderPrompt,comparison};
if(require.main===module)main().catch(e=>{console.error(e.message?.startsWith('Command failed')?'Usability controller command failed; inspect local run diagnostics.':e.message);process.exitCode=1;});
