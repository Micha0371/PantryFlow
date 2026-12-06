const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { load, deferred } = require('./helpers.cjs');

function fixture() {
  const exchange = deferred();
  const perCode = new Map();
  const sent = deferred();
  const calls = { exchange: [], resend: [] };
  let session = null;
  let sessionError = null;
  // The real app auth lock and marker (lib/auth-lifecycle.ts) over an in-memory AsyncStorage (red-team RT-1).
  const storage = new Map();
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => (storage.has(k) ? storage.get(k) : null), setItem: async (k, v) => { storage.set(k, v); }, removeItem: async k => { storage.delete(k); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const supabase = { auth: {
      // As in supabase-js, a failed read returns the error and no session.
      getSession: async () => (sessionError ? { data: { session: null }, error: sessionError } : { data: { session }, error: null }),
      // As in supabase-js, a successful exchange stores its session and replaces the current one.
      exchangeCodeForSession: code => {
        calls.exchange.push(code);
        const own = perCode.get(code);
        return (own ? own.promise : exchange.promise).then(result => { if (result.data?.session) session = result.data.session; return result; });
      },
      resend: request => { calls.resend.push(request); return sent.promise; },
  } };
  const service = load('lib/email-confirmation.ts', {
    './auth-lifecycle': lifecycle,
    'expo-linking': { createURL: path => `pantryflow://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './email-shape': load('lib/email-shape.ts'),
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase } }),
    './supabase': { supabase },
  });
  return {
    service, calls, exchange, sent, lifecycle,
    // Own controllable exchange for one code; a code never asked for here falls back to the shared `exchange`.
    exchangeFor(code) { if (!perCode.has(code)) perCode.set(code, deferred()); return perCode.get(code); },
    signOut() { session = null; },
    signIn() { session = { user: { id: 'existing' } }; },
    failGetSession(error) { sessionError = error; },
    currentSession: () => session,
  };
}

test('confirmation rejects missing, ambiguous, malformed and error links without exchanging credentials', async () => {
  const f = fixture();
  for (const params of [{}, { code: ['one', 'two'] }, { code: 'a\nb' }, { code: 'x'.repeat(2049) }, { code: 'valid', error_code: 'otp_expired' }]) {
    assert.equal(f.service.confirmationCode(params), null);
    await assert.rejects(f.service.confirmEmail(params));
  }
  assert.deepEqual(f.calls.exchange, []);
});

test('confirmation coalesces duplicate active callbacks and requires an actual authenticated session', async () => {
  const f = fixture();
  const first = f.service.confirmEmail({ code: 'auth-code' });
  const second = f.service.confirmEmail({ code: 'auth-code' });
  assert.equal(first, second);
  await new Promise(resolve => setImmediate(resolve)); // the exchange starts once the app auth lock is taken (RT-1)
  assert.deepEqual(f.calls.exchange, ['auth-code']);
  f.exchange.resolve({ data: { session: { user: { id: 'confirmed' } } }, error: null });
  await first;
  const missing = fixture();
  const attempt = missing.service.confirmEmail({ code: 'other-code' });
  missing.exchange.resolve({ data: { session: null }, error: null });
  await assert.rejects(attempt, /no session/);
});

// KAN-125: coalescing is per code; a callback with another code must not be handed an unrelated active request.
// Since RT-1 the exchanges run under the app auth lock, so the second code exchanges after the first settled.
test('concurrent callbacks with different codes each exchange their own code, one after the other', async () => {
  const f = fixture();
  const exchangeA = f.exchangeFor('code-a');
  const exchangeB = f.exchangeFor('code-b');
  const a = f.service.confirmEmail({ code: 'code-a' });
  const b = f.service.confirmEmail({ code: 'code-b' });
  const outcomes = Promise.allSettled([a, b]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.calls.exchange, ['code-a'], 'B waits for the lock');
  exchangeA.resolve({ data: { session: null }, error: new Error('expired') });
  await a.catch(() => undefined);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.calls.exchange, ['code-a', 'code-b']);
  exchangeB.resolve({ data: { session: { user: { id: 'confirmed-b' } } }, error: null });
  const [outcomeA, outcomeB] = await outcomes;
  assert.equal(outcomeA.status, 'rejected');
  assert.match(outcomeA.reason.message, /expired/);
  assert.equal(outcomeB.status, 'fulfilled');
});

// KAN-126: the comment on the exchange map says completed codes are not cached; a settled request must not be reused.
test('a finished callback is not reused: the same code exchanges again after it settled', async () => {
  const failed = fixture();
  const first = failed.exchangeFor('code-x');
  first.resolve({ data: { session: null }, error: new Error('expired') });
  await assert.rejects(failed.service.confirmEmail({ code: 'code-x' }), /expired/);
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(failed.service.confirmEmail({ code: 'code-x' }), /expired/);
  assert.deepEqual(failed.calls.exchange, ['code-x', 'code-x']);

  const succeeded = fixture();
  succeeded.exchangeFor('code-x').resolve({ data: { session: { user: { id: 'confirmed' } } }, error: null });
  await succeeded.service.confirmEmail({ code: 'code-x' });
  await new Promise(resolve => setImmediate(resolve));
  // Without this the second call stops at "Already signed in" before it could exchange.
  succeeded.signOut();
  await succeeded.service.confirmEmail({ code: 'code-x' });
  assert.deepEqual(succeeded.calls.exchange, ['code-x', 'code-x']);
});

test('expired codes remain recoverable', async () => {
  const f = fixture();
  const attempt = f.service.confirmEmail({ code: 'expired' });
  f.exchange.resolve({ data: { session: null }, error: new Error('expired') });
  await assert.rejects(attempt, /expired/);
});

test('a callback cannot replace an already signed-in account', async () => {
  const f = fixture();
  f.signIn();
  // Settled before the callback runs: without the existing-session guard the exchange completes at once and
  // replaces the session, so the assertions below fail instead of waiting on a promise nobody settles.
  f.exchange.resolve({ data: { session: { user: { id: 'attacker' } } }, error: null });
  const [outcome] = await Promise.allSettled([f.service.confirmEmail({ code: 'attacker-code' })]);
  assert.deepEqual(f.calls.exchange, [], 'no code may be exchanged while an account is signed in');
  assert.deepEqual(f.currentSession(), { user: { id: 'existing' } }, 'the signed-in account must keep its session');
  assert.equal(outcome.status, 'rejected', 'the callback must report that an account is already signed in');
  assert.match(outcome.reason.message, /Already signed in/);
});

// KAN-124: when the current session cannot be read, the callback must fail closed rather than treat
// "unknown" as "signed out" and exchange the code.
test('a getSession() error stops the callback before any code exchange', async () => {
  const f = fixture();
  const failure = new Error('session storage could not be read');
  f.failGetSession(failure);
  // Settled before the callback runs: without the error check the exchange completes at once and
  // stores its session, so the assertions below fail instead of waiting on a promise nobody settles.
  f.exchange.resolve({ data: { session: { user: { id: 'from-link' } } }, error: null });
  const [outcome] = await Promise.allSettled([f.service.confirmEmail({ code: 'link-code' })]);
  assert.deepEqual(f.calls.exchange, [], 'no code may be exchanged after a getSession() error');
  assert.equal(f.currentSession(), null, 'the authentication state must not be replaced after a getSession() error');
  assert.equal(outcome.status, 'rejected', 'the callback must reject after a getSession() error');
  assert.match(outcome.reason.message, /Session read failed/, 'the callback must reject after a failed session read');
});

test('resend validates the address, prevents overlap, uses the app callback and unlocks after rejection', async () => {
  const f = fixture();
  await assert.rejects(f.service.resendConfirmation('not-an-address'));
  assert.deepEqual(f.calls.resend, []);
  const request = f.service.resendConfirmation(' alice@example.com ');
  await assert.rejects(f.service.resendConfirmation('bob@example.com'), /already running/);
  assert.deepEqual(f.calls.resend, [{ type: 'signup', email: 'alice@example.com', options: { emailRedirectTo: 'pantryflow://auth/callback' } }]);
  f.sent.resolve({ error: new Error('offline') });
  await assert.rejects(request, /offline/);
  await assert.rejects(f.service.resendConfirmation('alice@example.com'), /offline/);
  assert.equal(f.calls.resend.length, 2);
});

test('native PKCE adapter delegates secure randomness and SHA-256 without replacing browser crypto', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
    const crypto = load('lib/native-auth-crypto.ts', {
      'react-native': { Platform: { OS: 'android' } },
      'expo-crypto': { CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
        getRandomValues: values => webcrypto.getRandomValues(values),
        digest: (algorithm, bytes) => webcrypto.subtle.digest(algorithm, bytes),
      },
    });
    crypto.assertSecurePkce();
    const input = new TextEncoder().encode('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    const digest = await globalThis.crypto.subtle.digest('SHA-256', input);
    assert.equal(Buffer.from(digest).toString('base64url'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    assert.notDeepEqual(globalThis.crypto.getRandomValues(new Uint32Array(8)), new Uint32Array(8));
    await assert.rejects(globalThis.crypto.subtle.digest('MD5', input), /only supports SHA-256/);
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: webcrypto });
    crypto.installNativeAuthCrypto();
    assert.equal(globalThis.crypto, webcrypto);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'crypto', descriptor);
    else delete globalThis.crypto;
  }
});

// KAN-27: the email shape check without a backtracking regex, unchanged in what it accepts.
const NBSP = String.fromCharCode(0xa0);
const EMAIL_SHAPES = [['a@b.c', true], ['first.last@sub.example.com', true], ['üser@exämple.de', true], ['a@b', false],
  ['a@@b.c', false], ['a@b.', false], ['@b.c', false], ['a b@c.d', false], ['a@b c.d', false], ['a@.c', false],
  ['a@b.c.', true], ['a@.b.c', true], ['a.@b.c', true], ['a@b..c', true], ['a:b@c.d', true], ['', false], ['.@a.b', true],
  ['a@b.c@d.e', false], ['a\t@b.c', false], ['a@b.c\n', false], [`a@b${NBSP}.c`, false], ['x@y.zz', true], ['a@-.b', true]];

test('the email shape check accepts and rejects exactly the same addresses', () => {
  const { isEmailShape } = fixture().service;
  for (const [address, valid] of EMAIL_SHAPES) assert.equal(isEmailShape(address), valid, JSON.stringify(address));
});

function medianMs(fn, runs = 5) {
  const times = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    times.push(performance.now() - started);
  }
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)];
}

// Compares a 10x larger input against a small one instead of a fixed time limit. For a slow check the ratio
// cancels machine speed; for a check that takes microseconds (this one) the 5 ms floor decides, i.e. an
// absolute bound of about 5 ms on the median large run. 40x sits between ~10x (linear) and ~100x (quadratic)
// growth for a 10x input; 5 ms absorbs sub-millisecond noise.
test('the email shape check runs in linear time', () => {
  const { isEmailShape } = fixture().service;
  const shapes = [n => 'a@' + 'b'.repeat(n), n => 'a@' + '.'.repeat(n), n => 'a'.repeat(n) + '@b',
    n => 'a@' + 'b.'.repeat(n / 2) + ' '];
  for (const build of shapes) {
    const [small, large] = [10000, 100000].map(n => { const address = build(n); return medianMs(() => isEmailShape(address)); });
    assert.ok(large < 40 * small + 5, `small ${small.toFixed(1)} ms, large ${large.toFixed(1)} ms`);
  }
});

// Red-team RT-1: the confirmation exchange stores a session, so it runs under the app auth lock like every other auth operation, and
// re-checks inside it that no session and no credential marker is on the device. A confirmation opened while a password reset holds
// the lock waits; if the reset left a marker, nothing is exchanged and the marker's account is not replaced.
const pendingMarker = JSON.stringify({ user_id: 'u1', session_id: 'sess-1', email: 'a@example.test', flow: 'recovery', phase: 'signout_pending' });

test('RT-1: the confirmation exchange runs inside the app auth lock', async () => {
  const f = fixture();
  const held = f.lifecycle.withAuthLock(() => new Promise(resolve => setTimeout(resolve, 30)));
  const confirming = f.service.confirmEmail({ code: 'abc' });
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(f.calls.exchange, [], 'no exchange while another auth operation holds the lock');
  await held;
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(f.calls.exchange, ['abc']);
  f.exchange.resolve({ data: { session: { user: { id: 'new' } } }, error: null });
  await confirming;
});

test('RT-1: a delayed confirmation after a reset wrote its marker exchanges nothing', async () => {
  const f = fixture();
  const reset = f.lifecycle.withAuthLock(async () => {
    await new Promise(resolve => setTimeout(resolve, 20));
    await f.lifecycle.writeCredentialOp(JSON.parse(pendingMarker));
  });
  const confirming = f.service.confirmEmail({ code: 'late' });
  await reset;
  await assert.rejects(confirming, /credential operation/i);
  assert.deepEqual(f.calls.exchange, []);
  assert.equal((await f.lifecycle.readCredentialOp()).user_id, 'u1');
});

test('RT-1: a confirmation with a credential marker already stored exchanges nothing', async () => {
  const f = fixture();
  await f.lifecycle.writeCredentialOp(JSON.parse(pendingMarker));
  await assert.rejects(f.service.confirmEmail({ code: 'abc' }), /credential operation/i);
  assert.deepEqual(f.calls.exchange, []);
});
