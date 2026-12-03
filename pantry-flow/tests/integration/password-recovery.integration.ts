import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { localStack, localUrl, password, removeUserByEmail, runThenCleanup } from './local-stack';
import { confirmationLink, messages, otpExpirySeconds } from './confirmation-mail';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { load } = require('../helpers.cjs');

// Package H1 / KAN-54: lib/password-recovery.ts against the local stack. The app code runs unchanged (compiled by the unit-test
// loader) with only the native boundaries stubbed: a real shared client (PKCE, in-memory storage) stands in for lib/supabase.
// Links and codes are read programmatically from Mailpit and are never printed or put into assertion messages.
const redirectTo = 'pantryflowtest://auth/reset';
type Recovery = {
  requestPasswordReset(email: string): Promise<'sent' | 'failed'>;
  exchangeRecoveryLink(params: Record<string, unknown>): Promise<string>;
};

// One "installation": a client with its own storage and its own copy of the app modules (own lock, own coalescing state).
function installation(key: string, storage = new Map<string, string>()) {
  const client = createClient(localUrl, key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: k => storage.get(k) ?? null, setItem: (k, value) => { storage.set(k, value); }, removeItem: k => { storage.delete(k); } } },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  });
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
    './supabase-config': { supabaseConfig: () => ({ url: localUrl, anonKey: key }) },
  });
  const app: Recovery = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: (path: string) => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
  return { storage, client, app };
}

async function openRecovery(link: string): Promise<string> {
  const url = new URL(link);
  assert.equal(url.origin, localUrl);
  assert.equal(url.pathname, '/auth/v1/verify');
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 303);
  const target = new URL(response.headers.get('location')!);
  assert.equal(target.protocol, 'pantryflowtest:');
  assert.equal(target.hostname, 'auth');
  assert.equal(target.pathname, '/reset');
  const code = target.searchParams.get('code');
  assert.ok(code, 'the recovery redirect carries a code');
  return code;
}

async function createUser(stack: ReturnType<typeof localStack>, email: string) {
  const { data, error } = await stack.admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.equal(error, null);
  return data.user!.id;
}

async function mailFor(email: string, previous: Set<string>, waitMs: number) {
  const deadline = Date.now() + waitMs;
  do {
    if ((await messages()).some(m => !previous.has(m.ID) && m.To.some(to => to.Address === email))) return true;
    await delay(250);
  } while (Date.now() < deadline);
  return false;
}

test('R01: known and unknown addresses are both sent; only the known one gets mail', { timeout: 60000 }, async () => {
  const stack = localStack();
  const known = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const unknown = `pf.test.nobody.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, known);
    const previous = new Set((await messages()).map(m => m.ID));
    assert.equal(await installation(stack.key).app.requestPasswordReset(known), 'sent');
    assert.equal(await installation(stack.key).app.requestPasswordReset(unknown), 'sent');
    assert.equal(await mailFor(known, previous, 30000), true);
    assert.equal(await mailFor(unknown, previous, 3000), false);
  }, () => removeUserByEmail(stack.admin, known, id));
});

// Local Auth (recorded 2026-12-03): a code with no stored verifier fails client-side with 400 pkce_code_verifier_not_found; an
// unknown, malformed or used code answers 404 flow_state_not_found. None is 429 or 5xx.
test('R04/R05: exchangeRecoveryLink classifies foreign, malformed, valid, used and signup codes against real Auth', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const signupEmail = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  let signupId: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const previous = new Set((await messages()).map(m => m.ID));
    const own = installation(stack.key);
    assert.equal(await own.app.requestPasswordReset(email), 'sent');
    const code = await openRecovery(await confirmationLink(email, previous));
    const copy = new Map(own.storage); // the verifier as it was before the exchange

    // Another installation: no verifier for this link.
    const foreign = installation(stack.key);
    const foreignRaw = await foreign.client.auth.exchangeCodeForSession(code);
    assert.equal(foreignRaw.error?.status, 400);
    assert.equal(foreignRaw.error?.code, 'pkce_code_verifier_not_found');
    assert.equal(await foreign.app.exchangeRecoveryLink({ code }), 'missing_verifier');
    assert.equal((await foreign.client.auth.getSession()).data.session, null);

    // Malformed and unknown codes, with a verifier present.
    for (const bad of ['not-a-real-code', randomUUID()]) {
      const raw = await installation(stack.key, new Map(copy)).client.auth.exchangeCodeForSession(bad);
      assert.equal(raw.error?.status, 404);
      assert.equal(raw.error?.code, 'flow_state_not_found');
      const attempt = installation(stack.key, new Map(copy));
      assert.equal(await attempt.app.exchangeRecoveryLink({ code: bad }), 'invalid');
      assert.equal((await attempt.client.auth.getSession()).data.session, null);
    }

    // The real link is a recovery, once.
    assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
    await own.client.auth.signOut({ scope: 'local' });

    // Used up afterwards, even with the verifier restored.
    const usedRaw = await installation(stack.key, new Map(copy)).client.auth.exchangeCodeForSession(code);
    assert.equal(usedRaw.error?.status, 404);
    assert.equal(usedRaw.error?.code, 'flow_state_not_found');
    const replay = installation(stack.key, new Map(copy));
    assert.equal(await replay.app.exchangeRecoveryLink({ code }), 'invalid');
    assert.equal((await replay.client.auth.getSession()).data.session, null);

    // R05: a signup confirmation code at the reset route is a session for the confirmation logic, never a recovery.
    const signup = installation(stack.key);
    const before = new Set((await messages()).map(m => m.ID));
    const created = await signup.client.auth.signUp({ email: signupEmail, password, options: { emailRedirectTo: 'pantryflowtest://auth/callback' } });
    signupId = created.data.user?.id;
    assert.equal(created.error, null);
    const verify = await fetch(await confirmationLink(signupEmail, before), { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const signupCode = new URL(verify.headers.get('location')!).searchParams.get('code');
    assert.ok(signupCode);
    assert.equal(await signup.app.exchangeRecoveryLink({ code: signupCode }), 'not_recovery');
    await signup.client.auth.signOut({ scope: 'local' });
  }, async () => { await removeUserByEmail(stack.admin, email, id); await removeUserByEmail(stack.admin, signupEmail, signupId); });
});

test('R04: an expired link carries no code and is invalid without creating a session', { timeout: 150000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const previous = new Set((await messages()).map(m => m.ID));
    const own = installation(stack.key);
    const sentAt = Date.now();
    assert.equal(await own.app.requestPasswordReset(email), 'sent');
    const link = await confirmationLink(email, previous);
    await delay(Math.max(0, otpExpirySeconds() * 1000 + 5000 - (Date.now() - sentAt)));
    const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 303);
    const target = new URL(response.headers.get('location')!);
    assert.equal(target.searchParams.get('code'), null);
    const fragment = new URLSearchParams(target.hash.slice(1));
    assert.equal(fragment.get('error_code'), 'otp_expired');
    // The router hands the fragment's error parameters to the screen as they are.
    assert.equal(await own.app.exchangeRecoveryLink(Object.fromEntries(fragment)), 'invalid');
    assert.equal((await own.client.auth.getSession()).data.session, null);
  }, () => removeUserByEmail(stack.admin, email, id));
});
