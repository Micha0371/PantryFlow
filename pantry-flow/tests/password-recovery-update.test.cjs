const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthApiError, AuthRetryableFetchError, AuthWeakPasswordError, AuthSessionMissingError } = require('@supabase/supabase-js');
const { load } = require('./helpers.cjs');

// Package H1 / KAN-54 Task 3: updateRecoveredPassword, FinalSignOut and resumeFinalSignOut against fakes. Real Auth is covered by
// tests/integration/password-recovery.integration.ts. Fixed fake secrets only.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = claims => `${b64url({ alg: 'none' })}.${b64url(claims)}.fake-signature`;
const farFuture = () => Math.floor(Date.now() / 1000) + 3600;
const goodToken = token({ session_id: 'sess-1', exp: farFuture(), amr: [{ method: 'recovery' }] });
const PASSWORD = 'Fake-Password-For-Tests-1!';
const KEY = 'pf.auth.credential_op';

function fixture({ logouts = ['proven'], update = async () => ({ data: { user: { id: 'u1' } }, error: null }), accessToken = goodToken, session = true } = {}) {
  const store = new Map();
  const events = [];
  const queue = [...logouts];
  let stored = session ? { access_token: accessToken, refresh_token: 'fake-refresh', user: { id: 'u1', email: 'a@example.test' } } : null;
  const state = { logoutTimes: [], refreshes: 0, logoutCalls: 0, updates: 0, signOuts: [], markerAtUpdate: null, refreshResult: 'ok', storageGetFails: false };
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => (store.has(k) ? store.get(k) : null),
      setItem: async (k, v) => { store.set(k, v); events.push(`marker:${JSON.parse(v).phase}`); },
      removeItem: async k => { store.delete(k); events.push('marker:cleared'); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const fakeLifecycle = { ...lifecycle, rawLogout: async (scope, accessTokenArg) => {
    assert.equal(scope, 'global');
    assert.equal(accessTokenArg, stored.access_token);
    state.logoutCalls++; events.push('logout'); state.logoutTimes.push(Date.now());
    const next = queue.length > 1 ? queue.shift() : queue[0];
    return typeof next === 'function' ? next() : next;
  } };
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: { auth: {
      getSession: async () => (state.storageGetFails ? { data: { session: null }, error: new AuthRetryableFetchError('offline', 0) } : { data: { session: stored }, error: null }),
      updateUser: async args => { state.updates++; state.markerAtUpdate = JSON.parse(store.get(KEY) ?? 'null'); assert.deepEqual(Object.keys(args), ['password']); return update(); },
      refreshSession: async () => {
        state.refreshes++; events.push('refresh');
        if (state.onRefresh) { stored = state.onRefresh(); return { data: { session: stored }, error: null }; }
        if (state.refreshResult === 'ok') { stored = { ...stored, access_token: token({ session_id: 'sess-1', exp: farFuture(), amr: [] }) }; return { data: { session: stored }, error: null }; }
        return { data: { session: null }, error: state.refreshResult };
      },
      signOut: async opts => { state.signOuts.push(opts); events.push('signout:' + opts.scope); stored = null; return { error: null }; },
    } } },
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': fakeLifecycle,
  });
  return { service, store, events, state, marker: () => JSON.parse(store.get(KEY) ?? 'null'), queue, setStored(value) { stored = value; } };
}
const fast = { backoffMs: [1], updateTimeoutMs: 50 };
const apiError = (status, code) => new AuthApiError('rejected', status, code);

test('a 200 and a proven global logout give changed; the marker is written first and cleared last', async () => {
  const f = fixture();
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_changed');
  assert.deepEqual(f.state.markerAtUpdate, { user_id: 'u1', session_id: 'sess-1', email: 'a@example.test', flow: 'recovery', phase: 'dispatching' });
  assert.deepEqual(f.events, ['marker:dispatching', 'marker:signout_pending', 'logout', 'marker:revoked', 'signout:local', 'marker:cleared']);
  assert.equal(f.marker(), null);
});

test('confirmed rejections clear the marker and keep the session: no logout, no sign-out', async () => {
  const cases = [
    ['rejected_weak', new AuthWeakPasswordError('weak', 422, ['length'])],
    ['rejected_too_long', apiError(400, 'validation_failed')],
    ['rejected_same', apiError(422, 'same_password')],
  ];
  for (const [expected, error] of cases) {
    const f = fixture({ update: async () => ({ data: { user: null }, error }) });
    assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), expected);
    assert.equal(f.marker(), null);
    assert.equal(f.state.logoutCalls, 0);
    assert.deepEqual(f.state.signOuts, []);
  }
});

test('reauthentication_needed gives session_expired, removes the local session and clears the marker', async () => {
  const f = fixture({ update: async () => ({ data: { user: null }, error: apiError(401, 'reauthentication_needed') }) });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'session_expired');
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.equal(f.marker(), null);
  assert.equal(f.state.logoutCalls, 0);
});

test('no outcome other than a 200 is ever changed', async () => {
  const outcomes = [
    async () => ({ data: { user: null }, error: new AuthRetryableFetchError('network', 0) }),
    async () => ({ data: { user: null }, error: new AuthRetryableFetchError('server', 503) }),
    async () => ({ data: { user: null }, error: apiError(403, 'session_not_found') }),
    async () => ({ data: { user: null }, error: apiError(429, 'over_request_rate_limit') }),
    async () => { throw new Error('boom'); },
    async () => ({ data: { user: null }, error: null }), // no error and no user is no proof of a 200
    () => new Promise(() => {}), // never answers
  ];
  for (const update of outcomes) {
    const f = fixture({ update });
    assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_unknown');
    assert.equal(f.marker(), null);
    assert.equal(f.state.logoutCalls, 1);
  }
});

test('an update with no usable session sends nothing and leaves no marker', async () => {
  const f = fixture({ session: false });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'session_expired');
  assert.equal(f.state.updates, 0);
  assert.equal(f.marker(), null);
  const g = fixture({ update: async () => ({ data: { user: null }, error: new AuthSessionMissingError() }) });
  assert.equal(await g.service.updateRecoveredPassword(PASSWORD, fast), 'session_expired');
  assert.equal(g.marker(), null);
});

test('an existing marker refuses a new update and sends nothing', async () => {
  for (const phase of ['dispatching', 'signout_pending', 'revoked', 'reauth_required', 'reauth_cleanup', 'complete']) {
    const f = fixture();
    f.store.set(KEY, JSON.stringify({ user_id: 'u1', session_id: 's', email: 'a@example.test', flow: 'recovery', phase }));
    await assert.rejects(f.service.updateRecoveredPassword(PASSWORD, fast), error => !error.message.includes(PASSWORD));
    assert.equal(f.state.updates, 0);
  }
  const g = fixture();
  g.store.set(KEY, '{broken');
  await assert.rejects(g.service.updateRecoveredPassword(PASSWORD, fast));
  assert.equal(g.state.updates, 0);
});

test('the logout evidence matrix: only 204 is proven; session_gone is reauth_required; the rest retry', async () => {
  // expired: refresh once, then retry the logout
  let f = fixture({ logouts: ['expired', 'proven'] });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_changed');
  assert.equal(f.state.refreshes, 1);
  assert.equal(f.state.logoutCalls, 2);

  // session_gone: reauth_required, the dead session removed, the marker kept
  f = fixture({ logouts: ['session_gone'] });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'reauth_required');
  assert.equal(f.marker().phase, 'reauth_required');
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.ok(!f.events.includes('marker:revoked'));

  // retry x3 then proven: stays pending, never claims anything in between
  f = fixture({ logouts: ['retry', 'retry', 'retry', 'proven'] });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_changed');
  assert.deepEqual(f.events, ['marker:dispatching', 'marker:signout_pending', 'logout', 'logout', 'logout', 'logout',
    'marker:revoked', 'signout:local', 'marker:cleared']);
});

test('an expired answer right after a refresh does not loop: it backs off before the next logout, with no second refresh', async () => {
  const f = fixture({ logouts: ['expired', 'expired', 'proven'] });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, { backoffMs: [60], updateTimeoutMs: 50 }), 'signed_out_changed');
  // expired -> one refresh -> expired again -> backoff (no refresh, no immediate retry) -> logout -> proven
  assert.deepEqual(f.events, ['marker:dispatching', 'marker:signout_pending', 'logout', 'refresh', 'logout', 'logout',
    'marker:revoked', 'signout:local', 'marker:cleared']);
  assert.equal(f.state.refreshes, 1);
  assert.ok(f.state.logoutTimes[2] - f.state.logoutTimes[1] >= 50, 'the retry waited for the backoff');
});

test('a rejected refresh ends only this session: reauth_required; a failing refresh retries', async () => {
  let f = fixture({ logouts: ['expired'] });
  f.state.refreshResult = apiError(400, 'refresh_token_not_found');
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'reauth_required');
  assert.equal(f.marker().phase, 'reauth_required');

  f = fixture({ logouts: ['expired', 'expired', 'expired', 'proven'] });
  f.state.refreshResult = new AuthRetryableFetchError('offline', 0);
  const run = f.service.updateRecoveredPassword(PASSWORD, fast);
  while (f.state.refreshes < 2) await new Promise(resolve => setTimeout(resolve, 5));
  f.state.refreshResult = 'ok';
  assert.equal(await run, 'signed_out_changed');
});

test('a token expiring within 60 s is refreshed before the logout is sent', async () => {
  const soon = token({ session_id: 'sess-1', exp: Math.floor(Date.now() / 1000) + 30, amr: [] });
  const f = fixture({ accessToken: soon });
  assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_changed');
  assert.ok(f.events.indexOf('refresh') < f.events.indexOf('logout'));
  assert.equal(f.state.refreshes, 1);
});

test('the default backoff is 2, 5, 10 then 30 s', () => {
  const f = fixture();
  assert.deepEqual([...f.service.FINAL_SIGNOUT_BACKOFF_MS], [2000, 5000, 10000, 30000]);
});

test('a retry trigger wakes the running backoff instead of waiting for the timer; no second loop starts', async () => {
  const f = fixture({ logouts: ['retry', 'proven'] });
  const run = f.service.updateRecoveredPassword(PASSWORD, { backoffMs: [600000], updateTimeoutMs: 50 });
  while (f.state.logoutCalls < 1) await new Promise(resolve => setTimeout(resolve, 5));
  await new Promise(resolve => setTimeout(resolve, 20)); // now inside the backoff wait
  const resumed = f.service.resumeFinalSignOut();
  assert.equal(await resumed, 'signed_out_changed');
  assert.equal(await run, 'signed_out_changed');
  assert.equal(f.state.logoutCalls, 2);
});

test('resumeFinalSignOut follows the marker: dispatching is unknown, revoked only cleans up, others do nothing', async () => {
  const base = { user_id: 'u1', session_id: 'sess-1', email: 'a@example.test', flow: 'recovery' };
  let f = fixture();
  assert.equal(await f.service.resumeFinalSignOut(fast), null); // no marker

  f = fixture();
  f.store.set(KEY, JSON.stringify({ ...base, phase: 'dispatching' }));
  assert.equal(await f.service.resumeFinalSignOut(fast), 'signed_out_unknown');
  assert.equal(f.marker(), null);

  f = fixture();
  f.store.set(KEY, JSON.stringify({ ...base, phase: 'signout_pending', reason: 'changed' }));
  assert.equal(await f.service.resumeFinalSignOut(fast), 'signed_out_changed');

  f = fixture();
  f.store.set(KEY, JSON.stringify({ ...base, phase: 'revoked', reason: 'changed' }));
  assert.equal(await f.service.resumeFinalSignOut(fast), 'signed_out_changed');
  assert.equal(f.state.logoutCalls, 0);
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);

  for (const phase of ['reauth_required', 'reauth_cleanup', 'complete']) {
    f = fixture();
    f.store.set(KEY, JSON.stringify({ ...base, phase }));
    assert.equal(await f.service.resumeFinalSignOut(fast), null);
    assert.equal(f.marker().phase, phase);
  }
});

test('R14: the recovery modules import no Sentry, and no password, token or code reaches console, thrown messages or storage', async () => {
  // Static module graph: password-recovery.ts and every relative module it pulls in. None may import Sentry, so no Sentry hook
  // exists for a secret to reach; console is spied instead.
  const fs = require('node:fs');
  const path = require('node:path');
  const seenFiles = new Set();
  const walk = file => {
    if (seenFiles.has(file)) return;
    seenFiles.add(file);
    const source = fs.readFileSync(file, 'utf8');
    assert.ok(!/sentry/i.test(source.replace(/\/\/.*$/gm, '')), 'no Sentry reference in ' + path.basename(file));
    for (const match of source.matchAll(/(?:from|import|require\()\s*'(\.[^']*)'/g)) {
      const target = path.resolve(path.dirname(file), match[1]);
      const real = ['.ts', '.tsx'].map(ext => target + ext).find(candidate => fs.existsSync(candidate));
      if (real) walk(real);
    }
  };
  walk(path.resolve(__dirname, '..', 'lib', 'password-recovery.ts'));
  assert.ok(seenFiles.size >= 4, 'the graph was walked');

  const secrets = [PASSWORD, 'fake-refresh', goodToken, 'fake-recovery-code-123'];
  const seen = [];
  const methods = ['log', 'info', 'warn', 'error', 'debug', 'trace'];
  const originals = methods.map(m => console[m]);
  methods.forEach(m => { console[m] = (...args) => { seen.push(args); }; });
  const f = fixture({ logouts: ['retry', 'expired', 'proven'] });
  let thrown;
  try {
    assert.equal(await f.service.updateRecoveredPassword(PASSWORD, fast), 'signed_out_changed');
    f.store.set(KEY, JSON.stringify({ user_id: 'u1', session_id: 's', email: 'a@example.test', flow: 'recovery', phase: 'signout_pending' }));
    await f.service.updateRecoveredPassword(PASSWORD, fast).catch(error => { thrown = error; });
  } finally { methods.forEach((m, i) => { console[m] = originals[i]; }); }
  assert.ok(thrown, 'the refusal threw');
  const text = JSON.stringify(seen) + String(thrown.message) + JSON.stringify([...f.store.entries()]);
  for (const secret of secrets) assert.ok(!text.includes(secret), 'a secret leaked');
});

// RT-1 (red-team review 2026-12-04, KAN-196): only the session the marker names may prove the global logout. Another account's
// session (or another session) stored beside the marker, for example one a confirmation exchange wrote, is not cleanup authority:
// no global logout with it, and the marker's obligation stays (reauth_required).
const otherAccount = { access_token: token({ session_id: 'sess-b', exp: farFuture(), amr: [] }), refresh_token: 'fake-refresh-b', user: { id: 'u2', email: 'b@example.test' } };
const otherSession = { access_token: token({ session_id: 'sess-2', exp: farFuture(), amr: [] }), refresh_token: 'fake-refresh-2', user: { id: 'u1', email: 'a@example.test' } };
const pendingMarker = JSON.stringify({ user_id: 'u1', session_id: 'sess-1', email: 'a@example.test', flow: 'recovery', phase: 'signout_pending', reason: 'changed' });

test('RT-1: a stored session of another account or another session never proves the marker\'s logout; the obligation stays', async () => {
  for (const foreign of [otherAccount, otherSession]) {
    const f = fixture({ accessToken: foreign.access_token });
    f.setStored(foreign);
    f.store.set(KEY, pendingMarker);
    assert.equal(await f.service.resumeFinalSignOut(fast), 'reauth_required');
    assert.equal(f.state.logoutCalls, 0, 'no global logout with a session the marker does not name');
    assert.equal(f.marker().phase, 'reauth_required');
    assert.equal(f.marker().user_id, 'u1');
    assert.deepEqual(f.state.signOuts, [{ scope: 'local' }], 'the foreign session is removed with a local sign-out (it ends only that session), never a global logout');
  }
});

test('RT-1: a refresh that leaves another account\'s session stored is checked again before the logout', async () => {
  const expiring = token({ session_id: 'sess-1', exp: Math.floor(Date.now() / 1000) + 5, amr: [{ method: 'recovery' }] });
  const f = fixture({ accessToken: expiring });
  f.store.set(KEY, pendingMarker);
  f.state.onRefresh = () => otherAccount;
  assert.equal(await f.service.resumeFinalSignOut(fast), 'reauth_required');
  assert.equal(f.state.refreshes, 1);
  assert.equal(f.state.logoutCalls, 0);
  assert.equal(f.marker().phase, 'reauth_required');
});
