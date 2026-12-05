const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {XML}=require('@expo/config-plugins');
const core=require('./core.cjs');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function execute(dir,command,args,device) {
  const cfg=core.read(dir,'run.json'),spec=core.scenarios[cfg.scenario];
  if(cfg.status!=='ready')throw new Error('This run is not ready');
  let state=fs.existsSync(path.join(dir,'state.json'))?core.read(dir,'state.json'):{step:0};
  if(state.step>=spec.budget)throw new Error('Scenario command budget reached');
  const started=Date.now();let detail={},observation,recorded=false;
  try {
  const tree=async()=>core.elements(await XML.parseXMLAsync(await device.tree()));
  if(command==='screen') {
    // Bind the image to a stable interactive layout. Failed dumps never reuse an old list.
    state.observation=null;core.write(dir,'state.json',state);
    for(let i=0;i<2;i++) {
      try {
        const before=await tree(),png=await device.screen(),after=await tree();if(!before.length||!after.length)continue;
        if(core.fingerprint(before)!==core.fingerprint(after))continue;
        const file=`screen-${String(state.step+1).padStart(3,'0')}.png`;fs.writeFileSync(path.join(dir,file),png);
        observation={fingerprint:core.fingerprint(after),elements:after,used:false,image:file,viewport:await device.size()};
        console.log('Screenshot: '+path.join(dir,file)+' (inspect it before choosing the next action)');
        after.forEach((e,n)=>console.log(`${n}: ${e.role} "${e.text}" ${e.label} ${e.enabled?'':'disabled'} @${e.x},${e.y}`));break;
      } catch { /* Retry fresh capture; no stale XML fallback. */ }
    }
    if(!observation)throw new Error('Could not capture a stable screen; retry screen. Old targets have been discarded.');
    detail={image:observation.image};
  } else {
    if(['tap','tapxy','rapid-tap'].includes(command)) {
      core.assertFresh(state,await tree());const items=state.observation.elements;
      let x,y;
      if(command==='tapxy') { [x,y]=args.map(Number);if(![x,y].every(Number.isInteger)||x<0||y<0||x>=state.observation.viewport[0]||y>=state.observation.viewport[1])throw new Error('Invalid screen coordinates'); }
      else { const e=items[Number(args[0])];if(!e||!e.enabled)throw new Error('Choose a visible enabled element');x=e.x;y=e.y; }
      if(command==='rapid-tap') {
        if(!spec.stress)throw new Error('Rapid taps belong only to the deliberate stress scenario K');
        const count=Number(args[1]),interval=Number(args[2]),burstStart=Date.now();await device.shell(core.burstScript(x,y,count,interval));detail={count,intervalMs:interval,elapsedMs:Date.now()-burstStart,deliberateStress:true};
      } else { await device.shell(`input tap ${x} ${y}`);detail={x,y}; }
    } else if(command==='type') {
      const text=args.join(' ');if(!text||text.length>300||/[^\x20-\x7e]/.test(text)||text.includes('%s'))throw new Error('Type supports 1–300 ASCII characters, excluding literal %s');
      await device.shell('input text '+core.shellQuote(text.replaceAll(' ','%s')));detail={chars:text.length};
    } else if(command==='key') {
      const code={back:4,enter:66,home:3,del:67}[args[0]];if(!code)throw new Error('Unknown key');await device.shell('input keyevent '+code);detail={key:args[0]};
    } else if(command==='wait'||command==='background') {
      const seconds=Number(args[0]),max=command==='wait'?10:120;if(!Number.isFinite(seconds)||seconds<0||seconds>max)throw new Error('Invalid wait duration');
      if(command==='background')await device.shell('input keyevent 3');await sleep(seconds*1000);
      if(command==='background')await device.shell('monkey -p '+core.APP+' -c android.intent.category.LAUNCHER 1');detail={seconds};
    } else if(command==='swipe'||command==='pull') {
      const [w,h]=await device.size();const moves={up:[.5,.7,.5,.3],down:[.5,.3,.5,.7],left:[.8,.5,.2,.5],right:[.2,.5,.8,.5],pull:[.5,.25,.5,.75]};
      const m=moves[command==='pull'?'pull':args[0]];if(!m)throw new Error('Unknown swipe');const points=m.map((v,i)=>Math.round(v*(i%2?h:w)));
      await device.shell('input swipe '+points.join(' ')+' 300');detail={direction:args[0]||'down'};
    } else if(command==='mark') {
      if(args[0]!=='signed-in')throw new Error('Unknown marker');detail={name:'signed-in'};
    } else if(command==='mail') {
      if(cfg.scenario!=='I')throw new Error('Mail is available only in scenario I');await device.mail(args[0]);detail={action:args[0]||'show'};
    } else throw new Error('Unknown UI command');
    if(state.observation&&command!=='mark')state.observation.used=true;
  }
  state.step++;if(observation)state.observation=observation;
  core.append(dir,'actions.jsonl',{step:state.step,time:Date.now(),command,detail,durationMs:Date.now()-started});
  core.write(dir,'state.json',state);recorded=true;
  if(spec.faultSchedule) {
    const f=spec.faultSchedule;
    if(state.step===f.onAfterCommand||state.step===f.offAfterCommand) {
      const on=state.step===f.onAfterCommand;
      for(const key of on?['fail-reads','fail-shopping-reads','delay-write']:['restore']) {
        const res=await fetch('http://127.0.0.1:54329/__test/'+key,{method:'POST',signal:AbortSignal.timeout(5000)});if(!res.ok)throw new Error('Fault schedule failed');
      }
      core.append(dir,'harness.jsonl',{time:Date.now(),event:on?'fault-on':'fault-off',afterCommand:state.step});
    }
  }
  return {step:state.step,command};
  } catch(error) {
    if(state.observation)state.observation.used=true;
    if(!recorded){state.step++;core.append(dir,'actions.jsonl',{step:state.step,time:Date.now(),command,outcome:'rejected',detail:{},durationMs:Date.now()-started});}
    else core.append(dir,'harness.jsonl',{time:Date.now(),event:'command-error-after-action'});
    core.write(dir,'state.json',state);throw error;
  }
}
function liveDevice(cfg,dir) {
  const adb=(args,binary=false)=>execFileSync(cfg.adb,['-s',cfg.serial,...args],{encoding:binary?undefined:'utf8',timeout:15000,stdio:['ignore','pipe','pipe']});
  return {
    tree:()=>{adb(['shell','rm','-f','/sdcard/pantryflow-usability.xml']);adb(['shell','uiautomator','dump','/sdcard/pantryflow-usability.xml']);return adb(['exec-out','cat','/sdcard/pantryflow-usability.xml']);},
    screen:()=>adb(['exec-out','screencap','-p'],true),shell:s=>adb(['shell',s]),
    size:()=>{const sizes=[...adb(['shell','wm','size']).matchAll(/(\d+)x(\d+)/g)];if(!sizes.length)throw new Error('Unknown viewport');return sizes.at(-1).slice(1).map(Number);},
    mail:sub=>{const out=execFileSync(process.execPath,['--import','tsx',path.join(__dirname,'fixtures.ts'),'mail',dir,...(sub?[sub]:[])],{encoding:'utf8',timeout:20000,env:{...process.env,PANTRY_E2E_RUNNER_PID:String(cfg.pid)},stdio:['ignore','pipe','pipe']});console.log(out.trim());},
  };
}
async function main() {
  const [id,cmd,...args]=process.argv.slice(2),dir=core.runPath(id),cfg=core.read(dir,'run.json');
  const lock=JSON.parse(fs.readFileSync(require('../e2e-lock.cjs').lockFile(),'utf8'));
  if(lock.pid!==cfg.pid||!require('../e2e-lock.cjs').isAlive(cfg.pid))throw new Error('Run controller is no longer active');
  const locks=require('../e2e-lock.cjs'),file=path.join(dir,'ui-command.lock');
  locks.acquireRunLock(file,process.pid,locks.isAlive,dir);
  try { await execute(dir,cmd,args,liveDevice(cfg,dir)); } finally { locks.releaseRunLock(file,process.pid); }
}
module.exports={execute,liveDevice};
if(require.main===module)main().catch(e=>{console.error(['Screen changed','Could not capture','Scenario command','This run','Run controller','Choose a visible','Rapid taps','Type supports','Unknown','Invalid','Mail is'].some(p=>String(e.message).startsWith(p))?e.message:'UI command failed; capture a fresh screen or ask the controller. No input values logged.');process.exitCode=1;});
