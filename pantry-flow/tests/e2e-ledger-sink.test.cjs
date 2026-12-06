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

// KAN-74 gate defect: the runner blocks its event loop in spawnSync for every Maestro flow, so an in-process sink never answers.
// The sink child must answer while its parent is blocked. No Docker; the poster is a second forked process.
test('the forked sink answers while the parent event loop is blocked in spawnSync', async () => {
  const { fork, spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-sink-fork-'));
  const file = path.join(dir, 'sink.jsonl');
  const children = [];
  try {
    const sink = fork(path.join(__dirname, '../scripts/e2e-ledger-sink.cjs'), { env: { ...process.env, PANTRY_E2E_SINK_PORT: '0', PANTRY_E2E_SINK_FILE: file }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    children.push(sink);
    const { port } = await new Promise((resolve, reject) => { sink.once('message', resolve); sink.once('error', reject); sink.once('exit', c => reject(Error(`sink exited ${c}`))); });
    assert.ok(port > 0);
    const posterFile = path.join(dir, 'poster.cjs');
    fs.writeFileSync(posterFile, `
      const http = require('node:http');
      const raw = JSON.stringify({ subject: 'intent-g1', text: JSON.stringify({ user_id: ${JSON.stringify(user)}, request_id: 'g1', kind: 'intent' }) });
      process.once('message', () => {
        const req = http.request({ hostname: '127.0.0.1', port: ${port}, method: 'POST', path: '/emails' }, res => { res.resume(); res.on('end', () => process.send({ status: res.statusCode, at: Date.now() })); });
        req.end(raw);
      });
      setInterval(() => {}, 1000);
      process.send({ ready: true });`);
    const poster = fork(posterFile, { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    children.push(poster);
    const next = () => new Promise((resolve, reject) => { poster.once('message', resolve); poster.once('exit', c => reject(Error(`poster exited ${c}`))); });
    await next();
    const answer = next();
    poster.send('go');
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 400)']);
    const unblocked = Date.now();
    const { status, at } = await answer;
    assert.equal(status, 200);
    assert.ok(at < unblocked, 'the sink answered before the parent was unblocked');
    assert.deepEqual(readLedger(file).map(record => [record.key, record.kind]), [['intent-g1', 'intent']]);
  } finally {
    for (const child of children) child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
