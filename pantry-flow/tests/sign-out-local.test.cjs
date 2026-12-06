const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Package H1 / KAN-55: Cancel on the new-password screen and Sign Out on the active-session block end this device only.
// The fake client is stateful: getSession answers the session until signOut clears it (as auth-js removes it before the request).
function service(signOut, { keepSession = false } = {}) {
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  let stored = { access_token: 'fake-access', user: { id: 'u1' } };
  const supabase = { auth: {
    getSession: async () => ({ data: { session: stored }, error: null }),
    signOut: async options => { const answer = await signOut(options); if (!keepSession) stored = null; return answer; },
  } };
  return load('lib/password-recovery.ts', {
    'expo-linking': { createURL: path => path }, './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase },
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: supabase } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
}

test('signOutLocal asks for the local scope only, never the global one', async () => {
  const calls = [];
  await service(async options => { calls.push(options); return { error: null }; }).signOutLocal();
  assert.deepEqual(calls, [{ scope: 'local' }]);
});

test('signOutLocal throws when the session is still stored afterwards, so the screen can say so', async () => {
  await assert.rejects(service(async () => ({ error: new Error('offline') }), { keepSession: true }).signOutLocal());
});

test('signOutLocal resolves when the sign-out reports an error but the session is gone (auth-js removes it first)', async () => {
  await service(async () => ({ error: new Error('offline') })).signOutLocal();
});
