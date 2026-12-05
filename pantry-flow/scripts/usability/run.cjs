const fs = require('node:fs');
const path = require('node:path');
const { spawn, fork, execFileSync } = require('node:child_process');
const core = require('./core.cjs');
const locks = require('../e2e-lock.cjs');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const animationKeys = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'];
function lines(dir, file) {
  const target = path.join(dir, file);
  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s)) : [];
}
function renderPrompt(config) {
  const task = fs.readFileSync(path.join(__dirname, core.scenarios[config.scenario].prompt), 'utf8');
  const instructions = fs.readFileSync(path.join(__dirname, 'instructions.md'), 'utf8');
  const body = config.participant === 'human' ? task.slice(task.indexOf('## Your task')) + '\nUse the disposable local account supplied by the facilitator; do not enter personal data.\n' : task;
  return `${body}\n## Controls and reporting\n${instructions}\nCommand prefix (run from pantry-flow): node scripts/usability/ui.cjs ${config.id}\nBudget: ${core.scenarios[config.scenario].budget} commands.\n`;
}
function comparison(results) {
  if (results.length < 2) throw new Error('Compare at least two completed run IDs');
  const first = results[0];
  if (results.some(r => r.status !== 'completed' || !r.protocolValid || !r.verification)) throw new Error('An incomplete/invalid run cannot be compared');
  if (results.some(r => r.comparisonKey !== first.comparisonKey)) throw new Error('Scenario, tool, participant or device settings differ; do not pool these runs');
  const median = values => {
    const a = [...values].sort((a, b) => a - b), mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  };
  const summary = {};
  for (const key of ['commands', 'taps', 'typedCharacters', 'screenshots', 'elapsedSeconds']) {
    const values = results.map(r => r.metrics[key]);
    summary[key] = { median: median(values), min: Math.min(...values), max: Math.max(...values) };
  }
  return {
    runs: results.map(r => ({ id: r.id, apkSha256: r.apkSha256, dataChecksPassed: r.verification.dataChecksPassed, crashObserved: r.crashObserved, observerReportPresent: r.observerReportPresent, metrics: r.metrics })),
    summary,
    elapsedMeaning: 'Model/participant plus harness elapsed time; not a human performance benchmark. Different APKs are identified per run, not averaged into a performance grade.',
  };
}
function parseOptions(scenario, options) {
  if (!core.scenarios[scenario]) throw new Error('Choose a scenario A–K');
  const allowed = new Set(['--serial', '--participant', '--observer']);
  if (options.length % 2 || options.some((v, i) => i % 2 === 0 && !allowed.has(v))) throw new Error('Options: --serial <id> --participant <ai|human> --observer <model-version-settings-label>');
  const opts = Object.fromEntries(Array.from({ length: options.length / 2 }, (_, i) => [options[i * 2], options[i * 2 + 1]]));
  if (opts['--participant'] && !['ai', 'human'].includes(opts['--participant'])) throw new Error('Participant is ai or human');
  return opts;
}
function createContext(scenario, id, opts) {
  const dir = core.runPath(id), base = path.dirname(dir);
  fs.mkdirSync(base, { recursive: true });
  core.assertEvidencePath(base);
  fs.mkdirSync(dir); // Never overwrite or resume a prior run silently.
  const env = { ...process.env, PANTRY_E2E_RUNNER_PID: String(process.pid) };
  const adb = process.env.ADB || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'Android/Sdk/platform-tools/adb.exe') : 'adb');
  const ctx = { scenario, id, opts, dir, env, adb, serial: opts['--serial'], spec: core.scenarios[scenario], previous: {}, ready: false, proxyReady: false, seedStarted: false, interrupted: false };
  ctx.run = (exe, args, timeout = 30000) => execFileSync(exe, args, { cwd: core.appRoot, env, timeout, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  ctx.fixture = mode => ctx.run(process.execPath, ['--import', 'tsx', path.join(__dirname, 'fixtures.ts'), mode, id], 90000);
  ctx.device = (...args) => ctx.run(adb, ['-s', ctx.serial, ...args]);
  return ctx;
}
function selectDevice(ctx) {
  if (!ctx.serial) {
    const devices = ctx.run(ctx.adb, ['devices']).split(/\r?\n/).filter(s => /^emulator-\d+\s+device$/.test(s));
    if (devices.length !== 1) throw new Error('Use --serial to select one running emulator');
    ctx.serial = devices[0].split(/\s/)[0];
  }
  if (!/^[a-zA-Z0-9_.:-]+$/.test(ctx.serial)) throw new Error('Invalid serial');
}
function prepareMetadata(ctx) {
  selectDevice(ctx);
  const installed = ctx.device('shell', 'pm', 'path', core.APP).trim().split(/\r?\n/).find(s => s.endsWith('/base.apk'))?.replace(/^package:/, '');
  if (!installed?.startsWith('/data/app/')) throw new Error('Install the local test APK com.pantryflow.test first');
  ctx.device('pull', installed, path.join(ctx.dir, 'installed.apk'));
  ctx.previous.font_scale = ctx.device('shell', 'settings', 'get', 'system', 'font_scale').trim();
  for (const key of animationKeys) ctx.previous[key] = ctx.device('shell', 'settings', 'get', 'global', key).trim();
  const files = ['core.cjs', 'run.cjs', 'ui.cjs', 'fixtures.ts', 'oracle.cjs', 'instructions.md', 'scenarios.json', ctx.spec.prompt];
  const digest = core.hash(files.map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n'));
  ctx.cfg = {
    id: ctx.id, scenario: ctx.scenario, pid: process.pid, serial: ctx.serial, adb: ctx.adb,
    participant: ctx.opts['--participant'] || 'ai', observer: ctx.opts['--observer'] || null, previousDeviceSettings: ctx.previous,
    status: 'preparing', protocolVersion: 1, startedAt: new Date().toISOString(),
    harnessCommit: ctx.run('git', ['rev-parse', 'HEAD']).trim(), harnessDigest: digest,
    apkSha256: core.hash(fs.readFileSync(path.join(ctx.dir, 'installed.apk'))), apkSourceCommit: null,
    device: {
      sdk: ctx.device('shell', 'getprop', 'ro.build.version.sdk').trim(), model: ctx.device('shell', 'getprop', 'ro.product.model').trim(),
      size: ctx.device('shell', 'wm', 'size').trim(), locale: ctx.device('shell', 'getprop', 'persist.sys.locale').trim(),
    },
    fontScale: ctx.spec.fontScale, animations: 1, seed: ctx.spec.seed, budget: ctx.spec.budget,
  };
  core.write(ctx.dir, 'run.json', ctx.cfg);
}
function waitForProxy(proxy) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Local proxy startup timed out')), 10000);
    proxy.once('message', () => { clearTimeout(timer); resolve(); });
    proxy.once('error', () => { clearTimeout(timer); reject(new Error('Local proxy failed')); });
    proxy.once('exit', () => { clearTimeout(timer); reject(new Error('Local proxy exited')); });
  });
}
async function prepareSession(ctx) {
  prepareMetadata(ctx);
  ctx.proxy = fork(path.join(__dirname, '../e2e-proxy.cjs'), { cwd: core.appRoot, env: ctx.env, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  await waitForProxy(ctx.proxy);
  ctx.proxyReady = true;
  ctx.seedStarted = true;
  ctx.fixture('seed');
  if (ctx.spec.mailWatcher) {
    ctx.fixture('mark');
    ctx.watch = spawn(process.execPath, ['--import', 'tsx', path.join(__dirname, 'fixtures.ts'), 'watch', ctx.id], { cwd: core.appRoot, env: ctx.env, stdio: 'ignore' });
  }
  ctx.device('shell', 'pm', 'clear', core.APP);
  ctx.device('shell', 'settings', 'put', 'system', 'font_scale', String(ctx.spec.fontScale));
  for (const key of animationKeys) ctx.device('shell', 'settings', 'put', 'global', key, '1');
  ctx.device('logcat', '-c');
  ctx.device('shell', 'monkey', '-p', core.APP, '-c', 'android.intent.category.LAUNCHER', '1');
  ctx.cfg.status = 'ready';
  core.write(ctx.dir, 'run.json', ctx.cfg);
  fs.writeFileSync(path.join(ctx.dir, 'participant.md'), renderPrompt(ctx.cfg));
  ctx.ready = true;
  console.log(`Ready: ${ctx.scenario}, ${ctx.id}. Participant prompt: ${path.join(ctx.dir, 'participant.md')}. Finish from another terminal: node scripts/usability/run.cjs finish ${ctx.id}`);
}
function checkSession(ctx, deadline) {
  if (ctx.interrupted) throw new Error('Run interrupted');
  if (Date.now() > deadline) throw new Error('Run deadline reached');
  if (ctx.watch?.exitCode != null || ctx.watch?.signalCode != null) throw new Error('Mail watcher exited');
}
function waitForFinish(ctx) {
  const deadline = Date.now() + 30 * 60 * 1000;
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        checkSession(ctx, deadline);
        if (!fs.existsSync(path.join(ctx.dir, 'finish.json'))) return;
        clearInterval(timer);
        if (core.read(ctx.dir, 'finish.json').abort) throw new Error('Run aborted');
        ctx.fixture('verify');
        resolve();
      } catch (error) {
        clearInterval(timer);
        reject(error);
      }
    };
    const timer = setInterval(tick, 500);
    tick();
  });
}
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Child cleanup timed out')); }, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    child.kill();
  });
}
async function restoreFaults() {
  const response = await fetch('http://127.0.0.1:54329/__test/restore', { method: 'POST', signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Fault restore refused');
}
async function attemptCleanup(ctx, message, operation) {
  try { await operation(); } catch { ctx.failed ||= message; }
}
function restoreSetting(ctx, key, value) {
  const args = ['shell', 'settings', value === 'null' ? 'delete' : 'put', key === 'font_scale' ? 'system' : 'global', key];
  if (value !== 'null') args.push(value);
  ctx.device(...args);
}
function protocolValid(ctx, events) {
  if (ctx.cfg.participant !== 'human' && !ctx.cfg.observer) return false;
  if (fs.existsSync(path.join(ctx.dir, 'mail-harness-error.json'))) return false;
  if (events.some(e => e.event === 'command-error-after-action')) return false;
  return !ctx.spec.faultSchedule || ['fault-on', 'fault-off'].every(event => events.some(e => e.event === event));
}
function recordResult(ctx) {
  const { dir, cfg } = ctx;
  const actions = lines(dir, 'actions.jsonl'), events = lines(dir, 'harness.jsonl');
  const verification = fs.existsSync(path.join(dir, 'verification.json')) ? core.read(dir, 'verification.json') : null;
  const logs = fs.existsSync(path.join(dir, 'device-logcat.txt')) ? fs.readFileSync(path.join(dir, 'device-logcat.txt'), 'utf8') : '';
  const crashObserved = /FATAL EXCEPTION[\s\S]{0,800}Process: com\.pantryflow\.test|Fatal signal[^\n]*[\s\S]{0,800}com\.pantryflow\.test/.test(logs);
  if (!logs.trim() && ctx.ready) ctx.failed ||= 'Empty device log';
  const mark = actions.find(a => a.command === 'mark' && a.detail.name === 'signed-in');
  const result = {
    id: ctx.id, status: ctx.failed ? 'incomplete' : 'completed', infrastructureError: ctx.failed || null,
    protocolValid: protocolValid(ctx, events), scenario: ctx.scenario, apkSha256: cfg.apkSha256,
    comparisonKey: core.hash(JSON.stringify({ scenario: ctx.scenario, digest: cfg.harnessDigest, device: cfg.device, font: cfg.fontScale, animations: 1, participant: cfg.participant, observer: cfg.participant === 'ai' ? cfg.observer : null })),
    metrics: core.summarize(actions), afterSignIn: mark ? core.summarize(actions.filter(a => a.step > mark.step)) : null,
    verification, crashObserved, observerReportPresent: fs.existsSync(path.join(dir, 'observer.md')), endedAt: new Date().toISOString(),
  };
  cfg.status = result.status;
  core.write(dir, 'run.json', cfg);
  core.write(dir, 'result.json', result);
  console.log(JSON.stringify({ id: ctx.id, status: result.status, protocolValid: result.protocolValid, dataChecksPassed: verification?.dataChecksPassed ?? null, crashObserved, output: dir }));
}
async function cleanup(ctx) {
  // Every restoration is attempted, even if a previous operation failed.
  if (ctx.proxyReady) await attemptCleanup(ctx, 'Fault cleanup failed', restoreFaults);
  await Promise.all(Object.entries(ctx.previous).map(([key, value]) => attemptCleanup(ctx, 'Device settings restore failed', () => restoreSetting(ctx, key, value))));
  if (ctx.ready) await attemptCleanup(ctx, 'Diagnostic capture failed', () => fs.writeFileSync(path.join(ctx.dir, 'device-logcat.txt'), core.sanitizeDiagnostics(ctx.device('logcat', '-d', '-v', 'threadtime'))));
  await attemptCleanup(ctx, 'Mail watcher cleanup failed', () => stopChild(ctx.watch));
  if (ctx.seedStarted) await attemptCleanup(ctx, 'Local fixture cleanup failed', () => ctx.fixture('cleanup'));
  await attemptCleanup(ctx, 'Proxy cleanup failed', () => stopChild(ctx.proxy));
  if (ctx.cfg) recordResult(ctx);
}
async function start(scenario, id, options) {
  const ctx = createContext(scenario, id, parseOptions(scenario, options));
  const lock = locks.lockFile();
  locks.acquireRunLock(lock, process.pid, locks.isAlive, core.appRoot);
  const onSignal = () => { ctx.interrupted = true; };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  try {
    await prepareSession(ctx);
    await waitForFinish(ctx);
  } catch (error) {
    ctx.failed = error.message;
  } finally {
    try { await cleanup(ctx); } finally {
      locks.releaseRunLock(lock, process.pid);
      process.removeListener('SIGINT', onSignal);
      process.removeListener('SIGTERM', onSignal);
    }
  }
  if (ctx.failed) throw new Error(ctx.failed);
}
function notify(id, abort) {
  const dir = core.existingRunPath(id), cfg = core.read(dir, 'run.json');
  if (cfg.status !== 'ready' || !locks.isAlive(cfg.pid)) throw new Error('No ready controller');
  core.write(dir, 'finish.json', { abort });
  console.log('Controller notified; read result.json after cleanup.');
}
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'list') {
    console.log(Object.entries(core.scenarios).map(([k, v]) => `${k}: seed=${v.seed}, font=${v.fontScale}, budget=${v.budget}`).join('\n'));
    return;
  }
  if (cmd === 'start') return start(args[0], args[1], args.slice(2));
  if (cmd === 'finish' || cmd === 'abort') return notify(args[0], cmd === 'abort');
  if (cmd === 'status') { console.log(JSON.stringify(core.read(core.existingRunPath(args[0]), 'run.json'), null, 2)); return; }
  if (cmd === 'compare') { console.log(JSON.stringify(comparison(args.map(id => core.read(core.existingRunPath(id), 'result.json'))), null, 2)); return; }
  throw new Error('Usage: run.cjs list | start <A-K> <new-id> [--serial <id>] [--participant ai|human] [--observer <label>] | finish/abort/status <id> | compare <id> <id>...');
}
module.exports = { renderPrompt, comparison, cleanup };
if (require.main === module) main().catch(e => {
  console.error(e.message?.startsWith('Command failed') ? 'Usability controller command failed; inspect local run diagnostics.' : e.message);
  process.exitCode = 1;
});
