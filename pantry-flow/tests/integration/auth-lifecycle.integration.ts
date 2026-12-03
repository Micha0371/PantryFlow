import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localStack, localUrl, password, removeUserByEmail, runThenCleanup } from './local-stack';

// Raw logout evidence against the real local Auth (spec 3.3). The tokens come from the local stack and are never printed.
// rawLogout reads the shared client's settings from the environment at call time; they are set around each use only.
async function withLifecycle<T>(key: string, run: (lifecycle: typeof import('../../lib/auth-lifecycle')) => Promise<T>): Promise<T> {
  const previous = { url: process.env.EXPO_PUBLIC_SUPABASE_URL, key: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY };
  process.env.EXPO_PUBLIC_SUPABASE_URL = localUrl;
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = key;
  try { return await run(await import('../../lib/auth-lifecycle')); } finally {
    if (previous.url === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL; else process.env.EXPO_PUBLIC_SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY; else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = previous.key;
  }
}

async function signIn(stack: ReturnType<typeof localStack>, email: string) {
  const { data, error } = await stack.client().auth.signInWithPassword({ email, password });
  assert.equal(error, null);
  assert.ok(data.session);
  return data.session;
}

async function fixture(stack: ReturnType<typeof localStack>, extraSessions: number) {
  const email = `pf.test.lifecycle.${randomUUID().slice(0, 8)}@example.com`;
  const created = await stack.admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(created.error, null);
  const id = created.data.user!.id;
  const sessions = [];
  for (let i = 0; i <= extraSessions; i++) sessions.push(await signIn(stack, email));
  return { id, email, sessions };
}

// A refresh with the stored refresh token: ok only while the session is alive.
async function refreshWorks(stack: ReturnType<typeof localStack>, refreshToken: string) {
  const { error } = await stack.client().auth.refreshSession({ refresh_token: refreshToken });
  return error === null;
}

test('scope=global returns 204 and the refresh token then fails; a repeat says session_gone', { timeout: 60000 }, async () => {
  const stack = localStack();
  const f = await fixture(stack, 1);
  await runThenCleanup(() => withLifecycle(stack.key, async ({ rawLogout, accessTokenClaims }) => {
    const [a, b] = f.sessions;
    assert.equal(accessTokenClaims(a.access_token).session_id.length > 0, true);
    assert.equal(await rawLogout('global', a.access_token), 'proven');
    // Every session of the account is gone, not only the calling one.
    assert.equal(await refreshWorks(stack, a.refresh_token), false);
    assert.equal(await refreshWorks(stack, b.refresh_token), false);
    // After a revoke the token is still unexpired, but Auth answers session_not_found.
    assert.equal(await rawLogout('global', a.access_token), 'session_gone');
    assert.equal(await rawLogout('others', b.access_token), 'session_gone');
  }), () => removeUserByEmail(stack.admin, f.email, f.id));
});

test('scope=others returns 204 and only the other sessions die', { timeout: 60000 }, async () => {
  const stack = localStack();
  const f = await fixture(stack, 2);
  await runThenCleanup(() => withLifecycle(stack.key, async ({ rawLogout, accessTokenClaims }) => {
    const [keep, other1, other2] = f.sessions;
    assert.equal(await rawLogout('others', keep.access_token), 'proven');
    assert.equal(await refreshWorks(stack, other1.refresh_token), false);
    assert.equal(await refreshWorks(stack, other2.refresh_token), false);
    assert.equal(await refreshWorks(stack, keep.refresh_token), true);
  }), () => removeUserByEmail(stack.admin, f.email, f.id));
});

test('scope=local ends only the calling session', { timeout: 60000 }, async () => {
  const stack = localStack();
  const f = await fixture(stack, 1);
  await runThenCleanup(() => withLifecycle(stack.key, async ({ rawLogout, accessTokenClaims }) => {
    const [mine, other] = f.sessions;
    assert.equal(await rawLogout('local', mine.access_token), 'proven');
    assert.equal(await refreshWorks(stack, mine.refresh_token), false);
    assert.equal(await refreshWorks(stack, other.refresh_token), true);
  }), () => removeUserByEmail(stack.admin, f.email, f.id));
});
