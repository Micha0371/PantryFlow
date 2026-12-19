// KAN-305: a known keyboard state on the local emulator before the e2e flows run.
// Stylus handwriting is switched off (its old value is saved and restored exactly), Gboard's data is cleared once
// per run (DESTRUCTIVE: its preferences and learned words are not restored), and Android is returned to touch mode.
// A no-op in CI and for an explicit device target, without any adb call. Pure decision logic: adb is injected.
const STYLUS = 'stylus_handwriting_enabled';
const GBOARD = 'com.google.android.inputmethod.latin';
const TIMEOUT = 15000;

const shouldRun = env => !env.CI && env.PANTRY_TEST_TARGET !== 'device';

// Listed devices ([serial, state]) from `adb devices` output. Only blank lines, the header and daemon notices are
// skipped; every other line is an entry, so a multiword state ("no permissions (...)") or a malformed line is counted
// (a lone token gets the empty state) and can never be ignored.
const parseDevices = text => text.split(/\r?\n/).map(line => line.trim())
  .filter(line => line && !line.startsWith('*') && !/^List of devices attached/.test(line))
  .map(line => { const [serial, ...state] = line.split(/\s+/); return [serial, state.join(' ')]; });

function resolveSerial(listing, wanted) {
  const entries = parseDevices(listing);
  if (wanted) {
    const entry = entries.find(([serial]) => serial === wanted);
    if (!entry || entry[1] !== 'device') throw new Error(`ANDROID_SERIAL ${wanted} is not a ready device (adb reports ${entry ? entry[1] : 'no such device'})`);
    return wanted;
  }
  // The target must be unambiguous: one listing entry, and it is ready (a second offline/unauthorized/unknown device is not ignored).
  if (entries.length !== 1 || entries[0][1] !== 'device') throw new Error(`Expected exactly one ready adb device or ANDROID_SERIAL; adb lists ${entries.length} (${entries.map(([serial, state]) => `${serial} ${state}`).join(', ') || 'none'})`);
  return entries[0][0];
}

// A swipe in the middle band of the display: a touch event returns Android to touch mode, it never lands on the status bar or navigation edge.
function touchGesture(sizeText) {
  const sizes = [...sizeText.matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)];
  const chosen = sizes.find(match => match[1] === 'Override') || sizes[0];
  if (!chosen) throw new Error(`Could not read the display size from "wm size": ${sizeText.trim()}`);
  const width = Number(chosen[2]);
  const height = Number(chosen[3]);
  const y = Math.round(height * 0.4);
  return ['shell', 'input', 'swipe', String(Math.round(width * 0.4)), String(y), String(Math.round(width * 0.6)), String(y), '150'];
}

function createEmulatorState({ env, adb }) {
  let serial = null;
  let active = false;
  let restored = false;
  let saved;
  const call = (args, options) => adb(serial ? ['-s', serial, ...args] : args, { timeout: TIMEOUT, ...options });
  const putStylus = value => call(value === null ? ['shell', 'settings', 'delete', 'secure', STYLUS] : ['shell', 'settings', 'put', 'secure', STYLUS, value]);
  return {
    get serial() { return serial; },
    setup() {
      if (!shouldRun(env)) return;
      serial = resolveSerial(call(['devices']), env.ANDROID_SERIAL);
      if (String(call(['shell', 'getprop', 'ro.kernel.qemu'])).trim() !== '1') return; // a probed physical device is left unchanged
      const old = String(call(['shell', 'settings', 'get', 'secure', STYLUS])).trim();
      if (old !== 'null' && old !== '0' && old !== '1') throw new Error(`Unexpected ${STYLUS} value "${old}"`);
      saved = old === 'null' ? null : old;
      // From the first write on, a failure (even an ambiguous timeout) must restore.
      active = true;
      putStylus('0');
      const cleared = String(call(['shell', 'pm', 'clear', GBOARD])).trim();
      if (cleared !== 'Success') throw new Error(`Clearing Gboard data did not report Success: "${cleared}"`);
      call(['shell', 'input', 'keyevent', 'KEYCODE_HOME']);
      call(touchGesture(String(call(['shell', 'wm', 'size']))));
    },
    // Idempotent and never throws; returns null on success or the problem text.
    restore() {
      if (!active || restored) return null;
      restored = true;
      try { putStylus(saved); return null; } catch (error) {
        return `Could not restore ${STYLUS} (${saved === null ? 'unset' : saved}): ${error.message}`;
      }
    },
  };
}

// Setup, body, restore. A restore problem fails the run but never replaces the body's own failure.
async function runWithEmulatorState(state, body, report = console.error) {
  let failure;
  try { state.setup(); await body(); } catch (error) { failure = error; }
  const problem = state.restore();
  if (problem) { report(problem); failure ||= new Error(problem); }
  if (failure) throw failure;
}

// Ctrl-C / termination: restore before the process exits (idempotent with the wrapper's own restore).
function registerSignalRestore(proc, state, report = console.error, signals = ['SIGINT', 'SIGTERM']) {
  for (const signal of signals) proc.once(signal, () => { const problem = state.restore(); if (problem) report(problem); });
}

module.exports = { createEmulatorState, runWithEmulatorState, registerSignalRestore, shouldRun, STYLUS, GBOARD };
