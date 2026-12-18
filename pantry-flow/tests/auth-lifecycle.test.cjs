const test = require('node:test');
const assert = require('node:assert/strict');
const { load, deferred } = require('./helpers.cjs');

const URL_BASE = 'https://project.example.test';
const KEY = 'fake-anon-key';
// Fixed fake tokens: the payload is the only part the code reads.
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = claims => `${b64url({ alg: 'none' })}.${b64url(claims)}.fake-signature`;

function fixture(fetchImpl) {
  const store = new Map();
  const failing = { read: false };
  const calls = [];
  const storage = {
    getItem: async key => { if (failing.read) throw new Error('storage unavailable'); return store.has(key) ? store.get(key) : null; },
    setItem: async (key, value) => { store.set(key, value); },
    removeItem: async key => { store.delete(key); },
  };
  const realFetch = globalThis.fetch;
  const service = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': storage,
    './supabase-config': { supabaseConfig: () => ({ url: URL_BASE, anonKey: KEY }) },
  });
  // The service reads fetch at call time; each fixture installs its own through withFetch.
  async function withFetch(run) {
    globalThis.fetch = async (url, init) => { calls.push({ url, init }); return fetchImpl(url, init); };
    try { return await run(); } finally { globalThis.fetch = realFetch; }
  }
  return { service, store, failing, calls, withFetch };
}
const reply = (status, body) => async () => new Response(body === undefined ? null : JSON.stringify(body), { status });

test('the lock runs operations one at a time in arrival order', async () => {
  const { service } = fixture();
  const events = [];
  const first = deferred();
  const a = service.withAuthLock(async () => { events.push('a start'); await first.promise; events.push('a end'); return 'A'; });
  const b = service.withAuthLock(async () => { events.push('b start'); return 'B'; });
  const c = service.withAuthLock(async () => { events.push('c start'); return 'C'; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['a start']);
  first.resolve();
  assert.deepEqual(await Promise.all([a, b, c]), ['A', 'B', 'C']);
  assert.deepEqual(events, ['a start', 'a end', 'b start', 'c start']);
});

test('a failed operation rejects only its own caller and does not block the queue', async () => {
  const { service } = fixture();
  const failed = service.withAuthLock(async () => { throw new Error('boom'); });
  const next = service.withAuthLock(async () => 'ok');
  await assert.rejects(failed, /boom/);
  assert.equal(await next, 'ok');
});

test('a marker round-trips and holds no secret', async () => {
  const { service, store } = fixture();
  assert.equal(await service.readCredentialOp(), null);
  const op = { user_id: 'u1', session_id: 's1', email: 'a@example.test', flow: 'recovery', phase: 'reauth_cleanup', reason: 'unknown', replacement_session_id: 's2' };
  await service.writeCredentialOp(op);
  assert.deepEqual(await service.readCredentialOp(), op);
  assert.deepEqual([...store.keys()], ['pf.auth.credential_op']);
  assert.deepEqual(Object.keys(JSON.parse(store.get('pf.auth.credential_op'))).sort(), Object.keys(op).sort());
  await service.clearCredentialOp();
  assert.equal(await service.readCredentialOp(), null);
});

test('a stored change-flow marker reads back with its flow (KAN-181)', async () => {
  const { service, store } = fixture();
  const change = { user_id: 'u', session_id: 's', email: 'e', flow: 'change', phase: 'signout_pending', reason: 'unknown' };
  store.set('pf.auth.credential_op', JSON.stringify(change));
  assert.deepEqual(await service.readCredentialOp(), change);
});

test('a malformed or unreadable marker is never read as no marker', async () => {
  const bad = ['not json', '"text"', 'null', '[]', '{}', '{"user_id":"u","session_id":"s","email":"e","flow":"other","phase":"dispatching"}',
    '{"user_id":"u","session_id":"s","email":"e","phase":"dispatching"}',
    '{"user_id":"u","session_id":"s","email":"e","flow":"recovery","phase":"nope"}',
    '{"user_id":1,"session_id":"s","email":"e","flow":"recovery","phase":"complete"}',
    '{"user_id":"u","session_id":"s","email":"e","flow":"recovery","phase":"complete","reason":"other"}', ''];
  for (const raw of bad) {
    const { service, store } = fixture();
    store.set('pf.auth.credential_op', raw);
    assert.deepEqual(await service.readCredentialOp(), { user_id: '', session_id: '', email: '', flow: 'recovery', phase: 'reauth_required', reason: 'unknown' }, raw);
  }
  const { service, failing } = fixture();
  failing.read = true;
  assert.equal((await service.readCredentialOp()).phase, 'reauth_required');
});

test('claims decode session id, expiry and amr; a bad token throws', () => {
  const { service } = fixture();
  const claims = service.accessTokenClaims(token({ session_id: 'sess-1', exp: 123, amr: [{ method: 'recovery', timestamp: 1 }, 'password'] }));
  assert.deepEqual(claims, { session_id: 'sess-1', exp: 123, amr: ['recovery', 'password'] });
  assert.deepEqual(service.accessTokenClaims(token({})), { session_id: '', exp: 0, amr: [] });
  assert.throws(() => service.accessTokenClaims('nope'));
  assert.throws(() => service.accessTokenClaims('a.%%%.c'));
});

// The decoder maps the URL alphabet (- and _) and drops trailing padding; a padded segment decodes like an unpadded one.
test('claims decode a padded payload segment that uses the URL alphabet', () => {
  const { service } = fixture();
  const payload = Buffer.from(JSON.stringify({ session_id: 's>>>?x', exp: 7, amr: [] })).toString('base64url');
  assert.match(payload, /[-_]/, 'the segment must use the URL alphabet');
  const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4);
  assert.notEqual(padded, payload, 'the segment must need padding');
  for (const segment of [payload, padded]) {
    assert.deepEqual(service.accessTokenClaims(`h.${segment}.s`), { session_id: 's>>>?x', exp: 7, amr: [] }, segment);
  }
});

const now = () => Math.floor(Date.now() / 1000);
const fresh = token({ session_id: 's', exp: now() + 3000 });
const stale = token({ session_id: 's', exp: now() - 10 });

const cases = [
  ['204 is proven', 204, undefined, fresh, 'proven'],
  ['403 bad_jwt with an expired token is expired', 403, { error_code: 'bad_jwt' }, stale, 'expired'],
  ['403 bad_jwt with an unexpired token is session_gone', 403, { error_code: 'bad_jwt' }, fresh, 'session_gone'],
  ['403 session_not_found is session_gone', 403, { error_code: 'session_not_found' }, fresh, 'session_gone'],
  ['403 session_not_found is session_gone even with an expired token', 403, { error_code: 'session_not_found' }, stale, 'session_gone'],
  ['403 refresh_token_not_found is session_gone', 403, { error_code: 'refresh_token_not_found' }, fresh, 'session_gone'],
  ['403 with another code is retry', 403, { error_code: 'forbidden' }, fresh, 'retry'],
  ['403 with an unreadable body is retry', 403, undefined, fresh, 'retry'],
  ['401 is retry', 401, { error_code: 'bad_jwt' }, stale, 'retry'],
  ['400 is retry', 400, { error_code: 'validation_failed' }, fresh, 'retry'],
  ['500 is retry', 500, undefined, fresh, 'retry'],
  ['503 is retry', 503, { error_code: 'unexpected_failure' }, fresh, 'retry'],
  ['200 is not proof', 200, {}, fresh, 'retry'],
];
for (const [name, status, body, bearer, expected] of cases) {
  test(`rawLogout: ${name}`, async () => {
    const f = fixture(reply(status, body));
    assert.equal(await f.withFetch(() => f.service.rawLogout('global', bearer)), expected);
  });
}

test('rawLogout: a network error is retry', async () => {
  const f = fixture(async () => { throw new TypeError('Network request failed'); });
  assert.equal(await f.withFetch(() => f.service.rawLogout('others', fresh)), 'retry');
});

test('rawLogout sends the scope, the anon key and the bearer token to the configured URL', async () => {
  for (const scope of ['global', 'others', 'local']) {
    const f = fixture(reply(204));
    await f.withFetch(() => f.service.rawLogout(scope, fresh));
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, `${URL_BASE}/auth/v1/logout?scope=${scope}`);
    assert.equal(f.calls[0].init.method, 'POST');
    assert.deepEqual(f.calls[0].init.headers, { apikey: KEY, Authorization: `Bearer ${fresh}` });
  }
});

test('rawLogout: a request that never answers ends as retry, with the abort signal passed to fetch', async () => {
  let signal;
  const f = fixture((url, init) => { signal = init.signal; return new Promise(() => {}); });
  assert.equal(await f.withFetch(() => f.service.rawLogout('global', fresh, 20)), 'retry');
  assert.equal(signal.aborted, true);
});

test('rawLogout: a body that never arrives ends as retry', async () => {
  const f = fixture(async () => ({ status: 403, json: () => new Promise(() => {}) }));
  assert.equal(await f.withFetch(() => f.service.rawLogout('global', fresh, 20)), 'retry');
});

test('a waiter that times out rejects with the lock code, never runs, and the queue continues', async () => {
  const { service } = fixture();
  const hold = deferred();
  const events = [];
  const holder = service.withAuthLock(async () => { events.push('holder'); await hold.promise; });
  const waiter = service.withAuthLock(async () => { events.push('waiter'); }, { waitMs: 20 });
  const after = service.withAuthLock(async () => { events.push('after'); return 'after'; });
  await assert.rejects(waiter, error => error.code === 'PF_AUTH_LOCK_TIMEOUT' && service.isAuthLockTimeout(error));
  hold.resolve();
  await holder;
  assert.equal(await after, 'after');
  assert.deepEqual(events, ['holder', 'after']);
});

test('a waiter that gets the lock in time runs and is not rejected later', async () => {
  const { service } = fixture();
  const hold = deferred();
  const holder = service.withAuthLock(() => hold.promise);
  const waiter = service.withAuthLock(async () => 'ran', { waitMs: 200 });
  hold.resolve();
  await holder;
  assert.equal(await waiter, 'ran');
  await new Promise(resolve => setTimeout(resolve, 250));
});
