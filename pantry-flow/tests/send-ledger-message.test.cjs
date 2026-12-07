'use strict';
// Task 11d: the owner-run ledger send CLI. Only unit tests with injected fetch and fs, fake values and https fake hosts;
// the script itself is never run against the network here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');
const cli = require('../scripts/send-ledger-message.cjs');

const protocol = load('supabase/functions/delete-account/protocol.ts');
const U = 'aaaaaaaa-1111-4222-8333-444444444444';
const G = 'bbbbbbbb-1111-4222-8333-555555555555';
const OUTSIDE = path.resolve(path.parse(process.cwd()).root, 'owner-secrets', 'ledger.env');
const KEY = 'fake-api-key-1234567890';
const FROM = 'ledger-from@fake-sender.example';
const TO = 'ledger-to@fake-inbox.example';
const ENV = `PF_LEDGER_API_KEY=${KEY}\nPF_LEDGER_FROM=${FROM}\nPF_LEDGER_TO=${TO}\n`;

function harness({ env = ENV, statuses = [200], gitAt = [], readError, realpathError } = {}) {
  const lines = [];
  const reads = [];
  const calls = [];
  const sleeps = [];
  let next = 0;
  return {
    lines, reads, calls, sleeps,
    options: {
      log: line => lines.push(String(line)),
      sleep: async ms => { sleeps.push(ms); },
      fs: { readFileSync: file => { reads.push(file); if (readError) throw readError; return env; }, realpathSync: file => { if (realpathError) throw realpathError; return file; }, existsSync: file => gitAt.includes(file) },
      fetch: async (url, init) => {
        calls.push({ url, init });
        const status = statuses[Math.min(next++, statuses.length - 1)];
        if (status === 0) throw new Error(`network down for ${KEY} ${TO}`);
        return { status, body: { cancel: async () => {} } };
      },
    },
  };
}
const argvFor = file => ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', file];
const field = (lines, name) => lines.find(line => line.startsWith(`${name}: `))?.slice(name.length + 2);

test('the send strips a leading export, so an exported PF_LEDGER_URL is refused and exported values still load', async () => {
  const withUrl = harness({ env: `${ENV}export PF_LEDGER_URL=https://fake-host.example/emails
` });
  assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...withUrl.options }), 1);
  assert.equal(withUrl.calls.length, 0);
  assert.ok(withUrl.lines.some(line => line.includes('PF_LEDGER_URL')));
  const exported = harness({ env: ENV.split('\n').filter(Boolean).map(line => `export ${line}`).join('\n') });
  assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...exported.options }), 0, exported.lines.join('\n'));
});

test('the send refuses PF_LEDGER_URL in a YAML-style or exported line', async () => {
  for (const extra of ['PF_LEDGER_URL: https://fake-host.example/emails', '  PF_LEDGER_URL : x', 'export PF_LEDGER_URL=x']) {
    const h = harness({ env: `${ENV}${extra}
` });
    assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...h.options }), 1, extra);
    assert.equal(h.calls.length, 0);
    assert.ok(h.lines.some(line => line.includes('PF_LEDGER_URL')), extra);
  }
});

test('the send fails closed when the env file path cannot be resolved, naming only the code', async () => {
  const h = harness({ realpathError: Object.assign(new Error(`EPERM: ${OUTSIDE}`), { code: 'EPERM' }) });
  assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...h.options }), 2);
  assert.ok(h.lines.some(line => line.includes('could not be resolved (EPERM)')));
  assert.ok(h.lines.every(line => !line.includes('owner-secrets')));
  assert.equal(h.reads.length, 0);
});

test('the send refuses an env file under any directory that holds .git and reads nothing', async () => {
  const dir = path.dirname(OUTSIDE);
  for (const gitAt of [[path.join(dir, '.git')], [path.join(path.dirname(dir), '.git')], [path.join(path.parse(dir).root, '.git')]]) {
    const h = harness({ gitAt });
    assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...h.options }), 2, gitAt.join());
    assert.equal(h.reads.length, 0);
    assert.equal(h.calls.length, 0);
    assert.ok(h.lines.some(line => /git checkout/u.test(line)));
  }
});

test('the send prints only the error code when the env file cannot be read, never the path', async () => {
  const h = harness({ readError: Object.assign(new Error(`ENOENT: no such file or directory, open '${OUTSIDE}'`), { code: 'ENOENT' }) });
  assert.equal(await cli.run({ argv: argvFor(OUTSIDE), ...h.options }), 1);
  assert.ok(h.lines.some(line => line.includes('ENOENT')));
  assert.ok(h.lines.every(line => !line.includes('owner-secrets') && !line.includes('ledger.env')), h.lines.join('\n'));
  assert.equal(h.calls.length, 0);
});

test('the dry run prints key and body and never calls fetch or reads a file', async () => {
  const h = harness();
  const code = await cli.run({ argv: ['--kind', 'intent', '--user', U, '--request', G], ...h.options });
  assert.equal(code, 0);
  assert.equal(field(h.lines, 'key'), `intent-${G}`);
  assert.equal(field(h.lines, 'body'), JSON.stringify({ user_id: U, request_id: G, kind: 'intent' }));
  assert.equal(h.calls.length, 0);
  assert.equal(h.reads.length, 0);
});

test('the send refuses an env file inside the repository and a file that sets PF_LEDGER_URL', async () => {
  const inside = harness();
  const insideFile = path.resolve(__dirname, '..', '..', 'ledger.env');
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', insideFile], ...inside.options }), 2);
  assert.equal(inside.calls.length, 0);
  assert.equal(inside.reads.length, 0);
  const relative = harness();
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', 'ledger.env'], ...relative.options }), 2);
  const noFile = harness();
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply'], ...noFile.options }), 2);
  const withUrl = harness({ env: `${ENV}PF_LEDGER_URL=https://fake-host.example/emails\n` });
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', OUTSIDE], ...withUrl.options }), 1);
  assert.equal(withUrl.calls.length, 0);
  assert.ok(withUrl.lines.some(line => line.includes('PF_LEDGER_URL')));
  const missing = harness({ env: `PF_LEDGER_API_KEY=${KEY}\nPF_LEDGER_FROM=${FROM}\n` });
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', OUTSIDE], ...missing.options }), 1);
  assert.ok(missing.lines.some(line => line.includes('PF_LEDGER_TO')));
  assert.equal(missing.calls.length, 0);
});

test('the body equals the function builders\' output byte for byte', async () => {
  const cases = [
    [['--kind', 'intent', '--user', U, '--request', G], protocol.ledgerMessage({ userId: U, requestId: G, kind: 'intent' })],
    [['--kind', 'committed', '--user', U, '--request', G], protocol.ledgerMessage({ userId: U, requestId: G, kind: 'committed' })],
    [['--kind', 'not_committed', '--user', U, '--request', G], protocol.ledgerMessage({ userId: U, requestId: G, kind: 'not_committed' })],
    [['--kind', 'account_deleted', '--user', U], protocol.ledgerMessage({ userId: U, kind: 'account_deleted' })],
  ];
  for (const [argv, expected] of cases) {
    const dry = harness();
    assert.equal(await cli.run({ argv, ...dry.options }), 0);
    assert.equal(field(dry.lines, 'key'), expected.key);
    assert.equal(field(dry.lines, 'body'), expected.body);
    const sent = harness();
    assert.equal(await cli.run({ argv: [...argv, '--apply', '--env-file', OUTSIDE], ...sent.options }), 0);
    assert.equal(sent.calls.length, 1);
    assert.equal(sent.calls[0].url, 'https://api.resend.com/emails');
    assert.equal(sent.calls[0].init.headers['Idempotency-Key'], expected.key);
    const payload = JSON.parse(sent.calls[0].init.body);
    assert.equal(payload.text, expected.body);
    assert.equal(payload.subject, expected.key);
    assert.deepEqual([payload.from, payload.to], [FROM, [TO]]);
  }
});

test('--op 2 gives outcome-<g>-op-2 with the unchanged body', async () => {
  for (const kind of ['committed', 'not_committed']) {
    const h = harness();
    assert.equal(await cli.run({ argv: ['--kind', kind, '--user', U, '--request', G, '--op', '2'], ...h.options }), 0);
    const expected = protocol.operatorOutcomeMessage(U, G, kind, 2);
    assert.equal(field(h.lines, 'key'), `outcome-${G}-op-2`);
    assert.equal(field(h.lines, 'key'), expected.key);
    assert.equal(field(h.lines, 'body'), protocol.ledgerMessage({ userId: U, requestId: G, kind }).body);
    assert.equal(field(h.lines, 'body'), expected.body);
  }
  for (const argv of [
    ['--kind', 'intent', '--user', U, '--request', G, '--op', '2'],
    ['--kind', 'account_deleted', '--user', U, '--op', '2'],
    ['--kind', 'committed', '--user', U, '--request', G, '--op', '0'],
    ['--kind', 'committed', '--user', U, '--request', G, '--op', '1.5'],
    ['--kind', 'committed', '--user', U, '--request', G, '--op', '9007199254740993'],
  ]) {
    const h = harness();
    assert.equal(await cli.run({ argv, ...h.options }), 2, argv.join(' '));
    assert.equal(h.calls.length, 0);
  }
});

test('an upper-case UUID is lower-cased and an invalid one refused', async () => {
  const h = harness();
  assert.equal(await cli.run({ argv: ['--kind', 'intent', '--user', U.toUpperCase(), '--request', G.toUpperCase()], ...h.options }), 0);
  assert.equal(field(h.lines, 'key'), `intent-${G}`);
  assert.equal(field(h.lines, 'body'), JSON.stringify({ user_id: U, request_id: G, kind: 'intent' }));
  const zero = '00000000-0000-0000-0000-000000000000';
  for (const argv of [
    ['--kind', 'intent', '--user', 'not-a-uuid', '--request', G],
    ['--kind', 'intent', '--user', U, '--request', 'nope'],
    ['--kind', 'intent', '--user', zero, '--request', G],
    ['--kind', 'intent', '--user', U, '--request', zero],
    ['--kind', 'intent', '--user', U],
    ['--kind', 'account_deleted', '--user', U, '--request', G],
    ['--kind', 'other', '--user', U],
    ['--user', U],
    ['--kind', 'account_deleted'],
    ['--kind', 'account_deleted', '--user', U, '--bogus', 'x'],
  ]) {
    const bad = harness();
    assert.equal(await cli.run({ argv, ...bad.options }), 2, argv.join(' '));
    assert.equal(bad.calls.length, 0);
    assert.equal(bad.reads.length, 0);
  }
});

test('a final 409 is reported as key reuse or in flight', async () => {
  const h = harness({ statuses: [409] });
  const code = await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', OUTSIDE], ...h.options });
  assert.equal(code, 1);
  assert.equal(h.calls.length, 3);
  assert.deepEqual(h.lines.filter(line => line.startsWith('attempt ')), ['attempt 1: 409', 'attempt 2: 409', 'attempt 3: 409']);
  assert.ok(h.lines.some(line => line.includes('key already used with a different payload, or still in flight')));
  const ok = harness({ statuses: [503, 200] });
  assert.equal(await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', OUTSIDE], ...ok.options }), 0);
  assert.deepEqual(ok.lines.filter(line => line.startsWith('attempt ')), ['attempt 1: 503', 'attempt 2: 200']);
  assert.ok(ok.lines.some(line => line.startsWith('verdict: accepted')));
});

test('no output line contains the key or an address', async () => {
  for (const statuses of [[200], [409], [0], [401]]) {
    const h = harness({ statuses });
    await cli.run({ argv: ['--kind', 'account_deleted', '--user', U, '--apply', '--env-file', OUTSIDE], ...h.options });
    assert.ok(h.lines.length > 0);
    for (const line of h.lines) {
      for (const secret of [KEY, FROM, TO, 'fake-sender.example', 'fake-inbox.example']) assert.ok(!line.includes(secret), `${statuses}: ${line}`);
    }
  }
});

test('the guide cites exactly the flags the script accepts', () => {
  const guide = fs.readFileSync(path.resolve(__dirname, '..', '..', 'docs', 'release-readiness', '2026-12-06-in-app-deletion-operator-guide.md'), 'utf8');
  const cited = new Set();
  for (const line of guide.split(/\r?\n/u)) {
    if (line.includes('send-ledger-message.cjs')) for (const flag of line.match(/--[a-z][a-z-]*/gu) ?? []) cited.add(flag);
  }
  assert.deepEqual([...cited].sort(), [...cli.FLAGS].sort());
  assert.ok(!/provisional|not yet written/iu.test(guide.split(/\r?\n/u).filter(line => line.includes('send-ledger-message.cjs')).join('\n')));
});
