const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createEmulatorState, runWithEmulatorState, registerSignalRestore } = require('../scripts/e2e-emulator-state.cjs');

const STYLUS = 'stylus_handwriting_enabled';
const GBOARD = 'com.google.android.inputmethod.latin';

// Each test builds its own fake device; nothing is shared between tests. The fake speaks the few adb
// commands the helper may issue and records every call (arguments and options) in order.
function fakeDevice({ stylus = null, devices = ['emulator-5554\tdevice'], qemu = '1', wmSize = 'Physical size: 1080x2400', pmClear = 'Success\n', failOn } = {}) {
  const device = { stylus, calls: [], events: [] };
  device.adb = (args, options = {}) => {
    device.calls.push({ args, options });
    const key = args.join(' ');
    if (failOn && failOn(key)) throw new Error(`fake adb failed: ${key}`);
    if (args[0] === 'devices') return `List of devices attached\n${devices.join('\n')}\n\n`;
    assert.equal(args[0], '-s', `every call after "devices" must pin the serial: ${key}`);
    const rest = args.slice(2).join(' ');
    if (rest === 'shell getprop ro.kernel.qemu') return `${qemu}\n`;
    if (rest === `shell settings get secure ${STYLUS}`) return `${device.stylus}\n`;
    if (rest.startsWith(`shell settings put secure ${STYLUS} `)) { device.stylus = rest.split(' ').pop(); device.events.push(`stylus=${device.stylus}`); return ''; }
    if (rest === `shell settings delete secure ${STYLUS}`) { device.stylus = null; device.events.push('stylus=null'); return ''; }
    if (rest === `shell pm clear ${GBOARD}`) { device.events.push('gboard-clear'); return pmClear; }
    if (rest === 'shell input keyevent KEYCODE_HOME') { device.events.push('home'); return ''; }
    if (rest === 'shell wm size') return `${wmSize}\n`;
    if (rest.startsWith('shell input swipe ')) { device.events.push('touch'); return ''; }
    throw new Error(`unexpected adb call: ${key}`);
  };
  return device;
}
const writes = device => device.calls.filter(call => /settings (put|delete)|pm clear|input /.test(call.args.join(' ')));
const quiet = () => {};

test('a CI run makes no adb call at all', () => {
  const device = fakeDevice();
  const state = createEmulatorState({ env: { CI: 'true' }, adb: device.adb });
  state.setup();
  assert.equal(state.restore(), null);
  assert.deepEqual(device.calls, []);
});

test('an explicit device target makes no adb call at all', () => {
  const device = fakeDevice();
  const state = createEmulatorState({ env: { PANTRY_TEST_TARGET: 'device' }, adb: device.adb });
  state.setup();
  assert.equal(state.restore(), null);
  assert.deepEqual(device.calls, []);
  assert.equal(state.serial, null);
});

test('no device, several devices without a serial, or a device that is not ready fail before any write', () => {
  for (const devices of [[], ['emulator-5554\tdevice', 'emulator-5556\tdevice'], ['emulator-5554\toffline'], ['emulator-5554\tunauthorized']]) {
    const device = fakeDevice({ devices });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    assert.throws(() => state.setup(), /device|emulator/i);
    assert.equal(writes(device).length, 0);
    assert.equal(state.restore(), null);
    assert.equal(writes(device).length, 0);
  }
});

test('ANDROID_SERIAL selects among several devices and is pinned on every call', () => {
  const device = fakeDevice({ devices: ['emulator-5554\tdevice', 'emulator-5556\tdevice'], stylus: '1' });
  const state = createEmulatorState({ env: { ANDROID_SERIAL: 'emulator-5556' }, adb: device.adb });
  state.setup();
  assert.equal(state.serial, 'emulator-5556');
  for (const call of device.calls.slice(1)) assert.deepEqual(call.args.slice(0, 2), ['-s', 'emulator-5556']);
});

test('ANDROID_SERIAL naming an absent or not-ready device fails before any write', () => {
  for (const devices of [['emulator-5554\tdevice'], ['emulator-5556\toffline']]) {
    const device = fakeDevice({ devices });
    const state = createEmulatorState({ env: { ANDROID_SERIAL: 'emulator-5556' }, adb: device.adb });
    assert.throws(() => state.setup(), /emulator-5556/);
    assert.equal(writes(device).length, 0);
  }
});

test('a probed non-emulator is left unchanged and still has its serial pinned', () => {
  const device = fakeDevice({ qemu: '', devices: ['R58M123\tdevice'], stylus: '1' });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  assert.equal(state.serial, 'R58M123');
  assert.equal(state.restore(), null);
  assert.equal(writes(device).length, 0);
  assert.equal(device.stylus, '1');
});

test('a failed emulator probe fails before any write', () => {
  const device = fakeDevice({ failOn: key => key.includes('getprop') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  assert.throws(() => state.setup(), /getprop/);
  assert.equal(writes(device).length, 0);
  assert.equal(state.restore(), null);
});

test('an unreadable stylus value fails before any write', () => {
  const device = fakeDevice({ stylus: 'banana' });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  assert.throws(() => state.setup(), /banana/);
  assert.equal(writes(device).length, 0);
});

test('the old stylus value is restored exactly: null, 0 and 1', () => {
  for (const original of [null, '0', '1']) {
    const device = fakeDevice({ stylus: original });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    state.setup();
    assert.equal(device.stylus, '0', 'stylus is off during the run');
    assert.equal(state.restore(), null);
    assert.equal(device.stylus, original);
  }
});

test('setup order: save, stylus off, Gboard clear, HOME, touch gesture', () => {
  const device = fakeDevice({ stylus: '1' });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  assert.deepEqual(device.events, ['stylus=0', 'gboard-clear', 'home', 'touch']);
  const readIndex = device.calls.findIndex(call => call.args.join(' ').includes(`settings get secure ${STYLUS}`));
  const firstWrite = device.calls.findIndex(call => call.args.join(' ').includes('settings put'));
  assert.ok(readIndex >= 0 && readIndex < firstWrite, 'the old value is read before the first write');
});

test('the touch gesture stays inside the display and away from the status bar and navigation edge', () => {
  const device = fakeDevice({ wmSize: 'Physical size: 1080x2400\nOverride size: 540x1200' });
  createEmulatorState({ env: {}, adb: device.adb }).setup();
  const swipe = device.calls.find(call => call.args.includes('swipe')).args;
  const [x1, y1, x2, y2] = swipe.slice(swipe.indexOf('swipe') + 1, swipe.indexOf('swipe') + 5).map(Number);
  for (const x of [x1, x2]) assert.ok(x > 0 && x < 540, `x ${x} inside the override width`);
  for (const y of [y1, y2]) assert.ok(y > 1200 * 0.2 && y < 1200 * 0.7, `y ${y} inside the safe band of the override height`);
});

test('every adb call is bounded by a timeout', () => {
  const device = fakeDevice({ stylus: '1' });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  state.restore();
  assert.ok(device.calls.length > 5);
  for (const call of device.calls) assert.ok(call.options.timeout > 0 && call.options.timeout <= 15000, call.args.join(' '));
});

test('a failure midway through setup still restores the old value exactly', () => {
  for (const [failing, original] of [['pm clear', '1'], ['pm clear', null], ['KEYCODE_HOME', '0'], ['swipe', '1']]) {
    const device = fakeDevice({ stylus: original, failOn: key => key.includes(failing) });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    assert.throws(() => state.setup(), new RegExp(failing));
    assert.equal(state.restore(), null);
    assert.equal(device.stylus, original);
  }
});

test('an ambiguous write (the stylus put times out) still restores', () => {
  let timedOut = false;
  const device = fakeDevice({ stylus: '1' });
  const inner = device.adb;
  device.adb = (args, options) => {
    const result = inner(args, options);
    if (!timedOut && args.join(' ').includes('settings put')) { timedOut = true; throw Object.assign(new Error('spawnSync adb ETIMEDOUT'), { code: 'ETIMEDOUT' }); }
    return result;
  };
  const state = createEmulatorState({ env: {}, adb: device.adb });
  assert.throws(() => state.setup(), /ETIMEDOUT/);
  assert.equal(state.restore(), null);
  assert.equal(device.stylus, '1');
});

test('restore is idempotent: a second call does nothing', () => {
  const device = fakeDevice({ stylus: '1' });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  state.restore();
  const count = device.calls.length;
  assert.equal(state.restore(), null);
  assert.equal(device.calls.length, count);
});

test('a restore failure is returned, not thrown, and is not retried', () => {
  const device = fakeDevice({ stylus: '1', failOn: key => key.includes('settings put secure') && key.endsWith(' 1') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  const problem = state.restore();
  assert.match(problem, /stylus/i);
  const count = device.calls.length;
  assert.equal(state.restore(), null);
  assert.equal(device.calls.length, count);
});

test('the run wrapper restores after success and after a failing body', async () => {
  for (const bodyFails of [false, true]) {
    const device = fakeDevice({ stylus: '1' });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    const run = runWithEmulatorState(state, async () => { assert.equal(device.stylus, '0'); if (bodyFails) throw new Error('flow failed'); }, quiet);
    if (bodyFails) await assert.rejects(run, /flow failed/); else await run;
    assert.equal(device.stylus, '1');
  }
});

test('a setup failure skips the body, restores and reports the setup failure', async () => {
  const device = fakeDevice({ stylus: '1', failOn: key => key.includes('pm clear') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  let bodyRan = false;
  await assert.rejects(runWithEmulatorState(state, async () => { bodyRan = true; }, quiet), /pm clear/);
  assert.equal(bodyRan, false);
  assert.equal(device.stylus, '1');
});

test('a restore failure keeps the original failure and reports both', async () => {
  const device = fakeDevice({ stylus: '1', failOn: key => key.includes('settings put secure') && key.endsWith(' 1') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  const reported = [];
  await assert.rejects(runWithEmulatorState(state, async () => { throw new Error('flow failed'); }, message => reported.push(message)), /flow failed/);
  assert.equal(reported.length, 1);
  assert.match(reported[0], /stylus/i);
});

test('a restore failure alone fails an otherwise green run', async () => {
  const device = fakeDevice({ stylus: '1', failOn: key => key.includes('settings put secure') && key.endsWith(' 1') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  await assert.rejects(runWithEmulatorState(state, async () => {}, quiet), /stylus/i);
});

test('a CI run through the wrapper still runs the body with zero adb calls', async () => {
  const device = fakeDevice();
  const state = createEmulatorState({ env: { CI: 'true' }, adb: device.adb });
  let bodyRan = false;
  await runWithEmulatorState(state, async () => { bodyRan = true; }, quiet);
  assert.equal(bodyRan, true);
  assert.deepEqual(device.calls, []);
});

test('the signal path does nothing when setup never ran, and reports a failed restore', () => {
  const idle = fakeDevice();
  const idleProc = new EventEmitter();
  registerSignalRestore(idleProc, createEmulatorState({ env: {}, adb: idle.adb }), quiet);
  idleProc.emit('SIGTERM');
  assert.deepEqual(idle.calls, []);

  const device = fakeDevice({ stylus: '1', failOn: key => key.includes('settings put secure') && key.endsWith(' 1') });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  const proc = new EventEmitter();
  const reported = [];
  registerSignalRestore(proc, state, message => reported.push(message));
  proc.emit('SIGINT');
  assert.equal(reported.length, 1);
});

test('without ANDROID_SERIAL one ready device next to any other listing entry is rejected before any write', () => {
  for (const other of ['emulator-5556	offline', 'R58M123	unauthorized', 'R58M124	unknown']) {
    const device = fakeDevice({ devices: ['emulator-5554	device', other] });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    assert.throws(() => state.setup(), /exactly one/);
    assert.equal(writes(device).length, 0);
  }
});

test('daemon notices and the header are skipped when counting the listing', () => {
  const device = fakeDevice({ devices: ['* daemon not running; starting now at tcp:5037', '* daemon started successfully', 'emulator-5554	device'] });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  assert.equal(state.serial, 'emulator-5554');
});

test('Gboard clear must print exactly Success: a zero-exit Failed throws and restores the stylus value', () => {
  for (const original of ['1', null]) {
    const device = fakeDevice({ stylus: original, pmClear: 'Failed\n' });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    assert.throws(() => state.setup(), /Failed/);
    assert.deepEqual(device.events, ['stylus=0', 'gboard-clear']);
    assert.equal(state.restore(), null);
    assert.equal(device.stylus, original);
  }
});

test('Gboard clear output is trimmed before the Success comparison', () => {
  const state = createEmulatorState({ env: {}, adb: fakeDevice({ pmClear: '  Success \r\n' }).adb });
  state.setup();
});

test('a multiword status entry next to a ready device is counted and rejected before any write', () => {
  for (const other of ['R58M123\tno permissions (missing udev rules? user is in the plugdev group)', 'R58M124 garbage']) {
    const device = fakeDevice({ devices: ['emulator-5554\tdevice', other] });
    const state = createEmulatorState({ env: {}, adb: device.adb });
    assert.throws(() => state.setup(), /exactly one/);
    assert.equal(writes(device).length, 0);
  }
});

test('a malformed single-token entry next to a ready device is counted and rejected before any write', () => {
  const device = fakeDevice({ devices: ['emulator-5554\tdevice', 'unexpected-line'] });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  assert.throws(() => state.setup(), /exactly one/);
  assert.equal(writes(device).length, 0);
});

test('a single multiword-status entry alone is not ready and fails before any write', () => {
  const device = fakeDevice({ devices: ['R58M123\tno permissions (missing udev rules?)'] });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  assert.throws(() => state.setup(), /exactly one[\s\S]*R58M123 no permissions/);
  assert.equal(writes(device).length, 0);
});

test('the header, daemon notices and blank lines parse normally next to one ready entry', () => {
  const device = fakeDevice({ devices: ['', '* daemon not running; starting now at tcp:5037', '* daemon started successfully', 'emulator-5554\tdevice', ''] });
  const state = createEmulatorState({ env: {}, adb: device.adb });
  state.setup();
  assert.equal(state.serial, 'emulator-5554');
});

test('ANDROID_SERIAL still selects a known ready entry among multiword and malformed entries', () => {
  const device = fakeDevice({ devices: ['R58M123\tno permissions (missing udev rules?)', 'unexpected-line', 'emulator-5554\tdevice'] });
  const state = createEmulatorState({ env: { ANDROID_SERIAL: 'emulator-5554' }, adb: device.adb });
  state.setup();
  assert.equal(state.serial, 'emulator-5554');
});
