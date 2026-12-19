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

// That the forked sink answers while the runner is blocked in spawnSync is tested through the actual runner (tests/e2e-runner-preflight.test.cjs).
