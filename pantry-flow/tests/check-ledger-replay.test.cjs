const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { classifyReplay, runReplayCheck, providerUrl } = require('../scripts/check-ledger-replay.cjs');
const { runSession } = require('../scripts/run-edge-local.cjs');

// Fake values only: no real provider, key or address appears in these fixtures.
const KEY = 're_fake_key_for_tests_0123456789';
const FROM = 'sender-fixture@fake-host.example';
const TO = 'receiver-fixture@fake-host.example';
const ID = 'msg-fixture-id-0001';

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fvb7-'));
function envFile(lines) {
  const dir = tempDir();
  const file = path.join(dir, 'ledger.env');
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  return file;
}
const goodEnv = () => envFile([`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`]);
const answer = (status, body = {}) => ({ status, text: async () => JSON.stringify(body) });
const scripted = answers => {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); const next = answers.shift(); if (!next) throw new Error('unexpected send'); return next; };
  return { fetch, calls };
};
const capture = () => { const lines = []; return { lines, log: line => lines.push(line) }; };
const run = async (answers, file = goodEnv()) => {
  const { fetch, calls } = scripted(answers);
  const out = capture();
  const waits = [];
  const code = await runReplayCheck({ envFile: file, fetch, log: out.log, sleep: async ms => { waits.push(ms); } });
  return { code, calls, waits, lines: out.lines };
};
const ok = (id = ID) => answer(200, { id });
const invalid = answer(409, { name: 'invalid_idempotent_request', message: 'x' });
const concurrent = answer(409, { name: 'concurrent_idempotent_requests', message: 'x' });
const step = (status, id, name) => ({ status, id, name });

test('the replay check refuses an env file inside the repository and any other provider URL', async () => {
  assert.equal(providerUrl, 'https://api.resend.com/emails');
  const inside = path.join(__dirname, '..', '.verification', 'fvb7-fixture.env');
  fs.mkdirSync(path.dirname(inside), { recursive: true });
  fs.writeFileSync(inside, `PF_LEDGER_API_KEY=${KEY}\nPF_LEDGER_FROM=${FROM}\nPF_LEDGER_TO=${TO}\n`);
  try {
    await assert.rejects(run([], inside), /inside the repository/u);
  } finally { fs.rmSync(inside, { force: true }); }
  await assert.rejects(run([], 'relative.env'), /absolute/u);
  await assert.rejects(run([], envFile([`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`, 'PF_LEDGER_URL=https://other-provider.example/emails'])), /PF_LEDGER_URL/u);
  await assert.rejects(run([], envFile([`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`, 'PF_LEDGER_URL=https://api.resend.com/emails'])), /PF_LEDGER_URL/u);
  await assert.rejects(run([], envFile([`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`])), /PF_LEDGER_TO/u);
});

test('the replay check strips a leading export, so an exported PF_LEDGER_URL is refused and exported values still load', async () => {
  const lines = [`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`];
  await assert.rejects(run([], envFile([...lines, 'export PF_LEDGER_URL=https://other-provider.example/emails'])), /PF_LEDGER_URL/u);
  await assert.rejects(run([], envFile([...lines, 'export   PF_LEDGER_URL=https://api.resend.com/emails'])), /PF_LEDGER_URL/u);
  const exported = await run([ok(), ok(), invalid], envFile(lines.map(line => `export ${line}`)));
  assert.equal(exported.code, 0, 'an exported file is parsed like a plain one');
});

test('the replay check refuses PF_LEDGER_URL in a YAML-style or exported line', async () => {
  const lines = [`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`];
  for (const extra of ['PF_LEDGER_URL: https://other-provider.example/emails', '  PF_LEDGER_URL : x', 'export PF_LEDGER_URL=x']) {
    await assert.rejects(run([], envFile([...lines, extra])), /PF_LEDGER_URL/u, extra);
  }
});

test('the replay check fails closed when the env file path cannot be resolved', async () => {
  const missing = path.join(tempDir(), 'secret-folder-name.env');
  await assert.rejects(run([], missing), error => /^the env file path could not be resolved \(ENOENT\)$/u.test(error.message) && !error.message.includes('secret-folder-name'));
});

test('the replay check refuses an env file under any directory that holds .git, as a directory or a file', async () => {
  for (const kind of ['directory', 'file']) {
    const root = tempDir();
    if (kind === 'directory') fs.mkdirSync(path.join(root, '.git')); else fs.writeFileSync(path.join(root, '.git'), 'gitdir: elsewhere\n');
    const nested = path.join(root, 'a', 'b');
    fs.mkdirSync(nested, { recursive: true });
    const file = path.join(nested, 'ledger.env');
    fs.writeFileSync(file, `PF_LEDGER_API_KEY=${KEY}
PF_LEDGER_FROM=${FROM}
PF_LEDGER_TO=${TO}
`);
    await assert.rejects(run([], file), /git checkout/u, kind);
  }
});

test('the replay check prints only the error code when the env file cannot be read, never the path', async () => {
  const dir = tempDir();
  const missing = path.join(dir, 'secret-folder-name.env');
  await assert.rejects(run([], missing), error => /ENOENT/u.test(error.message) && !error.message.includes(dir) && !error.message.includes('secret-folder-name'));
  await assert.rejects(run([], dir), error => /^the env file could not be read \([A-Z]+\)$/u.test(error.message) && !error.message.includes(dir));
});

test('the replay passes only on accepted, same-id repeat and 409 invalid_idempotent_request', async () => {
  const good = classifyReplay([step(200, ID), step(200, ID), step(409, undefined, 'invalid_idempotent_request')]);
  assert.deepEqual(good, { ok: true, problems: [], observed: { first: 200, repeat: 200, changed: 409, sameId: true } });
  const differentId = classifyReplay([step(200, ID), step(200, 'other'), step(409, undefined, 'invalid_idempotent_request')]);
  assert.equal(differentId.ok, false);
  assert.equal(differentId.observed.sameId, false);
  assert.equal(classifyReplay([step(200, ID), step(409, undefined, 'invalid_idempotent_request'), step(409, undefined, 'invalid_idempotent_request')]).ok, false);
  assert.equal(classifyReplay([step(200, ID), step(200, ID), step(422, undefined, 'validation_error')]).ok, false);
  assert.equal(classifyReplay([step(200, ID), step(200, ID), step(409, undefined, 'concurrent_idempotent_requests')]).ok, false);
  assert.equal(classifyReplay([step(200, undefined), step(200, undefined), step(409, undefined, 'invalid_idempotent_request')]).ok, false, 'no id is no proof of a replay');

  const live = await run([ok(), ok(), invalid]);
  assert.equal(live.code, 0);
  assert.equal(live.calls.length, 3);
  const keys = new Set(live.calls.map(call => call.init.headers['Idempotency-Key']));
  assert.equal(keys.size, 1);
  assert.match([...keys][0], /^fvb7-[0-9a-f-]{36}$/u);
  const [first, repeat, changed] = live.calls.map(call => call.init.body);
  assert.equal(first, repeat, 'send 2 is byte-identical');
  assert.notEqual(first, changed);
  const sent = JSON.parse(first);
  assert.deepEqual(Object.keys(sent).sort(), ['from', 'subject', 'text', 'to']);
  assert.deepEqual(sent.to, [TO]);
  assert.equal(sent.subject, [...keys][0]);
  assert.equal(sent.text, '{"kind":"fvb7_probe"}');
  assert.notEqual(JSON.parse(changed).text, sent.text);
  assert.ok(live.calls.every(call => call.url === 'https://api.resend.com/emails' && call.init.method === 'POST' && call.init.redirect === 'manual'));
  assert.ok(live.lines.some(line => /PASS/u.test(line)));
});

test('a changed payload that is accepted is reported as "the key does not bind the payload"', async () => {
  const result = await run([ok(), ok(), ok()]);
  assert.notEqual(result.code, 0);
  assert.ok(result.lines.some(line => line.includes('the key does not bind the payload')));
  assert.ok(!result.lines.some(line => /PASS/u.test(line)));
});

test('a 409 concurrent_idempotent_requests on the repeat is retried once, not a verdict', async () => {
  const retried = await run([ok(), concurrent, ok(), invalid]);
  assert.equal(retried.code, 0);
  assert.deepEqual(retried.waits, [2000]);
  assert.equal(retried.calls.length, 4);
  assert.equal(retried.calls[1].init.body, retried.calls[2].init.body);
  assert.ok(retried.lines.some(line => /repeat \(retry\)/u.test(line)));

  const changedRetried = await run([ok(), ok(), concurrent, invalid]);
  assert.equal(changedRetried.code, 0);
  assert.deepEqual(changedRetried.waits, [2000]);
  assert.ok(changedRetried.lines.some(line => /changed \(retry\)/u.test(line)));

  const twice = await run([ok(), concurrent, concurrent]);
  assert.notEqual(twice.code, 0, 'a second in-flight answer is no verdict and never loops');
  assert.deepEqual(twice.waits, [2000]);
  assert.equal(twice.calls.length, 3);
});

test('a refused first send ends the run with "the ledger does not accept" and no second send', async () => {
  const result = await run([answer(401, { name: 'restricted_api_key' })]);
  assert.notEqual(result.code, 0);
  assert.equal(result.calls.length, 1);
  assert.ok(result.lines.some(line => line.includes('the ledger does not accept')));
});

test('no output line contains the key or an address', async () => {
  const runs = [await run([ok(), ok(), invalid]), await run([ok(), ok(), ok()]), await run([answer(403, { name: 'x', message: `${KEY} ${TO}` })]), await run([ok(), concurrent, concurrent])];
  for (const { lines } of runs) {
    for (const line of lines) {
      assert.ok(!line.includes(KEY) && !line.includes(FROM) && !line.includes(TO) && !line.includes(ID) && !line.includes('@'), `leaked: ${line}`);
    }
  }
  const failing = capture();
  await assert.rejects(runReplayCheck({ envFile: envFile([`PF_LEDGER_API_KEY=${KEY}`, `PF_LEDGER_FROM=${FROM}`, `PF_LEDGER_TO=${TO}`, 'PF_LEDGER_URL=https://other.example/e']), fetch: async () => answer(200), log: failing.log, sleep: async () => {} }), error => !String(error.message).includes(KEY) && !String(error.message).includes(TO));
});

// ---- run-edge-local.cjs: the manual phone session ----

function sessionDeps({ failEdge = false, waitFor = 'enter', paused = false } = {}) {
  const calls = [];
  const lines = [];
  const deps = {
    paused,
    lock: { acquire: () => { calls.push('lock'); return 4242; }, release: () => calls.push('unlock') },
    startSink: async () => { calls.push('sink'); return { close: async () => { calls.push('sink-close'); } }; },
    startEdge: () => { calls.push('edge'); if (failEdge) throw new Error('serve failed'); return { stop: () => calls.push('edge-stop') }; },
    setAdmission: value => calls.push(`admission:${value}`),
    readAdmission: () => { calls.push('read'); return true; },
    wait: async () => { calls.push(`wait:${waitFor}`); return waitFor; },
    log: line => { calls.push(`log:${line}`); lines.push(line); },
  };
  return { deps, calls, lines };
}

test('the session opens admission only after the function is served', async () => {
  const { deps, calls } = sessionDeps();
  const code = await runSession(deps);
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    'lock', 'log:runner pid=4242', 'sink', 'edge', 'admission:false',
    'log:manual session open (admission open); press Enter to end',
    'wait:enter', 'edge-stop', 'sink-close', 'read', 'unlock', 'log:admission paused: true',
  ]);
});

test('the session re-pauses and closes the sink on Enter, on a signal and when startEdge throws', async () => {
  for (const reason of ['enter', 'SIGINT', 'SIGTERM']) {
    const { deps, calls } = sessionDeps({ waitFor: reason });
    assert.equal(await runSession(deps), 0);
    assert.ok(calls.includes('edge-stop') && calls.includes('sink-close') && calls.includes('unlock'), reason);
    assert.ok(calls.indexOf('edge-stop') < calls.indexOf('sink-close'));
  }
  const failing = sessionDeps({ failEdge: true });
  await assert.rejects(runSession(failing.deps), /serve failed/u);
  assert.ok(failing.calls.includes('admission:true'), 'startEdge threw: the session re-pauses itself');
  assert.ok(failing.calls.includes('sink-close'));
  assert.ok(failing.calls.includes('unlock'));
  assert.ok(!failing.calls.includes('admission:false'));
  assert.ok(!failing.calls.includes('edge-stop'));
});

test('session --paused never opens admission', async () => {
  const { deps, calls, lines } = sessionDeps({ paused: true });
  assert.equal(await runSession(deps), 0);
  assert.ok(!calls.includes('admission:false'));
  assert.ok(lines.includes('manual session open (admission paused); press Enter to end'));
});

test('a repeat still in flight after its retry ends the run with no verdict and no third send', async () => {
  const result = await run([ok(), concurrent, concurrent]);
  assert.notEqual(result.code, 0);
  assert.equal(result.calls.length, 3);
  assert.ok(result.lines.includes('no verdict: the repeat was still in flight; run again later'));
  const refused = await run([ok(), answer(500, { name: 'internal_server_error' })]);
  assert.notEqual(refused.code, 0);
  assert.equal(refused.calls.length, 2);
  assert.ok(refused.lines.includes('FAIL: the repeat was not accepted'));
});

test('a repeated signal during cleanup is ignored until the re-pause is done', async () => {
  const { deps, calls } = sessionDeps();
  let repeat;
  deps.guard = onRepeat => { repeat = onRepeat; calls.push('guard'); return () => calls.push('guard-release'); };
  deps.startEdge = () => ({ stop: () => { repeat(); calls.push('edge-stop'); } });
  assert.equal(await runSession(deps), 0);
  assert.ok(calls.includes('log:cleanup in progress; admission is re-paused before exit'));
  assert.ok(calls.indexOf('edge-stop') < calls.indexOf('guard-release') && calls.indexOf('guard') < calls.indexOf('edge-stop'));
  assert.ok(calls.indexOf('guard-release') < calls.indexOf('log:admission paused: true'));
});

test('cleanup failures are reported by step name next to the body error, and an open read-back fails the session', async () => {
  const stopThrows = sessionDeps();
  stopThrows.deps.startEdge = () => ({ stop: () => { throw new Error('secret-text-1'); } });
  stopThrows.deps.readAdmission = () => false;
  stopThrows.deps.wait = async () => { throw new Error('body failed'); };
  await assert.rejects(runSession(stopThrows.deps), /body failed/u);
  assert.ok(stopThrows.lines.includes('cleanup failed: stop the edge'));
  assert.ok(stopThrows.lines.includes('admission paused: false'));
  assert.ok(stopThrows.lines.includes('FAIL: admission is open; run node scripts/run-edge-local.cjs stop'));
  assert.ok(!stopThrows.lines.some(line => line.includes('secret-text-1')));

  const noEdge = sessionDeps({ failEdge: true });
  noEdge.deps.setAdmission = value => { noEdge.calls.push(`admission:${value}`); if (value) throw new Error('secret-text-2'); };
  await assert.rejects(runSession(noEdge.deps), /serve failed/u);
  assert.ok(noEdge.lines.includes('cleanup failed: re-pause admission'));
  assert.ok(noEdge.lines.includes('admission paused: true'));

  const open = sessionDeps();
  open.deps.readAdmission = () => false;
  assert.equal(await runSession(open.deps), 1);
  assert.ok(open.lines.includes('FAIL: admission is open; run node scripts/run-edge-local.cjs stop'));

  const stopOnly = sessionDeps();
  stopOnly.deps.startEdge = () => ({ stop: () => { throw new Error('x'); } });
  await assert.rejects(runSession(stopOnly.deps), /session cleanup failed/u);
});
