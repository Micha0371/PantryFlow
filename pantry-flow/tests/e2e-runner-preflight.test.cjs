// KAN-305: the actual scripts/run-e2e.cjs, executed unchanged in a child process inside an isolated temporary root.
// adb, Maestro and the fixture CLI are answered by the preload tests/e2e-runner-world.cjs, the proxy and edge modules are
// stubs next to the copied runner: no emulator, database, network or real .verification folder is involved. The same harness drives
// the helper processes (proxy, ledger sink: startup failures, unexpected death, a real sink answering while the runner is blocked) and
// the deletion admission cleanup (success, failure and signal paths).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const scripts = path.join(__dirname, '../scripts');
const world = path.join(__dirname, 'e2e-runner-world.cjs');
const STYLUS_PUT = 'shell settings put secure stylus_handwriting_enabled';
// The proxy and the (stub) sink behave as PF_PROXY_MODE / PF_SINK_MODE say: ready (default), dies (ready, then exit 7 once PF_DIE_FLAG exists),
// exit-early (exit 3 before ready) or never (alive, never ready). Each writes its pid first, so the test can see it ended.
const HELPER_STUB = (name, pidEnv, modeEnv) => `const fs = require('node:fs');
fs.appendFileSync(process.env.PF_WORLD_LOG, JSON.stringify({ tool: '${name}', event: 'start', bind: process.env.PANTRY_E2E_SINK_BIND }) + '\\n');
fs.writeFileSync(process.env.${pidEnv}, String(process.pid));
const mode = process.env.${modeEnv} || 'ready';
if (mode === 'exit-early') process.exit(3);
if (mode !== 'never') process.send('ready');
if (mode === 'dies') setInterval(() => { if (fs.existsSync(process.env.PF_DIE_FLAG)) process.exit(7); }, 20);
setInterval(() => {}, 1000);
`;
// Records what the runner asks of the function and admission; PF_EDGE_STUB (JSON) makes stop, repause or start throw and names the sink port.
const EDGE_STUB = `const fs = require('node:fs');
const config = JSON.parse(process.env.PF_EDGE_STUB || '{}');
const log = entry => fs.appendFileSync(process.env.PF_WORLD_LOG, JSON.stringify({ tool: 'edge', ...entry }) + '\\n');
module.exports = {
  sinkPort: config.sinkPort ?? 0,
  sinkBindHost: () => { if (config.bindThrows) throw new Error('injected: no usable gateway'); return config.bind ?? '127.0.0.1'; },
  startEdge: () => { log({ event: 'start' }); return { stop: () => { log({ event: 'stop' }); if (config.stopThrows) throw new Error('injected stop failure'); } }; },
  setAdmission: paused => log({ event: 'setAdmission', paused }),
  repauseAdmission: () => { log({ event: 'repause' }); if (config.repauseThrows) throw new Error('injected repause failure'); },
};
`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// A port that was free a moment ago, for the real sink (the runner forks it with the edge module's sinkPort).
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
// True once the process has ended (a bounded poll: the runner's kill is asynchronous). A zombie counts as ended.
async function ended(pid) {
  for (const deadline = Date.now() + 10000; Date.now() < deadline; await pause(25)) {
    try { process.kill(pid, 0); } catch { return true; }
    try { if (/^\d+ \(.*\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'))) return true; } catch { /* not Linux */ }
  }
  return false;
}

// Runs the real runner once in its own temp root; returns the child's result, the ordered timeline, the helper pids and the sink ledger.
// `proxy` and `sink` pick the helper behaviour ('real' sink = the real scripts/e2e-ledger-sink.cjs); `edge` configures the edge stub.
// `apk` (a string) writes the local test APK with that content, for the install decision (KAN-123).
function runRunner({ args = ['--flow', 'slice-1-1'], world: config = {}, env = {}, proxy = 'ready', sink = 'ready', edge = {}, apk }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-runner-'));
  try {
    fs.mkdirSync(path.join(root, 'scripts'));
    if (apk !== undefined) { fs.mkdirSync(path.join(root, '.verification'), { recursive: true }); fs.writeFileSync(path.join(root, '.verification/pantryflow-test.apk'), apk); }
    for (const file of ['run-e2e.cjs', 'e2e-flows.cjs', 'e2e-logcat.cjs', 'e2e-scrub.cjs', 'e2e-lock.cjs', 'e2e-emulator-state.cjs', 'e2e-install.cjs']) fs.copyFileSync(path.join(scripts, file), path.join(root, 'scripts', file));
    fs.writeFileSync(path.join(root, 'scripts/e2e-proxy.cjs'), HELPER_STUB('proxy', 'PF_PROXY_PID_FILE', 'PF_PROXY_MODE'));
    if (sink === 'real') fs.copyFileSync(path.join(scripts, 'e2e-ledger-sink.cjs'), path.join(root, 'scripts/e2e-ledger-sink.cjs'));
    else fs.writeFileSync(path.join(root, 'scripts/e2e-ledger-sink.cjs'), HELPER_STUB('sink', 'PF_SINK_PID_FILE', 'PF_SINK_MODE'));
    fs.writeFileSync(path.join(root, 'scripts/run-edge-local.cjs'), EDGE_STUB);
    const pidFile = name => path.join(root, `${name}.pid`);
    const ledgerFile = path.join(root, 'sink.jsonl');
    const dieFlag = path.join(root, 'die.flag');
    const lockFile = path.join(root, 'run.lock');
    const log = path.join(root, 'timeline.jsonl');
    const leakFile = path.join(root, '.verification/maestro/debug.log');
    const childEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root, ADB: 'fake-adb', MAESTRO: 'fake-maestro',
      PANTRY_E2E_LOCK_FILE: lockFile, PF_WORLD_LOG: log, PF_PROXY_MODE: proxy, PF_SINK_MODE: sink, PF_PROXY_PID_FILE: pidFile('proxy'), PF_SINK_PID_FILE: pidFile('sink'),
      PANTRY_E2E_SINK_FILE: ledgerFile, PF_EDGE_STUB: JSON.stringify(edge),
      PF_WORLD: JSON.stringify({ lockFile, leakFile, ...config, waitGone: (config.waitGone || []).map(pidFile), postToSink: config.postToSink ? edge.sinkPort : undefined, dieFlag: config.dieFlag || config.dieInVerify ? dieFlag : undefined }), PF_DIE_FLAG: dieFlag, ...env };
    const began = Date.now();
    const result = spawnSync(process.execPath, ['--require', world, path.join(root, 'scripts/run-e2e.cjs'), ...args], { cwd: root, env: childEnv, encoding: 'utf8', timeout: 60000 });
    const elapsed = Date.now() - began;
    const pid = name => (fs.existsSync(pidFile(name)) ? Number(fs.readFileSync(pidFile(name), 'utf8')) : null);
    const ledger = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
    const timeline = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
    const adbCalls = timeline.filter(entry => entry.tool === 'adb').map(entry => entry.args.join(' '));
    const leaked = fs.existsSync(leakFile) ? fs.readFileSync(leakFile, 'utf8') : null;
    return { result, timeline, adbCalls, lockLeft: fs.existsSync(lockFile), leaked, elapsed, ledger, pids: { proxy: pid('proxy'), sink: pid('sink') } };
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
}
const indexOf = (timeline, predicate) => timeline.findIndex(predicate);
const isAdb = text => entry => entry.tool === 'adb' && entry.args.join(' ').includes(text);
const started = timeline => timeline.some(entry => entry.tool === 'proxy' || entry.tool === 'fixture' || entry.tool === 'maestro' || isAdb('install')(entry));

test('a local emulator run: preflight, then the run, then the exact restore, with the serial pinned everywhere', () => {
  const { result, timeline, adbCalls } = runRunner({ world: { stylus: '1' } });
  assert.equal(result.status, 0, result.stderr);
  const pm = adbCalls.findIndex(call => call.includes('pm clear'));
  assert.deepEqual(adbCalls.slice(0, 2), ['devices', '-s emulator-5554 shell getprop ro.kernel.qemu']);
  assert.ok(adbCalls.indexOf(`-s emulator-5554 ${STYLUS_PUT} 0`) < pm, 'stylus off before the Gboard clear');
  assert.equal(adbCalls.filter(call => call === `-s emulator-5554 ${STYLUS_PUT} 1`).length, 1, 'restored once');
  assert.ok(adbCalls.some(call => call === '-s emulator-5554 install -r .verification/pantryflow-test.apk'));
  assert.ok(adbCalls.some(call => call === '-s emulator-5554 logcat -d -v threadtime'));
  for (const call of adbCalls.slice(1)) assert.ok(call.startsWith('-s emulator-5554 '), call);
  const maestro = timeline.find(entry => entry.tool === 'maestro');
  assert.deepEqual(maestro.args.slice(0, 3), ['--device', 'emulator-5554', 'test']);
  const restore = indexOf(timeline, isAdb(`${STYLUS_PUT} 1`));
  assert.ok(restore > timeline.indexOf(maestro) && restore > indexOf(timeline, isAdb('logcat -d')), 'restored after the flows and the log dump');
  assert.equal(adbCalls.at(-1), `-s emulator-5554 ${STYLUS_PUT} 1`, 'the restore is the last adb call');
  const preflight = timeline.filter(entry => entry.tool === 'adb').slice(0, adbCalls.findIndex(call => call.includes('install')));
  assert.ok(preflight.length >= 7 && preflight.every(entry => entry.timeout === 15000), 'every preflight adb call is bounded to 15 s');
});

test('ANDROID_SERIAL picks the device among several and reaches adb and Maestro', () => {
  const { result, timeline, adbCalls } = runRunner({ world: { devices: ['emulator-5554\tdevice', 'emulator-5556\tdevice'], stylus: null }, env: { ANDROID_SERIAL: 'emulator-5556' } });
  assert.equal(result.status, 0, result.stderr);
  for (const call of adbCalls.slice(1)) assert.ok(call.startsWith('-s emulator-5556 '), call);
  assert.deepEqual(timeline.find(entry => entry.tool === 'maestro').args.slice(0, 2), ['--device', 'emulator-5556']);
  assert.equal(adbCalls.at(-1), '-s emulator-5556 shell settings delete secure stylus_handwriting_enabled', 'an originally unset value is deleted again');
});

test('a preflight that rejects the target stops before the proxy, fixtures, install and Maestro, and writes nothing', () => {
  const { result, timeline, adbCalls, lockLeft } = runRunner({ world: { devices: ['emulator-5554\tdevice', 'emulator-5556\toffline'] } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /exactly one ready adb device/);
  assert.deepEqual(adbCalls, ['devices']);
  assert.equal(started(timeline), false);
  assert.equal(lockLeft, false, 'the run lock is released');
});

test('a Gboard clear that exits 0 but prints Failed stops the run and restores the stylus value exactly', () => {
  for (const [original, last] of [['1', `${STYLUS_PUT} 1`], [null, 'shell settings delete secure stylus_handwriting_enabled']]) {
    const { result, timeline, adbCalls, lockLeft } = runRunner({ world: { stylus: original, pmClear: 'Failed\n' } });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /did not report Success/);
    assert.equal(started(timeline), false, 'no proxy, fixtures, install or Maestro');
    assert.equal(adbCalls.at(-1), `-s emulator-5554 ${last}`);
    assert.equal(adbCalls.filter(call => call.includes('stylus_handwriting_enabled') && !call.includes('settings get')).length, 2, 'one write, one restore');
    assert.equal(lockLeft, false);
  }
});

test('a failed flow plus a failed restore reports both and exits 1, with the cleanup still done', () => {
  const { result, timeline } = runRunner({ world: { stylus: '1', maestroStatus: 1, failOn: [`${STYLUS_PUT} 1`] } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fake-maestro exited 1/);
  assert.match(result.stderr, /Could not restore stylus_handwriting_enabled \(1\)/);
  assert.ok(timeline.some(entry => entry.tool === 'fixture' && entry.command === 'cleanup'), 'fixture cleanup ran');
  assert.ok(timeline.some(isAdb('logcat -d')), 'the log dump ran');
});

test('CI and an explicit device target run no preflight adb call and keep the previous serial behaviour', () => {
  for (const [env, maestroPrefix] of [[{ CI: 'true' }, ['test']], [{ PANTRY_TEST_TARGET: 'device', ANDROID_SERIAL: 'R58M123' }, ['--device', 'R58M123', 'test', '--no-reinstall-driver']]]) {
    const { result, timeline, adbCalls } = runRunner({ world: { stylus: '1' }, env });
    assert.equal(result.status, 0, result.stderr);
    // A device run first asks which build is installed (KAN-123); with none installed it installs as before.
    const install = env.PANTRY_TEST_TARGET === 'device' ? ['shell pm path com.pantryflow.test'] : [];
    assert.deepEqual(adbCalls, [...install, 'install -r .verification/pantryflow-test.apk', 'logcat -c', 'logcat -d -v threadtime']);
    assert.deepEqual(timeline.find(entry => entry.tool === 'maestro').args.slice(0, maestroPrefix.length), maestroPrefix);
  }
});

// KAN-123 (TEST-05): the real runner skips the install on a device that already has the same build, and installs another build.
test('a device run skips the install when the installed base.apk has the local APK\'s SHA-256, and installs a different build', () => {
  const crypto = require('node:crypto');
  const env = { PANTRY_TEST_TARGET: 'device', ANDROID_SERIAL: 'R58M123' };
  const same = crypto.createHash('sha256').update('build-a').digest('hex');
  for (const [installedHash, installs] of [[same, false], [crypto.createHash('sha256').update('build-b').digest('hex'), true]]) {
    const { result, adbCalls } = runRunner({ apk: 'build-a', world: { installedHash }, env });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(adbCalls.slice(0, 2), ['shell pm path com.pantryflow.test', 'shell sha256sum /data/app/~~x/com.pantryflow.test-1/base.apk']);
    assert.equal(adbCalls.includes('install -r .verification/pantryflow-test.apk'), installs);
    assert.match(result.stdout, installs ? /Installing \.verification\/pantryflow-test\.apk: the installed build differs/ : /App install skipped: the same build/);
  }
});

test('a refused install names INSTALL_FAILED_USER_RESTRICTED and the remedy, and the run fails', () => {
  const { result } = runRunner({ world: { failOn: ['install -r'], installOutput: 'Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]' }, env: { PANTRY_TEST_TARGET: 'device', ANDROID_SERIAL: 'R58M123' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /adb install exited 1: INSTALL_FAILED_USER_RESTRICTED.*approve the install prompt/);
});

test('SIGINT and SIGTERM mid-run: the stylus value is back exactly once before the process exits, and the lock, font and scrub cleanup still run', () => {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    const { result, timeline, adbCalls, lockLeft, leaked } = runRunner({ args: ['--flow', 'large-font'], world: { stylus: '1', signalInMaestro: signal } });
    assert.equal(result.status, code, result.stderr);
    const signalAt = indexOf(timeline, entry => entry.event === signal);
    const exitAt = indexOf(timeline, entry => entry.event === 'process.exit');
    const restores = timeline.map((entry, index) => [entry, index]).filter(([entry]) => isAdb(`${STYLUS_PUT} 1`)(entry));
    assert.equal(restores.length, 1, 'restored exactly once');
    assert.ok(signalAt < restores[0][1] && restores[0][1] < exitAt, 'restored after the signal and before process.exit');
    assert.equal(timeline[exitAt].code, code);
    const font = timeline.map((entry, index) => [entry, index]).filter(([entry]) => isAdb('font_scale 1.0')(entry));
    assert.equal(font.length, 1);
    assert.ok(font[0][1] > signalAt && font[0][1] < exitAt, 'font scale put back by the handler');
    assert.equal(timeline.find(entry => entry.tool === 'maestro').lockHeld, true, 'the lock was held during the run');
    assert.equal(lockLeft, false, 'the lock is released');
    assert.match(leaked, /code=\[redacted\]/, 'the scrub sweep ran');
    assert.doesNotMatch(leaked, /leaked-link-code/);
    assert.equal(adbCalls.some(call => call.includes('logcat -d')), false, 'the signal path exits without the normal finally');
  }
});

// ---- KAN-219: helper processes (proxy, ledger sink) and the deletion admission cleanup, through the actual runner ----
const DELETION = ['--flow', 'account-deletion'];
const edgeEvents = timeline => timeline.filter(entry => entry.tool === 'edge').map(entry => (entry.event === 'setAdmission' ? `setAdmission:${entry.paused}` : entry.event));
const fixtureCommands = timeline => timeline.filter(entry => entry.tool === 'fixture').map(entry => entry.command);
// True once nothing accepts connections on the port any more (a bounded poll).
async function portClosed(port) {
  for (const deadline = Date.now() + 10000; Date.now() < deadline; await pause(25)) {
    const open = await new Promise(resolve => { const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(true); }); socket.once('error', () => resolve(false)); });
    if (!open) return true;
  }
  return false;
}

test('the real ledger sink answers while the runner is blocked in its Maestro spawnSync, and the expected shutdown is not reported', async () => {
  const sinkPort = await freePort();
  const { result, timeline, ledger, pids, lockLeft } = runRunner({ args: DELETION, sink: 'real', edge: { sinkPort }, world: { postToSink: true } });
  assert.equal(result.status, 0, result.stderr);
  const maestroAt = indexOf(timeline, entry => entry.tool === 'maestro');
  const postAt = indexOf(timeline, entry => entry.tool === 'sink-post');
  assert.ok(maestroAt >= 0 && postAt > maestroAt, 'the post was made from inside the blocked Maestro call');
  assert.equal(timeline[postAt].status, 200, timeline[postAt].stderr);
  assert.deepEqual(ledger.map(record => [record.key, record.kind]), [['intent-g1', 'intent']]);
  assert.deepEqual(edgeEvents(timeline), ['start', 'setAdmission:false', 'repause', 'stop', 'repause']);
  assert.deepEqual(fixtureCommands(timeline), ['prepare', 'seed:account-deletion', 'verify:account-deletion', 'cleanup']);
  assert.doesNotMatch(result.stderr, /unexpected|exited|failed/, 'the runner stopping its helpers is not a failure');
  assert.equal(await ended(pids.proxy), true, 'the proxy is stopped');
  assert.equal(await portClosed(sinkPort), true, 'the sink is stopped');
  assert.equal(lockLeft, false);
});

test('the runner hands the sink child the bind address from sinkBindHost (KAN-219)', () => {
  const { result, timeline } = runRunner({ args: DELETION, edge: { bind: '127.0.0.9' } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(timeline.find(entry => entry.tool === 'sink' && entry.event === 'start').bind, '127.0.0.9');
});

test('a bind address that cannot be resolved fails the run before the sink or the function starts, and cleans up', () => {
  const { result, timeline, pids, lockLeft } = runRunner({ args: DELETION, edge: { bindThrows: true } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no usable gateway/);
  assert.equal(pids.sink, null, 'no sink was started');
  assert.deepEqual(edgeEvents(timeline), ['repause', 'repause'], 'admission is re-paused directly; the function never started');
  assert.ok(fixtureCommands(timeline).includes('cleanup'));
  assert.equal(lockLeft, false);
});

test('a flow without a deletion edge starts neither the sink nor the function', () => {
  const { result, timeline, pids } = runRunner({});
  assert.equal(result.status, 0, result.stderr);
  assert.equal(pids.sink, null);
  assert.deepEqual(edgeEvents(timeline), []);
});

test('a helper that exits before it is ready fails the run with its own message, cleans up, and leaves no startup timer behind', async () => {
  // A 45 s deadline: a startup timer that survives the early exit would keep the runner alive for that long.
  const env = { PANTRY_E2E_HELPER_START_MS: '45000' };
  const proxyRun = runRunner({ proxy: 'exit-early', env });
  const sinkRun = runRunner({ args: DELETION, sink: 'exit-early', env });
  for (const [run, message] of [[proxyRun, /Local test proxy exited 3/], [sinkRun, /Local ledger sink exited 3/]]) {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, message);
    assert.doesNotMatch(run.result.stderr, /did not start|unexpectedly/);
    assert.ok(run.elapsed < 30000, `the runner ended after ${run.elapsed} ms`);
    assert.ok(fixtureCommands(run.timeline).includes('cleanup'), 'fixture cleanup ran');
    assert.equal(run.lockLeft, false);
  }
  assert.deepEqual(fixtureCommands(proxyRun.timeline), ['cleanup'], 'no prepare or seed after a proxy that never started');
  assert.equal(proxyRun.timeline.some(entry => entry.tool === 'maestro'), false);
  assert.deepEqual(edgeEvents(sinkRun.timeline), ['repause', 'repause'], 'admission is re-paused directly when the function never started');
  assert.equal(fixtureCommands(sinkRun.timeline).includes('verify:account-deletion'), false);
  assert.equal(await ended(sinkRun.pids.proxy), true);
});

test('a helper that never becomes ready is killed at the deadline and the run fails naming it', async () => {
  const env = { PANTRY_E2E_HELPER_START_MS: '1500' };
  const proxyRun = runRunner({ proxy: 'never', env });
  const sinkRun = runRunner({ args: DELETION, sink: 'never', env });
  for (const [run, message] of [[proxyRun, /Local test proxy did not start/], [sinkRun, /Local ledger sink did not start/]]) {
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, message);
    assert.doesNotMatch(run.result.stderr, /unexpectedly/, 'our own kill is not an unexpected death');
    assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
    assert.equal(run.lockLeft, false);
  }
  assert.equal(await ended(proxyRun.pids.proxy), true);
  assert.equal(await ended(sinkRun.pids.sink), true);
  assert.equal(await ended(sinkRun.pids.proxy), true);
});

test('a helper that dies after it was ready fails the run with a named diagnostic, and the cleanup still runs', async () => {
  for (const [args, helper, label, verify] of [[['--flow', 'slice-1-1'], 'proxy', 'Local test proxy', 'verify:slice-1-1'], [DELETION, 'sink', 'Local ledger sink', 'verify:account-deletion']]) {
    const run = runRunner({ args, [helper]: 'dies', world: { dieFlag: true, waitGone: [helper] } });
    assert.deepEqual(run.timeline.filter(entry => entry.event === 'gone').map(entry => entry.gone), [true], 'the helper was already gone while the runner was blocked');
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, new RegExp(`${label} exited unexpectedly \\(code 7\\)`));
    assert.equal(fixtureCommands(run.timeline).includes(verify), false, 'the flow was not verified');
    assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
    assert.equal(run.lockLeft, false);
    assert.equal(await ended(run.pids.proxy), true);
    if (helper === 'sink') assert.deepEqual(edgeEvents(run.timeline).slice(-2), ['stop', 'repause'], 'the function is stopped and admission re-paused');
  }
});

test('a flow failure stays the primary failure and a helper that also died is reported too, with the cleanup done', async () => {
  const run = runRunner({ args: DELETION, sink: 'dies', world: { dieFlag: true, waitGone: ['sink'], maestroStatus: 1 } });
  assert.equal(run.result.status, 1);
  assert.match(run.result.stderr, /Local ledger sink exited unexpectedly \(code 7\)/);
  const lines = run.result.stderr.split('\n').filter(Boolean);
  assert.match(lines.at(-1), /fake-maestro exited 1/, 'the Maestro failure is reported last, as the failure');
  assert.equal(lines.filter(line => /Local ledger sink exited unexpectedly/.test(line)).length, 1, 'the death is reported once');
  assert.deepEqual(edgeEvents(run.timeline).slice(-2), ['stop', 'repause']);
  assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
  assert.equal(run.lockLeft, false);
  assert.equal(await ended(run.pids.proxy), true);
});

test('a helper that dies during the final verification fails an otherwise green run, naming it, with the cleanup done', async () => {
  const run = runRunner({ args: DELETION, sink: 'dies', world: { dieFlag: true, dieInVerify: true, waitGone: ['sink'] } });
  assert.deepEqual(run.timeline.filter(entry => entry.event === 'gone').map(entry => entry.gone), [true]);
  assert.ok(indexOf(run.timeline, entry => entry.event === 'gone') > indexOf(run.timeline, entry => entry.command === 'verify:account-deletion'), 'it died during verify');
  assert.equal(run.result.status, 1);
  assert.match(run.result.stderr, /Local ledger sink exited unexpectedly \(code 7\)/);
  assert.deepEqual(edgeEvents(run.timeline).slice(-2), ['stop', 'repause']);
  assert.deepEqual(fixtureCommands(run.timeline).slice(-2), ['verify:account-deletion', 'cleanup']);
  assert.equal(run.lockLeft, false);
  assert.equal(await ended(run.pids.proxy), true);
});

test('a helper whose process is gone but whose exit is never reported still fails the run with a named diagnostic', () => {
  const run = runRunner({ args: DELETION, sink: 'dies', world: { dieFlag: true, waitGone: ['sink'], ghostExit: 'e2e-ledger-sink.cjs' } });
  assert.deepEqual(run.timeline.filter(entry => entry.event === 'gone').map(entry => entry.gone), [true], 'the sink process really ended before the runner looked');
  assert.equal(run.result.status, 1);
  assert.match(run.result.stderr, /Local ledger sink ended unexpectedly \(its exit was not reported\)/);
  assert.equal(fixtureCommands(run.timeline).includes('verify:account-deletion'), false);
  assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
  assert.equal(run.lockLeft, false);
});

test('a helper that is a zombie (positive kill probe, state Z) whose exit event arrives late still fails the run with its own diagnostic before any verify', () => {
  // KAN-219 CI: on Linux an ended, unreaped child still answers kill(pid, 0). The world holds the exit event back and models that state.
  for (const [args, helper, file, label, verify] of [[['--flow', 'slice-1-1'], 'proxy', 'e2e-proxy.cjs', 'Local test proxy', 'verify:slice-1-1'], [DELETION, 'sink', 'e2e-ledger-sink.cjs', 'Local ledger sink', 'verify:account-deletion']]) {
    const run = runRunner({ args, [helper]: 'dies', world: { dieFlag: true, waitGone: [helper], delayExit: file, delayExitMs: 300 } });
    const events = run.timeline.map(entry => entry.event);
    assert.ok(events.includes('exit-held') && events.indexOf('exit-held') < events.indexOf('exit-released'), 'the exit event was held back, then delivered');
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, new RegExp(`${label} exited unexpectedly \\(code 7\\)`));
    assert.equal(fixtureCommands(run.timeline).includes(verify), false, 'the flow was not verified');
    assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
    assert.equal(run.lockLeft, false);
  }
});

test('the fixture takes a helper as gone only for ESRCH, never for another probe error or an invalid pid', () => {
  // Runs in an isolated child so the preload's child_process patches never touch this test process.
  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pf-gone-')), 'world.log');
  const script = `const { gone } = require(process.argv[1]);
const failing = code => () => { throw Object.assign(new Error(code), { code }); };
let calls = 0;
const counting = () => { calls += 1; };
const out = {
  esrch: gone(4242, failing('ESRCH')), eperm: gone(4242, failing('EPERM')), einval: gone(4242, failing('EINVAL')), noCode: gone(4242, () => { throw new Error('x'); }),
  invalid: [0, -5, 1.5, NaN, Infinity, undefined, null, '12'].map(pid => gone(pid, counting)),
  killCallsForInvalid: calls,
  aliveNonexistentProc: gone(2147483646, () => {}),
};
console.log(JSON.stringify(out));`;
  try {
    const result = spawnSync(process.execPath, ['-e', script, world], { encoding: 'utf8', timeout: 20000, env: { ...process.env, PF_WORLD: '{}', PF_WORLD_LOG: logFile } });
    assert.equal(result.status, 0, `probe child failed: ${result.stderr}`);
    const out = JSON.parse(result.stdout);
    assert.equal(out.esrch, true);
    assert.equal(out.eperm, false, 'EPERM does not prove an exit');
    assert.equal(out.einval, false);
    assert.equal(out.noCode, false, 'a probe error without a code does not prove an exit');
    assert.deepEqual(out.invalid, new Array(8).fill(false));
    assert.equal(out.killCallsForInvalid, 0, 'an invalid pid is never probed');
    assert.equal(out.aliveNonexistentProc, false, 'a successful probe of a pid without a /proc entry is not an exit');
  } finally {
    fs.rmSync(path.dirname(logFile), { recursive: true, force: true });
  }
});

test('a helper whose spawn fails asynchronously (a real ENOENT error event) fails the run promptly, cleans up and leaves no startup timer', async () => {
  const env = { PANTRY_E2E_HELPER_START_MS: '45000' };
  const proxyRun = runRunner({ world: { forkError: 'e2e-proxy.cjs' }, env });
  const sinkRun = runRunner({ args: DELETION, world: { forkError: 'e2e-ledger-sink.cjs' }, env });
  for (const run of [proxyRun, sinkRun]) {
    assert.equal(run.timeline.filter(entry => entry.tool === 'fork-error').length, 1);
    assert.equal(run.result.status, 1);
    assert.match(run.result.stderr, /ENOENT/);
    assert.doesNotMatch(run.result.stderr, /Unhandled 'error'|unexpectedly|did not start/);
    assert.ok(run.elapsed < 30000, `the runner ended after ${run.elapsed} ms (a surviving 45 s startup timer)`);
    assert.ok(fixtureCommands(run.timeline).includes('cleanup'));
    assert.equal(run.lockLeft, false);
  }
  assert.deepEqual(fixtureCommands(proxyRun.timeline), ['cleanup']);
  assert.deepEqual(edgeEvents(sinkRun.timeline), ['repause', 'repause']);
  assert.equal(fixtureCommands(sinkRun.timeline).includes('verify:account-deletion'), false);
  assert.equal(await ended(sinkRun.pids.proxy), true);
});

test('deletion admission ends paused on a failed flow: the function is stopped and admission re-paused', () => {
  const { result, timeline, lockLeft } = runRunner({ args: DELETION, world: { maestroStatus: 1 } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fake-maestro exited 1/);
  assert.deepEqual(edgeEvents(timeline), ['start', 'setAdmission:false', 'repause', 'stop', 'repause']);
  assert.deepEqual(fixtureCommands(timeline).slice(-1), ['cleanup']);
  assert.equal(lockLeft, false);
});

test('a throwing stop() does not skip the direct re-pause, and the run fails with that error', () => {
  const { result, timeline, lockLeft } = runRunner({ args: DELETION, edge: { stopThrows: true } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /injected stop failure/);
  assert.deepEqual(edgeEvents(timeline).slice(-2), ['stop', 'repause']);
  assert.ok(fixtureCommands(timeline).includes('cleanup'), 'fixture cleanup still ran');
  assert.equal(lockLeft, false);
});

test('a throwing per-flow re-pause fails the run and the function is still stopped', () => {
  const { result, timeline } = runRunner({ args: DELETION, edge: { repauseThrows: true } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /injected repause failure/);
  assert.deepEqual(edgeEvents(timeline), ['start', 'setAdmission:false', 'repause', 'stop', 'repause']);
});

test('a signal during a deletion flow attempts both the stop and the direct re-pause even when stop() throws, then cleans up everything else', async () => {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    const { result, timeline, lockLeft, leaked, pids } = runRunner({ args: DELETION, edge: { stopThrows: true }, world: { signalInMaestro: signal } });
    assert.equal(result.status, code, result.stderr);
    assert.match(result.stderr, /injected stop failure/, 'the error is reported');
    const events = edgeEvents(timeline);
    assert.deepEqual(events.slice(-2), ['stop', 'repause'], 'the re-pause ran although stop() threw');
    assert.ok(timeline.findIndex(entry => entry.event === signal) < timeline.findIndex(entry => entry.event === 'stop'), 'after the signal');
    assert.equal(lockLeft, false, 'the lock is released');
    assert.match(leaked, /code=\[redacted\]/, 'the scrub sweep ran');
    assert.equal(await ended(pids.proxy), true, 'the proxy is stopped');
    assert.equal(await ended(pids.sink), true, 'the sink is stopped');
  }
});
