// Test fixture preload for tests/e2e-runner-preflight.test.cjs (loaded with `node --require`, never by production code).
// It stands in for everything outside the runner process: adb, Maestro and the fixture CLI are answered here, in-process,
// by wrapping child_process.spawnSync; no emulator, database or network is touched. Every call is appended to a JSON-lines
// timeline (PF_WORLD_LOG) so a test can assert order. The runner source itself runs unchanged.
// Configuration: PF_WORLD (JSON): devices, stylus, qemu, wmSize, pmClear, failOn (adb substrings that exit 1; installOutput is a failed install's stderr), installedHash (KAN-123),
// maestroStatus, signalInMaestro ('SIGINT' | 'SIGTERM': dispatched synchronously on the first Maestro start),
// dieInVerify (the helpers die during the first verify:* fixture instead), forkError / ghostExit / delayExit (a helper file name, see below; delayExit takes delayExitMs),
// lockFile and leakFile (a file the "Maestro" writes a link code into), postToSink (a port: the "Maestro" posts one ledger message
// to it from a second process, while this runner process is blocked), dieFlag (a file the "Maestro" creates: a helper stub in mode
// 'dies' exits when it appears, so it dies while the runner is blocked, after it was ready) and waitGone (pid files: the "Maestro" waits, bounded, until
// those helper processes have ended, so the runner finds their death already queued).
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const config = JSON.parse(process.env.PF_WORLD);
const record = entry => fs.appendFileSync(process.env.PF_WORLD_LOG, `${JSON.stringify(entry)}\n`);
const STYLUS = 'stylus_handwriting_enabled';
let stylus = config.stylus ?? null;
let signalled = false;

const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', error: undefined });

// A failed install answers with installOutput when the test sets it (KAN-123); every other injected failure says so.
const failureStderr = key => (config.installOutput && key.includes('install') ? config.installOutput : 'injected failure');
// KAN-123: installedHash makes the test app look installed with that base.apk SHA-256; without it, pm path lists nothing.
function installedQuery(rest) {
  if (rest.startsWith('shell pm path ')) return ok(config.installedHash ? 'package:/data/app/~~x/com.pantryflow.test-1/base.apk\n' : '');
  if (rest.startsWith('shell sha256sum ')) return ok(`${config.installedHash}  ${rest.split(' ').pop()}\n`);
  return null;
}

function adb(args, options) {
  const entry = { tool: 'adb', args, timeout: options.timeout };
  record(entry);
  const key = args.join(' ');
  if ((config.failOn || []).some(part => key.includes(part))) return { status: 1, stdout: '', stderr: failureStderr(key) };
  if (args[0] === 'devices') return ok(`List of devices attached\n${(config.devices || ['emulator-5554\tdevice']).join('\n')}\n\n`);
  const rest = (args[0] === '-s' ? args.slice(2) : args).join(' ');
  if (rest === 'shell getprop ro.kernel.qemu') return ok(`${config.qemu ?? '1'}\n`);
  if (rest === `shell settings get secure ${STYLUS}`) return ok(`${stylus}\n`);
  if (rest.startsWith(`shell settings put secure ${STYLUS} `)) { stylus = rest.split(' ').pop(); return ok(); }
  if (rest === `shell settings delete secure ${STYLUS}`) { stylus = null; return ok(); }
  if (rest.startsWith('shell pm clear ')) return ok(config.pmClear ?? 'Success\n');
  const installed = installedQuery(rest);
  if (installed) return installed;
  if (rest === 'shell wm size') return ok(`${config.wmSize ?? 'Physical size: 1080x2400'}\n`);
  if (rest === 'logcat -d -v threadtime') return ok('--------- beginning of main\n12-19 05:00:00.000  100  100 I ActivityManager: started\n');
  return ok(); // input, install, logcat -c, font_scale
}

const POSTER = `const http = require('node:http');
const body = JSON.stringify({ subject: 'intent-g1', text: JSON.stringify({ user_id: '11111111-1111-4111-8111-111111111111', request_id: 'g1', kind: 'intent' }) });
const req = http.request({ hostname: '127.0.0.1', port: Number(process.argv[1]), method: 'POST', path: '/emails' }, res => { res.resume(); res.on('end', () => console.log(res.statusCode)); });
req.on('error', error => { console.error(error.message); process.exit(1); });
req.end(body);`;
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// An ended process, also while it is still an unreaped zombie (this process cannot reap it while it is blocked).
// Only ESRCH proves the process is gone: any other probe error (EPERM, EINVAL, ...) leaves it unknown, so a failed probe must never be
// taken as an exit (taking every error as one could make a still-running helper look ended). `kill` is injectable for the classification test.
function gone(pid, kill = process.kill) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { kill(pid, 0); } catch (error) { return error.code === 'ESRCH'; }
  try { return /^\d+ \(.*\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; }
}
function waitGone(pidFile) {
  for (const deadline = Date.now() + 10000; Date.now() < deadline; sleepSync(20)) {
    try { if (gone(Number(fs.readFileSync(pidFile, 'utf8')))) return true; } catch { /* the helper has not written its pid yet */ }
  }
  return false;
}

// Makes the 'dies' helper stubs exit and waits until they are gone (at the first Maestro start, or with dieInVerify during verify:*).
function killHelpers() {
  if (config.dieFlag) fs.writeFileSync(config.dieFlag, '');
  for (const pidFile of config.waitGone || []) record({ event: 'gone', pidFile: path.basename(pidFile), gone: waitGone(pidFile) });
}

function maestro(args) {
  record({ tool: 'maestro', args, lockHeld: config.lockFile ? fs.existsSync(config.lockFile) : undefined });
  if (config.leakFile) fs.writeFileSync(config.leakFile, 'opened pantryflowtest://auth/callback?code=leaked-link-code-1\n');
  if (config.postToSink) {
    const post = realSpawnSync(process.execPath, ['-e', POSTER, String(config.postToSink)], { encoding: 'utf8', timeout: 20000 });
    record({ tool: 'sink-post', status: post.status === 0 ? Number(post.stdout) : null, stderr: post.stderr });
  }
  if (!config.dieInVerify) killHelpers();
  if (config.signalInMaestro && !signalled) { signalled = true; record({ event: config.signalInMaestro }); process.emit(config.signalInMaestro); }
  return config.maestroStatus ? { status: config.maestroStatus, stdout: '', stderr: '' } : ok();
}

const realSpawnSync = cp.spawnSync;
cp.spawnSync = (exe, args = [], options = {}) => {
  if (exe === process.env.ADB) return adb(args, options);
  if (exe === process.env.MAESTRO) return maestro(args);
  if (exe === process.execPath && String(args[1]).endsWith('e2e-fixtures.ts')) {
    record({ tool: 'fixture', command: args[2] });
    if (config.dieInVerify && String(args[2]).startsWith('verify:')) killHelpers();
    return ok();
  }
  return realSpawnSync(exe, args, options);
};
// forkError (a helper file name): the runner's fork of that helper yields a REAL spawn of an executable that does not exist, so the
// ChildProcess 'error' event (ENOENT) arrives asynchronously, as for a failed fork. ghostExit (a helper file name): the real child is
// returned, but its exit event is swallowed and its exit code hidden, as if the exit had never been delivered.
const zombies = new Set();
if (config.delayExit) {
  const realKill = process.kill;
  const realRead = fs.readFileSync;
  process.kill = function kill(pid, signal) { return signal === 0 && zombies.has(pid) ? true : realKill.call(process, pid, signal); };
  fs.readFileSync = function readFileSync(file, ...rest) {
    const match = /^\/proc\/(\d+)\/stat$/.exec(String(file));
    return match && zombies.has(Number(match[1])) ? `${match[1]} (node) Z 1 ${match[1]} 0 0 -1 0\n` : realRead.call(fs, file, ...rest);
  };
}
const realFork = cp.fork;
cp.fork = (file, ...rest) => {
  const name = path.basename(String(file));
  if (config.forkError === name) {
    record({ tool: 'fork-error', helper: name });
    return cp.spawn(path.join(os.tmpdir(), 'pf-no-such-executable'), [], { stdio: 'ignore' });
  }
  const child = realFork(file, ...rest);
  if (config.delayExit === name) {
    // The exit is delivered late (delayExitMs after the loop first sees it) and meanwhile the helper looks like an unreaped Linux zombie:
    // exitCode/signalCode read null, kill(pid, 0) succeeds and /proc/<pid>/stat says state Z. Then the real exit is replayed.
    // Node emits ('exit', this.exitCode, this.signalCode) through the getters above, so the held args are masked null; replay the saved real values instead.
    let hidden = true;
    let exitCode = null;
    let signalCode = null;
    Object.defineProperty(child, 'exitCode', { get: () => (hidden ? null : exitCode), set: value => { exitCode = value; }, configurable: true });
    Object.defineProperty(child, 'signalCode', { get: () => (hidden ? null : signalCode), set: value => { signalCode = value; }, configurable: true });
    const emit = child.emit.bind(child);
    child.emit = (event, ...args) => {
      if (event !== 'exit' || !hidden) return emit(event, ...args);
      zombies.add(child.pid);
      record({ event: 'exit-held', pid: child.pid });
      setTimeout(() => { hidden = false; zombies.delete(child.pid); record({ event: 'exit-released', pid: child.pid }); emit(event, exitCode, signalCode); }, config.delayExitMs || 300);
      return true;
    };
  }
  if (config.ghostExit === name) {
    const emit = child.emit.bind(child);
    child.emit = (event, ...args) => (event === 'exit' ? false : emit(event, ...args));
    Object.defineProperty(child, 'exitCode', { get: () => null, set: () => {} });
    Object.defineProperty(child, 'signalCode', { get: () => null, set: () => {} });
  }
  return child;
};
const realExit = process.exit;
process.exit = code => { record({ event: 'process.exit', code }); return realExit.call(process, code); };
module.exports = { gone };
