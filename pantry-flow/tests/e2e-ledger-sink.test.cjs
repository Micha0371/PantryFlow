const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { recordOf, startLedgerSink, readLedger } = require('../scripts/e2e-ledger-sink.cjs');

const body = (subject, payload) => JSON.stringify({ from: 'a@local.invalid', to: ['b@local.invalid'], subject, text: JSON.stringify(payload) });
const user = '11111111-1111-4111-8111-111111111111';

test('recordOf keeps only key, kind, user, request and time', () => {
  assert.deepEqual(recordOf(body('intent-g1', { user_id: user, request_id: 'g1', kind: 'intent' }), 5),
    { at: 5, key: 'intent-g1', kind: 'intent', user, request: 'g1' });
  assert.deepEqual(recordOf(body(`account-deleted-${user}`, { user_id: user, kind: 'account_deleted' }), 6),
    { at: 6, key: `account-deleted-${user}`, kind: 'account_deleted', user, request: null });
});

test('recordOf refuses anything that is not a ledger message', () => {
  for (const raw of ['', 'nope', '{}', JSON.stringify({ subject: 's', text: 'not json' }), body('s', { kind: 'intent' }), body('s', { user_id: user })]) {
    assert.equal(recordOf(raw), null);
  }
});

test('the sink answers 200, appends one line per message and answers 400 to junk', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-sink-'));
  const file = path.join(dir, 'nested', 'sink.jsonl');
  const sink = await startLedgerSink(0, file);
  const post = (payload) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port: sink.port, method: 'POST', path: '/emails', headers: { Authorization: 'Bearer secret-never-stored' } },
      res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.end(payload);
  });
  try {
    assert.equal(await post(body('intent-g1', { user_id: user, request_id: 'g1', kind: 'intent' })), 200);
    assert.equal(await post(body('outcome-g1', { user_id: user, request_id: 'g1', kind: 'committed' })), 200);
    assert.equal(await post('junk'), 400);
    assert.deepEqual(readLedger(file).map(record => [record.key, record.kind]), [['intent-g1', 'intent'], ['outcome-g1', 'committed']]);
    assert.ok(!fs.readFileSync(file, 'utf8').includes('secret-never-stored'), 'no header is stored');
  } finally { await sink.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an absent ledger file reads as an empty ledger', () => {
  assert.deepEqual(readLedger(path.join(os.tmpdir(), 'no-such-ledger-sink.jsonl')), []);
});

// KAN-219: the sink listens on one address, never the wildcard.
const net = require('node:net');
const { fork } = require('node:child_process');
const sinkScript = path.join(__dirname, '../scripts/e2e-ledger-sink.cjs');
// A non-loopback IPv4 address of this machine, or undefined (a wildcard listener would answer there, a loopback-only one must not).
const otherAddress = () => Object.values(os.networkInterfaces()).flat().find(entry => entry && entry.family === 'IPv4' && !entry.internal)?.address;
const connects = (host, port) => new Promise(resolve => {
  const socket = net.connect({ host, port });
  socket.setTimeout(2000);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
  socket.once('error', () => { socket.destroy(); resolve(false); });
});

test('the sink listens on loopback by default and refuses connections on another interface', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-sink-'));
  const sink = await startLedgerSink(0, path.join(dir, 's.jsonl'));
  try {
    assert.equal(sink.host, '127.0.0.1');
    assert.equal(await connects('127.0.0.1', sink.port), true);
    const other = otherAddress();
    if (other) assert.equal(await connects(other, sink.port), false, `a wildcard listener would answer on ${other}`);
    else t.diagnostic('no non-loopback IPv4 address: the other-interface check was skipped');
  } finally { await sink.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('an explicit bind address is the actual listening address', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-sink-'));
  const sink = await startLedgerSink(0, path.join(dir, 's.jsonl'), '127.0.0.1');
  try { assert.equal(sink.host, '127.0.0.1'); } finally { await sink.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a wildcard, IPv6 or host name is refused as a bind address and nothing listens', async () => {
  for (const bad of ['0.0.0.0', '::', '', 'localhost', null, 'host.docker.internal']) {
    await assert.rejects(() => startLedgerSink(0, path.join(os.tmpdir(), 'never-written.jsonl'), bad), /concrete IPv4/u, String(bad));
  }
});

// Starts the real sink as the runner does (forked, settings in the environment) and reports its ready message or its exit code.
const forkSink = (bind) => new Promise((resolve, reject) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-sink-'));
  const env = { ...process.env, PANTRY_E2E_SINK_PORT: '0', PANTRY_E2E_SINK_FILE: path.join(dir, 's.jsonl') };
  delete env.PANTRY_E2E_SINK_BIND;
  if (bind !== undefined) env.PANTRY_E2E_SINK_BIND = bind;
  const child = fork(sinkScript, { env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  let ready;
  let timedOut = false;
  const guard = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 10000);
  const clean = () => { clearTimeout(guard); fs.rmSync(dir, { recursive: true, force: true }); };
  child.once('error', error => { clean(); reject(error); });
  child.once('message', message => { ready = message; child.kill(); });
  child.once('exit', code => {
    clean();
    if (timedOut) reject(new Error('the forked sink neither reported ready nor exited within 10 s'));
    else resolve(ready ? { ready } : { exit: code });
  });
});

test('the forked sink binds the address in PANTRY_E2E_SINK_BIND, defaults to loopback and rejects a wildcard', async () => {
  const bound = await forkSink('127.0.0.1');
  assert.equal(bound.ready?.ready, true);
  assert.equal((await forkSink(undefined)).ready?.ready, true, 'unset = loopback');
  assert.deepEqual(await forkSink('0.0.0.0'), { exit: 1 });
});

// That the forked sink answers while the runner is blocked in spawnSync is tested through the actual runner (tests/e2e-runner-preflight.test.cjs).
