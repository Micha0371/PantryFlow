// KAN-305: the actual scripts/run-e2e.cjs, executed unchanged in a child process inside an isolated temporary root.
// adb, Maestro and the fixture CLI are answered by the preload tests/e2e-runner-world.cjs, the proxy and edge modules are
// stubs next to the copied runner: no emulator, database, network or real .verification folder is involved.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scripts = path.join(__dirname, '../scripts');
const world = path.join(__dirname, 'e2e-runner-world.cjs');
const STYLUS_PUT = 'shell settings put secure stylus_handwriting_enabled';
const PROXY_STUB = `const fs = require('node:fs');
fs.appendFileSync(process.env.PF_WORLD_LOG, JSON.stringify({ tool: 'proxy', event: 'start' }) + '\\n');
process.send('ready');
setInterval(() => {}, 1000);
`;
const EDGE_STUB = `const none = () => {};
module.exports = { startEdge: none, setAdmission: none, repauseAdmission: none, sinkPort: 0 };
`;

// Runs the real runner once in its own temp root; returns the child's result, the ordered timeline and the root.
function runRunner({ args = ['--flow', 'slice-1-1'], world: config = {}, env = {} }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-runner-'));
  try {
    fs.mkdirSync(path.join(root, 'scripts'));
    for (const file of ['run-e2e.cjs', 'e2e-flows.cjs', 'e2e-logcat.cjs', 'e2e-scrub.cjs', 'e2e-lock.cjs', 'e2e-emulator-state.cjs']) fs.copyFileSync(path.join(scripts, file), path.join(root, 'scripts', file));
    fs.writeFileSync(path.join(root, 'scripts/e2e-proxy.cjs'), PROXY_STUB);
    fs.writeFileSync(path.join(root, 'scripts/run-edge-local.cjs'), EDGE_STUB);
    const lockFile = path.join(root, 'run.lock');
    const log = path.join(root, 'timeline.jsonl');
    const leakFile = path.join(root, '.verification/maestro/debug.log');
    const childEnv = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: root, TMP: root, ADB: 'fake-adb', MAESTRO: 'fake-maestro',
      PANTRY_E2E_LOCK_FILE: lockFile, PF_WORLD_LOG: log, PF_WORLD: JSON.stringify({ lockFile, leakFile, ...config }), ...env };
    const result = spawnSync(process.execPath, ['--require', world, path.join(root, 'scripts/run-e2e.cjs'), ...args], { cwd: root, env: childEnv, encoding: 'utf8', timeout: 60000 });
    const timeline = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
    const adbCalls = timeline.filter(entry => entry.tool === 'adb').map(entry => entry.args.join(' '));
    const leaked = fs.existsSync(leakFile) ? fs.readFileSync(leakFile, 'utf8') : null;
    return { result, timeline, adbCalls, lockLeft: fs.existsSync(lockFile), leaked };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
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
    assert.deepEqual(adbCalls, ['install -r .verification/pantryflow-test.apk', 'logcat -c', 'logcat -d -v threadtime']);
    assert.deepEqual(timeline.find(entry => entry.tool === 'maestro').args.slice(0, maestroPrefix.length), maestroPrefix);
  }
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
