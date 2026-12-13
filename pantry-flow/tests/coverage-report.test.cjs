'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { NODE_GLOBS, JEST_GLOBS, scopeFiles } = require('../scripts/coverage-scope.cjs');
const { parseLcov, missedByBoth, formatMissed, selfCheck, c8Args, jestArgs, exitCode } = require('../scripts/run-coverage.cjs');

const ROOT = path.join(os.tmpdir(), 'pf-cov-root');

function record(file, body) {
  return `SF:${file}\n${body.join('\n')}\nend_of_record\n`;
}

test('parseLcov normalises Windows, Linux and absolute SF paths to one key', () => {
  const text = [
    record('app\\x.tsx', ['DA:1,1']),
    record('app/x.tsx', ['DA:1,2']),
    record(`${ROOT}/app/x.tsx`, ['DA:1,4']),
  ].join('');
  const result = parseLcov(text, ROOT);
  assert.deepEqual([...result.keys()], ['app/x.tsx']);
  assert.equal(result.get('app/x.tsx').lines.get(1), 7);
});

test('missedByBoth keeps a line only when neither layer runs it', () => {
  const node = parseLcov(record('a.ts', ['DA:5,0', 'DA:6,0', 'DA:7,0']) + record('b.ts', ['DA:8,0']), ROOT);
  const jest = parseLcov(record('a.ts', ['DA:5,3', 'DA:6,0']), ROOT);
  assert.deepEqual(missedByBoth(node, jest), [
    { file: 'a.ts', lines: [6], branchLines: [] },
    { file: 'b.ts', lines: [8], branchLines: [] },
  ]);
});

test('missedByBoth keeps a branch line only when Jest does not take all its branches', () => {
  const node = parseLcov(record('a.ts', ['BRDA:9,0,0,0', 'BRDA:9,0,1,2']), ROOT);
  const taken = parseLcov(record('a.ts', ['DA:9,1', 'BRDA:9,0,0,1', 'BRDA:9,0,1,1']), ROOT);
  const notTaken = parseLcov(record('a.ts', ['DA:9,1', 'BRDA:9,0,0,1', 'BRDA:9,0,1,-']), ROOT);
  assert.deepEqual(missedByBoth(node, taken), []);
  assert.deepEqual(missedByBoth(node, notTaken), [{ file: 'a.ts', lines: [], branchLines: [9] }]);
});

test('formatMissed collapses ranges', () => {
  const text = formatMissed([{ file: 'a.ts', lines: [96, 97, 98, 101], branchLines: [69] }]);
  assert.match(text, /a\.ts \| lines 96-98,101 \| branch lines 69/);
});

test('selfCheck names missing and extra files and an empty layer', () => {
  const cov = parseLcov(record('a.ts', ['DA:1,0']) + record('c.ts', ['DA:1,0']), ROOT);
  const problems = selfCheck('node', cov, ['a.ts', 'b.ts']);
  assert.ok(problems.some(p => p.includes('b.ts') && p.includes('missing')));
  assert.ok(problems.some(p => p.includes('c.ts') && p.includes('not expected')));
  assert.ok(problems.includes('node: no measured file has an executed line'));
});

test('scopeFiles matches the scope globs exactly', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-scope-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const f of ['app/a.tsx', 'lib/b.ts', 'lib/c.d.cts', 'tests/d.ts', 'supabase/functions/x/e.ts']) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), '');
  }
  assert.deepEqual(scopeFiles(dir, NODE_GLOBS), ['app/a.tsx', 'lib/b.ts', 'supabase/functions/x/e.ts']);
  assert.deepEqual(scopeFiles(dir, JEST_GLOBS), ['app/a.tsx', 'lib/b.ts']);
});

test('no threshold and randomization stays', () => {
  const c8 = c8Args([]);
  assert.ok(!c8.includes('--check-coverage'));
  assert.ok(c8.some(a => a.replaceAll('\\', '/').endsWith('scripts/run-node-tests.cjs')));
  const jest = jestArgs();
  assert.ok(jest.includes('--randomize') && jest.includes('--runInBand'));
  assert.ok(!jest.some(a => a.startsWith('--coverageThreshold')));
});

test('exitCode fails on any failed layer or self-check problem', () => {
  assert.equal(exitCode([0, 0], []), 0);
  assert.equal(exitCode([1, 0], []), 1);
  assert.equal(exitCode([0, 1], []), 1);
  assert.equal(exitCode([0, 0], ['x']), 1);
});
