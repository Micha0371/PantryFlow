'use strict';
// Race tooling for the account-deletion gates: a second psql session ("holder") inside the local
// Supabase DB container keeps a row or lock uncommitted, and callers wait until pg_blocking_pids
// shows the real RPC blocked behind it. Provider/CLI stderr is captured but never printed, logged
// or copied into an error message.
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { dockerExecutable } = require('./executables.cjs');

const root = path.resolve(__dirname, '..');
const container = 'supabase_db_pantryflow-tests';
// Same list as check-deletion-fence.cjs.
const psqlArgs = ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-At', '-v', 'ON_ERROR_STOP=1'];
const HOLD_BUDGET_MS = 4000;
const HOLDER_LOCK_TIMEOUT_MS = 3000;
const MARKER_WAIT_MS = 10000;
const QUERY_CAP = 160;
const LABEL_PATTERN = /^pf_race_[0-9a-f]{32}$/;
const ERROR_CAP = 64 * 1024;
const POLL_MS = 50;
const sleepReal = ms => new Promise(resolve => setTimeout(resolve, ms));

function assertLabel(label) {
  if (typeof label !== 'string' || !LABEL_PATTERN.test(label)) throw new Error('invalid race label');
  return label;
}
function assertPid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('invalid backend pid');
  return pid;
}
function holderSql(label, statements) {
  assertLabel(label);
  return "SET application_name='" + label + "'; BEGIN; SET LOCAL idle_in_transaction_session_timeout='15s'; " +
    "SET LOCAL lock_timeout='" + HOLDER_LOCK_TIMEOUT_MS / 1000 + "s'; " +
    statements + " SET LOCAL lock_timeout=DEFAULT; SELECT 'PF_HELD', pg_backend_pid();";
}
function defaultQuery(sql) {
  const result = spawnSync(dockerExecutable(), psqlArgs, { cwd: root, input: sql, encoding: 'utf8', timeout: 20000, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error('local query failed; output withheld');
  return String(result.stdout).trim();
}
// Masked, single-line, capped form of a pg_stat_activity query: string literals never leave the DB.
function maskQuery(text) {
  // pg_stat_activity truncates long queries, possibly mid-literal: an unterminated tail literal is masked too.
  return String(text).replace(/'(?:(?:[^']|'')*(')|[^']*$)/g, (match, closed) => (closed ? "'…'" : "'…")).replace(/\s+/g, ' ').trim().slice(0, QUERY_CAP);
}
function blockersOf(label, query = defaultQuery) {
  assertLabel(label);
  const out = query("SELECT b.pid, b.application_name, b.state, (extract(epoch FROM (clock_timestamp() - b.state_change)) * 1000)::bigint, regexp_replace(b.query," + String.raw`'\s+'` + ",' ','g') " +
    "FROM pg_stat_activity b WHERE b.pid = ANY(pg_blocking_pids((SELECT a.pid FROM pg_stat_activity a WHERE a.application_name='" + label + "' AND a.pid<>pg_backend_pid() LIMIT 1)));");
  const rows = [];
  for (const line of String(out).split('\n')) {
    const parts = line.split('|');
    if (parts.length < 5 || !/^\d+$/.test(parts[0])) continue;
    rows.push({ pid: Number(parts[0]), app: parts[1], state: parts[2], ageMs: Number(parts[3]) || 0, query: maskQuery(parts.slice(4).join('|')) });
  }
  return rows;
}
function blockedBehind(holderPid, query = defaultQuery) {
  assertPid(holderPid);
  const out = query('SELECT pid, query FROM pg_stat_activity WHERE pg_blocking_pids(pid) @> ARRAY[' + holderPid + ']::int[]');
  const rows = [];
  for (const line of String(out).split('\n')) {
    const match = /^(\d+)\|(.*)$/.exec(line);
    if (match) rows.push({ pid: Number(match[1]), query: match[2] });
    else if (rows.length && line !== '') rows[rows.length - 1].query += '\n' + line;
  }
  return rows;
}
async function awaitBlocked({ holderPid, rpc, settled, ms = 6000, query = defaultQuery, sleep = sleepReal }) {
  const start = Date.now();
  for (let ticks = 0; ; ticks++) {
    const hit = blockedBehind(holderPid, query).find(row => row.query.includes(rpc));
    if (hit) return hit.pid;
    if (settled()) throw new Error(rpc + ' returned without an observed block');
    if (ticks * POLL_MS >= ms || Date.now() - start >= ms) throw new Error(rpc + ' was never blocked');
    await sleep(POLL_MS);
  }
}
function gate() {
  let open;
  const wait = new Promise(resolve => { open = resolve; });
  return { wait, open: () => open() };
}
function cancelBackend(pid, query = defaultQuery) {
  query('SELECT pg_cancel_backend(' + assertPid(pid) + ');');
}
function terminateLabelled(labels, query = defaultQuery) {
  const names = labels.map(label => "'" + assertLabel(label) + "'").join(',');
  if (!names) return;
  query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name IN (' + names + ') AND pid<>pg_backend_pid();');
}

const ADMISSION_PROBE = 'SELECT 1 FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;';
// After a race test: no pf_race_ session is left (polled, so a holder that is closing right now is not flagged) and the
// admission row is free. The label check runs before the probe opens, so the probe never sees itself.
async function assertRaceLocksFree({ query = defaultQuery, open = openHolder, ms = 2000, sleep = sleepReal } = {}) {
  const start = Date.now();
  let labels = '';
  for (;;) {
    labels = String(query("SELECT application_name FROM pg_stat_activity WHERE application_name ~ '^pf_race_[0-9a-f]{32}$' AND pid<>pg_backend_pid()")).trim().split('\n').filter(Boolean).join(', ');
    if (!labels || ms <= 0 || Date.now() - start >= ms) break;
    await sleep(100);
  }
  if (labels) throw new Error('race holders left behind: ' + labels);
  let probe;
  try { probe = await open(ADMISSION_PROBE); } catch (error) {
    throw new Error('the admission row is still locked after the test: ' + error.message, { cause: error });
  }
  await probe.rollback();
}

async function openHolder(statements, options = {}) {
  const query = options.query ?? defaultQuery;
  const markerMs = options.markerMs ?? MARKER_WAIT_MS;
  const sampleAfterMs = options.sampleAfterMs ?? 1000;
  const closeMs = options.closeMs ?? 18000;
  const label = options.label ?? 'pf_race_' + randomBytes(16).toString('hex');
  const verbosity = options.verbosity === 'verbose' ? 'verbose' : 'sqlstate';
  const sql = holderSql(label, statements);
  const run = options.run ?? spawn;
  const child = run(dockerExecutable(), [...psqlArgs, '-v', 'VERBOSITY=' + verbosity], { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], timeout: 25000, killSignal: 'SIGKILL' });
  let out = '';
  let err = '';
  let closed = false;
  let code = null;
  const waiters = [];
  child.stdout.on('data', chunk => { out += chunk.toString(); for (const w of waiters.splice(0)) w(); });
  child.stderr.on('data', chunk => { if (err.length < ERROR_CAP) err = (err + chunk.toString()).slice(0, ERROR_CAP); });
  child.stdin.on('error', () => {});
  child.on('error', () => { closed = true; for (const w of waiters.splice(0)) w(); });
  child.on('close', status => { closed = true; code = status; for (const w of waiters.splice(0)) w(); });
  const sqlstates = () => [...err.matchAll(/ERROR:\s+([0-9A-Z]{5})(?![0-9A-Za-z])/g)].map(m => m[1]);
  const until = (predicate, ms) => new Promise(resolve => {
    if (predicate()) return resolve(true);
    const timer = setTimeout(() => resolve(predicate()), ms);
    const check = () => { if (predicate()) { clearTimeout(timer); resolve(true); } else waiters.push(check); };
    waiters.push(check);
  });
  const fail = (what, extra = '') => new Error('holder ' + label + ' ' + what + ' (sqlstates: ' + (sqlstates().join(',') || 'none') + extra + ')');
  const abort = () => {
    child.kill('SIGKILL');
    try { terminateLabelled([label], query); } catch { /* best effort: the backend or container may already be gone */ }
  };
  const write = text => { if (!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.write(text); };
  const finish = async text => {
    if (!closed) {
      write(text);
      child.stdin.end();
      if (!(await until(() => closed, closeMs))) { abort(); throw fail('did not close'); }
    }
  };
  const marker = () => /PF_HELD\|(\d+)/.exec(out);
  write(sql + '\n');
  const started = Date.now();
  let blockers = [];
  let sampler;
  const sample = () => {
    if (marker() !== null || closed) return;
    try { const rows = blockersOf(label, query); if (rows.length) blockers = rows; } catch { /* a failed sample is ignored */ }
    sampler = setTimeout(sample, 1000);
  };
  sampler = setTimeout(sample, sampleAfterMs);
  const reached = await until(() => marker() !== null || closed, markerMs);
  clearTimeout(sampler);
  if (!reached || !marker()) {
    const elapsed = Date.now() - started;
    const connected = /^BEGIN$/m.test(out) ? 'connected' : 'no output';
    const named = blockers.map(b => b.pid + ' ' + b.app + ' ' + b.state + ' ' + b.ageMs + 'ms "' + b.query + '"').join(', ') || 'none';
    abort();
    throw fail('never reported the held marker after ' + elapsed + ' ms', '; psql: ' + connected + '; blockers: ' + named);
  }
  return {
    pid: Number(marker()[1]),
    label,
    output: () => out,
    errors: () => err,
    sqlstates,
    send: text => write(text + '\n'),
    async commit() {
      await finish('COMMIT;\n');
      if (code !== 0) throw fail('failed with exit code ' + code);
      return out;
    },
    async rollback() { await finish('ROLLBACK;\n'); },
    async kill() {
      child.kill('SIGKILL');
      try { terminateLabelled([label], query); } catch { /* best effort: the container may already be gone */ }
      await until(() => closed, 3000);
    },
  };
}

module.exports = { ADMISSION_PROBE, assertRaceLocksFree, HOLD_BUDGET_MS, HOLDER_LOCK_TIMEOUT_MS, MARKER_WAIT_MS, holderSql, maskQuery, blockersOf, openHolder, blockedBehind, awaitBlocked, gate, cancelBackend, terminateLabelled };
