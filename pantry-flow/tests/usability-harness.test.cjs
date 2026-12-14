const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const core=require('../scripts/usability/core.cjs');
const {execute}=require('../scripts/usability/ui.cjs');
const {evaluate}=require('../scripts/usability/oracle.cjs');
const {comparison,renderPrompt}=require('../scripts/usability/run.cjs');
const {XML}=require('@expo/config-plugins');
const xml=(text='Save',x=0)=>`<hierarchy><node class="android.widget.Button" text="${text}" clickable="true" enabled="true" bounds="[${x},0][${x+100},80]"/></hierarchy>`;
function session(t,scenario='A') {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pf-usability-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  core.write(dir,'run.json',{scenario,status:'ready'});
  const calls=[];
  const device={tree:async()=>{calls.push('tree');return xml();},screen:async()=>{calls.push('screen');return Buffer.from('fake image');},size:async()=>[1080,2400],shell:async s=>calls.push(s)};
  return {dir,device,calls};
}
const actions=dir=>fs.readFileSync(path.join(dir,'actions.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
test('a screenshot is bracketed by matching layouts, a tap consumes it, and replay dispatches nothing',async t=>{
  const {dir,device,calls}=session(t);
  await execute(dir,'screen',[],device);assert.deepEqual(calls,['tree','screen','tree']);
  await execute(dir,'tap',['0'],device);assert.ok(calls.includes('input tap 50 40'));
  await assert.rejects(execute(dir,'tap',['0'],device),/already used/);
  assert.equal(calls.filter(s=>s.startsWith('input tap')).length,1);
  assert.equal(core.read(dir,'state.json').step,3);
});
test('layout movement after capture rejects the target; failed fresh dumps cannot revive it',async t=>{
  const {dir,device,calls}=session(t);await execute(dir,'screen',[],device);
  device.tree=async()=>xml('Save',300);
  await assert.rejects(execute(dir,'tap',['0'],device),/Screen changed/);
  assert.ok(!calls.some(s=>s.startsWith('input tap')));
  device.tree=async()=>{throw new Error('device unavailable');};
  await assert.rejects(execute(dir,'screen',[],device),/Could not capture/);
  assert.equal(core.read(dir,'state.json').observation,null);
});
test('continuous motion and empty dumps never produce a purported stable screenshot',async t=>{
  const {dir,device}=session(t);let n=0;device.tree=async()=>xml('Save',++n);
  await assert.rejects(execute(dir,'screen',[],device),/Could not capture/);
  device.tree=async()=>'<hierarchy/>';
  await assert.rejects(execute(dir,'screen',[],device),/Could not capture/);
  assert.ok(!fs.readdirSync(dir).some(f=>f.endsWith('.png')));
});
test('off-screen coordinates are rejected and failed attempts consume the command budget',async t=>{
  const {dir,device}=session(t);await execute(dir,'screen',[],device);
  await assert.rejects(execute(dir,'tapxy',['1080','1'],device),/Invalid screen/);
  core.write(dir,'state.json',{step:59});
  await assert.rejects(execute(dir,'nonsense',[],device),/Unknown/);
  await assert.rejects(execute(dir,'screen',[],device),/budget/);
});
test('typed values never enter action logs, including a failed transport',async t=>{
  const {dir,device}=session(t);const secret="synthetic-'$; secret";
  await execute(dir,'type',[secret],device);
  device.shell=async()=>{throw new Error('transport failed');};
  await assert.rejects(execute(dir,'type',[secret],device),/transport failed/);
  const log=fs.readFileSync(path.join(dir,'actions.jsonl'),'utf8');assert.ok(!log.includes(secret));
  const metrics=core.summarize(actions(dir));assert.equal(metrics.typedCharacters,secret.length);assert.equal(metrics.rejectedCommands,1);
});
test('rapid bursts are explicit K-only actions; one transport call contains exactly the requested taps',async t=>{
  const {dir,device,calls}=session(t,'K');await execute(dir,'screen',[],device);
  await execute(dir,'rapid-tap',['0','3','100'],device);
  const script=calls.find(s=>s.startsWith('input tap'));assert.equal(script.split('input tap').length-1,3);assert.equal(script.split('sleep 0.1').length-1,2);
  await assert.rejects(execute(dir,'rapid-tap',['0','3','100'],device),/already used/);
  assert.equal(core.summarize(actions(dir)).taps,3);
  const ordinary=session(t,'A');await execute(ordinary.dir,'screen',[],ordinary.device);
  await assert.rejects(execute(ordinary.dir,'rapid-tap',['0','3','100'],ordinary.device),/only.*K/);
  assert.throws(()=>core.burstScript(0,0,9,0),/Invalid/);
});
test('local recovery links reject hosted servers, misleading prefixes, user info and other apps',()=>{
  assert.equal(core.localVerifyLink('http://127.0.0.1:54321/auth/v1/verify?token=synthetic'),'http://127.0.0.1:54321/auth/v1/verify?token=synthetic');
  for(const s of ['https://project.supabase.co/auth/v1/verify','http://127.0.0.1:54321.evil.test/auth/v1/verify','http://user@127.0.0.1:54321/auth/v1/verify','http://127.0.0.1:54321/anything'])assert.throws(()=>core.localVerifyLink(s));
  for(const s of ['https://evil.test','pantryflow://auth/reset','pantryflowtest://evil/reset','pantryflowtest://auth/delete'])assert.throws(()=>core.localAppTarget(s));
  assert.equal(core.localAppTarget('pantryflowtest://auth/reset?code=synthetic'),'pantryflowtest://auth/reset?code=synthetic');
});
test('run IDs and output directories cannot escape ignored checkout evidence',()=>{
  for(const id of ['../other','a/b','a\\b','','a'.repeat(65)])assert.throws(()=>core.runPath(id));
  assert.throws(()=>core.runPath('A','/repo','../elsewhere'));
  assert.ok(core.runPath('A-repeat-1','/repo','.verification/usability').endsWith(path.join('usability','A-repeat-1')));
});
function baseline() {
  return {alice:{pantry:[{id:'p1',name:'Flour',status:'low'}],shopping:[],language:'en'},bob:{pantry:[{id:'bp',name:'Foreign sentinel',status:'low'}],shopping:[{id:'bs',name:'Foreign shopping',is_checked:false}]}};
}
const rows=names=>names.map((name,i)=>({id:String(i),name,is_checked:false}));
test('independent oracle rejects missing task entries, duplicates, foreign changes and absent negative controls',()=>{
  const before=baseline(),after=structuredClone(before);after.alice.shopping=rows(['Milk','Bread','Eggs','Butter']);
  assert.equal(evaluate('A',before,after).dataChecksPassed,true);
  for(const mutate of [s=>s.alice.shopping.pop(),s=>s.alice.shopping.push({id:'extra',name:' milk ',is_checked:false}),s=>s.bob.pantry[0].status='out']){
    const bad=structuredClone(after);mutate(bad);assert.equal(evaluate('A',before,bad).dataChecksPassed,false);
  }
  const empty=structuredClone(before);empty.bob.shopping=[];assert.equal(evaluate('A',empty,after).dataChecksPassed,false);
});
test('a final list does not claim that earlier purchases or discoveries were observed',()=>{
  const before=baseline(),after=structuredClone(before);after.alice.shopping=rows(['Milk','Bread','Eggs','Butter','Bananas','Coffee','Tomatoes','Yogurt']);
  const result=evaluate('C',before,after);assert.equal(result.dataChecksPassed,true);assert.match(result.manualReviewRequired.join(' '),/not proven by final database state/);
});
test('stock, language, password retention and checked-item oracles distinguish plausible wrong outcomes',()=>{
  const before=baseline(),after=structuredClone(before);
  assert.equal(evaluate('D',before,after).dataChecksPassed,false);after.alice.language='de';after.alice.pantry[0].status='out';assert.equal(evaluate('D',before,after).dataChecksPassed,true);
  const recovered=structuredClone(before);recovered.newPasswordAccepted=true;assert.equal(evaluate('I',before,recovered).dataChecksPassed,true);recovered.alice.pantry=[];assert.equal(evaluate('I',before,recovered).dataChecksPassed,false);
  const filtered=structuredClone(before);filtered.alice.shopping=rows(['Milk','Cheese','Yogurt','Butter','Bananas','Tomatoes','Apples','Coffee','Bread','Pasta','Dish soap','Toilet paper']).map((r,i)=>({...r,is_checked:i<4}));
  assert.equal(evaluate('J',before,filtered).dataChecksPassed,true);filtered.alice.shopping[4].is_checked=true;assert.equal(evaluate('J',before,filtered).dataChecksPassed,false);
  const weekly=structuredClone(before);weekly.alice.pantry=['Coffee','Ice cream','Yogurt','Flour','Milk','Eggs','Bread'].map((name,i)=>({id:String(i),name,status:i<4?'in_stock':name==='Bread'?'low':'out'}));weekly.alice.shopping=rows(['Milk','Eggs','Bread']);
  assert.equal(evaluate('F',before,weekly).dataChecksPassed,true);weekly.alice.pantry[0].status='low';assert.equal(evaluate('F',before,weekly).dataChecksPassed,false);
});
test('every participant task renders portably without revealing oracle or fault schedule',()=>{
  assert.equal(Object.keys(core.scenarios).length,11);
  for(const scenario of Object.keys(core.scenarios)){
    const text=renderPrompt({scenario,id:'repeat-1',participant:'ai'});assert.match(text,/## Your task/);assert.match(text,/Budget: \d+ commands/);assert.ok(!text.includes('C:/pf26'));assert.ok(!text.includes('onAfterCommand'));assert.ok(!text.includes('dataChecksPassed'));
    assert.ok(!renderPrompt({scenario,id:'human-1',participant:'human'}).includes('## Your profile'));
  }
});
test('comparison rejects mismatched or invalid runs and retains failures alongside descriptive metrics',()=>{
  const run={id:'one',status:'completed',protocolValid:true,comparisonKey:'same',verification:{dataChecksPassed:false},metrics:{commands:20,taps:4,typedCharacters:12,screenshots:6,elapsedSeconds:100}};
  const other={...run,id:'two',metrics:{...run.metrics,commands:30}};
  assert.equal(comparison([run,other]).summary.commands.median,25);assert.equal(comparison([run,other]).runs[0].dataChecksPassed,false);
  for(const patch of [{comparisonKey:'different'},{status:'incomplete'},{protocolValid:false},{verification:null}])assert.throws(()=>comparison([run,{...other,...patch}]));
});

test('Android diagnostics redact reset codes that activity launches may log',()=>{
  const raw='Activity START dat=pantryflowtest://auth/reset?code=synthetic-secret flg=0x10000000\nFATAL EXCEPTION: main';
  const safe=core.sanitizeDiagnostics(raw);assert.ok(!safe.includes('synthetic-secret'));assert.match(safe,/FATAL EXCEPTION/);
});

test('remaining scenario outcomes reject missing additions and unrestored stock',()=>{
  const before=baseline(),after=structuredClone(before);
  after.alice.pantry=['Coffee','Rice','Ice cream','Yogurt','Flour','Honey','Oats','Ketchup','Lentils','Paper towels'].map((name,i)=>({id:String(i),name,status:name==='Ice cream'?'out':'low'}));
  after.alice.shopping=rows(['Coffee','Rice','Ice cream','Yogurt','Flour']);assert.equal(evaluate('B',before,after).dataChecksPassed,true);
  const wrong=structuredClone(after);wrong.alice.pantry=wrong.alice.pantry.filter(p=>p.name!=='Honey');assert.equal(evaluate('B',before,wrong).dataChecksPassed,false);
  const interrupted=structuredClone(before);interrupted.alice.pantry.push({id:'sauce',name:'Pasta sauce',status:'in_stock'});interrupted.alice.shopping=rows(['Coffee filters']);assert.equal(evaluate('E',before,interrupted).dataChecksPassed,true);interrupted.alice.shopping=[];assert.equal(evaluate('E',before,interrupted).dataChecksPassed,false);
  const trip=structuredClone(before);trip.alice.pantry=['Coffee','Ice cream','Yogurt','Flour'].map((name,i)=>({id:String(i),name,status:'in_stock'}));assert.equal(evaluate('G',before,trip).dataChecksPassed,true);trip.alice.pantry[0].status='low';assert.equal(evaluate('G',before,trip).dataChecksPassed,false);
  assert.equal(evaluate('K',before,structuredClone(before)).dataChecksPassed,true);assert.throws(()=>evaluate('L',before,before),/Unsupported/);
});

test('existing run paths reject traversal, arbitrary absolute paths and junction escapes',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pf-evidence-'));
  const outside=fs.mkdtempSync(path.join(os.tmpdir(),'pf-outside-'));
  const base=path.join(root,'.verification','usability');
  fs.mkdirSync(path.join(base,'safe'),{recursive:true});
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(outside,{recursive:true,force:true});});
  assert.equal(core.existingRunPath('safe',root,'.verification/usability'),fs.realpathSync(path.join(base,'safe')));
  for(const id of ['../other',outside,'safe/../../other'])assert.throws(()=>core.existingRunPath(id,root,'.verification/usability'));
  fs.symlinkSync(outside,path.join(base,'escape'),'junction');
  assert.throws(()=>core.existingRunPath('escape',root,'.verification/usability'),/Unsafe evidence/);
});
test('fixture child rejects an arbitrary directory before attempting local fixture access',()=>{
  const {spawnSync}=require('node:child_process');
  const script=path.join(__dirname,'../scripts/usability/fixtures.ts');
  const result=spawnSync(process.execPath,['--import','tsx',script,'seed','../../outside'],{cwd:path.join(__dirname,'..'),encoding:'utf8',timeout:15000});
  assert.equal(result.error,undefined);
  assert.equal(result.status,1);
  assert.match(result.stderr,/Local usability fixture operation failed/);
  assert.ok(!result.stderr.includes('../../outside'));
});
test('cleanup attempts remaining settings, diagnostics and fixtures after an earlier restore failure',async t=>{
  const {dir}=session(t),calls=[];
  const ctx={dir,previous:{font_scale:'1.0',window_animation_scale:'0'},ready:true,seedStarted:true,
    device:(...args)=>{calls.push(args);if(args.includes('font_scale'))throw new Error('device settings failure');return 'diagnostic output';},
    fixture:mode=>{calls.push([mode]);throw new Error('fixture failure');}};
  await require('../scripts/usability/run.cjs').cleanup(ctx);
  assert.equal(ctx.failed,'Device settings restore failed');
  assert.ok(calls.some(args=>args.includes('window_animation_scale')));
  assert.ok(calls.some(args=>args[0]==='logcat'));
  assert.ok(calls.some(args=>args[0]==='cleanup'));
  assert.equal(fs.readFileSync(path.join(dir,'device-logcat.txt'),'utf8'),'diagnostic output');
});
test('a preflight failure never cleans fixtures that this run did not seed',async()=>{
  let cleaned=false;
  await require('../scripts/usability/run.cjs').cleanup({previous:{},fixture:()=>{cleaned=true;}});
  assert.equal(cleaned,false);
});
test('viewport parsing uses the override and rejects malformed device output',()=>{
  const {viewport}=require('../scripts/usability/ui.cjs');
  assert.deepEqual(viewport('Physical size: 1080x2400\r\nOverride size: 1080x1920\r\n'),[1080,1920]);
  assert.deepEqual(viewport('Physical size: 720x1280'),[720,1280]);
  for(const raw of ['garbage','Physical size: 0x1920','Physical size: 1080xNaN'])assert.throws(()=>viewport(raw),/Unknown viewport/);
});
test('device output above the 1 MiB child-process default is captured whole (logcat of a long run)',()=>{
  const size=3*1024*1024;
  const out=core.capture(process.execPath,['-e',`process.stdout.write('x'.repeat(${size}))`],{timeout:30000});
  assert.equal(out.length,size);
  const bin=core.capture(process.execPath,['-e',`process.stdout.write(Buffer.alloc(${size},1))`],{timeout:30000,encoding:null});
  assert.ok(Buffer.isBuffer(bin));assert.equal(bin.length,size);
});
const box=(cls,b,extra='',kids='')=>`<node class="${cls}" ${extra} bounds="[${b[0]},${b[1]}][${b[2]},${b[3]}]">${kids}</node>`;
const dump=inner=>`<hierarchy>${inner}</hierarchy>`;
// Shaped like the real emulator dump (2026-12-14): a full-screen, non-scrollable ScrollView without an ID wraps the tab.
const screenWrapper=kids=>dump(box('android.widget.FrameLayout',[0,0,1080,1920],'',box('android.widget.ScrollView',[0,0,1080,1920],'scrollable="false"',kids)));
const pantryDump=()=>screenWrapper(
  box('android.widget.EditText',[40,400,1040,520],'text="Search" clickable="true"')+
  box('android.view.ViewGroup',[0,520,1080,640])+
  box('android.widget.ScrollView',[0,640,1080,1700],'resource-id="pantry-list" scrollable="true"',
    box('android.view.ViewGroup',[0,640,1080,800],'text="Milk" clickable="true"')+box('android.view.ViewGroup',[0,800,1080,960],'text="Eggs" clickable="true"')));
const pullFor=async(xmlText,size=[1080,1920])=>core.pullPath(await XML.parseXMLAsync(xmlText),size);
test('pull path starts inside the Pantry list, below the search field, and ends within it',async()=>{
  const p=await pullFor(pantryDump());
  // 10% into the 1060 px list (y 746, below the search field), then 36% of 1920 px down.
  assert.deepEqual(p,{from:[540,746],to:[540,1437],start:'list'});
});
test('pull path on a Pantry no-match view starts in its scroll container above the keyboard',async()=>{
  // KAN-294: the no-match ScrollView ends at y 1048 while the search keyboard is open.
  const p=await pullFor(screenWrapper(box('android.widget.ScrollView',[0,572,1080,1048],'resource-id="pantry-no-match-scroll" scrollable="true"')));
  assert.deepEqual(p,{from:[540,620],to:[540,1047],start:'list'});
});
test('a scrollable container wins over a larger one that cannot scroll',async()=>{
  const p=await pullFor(dump(box('android.widget.ScrollView',[0,0,1080,1920])+box('android.widget.ScrollView',[0,1000,1080,1300],'scrollable="true"')));
  assert.deepEqual(p,{from:[540,1030],to:[540,1299],start:'list'});
});
test('without a scrollable container, one with an ID wins over a larger anonymous one',async()=>{
  const p=await pullFor(dump(box('android.widget.ScrollView',[0,0,1080,1920])+box('android.widget.ScrollView',[0,500,1080,1800],'resource-id="shopping-list"')));
  assert.deepEqual(p,{from:[540,630],to:[540,1321],start:'list'});
});
test('among equally ranked containers the largest wins',async()=>{
  const p=await pullFor(dump(box('android.widget.ScrollView',[0,100,500,400],'scrollable="true"')+box('androidx.recyclerview.widget.RecyclerView',[0,500,1080,1800],'scrollable="true"')));
  assert.deepEqual(p,{from:[540,630],to:[540,1321],start:'list'});
});
test('a short container clamps the end of the pull inside its bounds',async()=>{
  const p=await pullFor(dump(box('android.widget.ScrollView',[0,1000,1080,1300])));
  assert.deepEqual(p,{from:[540,1030],to:[540,1299],start:'list'});
});
test('pull path ignores a horizontal scroll view and falls back to the fixed path',async()=>{
  const p=await pullFor(dump(box('android.widget.HorizontalScrollView',[0,600,1080,900],'scrollable="true"')));
  assert.deepEqual(p,{from:[540,480],to:[540,1440],start:'fixed'});
});
test('pull path without any container is the old fixed 25%-75% path',async()=>{
  const p=await pullFor(xml());
  assert.deepEqual(p,{from:[540,480],to:[540,1440],start:'fixed'});
});
test('pull command sends one swipe inside the list and logs the start kind',async t=>{
  const {dir,device,calls}=session(t);device.tree=async()=>pantryDump();device.size=async()=>[1080,1920];
  await execute(dir,'pull',[],device);
  const swipes=calls.filter(s=>String(s).startsWith('input swipe'));assert.equal(swipes.length,1);
  const [x1,y1,x2,y2]=swipes[0].split(' ').slice(2,6).map(Number);
  assert.ok(y1>=640&&y1<1700&&y2<=1699&&y2>y1&&x1===x2);assert.ok(swipes[0].endsWith(' 300'));
  const d=actions(dir)[0].detail;assert.equal(d.start,'list');assert.equal(d.direction,'down');assert.deepEqual(d.from,[x1,y1]);assert.deepEqual(d.to,[x2,y2]);
});
// KAN-297: trimmed from real emulator dumps (2026-12-14, 1080x1920), keeping the full-screen non-scrollable wrapper.
// Pantry, font 2.0, "Low or out" active: the chip row spans y 457-614, so the old fixed swipe down start (y 576) hit the chip.
const realPantryFont2=()=>screenWrapper(
  box('android.widget.EditText',[129,275,1036,433],'resource-id="pantry-search" text="Search items" clickable="true"')+
  box('android.view.ViewGroup',[0,457,1080,614],'resource-id="pantry-filter-row"')+
  box('android.widget.CheckBox',[42,468,422,603],'resource-id="pantry-filter-restock" content-desc="Low or out" checked="true" clickable="true"')+
  box('android.widget.Button',[443,468,755,603],'resource-id="pantry-filter-open" content-desc="Filters" clickable="true"')+
  box('android.view.ViewGroup',[0,614,1080,1537],'',box('android.widget.ScrollView',[0,614,1080,1537],'resource-id="pantry-list" scrollable="true"',
    box('android.widget.Button',[45,659,1035,939],'content-desc="Flour, Grains, Pantry" clickable="true"')))+
  box('android.view.View',[0,1538,360,1794],'content-desc=", Pantry" clickable="true"'));
// Einkauf, font 1.3, German UI, empty list: the add-from-pantry button spans y 464-655 (old start y 576 hit it).
const realEinkaufFont13=()=>screenWrapper(
  box('android.widget.Button',[42,464,1038,655],'resource-id="shopping-add-from-pantry" content-desc="Knappe und fehlende Artikel hinzufügen" clickable="true"')+
  box('android.view.ViewGroup',[0,655,1080,1627],'',box('android.widget.ScrollView',[0,655,1080,1627],'resource-id="shopping-list" scrollable="true"',
    box('android.view.ViewGroup',[0,655,1080,1627],'resource-id="empty-state"'))));
// Status menu modal, font 1.3: the dump holds only the modal window, with no scroll container (negative control).
const realStatusMenu=()=>dump(box('android.widget.FrameLayout',[0,0,1080,1920],'',box('android.view.ViewGroup',[0,0,1080,1920],'resource-id="status-modal"',
  box('android.view.View',[479,847,899,1251],'content-desc="Status, Cheese"',
    box('android.widget.RadioButton',[482,860,896,986],'resource-id="status-option-in_stock" clickable="true"')+
    box('android.widget.RadioButton',[482,986,896,1112],'resource-id="status-option-low" clickable="true"')))));
const swipeFor=async(xmlText,direction,size=[1080,1920])=>core.swipePath(await XML.parseXMLAsync(xmlText),size,direction);
test('swipe down on the real font-2.0 Pantry starts inside pantry-list, below the chip row',async()=>{
  // 10% into the 923 px list (y 706), then 36% of 1920 px down.
  const p=await swipeFor(realPantryFont2(),'down');
  assert.deepEqual(p,{from:[540,706],to:[540,1397],start:'list'});
  assert.ok(p.from[1]>603,'starts below the Low or out chip');
});
test('swipe up on the real font-2.0 Pantry starts near the list bottom and stays inside it',async()=>{
  const p=await swipeFor(realPantryFont2(),'up');
  assert.deepEqual(p,{from:[540,1445],to:[540,754],start:'list'});
});
test('swipe up and down on the real font-1.3 Einkauf stay inside shopping-list, below its add button',async()=>{
  assert.deepEqual(await swipeFor(realEinkaufFont13(),'down'),{from:[540,752],to:[540,1443],start:'list'});
  assert.deepEqual(await swipeFor(realEinkaufFont13(),'up'),{from:[540,1530],to:[540,839],start:'list'});
});
test('swipe up and down fall back to the old fixed 30%-70% path on the real status menu without a scroll container',async()=>{
  assert.deepEqual(await swipeFor(realStatusMenu(),'down'),{from:[540,576],to:[540,1344],start:'fixed'});
  assert.deepEqual(await swipeFor(realStatusMenu(),'up'),{from:[540,1344],to:[540,576],start:'fixed'});
});
test('swipe left and right keep the fixed horizontal path even when a list exists',async()=>{
  assert.deepEqual(await swipeFor(realPantryFont2(),'left'),{from:[864,960],to:[216,960],start:'fixed'});
  assert.deepEqual(await swipeFor(realPantryFont2(),'right'),{from:[216,960],to:[864,960],start:'fixed'});
});
test('swipe on a short list clamps its end inside the container',async()=>{
  const short=dump(box('android.widget.ScrollView',[0,1000,1080,1300],'scrollable="true"'));
  assert.deepEqual(await swipeFor(short,'down'),{from:[540,1030],to:[540,1299],start:'list'});
  assert.deepEqual(await swipeFor(short,'up'),{from:[540,1270],to:[540,1001],start:'list'});
});
test('pull and swipe down share the container choice on the real Pantry dump',async()=>{
  const pull=await pullFor(realPantryFont2()),down=await swipeFor(realPantryFont2(),'down');
  assert.deepEqual(pull,down);
});
test('swipe command sends one swipe inside the list and logs start, from and to',async t=>{
  const {dir,device,calls}=session(t);device.tree=async()=>realPantryFont2();device.size=async()=>[1080,1920];
  await execute(dir,'swipe',['down'],device);
  const swipes=calls.filter(s=>String(s).startsWith('input swipe'));
  assert.deepEqual(swipes,['input swipe 540 706 540 1397 300']);
  assert.deepEqual(actions(dir)[0].detail,{direction:'down',start:'list',from:[540,706],to:[540,1397]});
});
test('a horizontal swipe logs the fixed start and an unknown direction sends nothing',async t=>{
  const {dir,device,calls}=session(t);device.size=async()=>[1080,1920];
  await execute(dir,'swipe',['left'],device);assert.ok(!calls.includes('tree'),'a horizontal swipe needs no UI dump');
  assert.deepEqual(actions(dir)[0].detail,{direction:'left',start:'fixed',from:[864,960],to:[216,960]});
  await assert.rejects(execute(dir,'swipe',['diagonal'],device),/Unknown swipe/);
  assert.equal(calls.filter(s=>String(s).startsWith('input swipe')).length,1);
});
test('rapid-tap tells the participant how many taps were sent and how long the transport took',async t=>{
  const {dir,device}=session(t,'K');await execute(dir,'screen',[],device);
  const printed=[];t.mock.method(console,'log',line=>printed.push(String(line)));
  await execute(dir,'rapid-tap',['0','3','100'],device);
  const d=actions(dir).at(-1).detail;
  assert.deepEqual(printed,[`Rapid taps: 3 sent in one burst; the transport took ${d.elapsedMs} ms (not proof of the achieved interval)`]);
});
