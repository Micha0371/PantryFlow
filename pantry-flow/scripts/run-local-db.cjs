'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { assertNoOtherRun, acquireRunLock, releaseRunLock, lockFile, isAlive } = require('./e2e-lock.cjs');
const { INTEGRATION_TEST_TIMEOUT_MS } = require('./test-timeouts.cjs');
const root = path.resolve(__dirname, '..');

function assertLocalRunAllowed(env = process.env) {
  assertNoOtherRun(lockFile(env), Number(env.PANTRY_E2E_RUNNER_PID) || null, isAlive);
}

function inheritedOwner(file, env) {
  const pid = Number(env.PANTRY_E2E_RUNNER_PID);
  if (!pid || !isAlive(pid)) return false;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).pid === pid; } catch { return false; }
}

function withLocalRunLock(run, env = process.env) {
  const file = lockFile(env);
  assertLocalRunAllowed(env);
  if (inheritedOwner(file, env)) return run(env);
  acquireRunLock(file, process.pid, isAlive, root);
  try { return run({ ...env, PANTRY_E2E_RUNNER_PID: String(process.pid) }); }
  finally { releaseRunLock(file, process.pid); }
}

function integrationFiles(files) {
  if (!files.length || files.some(file => !/^tests\/integration\/[a-z-]+\.integration\.ts$/.test(file))) {
    throw new Error('Expected explicit integration test paths');
  }
  return files;
}

function runChild(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function runDatabase(command, env) {
  // CLI 3 resets the local stack by default; a hosted target needs --remote and consent.
  const args = command === 'reset' ? ['db', 'reset'] : ['test', 'db'];
  return runChild([path.join(root, 'node_modules/supabase/dist/supabase.js'), ...args], env);
}

// The deletion Edge test files need the function served (KAN-58, KAN-59): started before and stopped after the run.
const edgeTests = ['tests/integration/deletion-edge.integration.ts', 'tests/integration/deletion-races.integration.ts'];

// The injected functions exist for the unit test; by default the real runner and the lazily required serve helper are used.
function runIntegration(files, env, { withEdgeFunction = run => require('./run-edge-local.cjs').withEdgeFunction(run), runChild: child = runChild } = {}) {
  const run = () => child(['node_modules/tsx/dist/cli.mjs', '--test', '--test-randomize', `--test-timeout=${INTEGRATION_TEST_TIMEOUT_MS}`, '--test-concurrency=1', ...integrationFiles(files)], env);
  return files.some(file => edgeTests.includes(file)) ? withEdgeFunction(run) : run();
}

// reset, then the database types check (KAN-346), then the SQL tests, then the integration run; the first non-zero status stops the sequence.
// The injected functions exist for the unit test.
function runLocal(env, { database = runDatabase, checkTypes = () => require('./db-types.cjs').main(['check']), integration = runIntegration } = {}) {
  const reset = database('reset', env);
  if (reset) return reset;
  const types = checkTypes();
  if (types) return types;
  const sql = database('test', env);
  if (sql) return sql;
  const { scripts } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return integration(scripts['test:integration'].split(/\s+/).slice(3), env);
}

function main() {
  const command = process.argv[2];
  if (!['reset', 'test', 'integration', 'local'].includes(command)) throw new Error('Expected reset, test, integration or local');
  if (command !== 'integration' && process.argv.length !== 3) throw new Error('Unexpected database command arguments');
  process.exitCode = withLocalRunLock(env => {
    if (command === 'integration') return runIntegration(process.argv.slice(3), env);
    if (command !== 'local') return runDatabase(command, env);
    return runLocal(env);
  });
}

module.exports = { assertLocalRunAllowed, withLocalRunLock, edgeTests, runIntegration, runLocal };
if (require.main === module) {
  try { main(); } catch {
    // An exception may carry process/environment details; child command diagnostics
    // are already emitted separately. Never print the exception object or message.
    console.error('Local database command could not complete. Check its arguments and the shared test-run lock.');
    process.exitCode = 1;
  }
}
