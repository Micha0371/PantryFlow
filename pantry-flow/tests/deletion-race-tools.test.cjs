'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { dockerExecutable } = require('../scripts/executables.cjs');
const tools = require('../scripts/deletion-race-tools.cjs');

const LABEL = 'pf_race_' + 'a'.repeat(32);
const noSleep = () => Promise.resolve();

function fakeSpawn() {
  const calls = [];
  const run = (command, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.written = '';
    child.stdin.on('data', chunk => { child.written += chunk.toString(); });
    child.kill = () => { child.emit('close', null); return true; };
    calls.push({ command, args, options, child });
    return child;
  };
  return { run, calls };
}

test('holderSql sets a unique application name, a 15 s idle limit and prints the held marker', () => {
  assert.equal(
    tools.holderSql(LABEL, 'SELECT 1;'),
    "SET application_name='" + LABEL + "'; BEGIN; SET LOCAL idle_in_transaction_session_timeout='15s'; SELECT 1; SELECT 'PF_HELD', pg_backend_pid();",
  );
  assert.throws(() => tools.holderSql("x'; DROP TABLE t; --", 'SELECT 1;'));
  assert.throws(() => tools.holderSql('pf_race_' + 'A'.repeat(32), 'SELECT 1;'));
  assert.equal(tools.HOLD_BUDGET_MS, 4000);
});

test('awaitBlocked resolves with the pid of the backend whose query names the rpc', async () => {
  const pid = await tools.awaitBlocked({
    holderPid: 10, rpc: 'pf_deletion_fence_own', settled: () => false, sleep: noSleep,
    query: () => '77|SELECT public.pf_deletion_fence_own($1)',
  });
  assert.equal(pid, 77);
});

test('awaitBlocked fails when the call settles before any block was seen', async () => {
  await assert.rejects(
    tools.awaitBlocked({ holderPid: 10, rpc: 'pf_x', settled: () => true, sleep: noSleep, query: () => '' }),
    { message: 'pf_x returned without an observed block' },
  );
});

test('awaitBlocked fails at its deadline', async () => {
  await assert.rejects(
    tools.awaitBlocked({ holderPid: 10, rpc: 'pf_x', settled: () => false, ms: 200, sleep: noSleep, query: () => '' }),
    { message: 'pf_x was never blocked' },
  );
});

test('awaitBlocked ignores a blocked backend that runs another statement', async () => {
  await assert.rejects(
    tools.awaitBlocked({ holderPid: 10, rpc: 'pf_x', settled: () => false, ms: 200, sleep: noSleep, query: () => '88|UPDATE t SET a = 1' }),
    { message: 'pf_x was never blocked' },
  );
});

test('blockedBehind parses pid and query rows and asks for the holder pid', () => {
  let seen = '';
  const rows = tools.blockedBehind(10, sql => { seen = sql; return '5|SELECT 1\n6|SELECT 2'; });
  assert.deepEqual(rows, [{ pid: 5, query: 'SELECT 1' }, { pid: 6, query: 'SELECT 2' }]);
  assert.match(seen, /pg_blocking_pids\(pid\) @> ARRAY\[10\]::int\[\]/);
});

test('gate resolves only after open', async () => {
  const g = tools.gate();
  let opened = false;
  g.wait.then(() => { opened = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(opened, false);
  g.open();
  await g.wait;
  assert.equal(opened, true);
});

test('the holder is spawned with SIGKILL as its kill signal and a fixed docker path', async () => {
  const { run, calls } = fakeSpawn();
  const pending = tools.openHolder('SELECT 1;', { run, label: LABEL });
  calls[0].child.stdout.write('PF_HELD|4242\n');
  const holder = await pending;
  assert.equal(holder.pid, 4242);
  assert.equal(calls[0].command, dockerExecutable());
  assert.equal(calls[0].options.killSignal, 'SIGKILL');
  assert.equal(calls[0].options.timeout, 25000);
  assert.deepEqual(calls[0].options.stdio, ['pipe', 'pipe', 'pipe']);
  assert.match(calls[0].child.written, /SELECT 1;/);
});

test('the holder asks psql for SQLSTATE output and verbose only on request', async () => {
  const a = fakeSpawn();
  const pa = tools.openHolder('SELECT 1;', { run: a.run });
  a.calls[0].child.stdout.write('PF_HELD|1\n');
  await pa;
  const args = a.calls[0].args;
  assert.equal(args[args.indexOf('-v', args.indexOf('ON_ERROR_STOP=1')) + 1], 'VERBOSITY=sqlstate');
  assert.ok(args.includes('ON_ERROR_STOP=1'));
  assert.ok(!args.includes('VERBOSITY=verbose'));
  const b = fakeSpawn();
  const pb = tools.openHolder('SELECT 1;', { run: b.run, verbosity: 'verbose' });
  b.calls[0].child.stdout.write('PF_HELD|2\n');
  await pb;
  assert.ok(b.calls[0].args.includes('VERBOSITY=verbose'));
  assert.ok(!b.calls[0].args.includes('VERBOSITY=sqlstate'));
});

test('sqlstates() returns the codes from stderr in order, and errors() is not part of any thrown message', async () => {
  const { run, calls } = fakeSpawn();
  const pending = tools.openHolder('SELECT 1;', { run, label: LABEL });
  const child = calls[0].child;
  child.stdout.write('PF_HELD|9\n');
  const holder = await pending;
  child.stderr.write('ERROR:  23503\n');
  child.stderr.write('ERROR:  40P01\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(holder.sqlstates(), ['23503', '40P01']);
  assert.match(holder.errors(), /23503/);
  const done = holder.commit();
  child.emit('close', 3);
  await assert.rejects(done, error => {
    assert.ok(error.message.includes(LABEL));
    assert.ok(error.message.includes('23503') && error.message.includes('40P01'));
    assert.ok(!error.message.includes('ERROR:'));
    assert.ok(!/SELECT|COMMIT/.test(error.message));
    return true;
  });
});

test('terminateLabelled rejects a label outside the pattern and cancelBackend needs an integer pid', () => {
  assert.throws(() => tools.terminateLabelled(["x'"], () => ''));
  assert.throws(() => tools.cancelBackend(1.5, () => ''));
  let sql = '';
  tools.terminateLabelled([LABEL], q => { sql = q; return ''; });
  assert.ok(sql.includes("'" + LABEL + "'"));
});

test('the default poller query kills with SIGKILL (source assertion, no injectable runner for spawnSync)', () => {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'scripts', 'deletion-race-tools.cjs'), 'utf8');
  const call = /spawnSync\(dockerExecutable\(\)[^;]*\);/.exec(source);
  assert.ok(call, 'defaultQuery spawnSync call not found');
  assert.match(call[0], /killSignal: 'SIGKILL'/);
});
