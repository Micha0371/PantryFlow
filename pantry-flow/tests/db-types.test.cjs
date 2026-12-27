'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { GEN_ARGS, TYPES_PATH, generate, compareTypes, main } = require('../scripts/db-types.cjs');

const TYPES = 'export type Database = {\n  public: {}\n}\n';

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'db-types-'));
  fs.mkdirSync(path.join(root, 'lib'));
  return root;
}
const withRoot = (fn) => {
  const root = tempRoot();
  try { return fn(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
};
const spawnOf = (result) => () => result;
const okSpawn = (stdout = TYPES) => spawnOf({ status: 0, stdout, stderr: 'noise' });
const quiet = () => {};

test('compareTypes matches identical text and CRLF against LF', () => {
  assert.deepEqual(compareTypes(TYPES, TYPES), { match: true, firstDiffLine: null });
  assert.deepEqual(compareTypes(TYPES.replace(/\n/g, '\r\n'), TYPES), { match: true, firstDiffLine: null });
});

test('compareTypes reports the first differing line', () => {
  assert.deepEqual(compareTypes('a\nb\nc\nd\n', 'a\nb\ncx\nd\n'), { match: false, firstDiffLine: 3 });
  assert.deepEqual(compareTypes('a\nb\n', 'a\nb\nc\n'), { match: false, firstDiffLine: 3 });
});

test('generate fails on a spawn error, a non-zero status and empty output', () => {
  assert.equal(generate({ spawn: spawnOf({ error: new Error('secret detail') }) }).ok, false);
  assert.equal(generate({ spawn: spawnOf({ status: 1, stdout: TYPES, stderr: 'secret' }) }).ok, false);
  assert.equal(generate({ spawn: spawnOf({ status: 0, stdout: '' }) }).ok, false);
  assert.equal(generate({ spawn: spawnOf({ status: null, stdout: TYPES }) }).ok, false);
});

test('a failure reason never carries child output or the exception', () => {
  const failed = generate({ spawn: spawnOf({ error: new Error('secret detail'), status: 1, stderr: 'secret stderr' }) });
  assert.doesNotMatch(failed.reason, /secret/u);
});

test('generate passes exactly GEN_ARGS after the CLI path and no hosted flag', () => {
  let seen;
  const spawn = (command, args) => { seen = { command, args }; return { status: 0, stdout: TYPES }; };
  const result = generate({ spawn, root: 'C:/somewhere' });
  assert.equal(result.ok, true);
  assert.equal(result.text, TYPES);
  assert.equal(seen.command, process.execPath);
  assert.match(seen.args[0].replace(/\\/g, '/'), /node_modules\/supabase\/dist\/supabase\.js$/u);
  assert.deepEqual(seen.args.slice(1), [...GEN_ARGS]);
  assert.ok(Object.isFrozen(GEN_ARGS));
  for (const flag of ['--remote', '--linked', '--db-url', '--project-ref']) assert.ok(!seen.args.includes(flag));
});

test('check returns 2 when generation fails', () => withRoot((root) => {
  const logs = [];
  assert.equal(main(['check'], { spawn: spawnOf({ status: 1 }), root, log: m => logs.push(m) }), 2);
  assert.match(logs[0], /^could not check the database types: /u);
}));

test('check returns 2 when the committed file is missing', () => withRoot((root) => {
  const logs = [];
  assert.equal(main(['check'], { spawn: okSpawn(), root, log: m => logs.push(m) }), 2);
  assert.match(logs[0], /^could not check the database types: /u);
}));

test('check returns 1 on drift and names the line', () => withRoot((root) => {
  fs.writeFileSync(path.join(root, TYPES_PATH), 'export type Database = {\n  other: {}\n}\n', 'utf8');
  const logs = [];
  assert.equal(main(['check'], { spawn: okSpawn(), root, log: m => logs.push(m) }), 1);
  assert.equal(logs[0], 'database types differ from the schema at line 2; run npm run db:types and commit lib/database.types.ts');
}));

test('check returns 0 on a match, also for CRLF in the committed file', () => withRoot((root) => {
  fs.writeFileSync(path.join(root, TYPES_PATH), TYPES.replace(/\n/g, '\r\n'), 'utf8');
  assert.equal(main(['check'], { spawn: okSpawn(), root, log: quiet }), 0);
}));

test('write stores the generated text byte for byte', () => withRoot((root) => {
  assert.equal(main(['write'], { spawn: okSpawn(), root, log: quiet }), 0);
  assert.equal(fs.readFileSync(path.join(root, TYPES_PATH)).toString('latin1'), TYPES);
}));

test('write leaves the file alone when generation fails', () => withRoot((root) => {
  assert.equal(main(['write'], { spawn: spawnOf({ status: 1 }), root, log: quiet }), 2);
  assert.equal(fs.existsSync(path.join(root, TYPES_PATH)), false);
}));

test('an unknown command is refused', () => withRoot((root) => {
  assert.equal(main(['push'], { spawn: okSpawn(), root, log: quiet }), 2);
}));
