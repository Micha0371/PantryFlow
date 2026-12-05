'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { NODE_TEST_TIMEOUT_MS, INTEGRATION_TEST_TIMEOUT_MS } = require('../scripts/test-timeouts.cjs');
const { nodeTestArgs } = require('../scripts/run-node-tests.cjs');

test('nodeTestArgs puts the limit before the extra options and the files', () => {
  assert.deepEqual(
    nodeTestArgs(['tests/a.test.cjs'], ['--test-concurrency=2']),
    ['--test', '--test-randomize', `--test-timeout=${NODE_TEST_TIMEOUT_MS}`, '--test-concurrency=2', 'tests/a.test.cjs']
  );
});

test('a hanging test fails within the limit and names itself', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-timeout-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'hang.test.cjs');
  fs.writeFileSync(file, "const test = require('node:test');\ntest('hangs forever', () => new Promise(() => {}));\n");
  // Under `node --test` the child would inherit the parent's test context and not run standalone.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const started = Date.now();
  const run = spawnSync(process.execPath, ['--test', '--test-timeout=500', file], { encoding: 'utf8', env, timeout: 10000 });
  assert.equal(run.error, undefined, 'outer watchdog did not expire or fail to launch');
  assert.equal(run.signal, null, 'the child exited through the test runner');
  assert.notEqual(run.status, 0);
  assert.match(run.stdout, /hangs forever/);
  assert.match(run.stdout, /timed out|cancelled/i);
  assert.ok(Date.now() - started < 10000);
});

test('the limits are sane and the integration limit is the larger one', () => {
  assert.ok(NODE_TEST_TIMEOUT_MS >= 60000);
  assert.ok(INTEGRATION_TEST_TIMEOUT_MS >= NODE_TEST_TIMEOUT_MS);
});

test('every runner passes its per-test timeout', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['test:safety'].includes(`--test-timeout=${NODE_TEST_TIMEOUT_MS}`));
  assert.match(read('scripts/run-tests-alone.cjs'), /--test-timeout=\$\{NODE_TEST_TIMEOUT_MS\}/);
  assert.match(read('scripts/run-local-db.cjs'), /--test-timeout=\$\{INTEGRATION_TEST_TIMEOUT_MS\}/);
});
