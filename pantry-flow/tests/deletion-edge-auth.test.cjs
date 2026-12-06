const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const auth = () => load('supabase/functions/delete-account/auth.ts');

const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const S = NOW / 1000;
const ISS = 'https://project.example/auth/v1';
const USER = 'abcdefab-1234-4234-8234-abcdefabcdef';
const SESSION = 'fedcbafe-5678-4678-8678-fedcbafedcba';
const JWT = 'aaa.bbb.ccc';
const claims = (over = {}) => ({
  iss: ISS, aud: 'authenticated', role: 'authenticated', exp: S + 3600, is_anonymous: false,
  sub: USER, session_id: SESSION, amr: [{ method: 'password', timestamp: S - 10 }], ...over,
});
const deps = (over = {}) => ({
  issuer: ISS, now: () => NOW, verifyToken: async () => claims(), getUser: async () => ({ id: USER }), ...over,
});
const run = (header, level, d = deps(), options) => auth().authenticate(header, level, d, options);
const denied = (code) => ({ kind: 'denied', status: 401, code });

test('D01: only the exact Bearer scheme with one compact JWT reaches verification', async () => {
  let verified = 0;
  const d = deps({ verifyToken: async () => { verified++; return claims(); } });
  for (const header of [null, '', 'Bearer', 'Bearer ', 'bearer aaa.bbb.ccc', 'BEARER aaa.bbb.ccc', 'Basic aaa.bbb.ccc',
    'Bearer  aaa.bbb.ccc', ' Bearer aaa.bbb.ccc', 'Bearer aaa.bbb.ccc ', 'Bearer aaa.bbb', 'Bearer aaa.bbb.ccc.ddd',
    'Bearer aaa.bbb.ccc, Bearer aaa.bbb.ccc', 'Bearer a a.bbb.ccc', 'aaa.bbb.ccc']) {
    assert.deepEqual(await run(header, 'session', d), denied('unauthenticated'), String(header));
  }
  assert.equal(verified, 0);
  assert.deepEqual(await run(`Bearer ${JWT}`, 'session', d), { kind: 'ok', userId: USER, token: JWT });
  assert.equal(verified, 1);
});

test('check 1: failed signature verification and every bad claim give unauthenticated', async () => {
  const bad = [
    ['null claims', null], ['wrong issuer', claims({ iss: 'http://internal:8000/auth/v1' })], ['no issuer', claims({ iss: undefined })],
    ['wrong aud', claims({ aud: 'anon' })], ['aud list with extra', claims({ aud: ['authenticated', 'x'] })],
    ['service role', claims({ role: 'service_role' })], ['anon role', claims({ role: 'anon' })],
    ['expired beyond tolerance', claims({ exp: S - 61 })], ['exp missing', claims({ exp: undefined })], ['exp string', claims({ exp: String(S + 100) })],
    ['anonymous', claims({ is_anonymous: true })], ['is_anonymous missing', claims({ is_anonymous: undefined })],
    ['sub not uuid', claims({ sub: 'someone' })], ['sub nil', claims({ sub: '00000000-0000-0000-0000-000000000000' })],
    ['session missing', claims({ session_id: undefined })], ['session nil', claims({ session_id: '00000000-0000-0000-0000-000000000000' })],
    ['session not uuid', claims({ session_id: 'x' })],
  ];
  for (const [name, c] of bad) {
    assert.deepEqual(await run(`Bearer ${JWT}`, 'session', deps({ verifyToken: async () => c })), denied('unauthenticated'), name);
  }
  assert.deepEqual(await run(`Bearer ${JWT}`, 'session', deps({ verifyToken: async () => { throw new Error('jwks down'); } })), denied('unauthenticated'));
  // The configured issuer is required: an empty configuration refuses even a matching empty iss.
  assert.deepEqual(await run(`Bearer ${JWT}`, 'session', deps({ issuer: '', verifyToken: async () => claims({ iss: '' }) })), denied('unauthenticated'));
  // Expiry inside the 60 s tolerance and an audience list of exactly one are accepted.
  assert.equal((await run(`Bearer ${JWT}`, 'session', deps({ verifyToken: async () => claims({ exp: S - 59, aud: ['authenticated'] }) }))).kind, 'ok');
});

test('checks 2-3: every getUser failure and any id mismatch is unauthenticated', async () => {
  for (const getUser of [async () => null, async () => 'user_not_found', async () => { throw new Error('x'); },
    async () => ({ id: 'ffffffff-1234-4234-8234-abcdefabcdef' }), async () => ({}), async () => ({ id: 7 })]) {
    assert.deepEqual(await run(`Bearer ${JWT}`, 'session', deps({ getUser })), denied('unauthenticated'));
  }
  // Only the status route may read user_not_found as "deleted", and only after checks 1 passed.
  const gone = deps({ getUser: async () => 'user_not_found' });
  assert.deepEqual(await run(`Bearer ${JWT}`, 'session', gone, { allowGone: true }), { kind: 'gone', userId: USER });
  const badClaims = deps({ getUser: async () => 'user_not_found', verifyToken: async () => claims({ role: 'anon' }) });
  assert.deepEqual(await run(`Bearer ${JWT}`, 'session', badClaims, { allowGone: true }), denied('unauthenticated'));
  // The id comparison is case-insensitive on the canonical form only.
  assert.equal((await run(`Bearer ${JWT}`, 'session', deps({ getUser: async () => ({ id: USER.toUpperCase() }) }))).kind, 'ok');
});

test('D02/D18: freshness window is [now - 300, now + 60] on a password entry only, for the fresh level only', async () => {
  const withAmr = (amr) => deps({ verifyToken: async () => claims({ amr }) });
  const pw = (timestamp) => [{ method: 'password', timestamp }];
  for (const [timestamp, ok] of [[S - 300, true], [S - 270, true], [S, true], [S + 60, true], [S - 301, false], [S + 61, false], [S - 305, false]]) {
    const result = await run(`Bearer ${JWT}`, 'fresh', withAmr(pw(timestamp)));
    assert.deepEqual(result.kind === 'ok' ? 'ok' : result.code, ok ? 'ok' : 'not_fresh', String(timestamp - S));
  }
  for (const [name, amr] of [['absent', undefined], ['empty', []], ['not an array', 'password'], ['otp only', [{ method: 'otp', timestamp: S }]],
    ['recovery', [{ method: 'recovery', timestamp: S }]], ['token_refresh', [{ method: 'token_refresh', timestamp: S }]],
    ['no timestamp', [{ method: 'password' }]], ['string timestamp', [{ method: 'password', timestamp: String(S) }]],
    ['NaN', [{ method: 'password', timestamp: NaN }]], ['null entry', [null]], ['Password case', [{ method: 'Password', timestamp: S }]]]) {
    assert.deepEqual(await run(`Bearer ${JWT}`, 'fresh', withAmr(amr)), denied('not_fresh'), name);
  }
  // One fresh password entry among stale or foreign ones suffices; the old entry alone does not.
  assert.equal((await run(`Bearer ${JWT}`, 'fresh', withAmr([{ method: 'password', timestamp: S - 9999 }, { method: 'password', timestamp: S - 5 }]))).kind, 'ok');
  // iat is never consulted: a fresh iat with a stale password entry is not fresh (spec FV-B4).
  assert.deepEqual(await run(`Bearer ${JWT}`, 'fresh', deps({ verifyToken: async () => claims({ iat: S, amr: pw(S - 9999) }) })), denied('not_fresh'));
  // The session level never looks at amr.
  assert.equal((await run(`Bearer ${JWT}`, 'session', withAmr([]))).kind, 'ok');
  // Authenticity failures outrank freshness.
  assert.deepEqual(await run(`Bearer ${JWT}`, 'fresh', deps({ getUser: async () => null, verifyToken: async () => claims({ amr: [] }) })), denied('unauthenticated'));
});
