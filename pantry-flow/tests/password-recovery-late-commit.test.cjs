const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { load, deferred } = require('./helpers.cjs');

// Final review finding A: a PUT /user answer that arrives after the update timeout must not restore the revoked recovery session.
// The REAL auth-js client runs here (it saves the session from a late answer unless the request itself was aborted); only the
// network and the storage are fakes. Fixed fake secrets only.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 3600;
const accessToken = `${b64url({ alg: 'none' })}.${b64url({ sub: 'u1', session_id: 's1', exp, amr: [{ method: 'recovery' }] })}.fake-signature`;
const STORAGE_KEY = 'sb-late-auth-token';

function harness() {
  const { withRequestTimeouts } = load('lib/auth-timeout.ts');
  const store = new Map();
  store.set(STORAGE_KEY, JSON.stringify({ access_token: accessToken, refresh_token: 'fake-refresh', expires_at: exp, expires_in: 3600,
    token_type: 'bearer', user: { id: 'u1', email: 'a@example.test', aud: 'authenticated' } }));
  const answer = deferred();
  const calls = [];
  // Like the platform's fetch, an aborted request rejects; an unaborted one answers whenever the test releases it.
  const network = async (url, init = {}) => {
    const u = String(url);
    calls.push(`${init.method ?? 'GET'} ${new URL(u).pathname}`);
    if (u.includes('/auth/v1/user') && init.method === 'PUT') {
      await new Promise((resolve, reject) => {
        answer.promise.then(resolve);
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
      return new Response(JSON.stringify({ id: 'u1', email: 'a@example.test', aud: 'authenticated' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/auth/v1/logout')) return new Response(JSON.stringify({ error_code: 'session_not_found' }), { status: 403, headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('http://late.invalid', 'anon', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: STORAGE_KEY,
      storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } } },
    global: { fetch: withRequestTimeouts(network, { updateMs: 50 }) },
  });
  const markers = new Map();
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => markers.get(k) ?? null, setItem: async (k, v) => { markers.set(k, v); }, removeItem: async k => { markers.delete(k); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'http://late.invalid', anonKey: 'anon' }) },
  });
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': { ...lifecycle, rawLogout: async () => 'proven' },
  });
  return { client, service, answer, calls, markers };
}

test('a PUT /user answer that arrives after the timeout does not bring the revoked recovery session back', async () => {
  const h = harness();
  assert.ok((await h.client.auth.getSession()).data.session, 'the recovery session is stored before the update');
  const result = await h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 50 });
  assert.equal(result, 'signed_out_unknown');
  assert.equal((await h.client.auth.getSession()).data.session, null, 'the FinalSignOut removed the session');
  h.answer.resolve(); // the server answers late
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await h.client.auth.getSession()).data.session, null, 'the late 200 must not save the session again');
  assert.equal(h.markers.size, 0);
});

test('the update request is aborted at the timeout, other auth routes are not', () => {
  const { withRequestTimeouts } = load('lib/auth-timeout.ts');
  const seen = [];
  const timed = withRequestTimeouts(async (url, init) => { seen.push([String(url), init?.signal ?? null]); return new Response('{}'); }, { updateMs: 50 });
  return Promise.all([
    timed('http://x.invalid/auth/v1/user', { method: 'PUT' }),
    timed('http://x.invalid/auth/v1/user', { method: 'GET' }),
    timed('http://x.invalid/auth/v1/token?grant_type=refresh_token', { method: 'POST' }),
  ]).then(() => {
    assert.ok(seen[0][1], 'PUT /user carries an abort signal');
    assert.equal(seen[1][1], null, 'GET /user is untouched');
    assert.equal(seen[2][1], null, 'the refresh stays excluded');
  });
});
