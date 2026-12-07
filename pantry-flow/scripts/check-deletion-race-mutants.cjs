'use strict';
// KAN-59: proves the deletion race tests detect four deliberately broken function definitions. On the pinned
// local test stack only (CI `database` job), it replaces one lock in one function at a time, runs the one race test
// that must notice, and restores the function from the migration text. Command output is withheld (it may carry
// local credentials): only the mutant name, the exit status, the TAP counts and the verdict are printed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { dockerExecutable } = require('./executables.cjs');
const { validateTarget, validateDockerEnvironment } = require('./check-rls-mutations.cjs');
const root = path.resolve(__dirname, '..');
const container = 'supabase_db_pantryflow-tests';
const migrationFile = path.join(root, 'supabase/migrations/00007_account_deletion.sql');
const raceFile = 'tests/integration/deletion-races.integration.ts';
const CHILD_TIMEOUT_MS = 90000;

const REPLY_EVIDENCE = [/^\s*\+\s+200,?$/m, /^\s*\+\s+'deleted'$/m];
const BARRIER = 'private.deletion_barrier()';
const DELETE = 'private.delete_own_account(uuid,uuid)';
// `pattern` is the anchored --test-name-pattern; `evidence` proves the failure is the expected one: the delete answered
// 200 'deleted' (actual side of the assertion diff) instead of the refusal, or the barrier wait was never observed.
const MUTANTS = [
  { name: 'households-lock', fn: 'private.delete_own_account', signature: DELETE,
    find: 'PERFORM id FROM public.pantry_households WHERE owner_id=p_user ORDER BY id FOR UPDATE;',
    replace: 'PERFORM id FROM public.pantry_households WHERE owner_id=p_user ORDER BY id;',
    detector: 'D07a', pattern: '^D07a:', evidence: REPLY_EVIDENCE },
  { name: 'user-row-lock', fn: 'private.delete_own_account', signature: DELETE,
    find: 'PERFORM id FROM auth.users WHERE id=p_user FOR UPDATE;',
    replace: 'PERFORM id FROM auth.users WHERE id=p_user;',
    detector: 'D08 second household', pattern: '^D08 second household', evidence: REPLY_EVIDENCE },
  { name: 'barrier-share', fn: 'private.deletion_barrier', signature: BARRIER,
    find: 'WHERE id=1 FOR SHARE;', replace: 'WHERE id=1;',
    detector: 'D22b', pattern: '^D22b:', evidence: [/returned without an observed block/] },
  { name: 'members-lock', fn: 'private.delete_own_account', signature: DELETE,
    find: '(SELECT id FROM public.pantry_households WHERE owner_id=p_user) ORDER BY id FOR UPDATE;',
    replace: '(SELECT id FROM public.pantry_households WHERE owner_id=p_user) ORDER BY id;',
    detector: 'D07c', pattern: '^D07c:', evidence: REPLY_EVIDENCE },
];

function validateArguments(argv, env) {
  assert.ok(argv.length === 1 && argv[0] === '--allow-reset', 'usage: check-deletion-race-mutants.cjs --allow-reset (it replaces function definitions on the disposable local stack)');
  validateDockerEnvironment(env);
  assert.ok(!env.PANTRY_E2E_LOCK_FILE, 'machine-wide lock override is forbidden');
  return true;
}

const occurrences = (text, part) => text.split(part).length - 1;

// The CREATE OR REPLACE statement of one function, cut from the migration text exactly as written (line endings kept,
// so a restore equals what the migration installed). Only the migration's outer transaction is stripped.
function functionDefinition(text, fn) {
  const body = text.replace(/^BEGIN;\s*/, '').replace(/COMMIT;\s*$/, '');
  const head = `CREATE FUNCTION ${fn}(`;
  assert.equal(occurrences(body, head), 1, `expected exactly one definition of ${fn}`);
  const start = body.indexOf(head);
  const endMark = 'END $$;';
  const end = body.indexOf(endMark, start);
  assert.ok(end > start, `no end of the definition of ${fn}`);
  const slice = body.slice(start, end + endMark.length);
  assert.equal(occurrences(slice, 'CREATE FUNCTION '), 1, `the definition of ${fn} must be one statement`);
  return slice.replace('CREATE FUNCTION ', 'CREATE OR REPLACE FUNCTION ');
}

function mutantDefinition(text, mutant) {
  assert.equal(occurrences(text, mutant.find), 1, `${mutant.name}: the target text must occur exactly once in the migration`);
  const original = functionDefinition(text, mutant.fn);
  assert.equal(occurrences(original, mutant.find), 1, `${mutant.name}: the target text must occur exactly once in ${mutant.fn}`);
  return original.split(mutant.find).join(mutant.replace);
}

const tapCount = (text, name) => { const found = new RegExp(`^# ${name} (\\d+)\\s*$`, 'm').exec(text); return found ? Number(found[1]) : null; };

// Throws unless the run proves detection. Messages never carry the child output.
function requireDetected(result, mutant) {
  assert.ok(result && !result.error && result.status !== null && result.status !== undefined && !result.signal,
    `${mutant.name}: the test run was killed or did not complete`);
  assert.notEqual(result.status, 0, `${mutant.name}: the race test passed under the mutant (not detected)`);
  const text = `${result.stdout ?? ''}${result.stderr ?? ''}`.replace(/\r\n/g, '\n');
  assert.deepEqual([tapCount(text, 'fail'), tapCount(text, 'cancelled'), tapCount(text, 'pass')], [1, 0, 0],
    `${mutant.name}: expected exactly one failed test and none cancelled or passed`);
  const failed = [...text.matchAll(/^not ok \d+ - (.*)$/gm)].map(match => match[1]);
  assert.equal(failed.length, 1, `${mutant.name}: expected exactly one failing test line`);
  assert.ok(failed[0].startsWith(mutant.pattern.replace(/^\^/, '')), `${mutant.name}: the failing test is not the detector ${mutant.detector}`);
  for (const evidence of mutant.evidence) assert.ok(evidence.test(text), `${mutant.name}: the detector failed for another reason (evidence missing)`);
  return { fail: 1, cancelled: 0, pass: 0 };
}

// ---- local stack (everything below runs only from main) ----
const psqlArgs = ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1'];
function command(exe, args, input) {
  const result = spawnSync(exe, args, { cwd: root, input, encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  assert.ok(!result.error && result.status === 0, 'local command failed; output withheld');
  return String(result.stdout).trim();
}
const realSql = input => command(dockerExecutable(), psqlArgs, input);
const snapshotSql = signature => `SELECT md5(pg_catalog.pg_get_functiondef(oid))||'|'||coalesce(proacl::text,'')||'|'||proowner::regrole::text FROM pg_catalog.pg_proc WHERE oid='${signature}'::regprocedure;`;

function realValidateStack() {
  const launcher = path.join(root, 'node_modules/supabase/dist/supabase.js');
  const status = JSON.parse(command(process.execPath, [launcher, 'status', '-o', 'json']));
  const endpoint = command(dockerExecutable(), ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  const labels = JSON.parse(command(dockerExecutable(), ['inspect', '--format', '{{json .Config.Labels}}', container]));
  validateTarget(fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8'), status, endpoint, labels, realSql('SHOW server_version;'));
}

function runDetector(mutant, env, spawn = spawnSync) {
  const args = ['node_modules/tsx/dist/cli.mjs', '--test', '--test-reporter=tap', '--test-concurrency=1', `--test-name-pattern=${mutant.pattern}`, raceFile];
  return spawn(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: CHILD_TIMEOUT_MS, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024 });
}

const RESET_HINT = 'After a killed run with a mutant applied, restore the stack with: npm run db:reset';

// Returns the list of problems (empty = the check passed). Throws only for argument/target problems before any change.
// Every outside effect is injectable (tests drive the control flow with fakes); the defaults are the real ones.
function run(env, deps = {}) {
  const { sql = realSql, validateStack = realValidateStack, spawn = spawnSync, log = console.log, signals = process, exit = code => process.exit(code), error: printError = console.error,
    startEdge = () => require('./run-edge-local.cjs').startEdge() } = deps;
  validateStack();
  const migration = fs.readFileSync(migrationFile, 'utf8');
  const snapshot = signature => sql(snapshotSql(signature));
  const paused = () => sql('SELECT paused FROM public.account_deletion_admission WHERE id=1;');
  const signatures = [...new Set(MUTANTS.map(mutant => mutant.signature))];
  const originals = Object.fromEntries(signatures.map(signature => [signature, snapshot(signature)]));
  const restoreSql = fn => `BEGIN; ${functionDefinition(migration, fn)} COMMIT;`;
  const fns = Object.fromEntries(MUTANTS.map(mutant => [mutant.signature, mutant.fn]));
  const problems = [];
  // The restore, proven first: the migration text, replayed inside a rolled-back transaction, must reproduce the snapshot.
  for (const signature of signatures) {
    const dry = sql(`BEGIN; ${functionDefinition(migration, fns[signature])} ${snapshotSql(signature)} ROLLBACK;`);
    assert.equal(dry, originals[signature], `dry-run restore of ${fns[signature]} does not reproduce the installed definition, ACL and owner`);
  }
  log(`dry-run restore reproduces the definition, ACL and owner of ${signatures.length} functions`);
  assert.equal(paused(), 't', 'deletion admission must start paused');
  const edge = startEdge();
  let restoreFailed = false;
  let installed = null; // the mutant whose definition may be in the database right now
  const restore = mutant => {
    sql(restoreSql(mutant.fn));
    assert.equal(snapshot(mutant.signature), originals[mutant.signature], `${mutant.name}: restored definition differs from the original`);
    installed = null;
  };
  // Ctrl-C or a termination request while a mutant is installed: restore the originals before exiting. The handler only runs
  // when the event loop is free; the synchronous child run below blocks it, so on a developer machine the console's own
  // interrupt reaches the child first and this restores right after it. If the restore cannot complete, say how to recover.
  const onSignal = code => {
    try { if (installed) restore(installed); } catch { printError(RESET_HINT); exit(1); return; }
    exit(code);
  };
  const handlers = [['SIGINT', () => onSignal(130)], ['SIGTERM', () => onSignal(143)]];
  for (const [signal, handler] of handlers) signals.once(signal, handler);
  try {
    for (const mutant of MUTANTS) {
      let killed = false;
      try {
        installed = mutant;
        sql(`BEGIN; ${mutantDefinition(migration, mutant)} COMMIT;`);
        assert.notEqual(snapshot(mutant.signature), originals[mutant.signature], `${mutant.name}: the mutant must change the installed definition`);
        const result = runDetector(mutant, env, spawn);
        killed = result.status === null || Boolean(result.error);
        try {
          const counts = requireDetected(result, mutant);
          log(`mutant ${mutant.name}: detected by ${mutant.detector} (exit ${result.status}, fail ${counts.fail}, cancelled ${counts.cancelled}, pass ${counts.pass}, evidence matched)`);
        } catch (error) {
          const text = `${result.stdout ?? ''}`;
          log(`mutant ${mutant.name}: NOT detected (exit ${result.status}, signal ${result.signal ?? 'none'}, fail ${tapCount(text, 'fail')}, cancelled ${tapCount(text, 'cancelled')}, pass ${tapCount(text, 'pass')})`);
          problems.push(error.message);
        }
      } catch (error) { problems.push(error.message); }
      try { restore(mutant); } catch (error) { restoreFailed = true; problems.push(`${mutant.name}: restore failed: ${error.message}`); }
      // A killed child: spawnSync's SIGKILL reaches only the node child. A `tsx --test` grandchild may survive and keep
      // running its test beside the restore and the final check below, so the loop stops here instead of starting another mutant.
      if (killed) { problems.push(`${mutant.name}: the test child was killed; aborting before the next mutant (a grandchild may still run)`); break; }
      if (restoreFailed) break;
    }
  } finally {
    for (const [signal, handler] of handlers) signals.removeListener(signal, handler);
    try { edge.stop(); } catch (error) { problems.push(`stopping the Edge function failed: ${error.message}`); }
    // Fence admission again whatever happened, then prove the final state.
    try {
      for (const signature of signatures) {
        if (snapshot(signature) !== originals[signature]) problems.push(`final check: ${fns[signature]} differs from the original`);
      }
      if (paused() !== 't') problems.push('final check: deletion admission is not paused');
      else log(`final check: ${signatures.length} functions equal the originals and admission is paused`);
    } catch (error) { problems.push(`final check failed: ${error.message}`); }
  }
  return problems;
}

function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  validateArguments(argv, env);
  const { withLocalRunLock } = require('./run-local-db.cjs');
  const { withLock = withLocalRunLock, error: printError = console.error, log = console.log } = deps;
  // The lock first (both precedents), then the target checks. The child inherits the lock through its runner pid.
  return withLock(childEnv => {
    const { releaseRunLock, lockFile } = require('./e2e-lock.cjs');
    // process.exit skips the lock wrapper's finally, so a signal exit releases the lock itself.
    const exit = deps.exit ?? (code => { try { releaseRunLock(lockFile(env), process.pid); } finally { process.exit(code); } });
    const problems = run(childEnv, { ...deps, exit });
    if (problems.length) {
      for (const problem of problems) printError(problem);
      printError(RESET_HINT);
      return 1;
    }
    log('All four mutants detected; the original functions are restored and admission is paused.');
    return 0;
  }, env);
}

module.exports = { MUTANTS, validateArguments, mutantDefinition, functionDefinition, requireDetected, run, runDetector, main };
if (require.main === module) {
  try { process.exitCode = main(); } catch (error) {
    console.error(`Deletion race mutant check failed: ${String(error.message).replace(/sb_secret_[\w-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<redacted>')}; command output withheld.`);
    process.exitCode = 1;
  }
}
