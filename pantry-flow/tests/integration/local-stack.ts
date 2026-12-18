import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { assertLocalRunAllowed } from '../../scripts/run-local-db.cjs';
import { removeTestUsersDeletionAware } from './deletion-teardown';

export const appRoot = path.resolve(__dirname, '../..');
export const localUrl = 'http://127.0.0.1:54321';
export const password = 'PF-local-test-only-9281!';
// The password the recovery flow sets (also typed in .maestro/recovery-reset.yaml). Local reserved account only.
export const recoveredPassword = 'PF-local-recovered-4417!';
// The password the change-password flow sets (also typed in .maestro/change-password.yaml), and a wrong current one it tries first. Local reserved account only.
export const changedPassword = 'PF-local-changed-7736!';
export const wrongPassword = 'PF-local-wrong-0000!';
export const emails = ['pf.test.alice@example.com', 'pf.test.bob@example.com', 'pf.test.signup@example.com', 'pf.test.confirm@example.com'];

export function validateLocalStatus(status: Record<string, string>) {
  assert.equal(status.API_URL, localUrl, 'Refusing any non-local or unexpected Supabase stack');
  assert.ok(status.ANON_KEY && status.SERVICE_ROLE_KEY, 'Local CLI must return local anon/admin keys');
  return status;
}

// Explicit CLI cwd, never .env or hosted credentials. The admin client is only
// for local fixture lifecycle. All behavioral assertions use ordinary clients.
export function localStack() {
  assertLocalRunAllowed();
  const launcher = path.join(appRoot, 'node_modules/supabase/dist/supabase.js');
  const status = validateLocalStatus(JSON.parse(execFileSync(process.execPath, [launcher, 'status', '-o', 'json'], {
    cwd: appRoot, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'],
  })));
  const options = { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) }) } };
  return {
    key: status.ANON_KEY,
    admin: createClient(localUrl, status.SERVICE_ROLE_KEY, options),
    client: () => createClient(localUrl, status.ANON_KEY, options),
    // Raw Admin API delete: supabase-js hides the body, and the deletion guard's reason is in it (D24).
    // The service key stays inside this closure.
    rawAdminDelete: async (id: string) => {
      const response = await fetch(`${localUrl}/auth/v1/admin/users/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: { apikey: status.SERVICE_ROLE_KEY, Authorization: `Bearer ${status.SERVICE_ROLE_KEY}` },
        signal: AbortSignal.timeout(20000),
      });
      return { status: response.status, text: await response.text() };
    },
  };
}

export async function cleanup(admin: SupabaseClient) {
  // Only exact reserved fixture emails; never bulk-delete arbitrary accounts.
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  // A reserved account that went through in-app deletion (KAN-74) can own a request row, which the guard trigger protects:
  // removeTestUsersDeletionAware sends those through the protocol and every other user through the Admin API.
  await removeTestUsersDeletionAware(admin, data.users.filter(user => emails.includes(user.email ?? '')));
}

export async function fixtures(stack: ReturnType<typeof localStack>) {
  await cleanup(stack.admin);
  const users = [];
  for (const email of emails.slice(0, 2)) {
    const { data, error } = await stack.admin.auth.admin.createUser({ email, password, email_confirm: true,
      user_metadata: { name: email.includes('alice') ? 'Alice' : 'Bob' } });
    if (error) throw error;
    const client = stack.client();
    const login = await client.auth.signInWithPassword({ email, password });
    if (login.error) throw login.error;
    const membership = await client.from('pantry_household_members').select('household_id').single();
    if (membership.error) throw membership.error;
    users.push({ client, id: data.user.id, household: membership.data.household_id as string });
  }
  return users;
}

// Users that own a deletion request row need the protocol, not auth.admin.deleteUser.
export { removeTestUsersDeletionAware };

export type TestUser = { client: SupabaseClient; id: string; email: string; household: string };

// Per-test accounts: unique emails, removed by exact id (never by pattern).
export async function createTestUsers(stack: ReturnType<typeof localStack>, count: number, label: string): Promise<TestUser[]> {
  const users: TestUser[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const email = `pf.test.${label}.${randomUUID().slice(0, 8)}.${i}@example.com`;
      const name = i === 0 ? 'Alice' : i === 1 ? 'Bob' : `User ${i}`;
      const { data, error } = await stack.admin.auth.admin.createUser({ email, password, email_confirm: true,
        user_metadata: { name } });
      if (error) throw error;
      const entry = { id: data.user.id } as TestUser;
      users.push(entry);
      const client = stack.client();
      const login = await client.auth.signInWithPassword({ email, password });
      if (login.error) throw login.error;
      const membership = await client.from('pantry_household_members').select('household_id').single();
      if (membership.error) throw membership.error;
      Object.assign(entry, { client, email, household: membership.data.household_id as string });
    }
  } catch (error) {
    await removeTestUsers(stack.admin, users).catch(cleanupError => attachCleanupError(error, cleanupError));
    throw error;
  }
  return users;
}

const isNotFound = (error: { message: string; status?: number }) => /not.?found/iu.test(error.message) || error.status === 404;

// A cleanup failure must never replace the error that made the test fail.
export function attachCleanupError(error: unknown, cleanupError: unknown) {
  if (error instanceof Error && error.cause === undefined) error.cause = cleanupError;
}

// Runs the body, then cleanup. Body error wins; a cleanup error alone is thrown.
export async function runThenCleanup(body: () => Promise<void>, cleanup: () => Promise<void>) {
  let failed = false;
  let bodyError: unknown;
  try { await body(); } catch (error) { failed = true; bodyError = error; }
  try { await cleanup(); } catch (cleanupError) {
    if (!failed) throw cleanupError;
    attachCleanupError(bodyError, cleanupError);
  }
  if (failed) throw bodyError;
}

// Attempts every id; non-not-found failures (returned or thrown) are collected and thrown after the loop.
export async function removeTestUsers(admin: SupabaseClient, users: { id: string }[]) {
  const failures: unknown[] = [];
  for (const user of users) {
    try {
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error && !isNotFound(error)) failures.push(error);
    } catch (error) { failures.push(error); }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, `removeTestUsers failed for ${failures.length} users`);
}

// Deletes exactly one user created by a test: by id, else looked up by exact email. Tolerates "not found".
export async function removeUserByEmail(admin: SupabaseClient, email: string, id?: string) {
  let target = id;
  if (!target) {
    const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    target = data.users.find(user => user.email === email)?.id;
  }
  if (!target) return;
  const { error } = await admin.auth.admin.deleteUser(target);
  if (error && !isNotFound(error)) throw error;
}

export async function withTestUsers(count: number, label: string,
  run: (users: TestUser[], stack: ReturnType<typeof localStack>) => Promise<void>) {
  const stack = localStack();
  const users = await createTestUsers(stack, count, label);
  await runThenCleanup(() => run(users, stack), () => removeTestUsers(stack.admin, users));
}
