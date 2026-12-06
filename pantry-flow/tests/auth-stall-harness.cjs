const { createClient } = require('@supabase/supabase-js');
const { load, deferred } = require('./helpers.cjs');

// KAN-197: the REAL auth-js client with a Map as storage and a recording network; only those two are fakes. Fixed fake secrets only.
// `POST /auth/v1/token` (the refresh) waits on `refresh.answer`: resolve it with nothing (a rotated session, refresh token r2) or with
// a status number (an error answer). `refresh.entered` resolves when the request is on the wire, `refresh.done` after r2 is stored.
// `blockStorage`: every storage read waits on `storageRead` after the client's initialisation (`blockStorageNow()` starts it later).
// `hangLogout`: the logout never answers; `gateLogout`: it answers when `logoutGate` is released.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const STORAGE_KEY = 'sb-stall-auth-token';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function stallHarness({ expiresIn = 3600, blockStorage = false, hangLogout = false, gateLogout = false } = {}) {
  const timeouts = load('lib/auth-timeout.ts');
  const store = new Map();
  const calls = [];
  const refresh = { entered: deferred(), answer: deferred(), done: deferred() };
  const storageRead = deferred();
  const logoutEntered = deferred(), logoutGate = deferred();
  let blocked = false, failing = false;
  const expiresAt = Math.floor(Date.now() / 1000) + expiresIn;
  const jwt = exp => `${b64url({ alg: 'none' })}.${b64url({ sub: 'u1', session_id: 's1', exp })}.fake-signature`;
  const token = jwt(expiresAt);
  const rotatedToken = jwt(expiresAt + 3600); // a rotated session has a new access token (same session id), so the next pass needs no refresh
  const user = { id: 'u1', email: 'a@example.test', aud: 'authenticated' };
  const network = async (url, init = {}) => {
    const u = new URL(String(url));
    const call = `${init.method ?? 'GET'} ${u.pathname}`;
    calls.push(call);
    if (call === 'POST /auth/v1/token') {
      refresh.entered.resolve();
      const answer = await refresh.answer.promise;
      if (typeof answer === 'number') return json(answer, { error_code: 'unexpected_failure', msg: 'fake failure' });
      return json(200, { access_token: rotatedToken, refresh_token: 'r2', expires_in: 3600, expires_at: expiresAt + 3600, token_type: 'bearer', user });
    }
    if (u.pathname === '/auth/v1/logout') {
      logoutEntered.resolve();
      if (hangLogout) await new Promise(() => {});
      if (gateLogout) await logoutGate.promise;
      return json(403, { error_code: 'session_not_found' });
    }
    return json(500, {});
  };
  const client = createClient('https://stall.invalid', 'anon', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: STORAGE_KEY,
      storage: {
        getItem: async k => { if (failing) throw new Error("fake storage failure"); if (blocked) await storageRead.promise; return store.get(k) ?? null; },
        setItem: (k, v) => { store.set(k, v); if (JSON.parse(v).refresh_token === 'r2') setImmediate(refresh.done.resolve); },
        removeItem: k => { store.delete(k); },
      } },
    global: { fetch: network },
  });
  await client.auth.initialize(); // before any session is stored, so it starts no refresh
  store.set(STORAGE_KEY, JSON.stringify({ access_token: token, refresh_token: 'r1', expires_at: expiresAt, expires_in: expiresIn,
    token_type: 'bearer', user }));
  blocked = blockStorage;
  const markers = new Map();
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => markers.get(k) ?? null, setItem: async (k, v) => { markers.set(k, v); }, removeItem: async k => { markers.delete(k); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://stall.invalid', anonKey: 'anon' }) },
  });
  const session = load('lib/auth-session.ts', { './supabase': { supabase: client } });
  const fakeLifecycle = { ...lifecycle, rawLogout: async () => 'proven' };
  // The real recovery module on the same client: it gets this session module (loader rule: one instance, one handle).
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-session': session,
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': fakeLifecycle,
  });
  const blockStorageNow = () => { blocked = true; };
  const failStorageNow = () => { failing = true; };
  return { session, service, lifecycle: fakeLifecycle, client, token, timeouts, store, markers, calls, refresh, storageRead, logoutEntered, logoutGate, blockStorageNow, failStorageNow };
}

module.exports = { stallHarness, STORAGE_KEY };
