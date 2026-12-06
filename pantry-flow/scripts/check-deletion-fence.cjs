'use strict';
// Real advisory-lock regression on the pinned local stack. Every fixture and
// optional candidate/mutant definition lives in the waiter's rolled-back transaction.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { dockerExecutable } = require('./executables.cjs');
const { acquireRunLock, releaseRunLock, lockFile, isAlive } = require('./e2e-lock.cjs');
const { validateTarget, validateDockerEnvironment } = require('./check-rls-mutations.cjs');
const root = path.resolve(__dirname, '..');
const container = 'supabase_db_pantryflow-tests';
const args = ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-At', '-v', 'ON_ERROR_STOP=1'];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = new Set();
const labels = new Set();
let stage = 'argument/target checks';
function validateArguments(argv, env) {
  assert.ok(argv.length === 0 || (argv.length === 1 && argv[0] === '--mutant'), 'unexpected fence-check arguments');
  validateDockerEnvironment(env);
  assert.ok(!env.PANTRY_E2E_LOCK_FILE, 'machine-wide lock override is forbidden');
  return argv[0] === '--mutant';
}
function command(exe, arguments_, input) {
  const result = spawnSync(exe, arguments_, { cwd: root, input, encoding: 'utf8', timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  assert.ok(!result.error && result.status === 0, 'local command failed; output withheld');
  return String(result.stdout).trim();
}
const sql = input => command(dockerExecutable(), args, input);
async function until(predicate, label, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (predicate()) return; await sleep(30); }
  throw Error(label + ' deadline');
}
function connection(input, label) {
  labels.add(label);
  const p = spawn(dockerExecutable(), args, { cwd: root, stdio: ['pipe', 'pipe', 'pipe'], timeout: 25000, killSignal: 'SIGKILL' });
  /** @type {{ p: import('node:child_process').ChildProcess, out: string, closed: boolean, code: number | null, failed: boolean }} */
  const state = { p, out: '', closed: false, code: null, failed: false };
  children.add(state);
  p.stdout.on('data', chunk => {
    state.out += chunk.toString();
    if (state.out.length > 1024 * 1024) { state.failed = true; p.kill('SIGKILL'); }
  });
  // Provider/CLI output is never printed: it may contain local credentials.
  p.stderr.on('data', () => {});
  p.stdin.on('error', () => { state.failed = true; });
  p.on('error', () => { state.failed = true; });
  p.on('close', code => { state.closed = true; state.code = code; });
  p.stdin.write(input + '\n');
  return state;
}
async function close(child) {
  if (!child.closed && !child.p.stdin.destroyed && !child.p.stdin.writableEnded) child.p.stdin.end('ROLLBACK;\n');
  await until(() => child.closed, 'connection cleanup', 18000);
  assert.ok(!child.failed && child.code === 0, 'database connection failed');
  children.delete(child);
}
async function cleanupAll() {
  // A failure in one child must not skip cleanup of the other connection.
  const results = await Promise.allSettled([...children].map(close));
  if (results.some(result => result.status === 'rejected')) {
    // Killing a Docker client alone need not kill its in-container psql/backend.
    // Terminate only our random application names on the already-validated target.
    const names = [...labels].map(label => "'" + label + "'").join(',');
    try {
      if (names) sql('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name IN (' + names + ') AND pid<>pg_backend_pid();');
    } finally {
      for (const child of children) if (!child.closed) child.p.kill('SIGKILL');
      await Promise.allSettled([...children].map(child => until(() => child.closed, 'terminated child', 3000)));
    }
    throw Error('connection cleanup failed');
  }
}
function schemaSnapshot() {
  return sql("SELECT jsonb_build_object('private_schema',to_regnamespace('private') IS NOT NULL,'tables',(SELECT jsonb_agg(n.nspname||'.'||c.relname ORDER BY n.nspname,c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname='public' AND c.relname IN ('account_deletion_requests','account_deletion_admission')) OR (n.nspname='private' AND c.relname='account_deletion_call_slots')),'functions',(SELECT jsonb_agg(pg_get_functiondef(p.oid) ORDER BY n.nspname,p.proname,p.oid) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname='public' AND (p.proname LIKE 'pf_deletion_%' OR p.proname='pf_delete_own_account')) OR (n.nspname='private' AND (p.proname LIKE 'deletion_%' OR p.proname IN ('delete_own_account','guard_account_deletion')))),'trigger',(SELECT pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='pf_guard_account_deletion')); ");
}
function candidateDefinition(installed, mutant) {
  let migration = fs.readFileSync(path.join(root, 'supabase/migrations/00007_account_deletion.sql'), 'utf8');
  // Only strip the migration's outer transaction, not PL/pgSQL BEGIN/END.
  assert.match(migration, /^BEGIN;\s/);
  assert.match(migration, /COMMIT;\s*$/);
  migration = migration.replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/, '');
  if (mutant) {
    const lock = 'PERFORM pg_catalog.pg_advisory_xact_lock(private.deletion_call_key(p_user));';
    assert.equal(migration.split(lock).length, 2, 'expected exactly one own-fence blocking lock');
    migration = migration.replace(lock, 'PERFORM pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(p_user));');
  }
  if (!installed) return migration;
  if (!mutant) return '';
  const start = migration.indexOf('CREATE FUNCTION private.deletion_fence_own(');
  const end = migration.indexOf('CREATE FUNCTION private.delete_own_account(', start);
  assert.ok(start >= 0 && end > start, 'own-fence definition boundary missing');
  return migration.slice(start, end).replace('CREATE FUNCTION ', 'CREATE OR REPLACE FUNCTION ');
}
async function main(argv = process.argv.slice(2), env = process.env) {
  const mutant = validateArguments(argv, env);
  acquireRunLock(lockFile(), process.pid, isAlive, root);
  let before;
  let failure;
  const fixtures = [];
  try {
    const status = JSON.parse(command(process.execPath, [path.join(root, 'node_modules/supabase/dist/supabase.js'), 'status', '-o', 'json']));
    const endpoint = command(dockerExecutable(), ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
    const labels_ = JSON.parse(command(dockerExecutable(), ['inspect', '--format', '{{json .Config.Labels}}', container]));
    const config = fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8');
    // Validate the daemon/project/endpoints BEFORE the first SQL connection.
    validateTarget(config, status, endpoint, labels_, '17.0');
    assert.match(sql('SHOW server_version;'), /^17\./, 'PostgreSQL 17 is required');
    stage = 'schema inventory';
    before = schemaSnapshot();
    const installed = sql("SELECT to_regclass('public.account_deletion_requests') IS NOT NULL") === 't';
    if (installed) assert.equal(sql("SELECT to_regprocedure('public.pf_deletion_fence_own(uuid,uuid)') IS NOT NULL"), 't', 'installed deletion schema is incomplete');
    const definition = candidateDefinition(installed, mutant);
    for (const mode of ['release', 'timeout']) {
      stage = 'own-fence ' + mode;
      const user = randomUUID(), generation = randomUUID();
      fixtures.push(user);
      const label = 'pf_fence_' + randomUUID().replaceAll('-', '');
      const holder = connection("SET application_name='" + label + "_holder'; BEGIN; SET LOCAL idle_in_transaction_session_timeout='15s'; SELECT pg_advisory_xact_lock(hashtextextended('pantryflow/deletion/call/v1/" + user + "',0)); SELECT 'PF_HELD';", label + '_holder');
      await until(() => { assert.ok(!holder.closed && !holder.failed, 'holder failed'); return holder.out.includes('PF_HELD'); }, 'holder');
      const setup = "SET application_name='" + label + "'; SET statement_timeout='10s'; BEGIN; SET LOCAL idle_in_transaction_session_timeout='15s'; " + definition +
        " INSERT INTO auth.users(id,email) VALUES('" + user + "','" + user + "@fence.invalid'); INSERT INTO public.account_deletion_requests(user_id,state,request_id,started_at) VALUES('" + user + "','pending','" + generation + "',clock_timestamp());";
      const call = "public.pf_deletion_fence_own('" + user + "','" + generation + "')";
      const action = mode === 'release'
        ? "SELECT CASE WHEN " + call + "='fenced_own' THEN 'PF_FENCED' ELSE 'PF_BAD' END;"
        : "DO $p$ BEGIN BEGIN PERFORM " + call + "; RAISE EXCEPTION 'expected timeout'; EXCEPTION WHEN lock_not_available THEN NULL; END; IF NOT EXISTS(SELECT 1 FROM public.account_deletion_requests WHERE user_id='" + user + "' AND state='pending' AND request_id='" + generation + "') THEN RAISE EXCEPTION 'timeout changed generation'; END IF; END $p$; SELECT 'PF_TIMEOUT_OK';";
      const waiter = connection(setup + action + 'ROLLBACK;', label);
      waiter.p.stdin.end();
      await until(() => {
        assert.ok(!waiter.closed && !waiter.failed, 'fence completed without observed contention');
        return sql("SELECT count(*) FROM pg_stat_activity WHERE application_name='" + label + "' AND wait_event_type='Lock' AND wait_event='advisory'") === '1';
      }, 'actual advisory wait');
      if (mode === 'release') await close(holder);
      await until(() => waiter.closed, 'fence result', 9000);
      assert.ok(!waiter.failed && waiter.code === 0, 'fence transaction failed');
      assert.ok(waiter.out.includes(mode === 'release' ? 'PF_FENCED' : 'PF_TIMEOUT_OK'), 'expected fence evidence absent');
      children.delete(waiter);
      if (mode === 'timeout') await close(holder);
      assert.equal(schemaSnapshot(), before, 'schema must be unchanged after rollback');
      console.log('PASS own-fence ' + mode + ': observed advisory wait and rolled-back bounded outcome');
    }
  } catch (error) { failure = error; }
  finally {
    try { await cleanupAll(); } catch (error) { failure ??= error; }
    try {
      if (before !== undefined) assert.equal(schemaSnapshot(), before, 'schema changed after cleanup');
      if (fixtures.length) assert.equal(sql("SELECT count(*) FROM auth.users WHERE id IN (" + fixtures.map(id => "'" + id + "'").join(',') + ')'), '0', 'fixture identities must roll back');
    } catch (error) { failure ??= error; }
    releaseRunLock(lockFile(), process.pid);
  }
  if (failure) throw failure;
}
module.exports = { validateArguments, candidateDefinition };
if (require.main === module) main().catch(() => {
  console.error('Deletion fence regression failed during ' + stage + '; command output withheld.');
  process.exitCode = 1;
});
