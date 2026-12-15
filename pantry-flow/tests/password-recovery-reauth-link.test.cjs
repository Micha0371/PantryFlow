const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Final review finding B (controller ruling H1-12, owner 2026-12-03) and C4: a reset link opened in ReauthRequired. The exchange runs
// only with no session on the device, inside the app lock, and a recovery session of the marker's account completes the reauth cleanup
// (raw scope=others, 204) before RecoveryPending. Real Auth is covered by tests/integration/password-recovery.integration.ts.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = claims => `${b64url({ alg: 'none' })}.${b64url(claims)}.fake-signature`;
const far = () => Math.floor(Date.now() / 1000) + 3600;
const recoveryToken = (sessionId = 'rs-1') => token({ session_id: sessionId, exp: far(), amr: [{ method: 'otp' }, { method: 'recovery' }] });
const plainToken = token({ session_id: 'ps-1', exp: far(), amr: [{ method: 'otp' }] });
const KEY = 'pf.auth.credential_op';
const marker = (phase, extra = {}) => ({ user_id: 'u1', session_id: 's0', email: 'a@example.test', flow: 'recovery', phase, ...extra });

function fixture({ op = marker('reauth_required'), raw, logouts = ['proven'], exchangeUser = 'u1', redirectType = 'recovery', accessToken = recoveryToken(), lockWaitMs, failReads = [], refresh } = {}) {
  const store = new Map();
  if (raw !== undefined) store.set(KEY, raw); else if (op) store.set(KEY, JSON.stringify(op));
  const phases = [];
  const queue = [...logouts];
  let stored = null;
  const state = { exchanges: 0, logouts: [], signOuts: [], reads: 0, refreshes: 0 };
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async k => (store.has(k) ? store.get(k) : null),
      setItem: async (k, v) => { store.set(k, v); phases.push(JSON.parse(v).phase); },
      removeItem: async k => { store.delete(k); phases.push('cleared'); },
    },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const fakeLifecycle = { ...lifecycle, rawLogout: async (scope, accessTokenArg) => {
    state.logouts.push({ scope, token: accessTokenArg });
    return queue.length > 1 ? queue.shift() : queue[0];
  } };
  const realTimeout = load('lib/auth-timeout.ts');
  const supabase = { auth: {
    // failReads: 1-based getSession calls that fail (an unreadable session store, read.kind 'retry').
    getSession: async () => (failReads.includes(++state.reads) ? { data: { session: null }, error: new Error('storage read failed') } : { data: { session: stored }, error: null }),
    exchangeCodeForSession: async () => {
      state.exchanges++;
      stored = { access_token: accessToken, refresh_token: 'fake-refresh', user: { id: exchangeUser, email: 'x@example.test' } };
      return { data: { session: stored, user: stored.user, redirectType }, error: null };
    },
    // refresh(current) returns the session the SDK stores after a successful refresh (null: none is stored).
    refreshSession: async () => {
      state.refreshes++;
      if (!refresh) return { data: { session: null }, error: new Error('no refresh in this test') };
      stored = refresh(stored);
      return { data: { session: stored ?? { access_token: 'refreshed-elsewhere' } }, error: null };
    },
    signOut: async opts => { state.signOuts.push(opts.scope); stored = null; return { error: null }; },
  } };
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './auth-timeout': lockWaitMs === undefined ? realTimeout : { ...realTimeout, AUTH_FORM_TIMEOUT_MS: lockWaitMs },
    './supabase': { supabase },
    './auth-session': load('lib/auth-session.ts', { './supabase': { supabase: supabase } }),
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': fakeLifecycle,
  });
  return { service, lifecycle: fakeLifecycle, store, state, phases, queue,
    marker: () => (store.has(KEY) ? JSON.parse(store.get(KEY)) : null), session: () => stored, signIn: user => { stored = { access_token: plainToken, user: { id: user } }; } };
}
const link = { code: 'link-code' };

test('B1: no session and a reauth_required marker: the link is exchanged, and the same account cleanup (scope=others, 204) clears the marker', async () => {
  const f = fixture();
  assert.equal(await f.service.exchangeRecoveryLink(link), 'recovery');
  assert.equal(f.state.exchanges, 1);
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['others']);
  assert.equal(f.state.logouts[0].token, f.session().access_token, 'the recovery session is the cleanup authority');
  assert.deepEqual(f.phases, ['reauth_cleanup', 'complete', 'cleared']);
  assert.equal(f.marker(), null);
  assert.ok(f.session(), 'the recovery session stays for RecoveryPending');
});

test('B2: the cleanup could not be proven: the marker waits in reauth_cleanup with the recovery session, and the resume finishes it', async () => {
  const f = fixture({ logouts: ['retry', 'proven'] });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'cleanup_pending');
  assert.equal(f.marker().phase, 'reauth_cleanup');
  assert.equal(f.marker().replacement_session_id, 'rs-1');
  assert.ok(f.session());
  assert.equal(await f.service.resumeReauthCleanup({ backoffMs: [1] }), 'complete');
  assert.equal(f.marker(), null);
  assert.ok(f.session(), 'the recovery session still stays');
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['others', 'others']);
});

test('B3: the recovery session is gone before the 204: back to reauth_required, session removed, no claim', async () => {
  const f = fixture({ logouts: ['session_gone'] });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'reauth_required');
  assert.deepEqual(f.marker(), marker('reauth_required'));
  assert.equal(f.session(), null);
});

test('B4: a recovery session of another account is ended like a wrong-account sign-in; the marker stays untouched', async () => {
  const f = fixture({ exchangeUser: 'u2' });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'wrong_account');
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['local']);
  assert.deepEqual(f.state.signOuts, ['local']);
  assert.equal(f.session(), null);
  assert.deepEqual(f.marker(), marker('reauth_required'));
  assert.deepEqual(f.phases, [], 'the marker is not rewritten');
});

test('B5: an unreadable marker binds no account: any account recovery session finishes it, only the 204 clears it', async () => {
  const f = fixture({ raw: '{not json', exchangeUser: 'u9' });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'recovery');
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['others']);
  assert.equal(f.marker(), null);
  const retry = fixture({ raw: '{not json', exchangeUser: 'u9', logouts: ['retry'] });
  assert.equal(await retry.service.exchangeRecoveryLink(link), 'cleanup_pending');
  assert.equal(retry.marker().phase, 'reauth_cleanup');
});

test('B6: a marker is never cleared without the 204', async () => {
  for (const logouts of [['retry'], ['session_gone'], ['expired']]) {
    const f = fixture({ logouts });
    await f.service.exchangeRecoveryLink(link);
    assert.ok(f.marker(), `marker kept for ${logouts[0]}`);
    assert.ok(!f.phases.includes('complete') && !f.phases.includes('cleared'), logouts[0]);
  }
});

test('B7: a session on the device means no exchange, marker or not', async () => {
  const f = fixture();
  f.signIn('u1');
  assert.equal(await f.service.exchangeRecoveryLink(link), 'already_signed_in');
  assert.equal(f.state.exchanges, 0);
  assert.deepEqual(f.marker(), marker('reauth_required'));
});

test('C4: any other marker phase blocks the exchange (checked inside the lock)', async () => {
  for (const phase of ['dispatching', 'signout_pending', 'revoked', 'reauth_cleanup', 'complete']) {
    const f = fixture({ op: marker(phase) });
    assert.equal(await f.service.exchangeRecoveryLink(link), 'unknown', phase);
    assert.equal(f.state.exchanges, 0, phase);
    assert.equal(f.marker().phase, phase);
  }
});

test('a non-recovery session under a reauth_required marker is ended and never used as cleanup authority', async () => {
  const f = fixture({ redirectType: null, accessToken: plainToken });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'unknown');
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['local']);
  assert.equal(f.session(), null);
  assert.deepEqual(f.marker(), marker('reauth_required'));
});

test('C4: the wait for the app lock is bounded; the exchange is not started and the answer is unknown', async () => {
  const f = fixture({ op: null, lockWaitMs: 40 });
  let release;
  const held = f.lifecycle.withAuthLock(() => new Promise(resolve => { release = resolve; }));
  assert.equal(await f.service.exchangeRecoveryLink(link), 'unknown');
  release();
  await held;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state.exchanges, 0, 'an abandoned waiter never runs later');
});

// Re-review finding 1: a kill between the exchange and the marker write leaves a stored session beside a `reauth_required` marker.
test('B10: restart with a session beside the reauth_required marker: removed locally only, then the next link exchanges and completes', async () => {
  const f = fixture();
  f.signIn('u1'); // the session the killed run had stored
  assert.equal(await f.service.exchangeRecoveryLink(link), 'already_signed_in', 'without the restart rule the link is blocked');
  assert.equal(f.state.exchanges, 0);
  const left = await f.service.resolveCredentialOp();
  assert.equal(left.phase, 'reauth_required');
  assert.deepEqual(f.state.signOuts, ['local']);
  assert.deepEqual(f.state.logouts, [], 'no scope=others or global logout');
  assert.equal(f.session(), null);
  assert.equal(f.marker().phase, 'reauth_required');
  assert.equal(await f.service.exchangeRecoveryLink(link), 'recovery');
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['others']);
  assert.equal(f.marker(), null);
});

// KAN-286 (TEST-13): the fallbacks around the reauth cleanup that no other test reaches.
test('the session store cannot be read after the exchange: the answer is unknown, the recovery session is removed and the marker is unchanged', async () => {
  // Read 1 is the exchange's own check (no session), read 2 the cleanup's first read: it fails before the marker is advanced.
  const f = fixture({ failReads: [2] });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'unknown');
  assert.equal(f.state.exchanges, 1);
  assert.deepEqual(f.state.logouts, [], 'no cleanup was sent');
  assert.deepEqual(f.state.signOuts, ['local'], 'the recovery session is removed locally');
  assert.equal(f.session(), null);
  assert.deepEqual(f.marker(), marker('reauth_required'), 'the marker still waits for a sign-in');
  assert.deepEqual(f.phases, []);
});

test('a recovery session of another account with an expired token is refreshed once and ended with the new token, then removed', async () => {
  const refreshedToken = recoveryToken('rs-2');
  const f = fixture({ exchangeUser: 'u2', logouts: ['expired', 'proven'], refresh: current => ({ ...current, access_token: refreshedToken }) });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'wrong_account');
  assert.equal(f.state.refreshes, 1);
  assert.deepEqual(f.state.logouts.map(l => l.scope), ['local', 'local']);
  assert.notEqual(f.state.logouts[0].token, refreshedToken);
  assert.equal(f.state.logouts[1].token, refreshedToken, 'the second local logout uses the refreshed token');
  assert.deepEqual(f.state.signOuts, ['local']);
  assert.equal(f.session(), null);
  assert.deepEqual(f.marker(), marker('reauth_required'), 'the marker of the other account is untouched');
});

test('a recovery session that expires soon and is gone after its refresh sends no cleanup and goes back to reauth_required', async () => {
  const soon = token({ session_id: 'rs-1', exp: Math.floor(Date.now() / 1000) + 5, amr: [{ method: 'otp' }, { method: 'recovery' }] });
  const f = fixture({ accessToken: soon, refresh: () => null });
  assert.equal(await f.service.exchangeRecoveryLink(link), 'reauth_required');
  assert.equal(f.state.refreshes, 1);
  assert.deepEqual(f.state.logouts, [], 'no scope=others cleanup without a session');
  assert.deepEqual(f.marker(), marker('reauth_required'));
  assert.deepEqual(f.phases, ['reauth_required'], 'rewritten as reauth_required, without a replacement id');
  assert.equal(f.session(), null);
});
