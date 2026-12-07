const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'supabase', 'functions', 'delete-account');
const PINS = ['npm:@supabase/supabase-js@2.119.0', 'npm:jose@6.2.16'];
const specifiers = text => [...text.matchAll(/npm:[^'"\s]+/gu)].map(m => m[0]).sort();

test('the inline npm: versions in adapter.ts equal deno.json', () => {
  const read = name => fs.readFileSync(path.join(DIR, name), 'utf8');
  assert.deepEqual(specifiers(read('adapter.ts')), PINS);
  const imports = JSON.parse(read('deno.json')).imports;
  assert.deepEqual(Object.values(imports).sort(), PINS);

  const scanned = fs.readdirSync(DIR).filter(f => !['adapter.ts', 'deno.json', 'deno.lock'].includes(f));
  assert.ok(scanned.includes('index.ts') && scanned.includes('handler.ts'), 'scan list must include index.ts and handler.ts');
  for (const f of scanned) assert.deepEqual(specifiers(read(f)), [], `${f} has an npm: specifier`);
});

test('index.ts reads only the dedicated secret key and checks it before the adapter is built', () => {
  const source = fs.readFileSync(path.join(DIR, 'index.ts'), 'utf8');
  assert.equal(source.includes('SUPABASE_SERVICE_ROLE_KEY'), false);
  assert.match(source, /env\('PF_SERVICE_SECRET_KEY'\)/u);
  const check = source.indexOf('serviceKeyProblem(');
  const build = source.indexOf('createAdapter(');
  assert.ok(check > 0 && build > check, 'serviceKeyProblem( must be called before createAdapter(');
});
