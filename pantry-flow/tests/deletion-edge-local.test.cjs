const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { edgeEnvText, sinkHost, issuer, redact, publishServeLog, waitForExit, processAlive, finishStop } = require('../scripts/run-edge-local.cjs');
const { edgeTests, runIntegration } = require('../scripts/run-local-db.cjs');
const { load } = require('./helpers.cjs');

const root = path.resolve(__dirname, '..');
// The harness is a TypeScript module of the integration tests; its imports of the stack are inert stubs here.
const loadHarness = () => load('tests/integration/deletion-harness.ts', {
  'node:test': {}, '@supabase/supabase-js': { createClient: () => ({}) },
  './local-stack': {}, './deletion-teardown': {}, '../../scripts/run-edge-local.cjs': { issuer: '', sinkPort: 0 }, '../../scripts/e2e-ledger-sink.cjs': {},
  '../../scripts/executables.cjs': {}, '../../scripts/deletion-race-tools.cjs': require('../scripts/deletion-race-tools.cjs'),
});
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const KEY = 'sb_secret_fixture_not_a_real_key';

test('edge env file holds only local-stack values: placeholders, the local issuer and the local secret key', () => {
  const text = edgeEnvText({ host: 'host.docker.internal', port: 54326, secretKey: KEY });
  const entries = Object.fromEntries(text.trim().split('\n').map(line => line.split(/=(.*)/su).slice(0, 2)));
  assert.deepEqual(Object.keys(entries).sort(), ['PF_LEDGER_API_KEY', 'PF_LEDGER_FROM', 'PF_LEDGER_TO', 'PF_LEDGER_URL', 'PF_PUBLIC_AUTH_ISSUER', 'PF_SERVICE_SECRET_KEY']);
  assert.equal(entries.PF_SERVICE_SECRET_KEY, KEY);
  assert.equal(entries.PF_PUBLIC_AUTH_ISSUER, issuer);
  assert.equal(entries.PF_LEDGER_URL, 'http://host.docker.internal:54326/emails');
  assert.doesNotMatch(text, /resend|re_[A-Za-z0-9]{8}|eyJ|supabase\.co/iu, 'no hosted URL, provider key or JWT');
  assert.match(entries.PF_LEDGER_FROM, /\.invalid$/u);
  assert.match(entries.PF_LEDGER_TO, /\.invalid$/u);
  assert.doesNotMatch(text, /DENO_TLS_CA_STORE/u);
});

test('edge env file adds the system CA store only when a local CA certificate is supplied', () => {
  assert.match(edgeEnvText({ host: 'h', systemStore: true, secretKey: KEY }), /^DENO_TLS_CA_STORE=mozilla,system$/mu);
});

test('edge env file refuses a missing or non-secret service key without echoing the value', () => {
  for (const value of [undefined, '', 'eyJhbGciOi.payload.signature', 'sb_publishable_fixture_not_a_real_key']) {
    assert.throws(() => edgeEnvText({ host: 'h', secretKey: value }), error => {
      assert.match(error.message, /sb_secret_/u);
      if (typeof value === 'string' && value !== '') assert.equal(error.message.includes(value), false);
      return true;
    });
  }
});

test('redact masks a secret key and a JWT but leaves other text alone', () => {
  const masked = redact(`x ${KEY} y sb_secret_abc-DEF_1 z eyJaaa.bbb.ccc plain`);
  assert.equal(masked.includes('sb_secret_'), false);
  assert.equal(masked.includes('eyJ'), false);
  assert.equal(masked, 'x <secret-key> y <secret-key> z <jwt> plain');
});

test('a process that exits without stop() still leaves a redacted serve.log, never the raw text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-log-'));
  try {
    const raw = path.join(dir, 'serve.raw.log');
    const out = path.join(dir, 'serve.log');
    fs.writeFileSync(raw, `Serving functions\nkey ${KEY} token eyJaaa.bbb.ccc\nlast line\n`);
    const script = "const m = require(process.argv[1]); m.publishOnExit(process.argv[2], process.argv[3]); process.exit(0);";
    const result = spawnSync(process.execPath, ['-e', script, path.join(root, 'scripts/run-edge-local.cjs'), raw, out], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const published = fs.readFileSync(out, 'utf8');
    assert.equal(published, 'Serving functions\nkey <secret-key> token <jwt>\nlast line\n');
    assert.equal(published.includes('sb_secret_'), false);
    assert.ok(fs.readFileSync(raw, 'utf8').includes(KEY), 'the raw file is untouched');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('publishServeLog rewrites the log from the raw file each time and tolerates a missing raw file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-log-'));
  try {
    const raw = path.join(dir, 'serve.raw.log');
    const out = path.join(dir, 'serve.log');
    assert.doesNotThrow(() => publishServeLog(raw, out));
    fs.writeFileSync(raw, `a ${KEY}\n`);
    publishServeLog(raw, out);
    fs.appendFileSync(raw, `late ${KEY}\n`);
    publishServeLog(raw, out);
    assert.equal(fs.readFileSync(out, 'utf8'), 'a <secret-key>\nlate <secret-key>\n');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the publish-log command redacts the raw log into serve.log, prints nothing from it and tolerates a missing raw log', () => {
  const script = path.join(root, 'scripts/run-edge-local.cjs');
  // PF_EDGE_OUT_DIR points the command at a temp dir, so the real .verification/edge files are never touched.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-out-'));
  const run = (...extra) => spawnSync(process.execPath, [script, 'publish-log', ...extra], { encoding: 'utf8', env: { ...process.env, PF_EDGE_OUT_DIR: dir } });
  try {
    const missing = run();
    assert.equal(missing.status, 0, missing.stderr);
    fs.writeFileSync(path.join(dir, 'serve.raw.log'), `Serving functions\nkey ${KEY} token eyJaaa.bbb.ccc\n`);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(path.join(dir, 'serve.log'), 'utf8'), 'Serving functions\nkey <secret-key> token <jwt>\n');
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.includes('sb_secret_'), false);
    assert.notEqual(run('extra').status, 0, 'extra arguments are refused');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stop publishes the redacted log and removes the exit fallback even when diagnostics capture throws', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-log-'));
  try {
    const raw = path.join(dir, 'serve.raw.log');
    const out = path.join(dir, 'serve.log');
    fs.writeFileSync(raw, `key ${KEY}\n`);
    const steps = [];
    const boom = new Error('capture failed');
    assert.throws(() => finishStop({
      capture: () => { throw boom; },
      kill: () => steps.push('kill'),
      publish: () => { steps.push('publish'); publishServeLog(raw, out); },
      unregister: () => steps.push('unregister'),
    }), error => error === boom);
    assert.deepEqual(steps, ['publish', 'unregister']);
    assert.equal(fs.readFileSync(out, 'utf8'), 'key <secret-key>\n');
    // A publish error does not mask the original one, and the fallback is still removed.
    const unregistered = [];
    assert.throws(() => finishStop({
      capture: () => { throw boom; }, kill: () => {}, publish: () => { throw new Error('publish failed'); }, unregister: () => unregistered.push(1),
    }), error => error === boom);
    assert.deepEqual(unregistered, [1]);
    // On the normal path the order is capture, kill, publish, unregister.
    const order = [];
    finishStop({ capture: () => order.push('capture'), kill: () => order.push('kill'), publish: () => order.push('publish'), unregister: () => order.push('unregister') });
    assert.deepEqual(order, ['capture', 'kill', 'publish', 'unregister']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('processAlive: EPERM means the process exists, ESRCH means it is gone', () => {
  const failing = code => () => { throw Object.assign(new Error('x'), { code }); };
  assert.equal(processAlive(7, () => true), true);
  assert.equal(processAlive(7, failing('EPERM')), true);
  assert.equal(processAlive(7, failing('ESRCH')), false);
  assert.equal(processAlive(7, () => { throw new Error('no code'); }), false);
});

test('waitForExit polls until the process is gone and gives up after the bound', () => {
  let polls = 0;
  waitForExit(1, 2000, () => ++polls < 3);
  assert.equal(polls, 3);
  const started = Date.now();
  waitForExit(1, 120, () => true);
  assert.ok(Date.now() - started >= 100 && Date.now() - started < 1500);
});

test('the ledger sink host is the Docker Desktop name, the stack gateway on Linux, or an explicit override', () => {
  const never = () => { throw new Error('must not inspect'); };
  assert.equal(sinkHost('win32', {}, never), 'host.docker.internal');
  assert.equal(sinkHost('darwin', {}, never), 'host.docker.internal');
  assert.equal(sinkHost('linux', { PF_EDGE_SINK_HOST: '10.1.2.3' }, never), '10.1.2.3');
  assert.equal(sinkHost('linux', {}, () => ({ stdout: '172.18.0.1 \n' })), '172.18.0.1');
  assert.throws(() => sinkHost('linux', {}, () => ({ stdout: '' })), /PF_EDGE_SINK_HOST/u);
});

const RACE_FILE = 'tests/integration/deletion-races.integration.ts';
const EDGE_FILE = 'tests/integration/deletion-edge.integration.ts';

test('both deletion Edge files are in test:integration and the runner serves the function for either', () => {
  const { scripts } = JSON.parse(read('package.json'));
  const listed = scripts['test:integration'].split(/\s+/u);
  assert.equal(listed.indexOf(RACE_FILE), listed.indexOf(EDGE_FILE) + 1, 'the race file follows the edge file');
  assert.deepEqual(edgeTests, [EDGE_FILE, RACE_FILE]);
  assert.match(read('scripts/run-local-db.cjs'), /files\.some\(file => edgeTests\.includes\(file\)\)/u);
  assert.match(read('supabase/config.toml'), /\[functions\.delete-account\]\s+verify_jwt = true/u);
});

test('the function is served when only the race file is selected', () => {
  const calls = [];
  const withEdgeFunction = run => { calls.push('served'); return run(); };
  // A file outside the Edge list runs without serving; the injected stub is never called for it.
  assert.equal(runIntegration([RACE_FILE], {}, { withEdgeFunction, runChild: () => 0 }), 0);
  assert.deepEqual(calls, ['served']);
  assert.equal(runIntegration(['tests/integration/behavior.integration.ts'], {}, { withEdgeFunction, runChild: () => 0 }), 0);
  assert.deepEqual(calls, ['served']);
});

test('a sink park released later than 4 000 ms after the intent arrived fails the test', async () => {
  let clock = 1000;
  const { parkAtSink, sinkBehaviourOf } = loadHarness();
  const user = '11111111-1111-4111-8111-111111111111';
  const park = parkAtSink(user, () => clock);
  const intent = { kind: 'intent', user };
  const answered = sinkBehaviourOf(user)(intent);
  assert.equal(await park.reached, intent);
  clock += 4001;
  assert.throws(() => park.release(), /^Error: sink park exceeded 4000 ms$/u);
  assert.equal(await answered, 200, 'the held call is still answered, so no request hangs');
  assert.equal(park.retries(), 0);
  // Within the budget it releases quietly; a second intent counts as a retry.
  const second = '22222222-2222-4222-8222-222222222222';
  const quick = parkAtSink(second, () => clock);
  const held = sinkBehaviourOf(second)({ kind: 'intent', user: second });
  clock += 4000;
  quick.release(503);
  assert.equal(await held, 503);
  await sinkBehaviourOf(second)({ kind: 'intent', user: second });
  assert.equal(quick.retries(), 1);
});

test('a park that nobody releases opens its gate after 4 000 ms and release() then reports the overrun', async () => {
  const { parkAtSink, sinkBehaviourOf } = loadHarness();
  const user = '33333333-3333-4333-8333-333333333333';
  const timers = [];
  const park = parkAtSink(user, () => 1000, (run, ms) => { timers.push({ run, ms }); return { unref: () => timers.at(-1).unref = true }; });
  const answered = sinkBehaviourOf(user)({ kind: 'intent', user });
  await park.reached;
  assert.deepEqual(timers.map(timer => [timer.ms, timer.unref]), [[4000, true]], 'one unref\'d timer, started when the intent arrived');
  timers[0].run(); // the test failed before releasing
  assert.equal(await answered, 200, 'the held call is answered, so the function does not hang');
  assert.throws(() => park.release(), /^Error: sink park exceeded 4000 ms$/u);
  // A park released in time never trips a late timer.
  const second = '44444444-4444-4444-8444-444444444444';
  const quick = parkAtSink(second, () => 1000, (run, ms) => { timers.push({ run, ms }); return { unref: () => {} }; });
  const held = sinkBehaviourOf(second)({ kind: 'intent', user: second });
  quick.release(503);
  timers.at(-1).run();
  assert.equal(await held, 503);
  assert.doesNotThrow(() => quick.release(503));
});
