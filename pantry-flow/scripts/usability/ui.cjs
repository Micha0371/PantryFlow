const fs = require('node:fs');
const path = require('node:path');
const { XML } = require('@expo/config-plugins');
const core = require('./core.cjs');
const locks = require('../e2e-lock.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const tree = async device => core.elements(await XML.parseXMLAsync(await device.tree()));

async function captureAttempt(device) {
  const before = await tree(device);
  const png = await device.screen();
  const after = await tree(device);
  if (!before.length || !after.length || core.fingerprint(before) !== core.fingerprint(after)) return null;
  return { png, observation: { fingerprint: core.fingerprint(after), elements: after, used: false, viewport: await device.size() } };
}
async function capture({ dir, state, device }) {
  // Failed captures discard old targets; no fallback to cached XML or images.
  state.observation = null;
  core.write(dir, 'state.json', state);
  const first = await captureAttempt(device).catch(() => null);
  const captured = first || await captureAttempt(device).catch(() => null);
  if (!captured) throw new Error('Could not capture a stable screen; retry screen. Old targets have been discarded.');
  const image = `screen-${String(state.step + 1).padStart(3, '0')}.png`;
  fs.writeFileSync(path.join(dir, image), captured.png);
  const observation = { ...captured.observation, image };
  console.log('Screenshot: ' + path.join(dir, image) + ' (inspect it before choosing the next action)');
  observation.elements.forEach((e, n) => console.log(`${n}: ${e.role} "${e.text}" ${e.label} ${e.enabled ? '' : 'disabled'} @${e.x},${e.y}`));
  return { observation, detail: { image } };
}
function coordinates(state, command, args) {
  if (command === 'tapxy') {
    const [x, y] = args.map(Number);
    if (![x, y].every(Number.isInteger) || x < 0 || y < 0 || x >= state.observation.viewport[0] || y >= state.observation.viewport[1]) {
      throw new Error('Invalid screen coordinates');
    }
    return { x, y };
  }
  const element = state.observation.elements[Number(args[0])];
  if (!element?.enabled) throw new Error('Choose a visible enabled element');
  return { x: element.x, y: element.y };
}
async function tap({ state, command, args, device, spec }) {
  core.assertFresh(state, await tree(device));
  const { x, y } = coordinates(state, command, args);
  if (command !== 'rapid-tap') {
    await device.shell(`input tap ${x} ${y}`);
    return { detail: { x, y } };
  }
  if (!spec.stress) throw new Error('Rapid taps belong only to the deliberate stress scenario K');
  const count = Number(args[1]), interval = Number(args[2]);
  const script = core.burstScript(x, y, count, interval);
  const started = Date.now();
  await device.shell(script);
  const elapsedMs = Date.now() - started;
  console.log(`Rapid taps: ${count} sent in one burst; the transport took ${elapsedMs} ms (not proof of the achieved interval)`);
  return { detail: { count, intervalMs: interval, elapsedMs, deliberateStress: true } };
}
async function type({ args, device }) {
  const text = args.join(' ');
  if (!text || text.length > 300 || /[^\x20-\x7e]/.test(text) || text.includes('%s')) {
    throw new Error('Type supports 1–300 ASCII characters, excluding literal %s');
  }
  await device.shell('input text ' + core.shellQuote(text.replaceAll(' ', '%s')));
  return { detail: { chars: text.length } };
}
async function key({ args, device }) {
  const code = { back: 4, enter: 66, home: 3, del: 67 }[args[0]];
  if (!code) throw new Error('Unknown key');
  await device.shell('input keyevent ' + code);
  return { detail: { key: args[0] } };
}
async function pause({ command, args, device }) {
  const seconds = Number(args[0]), max = command === 'wait' ? 10 : 120;
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > max) throw new Error('Invalid wait duration');
  if (command === 'background') await device.shell('input keyevent 3');
  await sleep(seconds * 1000);
  if (command === 'background') await device.shell('monkey -p ' + core.APP + ' -c android.intent.category.LAUNCHER 1');
  return { detail: { seconds } };
}
async function swipe({ command, args, device }) {
  // pull and swipe up/down start inside the vertical scroll container, not on the search field or chips above it.
  const pull = command === 'pull', direction = pull ? 'down' : args[0];
  if (!pull && !Object.hasOwn(core.SWIPES, direction)) throw new Error('Unknown swipe'); // before touching the device
  // Only vertical moves need the UI dump; left/right keep the fixed path without one.
  const dumped = direction === 'up' || direction === 'down' ? await XML.parseXMLAsync(await device.tree()) : null, size = await device.size();
  const path = pull ? core.pullPath(dumped, size) : core.swipePath(dumped, size, direction);
  await device.shell(`input swipe ${path.from.join(' ')} ${path.to.join(' ')} 300`);
  return { detail: { direction, start: path.start, from: path.from, to: path.to } };
}
function mark({ args }) {
  if (args[0] !== 'signed-in') throw new Error('Unknown marker');
  return { detail: { name: 'signed-in' } };
}
async function mail({ cfg, args, device }) {
  if (cfg.scenario !== 'I') throw new Error('Mail is available only in scenario I');
  await device.mail(args[0]);
  return { detail: { action: args[0] || 'show' } };
}
const handlers = { screen: capture, tap, tapxy: tap, 'rapid-tap': tap, type, key, wait: pause, background: pause, swipe, pull: swipe, mark, mail };
async function perform(context) {
  if (!Object.hasOwn(handlers, context.command)) throw new Error('Unknown UI command');
  return handlers[context.command](context);
}
async function setFault(key) {
  const response = await fetch('http://127.0.0.1:54329/__test/' + key, { method: 'POST', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Fault schedule failed');
}
async function applyFaultSchedule(dir, spec, step) {
  const schedule = spec.faultSchedule;
  if (!schedule || ![schedule.onAfterCommand, schedule.offAfterCommand].includes(step)) return;
  const on = step === schedule.onAfterCommand;
  const keys = on ? ['fail-reads', 'fail-shopping-reads', 'delay-write'] : ['restore'];
  // Each control must complete before the next, and before the next participant command.
  await keys.reduce((previous, key) => previous.then(() => setFault(key)), Promise.resolve());
  core.append(dir, 'harness.jsonl', { time: Date.now(), event: on ? 'fault-on' : 'fault-off', afterCommand: step });
}
function rejectCommand(dir, state, command, started, recorded) {
  if (state.observation) state.observation.used = true;
  if (recorded) {
    core.append(dir, 'harness.jsonl', { time: Date.now(), event: 'command-error-after-action' });
  } else {
    state.step++;
    core.append(dir, 'actions.jsonl', { step: state.step, time: Date.now(), command, outcome: 'rejected', detail: {}, durationMs: Date.now() - started });
  }
  core.write(dir, 'state.json', state);
}
async function execute(dir, command, args, device) {
  const cfg = core.read(dir, 'run.json'), spec = core.scenarios[cfg.scenario];
  if (cfg.status !== 'ready') throw new Error('This run is not ready');
  const state = fs.existsSync(path.join(dir, 'state.json')) ? core.read(dir, 'state.json') : { step: 0 };
  if (state.step >= spec.budget) throw new Error('Scenario command budget reached');
  const started = Date.now();
  let recorded = false;
  try {
    const { detail, observation } = await perform({ dir, state, command, args, device, cfg, spec });
    if (state.observation && command !== 'screen' && command !== 'mark') state.observation.used = true;
    state.step++;
    if (observation) state.observation = observation;
    core.append(dir, 'actions.jsonl', { step: state.step, time: Date.now(), command, detail, durationMs: Date.now() - started });
    core.write(dir, 'state.json', state);
    recorded = true;
    await applyFaultSchedule(dir, spec, state.step);
    return { step: state.step, command };
  } catch (error) {
    rejectCommand(dir, state, command, started, recorded);
    throw error;
  }
}
function viewport(output) {
  const sizes = output.trim().split(/\r?\n/).map(line => line.split(': ')[1]?.split('x').map(Number));
  const size = sizes.at(-1);
  if (size?.length !== 2 || !size.every(n => Number.isInteger(n) && n > 0)) throw new Error('Unknown viewport');
  return size;
}
function liveDevice(cfg) {
  const adb = (args, binary = false) => core.capture(cfg.adb, ['-s', cfg.serial, ...args], { encoding: binary ? null : 'utf8', timeout: 15000 });
  return {
    tree: () => {
      adb(['shell', 'rm', '-f', '/sdcard/pantryflow-usability.xml']);
      adb(['shell', 'uiautomator', 'dump', '/sdcard/pantryflow-usability.xml']);
      return adb(['exec-out', 'cat', '/sdcard/pantryflow-usability.xml']);
    },
    screen: () => adb(['exec-out', 'screencap', '-p'], true),
    shell: s => adb(['shell', s]),
    size: () => viewport(adb(['shell', 'wm', 'size'])),
    mail: sub => {
      const out = core.capture(process.execPath, ['--import', 'tsx', path.join(__dirname, 'fixtures.ts'), 'mail', cfg.id, ...(sub ? [sub] : [])], { timeout: 20000, env: { ...process.env, PANTRY_E2E_RUNNER_PID: String(cfg.pid) } });
      console.log(out.trim());
    },
  };
}
async function main() {
  const [id, cmd, ...args] = process.argv.slice(2), dir = core.existingRunPath(id), cfg = core.read(dir, 'run.json');
  const lock = JSON.parse(fs.readFileSync(locks.lockFile(), 'utf8'));
  if (lock.pid !== cfg.pid || !locks.isAlive(cfg.pid)) throw new Error('Run controller is no longer active');
  const file = path.join(dir, 'ui-command.lock');
  locks.acquireRunLock(file, process.pid, locks.isAlive, dir);
  try { await execute(dir, cmd, args, liveDevice(cfg)); } finally { locks.releaseRunLock(file, process.pid); }
}
module.exports = { execute, liveDevice, viewport };
if (require.main === module) main().catch(e => {
  const safe = ['Screen changed', 'Could not capture', 'Scenario command', 'This run', 'Run controller', 'Choose a visible', 'Rapid taps', 'Type supports', 'Unknown', 'Invalid', 'Mail is'];
  console.error(safe.some(p => String(e.message).startsWith(p)) ? e.message : 'UI command failed; capture a fresh screen or ask the controller. No input values logged.');
  process.exitCode = 1;
});
