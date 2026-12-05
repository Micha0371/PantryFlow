import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { localStack, fixtures, cleanup, password, emails } from '../../tests/integration/local-stack';
const { evaluate } = require('./oracle.cjs');
const { scenarios, localVerifyLink, localAppTarget } = require('./core.cjs');
const NEW_PASSWORD = 'PF-new-local-test-5512!'; // synthetic local scenario I only
const PANTRY25: [string, string, string][] = [
  ['Milk', 'dairy', 'in_stock'], ['Butter', 'dairy', 'in_stock'], ['Yogurt', 'dairy', 'low'], ['Cheese', 'dairy', 'in_stock'],
  ['Eggs', 'protein', 'in_stock'], ['Bread', 'grains', 'in_stock'], ['Rice', 'grains', 'in_stock'], ['Pasta', 'grains', 'in_stock'],
  ['Flour', 'grains', 'low'], ['Sugar', 'condiments', 'in_stock'], ['Salt', 'condiments', 'in_stock'], ['Olive oil', 'condiments', 'in_stock'],
  ['Coffee', 'beverages', 'in_stock'], ['Tea', 'beverages', 'in_stock'], ['Tomatoes', 'produce', 'in_stock'], ['Onions', 'produce', 'in_stock'],
  ['Potatoes', 'produce', 'in_stock'], ['Apples', 'produce', 'in_stock'], ['Bananas', 'produce', 'in_stock'], ['Carrots', 'produce', 'in_stock'],
  ['Frozen peas', 'frozen', 'in_stock'], ['Ice cream', 'frozen', 'in_stock'], ['Canned tomatoes', 'canned', 'in_stock'],
  ['Toilet paper', 'personal', 'in_stock'], ['Dish soap', 'cleaning', 'in_stock'],
];

const directory = process.argv[3];
const read = async (name: string) => JSON.parse(await fs.readFile(path.join(directory,name),'utf8'));
const write = async (name: string, value: unknown) => { const p=path.join(directory,name);await fs.writeFile(p+'.tmp',JSON.stringify(value,null,2),{mode:0o600});await fs.rename(p+'.tmp',p); };
async function snapshot(stack: ReturnType<typeof localStack>, people: any[]) {
  const data: any = {};
  for (const [index,person] of people.entries()) {
    const pantry = await stack.admin.from('pantry_items').select('*').eq('household_id',person.household).order('id');
    const shopping = await stack.admin.from('pantry_shopping_items').select('*').eq('household_id',person.household).order('id');
    const profile = await stack.admin.from('profiles').select('language').eq('id',person.id).single();
    assert.equal(pantry.error,null);assert.equal(shopping.error,null);assert.equal(profile.error,null);
    data[index===0?'alice':'bob']={pantry:pantry.data,shopping:shopping.data,language:profile.data.language};
  }
  return data;
}
async function seed() {
  const config=await read('run.json'), stack=localStack(), people=await fixtures(stack), [alice,bob]=people;
  const mode=scenarios[config.scenario].seed;
  if(mode!=='empty') {
    const weekly=['weekly','weekly-de','filters'].includes(mode);
    const rows=PANTRY25.map(([name,category,status])=>({household_id:alice.household,created_by:alice.id,name,category,
      status:weekly&&name==='Coffee'?'low':weekly&&name==='Ice cream'?'out':status}));
    assert.equal((await alice.client.from('pantry_items').insert(rows)).error,null);
  }
  if(mode==='lastweek') assert.equal((await alice.client.from('pantry_shopping_items').insert(
    ['Milk','Bread','Eggs','Butter','Bananas','Coffee','Tomatoes','Yogurt'].map(name=>({household_id:alice.household,created_by:alice.id,name})))).error,null);
  if(mode==='filters') assert.equal((await alice.client.from('pantry_shopping_items').insert(
    [['Milk','dairy'],['Cheese','dairy'],['Yogurt','dairy'],['Butter','dairy'],['Bananas','produce'],['Tomatoes','produce'],['Apples','produce'],['Coffee','beverages'],['Bread','grains'],['Pasta','grains'],['Dish soap','cleaning'],['Toilet paper','personal']]
      .map(([name,category])=>({household_id:alice.household,created_by:alice.id,name,category})))).error,null);
  if(mode==='weekly-de') assert.equal((await alice.client.from('profiles').update({language:'de'}).eq('id',alice.id)).error,null);
  for(const table of ['pantry_items','pantry_shopping_items']) assert.equal((await bob.client.from(table).insert({household_id:bob.household,created_by:bob.id,name:'Other household sentinel'})).error,null);
  await write('people.json',people.map(p=>({id:p.id,household:p.household})));
  await write('baseline.json',await snapshot(stack,people));
}
async function verify() {
  const config=await read('run.json'),stack=localStack(),after=await snapshot(stack,await read('people.json'));
  if(config.scenario==='I') {
    const client=stack.client();const login=await client.auth.signInWithPassword({email:emails[0],password:NEW_PASSWORD});
    after.newPasswordAccepted=!login.error&&!!login.data.session;
    if(login.data.session) await client.auth.signOut({scope:'local'});
  }
  await write('after.json',after);await write('verification.json',evaluate(config.scenario,await read('baseline.json'),after));
}
const mailpit='http://127.0.0.1:54324';
async function get(url: string) { const result=await fetch(url,{signal:AbortSignal.timeout(10000)});assert.ok(result.ok);return result.json(); }
async function messages() { return ((await get(mailpit+'/api/v1/messages')).messages||[]) as any[]; }
async function mark() { await write('mail.json',{seen:(await messages()).map(m=>m.ID),resolved:{}}); }
async function watch() {
  while(true) {
    const state=await read('mail.json');
    for(const m of await messages()) {
      if(state.seen.includes(m.ID)||m.ID in state.resolved||!m.To?.some((t:any)=>t.Address===emails[0])) continue;
      const message=await get(mailpit+'/api/v1/message/'+encodeURIComponent(m.ID));
      const raw=String(message.HTML||'').match(/href=["']([^"']+)["']/)?.[1]?.replaceAll('&amp;','&');
      if(!raw) continue;
      const url=localVerifyLink(raw),noticedAt=Date.now();
      const response=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(10000)});
      state.resolved[m.ID]={target:localAppTarget(response.headers.get('location')),noticedAt,resolved:Date.now()};
      await write('mail.json',state);
      await fs.appendFile(path.join(directory,'mail-timing.jsonl'),JSON.stringify({noticedAt,resolvedAt:Date.now(),targetResolved:!!state.resolved[m.ID].target})+'\n');
    }
    await new Promise(resolve=>setTimeout(resolve,500));
  }
}
async function mail() {
  const state=await read('mail.json');const list=(await messages()).filter(m=>!state.seen.includes(m.ID)&&m.To?.some((t:any)=>t.Address===emails[0]));
  if(!list[0]) { console.log('Your inbox has no new emails.');return; }
  if(process.argv[4]!=='open') { console.log('A new password-reset email is in your inbox. Use mail open to follow its link.');return; }
  const resolved=state.resolved[list[0].ID];
  if(!resolved) { console.log('The email is arriving; try again shortly.');return; }
  if(!resolved.target||Date.now()-resolved.resolved>240000) {
    await write('mail-harness-error.json',{reason:'Missing or aged harness-resolved link; do not classify as a product expiry failure.'});
    console.log('The harness cannot open this link reliably. Ask the controller to mark this attempt invalid.');return;
  }
  const cfg=await read('run.json');
  // The target stays inside the local fixture state; never print it or include it in diagnostics.
  const quoted="'"+localAppTarget(resolved.target)!.replaceAll("'", "'\\''")+"'";
  execFileSync(cfg.adb,['-s',cfg.serial,'shell','am','start','-a','android.intent.action.VIEW','-d',quoted],{stdio:'ignore',timeout:15000});
  console.log('You opened the link in the newest email.');
}
async function main() {
  assert.ok(directory&&['seed','verify','cleanup','mark','watch','mail'].includes(process.argv[2]));
  if(process.argv[2]==='cleanup') {await cleanup(localStack().admin);return;}
  if(process.argv[2]==='seed') await seed();else if(process.argv[2]==='verify') await verify();else if(process.argv[2]==='mark') await mark();else if(process.argv[2]==='watch') await watch();else await mail();
}
main().catch(()=>{console.error('Local usability fixture operation failed; no credential/link values printed.');process.exitCode=1;});
