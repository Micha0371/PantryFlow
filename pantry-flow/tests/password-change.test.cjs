const test = require('node:test');
const assert = require('node:assert/strict');
const { createClient } = require('@supabase/supabase-js');
const { load, deferred } = require('./helpers.cjs');

// KAN-181 Task 2: changePassword(current, next). The REAL auth-js client runs (so the SDK normalises the errors itself); only the network
// (one fake for both the client's fetch and the global fetch of the reachability GET), the marker storage and rawLogout are fakes.
// One module instance per test and per module: password-recovery, password-change and the session helpers share the SAME auth-timeout,
// auth-session and auth-lifecycle instances (the send window and the auth lock are module state). Fixed fake values only.
const KEY = 'sb-change-auth-token';
const MARKER_KEY = 'pf.auth.credential_op';
const OLD = 'Fake-Old-Password-1!';
const NEXT = 'Fake-New-Password-1!';
const TIMEOUT = { timeout: 10000 };
const fast = { backoffMs: [1], updateTimeoutMs: 1000 };
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const user = { id: 'u1', email: 'a@example.test', aud: 'authenticated' };

async function fixture({ authTimeout = {}, stallMs, updateMs = 1000 } = {}) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = e => `${b64url({ alg: 'none' })}.${b64url({ sub: 'u1', session_id: 's1', exp: e })}.fake-signature`;
  const store = new Map(), markers = new Map();
  const calls = [], markerWrites = [];
  const gate = { blocked: false, release: deferred(), onDispatching: false, failing: false };
  const handlers = {
    put: async () => json(200, user),
    reach: async () => json(200, user),
    logout: async () => json(403, { error_code: 'session_not_found' }),
  };
  const net = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method ?? 'GET';
    calls.push({ method, path: u.pathname, search: u.search, body: init.body ? JSON.parse(init.body) : null });
    if (u.pathname === '/auth/v1/logout') return handlers.logout();
    if (method === 'PUT') return handlers.put(init);
    if (method === 'GET' && u.pathname === '/auth/v1/user') return handlers.reach(init);
    return json(500, {});
  };
  const timeouts = { ...load('lib/auth-timeout.ts'), ...authTimeout };
  const client = createClient('https://change.invalid', 'anon', {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce', storageKey: KEY,
      storage: {
        getItem: async k => { if (gate.failing) throw new Error('fake storage failure'); if (gate.blocked) await gate.release.promise; return store.get(k) ?? null; },
        setItem: (k, v) => { store.set(k, v); }, removeItem: k => { store.delete(k); },
      } },
    global: { fetch: timeouts.withRequestTimeouts(net, { updateMs }) },
  });
  await client.auth.initialize();
  const session = { access_token: jwt(exp), refresh_token: 'r1', expires_at: exp, expires_in: 3600, token_type: 'bearer', user };
  store.set(KEY, JSON.stringify(session));
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => markers.get(k) ?? null,
      setItem: async (k, v) => {
        markers.set(k, v); markerWrites.push(JSON.parse(v));
        if (gate.onDispatching && JSON.parse(v).phase === 'dispatching') gate.blocked = true;
      },
      removeItem: async k => { markers.delete(k); markerWrites.push(null); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://change.invalid', anonKey: 'anon' }) },
  });
  const logouts = [];
  const answers = { logout: 'proven' };
  const fakeLifecycle = { ...lifecycle, rawLogout: async (scope, token) => { logouts.push({ scope, token }); return answers.logout; } };
  const realSession = load('lib/auth-session.ts', { './supabase': { supabase: client } });
  const spy = { reads: 0, removals: 0 };
  const authSession = { ...realSession,
    readStoredSession: ms => { spy.reads++; return realSession.readStoredSession(ms ?? stallMs); },
    removeLocalSession: (...args) => { spy.removals++; return realSession.removeLocalSession(...args); } };
  const recovery = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-timeout': timeouts,
    './auth-session': authSession,
    './auth-lifecycle': fakeLifecycle,
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
  });
  const change = load('lib/password-change.ts', {
    './password-recovery': recovery,
    './auth-lifecycle': fakeLifecycle,
    './auth-session': authSession,
    './auth-timeout': timeouts,
    './supabase-config': { supabaseConfig: () => ({ url: 'https://change.invalid', anonKey: 'anon' }) },
  });
  return {
    spy, net, change, recovery, client, store, markers, markerWrites, calls, handlers, gate, logouts, answers, session, lifecycle: fakeLifecycle, authSession, jwt, exp,
    marker: () => (markers.has(MARKER_KEY) ? JSON.parse(markers.get(MARKER_KEY)) : null),
    puts: () => calls.filter(c => c.method === 'PUT' && c.path === '/auth/v1/user'),
    removedLocal: () => calls.some(c => c.path === '/auth/v1/logout' && c.search === '?scope=local'),
    done: () => { gate.release.resolve(); },
  };
}
// Runs `body` with a fresh fixture and always restores the global fetch.
const run = (name, options, body) => test(name, TIMEOUT, async () => {
  const f = await fixture(options);
  const realFetch = globalThis.fetch;
  globalThis.fetch = f.net; // the reachability GET
  try { await body(f); } finally { globalThis.fetch = realFetch; f.done(); }
});

function assertBody(f) {
  const [put] = f.puts();
  assert.equal(put.body.password, NEXT);
  assert.equal(put.body.current_password, OLD);
  assert.deepEqual(Object.keys(put.body).filter(k => !['password', 'current_password'].includes(k) && put.body[k] !== null), [], 'no other field is sent');
}

// --- 1. the outcome table -----------------------------------------------------------------------------------------------
const long = 'a'.repeat(73);
const weak = reasons => ({ status: 422, body: { error_code: 'weak_password', msg: 'weak', weak_password: { reasons } } });
const err = (status, code) => ({ status, body: code ? { error_code: code, msg: 'rejected' } : { msg: 'rejected' } });
// [name, answer of the PUT, expected result, 'rejected' (marker cleared) | 'ended' (cleared, local removal) | 'unknown', next]
const TABLE = [
  ['current_password_required 400', err(400, 'current_password_required'), 'rejected_current', 'rejected'],
  ['current_password_invalid 401 (before the 401 rule)', err(401, 'current_password_invalid'), 'rejected_current', 'rejected'],
  ['current_password_mismatch 403 (before the 403 rule)', err(403, 'current_password_mismatch'), 'rejected_current', 'rejected'],
  ['current_password_invalid 422', err(422, 'current_password_invalid'), 'rejected_current', 'rejected'],
  ['500 carrying current_password_invalid: 5xx wins', err(500, 'current_password_invalid'), 'signed_out_unknown', 'unknown'],
  ['reauthentication_needed 400 is a form error', err(400, 'reauthentication_needed'), 'rejected_other', 'rejected'],
  ['401 bad_jwt', err(401, 'bad_jwt'), 'session_ended', 'ended'],
  ['403 session_not_found', err(403, 'session_not_found'), 'session_ended', 'ended'],
  ['403 another code', err(403, 'not_admin'), 'session_ended', 'ended'],
  ['429', err(429, 'over_request_rate_limit'), 'rejected_rate_limited', 'rejected'],
  ['400 over_request_rate_limit', err(400, 'over_request_rate_limit'), 'rejected_rate_limited', 'rejected'],
  ['weak length', weak(['length']), 'rejected_weak_length', 'rejected'],
  ['weak pwned+characters+length: length first', weak(['pwned', 'characters', 'length']), 'rejected_weak_length', 'rejected'],
  ['weak pwned', weak(['characters', 'pwned']), 'rejected_weak_pwned', 'rejected'],
  ['weak characters', weak(['characters']), 'rejected_weak_characters', 'rejected'],
  ['weak with an unknown reason', weak(['something_new']), 'rejected_weak', 'rejected'],
  ['weak password at status 400 is not confirmed', { status: 400, body: weak(['length']).body }, 'signed_out_unknown', 'unknown'],
  ['400 validation_failed, short value', err(400, 'validation_failed'), 'rejected_weak', 'rejected', NEXT],
  ['400 validation_failed, value over 72 bytes', err(400, 'validation_failed'), 'rejected_too_long', 'rejected', long],
  ['422 same_password', err(422, 'same_password'), 'rejected_same', 'rejected'],
  ['other coded 4xx', err(409, 'something_else'), 'rejected_other', 'rejected'],
  ['408 with a code', err(408, 'request_timeout'), 'signed_out_unknown', 'unknown'],
  ['400 without a code', err(400, undefined), 'signed_out_unknown', 'unknown'],
  ['503 (AuthRetryableFetchError)', { status: 503, body: { msg: 'unavailable' } }, 'signed_out_unknown', 'unknown'],
  ['400 with a body that is not JSON (AuthUnknownError)', { status: 400, raw: 'not json' }, 'signed_out_unknown', 'unknown'],
  ['the request fails (AuthRetryableFetchError)', { fail: true }, 'signed_out_unknown', 'unknown'],
];
for (const [name, answer, expected, kind, next = NEXT] of TABLE) {
  run(`outcome table: ${name} -> ${expected}`, {}, async f => {
    f.handlers.put = async () => {
      if (answer.fail) throw new TypeError('network down');
      return answer.raw !== undefined ? new Response(answer.raw, { status: answer.status }) : json(answer.status, answer.body);
    };
    assert.equal(await f.change.changePassword(OLD, next, fast), expected);
    assert.equal(f.puts().length, 1);
    const [put] = f.puts();
    assert.equal(put.body.password, next);
    assert.equal(put.body.current_password, OLD);
    assert.deepEqual(Object.keys(put.body).filter(k => !['password', 'current_password'].includes(k) && put.body[k] !== null), []);
    assert.equal(f.marker(), null, 'the marker is cleared in the end');
    const dispatching = f.markerWrites[0];
    assert.deepEqual(dispatching, { user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'change', phase: 'dispatching' });
    if (kind === 'unknown') {
      assert.deepEqual(f.markerWrites[1], { ...dispatching, phase: 'signout_pending', reason: 'unknown' });
      assert.equal(f.logouts.length, 1, 'FinalSignOut ran');
      assert.equal(f.store.has(KEY), false, 'the session is removed');
    } else {
      assert.deepEqual(f.markerWrites, [dispatching, null], 'written before the request, cleared after the answer');
      assert.equal(f.logouts.length, 0);
      assert.equal(f.removedLocal(), kind === 'ended');
    }
  });
}

// --- 2. success -------------------------------------------------------------------------------------------------------------
run('a 200 with a user is changed: marker cleared, the session stays, no logout is sent', {}, async f => {
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'changed');
  assertBody(f);
  assert.equal(f.marker(), null);
  assert.equal(f.store.has(KEY), true);
  assert.equal(f.logouts.length, 0);
  assert.equal(f.calls.some(c => c.path === '/auth/v1/logout'), false);
});

// --- 3. unknown outcome -> FinalSignOut -----------------------------------------------------------------------------------------
run('an unknown outcome (503) goes signout_pending reason unknown and FinalSignOut ends signed_out_unknown', {}, async f => {
  f.handlers.put = async () => json(503, { msg: 'unavailable' });
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'signed_out_unknown');
  assert.deepEqual(f.markerWrites.map(m => m && [m.phase, m.reason]), [['dispatching', undefined], ['signout_pending', 'unknown'], ['revoked', 'unknown'], null]);
  assert.equal(f.marker(), null);
  assert.equal(f.store.has(KEY), false);
  assert.deepEqual(f.logouts.map(l => l.scope), ['global']);
});

// --- 4. not sent -------------------------------------------------------------------------------------------------------------
function assertNothingSent(f) {
  assert.equal(f.markerWrites.length, 0, 'no marker was ever written');
  assert.equal(f.puts().length, 0, 'no PUT');
}
run('not_sent: the wait for the auth lock timed out', { authTimeout: { AUTH_FORM_TIMEOUT_MS: 30 } }, async f => {
  const held = deferred();
  const holder = f.lifecycle.withAuthLock(() => held.promise);
  try {
    assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'not_sent');
  } finally { held.resolve(); await holder; }
  assertNothingSent(f);
  assert.equal(f.calls.length, 0, 'not even the reachability request');
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'changed', 'the abandoned waiter did not run later and did not block the queue');
});
run('not_sent: the session read stalled', { stallMs: 30 }, async f => {
  f.gate.blocked = true;
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'not_sent');
  assertNothingSent(f);
  assert.equal(f.calls.length, 0);
});
run('not_sent: the session read failed (retry)', {}, async f => {
  f.gate.failing = true;
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'not_sent');
  assertNothingSent(f);
  assert.equal(f.calls.length, 0);
});
const REACH = [
  ['a network error', async () => { throw new TypeError('network down'); }],
  ['a 500', async () => json(500, {})],
  ['a 429', async () => json(429, { error_code: 'over_request_rate_limit' })],
  ['a 404', async () => json(404, {})],
  ['a 403 with another code', async () => json(403, { error_code: 'not_admin' })],
  ['a 403 with a body that is not JSON', async () => new Response('nope', { status: 403 })],
];
for (const [name, answer] of REACH) {
  run(`not_sent: reachability ${name}`, {}, async f => {
    f.handlers.reach = answer;
    assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'not_sent');
    assertNothingSent(f);
    assert.equal(f.removedLocal(), false, 'the session is kept');
    assert.equal(f.store.has(KEY), true);
  });
}
run('not_sent: reachability never answers (timeout)', {}, async f => {
  let aborted = false;
  f.handlers.reach = init => new Promise(() => { init.signal.addEventListener('abort', () => { aborted = true; }); });
  assert.equal(await f.change.changePassword(OLD, NEXT, { ...fast, reachabilityTimeoutMs: 30 }), 'not_sent');
  assertNothingSent(f);
  assert.equal(aborted, true, 'the request is aborted');
});
run('not_sent: reachability headers arrive but the body of a 403 never does', {}, async f => {
  f.handlers.reach = async () => ({ status: 403, json: () => new Promise(() => {}) });
  assert.equal(await f.change.changePassword(OLD, NEXT, { ...fast, reachabilityTimeoutMs: 30 }), 'not_sent');
  assertNothingSent(f);
});
run('the reachability request is a GET /auth/v1/user with the bearer token', {}, async f => {
  let seen;
  f.handlers.reach = async init => { seen = init; return json(200, user); };
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'changed');
  assert.equal(seen.method, 'GET');
  assert.equal(seen.headers.apikey, 'anon');
  assert.equal(seen.headers.Authorization, `Bearer ${JSON.parse(f.store.get(KEY)).access_token}`);
});

// --- 5. session ended before anything was sent ---------------------------------------------------------------------------------------
run('reachability 401 is session_ended: local removal, no marker, no PUT', {}, async f => {
  f.handlers.reach = async () => json(401, { error_code: 'bad_jwt' });
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'session_ended');
  assertNothingSent(f);
  assert.equal(f.removedLocal(), true);
  assert.equal(f.store.has(KEY), false);
});
for (const code of ['session_not_found', 'refresh_token_not_found']) {
  run(`reachability 403 ${code} is session_ended`, {}, async f => {
    f.handlers.reach = async () => json(403, { error_code: code });
    assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'session_ended');
    assertNothingSent(f);
    assert.equal(f.removedLocal(), true);
  });
}
run('no stored session is session_ended with no request at all', {}, async f => {
  f.store.delete(KEY);
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'session_ended');
  assertNothingSent(f);
  assert.equal(f.calls.length, 0);
});
run('an access token that cannot be decoded is session_ended after the local removal', {}, async f => {
  f.store.set(KEY, JSON.stringify({ ...f.session, access_token: 'garbage' }));
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'session_ended');
  assertNothingSent(f);
  assert.equal(f.removedLocal(), true);
});

// --- 6. a stored marker -----------------------------------------------------------------------------------------------------------
run('a stored marker rejects and nothing is sent', {}, async f => {
  f.markers.set(MARKER_KEY, JSON.stringify({ user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'recovery', phase: 'signout_pending', reason: 'unknown' }));
  await assert.rejects(() => f.change.changePassword(OLD, NEXT, fast), /already pending/);
  assert.equal(f.calls.length, 0);
  assert.equal(f.markerWrites.length, 0);
});

// --- 7. the send window (real auth-js) ---------------------------------------------------------------------------------------------
// Mutation check: removing `openUserUpdateWindow()` from boundedUpdate makes the first test fail (the PUT is refused before fetch).
run('send window: the PUT is sent while the window is open', {}, async f => {
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'changed');
  assert.equal(f.puts().length, 1);
  assertBody(f);
});
run('send window: an SDK that reaches the PUT after the wait ended never hits the network, and the outcome is unknown', {}, async f => {
  f.gate.onDispatching = true; // the SDK's own session read (inside updateUser) is held from the moment the marker is written
  setTimeout(() => { f.gate.blocked = false; f.gate.release.resolve(); }, 150); // well past updateTimeoutMs + grace (2 x 20 ms)
  assert.equal(await f.change.changePassword(OLD, NEXT, { backoffMs: [1], updateTimeoutMs: 20 }), 'signed_out_unknown');
  assert.equal(f.calls.some(c => c.method === 'PUT'), false, 'no PUT /auth/v1/user was recorded');
  assert.equal(f.marker(), null);
  assert.equal(f.store.has(KEY), false);
});

// --- 8. restart --------------------------------------------------------------------------------------------------------------------
run('restart: a change marker left in dispatching is finished by resumeFinalSignOut as signed_out_unknown', {}, async f => {
  f.markers.set(MARKER_KEY, JSON.stringify({ user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'change', phase: 'dispatching' }));
  assert.equal(await f.recovery.resumeFinalSignOut({ backoffMs: [1] }), 'signed_out_unknown');
  assert.equal(f.marker(), null);
  assert.equal(f.store.has(KEY), false);
  assert.deepEqual(f.logouts.map(l => l.scope), ['global']);
});

// --- 9. the ticker overwrite barrier (decision 10159.7) ------------------------------------------------------------------------------
// Hosted accepts the parent refresh token (KAN-197 probe A4 / KAN-220), so the device stays signed in even if auth-js saves the session
// object it read BEFORE the PUT over a token a refresh rotated meanwhile. A rotation cannot run through the SDK while updateUser holds its
// lock, so the rotation is written to the storage directly, as a refresh in another context would.
run('ticker overwrite: a rotation during the PUT is overwritten by the pre-PUT session; the result is still changed', {}, async f => {
  const entered = deferred(), answer = deferred();
  f.handlers.put = async () => { entered.resolve(); await answer.promise; return json(200, user); };
  const pending = f.change.changePassword(OLD, NEXT, fast);
  await entered.promise;
  const rotated = { ...f.session, access_token: f.jwt(f.exp + 3600), refresh_token: 'r2', expires_at: f.exp + 3600 };
  f.store.set(KEY, JSON.stringify(rotated));
  answer.resolve();
  assert.equal(await pending, 'changed');
  assert.equal(f.marker(), null);
  const stored = JSON.parse(f.store.get(KEY));
  // Actual auth-js 2.119.0 behaviour: the session object read before the PUT is saved back (user updated), i.e. the PARENT refresh token.
  assert.equal(stored.refresh_token, 'r1');
  assert.equal(stored.access_token, f.session.access_token);
  assert.equal(f.logouts.length, 0);
});

// --- 10. KAN-220 pin ----------------------------------------------------------------------------------------------------------------
// KAN-220 will change this line: after a change whose FinalSignOut ended reauth_required, a sign-in step under a pending session stall
// answers 'retry' and the marker stays reauth_required.
run('KAN-220 pin: reauth_required after a change; a sign-in step under a stalled session read answers retry and keeps the marker', { stallMs: 30 }, async f => {
  f.handlers.put = async () => json(503, { msg: 'unavailable' });
  f.answers.logout = 'session_gone';
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'reauth_required');
  assert.equal(f.marker().phase, 'reauth_required');
  assert.equal(f.marker().flow, 'change');
  assert.equal(f.store.has(KEY), false);
  f.store.set(KEY, JSON.stringify(f.session)); // a sign-in stored a session
  f.gate.blocked = true;                       // and its read stalls
  assert.equal(await f.lifecycle.withAuthLock(() => f.recovery.reauthSignInStep()), 'retry');
  assert.equal(f.marker().phase, 'reauth_required');
});

// --- Fix round 1 ---------------------------------------------------------------------------------------------------------------------
// A REAL AuthSessionMissingError: the stored session disappears after the reachability check, so the SDK's own session read inside
// updateUser finds none and throws it before any request. Pins the isAuthSessionMissingError line of changeAnswer.
run('AuthSessionMissingError from auth-js (session gone after the reachability check) is session_ended', {}, async f => {
  f.handlers.reach = async () => { f.store.delete(KEY); return json(200, user); };
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'session_ended');
  assert.equal(f.puts().length, 0, 'nothing was sent');
  assert.equal(f.logouts.length, 0, 'no global logout');
  assert.equal(f.marker(), null);
  const dispatching = { user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'change', phase: 'dispatching' };
  assert.deepEqual(f.markerWrites, [dispatching, null], 'written before the update, cleared after the answer');
  assert.equal(f.spy.removals, 1, 'the local removal ran');
});

// Decision 10159.7: after the 200, the stored session is read once more (result ignored).
run('after the 200 the session is read once more', {}, async f => {
  let readsAtAnswer = -1;
  f.handlers.put = async () => { readsAtAnswer = f.spy.reads; return json(200, user); };
  assert.equal(await f.change.changePassword(OLD, NEXT, fast), 'changed');
  assert.equal(readsAtAnswer, 1, 'one read before the update (the pre-read)');
  assert.equal(f.spy.reads, readsAtAnswer + 1, 'exactly one read after the answer');
  assert.equal(f.marker(), null);
});
