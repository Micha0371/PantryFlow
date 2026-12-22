const { spawnSync, fork } = require('node:child_process');
const fs = require('node:fs');
const { lockFile, isAlive, acquireRunLock, releaseRunLock } = require('./e2e-lock.cjs');
const path = require('node:path');
const { selectFlows, fontScaleSteps, CONFIRMATION_FILES, RECOVERY_FILES, FONT_CHANGE_FILES } = require('./e2e-flows.cjs');
const { logcatProblem } = require('./e2e-logcat.cjs');
const { scrubText, scrubTree } = require('./e2e-scrub.cjs');
const { createEmulatorState, runWithEmulatorState, registerSignalRestore } = require('./e2e-emulator-state.cjs');
const { startEdge, setAdmission, repauseAdmission, sinkPort, sinkBindHost } = require('./run-edge-local.cjs');
const { TEST_PACKAGE, sha256File, installDecision, installFailure } = require('./e2e-install.cjs');
const root = path.resolve(__dirname, '..');
const out = path.join(root, '.verification/maestro');
fs.mkdirSync(out, { recursive: true });
const adb = process.env.ADB || 'adb';
const maestro = process.env.MAESTRO || 'maestro';
// KAN-305: on a local emulator the preflight resolves one serial, and every adb call and Maestro start is pinned to it.
// In CI and for an explicit device target the preflight does nothing and the previous behaviour (implicit ANDROID_SERIAL) stays.
// Bounded adb for the preflight (a timeout is an error, never a hang).
const preflightAdb = (args, options) => {
  const result = spawnSync(adb, args, { encoding: 'utf8', ...options });
  if (result.error) throw new Error(`adb ${args.join(' ')}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`adb ${args.join(' ')} exited ${result.status}: ${(result.stderr || '').trim()}`);
  return result.stdout;
};
const emulator = createEmulatorState({ env: process.env, adb: preflightAdb });
const adbArgs = args => (emulator.serial ? ['-s', emulator.serial, ...args] : args);
// Maestro does not use ADB's ANDROID_SERIAL to select its own driver target.
const maestroDevice = () => { const serial = emulator.serial || process.env.ANDROID_SERIAL; return serial ? ['--device', serial] : []; };
// A physical-device run installs the ARM64 build; the emulator default is unchanged.
const apk = process.env.PANTRY_TEST_APK || '.verification/pantryflow-test.apk';
// Only a test build may be installed; the production package is never touched.
if (!/^\.verification\/pantryflow-test[\w-]*\.apk$/.test(apk.replaceAll('\\', '/'))) {
  throw new Error(`PANTRY_TEST_APK must name a .verification/pantryflow-test*.apk build, not ${apk}`);
}
// Each Maestro start reinstalls its driver by default; on a physical phone every reinstall
// can raise an install prompt (Xiaomi cancels it when unattended), so keep one install there.
const testOptions = process.env.PANTRY_TEST_TARGET === 'device' ? ['--no-reinstall-driver'] : [];
// KAN-123: a device run skips the install when the same build is already on the phone (see e2e-install.cjs).
// The install's output is captured (and echoed) so a refused install can name its cause and remedy.
const installApp = () => {
  const decision = installDecision({ target: process.env.PANTRY_TEST_TARGET, localHash: () => sha256File(path.join(root, apk)),
    query: args => preflightAdb(adbArgs(args), { cwd: root, timeout: 15000 }), pkg: TEST_PACKAGE });
  if (!decision.install) { console.log(`App install skipped: ${decision.reason}.`); return; }
  console.log(`Installing ${apk}: ${decision.reason}.`);
  const result = spawnSync(adb, adbArgs(['install', '-r', apk]), { cwd: root, encoding: 'utf8' });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(installFailure(result.status, `${result.stdout || ''}${result.stderr || ''}`));
};
const run = (exe, args, options = {}) => {
  // Every adb call of the runner goes through here, so the pinned serial (KAN-305) applies to all of them.
  const result = spawnSync(exe, exe === adb ? adbArgs(args) : args, { cwd: root, stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${path.basename(exe)} exited ${result.status}`);
  return result;
};
// The fixture commands may run while this runner holds the lock; they must know it is theirs.
const fixture = command => run(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/e2e-fixtures.ts', command],
  { env: { ...process.env, PANTRY_E2E_RUNNER_PID: String(process.pid) } });
let proxy;
// The served delete-account function and its ledger sink (only for the account-deletion flows); module level so the signal handler can stop them.
let edge;
let sink;
// Only a test lowers the startup deadline of the two helper processes (10 s).
const helperStartMs = Number(process.env.PANTRY_E2E_HELPER_START_MS) || 10000;
// A helper that ended without this runner's own kill(): child -> what to report. helperLabels names every helper;
// helperReady holds those that reported ready (a helper that failed to start is reported by its startup error, never as a death).
const helperDeaths = new Map();
const helperLabels = new Map();
const helperReady = new Set();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// Forks a helper process (its own process: spawnSync blocks this one for a whole flow, which would starve an in-process helper).
// `ready` settles on its first message, its error or exit, or the deadline; every settlement clears the timer and the startup listeners.
// The child is returned at once so the caller can kill it on any path. A permanent watcher records an end that is not our own kill().
function startHelper(file, label, env = {}) {
  const child = fork(path.join(__dirname, file), { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  helperLabels.set(child, label);
  child.on('error', error => helperDeaths.set(child, `${label} failed: ${error.message}`));
  child.on('exit', (code, signal) => { if (!child.killed) helperDeaths.set(child, `${label} exited unexpectedly (${signal ?? `code ${code}`})`); });
  const ready = new Promise((resolve, reject) => {
    const settle = done => { clearTimeout(timer); child.off('message', onMessage); child.off('error', onError); child.off('exit', onExit); done(); };
    const onMessage = () => { helperReady.add(child); settle(resolve); };
    const onError = error => settle(() => reject(error));
    const onExit = (code, signal) => settle(() => reject(Error(`${label} exited ${code ?? signal}`)));
    const timer = setTimeout(() => settle(() => { child.kill(); reject(Error(`${label} did not start`)); }), helperStartMs);
    child.on('message', onMessage);
    child.on('error', onError);
    child.on('exit', onExit);
  });
  return { child, ready };
}
// spawnSync keeps this process's event loop blocked for the whole flow, so a helper that died meanwhile is still a queued event:
// let the loop run a full turn (timers, then the poll phase that reaps children and delivers exit events) before judging.
// A helper whose process is gone but whose exit is not yet delivered gets a bounded wait; if none arrives it is still reported, never assumed alive.
// Returns what to report for a ready helper that ended without our kill(), else null. Never throws.
// "Gone" is not only a failed kill(pid, 0): on Linux an ended child that is not reaped yet is a zombie, and kill(pid, 0) still succeeds for it,
// so the loop would not wait for the exit event and the death would go unnoticed. /proc/<pid>/stat state Z marks that case. Where /proc
// cannot be read (Windows, macOS) or the pid is unknown, the answer stays the shared isAlive() one (EPERM and errors never prove an exit).
function helperGone(pid) {
  if (!isAlive(pid)) return true;
  try { return /^\d+ \(.*\) Z /.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; }
}
async function helperProblem(child) {
  if (!child || !helperReady.has(child)) return null;
  await pause(0);
  await new Promise(resolve => setImmediate(resolve));
  const unreported = () => !helperDeaths.has(child) && child.exitCode === null && child.signalCode === null;
  for (let tries = 0; tries < 100 && unreported() && helperGone(child.pid); tries++) await pause(10);
  if (helperDeaths.has(child)) return helperDeaths.get(child);
  if (!child.killed && (child.exitCode !== null || child.signalCode !== null || helperGone(child.pid))) return `${helperLabels.get(child)} ended unexpectedly (its exit was not reported)`;
  return null;
}
async function assertHelpersAlive(...helpers) {
  for (const child of helpers) { const problem = await helperProblem(child); if (problem) throw new Error(problem); }
}
// KAN-302: CI uploads the output folder (android-e2e-diagnostics), and Maestro's debug output records the links a flow opens.
// Sweeps it on every exit path (a Maestro child still alive on Ctrl-C can write after it); never throws; returns null, or the problem naming each file left unscrubbed (never a value).
const scrubOutput = () => { try { const { leftovers } = scrubTree(out); return leftovers.length ? `Link codes left unscrubbed in ${out} (content withheld or file removed): ${leftovers.map(left => `${left.file} (${left.count ? `${left.count} lines` : left.error})`).join(', ')}` : null; } catch (error) { return `Could not scrub ${out}: ${error.message}`; } };
// Put the device font back to 1.0 (idempotent). Used per flow, in the outer finally and on Ctrl-C so the device is never left at 2.0.
// Always call it unconditionally and keep the first problem (a short-circuiting assignment would skip the restore).
// A hung adb is cut off after 15 s (counts as a problem), so it cannot block a finally or the signal handler. Never throws, so it cannot replace a flow's own error; returns null on success or the problem text, which runAll records with ||=.
const restoreFont = () => { try { run(adb, ['shell', 'settings', 'put', 'system', 'font_scale', '1.0'], { timeout: 15000 }); return null; } catch (error) { console.error(`Could not restore font_scale 1.0: ${error.message}`); return `Could not restore font_scale 1.0: ${error.message}`; } };
// The signal handler's steps are independent: one that throws is reported and the next still runs.
const attempt = step => { try { step(); } catch (error) { console.error(error.message); } };
async function runAll(flows) {
  let failure;
  let fontRestoreProblem;
  let admissionProblem;
  const started = startHelper('e2e-proxy.cjs', 'Local test proxy', { PANTRY_E2E_RUNNER_PID: String(process.pid) });
  proxy = started.child;
  try {
    await started.ready;
    // prepare resets only the four reserved fixture accounts, not the database.
    // Build before invocation using e2e:prepare + e2e:build, then fresh fixtures here.
    // prepare writes the env file (baked into the APK build); each flow then gets its own seed.
    fixture('prepare');
    installApp();
    run(adb, ['logcat', '-c']);
    const maestroEnv = extra => ({ ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true', ...extra });
    const maestroFlow = (file, report, extra) => run(maestro, [...maestroDevice(), 'test', ...testOptions, '--format', 'junit',
      '--output', `.verification/maestro/${report.xml}`, '--debug-output', `.verification/maestro/${report.debug}`,
      `.maestro/${file}.yaml`], { shell: process.platform === 'win32', env: maestroEnv(extra) });
    const readState = () => JSON.parse(fs.readFileSync(path.join(root, '.verification/confirmation-state.json'), 'utf8'));
    const readRecovery = () => JSON.parse(fs.readFileSync(path.join(root, '.verification/recovery-state.json'), 'utf8'));
    for (const flow of flows) {
      fixture(`seed:${flow.name}`);
      const fontSteps = fontScaleSteps(flow);
      try {
        if (fontSteps) run(adb, fontSteps.set);
        try {
          if (flow.edge && !edge) {
            // The sink first (the function posts to it), then the function; startEdge returns once the gateway routes it. Admission stays paused.
            // The sink listens on one address (KAN-219: loopback, or the stack gateway on Linux; it throws when none is usable), never on all interfaces.
            const startedSink = startHelper('e2e-ledger-sink.cjs', 'Local ledger sink', { PANTRY_E2E_SINK_PORT: String(sinkPort), PANTRY_E2E_SINK_BIND: sinkBindHost() });
            sink = startedSink.child;
            await startedSink.ready;
            edge = startEdge();
          }
          // 'open' is the only unpausing step in the runner; the finally below re-pauses it on every path, and the outer finally and the signal handler repeat that.
          if (flow.edge) setAdmission(flow.edge !== 'open');
          if (flow.name === 'confirmation') {
            // One test: the PKCE link only opens in the app that registered, so the steps run as a unit.
            maestroFlow(CONFIRMATION_FILES.register, { xml: 'confirmation-register.xml', debug: 'confirmation-register' });
            fixture('confirmation-first');
            maestroFlow(CONFIRMATION_FILES.complete, { xml: 'confirmation-first-complete.xml', debug: 'confirmation-first-complete' }, { MAESTRO_CONFIRMATION_URL: readState().confirmed });
            fixture('confirmation-reset');
            maestroFlow(CONFIRMATION_FILES.register, { xml: 'confirmation-register.xml', debug: 'confirmation-register' });
            fixture('confirmation-expired');
            maestroFlow(CONFIRMATION_FILES.resend, { xml: 'confirmation-resend.xml', debug: 'confirmation-resend' }, { MAESTRO_CONFIRMATION_URL: readState().expired });
            fixture('confirmation-resent');
            maestroFlow(CONFIRMATION_FILES.complete, { xml: 'confirmation-complete.xml', debug: 'confirmation-complete' }, { MAESTRO_CONFIRMATION_URL: readState().confirmed });
          } else if (flow.name === 'recovery') {
            // One test: the reset link only opens in the app that requested it. The fixture reads the link from Mailpit and
            // Maestro gets it in an environment variable; it is never printed.
            maestroFlow(RECOVERY_FILES.request, { xml: 'recovery-request.xml', debug: 'recovery-request' });
            fixture('recovery-link');
            maestroFlow(RECOVERY_FILES.reset, { xml: 'recovery-reset.xml', debug: 'recovery-reset' }, { MAESTRO_RESET_URL: readRecovery().reset });
          } else if (flow.name === 'font-scale-change') {
            // One test: the font changes while the app stays open, so the check file must not relaunch it.
            maestroFlow(FONT_CHANGE_FILES.open, { xml: 'font-scale-change-open.xml', debug: 'font-scale-change-open' });
            run(adb, fontSteps.change);
            maestroFlow(FONT_CHANGE_FILES.check, { xml: 'font-scale-change-check.xml', debug: 'font-scale-change-check' });
          } else {
            maestroFlow(flow.file, { xml: flow.xml, debug: flow.debug });
          }
          // A helper that died during the flow (the deletion flows depend on the sink's ledger) fails the run, naming it.
          await assertHelpersAlive(proxy, sink);
        } finally { if (flow.edge) { try { repauseAdmission(); } catch (error) { admissionProblem ||= error.message; } } }
      } finally { if (fontSteps) { const restored = restoreFont(); fontRestoreProblem ||= restored; } }
      fixture(`verify:${flow.name}`);
    }
  } catch (error) { failure = error; }
  finally {
    const logs = spawnSync(adb, adbArgs(['logcat', '-d', '-v', 'threadtime']), { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    // The dump holds the links the flows opened (KAN-302); only the scrubbed text is written. logcatProblem judges the raw capture.
    fs.writeFileSync(path.join(out, 'android-logcat.txt'), scrubText(logs.stdout || logs.stderr || 'No logs captured'));
    const problem = logcatProblem(logs);
    if (problem) failure ||= new Error(problem);
    // Last health check before this runner stops its helpers itself: a helper that died during the final verification or the
    // diagnostics above is reported too, next to (never instead of) a failure that is already recorded.
    for (const child of [proxy, sink]) {
      const died = await helperProblem(child);
      if (died && died !== failure?.message) { console.error(died); failure ||= new Error(died); }
    }
    if (flows.some(flow => fontScaleSteps(flow))) { const restored = restoreFont(); fontRestoreProblem ||= restored; }
    if (fontRestoreProblem) failure ||= new Error(fontRestoreProblem);
    // Deletion admission must end paused: stop() re-pauses (and captures the function log), and a direct re-pause covers a start that never completed.
    if (flows.some(flow => flow.edge)) {
      try { edge?.stop(); } catch (error) { admissionProblem ||= error.message; }
      try { repauseAdmission(); } catch (error) { admissionProblem ||= error.message; }
      try { sink?.kill(); } catch { /* the sink holds nothing that matters after the run */ }
      if (admissionProblem) failure ||= new Error(admissionProblem);
    }
    try { fixture('cleanup'); } catch (error) { failure ||= error; }
    // Last, so nothing written after it escapes the sweep.
    const scrubProblem = scrubOutput();
    if (scrubProblem) { console.error(scrubProblem); failure ||= new Error(scrubProblem); }
    proxy.kill();
  }
  if (failure) { console.error(failure.message); process.exitCode = 1; }
}
// One e2e run at a time: the lock is taken before the proxy or any fixture reset and
// released on every exit path (a killed runner leaves a dead pid, which the next run replaces).
async function main() {
  const flows = selectFlows(process.argv.slice(2));
  const lock = lockFile();
  acquireRunLock(lock, process.pid, isAlive, root);
  // Ctrl-C / termination: free the lock and the proxy before exiting with the conventional code.
  // Registered before the handler below, which exits: the stylus setting must be back before the process ends.
  registerSignalRestore(process, emulator);
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    process.once(signal, () => { if (flows.some(flow => fontScaleSteps(flow))) { restoreFont(); } if (flows.some(flow => flow.edge)) { attempt(() => edge?.stop()); attempt(() => repauseAdmission()); } sink?.kill(); proxy?.kill(); const scrubProblem = scrubOutput(); if (scrubProblem) console.error(scrubProblem); releaseRunLock(lock, process.pid); process.exit(code); });
  }
  try { await runWithEmulatorState(emulator, () => runAll(flows)); } finally { releaseRunLock(lock, process.pid); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
