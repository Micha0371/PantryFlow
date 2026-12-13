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
    "SET application_name='" + LABEL + "'; BEGIN; SET LOCAL idle_in_transaction_session_timeout='15s'; SET LOCAL lock_timeout='3s'; SELECT 1; SET LOCAL lock_timeout=DEFAULT; SELECT 'PF_HELD', pg_backend_pid();",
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

test('maskQuery masks literals, collapses whitespace and caps at 160', () => {
  assert.equal(tools.maskQuery("UPDATE t SET a='secret' WHERE b = 'x''y'\n   AND c=1"), "UPDATE t SET a='…' WHERE b = '…' AND c=1");
  assert.equal(tools.maskQuery('SELECT ' + 'x'.repeat(300)).length, 160);
  assert.equal(tools.maskQuery("SELECT 'abc"), "SELECT '…");
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('a lock wait names 55P03 and the blockers sampled while waiting', async () => {
  const { run, calls } = fakeSpawn();
  const blocker = '4242|pf_race_' + 'b'.repeat(32) + "|idle in transaction|5300|SELECT 1 FROM t WHERE a='k|v' FOR UPDATE";
  const query = sql => (sql.includes('pg_blocking_pids') ? blocker : '');
  const pending = tools.openHolder('SELECT 1;', { run, label: LABEL, query, sampleAfterMs: 20, markerMs: 1000 });
  const child = calls[0].child;
  child.stdout.write('SET\nBEGIN\nSET\n');
  await wait(80);
  child.stderr.write('ERROR:  55P03: canceling statement due to lock timeout\n');
  child.emit('close', 3);
  await assert.rejects(pending, error => {
    assert.match(error.message, /never reported the held marker/);
    assert.match(error.message, /sqlstates: 55P03/);
    assert.match(error.message, /psql: connected/);
    assert.match(error.message, /blockers: 4242 pf_race_b{32} idle in transaction 5300ms "SELECT 1 FROM t WHERE a='…' FOR UPDATE"/);
    assert.doesNotMatch(error.message, /canceling statement/);
    return true;
  });
});

test('a holder with no psql output says so and reports no blockers', async () => {
  const { run } = fakeSpawn();
  await assert.rejects(
    tools.openHolder('SELECT 1;', { run, label: LABEL, query: () => '', markerMs: 150, sampleAfterMs: 20 }),
    error => {
      assert.match(error.message, /psql: no output/);
      assert.match(error.message, /blockers: none/);
      assert.match(error.message, /after 1\d\d ms/);
      return true;
    },
  );
});

test('every holder failure path terminates the labelled backend, even when terminate fails', async () => {
  const terminates = [];
  const record = sql => { if (sql.includes('pg_terminate_backend')) terminates.push(sql); return ''; };
  // (a) marker timeout
  const a = fakeSpawn();
  await assert.rejects(tools.openHolder('SELECT 1;', { run: a.run, label: LABEL, query: record, markerMs: 60, sampleAfterMs: 20 }), /never reported the held marker/);
  assert.equal(terminates.length, 1);
  assert.ok(terminates[0].includes(LABEL));
  // (b) did not close
  const b = fakeSpawn();
  const pending = tools.openHolder('SELECT 1;', { run: b.run, label: LABEL, query: record, closeMs: 60 });
  b.calls[0].child.stdin.end = () => {};
  b.calls[0].child.stdout.write('PF_HELD|7\n');
  const holder = await pending;
  await assert.rejects(holder.commit(), /did not close/);
  assert.equal(terminates.length, 2);
  assert.ok(terminates[1].includes(LABEL));
  // (c) terminate itself throws: the real error survives
  const c = fakeSpawn();
  const throwing = sql => { if (sql.includes('pg_terminate_backend')) throw new Error('boom'); return ''; };
  let attempted = 0;
  const counting = sql => { if (sql.includes('pg_terminate_backend')) attempted += 1; return throwing(sql); };
  await assert.rejects(tools.openHolder('SELECT 1;', { run: c.run, label: LABEL, query: counting, markerMs: 60, sampleAfterMs: 20 }), /never reported the held marker/);
  assert.equal(attempted, 1, 'the throwing terminate call was attempted');
});

test('assertRaceLocksFree names leftover holders', async () => {
  const query = () => 'pf_race_' + 'c'.repeat(32);
  await assert.rejects(tools.assertRaceLocksFree({ query, ms: 0, sleep: noSleep }), /race holders left behind: pf_race_c{32}/);
});

test('assertRaceLocksFree reports a locked admission row with the probe diagnostic', async () => {
  const open = () => Promise.reject(new Error('holder pf_race_x never reported the held marker after 3100 ms (sqlstates: 55P03; psql: connected; blockers: none)'));
  await assert.rejects(tools.assertRaceLocksFree({ query: () => '', open, ms: 0, sleep: noSleep }), /^Error: the admission row is still locked after the test: holder .*sqlstates: 55P03/);
});

test('assertRaceLocksFree opens the admission probe and rolls it back', async () => {
  const opened = [];
  let rolledBack = 0;
  const open = async statements => { opened.push(statements); return { rollback: async () => { rolledBack += 1; } }; };
  await tools.assertRaceLocksFree({ query: () => '', open, ms: 0, sleep: noSleep });
  assert.deepEqual(opened, [tools.ADMISSION_PROBE]);
  assert.equal(rolledBack, 1);
});
