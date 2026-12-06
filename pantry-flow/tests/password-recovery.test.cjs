const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthApiError, AuthRetryableFetchError, AuthPKCECodeVerifierMissingError, AuthInvalidTokenResponseError } = require('@supabase/supabase-js');
const { load, deferred } = require('./helpers.cjs');

// Fixed fake tokens: only the payload is read.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = claims => `${b64url({ alg: 'none' })}.${b64url(claims)}.fake-signature`;
const recoveryToken = token({ session_id: 's', exp: 9999999999, amr: [{ method: 'otp', timestamp: 1 }, { method: 'recovery', timestamp: 1 }] });
const plainToken = token({ session_id: 's', exp: 9999999999, amr: [{ method: 'otp', timestamp: 1 }] });
const ok = (redirectType, accessToken) => ({ data: { session: { access_token: accessToken, user: { id: 'u' } }, user: { id: 'u' }, redirectType }, error: null });
const failed = error => ({ data: { session: null, user: null, redirectType: null }, error });

function fixture() {
  const calls = { exchange: [], reset: [] };
  const pending = new Map();
  let session = null;
  let sessionError = null;
  let resetResult = Promise.resolve({ data: {}, error: null });
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const supabase = { auth: {
    getSession: async () => (sessionError ? { data: { session: null }, error: sessionError } : { data: { session }, error: null }),
    exchangeCodeForSession: code => { calls.exchange.push(code); return pending.get(code).promise; },
    resetPasswordForEmail: (email, options) => { calls.reset.push({ email, options }); return resetResult; },
  } };
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: path => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase },
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: supabase } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
  return {
    service, calls, lifecycle,
    exchangeFor(code) { const d = deferred(); pending.set(code, d); return d; },
    signIn() { session = { user: { id: 'existing' } }; },
    failGetSession(error) { sessionError = error; },
    setReset(promise) { resetResult = promise; },
  };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

async function classify(code, result) {
  const f = fixture();
  const exchange = f.exchangeFor(code);
  const outcome = f.service.exchangeRecoveryLink({ code });
  await settle();
  if (result instanceof Error) exchange.reject(result); else exchange.resolve(result);
  return outcome;
}

test('exchange classification: recovery needs redirectType recovery AND amr recovery', async () => {
  assert.equal(await classify('c1', ok('recovery', recoveryToken)), 'recovery');
  assert.equal(await classify('c2', ok('recovery', plainToken)), 'not_recovery');
  assert.equal(await classify('c3', ok(null, recoveryToken)), 'not_recovery');
  assert.equal(await classify('c4', ok(null, plainToken)), 'not_recovery');
  assert.equal(await classify('c5', ok('recovery', 'not-a-jwt')), 'not_recovery');
});

// R05: a signup confirmation code arriving at auth/reset carries no recovery mark.
test('a signup code at auth/reset gives not_recovery', async () => {
  assert.equal(await classify('signup-code', ok(null, plainToken)), 'not_recovery');
});

test('exchange classification of errors', async () => {
  assert.equal(await classify('e1', failed(new AuthPKCECodeVerifierMissingError())), 'missing_verifier');
  // Local Auth: used, malformed and unknown codes answer 404 flow_state_not_found; an expired flow state flow_state_expired.
  assert.equal(await classify('e-404', failed(new AuthApiError('Flow state not found', 404, 'flow_state_not_found'))), 'invalid');
  assert.equal(await classify('e-exp', failed(new AuthApiError('Flow state expired', 400, 'flow_state_expired'))), 'invalid');
  // A config/auth error is not a statement about the link.
  for (const status of [401, 403]) {
    assert.equal(await classify(`e${status}`, failed(new AuthApiError('No API key', status, 'no_authorization'))), 'unknown');
  }
  assert.equal(await classify('e-bare400', failed(new AuthApiError('bad', 400, undefined))), 'unknown');
  assert.equal(await classify('e-net', failed(new AuthRetryableFetchError('fetch failed', 0))), 'unknown');
  assert.equal(await classify('e-5xx', failed(new AuthRetryableFetchError('server', 503))), 'unknown');
  assert.equal(await classify('e-429', failed(new AuthApiError('slow down', 429, 'over_request_rate_limit'))), 'unknown');
  assert.equal(await classify('e-body', failed(new AuthInvalidTokenResponseError())), 'unknown');
  assert.equal(await classify('e-throw', new Error('boom')), 'unknown');
});

test('a failed session read and a success without a session are unknown, with no exchange for the former', async () => {
  const f = fixture();
  f.failGetSession(new Error('storage unavailable'));
  assert.equal(await f.service.exchangeRecoveryLink({ code: 'g1' }), 'unknown');
  assert.deepEqual(f.calls.exchange, []);
  assert.equal(await classify('g2', { data: { session: null, user: null, redirectType: 'recovery' }, error: null }), 'unknown');
});

// R06 (unit part): never exchange while a session exists.
test('no exchange request while signed in', async () => {
  const f = fixture();
  f.signIn();
  assert.equal(await f.service.exchangeRecoveryLink({ code: 'any-code' }), 'already_signed_in');
  assert.deepEqual(f.calls.exchange, []);
});

test('malformed links are invalid without a request', async () => {
  const f = fixture();
  for (const params of [{}, { code: ['a', 'b'] }, { code: 'a b' }, { code: 'x'.repeat(2049) }, { code: 'ok', error_code: 'otp_expired' }]) {
    assert.equal(await f.service.exchangeRecoveryLink(params), 'invalid');
  }
  assert.deepEqual(f.calls.exchange, []);
});

test('concurrent calls for one code share one exchange; other codes do not', async () => {
  const f = fixture();
  const a = f.exchangeFor('code-a');
  const b = f.exchangeFor('code-b');
  const first = f.service.exchangeRecoveryLink({ code: 'code-a' });
  const second = f.service.exchangeRecoveryLink({ code: 'code-a' });
  const other = f.service.exchangeRecoveryLink({ code: 'code-b' });
  await settle();
  assert.deepEqual(f.calls.exchange, ['code-a']); // FIFO lock: code-b waits for code-a
  a.resolve(ok('recovery', recoveryToken));
  await settle();
  assert.deepEqual(f.calls.exchange, ['code-a', 'code-b']);
  b.resolve(failed(new AuthApiError('used', 400, 'flow_state_not_found')));
  assert.deepEqual(await Promise.all([first, second, other]), ['recovery', 'recovery', 'invalid']);
});

test('reset request mapping (R02): 200 and 429 sent, network and 5xx failed', async () => {
  const f = fixture();
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'sent');
  assert.deepEqual(f.calls.reset, [{ email: 'a@example.com', options: { redirectTo: 'pantryflowtest://auth/reset' } }]);
  const outcomes = [
    [{ data: null, error: new AuthApiError('rate', 429, 'over_email_send_rate_limit') }, 'sent'],
    [{ data: null, error: new AuthRetryableFetchError('fetch failed', 0) }, 'failed'],
    [{ data: null, error: new AuthRetryableFetchError('server', 503) }, 'failed'],
    [{ data: null, error: new AuthApiError('server', 500, 'unexpected_failure') }, 'failed'],
  ];
  for (const [result, expected] of outcomes) {
    f.setReset(Promise.resolve(result));
    assert.equal(await f.service.requestPasswordReset('a@example.com'), expected);
  }
  f.setReset(Promise.reject(new Error('boom')));
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'failed');
});

test('a reset request already running is refused, and the next one works afterwards', async () => {
  const f = fixture();
  const running = deferred();
  f.setReset(running.promise);
  const first = f.service.requestPasswordReset('a@example.com');
  await assert.rejects(f.service.requestPasswordReset('b@example.com'), /already running/);
  running.resolve({ data: {}, error: null });
  assert.equal(await first, 'sent');
  f.setReset(Promise.resolve({ data: {}, error: null }));
  assert.equal(await f.service.requestPasswordReset('b@example.com'), 'sent');
  assert.equal(f.calls.reset.length, 2);
});

test('an invalid address sends nothing', async () => {
  const f = fixture();
  assert.equal(await f.service.requestPasswordReset('not an email'), 'failed');
  assert.deepEqual(f.calls.reset, []);
});

test('cooldown constant', () => {
  assert.equal(load('lib/password-recovery.ts', {
    'expo-linking': {}, './native-auth-crypto': {}, './supabase': {}, './auth-session': {}, './auth-lifecycle': {}, './auth-timeout': {}, './email-confirmation': {},
  }).RESET_RESEND_COOLDOWN_MS, 60000);
});

// KAN-127/161: the reset request is a form request and gets the form timeout; a timeout then maps to 'failed'.
test('/auth/v1/recover is aborted by the form timeout', async () => {
  const { withRequestTimeouts } = load('lib/auth-timeout.ts');
  let signal;
  const hanging = (input, init = {}) => new Promise((_, reject) => {
    signal = init.signal;
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  const wrapped = withRequestTimeouts(hanging, { formMs: 20, dataMs: 20 });
  await assert.rejects(wrapped('https://p.supabase.co/auth/v1/recover?redirect_to=x', { method: 'POST' }));
  assert.ok(signal?.aborted);
});

// Spec 3.4: the request takes the app auth lock; a lock held past the wait sends nothing and is a plain failure.
test('a held auth lock past the wait makes the request fail without sending', async () => {
  const f = fixture();
  const held = deferred();
  const holder = f.lifecycle.withAuthLock(() => held.promise);
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn, ms, ...rest) => realSetTimeout(fn, ms >= 1000 ? 5 : ms, ...rest);
  try {
    assert.equal(await f.service.requestPasswordReset('a@example.com'), 'failed');
  } finally { global.setTimeout = realSetTimeout; }
  assert.deepEqual(f.calls.reset, []);
  held.resolve();
  await holder;
  f.setReset(Promise.resolve({ data: {}, error: null }));
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'sent');
});

// KAN-196: a fixture whose AsyncStorage keeps values (marker and reset cooldown), with a session store that local sign-outs clear.
const COOLDOWN_KEY = 'pf.auth.reset_cooldown_until';
function statefulFixture({ session = null } = {}) {
  const store = new Map();
  const calls = { reset: [], signOut: [] };
  let stored = session;
  let resetResult = { data: {}, error: null };
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => store.get(k) ?? null,
      setItem: async (k, v) => { store.set(k, v); },
      removeItem: async k => { store.delete(k); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const supabase = { auth: {
    getSession: async () => ({ data: { session: stored }, error: null }),
    // auth-js removes every PKCE verifier on a local sign-out, with or without a stored session (KAN-196 F1).
    signOut: async options => { calls.signOut.push(options); stored = null; return { error: null }; },
    resetPasswordForEmail: (email, options) => { calls.reset.push({ email, options }); return Promise.resolve(resetResult); },
  } };
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: path => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase },
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: supabase } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
  return { service, calls, store, setReset(result) { resetResult = result; } };
}
const reauthMarker = JSON.stringify({ user_id: 'u', session_id: 's', email: 'a@example.com', flow: 'recovery', phase: 'reauth_required' });

test('KAN-196 F1: reauth_required with no stored session signs nothing out, so a pending reset keeps its PKCE verifier', async () => {
  const f = statefulFixture();
  f.store.set('pf.auth.credential_op', reauthMarker);
  assert.equal((await f.service.resolveCredentialOp()).phase, 'reauth_required');
  assert.deepEqual(f.calls.signOut, []);
});

test('KAN-196 F1: reauth_required with a stored session still removes it, locally only', async () => {
  const f = statefulFixture({ session: { access_token: plainToken, user: { id: 'u' } } });
  f.store.set('pf.auth.credential_op', reauthMarker);
  assert.equal((await f.service.resolveCredentialOp()).phase, 'reauth_required');
  assert.deepEqual(f.calls.signOut, [{ scope: 'local' }]);
});

test('KAN-196 F2: a sent request (200 or 429) stores a cooldown, and a request inside it sends nothing', async () => {
  for (const result of [{ data: {}, error: null }, { data: null, error: new AuthApiError('rate', 429, 'over_email_send_rate_limit') }]) {
    const f = statefulFixture();
    f.setReset(result);
    const before = Date.now();
    assert.equal(await f.service.requestPasswordReset('a@example.com'), 'sent');
    const until = Number(f.store.get(COOLDOWN_KEY));
    assert.ok(until >= before + 60000 && until <= Date.now() + 60000, 'the cooldown ends one cooldown after the request');
    assert.equal(await f.service.resetCooldownUntil(), until);
    assert.equal(await f.service.requestPasswordReset('b@example.com'), 'cooldown');
    assert.equal(f.calls.reset.length, 1, 'nothing was sent inside the cooldown');
  }
});

test('KAN-196 F2: a failed request stores no cooldown; an ended or unreadable cooldown is ignored', async () => {
  const f = statefulFixture();
  f.setReset({ data: null, error: new AuthRetryableFetchError('fetch failed', 0) });
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'failed');
  assert.equal(f.store.has(COOLDOWN_KEY), false);
  f.setReset({ data: {}, error: null });
  for (const value of [String(Date.now() - 1), 'not a number']) {
    f.store.set(COOLDOWN_KEY, value);
    assert.equal(await f.service.resetCooldownUntil(), null, `ignored: ${value === 'not a number' ? value : 'time value'}`);
    assert.equal(await f.service.requestPasswordReset('a@example.com'), 'sent');
  }
  assert.equal(f.calls.reset.length, 3, 'the failed request and each of the two ignored cooldowns sent');
});

// Branch review N1: a clock set back leaves a cooldown far in the future. It is capped to one cooldown from now and stored again,
// so it neither disappears (a 429 would strand the first link) nor lasts until the clock catches up.
test('KAN-196 F2: a cooldown more than one cooldown away is capped to one cooldown from now and sends nothing', async () => {
  const f = statefulFixture();
  f.setReset({ data: {}, error: null });
  const now = Date.now();
  f.store.set(COOLDOWN_KEY, String(now + 10 * 60000));
  assert.equal(await f.service.resetCooldownUntil(now), now + 60000);
  assert.equal(f.store.get(COOLDOWN_KEY), String(now + 60000), 'the capped value is stored');
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'cooldown');
  assert.equal(f.calls.reset.length, 0);
  assert.equal(await f.service.resetCooldownUntil(now + 60000), null, 'it ends one cooldown later');
});

test('KAN-196 F2: a far-future cooldown that cannot be stored again is no cooldown, so requests are never blocked for good', async () => {
  const f = statefulFixture();
  f.setReset({ data: {}, error: null });
  f.store.set(COOLDOWN_KEY, String(Date.now() + 10 * 60000));
  f.store.set = () => { throw new Error('storage full'); };
  assert.equal(await f.service.resetCooldownUntil(), null);
  assert.equal(await f.service.requestPasswordReset('a@example.com'), 'sent');
  assert.equal(f.calls.reset.length, 1);
});
