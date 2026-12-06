const test = require('node:test');
const assert = require('node:assert/strict');
const { stallHarness, STORAGE_KEY } = require('./auth-stall-harness.cjs');

// KAN-197 (AUTH-REC-02): a session read or refresh that never answers is no longer waited for after SESSION_STALL_MS, and nothing
// that would queue behind it is started while it is pending. The REAL auth-js client runs (its refresh is single-flight, and
// getSession refreshes inside itself within 90 s of expiry); only the network and the storage are fakes.
const tokenCalls = h => h.calls.filter(c => c === 'POST /auth/v1/token').length;

for (const secs of [75, 30]) test(`nothing is started behind a stalled read (${secs} s to expiry)`, async t => {
  const h = await stallHarness({ expiresIn: secs }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = h.session.readStoredSession(); await h.refresh.entered.promise;
  t.mock.timers.tick(19999); assert.equal(h.session.sessionStall.pending(), false);
  t.mock.timers.tick(1); assert.deepEqual(await read, { kind: 'stalled' });
  assert.deepEqual(await h.session.readStoredSession(), { kind: 'stalled' }); // at once, no tick
  assert.equal(await h.session.refreshStored(), 'stalled');
  assert.equal(await h.session.removeLocalSession(), 'stalled');
  h.refresh.answer.resolve(); await h.refresh.done.promise;
  assert.equal(tokenCalls(h), 1);
  assert.equal(h.calls.some(c => c.includes('/logout')), false);
  assert.equal(JSON.parse(h.store.get(STORAGE_KEY)).refresh_token, 'r2');
  assert.equal(h.session.sessionStall.pending(), false);
});

test('a refresh that never answers stalls refreshStored and starts no second request', async t => {
  const h = await stallHarness(); t.mock.timers.enable({ apis: ['setTimeout'] });
  const refreshed = h.session.refreshStored(); await h.refresh.entered.promise;
  t.mock.timers.tick(20000); assert.equal(await refreshed, 'stalled');
  assert.equal(await h.session.refreshStored(), 'stalled');
  h.refresh.answer.resolve(); await h.refresh.done.promise;
  assert.equal(tokenCalls(h), 1);
});

test('a blocked storage read stalls the same way and starts no token request', async t => {
  const h = await stallHarness({ blockStorage: true }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = h.session.readStoredSession();
  t.mock.timers.tick(20000); assert.deepEqual(await read, { kind: 'stalled' });
  assert.equal(h.session.sessionStall.pending(), true);
  assert.equal(await h.session.refreshStored(), 'stalled');
  assert.equal(await h.session.removeLocalSession(), 'stalled');
  h.storageRead.resolve(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(tokenCalls(h), 0);
  assert.equal(h.calls.some(c => c.includes('/logout')), false);
  assert.equal(h.session.sessionStall.pending(), false);
});

test('a subscriber is called exactly twice: when the call stalls and when it settles', async t => {
  const h = await stallHarness({ expiresIn: 30 }); t.mock.timers.enable({ apis: ['setTimeout'] });
  let notified = 0; const unsubscribe = h.session.sessionStall.subscribe(() => { notified += 1; });
  const read = h.session.readStoredSession(); await h.refresh.entered.promise;
  assert.equal(notified, 0);
  t.mock.timers.tick(20000); await read; assert.equal(notified, 1);
  await h.session.readStoredSession(); await h.session.refreshStored(); assert.equal(notified, 1, 'a call refused behind the handle changes nothing');
  h.refresh.answer.resolve(); await h.refresh.done.promise;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(notified, 2); assert.equal(h.session.sessionStall.pending(), false);
  unsubscribe();
});

test('an error answer in time is retry, not stalled, and sets no handle', async t => {
  const h = await stallHarness({ expiresIn: -10 }); t.mock.timers.enable({ apis: ['setTimeout'] });
  let notified = 0; h.session.sessionStall.subscribe(() => { notified += 1; });
  const read = h.session.readStoredSession(); await h.refresh.entered.promise;
  h.refresh.answer.resolve(400);
  assert.deepEqual(await read, { kind: 'retry' });
  assert.equal(h.session.sessionStall.pending(), false); assert.equal(notified, 0);
});

test('a call that answers in time returns its session and sets no handle', async t => {
  const h = await stallHarness(); t.mock.timers.enable({ apis: ['setTimeout'] });
  const read = await h.session.readStoredSession();
  assert.equal(read.kind, 'session'); assert.equal(read.userId, 'u1');
  assert.equal(h.session.sessionStall.pending(), false);
});

// Owner decision 13:32: the 2 s bound covers only the wait for the logout request, never a session read.
test('the 2 s bound covers only the logout request: a probe read released after 5 s is not stalled', async t => {
  const h = await stallHarness({ blockStorage: true }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const removal = h.session.removeLocalSession(2000);
  t.mock.timers.tick(5000); // longer than the 2 s bound, shorter than SESSION_STALL_MS
  h.storageRead.resolve();
  assert.equal(await removal, 'gone');
  assert.equal(h.calls.includes('POST /auth/v1/logout'), true);
  assert.equal(h.session.sessionStall.pending(), false);
});

test('the 2 s bound ends the wait for a hanging logout request, which is not a handle', async t => {
  const h = await stallHarness({ hangLogout: true }); t.mock.timers.enable({ apis: ['setTimeout'] });
  let result; const removal = h.session.removeLocalSession(2000).then(r => { result = r; });
  await h.logoutEntered.promise; // the probe is done; the logout request is on the wire
  t.mock.timers.tick(1999); await new Promise(resolve => setImmediate(resolve)); assert.equal(result, undefined);
  t.mock.timers.tick(1); await removal;
  assert.equal(result, 'gone'); assert.equal(h.session.sessionStall.pending(), false);
});

test('the 2 s bound does not shorten the closing read: it released after 5 s is not stalled', async t => {
  const h = await stallHarness({ gateLogout: true }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const removal = h.session.removeLocalSession(2000);
  await h.logoutEntered.promise; h.blockStorageNow(); h.logoutGate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(5000); h.storageRead.resolve();
  assert.equal(await removal, 'gone');
});

test('a throwing listener changes nothing: the stall is still reported and later listeners are still called', async t => {
  const h = await stallHarness({ expiresIn: 30 }); t.mock.timers.enable({ apis: ['setTimeout'] });
  const unhandled = []; const onUnhandled = reason => unhandled.push(reason); process.on('unhandledRejection', onUnhandled);
  t.after(() => process.off('unhandledRejection', onUnhandled));
  let notified = 0;
  h.session.sessionStall.subscribe(() => { throw new Error('listener failure'); });
  h.session.sessionStall.subscribe(() => { notified += 1; });
  const read = h.session.readStoredSession(); await h.refresh.entered.promise;
  t.mock.timers.tick(20000);
  assert.deepEqual(await read, { kind: 'stalled' });
  assert.equal(notified, 1);
  h.refresh.answer.resolve(); await h.refresh.done.promise;
  await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  assert.equal(notified, 2); assert.equal(h.session.sessionStall.pending(), false);
  assert.deepEqual(unhandled, []);
});

test('a storage read that rejects is retry, not stalled, and sets no handle', async t => {
  const h = await stallHarness(); t.mock.timers.enable({ apis: ['setTimeout'] });
  h.failStorageNow();
  assert.deepEqual(await h.session.readStoredSession(), { kind: 'retry' });
  assert.equal(h.session.sessionStall.pending(), false);
});

// Outstanding stalls are counted: two calls that both passed the entry check before either timed out must both settle before
// pending() turns false, and a subscriber hears only the 0 to 1 and 1 to 0 transitions. Own getSession gates give the settle order.
for (const order of [[0, 1], [1, 0]]) test(`two overlapping stalled calls: pending until the last settles (settle order ${order})`, async t => {
  const { load, deferred } = require('./helpers.cjs');
  const gates = [deferred(), deferred()]; let started = 0;
  const session = load('lib/auth-session.ts', { './supabase': { supabase: { auth: { getSession: () => gates[started++].promise } } } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let notified = 0; const unsubscribe = session.sessionStall.subscribe(() => { notified += 1; });
  const reads = [session.readStoredSession(), session.readStoredSession()]; // both pass the entry check before either times out
  assert.equal(started, 2);
  t.mock.timers.tick(20000);
  assert.deepEqual(await Promise.all(reads), [{ kind: 'stalled' }, { kind: 'stalled' }]);
  assert.equal(notified, 1, 'only the 0 to 1 transition is announced');
  assert.deepEqual(await session.readStoredSession(), { kind: 'stalled' }); assert.equal(started, 2, 'a new call behind the stalls starts nothing');
  gates[order[0]].resolve({ data: { session: null }, error: null }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.sessionStall.pending(), true, 'one stalled call is still outstanding');
  assert.equal(notified, 1);
  gates[order[1]].resolve({ data: { session: null }, error: null }); await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.sessionStall.pending(), false); assert.equal(notified, 2, 'stall, settle');
  unsubscribe();
});
