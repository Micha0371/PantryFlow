const test = require('node:test');
const assert = require('node:assert/strict');
const { stallHarness, STORAGE_KEY } = require('./auth-stall-harness.cjs');

// KAN-197 (AUTH-REC-02): a refresh that never answers must not hold FinalSignOut and the lock for ever. The REAL auth-js client runs
// (single-flight refresh; getSession refreshes inside itself within 90 s of expiry); only the network and the storage are fakes.
// The stall ends the pass as 'stalled' (never stored; the marker is kept) and the next Retry starts a fresh pass under the lock.
const MARKER_KEY = 'pf.auth.credential_op';
const fast = { backoffMs: [1] };
const tokenCalls = h => h.calls.filter(c => c === 'POST /auth/v1/token').length;
const marker = h => (h.markers.has(MARKER_KEY) ? JSON.parse(h.markers.get(MARKER_KEY)) : null);
const setMarker = (h, extra = {}) => h.markers.set(MARKER_KEY, JSON.stringify({ user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'recovery',
  phase: 'signout_pending', reason: 'changed', ...extra }));
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const TIMEOUT = { timeout: 10000 };

async function stalledRun(t, options = {}, { enable = true } = {}) {
  const h = await stallHarness({ expiresIn: 75, ...options });
  setMarker(h); if (enable) t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = h.service.resumeFinalSignOut(fast);
  await (options.blockStorage ? flush() : h.refresh.entered.promise);
  t.mock.timers.tick(20000);
  return { h, run };
}

test('a refresh that never answers: stalled, marker kept, a waiter runs, one request', TIMEOUT, async t => {
  const { h, run } = await stalledRun(t);
  assert.equal(await run, 'stalled');
  assert.equal(marker(h).phase, 'signout_pending');
  assert.equal(await h.lifecycle.withAuthLock(async () => 'ran', { waitMs: 1 }), 'ran');
  assert.equal(await h.service.resumeFinalSignOut(fast), 'stalled'); // Retry: at once, no tick
  assert.equal(await h.service.resumeFinalSignOut(fast), 'stalled');
  assert.equal(tokenCalls(h), 1);
  assert.equal(h.calls.some(c => c.includes('/logout')), false);
  assert.equal(marker(h).phase, 'signout_pending');
});

test('late answer, storage untouched: rotated tokens stored, then one fresh pass finishes', TIMEOUT, async t => {
  const { h, run } = await stalledRun(t);
  assert.equal(await run, 'stalled');
  h.refresh.answer.resolve(); await h.refresh.done.promise; await flush();
  assert.equal(marker(h).phase, 'signout_pending');
  assert.equal(JSON.parse(h.store.get(STORAGE_KEY)).refresh_token, 'r2');
  assert.equal(h.session.sessionStall.pending(), false);
  assert.equal(await h.service.resumeFinalSignOut(fast), 'signed_out_changed');
  assert.equal(marker(h), null);
  assert.equal(tokenCalls(h), 1, 'the fresh pass needs no second refresh');
});

test('late answer after the store was cleared: nothing is stored, the marker is kept; the next pass is reauth_required', TIMEOUT, async t => {
  const { h, run } = await stalledRun(t);
  assert.equal(await run, 'stalled');
  h.store.delete(STORAGE_KEY);
  h.refresh.answer.resolve(); await flush();
  assert.equal(h.store.has(STORAGE_KEY), false, 'the late answer must not bring a session back');
  assert.equal(marker(h).phase, 'signout_pending');
  assert.equal(h.session.sessionStall.pending(), false);
  assert.equal(await h.service.resumeFinalSignOut(fast), 'reauth_required');
  assert.equal(marker(h).phase, 'reauth_required');
});

test('late answer after another session was stored: it is not overwritten and the marker is kept', TIMEOUT, async t => {
  const { h, run } = await stalledRun(t);
  assert.equal(await run, 'stalled');
  const other = JSON.parse(h.store.get(STORAGE_KEY)); other.refresh_token = 'other-r';
  h.store.set(STORAGE_KEY, JSON.stringify(other));
  h.refresh.answer.resolve(); await flush();
  assert.equal(JSON.parse(h.store.get(STORAGE_KEY)).refresh_token, 'other-r');
  assert.equal(marker(h).phase, 'signout_pending');
  assert.equal(h.session.sessionStall.pending(), false);
});

test('blocked storage: stalled, marker kept, a waiter runs, no token request, a fresh pass finishes once released', TIMEOUT, async t => {
  const { h, run } = await stalledRun(t, { expiresIn: 3600, blockStorage: true });
  assert.equal(await run, 'stalled');
  assert.equal(marker(h).phase, 'signout_pending');
  assert.equal(await h.lifecycle.withAuthLock(async () => 'ran', { waitMs: 1 }), 'ran');
  assert.equal(await h.service.resumeFinalSignOut(fast), 'stalled');
  h.storageRead.resolve(); await flush();
  assert.equal(tokenCalls(h), 0);
  assert.equal(h.calls.some(c => c.includes('/logout')), false);
  assert.equal(await h.service.resumeFinalSignOut(fast), 'signed_out_changed');
  assert.equal(marker(h), null);
});

test('a fresh harness (a restart) with the same marker ends stalled again', TIMEOUT, async t => {
  const { run } = await stalledRun(t);
  assert.equal(await run, 'stalled');
  const { h: again, run: second } = await stalledRun(t, {}, { enable: false }); // a new installation: its own client, handle and module state
  assert.equal(await second, 'stalled');
  assert.equal(marker(again).phase, 'signout_pending');
  assert.equal(tokenCalls(again), 1);
});

test('a fresh harness with the same marker is reauth_required when the refresh answers 400', TIMEOUT, async t => {
  const h = await stallHarness({ expiresIn: 30 }); setMarker(h); t.mock.timers.enable({ apis: ['setTimeout'] });
  h.refresh.answer.resolve(400);
  assert.equal(await h.service.resumeFinalSignOut(fast), 'reauth_required');
  assert.equal(marker(h).phase, 'reauth_required');
  assert.equal(tokenCalls(h), 1);
});

test('reauthPass under a stall: resumeReauthCleanup stays pending and the lock is free between attempts', TIMEOUT, async t => {
  const h = await stallHarness({ expiresIn: 75 }); setMarker(h, { phase: 'reauth_cleanup', replacement_session_id: 's1', reason: undefined });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let result; const run = h.service.resumeReauthCleanup(fast).then(r => { result = r; });
  await h.refresh.entered.promise; t.mock.timers.tick(20000); await flush();
  assert.equal(await h.lifecycle.withAuthLock(async () => 'ran', { waitMs: 1 }), 'ran');
  assert.equal(result, undefined);
  t.mock.timers.tick(1); await flush(); // the next attempt: stalled at once, retry again
  assert.equal(await h.lifecycle.withAuthLock(async () => 'ran', { waitMs: 1 }), 'ran');
  assert.equal(result, undefined);
  assert.equal(tokenCalls(h), 1);
  h.refresh.answer.resolve(); await h.refresh.done.promise; await flush();
  t.mock.timers.tick(1); await run;
  assert.equal(result, 'complete');
  assert.equal(marker(h), null);
});

// The paths below are not reachable through the real client (a stored session that expires soon stalls in the read first), so
// lib/auth-session is replaced by its own functions with scripted answers. They pin every `stalled` branch of the two loops.
const { load } = require('./helpers.cjs');
function scripted(h, { reads, refreshes = [], removals = [], rawLogout = async () => 'proven' }) {
  const state = { reads: 0, refreshes: 0, removals: 0 };
  const next = (list, key) => { const value = list[Math.min(state[key], list.length - 1)]; state[key]++; return value; };
  const auth = { ...h.session,
    readStoredSession: async () => next(reads, 'reads'),
    refreshStored: async () => next(refreshes, 'refreshes'),
    removeLocalSession: async () => next(removals, 'removals') };
  const service = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: p => `pantryflowtest://${p}` }, './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: h.client }, './auth-session': auth,
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': { ...h.lifecycle, rawLogout },
  });
  return { service, state };
}
const session = h => ({ kind: 'session', accessToken: h.token, userId: 'u1' });
const slow = { backoffMs: [1e9] }; // a backoff would never end: a stalled pass must not enter it

test('FinalSignOut: a stalled refresh ends the pass at once, marker kept, no backoff', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 30 }); setMarker(h);
  const { service, state } = scripted(h, { reads: [session(h)], refreshes: ['stalled'] });
  assert.equal(await service.resumeFinalSignOut(slow), 'stalled');
  assert.equal(marker(h).phase, 'signout_pending'); assert.equal(state.refreshes, 1);
});

test('FinalSignOut: a stalled read after the refresh ends the pass at once', TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 30 }); setMarker(h);
  const { service } = scripted(h, { reads: [session(h), { kind: 'stalled' }], refreshes: ['ok'] });
  assert.equal(await service.resumeFinalSignOut(slow), 'stalled');
  assert.equal(marker(h).phase, 'signout_pending');
});

test('FinalSignOut: a stalled refresh after an expired logout answer ends the pass at once', TIMEOUT, async () => {
  const h = await stallHarness(); setMarker(h);
  const { service } = scripted(h, { reads: [session(h)], refreshes: ['stalled'], rawLogout: async () => 'expired' });
  assert.equal(await service.resumeFinalSignOut(slow), 'stalled');
  assert.equal(marker(h).phase, 'signout_pending');
});

test('FinalSignOut: a stalled local removal in the revoked phase ends the pass at once, marker kept', TIMEOUT, async () => {
  const h = await stallHarness(); setMarker(h, { phase: 'revoked' });
  const { service } = scripted(h, { reads: [session(h)], removals: ['stalled'] });
  assert.equal(await service.resumeFinalSignOut(slow), 'stalled');
  assert.equal(marker(h).phase, 'revoked');
});

test('FinalSignOut: a kept local removal in the revoked phase is not stalled: it backs off', TIMEOUT, async t => {
  const h = await stallHarness(); setMarker(h, { phase: 'revoked' }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const { service, state } = scripted(h, { reads: [session(h)], removals: ['kept', 'gone'] });
  const run = service.resumeFinalSignOut({ backoffMs: [5] });
  await flush(); assert.equal(state.removals, 1); t.mock.timers.tick(5);
  assert.equal(await run, 'signed_out_changed'); assert.equal(marker(h), null);
});

for (const [name, script] of [
  ['a stalled refresh', { reads: [session], refreshes: ['stalled'] }],
  ['a stalled read after the refresh', { reads: [session, { kind: 'stalled' }], refreshes: ['ok'] }],
]) test(`reauthPass: ${name} is retry, marker kept`, TIMEOUT, async () => {
  const h = await stallHarness({ expiresIn: 30 }); setMarker(h, { phase: 'reauth_required', reason: undefined });
  const reads = script.reads.map(r => (typeof r === 'function' ? r(h) : r));
  const { service } = scripted(h, { ...script, reads });
  assert.equal(await service.reauthSignInStep(), 'retry');
  assert.equal(marker(h).phase, 'reauth_required');
});

test('reauthPass: a stalled refresh after an expired answer is retry', TIMEOUT, async () => {
  const h = await stallHarness(); setMarker(h, { phase: 'reauth_required', reason: undefined });
  const { service } = scripted(h, { reads: [session(h)], refreshes: ['stalled'], rawLogout: async () => 'expired' });
  assert.equal(await service.reauthSignInStep(), 'retry');
});

// Task 4: the remaining session reads under the lock (exchange, the update's own read, signOutLocal, confirmEmail) are bounded too.
// A blocked storage read stalls the read; every one of them answers without starting anything that would queue behind it.
async function stalledRead(t, call) {
  const h = await stallHarness({ blockStorage: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = call(h);
  await flush();
  t.mock.timers.tick(20000);
  return { h, run };
}
const confirmationOn = h => load('lib/email-confirmation.ts', {
  'expo-linking': { createURL: p => `pantryflowtest://${p}` }, './native-auth-crypto': { assertSecurePkce() {} }, './email-shape': load('lib/email-shape.ts'),
  './supabase': { supabase: h.client }, './auth-session': h.session, './auth-lifecycle': h.lifecycle,
});

test('exchangeRecoveryLink: a stalled session read is unknown and sends no exchange', TIMEOUT, async t => {
  const { h, run } = await stalledRead(t, x => x.service.exchangeRecoveryLink({ code: 'link-code' }));
  assert.equal(await run, 'unknown');
  assert.equal(tokenCalls(h), 0, 'no grant_type=pkce request');
  assert.equal(marker(h), null);
});

test('updateRecoveredPassword: a stalled session read is not_sent: no marker, no PUT', TIMEOUT, async t => {
  const { h, run } = await stalledRead(t, x => x.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { updateTimeoutMs: 50 }));
  assert.equal(await run, 'not_sent');
  assert.equal(marker(h), null);
  assert.equal(h.calls.some(c => c.startsWith('PUT ')), false);
});

test('updateRecoveredPassword: a failed session read (no stall) is not_sent: no marker, no PUT', TIMEOUT, async () => {
  const h = await stallHarness();
  h.failStorageNow();
  assert.equal(await h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { updateTimeoutMs: 50 }), 'not_sent');
  assert.equal(marker(h), null);
  assert.equal(h.calls.some(c => c.startsWith('PUT ')), false);
});

test('signOutLocal: a stalled session read rejects and sends no logout', TIMEOUT, async t => {
  const { h, run } = await stalledRead(t, x => x.service.signOutLocal());
  await assert.rejects(run);
  assert.equal(h.calls.some(c => c.includes('/logout')), false);
});

test('confirmEmail: a stalled session read rejects and sends no exchange', TIMEOUT, async t => {
  const { h, run } = await stalledRead(t, x => confirmationOn(x).confirmEmail({ code: 'link-code' }));
  await assert.rejects(run, /Session read timed out/);
  assert.equal(tokenCalls(h), 0);
});

test('confirmEmail: a failed session read rejects with its own message and sends no exchange', TIMEOUT, async () => {
  const h = await stallHarness();
  h.failStorageNow();
  await assert.rejects(confirmationOn(h).confirmEmail({ code: 'link-code' }), /Session read failed/);
  assert.equal(tokenCalls(h), 0);
});

test('exchangeRecoveryLink: a failed session read (no stall) is unknown and sends no exchange', TIMEOUT, async () => {
  const h = await stallHarness();
  let exchanges = 0;
  const real = h.client.auth.exchangeCodeForSession.bind(h.client.auth);
  h.client.auth.exchangeCodeForSession = code => { exchanges++; return real(code); };
  h.failStorageNow();
  assert.equal(await h.service.exchangeRecoveryLink({ code: 'link-code' }), 'unknown');
  assert.equal(exchanges, 0, 'the SDK exchange is never called');
});
