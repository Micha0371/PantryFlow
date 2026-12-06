import { spawnSync } from 'node:child_process';
import type { SupabaseClient } from '@supabase/supabase-js';
import { dockerExecutable } from '../../scripts/executables.cjs';
import { assertLocalRunAllowed } from '../../scripts/run-local-db.cjs';

// Test users that own an account_deletion_requests row cannot be removed with auth.admin.deleteUser:
// the guard trigger refuses it (PF_DELETION_USE_FUNCTION). They go through the protocol instead: a
// fresh pending generation, then private.delete_own_account as the operator. Request rows and the
// trigger are never touched directly; the row leaves by the Auth FK cascade.

const container = 'supabase_db_pantryflow-tests';
const psqlArgs = ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-At', '-v', 'ON_ERROR_STOP=1'];
const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

export type RunSql = (sql: string) => string;

// Local stack only (container name is the shared pantryflow-tests project); stdin avoids argv quoting.
export const runLocalSql: RunSql = sql => {
  assertLocalRunAllowed();
  const result = spawnSync(dockerExecutable(), psqlArgs, { input: sql, encoding: 'utf8', timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  if (result.error || result.status !== 0) throw new Error(`local SQL failed: ${(result.stderr || String(result.error)).trim().split('\n')[0]}`);
  return result.stdout.trim();
};

const literal = (id: string) => {
  const lower = id.toLowerCase();
  if (!uuidShape.test(lower)) throw new Error('deletion teardown needs a UUID user id');
  return `'${lower}'::uuid`;
};

// Verbatim copy lives in supabase/tests/database/account_deletion.test.sql (a node test pins it).
// The admission flag is flipped and restored inside one transaction, so it never commits unpaused.
export function deletionTeardownBody(userExpr: string): string {
  return [
    'DO $$',
    'DECLARE',
    ` v_user uuid := ${userExpr};`,
    ' v_request uuid := pg_catalog.gen_random_uuid();',
    ' v_paused boolean;',
    'BEGIN',
    ' -- Admission is flipped only inside this transaction and restored before it commits.',
    ' SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;',
    ' UPDATE public.account_deletion_admission SET paused=false WHERE id=1;',
    ' UPDATE public.account_deletion_requests SET state=\'pending\',request_id=v_request,',
    '  started_at=pg_catalog.clock_timestamp(),ticket=NULL WHERE user_id=v_user;',
    ' IF NOT FOUND THEN RAISE EXCEPTION \'teardown: no request row for user\'; END IF;',
    ' PERFORM private.delete_own_account(v_user,v_request);',
    ' UPDATE public.account_deletion_admission SET paused=v_paused WHERE id=1;',
    'END $$;',
  ].join('\n');
}

export const deletionTeardownSql = (id: string) => `BEGIN;\n${deletionTeardownBody(`(${literal(id)})`)}\nCOMMIT;\n`;

// Works against a stack without migration 00007 (then nobody can have a request row).
export function hasRequestRow(id: string, run: RunSql = runLocalSql): boolean {
  if (run(`SELECT to_regclass('public.account_deletion_requests') IS NOT NULL;`) !== 't') return false;
  return run(`SELECT EXISTS(SELECT 1 FROM public.account_deletion_requests WHERE user_id=${literal(id)});`) === 't';
}

export function removeDeletionUser(id: string, run: RunSql = runLocalSql) {
  run(deletionTeardownSql(id));
}

// Drop-in for removeTestUsers: attempts every user, then throws what failed. Not-found is fine.
export async function removeTestUsersDeletionAware(admin: SupabaseClient, users: { id: string }[], run: RunSql = runLocalSql) {
  const failures: unknown[] = [];
  for (const user of users) {
    try {
      if (hasRequestRow(user.id, run)) { removeDeletionUser(user.id, run); continue; }
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error && !(/not.?found/iu.test(error.message) || error.status === 404)) failures.push(error);
    } catch (error) { failures.push(error); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, `removeTestUsersDeletionAware failed for ${failures.length} users`);
}
