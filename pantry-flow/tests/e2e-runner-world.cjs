// Test fixture preload for tests/e2e-runner-preflight.test.cjs (loaded with `node --require`, never by production code).
// It stands in for everything outside the runner process: adb, Maestro and the fixture CLI are answered here, in-process,
// by wrapping child_process.spawnSync; no emulator, database or network is touched. Every call is appended to a JSON-lines
// timeline (PF_WORLD_LOG) so a test can assert order. The runner source itself runs unchanged.
// Configuration: PF_WORLD (JSON): devices, stylus, qemu, wmSize, pmClear, failOn (adb substrings that exit 1),
// maestroStatus, signalInMaestro ('SIGINT' | 'SIGTERM': dispatched synchronously on the first Maestro start),
// lockFile and leakFile (a file the "Maestro" writes a link code into).
const cp = require('node:child_process');
const fs = require('node:fs');
const config = JSON.parse(process.env.PF_WORLD);
const record = entry => fs.appendFileSync(process.env.PF_WORLD_LOG, `${JSON.stringify(entry)}\n`);
const STYLUS = 'stylus_handwriting_enabled';
let stylus = config.stylus ?? null;
let signalled = false;

const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', error: undefined });

function adb(args, options) {
  const entry = { tool: 'adb', args, timeout: options.timeout };
  record(entry);
  const key = args.join(' ');
  if ((config.failOn || []).some(part => key.includes(part))) return { status: 1, stdout: '', stderr: 'injected failure' };
  if (args[0] === 'devices') return ok(`List of devices attached\n${(config.devices || ['emulator-5554\tdevice']).join('\n')}\n\n`);
  const rest = (args[0] === '-s' ? args.slice(2) : args).join(' ');
  if (rest === 'shell getprop ro.kernel.qemu') return ok(`${config.qemu ?? '1'}\n`);
  if (rest === `shell settings get secure ${STYLUS}`) return ok(`${stylus}\n`);
  if (rest.startsWith(`shell settings put secure ${STYLUS} `)) { stylus = rest.split(' ').pop(); return ok(); }
  if (rest === `shell settings delete secure ${STYLUS}`) { stylus = null; return ok(); }
  if (rest.startsWith('shell pm clear ')) return ok(config.pmClear ?? 'Success\n');
  if (rest === 'shell wm size') return ok(`${config.wmSize ?? 'Physical size: 1080x2400'}\n`);
  if (rest === 'logcat -d -v threadtime') return ok('--------- beginning of main\n12-19 05:00:00.000  100  100 I ActivityManager: started\n');
  return ok(); // input, install, logcat -c, font_scale
}

function maestro(args) {
  record({ tool: 'maestro', args, lockHeld: config.lockFile ? fs.existsSync(config.lockFile) : undefined });
  if (config.leakFile) fs.writeFileSync(config.leakFile, 'opened pantryflowtest://auth/callback?code=leaked-link-code-1\n');
  if (config.signalInMaestro && !signalled) { signalled = true; record({ event: config.signalInMaestro }); process.emit(config.signalInMaestro); }
  return config.maestroStatus ? { status: config.maestroStatus, stdout: '', stderr: '' } : ok();
}

const realSpawnSync = cp.spawnSync;
cp.spawnSync = (exe, args = [], options = {}) => {
  if (exe === process.env.ADB) return adb(args, options);
  if (exe === process.env.MAESTRO) return maestro(args);
  if (exe === process.execPath && String(args[1]).endsWith('e2e-fixtures.ts')) { record({ tool: 'fixture', command: args[2] }); return ok(); }
  return realSpawnSync(exe, args, options);
};
const realExit = process.exit;
process.exit = code => { record({ event: 'process.exit', code }); return realExit.call(process, code); };
