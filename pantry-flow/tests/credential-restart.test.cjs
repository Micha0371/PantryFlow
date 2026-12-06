const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred, defaultAuth } = require('./helpers.cjs');

// Package H1 / KAN-54 Task 4: the AuthProvider's restart rules for the credential marker and the ReauthRequired path, against
// fakes. Real Auth is covered by tests/integration/password-recovery.integration.ts. Fixed fake secrets only.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = claims => `${b64url({ alg: 'none' })}.${b64url(claims)}.fake-signature`;
const farFuture = () => Math.floor(Date.now() / 1000) + 3600;
const KEY = 'pf.auth.credential_op';
const sessionOf = (userId, sessionId, { amr = [], exp = farFuture() } = {}) =>
  ({ access_token: token({ session_id: sessionId, exp, amr: amr.map(method => ({ method })) }), refresh_token: 'fake-refresh', user: { id: userId, email: `${userId}@example.test` } });
const op = (phase, extra = {}) => ({ user_id: 'u1', session_id: 's0', email: 'u1@example.test', flow: 'recovery', phase, ...extra });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function fixture({ marker, rawMarker, session = null, getSession, readThrows = false, readGate = null, logouts = {}, signIns = [], backoffMs = [5] } = {}) {
  const store = new Map();
  if (marker) store.set(KEY, JSON.stringify(marker));
  if (rawMarker !== undefined) store.set(KEY, rawMarker);
  const phases = [];
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => (store.has(k) ? store.get(k) : null),
      setItem: async (k, v) => { store.set(k, v); phases.push(JSON.parse(v).phase); },
      removeItem: async k => { store.delete(k); phases.push('cleared'); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  let stored = session, authListener, appListener, restoreCalled = 0;
  const state = { calls: [], refreshes: 0, signOuts: [] };
  const queues = { global: [], others: [], local: [], ...Object.fromEntries(Object.entries(logouts).map(([k, v]) => [k, [...v]])) };
  const fakeLifecycle = { ...lifecycle, readCredentialOp: async () => { if (readGate) { const gate = readGate; readGate = null; await gate.promise; } if (readThrows) { readThrows = false; throw new Error('storage'); } return lifecycle.readCredentialOp(); }, rawLogout: async (scope, accessToken) => {
    state.calls.push({ scope, accessToken });
    const queue = queues[scope];
    const next = queue.length > 1 ? queue.shift() : queue[0] ?? 'proven';
    return typeof next === 'function' ? next() : next;
  } };
  const emit = (event, next) => authListener?.(event, next);
  const supabase = { auth: {
    // `getSession` overrides only the first call (the provider's restore); later reads answer from storage, as a recovered network would.
    getSession: () => (getSession && !restoreCalled++ ? getSession() : Promise.resolve({ data: { session: stored }, error: null })),
    onAuthStateChange: cb => { authListener = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    signInWithPassword: async () => {
      const next = signIns.length > 1 ? signIns.shift() : signIns[0];
      if (next.error) return { data: { session: null }, error: next.error };
      stored = next.session; emit('SIGNED_IN', stored);
      return { data: { session: stored, user: stored.user }, error: null };
    },
    refreshSession: async () => {
      state.refreshes++;
      stored = { ...stored, access_token: sessionOf(stored.user.id, JSON.parse(Buffer.from(stored.access_token.split('.')[1], 'base64url').toString()).session_id).access_token };
      return { data: { session: stored }, error: null };
    },
    signOut: async options => { state.signOuts.push(options); stored = null; emit('SIGNED_OUT', null); return { error: null }; },
  } };
  const stubs = { './supabase': { supabase }, 'expo-linking': { createURL: p => `pantryflowtest://${p}` }, './native-auth-crypto': { assertSecurePkce() {} }, './auth-lifecycle': fakeLifecycle,
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase } }) };
  const realRecovery = load('lib/password-recovery.ts', { ...stubs, './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }) });
  // The restart code uses the real recovery module; only the backoff is shortened so tests do not wait.
  const recovery = { ...realRecovery,
    resolveCredentialOp: o => realRecovery.resolveCredentialOp({ backoffMs, ...o }),
    resumeFinalSignOut: o => realRecovery.resumeFinalSignOut({ backoffMs, ...o }),
    resumeReauthCleanup: o => realRecovery.resumeReauthCleanup({ backoffMs, ...o }) };
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...stubs, './password-recovery': recovery,
    './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
    'react-native': { AppState: { addEventListener: (type, cb) => { appListener = cb; return { remove() {} }; } } } });
  let value, renderer;
  const renders = [];
  function Consumer() { value = useAuth(); renders.push({ loading: value.loading, phase: value.credentialOp?.phase ?? null }); return null; }
  act(() => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
  return { state, store, phases, queues, renders, emit: (event, next) => act(() => emit(event, next)), get value() { return value; }, marker: () => (store.has(KEY) ? JSON.parse(store.get(KEY)) : null),
    stored: () => stored, session: () => supabase.auth.getSession(), foreground: () => act(async () => { appListener('active'); }),
    dispose() { act(() => renderer.unmount()); } };
}
async function until(f, condition, ms = 3000) {
  const deadline = Date.now() + ms;
  while (!condition()) {
    assert.ok(Date.now() < deadline, 'condition not reached in time');
    await act(async () => { await delay(5); });
  }
}
const settled = f => until(f, () => f.value.loading === false);
const cleared = f => until(f, () => f.value.credentialOp === null && f.marker() === null);

test('every context default has no marker and no recovery session', () => {
  assert.deepEqual(defaultAuth(), { credentialOp: null, recoverySession: false });
});

test('R19: dispatching is an unknown outcome; the app resumes FinalSignOut once, tabs stay blocked until proven', async () => {
  const gate = deferred();
  const f = fixture({ marker: op('dispatching'), session: sessionOf('u1', 's0'), logouts: { global: [() => gate.promise] } });
  await settled(f);
  assert.notEqual(f.value.credentialOp, null);
  await until(f, () => f.state.calls.length === 1);
  assert.equal(f.marker().phase, 'signout_pending');
  assert.equal(f.marker().reason, 'unknown');
  assert.notEqual(f.value.credentialOp, null);
  gate.resolve('proven');
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global']);
  assert.deepEqual(f.phases, ['signout_pending', 'revoked', 'cleared']);
  assert.equal(f.stored(), null);
  assert.equal(f.value.session, null);
  f.dispose();
});

test('R19: signout_pending resumes one loop that retries until proven', async () => {
  const f = fixture({ marker: op('signout_pending', { reason: 'changed' }), session: sessionOf('u1', 's0'), logouts: { global: ['retry', 'proven'] } });
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global', 'global']);
  f.dispose();
});

test('R19: returning to the foreground ends the backoff wait of the pending logout', async () => {
  const f = fixture({ marker: op('signout_pending', { reason: 'changed' }), session: sessionOf('u1', 's0'), logouts: { global: ['retry', 'proven'] }, backoffMs: [60000] });
  await until(f, () => f.state.calls.length === 1);
  assert.notEqual(f.value.credentialOp, null);
  await f.foreground();
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global', 'global']);
  f.dispose();
});

test('R19: a foreground without a marker does nothing', async () => {
  const f = fixture({ session: sessionOf('u1', 's0') });
  await settled(f);
  await f.foreground();
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.value.credentialOp, null);
  f.dispose();
});

test('R19: revoked removes the stored session and clears the marker without another logout', async () => {
  const f = fixture({ marker: op('revoked', { reason: 'changed' }), session: sessionOf('u1', 's0') });
  await cleared(f);
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.stored(), null);
  f.dispose();
});

test('R19: reauth_required opens the sign-in state; nothing is sent and the marker stays', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), session: sessionOf('u1', 'dead') });
  await settled(f);
  await act(async () => { await delay(30); });
  assert.equal(f.value.credentialOp.phase, 'reauth_required');
  assert.equal(f.value.credentialOp.email, 'u1@example.test');
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.marker().phase, 'reauth_required');
  f.dispose();
});

test('R19: reauth_cleanup with the same account stored resumes step 2 and keeps the session', async () => {
  const gate = deferred();
  const f = fixture({ marker: op('reauth_cleanup', { replacement_session_id: 'r1' }), session: sessionOf('u1', 'r1'), logouts: { others: [() => gate.promise] } });
  await settled(f);
  assert.notEqual(f.value.credentialOp, null);
  gate.resolve('proven');
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others']);
  assert.deepEqual(f.phases, ['complete', 'cleared']);
  assert.equal(f.value.session.user.id, 'u1');
  assert.notEqual(f.stored(), null);
  f.dispose();
});

test('R19: reauth_cleanup with no stored session returns to reauth_required and keeps the marker', async () => {
  const f = fixture({ marker: op('reauth_cleanup', { replacement_session_id: 'r1' }), session: null });
  await settled(f);
  await until(f, () => f.marker().phase === 'reauth_required');
  assert.equal(f.marker().replacement_session_id, undefined);
  assert.equal(f.marker().user_id, 'u1');
  assert.deepEqual(f.state.calls, []);
  await until(f, () => f.value.credentialOp?.phase === 'reauth_required');
  f.dispose();
});

test('R19: reauth_cleanup with another account stored ends that session and never claims cleanup', async () => {
  const foreign = sessionOf('u2', 'b1');
  const f = fixture({ marker: op('reauth_cleanup', { replacement_session_id: 'r1' }), session: foreign });
  await settled(f);
  await until(f, () => f.marker()?.phase === 'reauth_required' && f.stored() === null);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['local']);
  assert.equal(f.state.calls[0].accessToken, foreign.access_token);
  assert.equal(f.marker().user_id, 'u1');
  f.dispose();
});

test('R19: a complete marker is cleared and the session stays', async () => {
  const f = fixture({ marker: op('complete'), session: sessionOf('u1', 'r1') });
  await cleared(f);
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.value.session.user.id, 'u1');
  f.dispose();
});

test('R03: a stored session whose amr contains recovery is a recovery session on a cold start', async () => {
  const f = fixture({ session: sessionOf('u1', 's0', { amr: ['otp', 'recovery'] }) });
  await settled(f);
  assert.equal(f.value.recoverySession, true);
  assert.equal(f.value.credentialOp, null);
  f.dispose();
  const g = fixture({ session: sessionOf('u1', 's0', { amr: ['password'] }) });
  await settled(g);
  assert.equal(g.value.recoverySession, false);
  g.dispose();
  const h = fixture();
  await settled(h);
  assert.equal(h.value.recoverySession, false);
  h.dispose();
});

test('signIn under reauth_required: the same account sets reauth_cleanup, then 204 completes and the user stays signed in', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u1', 'r1') }], logouts: { others: ['proven'] } });
  await settled(f);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  assert.deepEqual(f.phases, ['reauth_cleanup', 'complete', 'cleared']);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others']);
  assert.equal(f.value.credentialOp, null);
  assert.equal(f.value.session.user.id, 'u1');
  f.dispose();
});

test('R20: the wrong account is ended with a local logout, A keeps its marker and PF_REAUTH_WRONG_ACCOUNT is thrown', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u2', 'b1') }] });
  await settled(f);
  let thrown;
  await act(async () => { try { await f.value.signIn('u2@example.test', 'fake-pw'); } catch (error) { thrown = error; } });
  assert.equal(thrown.code, 'PF_REAUTH_WRONG_ACCOUNT');
  assert.deepEqual(f.state.calls.map(c => c.scope), ['local']);
  assert.equal(f.marker().phase, 'reauth_required');
  assert.equal(f.marker().user_id, 'u1');
  assert.equal(f.stored(), null);
  assert.equal(f.value.session, null);
  assert.equal(f.value.credentialOp.phase, 'reauth_required');
  f.dispose();
});

test('R20: a replacement session lost before the 204 returns to reauth_required, no retry loop, then a new sign-in completes', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u1', 'r1') }, { session: sessionOf('u1', 'r2') }], logouts: { others: ['session_gone', 'proven'] } });
  await settled(f);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  await act(async () => { await delay(30); });
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others']);
  assert.equal(f.marker().phase, 'reauth_required');
  assert.equal(f.marker().replacement_session_id, undefined);
  assert.equal(f.value.credentialOp.phase, 'reauth_required');
  assert.equal(f.stored(), null);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others', 'others']);
  assert.equal(f.marker(), null);
  assert.equal(f.value.session.user.id, 'u1');
  f.dispose();
});

test('signIn under reauth_cleanup: an expired answer refreshes the replacement and asks again', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u1', 'r1') }], logouts: { others: ['expired', 'proven'] } });
  await settled(f);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  assert.equal(f.state.refreshes, 1);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others', 'others']);
  assert.equal(f.marker(), null);
  f.dispose();
});

test('signIn under reauth_cleanup: a failed request does not block the sign-in; the cleanup retries in the background', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u1', 'r1') }], logouts: { others: ['retry', 'retry', 'proven'] }, backoffMs: [60000] });
  await settled(f);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  assert.equal(f.value.session.user.id, 'u1');
  assert.equal(f.value.credentialOp.phase, 'reauth_cleanup');
  assert.equal(f.marker().phase, 'reauth_cleanup');
  await f.foreground();
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others', 'others', 'others']);
  f.dispose();
});

test('an unreadable marker is reauth_required without user data; a sign-in ends it only after a raw others 204', async () => {
  const f = fixture({ rawMarker: '{not json', signIns: [{ session: sessionOf('u9', 'r9') }], logouts: { others: ['retry', 'retry', 'proven'] }, backoffMs: [60000] });
  await settled(f);
  assert.equal(f.value.credentialOp.phase, 'reauth_required');
  assert.equal(f.value.credentialOp.user_id, '');
  await act(async () => { await f.value.signIn('u9@example.test', 'fake-pw'); });
  assert.notEqual(f.value.credentialOp, null, 'a failed request is no evidence: the marker stays');
  assert.equal(f.marker().phase, 'reauth_cleanup');
  await f.foreground();
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others', 'others', 'others']);
  f.dispose();
});

test('signIn without any marker sends no logout', async () => {
  const f = fixture({ signIns: [{ session: sessionOf('u1', 's1') }] });
  await settled(f);
  await act(async () => { await f.value.signIn('u1@example.test', 'fake-pw'); });
  assert.deepEqual(f.state.calls, []);
  assert.deepEqual(f.phases, []);
  assert.equal(f.value.session.user.id, 'u1');
  f.dispose();
});

test('an offline cold start (the restore rejects) still resumes FinalSignOut', async () => {
  const f = fixture({ marker: op('signout_pending', { reason: 'unknown' }), session: sessionOf('u1', 's0'), getSession: async () => { throw new Error('offline'); } });
  await until(f, () => f.state.calls.length >= 1);
  assert.equal(f.state.calls[0].scope, 'global');
  f.dispose();
});

test('a restore that never answers does not hold back the FinalSignOut resume', async () => {
  const f = fixture({ marker: op('signout_pending', { reason: 'unknown' }), session: sessionOf('u1', 's0'), getSession: () => new Promise(() => {}) });
  await until(f, () => f.state.calls.length >= 1);
  assert.equal(f.state.calls[0].scope, 'global');
  f.dispose();
});

test('a failing marker read leaves no unhandled rejection and the restore result still applies', async () => {
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    const f = fixture({ session: sessionOf('u1', 's0'), readThrows: true });
    await settled(f);
    assert.equal(f.value.user.id, 'u1');
    assert.equal(f.value.error, null);
    f.dispose();
    const g = fixture({ readThrows: true, getSession: async () => { throw new Error('offline'); } });
    await settled(g);
    assert.equal(g.value.error, 'err_restore_session');
    await delay(20);
    g.dispose();
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', onUnhandled); }
});

test('a marker written to storage outside the context is picked up on the next foreground', async () => {
  const f = fixture({ session: sessionOf('u1', 's0') });
  await settled(f);
  assert.equal(f.value.credentialOp, null);
  f.store.set(KEY, JSON.stringify(op('signout_pending', { reason: 'changed' })));
  await f.foreground();
  await cleared(f);
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global']);
  f.dispose();
});

// Final review C3: INITIAL_SESSION used to settle `loading` before the first marker read had finished, so a signed-in cold start could
// render the tabs for a moment while a reauth_cleanup / complete marker was still unread.
test('C3: a session event that arrives before the first marker read finishes keeps loading true; no marker-blind tabs', async () => {
  for (const phase of ['reauth_cleanup', 'complete']) {
    const gate = deferred();
    const session = sessionOf('u1', 'r1');
    const f = fixture({ marker: op(phase, { replacement_session_id: 'r1' }), session, readGate: gate, logouts: { others: ['retry'] } });
    await f.emit('INITIAL_SESSION', session);
    await act(async () => { await delay(10); });
    assert.equal(f.value.loading, true, `${phase}: still loading while the marker is unread`);
    assert.equal(f.value.credentialOp, null);
    await act(async () => { gate.resolve(); });
    await until(f, () => f.value.loading === false);
    // A `complete` marker is cleared in the same flush, so only the phase that stays can show the order.
    const firstReady = f.renders.find(r => !r.loading);
    if (phase === 'reauth_cleanup') assert.equal(firstReady.phase, phase, `${phase}: the marker is published before loading ends (the tabs never see it unread)`);
    assert.equal(f.value.user.id, 'u1');
    f.queues.others.length = 0; // the next attempt is proven, so no retry loop outlives the test
    await cleared(f);
    f.dispose();
  }
});

test('C3: a failing first marker read still ends loading after the session event', async () => {
  const gate = deferred();
  const session = sessionOf('u1', 's0');
  const f = fixture({ session, readGate: gate, readThrows: true });
  await f.emit('INITIAL_SESSION', session);
  assert.equal(f.value.loading, true);
  await act(async () => { gate.resolve(); });
  await until(f, () => f.value.loading === false);
  assert.equal(f.value.user.id, 'u1');
  f.dispose();
});

// Re-review finding 1: a kill after the exchange stored a session under a `reauth_required` marker and before `reauthPass` wrote
// `reauth_cleanup`. The next start finds the marker plus a live session; without a restart rule the session keeps refreshing and
// every reset link redirects to sign-in. The drive removes that session locally (never a scope=others or global logout).
test('restart: a reauth_required marker with a stored session removes that session locally and keeps the marker', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), session: sessionOf('u1', 'r-orphan') });
  await settled(f);
  await until(f, () => f.stored() === null);
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.deepEqual(f.state.calls, [], 'no raw logout of any scope');
  assert.equal(f.marker().phase, 'reauth_required');
  assert.equal(f.value.credentialOp.phase, 'reauth_required');
  f.dispose();
});

test('restart: after that removal a following reset link may exchange (no session left, marker still reauth_required)', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), session: sessionOf('u1', 'r-orphan') });
  await settled(f);
  await until(f, () => f.stored() === null);
  const read = await f.session();
  assert.equal(read.data.session, null, 'exchangeRecoveryLink would see no session');
  assert.equal(f.marker().phase, 'reauth_required');
  f.dispose();
});

test('restart: a foreground drive with the marker and no session does nothing', async () => {
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }) });
  await settled(f);
  await f.foreground();
  assert.deepEqual(f.state.calls, []);
  assert.equal(f.marker().phase, 'reauth_required');
  f.dispose();
});

test('a same-account sign-in under reauth_required is never cut short by the restart rule, even with a drive queued behind it', async () => {
  const gate = deferred();
  const f = fixture({ marker: op('reauth_required', { reason: 'unknown' }), signIns: [{ session: sessionOf('u1', 'r1') }], logouts: { others: [() => gate.promise] } });
  await settled(f);
  await act(async () => { await delay(20); }); // the start-up drive has finished (it removes nothing here: no session was stored)
  const before = f.state.signOuts.length;
  let signedIn;
  await act(async () => { signedIn = f.value.signIn('u1@example.test', 'fake-pw'); await delay(10); });
  await until(f, () => f.state.calls.length === 1); // the cleanup request is open, the lock is held
  await f.foreground(); // a drive waits for the lock
  assert.equal(f.state.signOuts.length, before, 'the session is not removed while the sign-in holds the lock');
  assert.equal(f.stored().user.id, 'u1');
  await act(async () => { gate.resolve('proven'); await signedIn; });
  await act(async () => { await delay(20); });
  assert.deepEqual(f.state.calls.map(c => c.scope), ['others']);
  assert.equal(f.state.signOuts.length, before, 'the queued drive found no marker left to act on');
  assert.equal(f.marker(), null);
  assert.equal(f.value.session.user.id, 'u1');
  f.dispose();
});

// KAN-197 Task 6: the provider's own sign-out runs over this fixture's real auth-session and counting rawLogout (no marker, no resumption).
test('KAN-197: the provider sign-out sends one global logout, then removes the session on this device', async () => {
  const f = fixture({ session: sessionOf('u1', 's0') });
  await settled(f);
  let outcome;
  await act(async () => { outcome = await f.value.signOut(); });
  assert.equal(outcome, 'signed_out');
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global']);
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.equal(f.stored(), null);
  assert.equal(f.value.session, null);
  f.dispose();
});

test('KAN-197: a retry answer of the global logout ends signed out on this device only', async () => {
  const f = fixture({ session: sessionOf('u1', 's0'), logouts: { global: ['retry'] } });
  await settled(f);
  let outcome;
  await act(async () => { outcome = await f.value.signOut(); });
  assert.equal(outcome, 'local');
  assert.deepEqual(f.state.calls.map(c => c.scope), ['global']);
  assert.deepEqual(f.state.signOuts, [{ scope: 'local' }]);
  assert.equal(f.stored(), null);
  f.dispose();
});

// A reauth_required marker leaves the lock free (no FinalSignOut runs), so the sign-out reaches its own marker check at once.
// It is written after start-up, which would otherwise remove the session stored beside this marker.
test('KAN-197: a reauth_required marker refuses the provider sign-out: nothing is sent and the session is kept', async () => {
  const f = fixture({ session: sessionOf('u1', 's0') });
  await settled(f);
  f.store.set(KEY, JSON.stringify(op('reauth_required', { reason: 'unknown' })));
  await act(async () => { await assert.rejects(f.value.signOut(), /credential operation is pending/); });
  assert.equal(f.state.calls.length, 0, 'no logout was sent');
  assert.deepEqual(f.state.signOuts, []);
  assert.equal(f.stored().user.id, 'u1', 'the session is kept');
  assert.equal(f.marker().phase, 'reauth_required');
  f.dispose();
});
