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

function jobBlock(workflow, name) {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `the ${name} job exists`);
  const rest = workflow.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z][\w-]*:\n/);
  return next >= 0 ? rest.slice(0, next + 2) : rest; // keep the block's final newline
}

test('the coverage job runs only on main, schedule and manual runs and uploads a 14-day artifact with the pinned action', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github/workflows/pantryflow-tests.yml'), 'utf8').replaceAll('\r\n', '\n');
  const job = jobBlock(workflow, 'coverage');
  assert.ok(
    job.includes("\n    if: github.event_name == 'push' || github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'\n"),
    'only push, schedule and manual runs',
  );
  assert.doesNotMatch(job, /pull_request/);
  assert.doesNotMatch(job, /permissions:/);
  assert.doesNotMatch(job, /secrets\./);
  assert.ok(job.includes('run: npm run test:coverage\n'), 'runs the coverage script');
  assert.ok(job.includes('retention-days: 14\n'), 'keeps the artifact 14 days');
  const pin = /actions\/upload-artifact@([0-9a-f]{40})/;
  assert.match(job, pin, 'the coverage job uses actions/upload-artifact pinned by a full SHA');
  assert.equal(job.match(pin)?.[1], jobBlock(workflow, 'fast').match(pin)?.[1], 'same upload-artifact pin as the fast job');
  assert.ok(
    workflow.startsWith("name: PantryFlow behavioral regression\non:\n  pull_request:\n  push:\n    branches: [main]\n  workflow_dispatch:\n    inputs:\n      alert_drill:\n        description: 'KAN-108 drill: fail on purpose so scheduled-alert opens or updates its issue'\n        type: boolean\n        default: false\n  schedule:\n    - cron: '23 4 * * 1'\npermissions:\n  contents: read\nconcurrency:\n"),
    'triggers and top-level permissions are unchanged',
  );
});
