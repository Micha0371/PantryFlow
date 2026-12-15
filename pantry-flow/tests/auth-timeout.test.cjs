const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { load } = require('./helpers.cjs');

// KAN-122 review: React Native's Android HTTP client has no timeouts, so a sign-in whose
// connection opens but never answers kept the spinner forever with no message. Requests the
// user starts from a form get a timeout; token refresh never does, because cutting off a
// refresh the server already rotated would replay the old refresh token.
// KAN-127: data requests (PostgREST, /rest/v1/) get their own, longer timeout.
const { withRequestTimeouts, openUserUpdateWindow, closeUserUpdateWindow, AUTH_FORM_TIMEOUT_MS, DATA_REQUEST_TIMEOUT_MS } = load('lib/auth-timeout.ts');
const { signInErrorKey } = load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') });

// A server that accepts the request and never answers; only an abort ends it. `aborted` is what the
// platform's fetch rejects with on abort: Node's fetch rejects with an AbortError.
const nodeAborted = () => new DOMException('The operation was aborted.', 'AbortError');
// expo/fetch, which Expo 58 installs as the phone's global fetch, rejects an aborted request with a
// plain FetchError (name "Error"), not an AbortError (expo/src/winter/fetch; phone check 2026-11-28).
const expoAborted = () => new Error('fetch failed: Fetch request has been canceled');
function hanging(seen = [], aborted = nodeAborted) {
  return (input, init = {}) => {
    seen.push({ url: String(input), signal: init.signal });
    return new Promise((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(aborted()));
    });
  };
}
const client = fetch => createClient('http://pantryflow.invalid', 'anon-key', {
  global: { fetch }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const ok = async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// Without the timeout under test the request would wait forever; this deadline turns that into a
// named assertion failure instead of a hung test run (the S13 lesson, TI-4).
const within = (promise, message, ms = 2000) => {
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new assert.AssertionError({ message })), ms); });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
};

test('the timeouts are 15 s for the sign-in forms and 20 s for data requests (owner decision 2026-11-27)', () => {
  assert.equal(AUTH_FORM_TIMEOUT_MS, 15000);
  assert.equal(DATA_REQUEST_TIMEOUT_MS, 20000);
});

test('a password sign-in that never answers ends with the connection message', async () => {
  const { error } = await within(client(withRequestTimeouts(hanging(), { formMs: 50 })).auth.signInWithPassword({ email: 'a@example.com', password: 'secret' }),
    'the form timeout must end a sign-in that never answers');
  assert.equal(signInErrorKey(error), 'err_auth_connection');
});

test('sign-up and resending the confirmation email are also ended by the timeout', async () => {
  const c = client(withRequestTimeouts(hanging(), { formMs: 50 }));
  assert.ok((await within(c.auth.signUp({ email: 'a@example.com', password: 'secret-password' }), 'the form timeout must end a sign-up')).error);
  assert.ok((await within(c.auth.resend({ type: 'signup', email: 'a@example.com' }), 'the form timeout must end a resend')).error);
});

test('token refresh, the confirmation-link exchange and sign-out get no timeout', async () => {
  const seen = [];
  const timed = withRequestTimeouts(hanging(seen), { formMs: 50, dataMs: 50 });
  for (const url of ['http://x/auth/v1/token?grant_type=refresh_token', 'http://x/auth/v1/token?grant_type=pkce',
    'http://x/auth/v1/logout?scope=local']) {
    void timed(url, { method: 'POST' });
  }
  await wait(120);
  assert.deepEqual(seen.map(s => s.signal), [undefined, undefined, undefined]);
});

test('a data read that never answers ends after the data timeout with an error and no data', async () => {
  const { data, error, status } = await within(client(withRequestTimeouts(hanging(), { dataMs: 50 })).from('pantry_items').select('*'),
    'the data timeout must end a read that never answers');
  assert.equal(data, null);
  assert.equal(status, 0);
  assert.equal(error.code, '', 'an aborted request carries no database error code');
});

test('a data read the timeout ends is sent once, also where the platform fetch reports the abort as a plain error', async () => {
  // postgrest-js retries a failed GET three times (after 1, 2 and 4 s) unless the rejection is an
  // AbortError. On the phone each retry got a fresh 20 s: about 90 s instead of 20 (2026-11-28).
  const seen = [];
  const { data, error, status } = await within(client(withRequestTimeouts(hanging(seen, expoAborted), { dataMs: 50 })).from('pantry_items').select('*'),
    'a read the data timeout ended must not be retried', 900);
  assert.equal(seen.length, 1, 'the read was sent once');
  assert.equal(data, null);
  assert.equal(status, 0);
  assert.ok(error);
});

test('a request the timeout ends rejects with an AbortError, whatever the platform fetch rejects with', async () => {
  for (const url of ['http://x/rest/v1/pantry_items?select=*', 'http://x/auth/v1/token?grant_type=password']) {
    const timed = withRequestTimeouts(hanging([], expoAborted), { formMs: 50, dataMs: 50 });
    await assert.rejects(within(timed(url, { method: 'GET' }), 'the timeout must end the request'),
      error => error.name === 'AbortError', url);
  }
});

test('a failure the timeout did not cause passes through unchanged, so a dropped connection is still retried', async () => {
  const failure = new TypeError('Network request failed');
  const timed = withRequestTimeouts(async () => { throw failure; }, { dataMs: 50 });
  await assert.rejects(timed('http://x/rest/v1/pantry_items?select=*', { method: 'GET' }), error => error === failure);
});

test('a data write that never answers ends after the data timeout with an uncoded error', async () => {
  const { error, status } = await within(client(withRequestTimeouts(hanging(), { dataMs: 50 }))
    .from('pantry_items').insert({ name: 'Milk' }).select().single(), 'the data timeout must end a write that never answers');
  assert.equal(status, 0);
  assert.equal(error.code, '', 'the outcome is unknown: the server may have committed');
});

test('data requests use the data timeout, not the shorter form timeout', async () => {
  const seen = [];
  const timed = withRequestTimeouts(hanging(seen), { formMs: 50, dataMs: 300 });
  void timed('http://x/rest/v1/pantry_items?select=*', { method: 'GET' }).catch(() => undefined);
  await wait(150);
  assert.ok(seen[0].signal instanceof AbortSignal, 'the data request gets a timeout signal');
  assert.equal(seen[0].signal.aborted, false, 'not ended by the 50 ms form timeout');
  await wait(400);
  assert.equal(seen[0].signal.aborted, true, 'ended by the 300 ms data timeout');
});

test('a request that answers in time is not aborted later', async () => {
  const seen = [];
  const timed = withRequestTimeouts(async (input, init) => { seen.push(init.signal); return ok(); }, { formMs: 50, dataMs: 50 });
  await timed('http://x/auth/v1/token?grant_type=password', { method: 'POST' });
  await timed('http://x/rest/v1/pantry_items?select=*', { method: 'GET' });
  await wait(120);
  assert.equal(seen[0].aborted, false);
  assert.equal(seen[1].aborted, false);
});

// The send window refuses a PUT /user before the caller-signal early return (KAN-197 final review M4).
test('a closed send window refuses a PUT /auth/v1/user that brings its own signal, and the fetcher is not called', async () => {
  let called = 0;
  const timed = withRequestTimeouts(async () => { called++; return ok(); }, { formMs: 50, dataMs: 50 });
  closeUserUpdateWindow();
  await assert.rejects(timed('http://x/auth/v1/user', { method: 'PUT', signal: new AbortController().signal }), error => error.name === 'AbortError');
  assert.equal(called, 0);
});

test('a caller that brings its own abort signal keeps it', async () => {
  const seen = [];
  const own = new AbortController();
  const timed = withRequestTimeouts(async (input, init) => { seen.push(init.signal); return ok(); }, { formMs: 50, dataMs: 50 });
  await timed('http://x/auth/v1/signup', { method: 'POST', signal: own.signal });
  await timed('http://x/rest/v1/pantry_items', { method: 'POST', signal: own.signal });
  assert.equal(seen[0], own.signal);
  assert.equal(seen[1], own.signal);
});

test('the app client sends its requests through the request timeouts', async () => {
  let options;
  const saved = { url: process.env.EXPO_PUBLIC_SUPABASE_URL, key: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY, fetch: globalThis.fetch };
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'local-test-only';
  const seen = [];
  globalThis.fetch = async (input, init = {}) => { seen.push({ url: String(input), signal: init.signal }); return ok(); };
  try {
    load('lib/supabase.ts', {
      'react-native-url-polyfill/auto': {}, './native-auth-crypto': {}, './auth-timeout': load('lib/auth-timeout.ts'),
      'react-native': { Platform: { OS: 'web' }, AppState: {} },
      '@react-native-async-storage/async-storage': {},
      '@supabase/supabase-js': { createClient: (url, key, given) => { options = given; return { auth: {} }; } },
    });
    await options.global.fetch('http://127.0.0.1:54321/auth/v1/token?grant_type=password', { method: 'POST' });
    await options.global.fetch('http://127.0.0.1:54321/auth/v1/token?grant_type=refresh_token', { method: 'POST' });
    await options.global.fetch('http://127.0.0.1:54321/rest/v1/pantry_items?select=*', { method: 'GET' });
    assert.ok(seen[0].signal instanceof AbortSignal, 'sign-in gets the timeout signal');
    assert.equal(seen[1].signal, undefined, 'refresh does not');
    assert.ok(seen[2].signal instanceof AbortSignal, 'data requests get the timeout signal');
  } finally {
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [['EXPO_PUBLIC_SUPABASE_URL', saved.url], ['EXPO_PUBLIC_SUPABASE_ANON_KEY', saved.key]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

// Follow-up re-review: the password update's body is buffered under the abort. A rejection Auth names in its body (weak_password,
// same_password) must still reach auth-js unchanged, or the screen would show an unknown outcome and sign the user out.
test('a buffered PUT /user rejection keeps its status, headers and named error body', async () => {
  const answer = { code: 'weak_password', msg: 'Password is too weak', weak_password: { reasons: ['length'] } };
  const timed = withRequestTimeouts(async () => new Response(JSON.stringify(answer),
    { status: 422, statusText: 'Unprocessable Entity', headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' } }), { updateMs: 1000 });
  openUserUpdateWindow();
  const response = await timed('http://pantryflow.invalid/auth/v1/user', { method: 'PUT', body: '{}' });
  assert.equal(response.status, 422);
  assert.equal(response.statusText, 'Unprocessable Entity');
  assert.equal(response.headers.get('x-supabase-api-version'), '2024-01-01', 'auth-js reads the error code from the body only with this header');
  assert.deepEqual(await response.json(), answer);
});

test('a buffered PUT /user answer without a body stays bodiless', async () => {
  const timed = withRequestTimeouts(async () => new Response(null, { status: 204 }), { updateMs: 1000 });
  openUserUpdateWindow();
  const response = await timed('http://pantryflow.invalid/auth/v1/user', { method: 'PUT', body: '{}' });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
});

// KAN-286 (TEST-13): supabase-js passes strings, but fetch also takes a URL object or a Request. Both are classified by their own URL
// (and a Request by its own method), so they get the same timeouts and the same send-window refusal as a string.
test('a URL object or a Request input is timed by its URL like a string', async () => {
  const seen = [];
  const timed = withRequestTimeouts(hanging(seen), { formMs: 50, dataMs: 50 });
  const signIn = new URL('http://x/auth/v1/token?grant_type=password');
  const read = new Request('http://x/rest/v1/pantry_items?select=*');
  // A refresh is never timed (see above): with a URL or a Request it must still be told apart from a timed request by its URL.
  const refreshUrl = new URL('http://x/auth/v1/token?grant_type=refresh_token');
  const refreshRequest = new Request('http://x/auth/v1/token?grant_type=refresh_token', { method: 'POST' });
  const ended = [timed(signIn, { method: 'POST' }), timed(read)].map(request => assert.rejects(within(request, 'the timeout must end it'), error => error.name === 'AbortError'));
  // The untimed refreshes never settle against the hanging server; nothing waits for them.
  void timed(refreshUrl, { method: 'POST' });
  void timed(refreshRequest);
  await Promise.all(ended);
  assert.equal(seen.length, 4);
  assert.ok(seen[0].signal instanceof AbortSignal, 'the sign-in URL got the form timeout');
  assert.ok(seen[1].signal instanceof AbortSignal, 'the data Request got the data timeout');
  assert.equal(seen[2].signal, undefined, 'a refresh URL gets no timeout');
  assert.equal(seen[3].signal, undefined, 'a refresh Request gets no timeout');
});

test('a closed send window refuses a PUT /auth/v1/user Request by its own method, and the fetcher is not called', async () => {
  let called = 0;
  const timed = withRequestTimeouts(async () => { called++; return ok(); }, { formMs: 50, dataMs: 50 });
  closeUserUpdateWindow();
  await assert.rejects(timed(new Request('http://x/auth/v1/user', { method: 'PUT', body: '{}' })), error => error.name === 'AbortError');
  await assert.rejects(timed(new URL('http://x/auth/v1/user'), { method: 'PUT' }), error => error.name === 'AbortError');
  assert.equal(called, 0);
});
