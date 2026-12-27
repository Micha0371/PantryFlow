const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { edgeEnvText, sinkHost, sinkBindHost, issuer, redact, publishServeLog, waitForExit, processAlive, teardown, stopSteps, stopDeps, repauseAdmission, withEdgeFunction, runSession, signalGuard, spawnServe } = require('../scripts/run-edge-local.cjs');
const { EventEmitter } = require('node:events');
const { edgeTests, runIntegration, runLocal } = require('../scripts/run-local-db.cjs');
const { load } = require('./helpers.cjs');

const root = path.resolve(__dirname, '..');
// The harness is a TypeScript module of the integration tests; its imports of the stack are inert stubs here.
const loadHarness = (edge = {}, stack = {}) => load('tests/integration/deletion-harness.ts', {
  'node:test': {}, '@supabase/supabase-js': { createClient: () => ({}) },
  './local-stack': stack, './deletion-teardown': {}, '../../scripts/run-edge-local.cjs': { issuer: '', sinkPort: 0, sinkBindHost: () => '127.0.0.1', ...edge }, '../../scripts/e2e-ledger-sink.cjs': {},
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

const STEP_ORDER = ['capture', 'kill 42', 'wait 42', 'publish', 'unregister', 'rm', 'repause'];
// Fakes for the six functions behind stop(); `overrides` replaces single steps.
const fakeStopDeps = (calls, overrides = {}) => ({
  captureDiagnostics: () => calls.push('capture'),
  killTree: pid => calls.push(`kill ${pid}`),
  waitForExit: pid => calls.push(`wait ${pid}`),
  publishServeLog: () => calls.push('publish'),
  removeContainer: () => calls.push('rm'),
  repauseAdmission: () => calls.push('repause'),
  ...overrides,
});

test('stop teardown runs all seven steps in order after a diagnostics error, publishes the redacted log and rethrows the first error', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-log-'));
  try {
    const raw = path.join(dir, 'serve.raw.log');
    const out = path.join(dir, 'serve.log');
    fs.writeFileSync(raw, `key ${KEY}\n`);
    const calls = [];
    const boom = new Error('capture failed');
    const deps = fakeStopDeps(calls, {
      captureDiagnostics: () => { calls.push('capture'); throw boom; },
      publishServeLog: () => { calls.push('publish'); publishServeLog(raw, out); },
    });
    assert.throws(() => teardown(stopSteps(42, () => calls.push('unregister'), deps)), error => error === boom);
    assert.deepEqual(calls, STEP_ORDER);
    assert.equal(fs.readFileSync(out, 'utf8'), 'key <secret-key>\n');
    assert.equal(stderr.mock.callCount(), 0, 'the first error is rethrown, not also printed');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stop teardown goes on after a publish error that follows a diagnostics error and reports it on stderr without its text', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const calls = [];
  const boom = new Error('capture failed');
  const deps = fakeStopDeps(calls, {
    captureDiagnostics: () => { calls.push('capture'); throw boom; },
    publishServeLog: () => { calls.push('publish'); throw Object.assign(new Error(`publish failed key ${KEY} line Serving functions`), { code: 'EACCES' }); },
  });
  assert.throws(() => teardown(stopSteps(42, () => calls.push('unregister'), deps)), error => error === boom);
  assert.deepEqual(calls, STEP_ORDER);
  const lines = stderr.mock.calls.map(call => call.arguments.join(' '));
  assert.deepEqual(lines, ['Edge stop: publish serve.log also failed (EACCES)']);
});

test('stop teardown rethrows a publish error when nothing failed before it, after running the later steps', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const calls = [];
  const publishError = new Error('publish failed');
  const deps = fakeStopDeps(calls, { publishServeLog: () => { calls.push('publish'); throw publishError; } });
  assert.throws(() => teardown(stopSteps(42, () => calls.push('unregister'), deps)), error => error === publishError);
  assert.deepEqual(calls, STEP_ORDER);
  assert.equal(stderr.mock.callCount(), 0);
  // Without any error the same seven steps run and nothing is thrown or printed.
  const clean = [];
  assert.doesNotThrow(() => teardown(stopSteps(42, () => clean.push('unregister'), fakeStopDeps(clean))));
  assert.deepEqual(clean, STEP_ORDER);
  assert.equal(stderr.mock.callCount(), 0);
});

// A directory where serve.log belongs: a real write failure on Windows and POSIX (EISDIR or EPERM).
const unwritableLogDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-edge-log-'));
  fs.writeFileSync(path.join(dir, 'serve.raw.log'), `Serving functions\nkey ${KEY}\n`);
  fs.mkdirSync(path.join(dir, 'serve.log'));
  return dir;
};

test('publishServeLog throws when serve.log cannot be written and is quiet only when the raw log is missing', () => {
  const dir = unwritableLogDir();
  try {
    const out = path.join(dir, 'serve.log');
    assert.doesNotThrow(() => publishServeLog(path.join(dir, 'missing.raw.log'), out));
    assert.throws(() => publishServeLog(path.join(dir, 'serve.raw.log'), out), error => /^E[A-Z]+$/u.test(error.code) && !error.message.includes(KEY));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stop teardown rethrows a real publish write failure when nothing failed before it', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const dir = unwritableLogDir();
  try {
    const calls = [];
    const deps = fakeStopDeps(calls, { publishServeLog: () => { calls.push('publish'); publishServeLog(path.join(dir, 'serve.raw.log'), path.join(dir, 'serve.log')); } });
    assert.throws(() => teardown(stopSteps(42, () => calls.push('unregister'), deps)), error => /^E[A-Z]+$/u.test(error.code));
    assert.deepEqual(calls, STEP_ORDER);
    assert.equal(stderr.mock.callCount(), 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the publish-log command exits non-zero on a write failure with one stderr line and no log text', () => {
  const dir = unwritableLogDir();
  try {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/run-edge-local.cjs'), 'publish-log'], { encoding: 'utf8', env: { ...process.env, PF_EDGE_OUT_DIR: dir } });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trimEnd().split(/\r?\n/u).length, 1, 'one stderr line');
    assert.equal(result.stderr.includes(KEY) || result.stderr.includes('Serving functions'), false, 'no log text');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the exit-time publish never throws out of the exit event: a write failure gives one stderr line', () => {
  const dir = unwritableLogDir();
  try {
    const script = 'const m = require(process.argv[1]); m.publishOnExit(process.argv[2], process.argv[3]); process.exit(0);';
    const result = spawnSync(process.execPath, ['-e', script, path.join(root, 'scripts/run-edge-local.cjs'), path.join(dir, 'serve.raw.log'), path.join(dir, 'serve.log')], { encoding: 'utf8' });
    assert.equal(result.status, 0, 'the exit code is untouched');
    assert.match(result.stderr, /^Edge exit: publish serve\.log failed \(E[A-Z]+\)\r?\n$/u);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('withEdgeFunction still prints diagnostics on a non-zero status when stop() throws, and throws the stop error', t => {
  t.mock.method(console, 'error', () => {});
  const stopError = new Error('stop failed');
  for (const [status, diagnosed] of [[1, 1], [0, 0]]) {
    let diagnostics = 0;
    const start = () => ({ stop: () => { throw stopError; }, diagnostics: () => { diagnostics += 1; } });
    assert.throws(() => withEdgeFunction(() => status, start), error => error === stopError);
    assert.equal(diagnostics, diagnosed, `status ${status}`);
  }
});

test('withEdgeFunction keeps the work error when stop() also fails and reports the stop error as one line', t => {
  const stderr = t.mock.method(console, 'error', () => {});
  const workError = new Error('work failed');
  let diagnostics = 0;
  const deps = fakeStopDeps([], { publishServeLog: () => { throw Object.assign(new Error(`publish failed key ${KEY}`), { code: 'EACCES' }); } });
  const start = () => ({ stop: () => teardown(stopSteps(42, () => {}, deps)), diagnostics: () => { diagnostics += 1; } });
  assert.throws(() => withEdgeFunction(() => { throw workError; }, start), error => error === workError);
  assert.equal(diagnostics, 1, 'a failed work counts as a non-zero status');
  assert.deepEqual(stderr.mock.calls.map(call => call.arguments.join(' ')), ['Edge stop: publish serve.log failed (EACCES)']);
});

test('stop() is wired to the real teardown functions in that order', t => {
  assert.equal(stopDeps.captureDiagnostics.name, 'captureDiagnostics');
  assert.equal(stopDeps.killTree.name, 'killTree');
  assert.equal(stopDeps.waitForExit, waitForExit);
  assert.equal(stopDeps.publishServeLog, publishServeLog);
  assert.equal(stopDeps.removeContainer.name, 'removeContainer');
  assert.equal(stopDeps.repauseAdmission, repauseAdmission);
  // stopSteps without deps calls through stopDeps: replace each entry there and check the order.
  const calls = [];
  for (const [name, fake] of Object.entries(fakeStopDeps(calls))) t.mock.method(stopDeps, name, fake);
  teardown(stopSteps(42, () => calls.push('unregister')));
  assert.deepEqual(calls, STEP_ORDER);
  const source = read('scripts/run-edge-local.cjs');
  assert.match(source, /^ {2}const stop = \(\) => teardown\(stopSteps\(child\.pid, unregisterExitPublish\)\);$/mu);
  assert.match(source, /^const removeContainer = \(\) => \{ docker\(\['rm', '-f', container\]\); \};$/mu);
});

test('PF_EDGE_OUT_DIR moves only serve.log and serve.raw.log, never container.log or edge.env', () => {
  const dir = path.join(os.tmpdir(), 'pf-edge-out-never-created');
  const script = 'const m = require(process.argv[1]); console.log(JSON.stringify({ serveLog: m.serveLog, containerLog: m.containerLog, envFile: m.envFile }));';
  const result = spawnSync(process.execPath, ['-e', script, path.join(root, 'scripts/run-edge-local.cjs')], { encoding: 'utf8', env: { ...process.env, PF_EDGE_OUT_DIR: dir } });
  assert.equal(result.status, 0, result.stderr);
  const paths = JSON.parse(result.stdout);
  const edgeDir = path.join(root, '.verification/edge');
  assert.equal(paths.serveLog, path.join(dir, 'serve.log'));
  assert.equal(paths.containerLog, path.join(edgeDir, 'container.log'));
  assert.equal(paths.envFile, path.join(edgeDir, 'edge.env'));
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

test('the ledger sink bind address is loopback off Linux and the validated stack gateway on Linux, never the override or a wildcard', () => {
  const never = () => { throw new Error('must not inspect'); };
  assert.equal(sinkBindHost('win32', never), '127.0.0.1');
  assert.equal(sinkBindHost('darwin', never), '127.0.0.1');
  assert.equal(sinkBindHost('linux', () => ({ stdout: '172.18.0.1 \n' })), '172.18.0.1');
  assert.equal(sinkBindHost('linux', () => ({ stdout: 'fe80::1 172.19.0.1 ' })), '172.19.0.1', 'the first IPv4 gateway');
  // The sinkHost compatibility: the advertised host is unchanged and the override (which may be a DNS or remote name) is not a bind input.
  assert.equal(sinkHost('linux', { PF_EDGE_SINK_HOST: 'sink.example.test' }, never), 'sink.example.test');
  assert.equal(sinkBindHost('linux', () => ({ stdout: '172.18.0.1' })), '172.18.0.1');
  for (const stdout of ['', '   ', 'fe80::1', '0.0.0.0', '127.0.0.1', '255.255.255.255', '224.0.0.1', '300.1.1.1', '1.2.3']) {
    assert.throws(() => sinkBindHost('linux', () => ({ stdout })), /no usable IPv4 gateway.*never falls back/su, JSON.stringify(stdout));
  }
  assert.throws(() => sinkBindHost('linux', () => ({ status: 1 })), /no usable IPv4 gateway/u, 'a failed docker inspect');
});

test('the manual session starts the sink on the resolved bind address', () => {
  // Static wiring guard: the session caller passes sinkBindHost() as the third argument; no wildcard literal remains in the callers.
  assert.match(read('scripts/run-edge-local.cjs'), /startLedgerSink\(sinkPort, undefined, sinkBindHost\(\)\)/u);
  assert.match(read('scripts/run-e2e.cjs'), /PANTRY_E2E_SINK_BIND: sinkBindHost\(\)/u);
  for (const file of ['scripts/run-e2e.cjs', 'scripts/run-edge-local.cjs', 'tests/integration/deletion-harness.ts']) {
    assert.doesNotMatch(read(file).replace(/\/\/.*$/gmu, ''), /['"]0\.0\.0\.0['"]/u, `${file} has no wildcard listen address`);
  }
});

test('the integration harness sink listens on the resolved bind address only', async t => {
  const net = require('node:net');
  const port = await new Promise(resolve => { const probe = net.createServer(); probe.listen(0, '127.0.0.1', () => { const { port: free } = probe.address(); probe.close(() => resolve(free)); }); });
  let asked = 0;
  const harness = loadHarness({ sinkPort: port, sinkBindHost: () => { asked += 1; return '127.0.0.1'; } }, { localStack: () => ({ admin: undefined }) });
  const connects = (host) => new Promise(resolve => {
    const socket = net.connect({ host, port });
    socket.setTimeout(2000);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => { socket.destroy(); resolve(false); });
  });
  await harness.startSink();
  try {
    assert.equal(asked, 1);
    assert.equal(await connects('127.0.0.1'), true);
    const other = Object.values(os.networkInterfaces()).flat().find(entry => entry && entry.family === 'IPv4' && !entry.internal)?.address;
    if (other) assert.equal(await connects(other), false, `a wildcard listener would answer on ${other}`);
    else t.diagnostic('no non-loopback IPv4 address: the other-interface check was skipped');
  } finally { await harness.stopSink(); }
  // An unresolved bind address fails the start instead of listening somewhere else.
  const failing = loadHarness({ sinkPort: 0, sinkBindHost: () => { throw new Error('no usable IPv4 gateway'); } }, { localStack: () => ({ admin: undefined }) });
  await assert.rejects(() => failing.startSink(), /no usable IPv4 gateway/u);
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

test('local runs the database types check after reset and before the SQL tests, and stops on its status', () => {
  const calls = [];
  const database = command => { calls.push(command); return 0; };
  const integration = () => { calls.push('integration'); return 0; };
  assert.equal(runLocal({}, { database, checkTypes: () => { calls.push('types'); return 0; }, integration }), 0);
  assert.deepEqual(calls, ['reset', 'types', 'test', 'integration']);
  calls.length = 0;
  assert.equal(runLocal({}, { database, checkTypes: () => { calls.push('types'); return 1; }, integration }), 1);
  assert.deepEqual(calls, ['reset', 'types']);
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

test('an intent that never reaches the sink rejects reached after 15 000 ms', async () => {
  const { parkAtSink, sinkBehaviourOf, sinkAnswers } = loadHarness();
  const user = '55555555-5555-4555-8555-555555555555';
  const reachTimers = [];
  const park = parkAtSink(user, () => 1000, (run, ms) => ({ unref: () => {} }), (run, ms) => { reachTimers.push({ run, ms }); return { unref: () => reachTimers.at(-1).unref = true }; });
  assert.deepEqual(reachTimers.map(timer => [timer.ms, timer.unref]), [[15000, true]], 'one unref\'d reach timer, started at the call');
  reachTimers[0].run();
  await assert.rejects(park.reached, /^Error: the intent never reached the sink within 15000 ms$/u);
  sinkAnswers(user);
  // A park whose intent arrives first still resolves; a late reach timer does nothing.
  const second = '66666666-6666-4666-8666-666666666666';
  const early = parkAtSink(second, () => 1000, () => ({ unref: () => {} }), (run, ms) => { reachTimers.push({ run, ms }); return { unref: () => {} }; });
  const intent = { kind: 'intent', user: second };
  const held = sinkBehaviourOf(second)(intent);
  reachTimers.at(-1).run();
  assert.equal(await early.reached, intent);
  early.release(200);
  assert.equal(await held, 200);
  sinkAnswers(second);
});

// ---- the manual phone session: a signal at any point re-pauses and leaves no listener behind (Task 12b, 11c signal guard) ----

function sessionFixture({ signalIn, waitFor = 'enter' } = {}) {
  const calls = [];
  const proc = new EventEmitter();
  const guard = signalGuard(proc);
  const signal = () => proc.emit('SIGINT');
  const deps = {
    lock: { acquire: () => { calls.push('lock'); return 1; }, release: () => calls.push('unlock') },
    startSink: async () => { calls.push('sink'); if (signalIn === 'sink') signal(); return { close: async () => { calls.push('sink-close'); } }; },
    startEdge: () => { calls.push('edge'); if (signalIn === 'edge') signal(); return { stop: () => calls.push('edge-stop') }; },
    setAdmission: value => calls.push(`admission:${value}`),
    readAdmission: () => true,
    wait: () => new Promise(resolve => { calls.push('wait'); if (signalIn === 'wait') signal(); else if (waitFor === 'enter') resolve('enter'); }),
    guard, log: () => {},
  };
  const listeners = () => [proc.listenerCount('SIGINT'), proc.listenerCount('SIGTERM')];
  return { deps, calls, proc, signal, listeners };
}

test('a signal while the sink starts re-pauses admission, closes the sink and never starts the function', async () => {
  const { deps, calls, listeners } = sessionFixture({ signalIn: 'sink' });
  assert.equal(await runSession(deps), 0);
  assert.ok(!calls.includes('edge') && !calls.includes('admission:false') && !calls.includes('wait'), calls.join());
  assert.ok(calls.includes('admission:true'), 're-paused by the session itself: no edge was started');
  assert.ok(calls.includes('sink-close') && calls.includes('unlock'));
  assert.deepEqual(listeners(), [0, 0]);
});

test('a signal while the function starts leaves admission closed, stops the edge and ends the session', async () => {
  const { deps, calls, listeners } = sessionFixture({ signalIn: 'edge' });
  assert.equal(await runSession(deps), 0);
  assert.ok(!calls.includes('admission:false'), 'admission is never opened after a signal');
  assert.ok(calls.indexOf('edge-stop') > calls.indexOf('edge') && calls.includes('sink-close') && calls.includes('unlock'));
  assert.deepEqual(listeners(), [0, 0]);
});

test('a signal while waiting ends the wait even though the wait never settles', async () => {
  const { deps, calls, listeners } = sessionFixture({ signalIn: 'wait' });
  assert.equal(await runSession(deps), 0);
  assert.ok(calls.includes('admission:false') && calls.includes('edge-stop') && calls.includes('unlock'));
  assert.deepEqual(listeners(), [0, 0]);
});

test('the guard listens before the lock is taken and no listener remains after Enter, after a failure or after a refused lock', async () => {
  const seen = [];
  const early = sessionFixture();
  early.deps.lock.acquire = () => { seen.push(early.listeners()); return 1; };
  assert.equal(await runSession(early.deps), 0);
  assert.deepEqual(seen, [[1, 1]], 'one SIGINT and one SIGTERM listener while the lock is taken');
  assert.deepEqual(early.listeners(), [0, 0]);
  const failing = sessionFixture();
  failing.deps.startEdge = () => { throw new Error('serve failed'); };
  await assert.rejects(runSession(failing.deps), /serve failed/u);
  assert.deepEqual(failing.listeners(), [0, 0]);
  const refused = sessionFixture();
  refused.deps.lock.acquire = () => { throw new Error('another run holds the lock'); };
  await assert.rejects(runSession(refused.deps), /another run/u);
  assert.deepEqual(refused.listeners(), [0, 0]);
});

test('a repeated signal during cleanup does not start a second cleanup', async () => {
  const { deps, calls, signal } = sessionFixture();
  deps.startEdge = () => ({ stop: () => { signal(); signal(); calls.push('edge-stop'); } });
  const logged = [];
  deps.log = line => logged.push(line);
  assert.equal(await runSession(deps), 0);
  assert.equal(calls.filter(call => call === 'edge-stop').length, 1);
  assert.ok(logged.includes('cleanup in progress; admission is re-paused before exit'));
});

// KAN-219: the parent's descriptor for serve.raw.log is closed once spawn has returned or thrown; the child keeps its inherited copy.
// A recording `files` wraps the real fs, so the real spawn runs; a closed descriptor is also checked with fstat (EBADF).
function recordingFiles() {
  const opened = [];
  const closed = [];
  return { opened, closed, files: { openSync: (...args) => { const fd = fs.openSync(...args); opened.push(fd); return fd; }, closeSync: fd => { closed.push(fd); fs.closeSync(fd); } } };
}
const isClosed = fd => { try { fs.fstatSync(fd); return false; } catch (error) { return error.code === 'EBADF'; } };
const within = (promise, ms, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(Error(`${what}: not done in ${ms} ms`)), ms).unref())]);

test('spawnServe closes the parent descriptor after a successful spawn while the child still writes to its inherited copy', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-spawn-serve-'));
  const log = path.join(dir, 'serve.raw.log');
  const go = path.join(dir, 'go');
  const { opened, closed, files } = recordingFiles();
  // The child writes one line, waits for the parent's go file (a handshake, no timing), then writes a second line and exits.
  const script = "console.log('before'); const t = setInterval(() => { if (require('node:fs').existsSync(process.argv[1])) { console.log('after'); clearInterval(t); } }, 20);";
  const child = spawnServe(process.execPath, ['-e', script, go], log, {}, { files });
  t.after(() => { child.kill(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const exited = new Promise(resolve => child.once('exit', resolve));
  assert.equal(opened.length, 1);
  assert.deepEqual(closed, opened, 'closed exactly once, right after spawn returned');
  assert.equal(isClosed(opened[0]), true, 'the parent no longer holds the descriptor');
  fs.writeFileSync(go, '');
  assert.equal(await within(exited, 15000, 'the child'), 0);
  assert.deepEqual(fs.readFileSync(log, 'utf8').split(/\r?\n/u).filter(Boolean), ['before', 'after'], 'the inherited handle stays usable after the parent closed its own');
});

test('spawnServe closes the descriptor when spawn throws synchronously, and rethrows', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-spawn-serve-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { opened, closed, files } = recordingFiles();
  // Real spawn rejects an invalid option before starting anything.
  assert.throws(() => spawnServe(process.execPath, ['-e', ''], path.join(dir, 'serve.raw.log'), { cwd: 42 }, { files }), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.deepEqual(closed, opened);
  assert.equal(opened.length, 1);
  assert.equal(isClosed(opened[0]), true);
  // And an injected failure of any kind takes the same path.
  const injected = recordingFiles();
  assert.throws(() => spawnServe('x', [], path.join(dir, 'serve.raw.log'), {}, { files: injected.files, spawnChild: () => { throw new Error('injected spawn failure'); } }), /injected spawn failure/);
  assert.deepEqual(injected.closed, injected.opened);
  assert.equal(injected.opened.length, 1);
});

test('spawnServe closes the descriptor when the program cannot start (the error arrives asynchronously)', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-spawn-serve-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const { opened, closed, files } = recordingFiles();
  const child = spawnServe(path.join(dir, 'no-such-program'), [], path.join(dir, 'serve.raw.log'), {}, { files });
  const failed = await within(new Promise(resolve => child.once('error', resolve)), 15000, 'the spawn error');
  assert.equal(failed.code, 'ENOENT');
  assert.deepEqual(closed, opened);
  assert.equal(isClosed(opened[0]), true);
});
