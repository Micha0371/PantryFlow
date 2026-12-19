import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer, type Server } from 'node:http';
import { createClient } from '@supabase/supabase-js';
import { localStack, localUrl, password, removeUserByEmail, runThenCleanup } from './local-stack';
import { confirmationLink, messages, openRecoveryVerification, openVerification, otpExpirySeconds } from './confirmation-mail';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { load } = require('../helpers.cjs');

// Package H1 / KAN-54: lib/password-recovery.ts against the local stack. The app code runs unchanged (compiled by the unit-test
// loader) with only the native boundaries stubbed: a real shared client (PKCE, in-memory storage) stands in for lib/supabase.
// Links and codes are read programmatically from Mailpit and are never printed or put into assertion messages.
const redirectTo = 'pantryflowtest://auth/reset';
type Recovery = {
  requestPasswordReset(email: string): Promise<'sent' | 'failed' | 'cooldown'>;
  exchangeRecoveryLink(params: Record<string, unknown>): Promise<string>;
  updateRecoveredPassword(password: string, options?: { backoffMs?: number[]; updateTimeoutMs?: number }): Promise<string>;
  resumeFinalSignOut(options?: { backoffMs?: number[] }): Promise<string | null>;
  resolveCredentialOp(options?: { backoffMs?: number[] }): Promise<{ phase: string; user_id: string; replacement_session_id?: string } | null>;
  reauthSignInStep(): Promise<'complete' | 'reauth_required' | 'retry' | 'wrong_account' | 'no_marker'>;
};

// The reset cooldown (KAN-196) is the one key a finished flow may leave: a time, nothing about the account.
const leftKeys = (markers: Map<string, string>) => [...markers.keys()].filter(k => k !== 'pf.auth.reset_cooldown_until');

// One "installation": a client with its own storage and its own copy of the app modules (own lock, own coalescing state).
// A restart is a new installation over the same `storage` and `markers` (TQ-1).
function installation(key: string, storage = new Map<string, string>(), url = localUrl, markers = new Map<string, string>()) {
  // `markers` is the AsyncStorage stand-in: the credential marker and the reset cooldown live here
  const client = createClient(url, key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: k => storage.get(k) ?? null, setItem: (k, value) => { storage.set(k, value); }, removeItem: k => { storage.delete(k); } } },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  });
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: (k: string) => Promise.resolve(markers.get(k) ?? null),
      setItem: (k: string, v: string) => { markers.set(k, v); return Promise.resolve(); },
      removeItem: (k: string) => { markers.delete(k); return Promise.resolve(); },
    },
    './supabase-config': { supabaseConfig: () => ({ url, anonKey: key }) },
  });
  // One session module (one stall handle) for the recovery module and the confirmation callback.
  const authSession = load('lib/auth-session.ts', { './supabase': { supabase: client } });
  const app: Recovery = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: (path: string) => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-session': authSession,
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
  // The confirmation callback on the same client and the same app lock (TQ-1: it competes with recovery cleanup).
  const confirm: { confirmEmail(params: Record<string, unknown>): Promise<void> } = load('lib/email-confirmation.ts', {
    'expo-linking': { createURL: (path: string) => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-session': authSession,
    './auth-lifecycle': lifecycle,
  });
  // KAN-181: the in-app change on the same client, session module and lifecycle as the recovery module.
  const change: { changePassword(current: string, next: string, options?: { backoffMs?: number[]; updateTimeoutMs?: number }): Promise<string> } = load('lib/password-change.ts', {
    './password-recovery': app,
    './auth-lifecycle': lifecycle,
    './auth-session': authSession,
    './supabase-config': { supabaseConfig: () => ({ url, anonKey: key }) },
  });
  return { storage, markers, client, app, lifecycle, confirm, change };
}

async function openRecovery(link: string): Promise<string> {
  const code = (await openRecoveryVerification(link)).searchParams.get('code');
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


// --- Package H1 / KAN-54 Task 3: password update and FinalSignOut against real Auth -------------------------------------------
// A test-only HTTP proxy in front of the local Auth URL (controller ruling H1-1) can drop a request before Auth, drop the answer
// after Auth committed, or answer in Auth's place. Both the shared client and the raw logout go through it. No app code changes.
type Action = 'forward' | 'drop-request' | 'drop-response' | { status: number; body?: unknown };
type Seen = { method: string; path: string };
async function faultProxy(rule: (request: Seen) => Action | Promise<Action>) {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
      const request = { method: req.method ?? 'GET', path: req.url ?? '/' };
      seen.push(request);
      try {
        const action = await rule(request);
        if (action === 'drop-request') { req.socket.destroy(); return; }
        if (typeof action === 'object') {
          res.writeHead(action.status, { 'Content-Type': 'application/json' });
          res.end(action.body === undefined ? undefined : JSON.stringify(action.body));
          return;
        }
        const headers: Record<string, string> = {};
        for (const name of ['apikey', 'authorization', 'content-type', 'x-supabase-api-version']) {
          const value = req.headers[name];
          if (typeof value === 'string') headers[name] = value;
        }
        const body = Buffer.concat(chunks);
        const upstream = await fetch(`${localUrl}${request.path}`, { method: request.method, headers, body: body.length ? body : undefined, signal: AbortSignal.timeout(20000) });
        if (action === 'drop-response') { await upstream.arrayBuffer(); req.socket.destroy(); return; }
        // The SDK reads the error code from the body only when the answer carries the API version header, so headers pass through.
        const passed: Record<string, string> = {};
        upstream.headers.forEach((value, name) => { if (!['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive'].includes(name)) passed[name] = value; });
        res.writeHead(upstream.status, passed);
        res.end(Buffer.from(await upstream.arrayBuffer()));
      } catch { req.socket.destroy(); }
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as { port: number };
  return { url: `http://127.0.0.1:${address.port}`, seen, close: () => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
const isUpdate = (r: Seen) => r.method === 'PUT' && r.path === '/auth/v1/user';
const isLogout = (r: Seen) => r.method === 'POST' && r.path === '/auth/v1/logout?scope=global';
const isRefresh = (r: Seen) => r.method === 'POST' && r.path.startsWith('/auth/v1/token?grant_type=refresh_token');

const newPassword = 'PF-brand-new-password-4172!';
const fastRetry = { backoffMs: [20], updateTimeoutMs: 8000 };

async function signedInUser(stack: ReturnType<typeof localStack>, email: string, url = localUrl) {
  const id = await createUser(stack, email);
  const own = installation(stack.key, new Map(), url);
  const login = await own.client.auth.signInWithPassword({ email, password });
  assert.equal(login.error, null);
  return { id, own };
}
// KAN-181: with require_current_password on, only a recovery (or OTP) session may update the password without the current one,
// so the recovery-update tests run on a real recovery session: reset mail, link, exchange (through `url` when a proxy is used).
async function recoverySessionUser(stack: ReturnType<typeof localStack>, email: string, url = localUrl) {
  const id = await createUser(stack, email);
  const own = installation(stack.key, new Map(), url);
  const code = await requestedRecoveryCode(own, email);
  assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
  return { id, own };
}
// Other devices: separate clients signed in directly; returns their refresh tokens.
async function otherSessions(stack: ReturnType<typeof localStack>, email: string, count: number) {
  const tokens: string[] = [];
  for (let i = 0; i < count; i++) {
    const { data, error } = await stack.client().auth.signInWithPassword({ email, password });
    assert.equal(error, null);
    tokens.push(data.session!.refresh_token);
  }
  return tokens;
}
async function refreshWorks(stack: ReturnType<typeof localStack>, refreshToken: string) {
  const { data, error } = await stack.client().auth.refreshSession({ refresh_token: refreshToken });
  return error === null && !!data.session;
}
async function signInWorks(stack: ReturnType<typeof localStack>, email: string, pw: string) {
  const { data, error } = await stack.client().auth.signInWithPassword({ email, password: pw });
  return error === null && !!data.session;
}
const dump = (...stores: Map<string, string>[]) => JSON.stringify(stores.map(store => [...store.entries()]));

test('R10: a lost 200 is unknown, then proven; the new password signs in and nothing is claimed', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(request => (isUpdate(request) ? 'drop-response' : 'forward'));
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await recoverySessionUser(stack, email, proxy.url);
    id = user.id;
    const others = await otherSessions(stack, email, 1);
    const result = await user.own.app.updateRecoveredPassword(newPassword, fastRetry);
    assert.equal(result, 'signed_out_unknown');
    assert.equal(proxy.seen.filter(isUpdate).length, 1, 'no automatic resend');
    assert.equal(proxy.seen.filter(isLogout).length, 1);
    assert.equal((await user.own.client.auth.getSession()).data.session, null);
    assert.deepEqual(leftKeys(user.own.markers), [], 'no credential marker (or any other key but the reset cooldown) is left');
    assert.equal(await signInWorks(stack, email, newPassword), true, 'the update did commit');
    assert.equal(await refreshWorks(stack, others[0]), false);
    assert.ok(!dump(user.own.storage, user.own.markers).includes(newPassword), 'no password in storage');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R10: a request dropped before Auth takes the same path; the previous password still works', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(request => (isUpdate(request) ? 'drop-request' : 'forward'));
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await recoverySessionUser(stack, email, proxy.url);
    id = user.id;
    assert.equal(await user.own.app.updateRecoveredPassword(newPassword, fastRetry), 'signed_out_unknown');
    assert.equal(await signInWorks(stack, email, newPassword), false);
    assert.equal(await signInWorks(stack, email, password), true);
    assert.deepEqual(leftKeys(user.own.markers), [], 'no credential marker (or any other key but the reset cooldown) is left');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R10b: same_password with the answer dropped is unknown, never changed; every session is ended', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(request => (isUpdate(request) ? 'drop-response' : 'forward'));
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await recoverySessionUser(stack, email, proxy.url);
    id = user.id;
    const others = await otherSessions(stack, email, 3);
    assert.equal(await user.own.app.updateRecoveredPassword(password, fastRetry), 'signed_out_unknown');
    for (const token of others) assert.equal(await refreshWorks(stack, token), false);
    assert.equal(await signInWorks(stack, email, password), true);
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R12: rejections keep every session and leave no marker', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await recoverySessionUser(stack, email, proxy.url);
    id = user.id;
    const others = await otherSessions(stack, email, 2);
    assert.equal(await user.own.app.updateRecoveredPassword('x'.repeat(14), fastRetry), 'rejected_weak_length');
    assert.equal(await user.own.app.updateRecoveredPassword('x'.repeat(73), fastRetry), 'rejected_too_long');
    assert.equal(await user.own.app.updateRecoveredPassword(password, fastRetry), 'rejected_same');
    assert.deepEqual(leftKeys(user.own.markers), [], 'no credential marker (or any other key but the reset cooldown) is left');
    assert.equal(proxy.seen.filter(isLogout).length, 0);
    for (const token of others) assert.equal(await refreshWorks(stack, token), true);
    assert.equal((await user.own.client.auth.refreshSession()).error, null);
    assert.equal(await signInWorks(stack, email, password), true);
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R11: in-app change keeps the current session and ends the others (provider fact)', { timeout: 60000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await signedInUser(stack, email);
    id = user.id;
    const others = await otherSessions(stack, email, 2);
    assert.equal((await user.own.client.auth.updateUser({ password: newPassword, current_password: password })).error, null);
    assert.equal((await user.own.client.auth.refreshSession()).error, null);
    for (const token of others) assert.equal(await refreshWorks(stack, token), false);
  }, () => removeUserByEmail(stack.admin, email, id));
});

// KAN-181 (spec 4.3): the local config requires the current password (hosted: On since 2026-12-06; secure password change stays Off).
const rawUpdate = (accessToken: string, key: string, body: unknown) => fetch(`${localUrl}/auth/v1/user`, {
  method: 'PUT', headers: { apikey: key, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
});
async function errorCode(response: Response) {
  const body = await response.json() as { error_code?: string; code?: string | number };
  return body.error_code ?? body.code;
}
// One refresh that keeps the rotated token: a rotated-out token is not reusable after the reuse interval.
async function refreshedToken(stack: ReturnType<typeof localStack>, refreshToken: string) {
  const { data, error } = await stack.client().auth.refreshSession({ refresh_token: refreshToken });
  return error === null && data.session ? data.session.refresh_token : null;
}

test('R13: with the current password required, a wrong one changes nothing; the right one changes it and ends the other sessions', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await signedInUser(stack, email);
    id = user.id;
    let others: (string | null)[] = await otherSessions(stack, email, 2);

    // Wrong current password: rejected, nothing changed.
    assert.equal(await user.own.change.changePassword('wrong-current-password-123', newPassword, fastRetry), 'rejected_current');
    assert.deepEqual(leftKeys(user.own.markers), [], 'no marker is left by a rejection');
    assert.equal(await signInWorks(stack, email, password), true, 'the old password still signs in');
    assert.equal(await signInWorks(stack, email, newPassword), false);
    others = await Promise.all(others.map(token => refreshedToken(stack, token!)));
    assert.ok(others.every(token => token !== null), 'the other sessions are untouched');
    assert.equal((await user.own.client.auth.refreshSession()).error, null);

    // No current password at all: Auth itself answers 400 current_password_required (the app always sends one).
    const access = (await user.own.client.auth.getSession()).data.session!.access_token;
    const missing = await rawUpdate(access, stack.key, { password: newPassword });
    assert.equal(missing.status, 400);
    assert.equal(await errorCode(missing), 'current_password_required');
    assert.equal(await signInWorks(stack, email, newPassword), false);

    // Correct current password and a valid new one: changed, this device stays, every other session ends.
    assert.equal(await user.own.change.changePassword(password, newPassword, fastRetry), 'changed');
    assert.deepEqual(leftKeys(user.own.markers), [], 'no marker is left after the change');
    assert.equal((await user.own.client.auth.refreshSession()).error, null, 'this device keeps its session');
    for (const token of others) assert.equal(await refreshWorks(stack, token!), false, 'every other session is ended');
    assert.equal(await signInWorks(stack, email, newPassword), true);
    assert.equal(await signInWorks(stack, email, password), false);
  }, () => removeUserByEmail(stack.admin, email, id));
});

test('R15: update_password_require_current_password: required for password sessions, also after a refresh; a recovery session is exempt', { timeout: 120000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const recoveryEmail = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined, recoveryId: string | undefined;
  await runThenCleanup(async () => {
    const user = await signedInUser(stack, email);
    id = user.id;
    // 1. A password session without the current password.
    const first = (await user.own.client.auth.getSession()).data.session!;
    const direct = await rawUpdate(first.access_token, stack.key, { password: newPassword });
    assert.equal(direct.status, 400);
    assert.equal(await errorCode(direct), 'current_password_required');
    // 2. The same session after a refresh.
    assert.equal((await user.own.client.auth.refreshSession()).error, null);
    const refreshed = (await user.own.client.auth.getSession()).data.session!;
    assert.notEqual(refreshed.access_token, first.access_token);
    const afterRefresh = await rawUpdate(refreshed.access_token, stack.key, { password: newPassword });
    assert.equal(afterRefresh.status, 400);
    assert.equal(await errorCode(afterRefresh), 'current_password_required');
    // 3. A session that only ever refreshed (another client, refresh token only), never via recovery or OTP.
    const sessionOnly = await stack.client().auth.refreshSession({ refresh_token: refreshed.refresh_token });
    assert.equal(sessionOnly.error, null);
    const claims = JSON.parse(Buffer.from(sessionOnly.data.session!.access_token.split('.')[1], 'base64url').toString()) as { amr?: { method: string }[] };
    assert.ok(!(claims.amr ?? []).some(entry => entry.method === 'recovery' || entry.method === 'otp'), 'no recovery or OTP in the session');
    const onlyRefreshed = await rawUpdate(sessionOnly.data.session!.access_token, stack.key, { password: newPassword });
    assert.equal(onlyRefreshed.status, 400);
    assert.equal(await errorCode(onlyRefreshed), 'current_password_required');
    assert.equal(await signInWorks(stack, email, password), true, 'nothing was changed');
    // 4. A recovery session: accepted without the current password.
    const recovery = await recoverySessionUser(stack, recoveryEmail);
    recoveryId = recovery.id;
    const token = (await recovery.own.client.auth.getSession()).data.session!.access_token;
    const accepted = await rawUpdate(token, stack.key, { password: newPassword });
    assert.equal(accepted.status, 200);
    assert.equal(await signInWorks(stack, recoveryEmail, newPassword), true);
  }, async () => { await removeUserByEmail(stack.admin, email, id); await removeUserByEmail(stack.admin, recoveryEmail, recoveryId); });
});

test('R11/R15b: a recovery reset ends every session, including a copy of the recovery session', { timeout: 120000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const previous = new Set((await messages()).map(m => m.ID));
    const own = installation(stack.key);
    assert.equal(await own.app.requestPasswordReset(email), 'sent');
    const code = await openRecovery(await confirmationLink(email, previous));
    assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
    const copy = (await own.client.auth.getSession()).data.session!;
    const others = await otherSessions(stack, email, 2);
    const rest = (accessToken: string, method: string, path: string, body?: unknown) => fetch(`${localUrl}${path}`, {
      method, headers: { apikey: stack.key, Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    // Before completion the copy is as capable as the app (the documented reset-capability residual).
    assert.equal((await rest(copy.access_token, 'GET', '/auth/v1/user')).status, 200);

    assert.equal(await own.app.updateRecoveredPassword(newPassword, fastRetry), 'signed_out_changed');
    assert.equal((await own.client.auth.getSession()).data.session, null);
    assert.deepEqual(leftKeys(own.markers), [], 'no credential marker (or any other key but the reset cooldown) is left');
    for (const token of [...others, copy.refresh_token]) assert.equal(await refreshWorks(stack, token), false);
    const read = await rest(copy.access_token, 'GET', '/auth/v1/user');
    assert.equal(read.status, 403);
    assert.equal(((await read.json()) as { error_code?: string }).error_code, 'session_not_found');
    assert.equal((await rest(copy.access_token, 'PUT', '/auth/v1/user', { password: `${newPassword}-copy` })).status, 403);
    // The window the spec documents: PostgREST still serves an issued JWT until exp.
    assert.equal((await rest(copy.access_token, 'GET', '/rest/v1/pantry_household_members?select=household_id')).status, 200);
    assert.equal(await signInWorks(stack, email, newPassword), true);
    assert.equal(await signInWorks(stack, email, `${newPassword}-copy`), false);
  }, () => removeUserByEmail(stack.admin, email, id));
});

// Runs updateRecoveredPassword with the logout answered per `logout(attempt)`; the update itself is forwarded unless `update` says otherwise.
async function logoutCase(logout: (attempt: number, markerPhase: string | undefined) => Action | Promise<Action>, prepare?: (own: ReturnType<typeof installation>) => void) {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let own: ReturnType<typeof installation> | undefined;
  let attempts = 0;
  const proxy = await faultProxy(request => {
    if (!isLogout(request)) return 'forward';
    const phase = own?.markers.get('pf.auth.credential_op');
    return logout(attempts++, phase ? JSON.parse(phase).phase : undefined);
  });
  let id: string | undefined;
  let result: { result: string; own: ReturnType<typeof installation>; proxy: typeof proxy; stack: typeof stack; email: string; refresh: string } | undefined;
  await runThenCleanup(async () => {
    const user = await recoverySessionUser(stack, email, proxy.url);
    id = user.id; own = user.own;
    prepare?.(own);
    const refresh = (await own.client.auth.getSession()).data.session!.refresh_token;
    result = { result: await own.app.updateRecoveredPassword(newPassword, fastRetry), own, proxy, stack, email, refresh };
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
  return result!;
}

test('R18: a 204 is proven and the session is really revoked', { timeout: 60000 }, async () => {
  const run = await logoutCase(() => 'forward');
  assert.equal(run.result, 'signed_out_changed');
  assert.equal(await refreshWorks(run.stack, run.refresh), false);
  assert.deepEqual(leftKeys(run.own.markers), [], 'no credential marker (or any other key but the reset cooldown) is left');
});

test('R18: an expired access token is refreshed and the logout is proven once, without a loop', { timeout: 60000 }, async () => {
  const forge = (own: ReturnType<typeof installation>) => {
    // Right after the update is saved (USER_UPDATED), the stored access token reads as expired while the refresh token stays valid.
    // The listener only touches storage: calling the SDK from a subscriber would deadlock on its lock.
    own.client.auth.onAuthStateChange(event => {
      if (event !== 'USER_UPDATED') return;
      const key = [...own.storage.keys()].find(k => k.endsWith('auth-token'))!; // a recovery session leaves a '...-auth-token-code-verifier' key beside the session
      const stored = JSON.parse(own.storage.get(key)!);
      const claims = JSON.parse(Buffer.from(stored.access_token.split('.')[1], 'base64url').toString());
      const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
      stored.access_token = [part({ alg: 'none' }), part({ session_id: claims.session_id, exp: 1000, amr: [] }), 'x'].join('.');
      stored.expires_at = Math.floor(Date.now() / 1000) + 3000;
      own.storage.set(key, JSON.stringify(stored));
    });
  };
  const run = await logoutCase(() => 'forward', forge);
  assert.equal(run.result, 'signed_out_changed');
  assert.equal(run.proxy.seen.filter(isRefresh).length, 1);
  assert.equal(run.proxy.seen.filter(isLogout).length, 1);
  assert.equal(await refreshWorks(run.stack, run.refresh), false);
});

test('R18: session_not_found is reauth_required, never "all signed out"; the SDK would have said ok', { timeout: 60000 }, async () => {
  const run = await logoutCase(() => ({ status: 403, body: { code: 403, error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' } }));
  assert.equal(run.result, 'reauth_required');
  assert.equal(JSON.parse(run.own.markers.get('pf.auth.credential_op')!).phase, 'reauth_required');
  assert.equal((await run.own.client.auth.getSession()).data.session, null);
  assert.equal(run.proxy.seen.filter(isLogout).length, 1);

  // Evidence: against a really revoked session the SDK reports success while the raw logout says the session is gone.
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    const user = await signedInUser(stack, email);
    id = user.id;
    const accessToken = (await user.own.client.auth.getSession()).data.session!.access_token;
    assert.equal((await stack.client().auth.signInWithPassword({ email, password })).error, null);
    const other = installation(stack.key);
    assert.equal((await other.client.auth.signInWithPassword({ email, password })).error, null);
    assert.equal((await other.client.auth.signOut({ scope: 'global' })).error, null); // revokes every session, including the first
    assert.equal(await user.own.lifecycle.rawLogout('global', accessToken), 'session_gone');
    assert.equal((await user.own.client.auth.signOut({ scope: 'global' })).error, null, 'the SDK reports success for a session the server no longer has');
  }, () => removeUserByEmail(stack.admin, email, id));
});

test('R18: other 403 codes, 5xx and network failures stay pending and retry until proven', { timeout: 60000 }, async () => {
  const phases: (string | undefined)[] = [];
  const run = await logoutCase((attempt, phase) => {
    phases.push(phase);
    if (attempt === 0) return { status: 403, body: { code: 403, error_code: 'user_banned', msg: 'banned' } };
    if (attempt === 1) return { status: 503, body: { msg: 'unavailable' } };
    if (attempt === 2) return 'drop-request';
    if (attempt === 3) return { status: 401, body: { msg: 'unauthorized' } };
    return 'forward';
  });
  assert.equal(run.result, 'signed_out_changed');
  assert.equal(run.proxy.seen.filter(isLogout).length, 5);
  assert.deepEqual(phases, new Array(5).fill('signout_pending'));
  assert.equal(await refreshWorks(run.stack, run.refresh), false);
});

// --- Package H1 / KAN-54 Task 4: R20, the re-authentication path against real Auth ----------------------------------------------
const isOthers = (r: Seen) => r.method === 'POST' && r.path === '/auth/v1/logout?scope=others';
const isLocal = (r: Seen) => r.method === 'POST' && r.path === '/auth/v1/logout?scope=local';

// Account A with this device's session A1 and another device's session A2. Only A1 is revoked (admin local sign-out); the restart rule for
// signout_pending then finds A1 gone and leaves the marker in reauth_required.
async function reauthSetup(stack: ReturnType<typeof localStack>, email: string, proxyUrl: string) {
  const user = await signedInUser(stack, email, proxyUrl);
  const [a2] = await otherSessions(stack, email, 1);
  const a1 = (await user.own.client.auth.getSession()).data.session!;
  const sessionId = JSON.parse(Buffer.from(a1.access_token.split('.')[1], 'base64url').toString()).session_id as string;
  assert.equal((await stack.admin.auth.admin.signOut(a1.access_token, 'local')).error, null);
  await user.own.lifecycle.writeCredentialOp({ user_id: user.id, session_id: sessionId, email, flow: 'recovery', phase: 'signout_pending', reason: 'unknown' });
  const left = await user.own.app.resolveCredentialOp(fastRetry);
  assert.equal(left?.phase, 'reauth_required');
  assert.equal(left?.user_id, user.id);
  assert.equal((await user.own.client.auth.getSession()).data.session, null);
  return { ...user, a2, email };
}
const markerOf = (own: ReturnType<typeof installation>) => { const raw = own.markers.get('pf.auth.credential_op'); return raw ? JSON.parse(raw) : null; };

test('R20 case 1: A1 revoked only; A2 still refreshes; a same-account sign-in and a scope=others 204 end A2', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  let id: string | undefined;
  await runThenCleanup(async () => {
    const a = await reauthSetup(stack, email, proxy.url);
    id = a.id;
    assert.equal(await refreshWorks(stack, a.a2), true, 'A2 is not reported revoked');
    const a2 = (await stack.client().auth.signInWithPassword({ email, password })).data.session!; // a fresh other device (the refresh above rotated A2)
    assert.equal((await a.own.client.auth.signInWithPassword({ email, password })).error, null);
    assert.equal(await a.own.app.reauthSignInStep(), 'complete');
    assert.equal(proxy.seen.filter(isOthers).length, 1);
    assert.equal(markerOf(a.own), null);
    assert.equal(await refreshWorks(stack, a2.refresh_token), false, 'the other session is really ended');
    assert.notEqual((await a.own.client.auth.getSession()).data.session, null, 'the user stays signed in');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R20 case 2: the wrong account B is ended, A keeps the marker, no others-logout is sent and A2 stays unresolved', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const other = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  let id: string | undefined, otherId: string | undefined;
  await runThenCleanup(async () => {
    const a = await reauthSetup(stack, email, proxy.url);
    id = a.id;
    otherId = await createUser(stack, other);
    const login = await a.own.client.auth.signInWithPassword({ email: other, password });
    assert.equal(login.error, null);
    const bRefresh = login.data.session!.refresh_token;
    assert.equal(await a.own.app.reauthSignInStep(), 'wrong_account');
    assert.equal(proxy.seen.filter(isOthers).length, 0, 'B never becomes cleanup authority');
    assert.equal(proxy.seen.filter(isLocal).length >= 1, true);
    assert.equal(markerOf(a.own).phase, 'reauth_required');
    assert.equal(markerOf(a.own).user_id, a.id);
    assert.equal((await a.own.client.auth.getSession()).data.session, null);
    assert.equal(await refreshWorks(stack, bRefresh), false, 'the new session of B is ended on the server');
    assert.equal(await refreshWorks(stack, a.a2), true, 'A2 is explicitly unresolved, not ended');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); await removeUserByEmail(stack.admin, other, otherId); });
});

test('R20 case 3: the replacement session lost before the 204 asks for another same-account sign-in, once, with the marker kept', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  // The replacement is revoked at the moment the cleanup request would go out.
  let revoke: (() => Promise<void>) | null = null;
  const proxy = await faultProxy(async (request): Promise<Action> => { if (isOthers(request) && revoke) { await revoke(); revoke = null; } return 'forward'; });
  let id: string | undefined;
  await runThenCleanup(async () => {
    const a = await reauthSetup(stack, email, proxy.url);
    id = a.id;
    assert.equal((await a.own.client.auth.signInWithPassword({ email, password })).error, null);
    const replacement = (await a.own.client.auth.getSession()).data.session!;
    revoke = async () => { assert.equal((await stack.admin.auth.admin.signOut(replacement.access_token, 'local')).error, null); };
    assert.equal(await a.own.app.reauthSignInStep(), 'reauth_required');
    assert.equal(proxy.seen.filter(isOthers).length, 1, 'no endless retry');
    assert.equal(markerOf(a.own).phase, 'reauth_required');
    assert.equal(markerOf(a.own).replacement_session_id, undefined);
    assert.equal(await refreshWorks(stack, a.a2), true, 'A2 is still unresolved');
    // A restart asks for the same sign-in again and sends nothing.
    assert.equal((await a.own.app.resolveCredentialOp(fastRetry))?.phase, 'reauth_required');
    assert.equal(proxy.seen.filter(isOthers).length, 1);
    const a2 = (await stack.client().auth.signInWithPassword({ email, password })).data.session!;
    assert.equal((await a.own.client.auth.signInWithPassword({ email, password })).error, null);
    assert.equal(await a.own.app.reauthSignInStep(), 'complete');
    assert.equal(markerOf(a.own), null);
    assert.equal(await refreshWorks(stack, a2.refresh_token), false);
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

// Final review B (controller ruling H1-12, owner 2026-12-03): a reset link opened in ReauthRequired with no session on the device. The
// exchange runs through the real lib (inside the app lock) and a recovery session of the marker's account runs the reauth cleanup.
async function requestedRecoveryCode(own: ReturnType<typeof installation>, email: string) {
  const previous = new Set((await messages()).map(m => m.ID));
  assert.equal(await own.app.requestPasswordReset(email), 'sent');
  return openRecovery(await confirmationLink(email, previous));
}

test('R20 + link, same account: the exchange runs, the recovery session ends the other session with a 204 and clears the marker', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  let id: string | undefined;
  await runThenCleanup(async () => {
    const a = await reauthSetup(stack, email, proxy.url);
    id = a.id;
    assert.equal(markerOf(a.own).phase, 'reauth_required');
    const code = await requestedRecoveryCode(a.own, email);
    // KAN-196 F1: the foreground resolve before the link opens (the app comes back from the mail app) must keep the PKCE verifier.
    assert.equal((await a.own.app.resolveCredentialOp(fastRetry))?.phase, 'reauth_required');
    const a2 = (await stack.client().auth.signInWithPassword({ email, password })).data.session!; // another device, signed in before the link opens
    assert.equal(await a.own.app.exchangeRecoveryLink({ code }), 'recovery');
    assert.equal(proxy.seen.filter(isOthers).length, 1, 'one raw scope=others, sent by the recovery session');
    assert.equal(markerOf(a.own), null, 'only the 204 cleared the marker');
    assert.equal(await refreshWorks(stack, a2.refresh_token), false, 'the other device can no longer refresh');
    assert.equal(await refreshWorks(stack, a.a2), false, 'the session left over from before the loss is revoked server side too');
    assert.notEqual((await a.own.client.auth.getSession()).data.session, null, 'the recovery session stays for RecoveryPending');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); });
});

test('R20 + link, another account: the recovery session of B is ended like a wrong-account sign-in and the marker stays', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const other = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  let id: string | undefined, otherId: string | undefined;
  await runThenCleanup(async () => {
    const a = await reauthSetup(stack, email, proxy.url);
    id = a.id;
    otherId = await createUser(stack, other);
    const code = await requestedRecoveryCode(a.own, other);
    assert.equal(await a.own.app.exchangeRecoveryLink({ code }), 'wrong_account');
    assert.equal(proxy.seen.filter(isOthers).length, 0, 'B never becomes cleanup authority');
    assert.equal(proxy.seen.filter(isLocal).length >= 1, true);
    assert.equal(markerOf(a.own).phase, 'reauth_required');
    assert.equal(markerOf(a.own).user_id, a.id);
    assert.equal((await a.own.client.auth.getSession()).data.session, null);
    assert.equal(await refreshWorks(stack, a.a2), true, 'A2 is explicitly unresolved, not ended');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, email, id); await removeUserByEmail(stack.admin, other, otherId); });
});

// FV-A3 (spec 3.4, owner accepted 2026-12-03): the app requests link A, later link B on the same installation, then the user opens A.
// Observed on local Auth v2.198.0: a second ACCEPTED request replaces the account's recovery token, so A's verify redirects to the reset
// route with an otp_expired fragment and no code, and the app classifies the code-less link 'invalid' (reset_link_expired). A is opened
// within its otp_expiry, so this is the replacement, not time. A request inside the send rate limit answers 429 and sends no mail;
// B is therefore retried until it is accepted. Links and codes are never part of an assertion message.
test('FV-A3: after a second accepted request the older link redirects with otp_expired and no code, and is classified invalid', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const own = installation(stack.key);
    const before = new Set((await messages()).map(m => m.ID));
    assert.equal(await own.app.requestPasswordReset(email), 'sent');
    const started = Date.now();
    const linkA = await confirmationLink(email, before);
    const afterA = new Set((await messages()).map(m => m.ID));
    let accepted = false;
    for (let attempt = 0; attempt < 10 && !accepted; attempt++) {
      const raw = await own.client.auth.resetPasswordForEmail(email, { redirectTo });
      if (raw.error) { assert.equal(raw.error.status, 429); await delay(2000); } else accepted = true;
    }
    assert.ok(accepted, 'request B was accepted after the send rate limit');
    await confirmationLink(email, afterA); // mail B arrived
    assert.ok(Date.now() - started < otpExpirySeconds() * 1000 - 10000, 'A is opened well inside its own expiry');
    const target = await openRecoveryVerification(linkA);
    assert.equal(target.searchParams.get('code'), null, 'the older link redirects without a code');
    assert.equal(new URLSearchParams(target.hash.slice(1)).get('error_code'), 'otp_expired');
    assert.equal(await own.app.exchangeRecoveryLink(Object.fromEntries(target.searchParams)), 'invalid');
    assert.equal((await own.client.auth.getSession()).data.session, null);
  }, () => removeUserByEmail(stack.admin, email, id));
});

// Test-quality review TQ-1 (2026-12-04): the unit fixtures do not model every SDK side effect (a local sign-out removing PKCE
// verifiers, a 429 removing the shared verifier key, a logout with whatever session is stored). These contract tests run the app
// modules over the real auth-js client and local Auth, for the interactions that produced the KAN-196 and red-team RT-1 defects.
const sessionIdOf = (accessToken: string) => JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()).session_id as string;
const isPkceExchange = (r: Seen) => r.method === 'POST' && r.path.startsWith('/auth/v1/token?grant_type=pkce');

test('TQ-1: accepted request, restart, refused resend and a foreground resolve; the first link still exchanges', { timeout: 90000 }, async () => {
  const stack = localStack();
  const email = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    id = await createUser(stack, email);
    const storage = new Map<string, string>();
    const markers = new Map<string, string>();
    const before = new Set((await messages()).map(m => m.ID));
    assert.equal(await installation(stack.key, storage, localUrl, markers).app.requestPasswordReset(email), 'sent');
    const link = await confirmationLink(email, before);
    const afterFirst = new Set((await messages()).map(m => m.ID));
    const restarted = installation(stack.key, storage, localUrl, markers);
    assert.equal(await restarted.app.resolveCredentialOp(fastRetry), null, 'no marker: the foreground resolve does nothing');
    assert.equal(await restarted.app.requestPasswordReset(email), 'cooldown', 'the cooldown outlives the restart');
    assert.equal(await mailFor(email, afterFirst, 3000), false, 'nothing was sent inside the cooldown');
    assert.equal(await restarted.app.exchangeRecoveryLink({ code: await openRecovery(link) }), 'recovery');
  }, () => removeUserByEmail(stack.admin, email, id));
});

test('TQ-1: account A\'s marker beside account B\'s session sends no logout with B\'s session and keeps A unresolved', { timeout: 90000 }, async () => {
  const stack = localStack();
  const emailA = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const emailB = `pf.test.other.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(() => 'forward');
  const ids: (string | undefined)[] = [];
  await runThenCleanup(async () => {
    ids.push(await createUser(stack, emailA), await createUser(stack, emailB));
    const a = (await stack.client().auth.signInWithPassword({ email: emailA, password })).data.session!;
    const bElsewhere = (await stack.client().auth.signInWithPassword({ email: emailB, password })).data.session!;
    const own = installation(stack.key, new Map(), proxy.url);
    assert.equal((await own.client.auth.signInWithPassword({ email: emailB, password })).error, null);
    await own.lifecycle.writeCredentialOp({ user_id: ids[0]!, session_id: sessionIdOf(a.access_token), email: emailA, flow: 'recovery', phase: 'signout_pending', reason: 'changed' });
    assert.equal(await own.app.resumeFinalSignOut(fastRetry), 'reauth_required');
    assert.equal(proxy.seen.filter(isLogout).length, 0, 'no global logout with a session the marker does not name');
    assert.equal(markerOf(own).phase, 'reauth_required');
    assert.equal(markerOf(own).user_id, ids[0]);
    assert.equal((await own.client.auth.getSession()).data.session, null, 'B\'s session is removed from this device');
    assert.equal(await refreshWorks(stack, bElsewhere.refresh_token), true, 'B\'s other device is untouched');
    assert.equal(await refreshWorks(stack, a.refresh_token), true, 'A\'s revocation is unresolved, not claimed');
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, emailA, ids[0]); await removeUserByEmail(stack.admin, emailB, ids[1]); });
});

// A signup confirmation code for `email`, with its PKCE verifier moved into `own`'s storage as if `own` had signed up.
async function signupCodeFor(stack: ReturnType<typeof localStack>, own: ReturnType<typeof installation>, email: string) {
  const store = new Map<string, string>();
  const signer = createClient(localUrl, stack.key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: k => store.get(k) ?? null, setItem: (k, value) => { store.set(k, value); }, removeItem: k => { store.delete(k); } } },
  });
  const previous = new Set((await messages()).map(m => m.ID));
  const signup = await signer.auth.signUp({ email, password, options: { emailRedirectTo: 'pantryflowtest://auth/callback' } });
  assert.equal(signup.error, null);
  // auth-js 2.119.0 also keeps per-flow slots; an exchange without a flow id (the app's) reads only the legacy key.
  const storageKeyOf = (c: unknown) => (c as { auth: { storageKey: string } }).auth.storageKey;
  const verifier = store.get(`${storageKeyOf(signer)}-code-verifier`);
  assert.ok(verifier, 'the signup stored its legacy verifier');
  own.storage.set(`${storageKeyOf(own.client)}-code-verifier`, verifier);
  const location = await openVerification(await confirmationLink(email, previous));
  const code = location.searchParams.get('code');
  assert.ok(code, 'the confirmation redirect carries a code');
  return { code, id: signup.data.user!.id };
}

// Provider fact pinned here (auth-js 2.119.0): the cleanup's local sign-out removes every PKCE verifier, so a confirmation that waited
// for the lock cannot exchange afterwards; it fails on the device, sends nothing and signs nobody in. The link can be sent again.
test('TQ-1: a confirmation that arrives during recovery cleanup waits for the lock and never exchanges beside the cleanup', { timeout: 120000 }, async () => {
  const stack = localStack();
  const emailA = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const emailC = `pf.test.signup.${randomUUID().slice(0, 8)}@example.com`;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const proxy = await faultProxy(async (request): Promise<Action> => { if (isLogout(request)) await gate; return 'forward'; });
  const ids: (string | undefined)[] = [];
  await runThenCleanup(async () => {
    ids.push(await createUser(stack, emailA));
    const own = installation(stack.key, new Map(), proxy.url);
    assert.equal(await own.app.requestPasswordReset(emailA), 'sent');
    const code = await openRecovery(await confirmationLink(emailA, new Set()));
    assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
    const recovery = (await own.client.auth.getSession()).data.session!;
    const signup = await signupCodeFor(stack, own, emailC);
    ids.push(signup.id);
    const from = proxy.seen.length; // A's own recovery exchange went through the proxy too
    const since = () => proxy.seen.slice(from);
    const update = own.app.updateRecoveredPassword(newPassword, fastRetry);
    for (let i = 0; i < 200 && !proxy.seen.some(isLogout); i++) await delay(25);
    assert.ok(proxy.seen.some(isLogout), 'the cleanup reached its global logout');
    const confirming = own.confirm.confirmEmail({ code: signup.code });
    await delay(500);
    assert.equal(since().filter(isPkceExchange).length, 0, 'no confirmation exchange while the cleanup holds the lock');
    release();
    assert.equal(await update, 'signed_out_changed');
    await assert.rejects(confirming, (error: { name?: string }) => error.name === 'AuthPKCECodeVerifierMissingError');
    assert.equal(since().filter(isPkceExchange).length, 0, 'the waiting confirmation never reached Auth');
    assert.equal(markerOf(own), null);
    assert.equal((await own.client.auth.getSession()).data.session, null, 'nobody is signed in on this device');
    assert.equal(await refreshWorks(stack, recovery.refresh_token), false, 'A\'s recovery session is revoked');
  }, async () => { release(); await proxy.close(); await removeUserByEmail(stack.admin, emailA, ids[0]); await removeUserByEmail(stack.admin, emailC, ids[1]); });
});

test('TQ-1: a confirmation after a cleanup that ended in ReauthRequired exchanges nothing', { timeout: 120000 }, async () => {
  const stack = localStack();
  const emailA = `pf.test.reset.${randomUUID().slice(0, 8)}@example.com`;
  const emailC = `pf.test.signup.${randomUUID().slice(0, 8)}@example.com`;
  const proxy = await faultProxy(request => (isLogout(request) ? { status: 403, body: { code: 403, error_code: 'session_not_found', msg: 'Session not found' } } : 'forward'));
  const ids: (string | undefined)[] = [];
  await runThenCleanup(async () => {
    ids.push(await createUser(stack, emailA));
    const own = installation(stack.key, new Map(), proxy.url);
    assert.equal(await own.app.requestPasswordReset(emailA), 'sent');
    const code = await openRecovery(await confirmationLink(emailA, new Set()));
    assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
    const signup = await signupCodeFor(stack, own, emailC);
    ids.push(signup.id);
    const from = proxy.seen.length; // A's own recovery exchange went through the proxy too
    const update = own.app.updateRecoveredPassword(newPassword, fastRetry);
    for (let i = 0; i < 200 && !own.markers.has('pf.auth.credential_op'); i++) await delay(10);
    assert.ok(own.markers.has('pf.auth.credential_op'), 'the update wrote its marker');
    const confirming = own.confirm.confirmEmail({ code: signup.code });
    assert.equal(await update, 'reauth_required');
    await assert.rejects(confirming, /credential operation/i);
    assert.equal(proxy.seen.slice(from).filter(isPkceExchange).length, 0, 'no confirmation exchange beside an unresolved marker');
    assert.equal(markerOf(own).phase, 'reauth_required');
    assert.equal((await own.client.auth.getSession()).data.session, null);
  }, async () => { await proxy.close(); await removeUserByEmail(stack.admin, emailA, ids[0]); await removeUserByEmail(stack.admin, emailC, ids[1]); });
});
