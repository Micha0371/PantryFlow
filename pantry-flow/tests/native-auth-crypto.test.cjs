// KAN-286 (TEST-13): the PKCE guard. Sign-up, the confirmation link and the recovery link refuse to start a PKCE flow without secure
// randomness, a SHA-256 digest and TextEncoder; every other test stubs this guard away.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { assertSecurePkce } = load('lib/native-auth-crypto.ts', {
  'react-native': { Platform: { OS: 'android' } },
  'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA-256' }, digest: async () => new ArrayBuffer(32), getRandomValues: array => array },
});

// Replaces a global for one call and restores the original descriptor, so no other test sees the change.
function withGlobal(name, value, run) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  try { return run(); } finally {
    if (original) Object.defineProperty(globalThis, name, original); else delete globalThis[name];
  }
}
const refused = error => error instanceof Error && error.message === 'Secure email confirmation is unavailable';
const randomOnly = { getRandomValues: array => array };
const full = { getRandomValues: array => array, subtle: { digest: async () => new ArrayBuffer(32) } };

test('with secure randomness, a SHA-256 digest and TextEncoder the guard lets PKCE start', () => {
  withGlobal('crypto', full, () => assert.doesNotThrow(() => assertSecurePkce()));
});

test('without crypto, without getRandomValues or without subtle.digest the guard refuses', () => {
  for (const [name, crypto] of [['no crypto', undefined], ['no getRandomValues', { subtle: full.subtle }], ['no subtle.digest', randomOnly],
    ['subtle without digest', { ...randomOnly, subtle: {} }]]) {
    withGlobal('crypto', crypto, () => assert.throws(() => assertSecurePkce(), refused, name));
  }
});

test('without TextEncoder the guard refuses even with full crypto', () => {
  withGlobal('crypto', full, () => withGlobal('TextEncoder', undefined, () => assert.throws(() => assertSecurePkce(), refused)));
});
