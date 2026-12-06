const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred, signOutBoundary } = require('./helpers.cjs');
const { stallHarness } = require('./auth-stall-harness.cjs');

// KAN-197 Task 6 (KAN-117 F3): the provider's sign-out is global, and falls back to this device when the logout is not proven.
// Provider tests over a stateful fake `auth` plus the REAL auth-session; `rawLogout` is a counting stub (see signOutBoundary).
const KEY = 'pf.auth.credential_op';
const sessionOf = id => ({ access_token: `tok-${id}`, refresh_token: 'r', user: { id, email: `${id}@example.test` } });
const mountExtras = { './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
  'expo-linking': { createURL: () => 'pantryflow://auth/callback' }, './native-auth-crypto': { assertSecurePkce() {} } };

function fixture({ saved = sessionOf('u1'), answer, signOutFails = false, signOutHangs = false, getSessionAfterRestore } = {}) {
  let current = saved, listener;
  const state = { signOuts: [], restoreCalls: 0 };
  const auth = {
    getSession: () => (state.restoreCalls++ === 0 ? Promise.resolve({ data: { session: current }, error: null })
      : getSessionAfterRestore ? getSessionAfterRestore() : Promise.resolve({ data: { session: current }, error: null })),
    onAuthStateChange: cb => { listener = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async options => { state.signOuts.push(options); if (signOutFails) return { error: new Error('offline') }; current = null; if (signOutHangs) await new Promise(() => {}); return { error: null }; },
  };
  const b = signOutBoundary(auth, { answer });
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...b.stubs, ...mountExtras });
  let value, renderer;
  function Consumer() { value = useAuth(); return null; }
  return { ...b, state, get value() { return value; }, get current() { return current; },
    async mount() { await act(async () => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); }); },
    dispose() { act(() => renderer.unmount()); } };
}
const marker = { user_id: 'u1', session_id: 's0', email: 'u1@example.test', flow: 'recovery', phase: 'signout_pending' };

test('a proven global logout returns signed_out and clears the session', async () => {
  const f = fixture();
  await f.mount();
  assert.equal(f.value.user.id, 'u1');
  let outcome;
  await act(async () => { outcome = await f.value.signOut(); });
  assert.equal(outcome, 'signed_out');
  assert.deepEqual(f.logouts, [{ scope: 'global', accessToken: 'tok-u1' }]);
  assert.equal(f.current, null);
  assert.equal(f.value.session, null);
  f.dispose();
});

test('a session that is already gone returns signed_out and sends no logout', async () => {
  const f = fixture({ saved: null });
  await f.mount();
  let outcome;
  await act(async () => { outcome = await f.value.signOut(); });
  assert.equal(outcome, 'signed_out');
  assert.equal(f.logouts.length, 0);
  assert.deepEqual(f.state.signOuts, []);
  f.dispose();
});

test('an unproven logout (retry) removes the session on this device only and returns local', async () => {
  const f = fixture({ answer: () => 'retry' });
  await f.mount();
  let outcome;
  await act(async () => { outcome = await f.value.signOut(); });
  assert.equal(outcome, 'local');
  assert.equal(f.logouts.length, 1);
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.equal(f.current, null);
  assert.equal(f.value.session, null);
  f.dispose();
});

test('an expired token answer also falls back to this device, and a gone session answer is a plain sign-out', async () => {
  const expired = fixture({ answer: () => 'expired' });
  await expired.mount();
  let outcome;
  await act(async () => { outcome = await expired.value.signOut(); });
  assert.equal(outcome, 'local');
  expired.dispose();
  const gone = fixture({ answer: () => 'session_gone' });
  await gone.mount();
  await act(async () => { outcome = await gone.value.signOut(); });
  assert.equal(outcome, 'signed_out');
  assert.deepEqual(gone.state.signOuts, [{ scope: 'local' }]);
  gone.dispose();
});

test('a credential marker blocks the sign-out: nothing is sent, nothing is removed (and without a marker the same sign-out runs)', async () => {
  const control = fixture();
  await control.mount();
  await act(async () => { assert.equal(await control.value.signOut(), 'signed_out'); });
  control.dispose();
  const f = fixture();
  await f.storage.setItem(KEY, JSON.stringify(marker));
  await f.mount();
  await act(async () => { await assert.rejects(f.value.signOut(), /credential operation is pending/); });
  assert.equal(f.logouts.length, 0);
  assert.deepEqual(f.state.signOuts, []);
  assert.equal(f.current.user.id, 'u1', 'the session is still stored');
  f.dispose();
});

test('a removal the store does not confirm rejects instead of reporting a sign-out', async () => {
  const f = fixture({ signOutFails: true });
  await f.mount();
  await act(async () => { await assert.rejects(f.value.signOut(), /did not remove the session/); });
  assert.equal(f.value.user.id, 'u1');
  f.dispose();
});

test('a stalled session read rejects and starts nothing (no logout, no SDK sign-out)', async () => {
  const f = fixture({ getSessionAfterRestore: () => new Promise(() => {}) });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await f.mount();
    let settled;
    await act(async () => {
      settled = f.value.signOut().then(() => 'resolved', error => error.message);
      for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); // the lock is held and the read has started
      mock.timers.tick(20000);
    });
    // The message pins step 2: without it the removal's own probe would also refuse, but only after the logout wait started.
    assert.match(await settled, /session read is stalled/);
    assert.equal(f.logouts.length, 0);
    assert.deepEqual(f.state.signOuts, []);
    assert.equal(f.value.user.id, 'u1');
  } finally { f.dispose(); mock.timers.reset(); }
});

// The SDK removes the stored session first and then sends the local logout request; a request that never answers is waited for 2 s
// (LOCAL_FALLBACK_WAIT_MS) after an unproven global logout, not 20 s.
test('the fallback waits 2 s for a hanging local logout request, then ends local', async () => {
  const f = fixture({ answer: () => 'retry', signOutHangs: true });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await f.mount();
    let outcome;
    await act(async () => { outcome = f.value.signOut().then(v => v, e => e.message); });
    await act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); mock.timers.tick(1999); });
    await act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); });
    assert.deepEqual(f.state.signOuts, [{ scope: 'local' }], 'the local logout request is on the wire');
    const early = await Promise.race([outcome, new Promise(resolve => setImmediate(() => resolve('pending')))]);
    assert.equal(early, 'pending', 'still waiting at 1999 ms');
    await act(async () => { mock.timers.tick(1); for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); });
    assert.equal(await Promise.race([outcome, new Promise(resolve => setImmediate(() => resolve('pending')))]), 'local', 'ends local at 2000 ms');
    assert.equal(f.value.session, null);
  } finally { f.dispose(); mock.timers.reset(); }
});

// The local logout request proves nothing after a proven global logout either, so it is not waited for 20 s there (KAN-197 final review M2).
test('after a proven global logout a hanging local logout request is waited for 2 s, then ends signed_out', async () => {
  const f = fixture({ signOutHangs: true });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await f.mount();
    let outcome;
    await act(async () => { outcome = f.value.signOut().then(v => v, e => e.message); });
    await act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); mock.timers.tick(1999); });
    await act(async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); });
    assert.deepEqual(f.logouts, [{ scope: 'global', accessToken: 'tok-u1' }]);
    assert.deepEqual(f.state.signOuts, [{ scope: 'local' }], 'the local logout request is on the wire');
    assert.equal(await Promise.race([outcome, new Promise(resolve => setImmediate(() => resolve('pending')))]), 'pending', 'still waiting at 1999 ms');
    await act(async () => { mock.timers.tick(1); for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve)); });
    assert.equal(await Promise.race([outcome, new Promise(resolve => setImmediate(() => resolve('pending')))]), 'signed_out', 'ends at 2000 ms');
    assert.equal(f.value.session, null);
  } finally { f.dispose(); mock.timers.reset(); }
});

test('a global logout that answers late with retry still ends signed out on this device only', async () => {
  const late = deferred();
  const f = fixture({ answer: () => late.promise });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await f.mount();
    let outcome;
    await act(async () => { outcome = f.value.signOut().then(v => v); });
    await act(async () => { late.resolve('retry'); });
    assert.equal(await outcome, 'local');
    assert.equal(f.value.session, null);
  } finally { f.dispose(); mock.timers.reset(); }
});

// The real auth-js client with a refresh that fails with a retryable error (503). auth-js retries it for about 25 s and then answers
// from the cached failure for 60 s, so the second tap ends signed out on this device (Fable answer 1, tasks 4-7 analysis).
const flushAll = async () => { for (let i = 0; i < 10; i++) await new Promise(resolve => setImmediate(resolve)); };
for (const expiresIn of [75, -10]) {
  test(`second tap after a stalled refresh (token expires in ${expiresIn} s): the first tap fails, a tap while pending fails at once, the next signs out locally`, async () => {
    mock.timers.enable({ apis: ['setTimeout', 'Date'] });
    let renderer;
    try {
      const h = await stallHarness({ expiresIn });
      const tokenCalls = () => h.calls.filter(call => call === 'POST /auth/v1/token').length;
      const logoutCalls = () => h.calls.filter(call => call.startsWith('POST /auth/v1/logout')).length;
      const rawLogouts = [];
      const providerAuth = { getSession: async () => ({ data: { session: null }, error: null }), onAuthStateChange: cb => h.client.auth.onAuthStateChange(cb) };
      const boundary = require('./helpers.cjs').authProviderBoundary();
      const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...boundary, ...mountExtras, './supabase': { supabase: { auth: providerAuth } },
        './auth-session': h.session, './auth-lifecycle': { ...h.lifecycle, rawLogout: async (scope, accessToken) => { rawLogouts.push(scope); return 'retry'; } } });
      let value;
      function Consumer() { value = useAuth(); return null; }
      await act(async () => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
      h.refresh.answer.resolve(503);

      let tap1;
      await act(async () => {
        tap1 = value.signOut().then(() => 'resolved', () => 'rejected');
        for (const ms of [200, 400, 800, 1600, 3200, 6400, 7400]) { await flushAll(); mock.timers.tick(ms); }
        await flushAll();
      });
      assert.equal(await tap1, 'rejected', 'tap 1 ends in an error at 20 s');
      assert.equal(h.session.sessionStall.pending(), true);
      assert.equal(tokenCalls(), 7);
      assert.equal(logoutCalls(), 0);
      assert.ok(h.store.size > 0, 'the store is kept');

      let tapWhilePending;
      await act(async () => { tapWhilePending = await value.signOut().then(() => 'resolved', () => 'rejected'); });
      assert.equal(tapWhilePending, 'rejected');
      assert.equal(tokenCalls(), 7, 'no new token call');
      assert.equal(logoutCalls(), 0);

      await act(async () => { mock.timers.tick(5400); await flushAll(); });
      assert.equal(h.session.sessionStall.pending(), false);
      assert.equal(tokenCalls(), 8);

      let tap2;
      await act(async () => { tap2 = await value.signOut(); });
      assert.equal(tap2, 'local');
      assert.equal(tokenCalls(), 8, 'no new token call');
      assert.equal(h.store.size, 0, 'the store is empty');
      assert.equal(rawLogouts.length, expiresIn === 75 ? 1 : 0);
      assert.equal(logoutCalls(), expiresIn === 75 ? 1 : 0);
    } finally { if (renderer) act(() => renderer.unmount()); mock.timers.reset(); }
  });
}
