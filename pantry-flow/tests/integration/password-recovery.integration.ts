import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { localStack, localUrl, password, removeUserByEmail, runThenCleanup } from './local-stack';
import { confirmationLink, messages, otpExpirySeconds } from './confirmation-mail';

// Package H1 / KAN-54: reset request and recovery-link exchange against the local stack. Links and codes are read
// programmatically from Mailpit and are never printed or put into assertion messages.
const redirectTo = 'pantryflowtest://auth/reset';

function pkceClient(key: string, storage = new Map<string, string>()) {
  return {
    storage,
    client: createClient(localUrl, key, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false,
        storage: { getItem: k => storage.get(k) ?? null, setItem: (k, value) => { storage.set(k, value); }, removeItem: k => { storage.delete(k); } } },
      global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
    }),
  };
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

test('R01: known and unknown addresses are answered alike; only the known one gets mail', { timeout: 60000 }, async () => {
  const stack = localStack();
  const known = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const unknown = `pf.test.nobody.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, known);
    const previous = new Set((await messages()).map(m => m.ID));
    const a = await pkceClient(stack.key).client.auth.resetPasswordForEmail(known, { redirectTo });
    const b = await pkceClient(stack.key).client.auth.resetPasswordForEmail(unknown, { redirectTo });
    assert.equal(a.error, null);
    assert.equal(b.error, null);
    assert.equal(await mailFor(known, previous, 30000), true);
    assert.equal(await mailFor(unknown, previous, 3000), false);
  }, () => removeUserByEmail(stack.admin, known, id));
});

test('R04: a used link, a malformed code and another installation create no session', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const previous = new Set((await messages()).map(m => m.ID));
    const own = pkceClient(stack.key);
    assert.equal((await own.client.auth.resetPasswordForEmail(email, { redirectTo })).error, null);
    const code = await openRecovery(await confirmationLink(email, previous));
    const copy = new Map(own.storage); // the verifier as it was before the exchange

    // Another installation: no verifier for this link.
    const other = pkceClient(stack.key);
    const foreign = await other.client.auth.exchangeCodeForSession(code);
    assert.ok(foreign.error);
    assert.equal(foreign.data.session, null);
    assert.equal((await other.client.auth.getSession()).data.session, null);

    // Malformed codes, with a verifier present.
    for (const bad of ['not-a-real-code', randomUUID()]) {
      const attempt = pkceClient(stack.key, new Map(copy));
      const result = await attempt.client.auth.exchangeCodeForSession(bad);
      assert.ok(result.error);
      assert.equal(result.data.session, null);
      assert.equal((await attempt.client.auth.getSession()).data.session, null);
    }

    // The real link works once and carries the recovery purpose ...
    const first = await own.client.auth.exchangeCodeForSession(code);
    assert.equal(first.error, null);
    assert.equal((first.data as { redirectType?: string | null }).redirectType, 'recovery');
    await own.client.auth.signOut({ scope: 'local' });

    // ... and is used up afterwards, even with the verifier restored.
    const replay = pkceClient(stack.key, new Map(copy));
    const used = await replay.client.auth.exchangeCodeForSession(code);
    assert.ok(used.error);
    assert.equal(used.data.session, null);
    assert.equal((await replay.client.auth.getSession()).data.session, null);
  }, () => removeUserByEmail(stack.admin, email, id));
});

test('R04: an expired link creates no session', { timeout: 150000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const previous = new Set((await messages()).map(m => m.ID));
    const own = pkceClient(stack.key);
    const sentAt = Date.now();
    assert.equal((await own.client.auth.resetPasswordForEmail(email, { redirectTo })).error, null);
    const link = await confirmationLink(email, previous);
    await delay(Math.max(0, otpExpirySeconds() * 1000 + 5000 - (Date.now() - sentAt)));
    const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 303);
    const target = new URL(response.headers.get('location')!);
    assert.equal(target.searchParams.get('code'), null);
    assert.equal(new URLSearchParams(target.hash.slice(1)).get('error_code'), 'otp_expired');
    assert.equal((await own.client.auth.getSession()).data.session, null);
  }, () => removeUserByEmail(stack.admin, email, id));
});
