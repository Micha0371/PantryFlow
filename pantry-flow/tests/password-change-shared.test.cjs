const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { load } = require('./helpers.cjs');
const { stallHarness, STORAGE_KEY } = require('./auth-stall-harness.cjs');

// KAN-181 Task 1: the shared machinery the change-password flow reuses. A stored `change` marker is finished by resumeFinalSignOut like a
// recovery marker, and boundedUpdate takes any user attributes. The REAL auth-js client runs; only the network and the storage are fakes.
// Fixed fake values only.
const MARKER_KEY = 'pf.auth.credential_op';
const fast = { backoffMs: [1] };
const TIMEOUT = { timeout: 10000 };
const marker = h => (h.markers.has(MARKER_KEY) ? JSON.parse(h.markers.get(MARKER_KEY)) : null);
const setChangeMarker = (h, extra = {}) => h.markers.set(MARKER_KEY, JSON.stringify({ user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'change',
  phase: 'signout_pending', reason: 'changed', ...extra }));

test('resumeFinalSignOut: a change marker in dispatching is an unknown outcome and ends signed_out_unknown', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 3600 });
  setChangeMarker(h, { phase: 'dispatching', reason: undefined });
  assert.equal(await h.service.resumeFinalSignOut(fast), 'signed_out_unknown');
  assert.equal(marker(h), null, 'the marker is cleared');
  assert.equal(h.store.has(STORAGE_KEY), false, 'the session is removed');
});

test('resumeFinalSignOut: a change marker in signout_pending resumes', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 3600 });
  setChangeMarker(h, { phase: 'signout_pending', reason: 'unknown' });
  assert.equal(await h.service.resumeFinalSignOut(fast), 'signed_out_unknown');
  assert.equal(marker(h), null);
  assert.equal(h.store.has(STORAGE_KEY), false);
});

test('resumeFinalSignOut: a change marker in revoked finishes the cleanup', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 3600 });
  setChangeMarker(h, { phase: 'revoked', reason: 'changed' });
  assert.equal(await h.service.resumeFinalSignOut(fast), 'signed_out_changed');
  assert.equal(marker(h), null);
  assert.equal(h.store.has(STORAGE_KEY), false);
});

test('resumeFinalSignOut: a change marker in another phase is not a FinalSignOut', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 3600 });
  setChangeMarker(h, { phase: 'reauth_required', reason: 'unknown' });
  assert.equal(await h.service.resumeFinalSignOut(fast), null);
  assert.equal(marker(h).phase, 'reauth_required');
});

function updateFixture() {
  const timeouts = load('lib/auth-timeout.ts');
  const store = new Map();
  const puts = [];
  const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: 'u1', email: 'a@example.test', aud: 'authenticated' };
  const access = `${b64url({ alg: 'none' })}.${b64url({ sub: 'u1', session_id: 's1', exp })}.fake-signature`;
  const network = async (url, init = {}) => {
    puts.push({ method: init.method ?? 'GET', path: new URL(String(url)).pathname, body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify(user), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('https://change.invalid', 'anon', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: STORAGE_KEY,
      storage: { getItem: async k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } } },
    global: { fetch: timeouts.withRequestTimeouts(network, { updateMs: 1000 }) },
  });
  store.set(STORAGE_KEY, JSON.stringify({ access_token: access, refresh_token: 'r1', expires_at: exp, expires_in: 3600, token_type: 'bearer', user }));
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-timeout': timeouts,
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: client } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
  });
  return { service, client, puts };
}

test('boundedUpdate sends both fields inside the send window and closes it afterwards', TIMEOUT, async () => {
  const f = updateFixture();
  const result = await f.service.boundedUpdate({ password: 'Fake-New-Password-1!', current_password: 'Fake-Old-Password-1!' }, 1000);
  assert.equal(result.error, null);
  const sent = f.puts.filter(c => c.method === 'PUT' && c.path === '/auth/v1/user');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.password, 'Fake-New-Password-1!');
  assert.equal(sent[0].body.current_password, 'Fake-Old-Password-1!');
  const before = f.puts.length;
  const later = await f.client.auth.updateUser({ password: 'Fake-Other-Password-1!' });
  assert.ok(later.error, 'a later PUT is refused');
  assert.equal(f.puts.length, before, 'the refused PUT never reaches the network');
});
