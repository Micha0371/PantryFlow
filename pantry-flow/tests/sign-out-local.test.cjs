const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Package H1 / KAN-55: Cancel on the new-password screen and Sign Out on the active-session block end this device only.
function service(signOut) {
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const supabase = { auth: { signOut } };
  return load('lib/password-recovery.ts', {
    'expo-linking': { createURL: path => path }, './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase },
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: supabase } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
}

test('signOutLocal asks for the local scope only, never the global one', async () => {
  const calls = [];
  await service(async options => { calls.push(options); return { error: null }; }).signOutLocal();
  assert.deepEqual(calls, [{ scope: 'local' }]);
});

test('signOutLocal throws when the sign-out reports an error, so the screen can say so', async () => {
  const failure = new Error('offline');
  await assert.rejects(service(async () => ({ error: failure })).signOutLocal(), failure);
});
