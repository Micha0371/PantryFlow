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

// `streamBodyMs`: the PUT answers its headers at once and its body that much later (expo/fetch streams the body).
// `blockUpdateRead`: an explicit barrier on the session read initiated by updateUser.
function harness({ streamBodyMs = null, blockUpdateRead = false, updateMs = 50, sameAnswer = false } = {}) {
  const timeouts = load('lib/auth-timeout.ts');
  const { withRequestTimeouts } = timeouts;
  const store = new Map();
  store.set(STORAGE_KEY, JSON.stringify({ access_token: accessToken, refresh_token: 'fake-refresh', expires_at: exp, expires_in: 3600,
    token_type: 'bearer', user: { id: 'u1', email: 'a@example.test', aud: 'authenticated' } }));
  const answer = deferred();
  const calls = [];
  let updateReading = false;
  const readEntered = deferred(), releaseRead = deferred(), putEntered = deferred(), updateDone = deferred();
  let putSignal = null;
  // Like the platform's fetch, an aborted request rejects; an unaborted one answers whenever the test releases it.
  const network = async (url, init = {}) => {
    const u = String(url);
    calls.push(`${init.method ?? 'GET'} ${new URL(u).pathname}`);
    if (u.includes('/auth/v1/user') && init.method === 'PUT') {
      putSignal = init.signal; putEntered.resolve();
    }
    if (u.includes('/auth/v1/user') && init.method === 'PUT' && streamBodyMs !== null) {
      const payload = JSON.stringify({ id: 'u1', email: 'a@example.test', aud: 'authenticated' });
      const body = new ReadableStream({ start(controller) {
        setTimeout(() => { try { controller.enqueue(new TextEncoder().encode(payload)); controller.close(); } catch { /* the reader is gone */ } }, streamBodyMs);
      } });
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/auth/v1/user') && init.method === 'PUT') {
      await new Promise((resolve, reject) => {
        answer.promise.then(resolve);
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
      });
      if (sameAnswer) return new Response(JSON.stringify({ code: 'same_password', msg: 'same' }), { status: 422, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } });
      return new Response(JSON.stringify({ id: 'u1', email: 'a@example.test', aud: 'authenticated' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('/auth/v1/logout')) return new Response(JSON.stringify({ error_code: 'session_not_found' }), { status: 403, headers: { 'content-type': 'application/json' } });
    return new Response('{}', { status: 500, headers: { 'content-type': 'application/json' } });
  };
  const client = createClient('http://late.invalid', 'anon', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: STORAGE_KEY,
      storage: { getItem: async k => { if (blockUpdateRead && updateReading) { updateReading = false; const held = store.get(k) ?? null; readEntered.resolve(); await releaseRead.promise; return held; } return store.get(k) ?? null; }, setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); } } },
    global: { fetch: withRequestTimeouts(network, { updateMs }) },
  });
  const updateUser = client.auth.updateUser.bind(client.auth);
  client.auth.updateUser = (...args) => {
    updateReading = true;
    const pending = updateUser(...args);
    pending.then(updateDone.resolve, updateDone.reject);
    return pending;
  };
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
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: client } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-timeout': timeouts,
    './auth-lifecycle': { ...lifecycle, rawLogout: async () => 'proven' },
  });
  return { client, service, answer, calls, markers, readEntered, releaseRead, putEntered, updateDone, putSignal: () => putSignal };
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
  const { withRequestTimeouts, openUserUpdateWindow } = load('lib/auth-timeout.ts');
  const seen = [];
  const timed = withRequestTimeouts(async (url, init) => { seen.push([String(url), init?.signal ?? null]); return new Response('{}'); }, { updateMs: 50 });
  openUserUpdateWindow();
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

// Re-review finding 2(a): the headers arrive before the deadline and the body after it. The abort stays armed until the body is read.
test('a PUT /user whose headers arrive in time but whose body arrives after the timeout is not saved', async () => {
  const h = harness({ streamBodyMs: 200 });
  const result = await h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 50 });
  assert.equal(result, 'signed_out_unknown');
  assert.equal((await h.client.auth.getSession()).data.session, null, 'the FinalSignOut removed the session');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((await h.client.auth.getSession()).data.session, null, 'the late body must not save the session again');
  assert.equal(h.markers.size, 0);
});

// Re-review finding 2(b): the PUT starts late (the SDK reads the session first), so its own abort deadline lies behind the screen's wait.
// There is no SDK lock in this auth-js (the lockless path), so nothing else orders the removal after the update's save: boundedUpdate
// itself aborts the pending PUT when its wait ends. The answer arrives after the wait ended and before the PUT's own deadline.
test('a PUT /user that starts late and is answered after boundedUpdate gave up is not saved', async t => {
  const h = harness({ blockUpdateRead: true, updateMs: 100 });
  // Complete SDK initialization before controlling operation timers. No SDK read-count assumptions.
  assert.ok((await h.client.auth.getSession()).data.session);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => { h.releaseRead.resolve(); h.answer.resolve(); });
  const run = h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 100 });
  await h.readEntered.promise;
  t.mock.timers.tick(150);
  h.releaseRead.resolve();
  await h.putEntered.promise;
  assert.equal(h.putSignal().aborted, false, 'PUT is actually in flight at t=150');
  // Screen backstop at t=200; this PUT's own deadline is t=250.
  t.mock.timers.tick(50);
  const result = await run;
  assert.equal(result, 'signed_out_unknown');
  assert.equal(h.putSignal().aborted, true, 'boundedUpdate must abort before the request deadline');
  assert.equal((await h.client.auth.getSession()).data.session, null);
  h.answer.resolve(); // deliberately before the independent request deadline
  await h.updateDone.promise;
  assert.equal((await h.client.auth.getSession()).data.session, null, 'the late answer must not save the session');
});

// KAN-197 U: an update the SDK had not sent when the screen's wait ended (its session read was held) is never sent afterwards.
test('an update held in its session read past the deadline is never sent', async t => {
  const h = harness({ blockUpdateRead: true, updateMs: 100 });
  assert.ok((await h.client.auth.getSession()).data.session);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => { h.releaseRead.resolve(); h.answer.resolve(); });
  const run = h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 100 });
  await h.readEntered.promise;
  t.mock.timers.tick(200); // the screen's wait (100 + 100 grace) ends while the read is still held
  assert.equal(await run, 'signed_out_unknown');
  h.releaseRead.resolve();
  h.answer.resolve(); // were a PUT sent, the server would answer it
  await h.updateDone.promise.catch(() => undefined);
  assert.equal(h.calls.some(c => c.startsWith('PUT')), false, 'no PUT /auth/v1/user was sent');
  assert.equal((await h.client.auth.getSession()).data.session, null);
});

// The window is open only while boundedUpdate runs: after a 200, a 422 and a timeout a direct PUT is refused, and the next update still sends.
for (const outcome of ['200', '422', 'timeout']) {
  test(`the update window lets a normal update through and is closed after a ${outcome}`, async t => {
    const timeouts = load('lib/auth-timeout.ts');
    const calls = [];
    const fetcher = async (url, init = {}) => {
      calls.push(`${init.method ?? 'GET'} ${new URL(String(url)).pathname}`);
      if (outcome === 'timeout') return new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
      if (outcome === '422') return new Response(JSON.stringify({ code: 'same_password', msg: 'same' }), { status: 422, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } });
      return new Response(JSON.stringify({ id: 'u1', email: 'a@example.test', aud: 'authenticated' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const timed = timeouts.withRequestTimeouts(fetcher, { updateMs: 50 });
    const url = 'http://late.invalid/auth/v1/user';
    // The module's own entry points drive the window the way boundedUpdate does.
    timeouts.openUserUpdateWindow();
    if (outcome === 'timeout') {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const pending = assert.rejects(timed(url, { method: 'PUT', body: '{}' }), { name: 'AbortError' });
      t.mock.timers.tick(50);
      await pending;
    } else {
      assert.equal((await timed(url, { method: 'PUT', body: '{}' })).status, Number(outcome));
    }
    timeouts.closeUserUpdateWindow();
    const sent = calls.length;
    await assert.rejects(timed(url, { method: 'PUT', body: '{}' }), { name: 'AbortError' });
    assert.equal(calls.length, sent, 'a refused PUT never reaches the fetcher');
  });
}

test('a second updateRecoveredPassword sends its PUT after a first one that was rejected', async () => {
  const h = harness({ updateMs: 100, sameAnswer: true });
  assert.ok((await h.client.auth.getSession()).data.session);
  h.answer.resolve();
  for (const n of [1, 2]) {
    assert.equal(await h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 1000 }), 'rejected_same');
    assert.equal(h.calls.filter(c => c.startsWith('PUT')).length, n, 'each update sends its PUT');
  }
});
