const test = require('node:test');
const assert = require('node:assert/strict');
const { validateArguments, candidateDefinition } = require('../scripts/check-deletion-fence.cjs');

test('deletion fence check rejects alternate targets and machine-lock overrides before runtime', () => {
  assert.equal(validateArguments([], {}), false);
  assert.equal(validateArguments(['--mutant'], {}), true);
  for (const args of [['--remote'], ['--url', 'https://remote.invalid'], ['--mutant', '--mutant']]) {
    assert.throws(() => validateArguments(args, {}));
  }
  for (const env of [{ DOCKER_HOST: 'tcp://remote.invalid' }, { DOCKER_CONTEXT: 'other' }, { PANTRY_E2E_LOCK_FILE: 'separate.lock' }]) {
    assert.throws(() => validateArguments([], env));
  }
});

test('installed deletion fence check has no candidate DDL unless explicitly mutating inside rollback', () => {
  assert.equal(candidateDefinition(true, false), '');
  const mutant = candidateDefinition(true, true);
  assert.match(mutant, /^CREATE OR REPLACE FUNCTION private\.deletion_fence_own\(/);
  assert.equal((mutant.match(/CREATE (?:OR REPLACE )?FUNCTION/g) ?? []).length, 1);
  assert.match(mutant, /pg_try_advisory_xact_lock/);
  assert.doesNotMatch(mutant, /CREATE SCHEMA|CREATE TABLE|ALTER FUNCTION|COMMIT;/);
});

test('unapplied deletion fence check keeps candidate definitions inside its own outer transaction', () => {
  const candidate = candidateDefinition(false, false);
  assert.match(candidate, /CREATE TABLE public\.account_deletion_requests/);
  assert.match(candidate, /PERFORM pg_catalog\.pg_advisory_xact_lock\(private\.deletion_call_key\(p_user\)\);/);
  assert.doesNotMatch(candidate, /^\s*(BEGIN|COMMIT);\s*$/m);
  const mutant = candidateDefinition(false, true);
  assert.notEqual(mutant, candidate);
  assert.doesNotMatch(mutant, /PERFORM pg_catalog\.pg_advisory_xact_lock\(private\.deletion_call_key\(p_user\)\);/);
});
