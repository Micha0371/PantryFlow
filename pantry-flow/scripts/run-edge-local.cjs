'use strict';
// Serves the delete-account Edge function on the running local stack (KAN-58) for the integration
// tests. The caller already holds the shared run lock; nothing here resets or stops the stack.
// Everything it writes sits under the ignored .verification/edge/ and holds local-stack values (the local stack's shared default secret key, no project secret).
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const { dockerExecutable, taskkillExecutable } = require('./executables.cjs');
const root = path.resolve(__dirname, '..');

const project = 'pantryflow-tests';
const container = `supabase_edge_runtime_${project}`;
const dbContainer = `supabase_db_${project}`;
const network = `supabase_network_${project}`;
const outDir = path.join(root, '.verification/edge');
// PF_EDGE_OUT_DIR moves only serve.log and serve.raw.log (tests use a temp dir); CI does not set it.
// container.log and edge.env (which holds the local key) always stay under outDir.
const logDir = process.env.PF_EDGE_OUT_DIR || outDir;
// The serve child writes the raw log (never uploaded); serve.log only ever holds redact(raw), written by stop() and fail().
const serveRawLog = path.join(logDir, 'serve.raw.log');
const serveLog = path.join(logDir, 'serve.log');
const containerLog = path.join(outDir, 'container.log');
const envFile = path.join(outDir, 'edge.env');
const sinkPort = Number(process.env.PF_EDGE_SINK_PORT) || 54326;
// The `iss` local Auth writes into tokens; the integration test compares it with a real token.
const issuer = 'http://127.0.0.1:54321/auth/v1';
const startTimeoutMs = 180000;

const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const docker = (args, options = {}) => spawnSync(dockerExecutable(), args, { encoding: 'utf8', timeout: 30000, ...options });
const redact = text => text.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/gu, '<jwt>').replace(/sb_secret_[\w-]+/gu, '<secret-key>');

// Where the edge container reaches the test's ledger sink. Docker Desktop names the host; on Linux the
// container is not given that name, so the bridge gateway of the stack network is used instead.
const inspectNetwork = () => docker(['network', 'inspect', network, '-f', '{{range .IPAM.Config}}{{.Gateway}} {{end}}']);
const stackGateway = inspect => String(inspect().stdout ?? '').trim().split(/\s+/u).find(value => /^\d+\.\d+\.\d+\.\d+$/u.test(value));

function sinkHost(platform = process.platform, env = process.env, inspect = inspectNetwork) {
  if (env.PF_EDGE_SINK_HOST) return env.PF_EDGE_SINK_HOST;
  if (platform !== 'linux') return 'host.docker.internal';
  const gateway = stackGateway(inspect);
  if (!gateway) throw new Error('Cannot find the stack network gateway for the ledger sink; set PF_EDGE_SINK_HOST');
  return gateway;
}

// The one address the test's ledger sink listens on (KAN-219), never the wildcard. Windows (verified) and macOS (not exercised): Docker Desktop
// forwards host.docker.internal to the host's loopback. Linux: the stack network's bridge gateway, the address the container reaches
// (the same inspection as sinkHost). PF_EDGE_SINK_HOST only changes where the container is told to post; it can name a DNS
// or remote host, so it is never taken as a bind address. Throws when the gateway is missing or not a usable unicast address.
function sinkBindHost(platform = process.platform, inspect = inspectNetwork) {
  if (platform !== 'linux') return '127.0.0.1';
  const gateway = stackGateway(inspect);
  const octets = gateway ? gateway.split('.').map(Number) : [];
  const usable = octets.length === 4 && octets.every(octet => octet >= 0 && octet <= 255) && net.isIPv4(gateway)
    && octets[0] !== 0 && octets[0] !== 127 && octets[0] < 224;
  if (!usable) throw new Error('Cannot bind the ledger sink: no usable IPv4 gateway found for the stack network (is the local stack running?). It never falls back to all interfaces');
  return gateway;
}

// Local-stack values only. The ledger key is a placeholder that no provider accepts; the service key is the
// local CLI's shared default secret key. Messages never carry the key value.
function edgeEnvText({ host, port = sinkPort, systemStore = false, secretKey } = {}) {
  if (typeof secretKey !== 'string' || !secretKey.startsWith('sb_secret_')) throw new Error('edgeEnvText needs a local sb_secret_ service key');
  const lines = [
    `PF_SERVICE_SECRET_KEY=${secretKey}`,
    `PF_PUBLIC_AUTH_ISSUER=${issuer}`,
    `PF_LEDGER_URL=http://${host}:${port}/emails`,
    'PF_LEDGER_API_KEY=local-sink-not-a-real-key',
    'PF_LEDGER_FROM=ledger-from@local.invalid',
    'PF_LEDGER_TO=ledger-to@local.invalid',
  ];
  if (systemStore) lines.push('DENO_TLS_CA_STORE=mozilla,system');
  return `${lines.join('\n')}\n`;
}

// The local stack's secret key, read in memory from `supabase status`; never printed or put on a command line.
function localSecretKey() {
  const launcher = path.join(root, 'node_modules/supabase/dist/supabase.js');
  let status;
  try {
    status = JSON.parse(execFileSync(process.execPath, [launcher, 'status', '-o', 'json'], {
      cwd: root, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
    }));
  } catch { throw new Error('supabase status did not return JSON; is the local stack running?'); }
  if (status?.API_URL !== 'http://127.0.0.1:54321') throw new Error('supabase status does not name the local API URL');
  if (typeof status.SECRET_KEY !== 'string' || !status.SECRET_KEY.startsWith('sb_secret_')) throw new Error('supabase status has no sb_secret_ SECRET_KEY');
  return status.SECRET_KEY;
}

// A plain error code for a one-line report (" (EISDIR)"), never the message, which may carry text or a path.
const codeSuffix = error => (typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]*$/u.test(error.code) ? ` (${error.code})` : '');

// serve.log is written only from the raw log, redacted, so nothing unredacted can reach an uploaded file.
// A missing raw log (no serve yet) is not an error; any other read or write failure is thrown.
function publishServeLog(rawFile = serveRawLog, outFile = serveLog) {
  let raw;
  try { raw = fs.readFileSync(rawFile, 'utf8'); } catch (error) { if (error?.code === 'ENOENT') return; throw error; }
  fs.writeFileSync(outFile, redact(raw));
}

// Publishes the redacted log when the process ends without stop() (a crash or a plain exit), so the uploaded
// artifact is not empty on the failures that matter. Synchronous, as an exit handler must be; returns the unregister.
// It never throws out of the exit event: a failure gets one stderr line. A SIGKILL cannot be covered: serve.log
// then stays empty (never unredacted).
function publishOnExit(rawFile = serveRawLog, outFile = serveLog) {
  const handler = () => {
    try { publishServeLog(rawFile, outFile); } catch (error) { console.error(`Edge exit: publish serve.log failed${codeSuffix(error)}`); }
  };
  process.on('exit', handler);
  return () => process.removeListener('exit', handler);
}

// The step whose error teardown rethrew, so a caller can name it in a one-line report.
const failedStep = new WeakMap();

// Runs every [name, run] step even when an earlier one throws, then rethrows the first error. Each later
// error gets one stderr line naming the step (and a plain error code), never its message, log text or a key.
function teardown(steps) {
  let failed = false;
  let first;
  for (const [name, run] of steps) {
    try { run(); } catch (error) {
      if (!failed) {
        failed = true; first = error;
        if (error !== null && typeof error === 'object') failedStep.set(error, name);
        continue;
      }
      console.error(`Edge stop: ${name} also failed${codeSuffix(error)}`);
    }
  }
  if (failed) throw first;
}

// A bounded wait (default 2 s) for the process to be gone, so its final writes are in the raw log.
// EPERM means the process exists but is not ours to signal; only ESRCH means it is gone.
function processAlive(pid, kill = process.kill) {
  try { kill(pid, 0); return true; } catch (error) { return error?.code === 'EPERM'; }
}

function waitForExit(pid, timeoutMs = 2000, alive = processAlive) {
  const deadline = Date.now() + timeoutMs;
  while (alive(pid) && Date.now() < deadline) sleepSync(50);
}

function lastLines(file, count) {
  try { return redact(fs.readFileSync(file, 'utf8')).split(/\r?\n/u).slice(-count).join('\n'); } catch { return '(no log)'; }
}

function captureDiagnostics() {
  fs.mkdirSync(outDir, { recursive: true });
  const logs = docker(['logs', '--tail', '500', container]);
  fs.writeFileSync(containerLog, redact(`${logs.stdout ?? ''}${logs.stderr ?? ''}`));
}

function killTree(pid) {
  if (process.platform === 'win32') spawnSync(taskkillExecutable(), ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else { try { process.kill(-pid, 'SIGTERM'); } catch { /* already gone */ } }
}

const containerExists = () => docker(['inspect', '-f', '{{.State.Status}}', container]).status === 0;

// Admission must end paused whatever a test did (also after a killed test process).
// The statement that sets the flag; a no-op on a stack without the deletion schema.
function admissionSql(paused) {
  if (typeof paused !== 'boolean') throw new Error('setAdmission needs true or false');
  return `DO $$ BEGIN IF to_regclass('public.account_deletion_admission') IS NOT NULL THEN UPDATE public.account_deletion_admission SET paused=${paused} WHERE id=1; END IF; END $$;`;
}
function setAdmission(paused, run = docker) {
  const result = run(['exec', '-i', dbContainer, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], { input: admissionSql(paused) });
  if (result.status !== 0) throw new Error(`could not set deletion admission paused=${paused}`);
}

const repauseAdmission = () => setAdmission(true);

const removeContainer = () => { docker(['rm', '-f', container]); };

// The real functions behind stop(); tests pass fakes to stopSteps instead.
const stopDeps = { captureDiagnostics, killTree, waitForExit, publishServeLog, removeContainer, repauseAdmission };

// stop()'s teardown, in order: diagnostics before the container goes, the serve tree killed and given a bounded
// wait so its last lines are in the raw log, the redacted log published, then the fallback, container and admission.
function stopSteps(pid, unregister, deps = stopDeps) {
  return [
    ['capture diagnostics', () => deps.captureDiagnostics()],
    ['kill the serve tree', () => { if (pid) deps.killTree(pid); }],
    ['wait for the serve tree to exit', () => { if (pid) deps.waitForExit(pid); }],
    ['publish serve.log', () => deps.publishServeLog()],
    ['remove the exit fallback', () => unregister()],
    ['remove the edge container', () => deps.removeContainer()],
    ['re-pause admission', () => deps.repauseAdmission()],
  ];
}

// Starts the serve child with stdout and stderr appended to `logFile`. The parent's descriptor is closed as soon as
// spawn has returned or thrown: the child holds its own inherited copy, so the parent must not leak one per start.
function spawnServe(command, args, logFile, options = {}, { spawnChild = spawn, files = fs } = {}) {
  const fd = files.openSync(logFile, 'a');
  try {
    return spawnChild(command, args, { cwd: root, stdio: ['ignore', fd, fd], ...options });
  } finally {
    files.closeSync(fd);
  }
}

function startEdge() {
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });
  if (containerExists()) {
    throw new Error(`${container} already exists (a serve is running or was left behind); stop it with: node scripts/run-edge-local.cjs stop`);
  }
  const caPem = process.env.PF_EDGE_CA_CERT ? fs.readFileSync(process.env.PF_EDGE_CA_CERT, 'utf8') : '';
  fs.writeFileSync(envFile, edgeEnvText({ host: sinkHost(), systemStore: caPem !== '', secretKey: localSecretKey() }));
  // A stale log is never uploaded as the current one.
  fs.writeFileSync(serveRawLog, '');
  fs.writeFileSync(serveLog, '');
  const launcher = path.join(root, 'node_modules/supabase/dist/supabase.js');
  const child = spawnServe(process.execPath, [launcher, 'functions', 'serve', '--env-file', envFile], serveRawLog,
    { detached: process.platform !== 'win32', windowsHide: true });
  let exited = false;
  child.on('exit', () => { exited = true; });
  child.unref();
  const unregisterExitPublish = publishOnExit();
  const stop = () => teardown(stopSteps(child.pid, unregisterExitPublish));
  const fail = message => {
    console.error(`${message}\n--- serve.log (tail) ---\n${lastLines(serveRawLog, 40)}`);
    stop();
    throw new Error(message);
  };
  // The CLI prints this line once the container is up and routed; the worker itself boots on first use.
  const deadline = Date.now() + startTimeoutMs;
  while (!/Serving functions on/u.test(fs.readFileSync(serveRawLog, 'utf8'))) {
    if (exited) fail('supabase functions serve exited before it was ready');
    if (Date.now() > deadline) fail('supabase functions serve was not ready in time');
    sleepSync(500);
  }
  if (caPem) {
    // A TLS-inspecting antivirus makes the npm registry untrusted inside the container: add its root to the system store.
    const added = docker(['exec', '-i', '-u', 'root', container, 'sh', '-c', 'cat >> /etc/ssl/certs/ca-certificates.crt'], { input: caPem });
    if (added.status !== 0) fail('could not add PF_EDGE_CA_CERT to the edge container');
  }
  return { stop, sinkPort, diagnostics: () => console.error(`--- container.log (tail) ---\n${lastLines(containerLog, 60)}`) };
}

// Runs `work` with the function served; stops it and captures diagnostics on success and failure. Diagnostics
// run on a non-zero status even when stop() throws. An error from `work` wins: a stop() error after it gets one
// stderr line (step and code only); without one, the stop() error is thrown.
function withEdgeFunction(work, start = startEdge) {
  const edge = start();
  let status = 1;
  let workFailed = false;
  let workError;
  try { status = work(); } catch (error) { workFailed = true; workError = error; }
  let stopFailed = false;
  let stopError;
  try { edge.stop(); } catch (error) { stopFailed = true; stopError = error; }
  if (status !== 0) edge.diagnostics();
  if (workFailed) {
    if (stopFailed) console.error(`Edge stop: ${failedStep.get(stopError) ?? 'stop'} failed${codeSuffix(stopError)}`);
    throw workError;
  }
  if (stopFailed) throw stopError;
  return status;
}

// The signal guard of the manual session: one SIGINT and one SIGTERM listener, removed by the function it returns.
function signalGuard(proc = process) {
  return onSignal => {
    proc.on('SIGINT', onSignal);
    proc.on('SIGTERM', onSignal);
    return () => { proc.removeListener('SIGINT', onSignal); proc.removeListener('SIGTERM', onSignal); };
  };
}

// The manual phone session (KAN-59): the function is served and admission opened for a person with a device, until Enter, SIGINT or SIGTERM.
// The guard is installed before the first awaited step (before the lock is taken): a signal at any point skips the remaining
// startup steps and runs the cleanup. Order: run lock, ledger sink, startEdge, then admission open (unless paused); edge.stop() re-pauses. Everything is injected so a
// test drives it; a killed session is cleaned up by: node scripts/run-edge-local.cjs stop. Fixture commands run during the session
// need PANTRY_E2E_RUNNER_PID=<the printed pid>.
async function runSession({ paused = false, lock, startSink, startEdge, setAdmission, readAdmission, wait, guard = () => () => {}, log = console.log }) {
  let signalled = false;
  let cleaning = false;
  let interrupt;
  const interrupted = new Promise(resolve => { interrupt = resolve; });
  // Before cleanup a signal ends the session; during cleanup a repeated signal is ignored, so the re-pause always completes.
  const release = guard(() => {
    if (cleaning) { log('cleanup in progress; admission is re-paused before exit'); return; }
    signalled = true;
    interrupt('signal');
  });
  let pid;
  try { pid = lock.acquire(); } catch (error) { release(); throw error; }
  let sink;
  let edge;
  let bodyError;
  const failed = [];
  // A step name is reported, never the error text, which could carry a value.
  const attempt = (name, run) => { try { return run(); } catch { failed.push(name); return undefined; } };
  try {
    log(`runner pid=${pid}`);
    sink = await startSink();
    if (!signalled) edge = startEdge();
    if (!signalled && !paused) setAdmission(false);
    if (signalled) log('signal received before the session opened; cleaning up');
    else {
      log(`manual session open (admission ${paused ? 'paused' : 'open'}); press Enter to end`);
      await Promise.race([wait(), interrupted]);
    }
  } catch (error) { bodyError = error; }
  // `stop` is the recovery path for a session killed without cleanup.
  cleaning = true;
  // edge.stop() re-pauses; when startEdge never returned there is no edge, so the session re-pauses itself.
  if (edge) attempt('stop the edge', () => edge.stop()); else attempt('re-pause admission', () => setAdmission(true));
  if (sink) { try { await sink.close(); } catch { failed.push('close the sink'); } }
  const isPaused = attempt('read admission', () => readAdmission());
  attempt('release the lock', () => lock.release());
  release();
  if (typeof isPaused === 'boolean') log(`admission paused: ${isPaused}`);
  if (isPaused === false) log('FAIL: admission is open; run node scripts/run-edge-local.cjs stop');
  if (failed.length) log(`cleanup failed: ${failed.join(', ')}`);
  if (bodyError) throw bodyError;
  if (failed.length) throw new Error('session cleanup failed');
  return isPaused === true ? 0 : 1;
}

function readAdmission(run = docker) {
  const result = run(['exec', '-i', dbContainer, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-tA', '-v', 'ON_ERROR_STOP=1'], { input: "SELECT CASE WHEN to_regclass('public.account_deletion_admission') IS NULL THEN true ELSE (SELECT paused FROM public.account_deletion_admission WHERE id=1) END;" });
  if (result.status !== 0) throw new Error('could not read deletion admission');
  return String(result.stdout ?? '').trim() === 't';
}

module.exports = { runSession, signalGuard, readAdmission, sinkHost, sinkBindHost, edgeEnvText, localSecretKey, redact, publishServeLog, publishOnExit, waitForExit, processAlive, teardown, stopSteps, stopDeps, withEdgeFunction, startEdge, spawnServe, repauseAdmission, setAdmission, admissionSql, containerLog, envFile, serveLog, sinkPort, issuer };

if (require.main === module) {
  const command = process.argv[2];
  try {
    if (command === 'stop') {
      docker(['rm', '-f', container]);
      repauseAdmission();
    } else if (command === 'publish-log' && process.argv.length === 3) {
      // CI runs this after the test steps, also when a run was killed or cancelled and no exit handler fired.
      publishServeLog();
    } else if (command === 'freshness' && process.argv.length === 3) {
      // Opt-in, outside CI: ~5.5 minutes of real time (Ruling P-2: no freshness override exists in the function).
      const { withLocalRunLock } = require('./run-local-db.cjs');
      process.exitCode = withLocalRunLock(env => withEdgeFunction(() => {
        const result = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/check-edge-freshness.ts'], { cwd: root, stdio: 'inherit', env });
        return result.status ?? 1;
      }));
    } else if (command === 'session' && (process.argv.length === 3 || (process.argv.length === 4 && process.argv[3] === '--paused'))) {
      const { lockFile, isAlive, acquireRunLock, releaseRunLock, assertNoOtherRun } = require('./e2e-lock.cjs');
      const { startLedgerSink } = require('./e2e-ledger-sink.cjs');
      const file = lockFile();
      const lock = {
        acquire: () => { assertNoOtherRun(file, null, isAlive); acquireRunLock(file, process.pid, isAlive, root); return process.pid; },
        release: () => releaseRunLock(file, process.pid),
      };
      // Resolves on Enter (a closed stdin is not an Enter: the session then waits for a signal, which runSession's guard handles).
      const wait = () => new Promise(resolve => process.stdin.once('data', () => resolve('enter')));
      runSession({ paused: process.argv[3] === '--paused', lock, guard: signalGuard(), startSink: () => startLedgerSink(sinkPort, undefined, sinkBindHost()), startEdge, setAdmission, readAdmission, wait })
        .then(code => { process.exitCode = code; }, error => {
          console.error(`Edge helper failed: ${redact(String(error.message))}`);
          process.exitCode = 1;
        })
        .finally(() => { process.stdin.removeAllListeners('data'); process.stdin.pause(); });
    } else throw new Error('Expected stop, publish-log, freshness or session [--paused]');
  } catch (error) {
    console.error(`Edge helper failed: ${redact(String(error.message))}`);
    process.exitCode = 1;
  }
}
