const { test } = require('node:test');
const assert = require('node:assert/strict');
const { run, classifySmoke, classifyWindow, classifySigning, classifyDenied, classifyAccounts, tamper, ZERO, RPCS } = require('../scripts/check-hosted-deletion.cjs');

// KAN-59: the hosted deletion check script, driven only against a fake fetch with fake values.
// Nothing here reaches a network; every host is a fake https host.
const URL_OK = 'https://oiqteedkfwmcertgxqga.supabase.co';
const JWT_SHAPE = /eyJ[\w-]*\.[\w-]+\.[\w-]*/;
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const fakeJwt = (header = { alg: 'ES256', kid: 'k1', typ: 'JWT' }, payload = { iss: `${URL_OK}/auth/v1`, sub: 'u' }) =>
  `${b64(header)}.${b64(payload)}.${Buffer.from('sig-bytes-0123').toString('base64url')}`;
const USER_ID = '11111111-2222-4333-8444-555555555555';
const EMAIL = 'fake.person@example.test';
const PASSWORD = 'fake-password-value-1';
const ANON_KEY = 'sb_publishable_fakefakefakefake';
const baseEnv = () => ({ EXPO_PUBLIC_SUPABASE_URL: URL_OK, EXPO_PUBLIC_SUPABASE_ANON_KEY: ANON_KEY,
  PANTRY_DELETE_S_EMAIL: EMAIL, PANTRY_DELETE_S_PASSWORD: PASSWORD,
  PANTRY_DELETE_C_EMAIL: EMAIL, PANTRY_DELETE_C_PASSWORD: PASSWORD,
  PANTRY_DELETE_N_EMAIL: EMAIL, PANTRY_DELETE_N_PASSWORD: PASSWORD,
  PANTRY_TEST_A_EMAIL: 'a.fake@example.test', PANTRY_TEST_A_PASSWORD: 'fake-a-password',
  PANTRY_DELETE_A_EMAIL: 'wrong.a@example.test', PANTRY_DELETE_A_PASSWORD: 'wrong-a-password' });
const GOTRUE_INVALID_REAL = { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' };
const json = (status, body) => ({ status, text: async () => (body === undefined ? '' : JSON.stringify(body)) });

// handler(call) may return a reply, or undefined to fall through to the defaults.
async function drive(argv, { env = baseEnv(), handler = () => undefined, token = fakeJwt() } = {}) {
  const calls = [];
  const lines = [];
  let clock = 0;
  const fetchFake = async (url, init = {}) => {
    assert.ok(url.startsWith(`${URL_OK}/`), 'only the project URL is called');
    const call = { method: init.method, path: url.slice(URL_OK.length), headers: init.headers ?? {}, body: init.body === undefined ? undefined : JSON.parse(init.body) };
    calls.push(call);
    clock += 7;
    const custom = handler(call);
    if (custom) return custom;
    if (call.path.startsWith('/auth/v1/token?grant_type=password')) return json(200, { access_token: token, refresh_token: 'r-fake', user: { id: USER_ID } });
    if (call.path.startsWith('/auth/v1/logout')) return json(204);
    if (call.path === '/auth/v1/.well-known/jwks.json') return json(200, { keys: [{ alg: 'ES256', kid: 'k1' }] });
    if (call.path === '/auth/v1/settings') return json(200, { external: { anonymous_users: false } });
    if (call.path.startsWith('/rest/v1/pantry_household_members')) return json(200, [{ household_id: 'h' }]);
    if (call.path.startsWith('/rest/v1/pantry_households')) return json(200, [{ id: 'h' }]);
    return json(500, { code: 'x' });
  };
  const code = await run(argv, { fetch: fetchFake, env, out: line => lines.push(line), now: () => clock });
  return { code, calls, lines };
}
const fnCalls = calls => calls.filter(call => call.path.startsWith('/functions/v1/'));
const routeOf = call => call.path.split('/').pop();

test('the smoke passes only on 401, 401, 401 for a tampered token and 503 maintenance', () => {
  const ok = [{ status: 401 }, { status: 401 }, { status: 401 }, { status: 503, code: 'maintenance' }];
  assert.equal(classifySmoke(ok).ok, true);
  for (let i = 0; i < 3; i++) {
    const bad = ok.map((r, at) => (at === i ? { status: 200 } : r));
    assert.equal(classifySmoke(bad).ok, false, `step ${i + 1}`);
  }
  assert.equal(classifySmoke([...ok.slice(0, 3), { status: 503, code: 'unknown' }]).ok, false);
  assert.equal(classifySmoke([...ok.slice(0, 3), { status: 200, code: 'ticket' }]).ok, false);
});

test('a 401 on the authenticated ticket is reported as a token-verification mismatch, a refused service secret key or a gateway refusal', () => {
  const result = classifySmoke([{ status: 401 }, { status: 401 }, { status: 401 }, { status: 401, code: 'unauthenticated' }]);
  assert.equal(result.ok, false);
  const text = result.problems.join(' ');
  assert.match(text, /token-verification mismatch/);
  assert.match(text, /refused service secret key/);
  assert.match(text, /gateway refusal/);
});

test('503 try_later on the ticket is reported as a missing or non-sb_secret_ service key (function log config_*), a grant fault or a refused key on PostgREST', () => {
  const result = classifySmoke([{ status: 401 }, { status: 401 }, { status: 401 }, { status: 503, code: 'try_later' }]);
  assert.equal(result.ok, false);
  const text = result.problems.join(' ');
  assert.match(text, /missing or non-sb_secret_ service key/);
  assert.match(text, /config_\*/);
  assert.match(text, /grant fault/);
  assert.match(text, /gateway refuses on PostgREST/);
});

test('the script refuses any other project URL and a secret key', async () => {
  const other = await drive(['--paused-smoke', 'S'], { env: { ...baseEnv(), EXPO_PUBLIC_SUPABASE_URL: 'https://other.example' } });
  assert.equal(other.code, 2);
  assert.deepEqual(other.calls, []);
  const secret = await drive(['--paused-smoke', 'S'], { env: { ...baseEnv(), EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_fakefakefake' } });
  assert.equal(secret.code, 2);
  assert.deepEqual(secret.calls, []);
  const serviceRole = await drive(['--paused-smoke', 'S'], { env: { ...baseEnv(), EXPO_PUBLIC_SUPABASE_ANON_KEY: `${b64({ alg: 'HS256' })}.${b64({ role: 'service_role' })}.c2ln` } });
  assert.equal(serviceRole.code, 2);
  assert.deepEqual(serviceRole.calls, []);
  for (const result of [other, secret, serviceRole]) assert.ok(result.lines.every(line => line.startsWith('REFUSED')));
});

test('no output line contains a JWT-shaped string', async () => {
  const token = fakeJwt();
  // Even a reply that echoes tokens, emails and keys must never reach the output.
  const echo = call => (call.path.startsWith('/functions/v1/') ? json(401, { code: token, message: `${token} ${EMAIL} ${ANON_KEY}` }) : undefined);
  for (const argv of [['--paused-smoke', 'S'], ['--signing', 'S'], ['--accounts', 'S', '--ids'], ['--window-mapping', 'C'], ['--rpc-denied', 'S']]) {
    const { lines } = await drive(argv, { token, handler: echo });
    assert.ok(lines.length > 0, argv[0]);
    for (const line of lines) {
      assert.doesNotMatch(line, JWT_SHAPE, line);
      assert.ok(!line.includes(EMAIL) && !line.includes(PASSWORD) && !line.includes(ANON_KEY), line);
    }
  }
});

test('the paused smoke never calls /status or /request', async () => {
  for (const reply of [json(503, { code: 'maintenance' }), json(200, { code: 'ticket', ticket: ZERO }), json(401, { code: 'unauthenticated' })]) {
    const { calls } = await drive(['--paused-smoke', 'S'], { handler: call => (call.path.startsWith('/functions/v1/') ? reply : undefined) });
    const urls = calls.map(call => call.path);
    assert.ok(urls.every(url => !/\/(status|request)(\?|$)/.test(url)), urls.join(' '));
    assert.deepEqual(fnCalls(calls).map(routeOf), ['ticket', 'ticket', 'ticket', 'ticket']);
  }
});

test('the smoke sends no header, then the anon key, then a tampered token, then the real token; a bare option means S', async () => {
  const token = fakeJwt();
  const { calls, lines, code } = await drive(['--paused-smoke'], { token, handler: call => (call.path.startsWith('/functions/v1/')
    ? (call.headers.Authorization === `Bearer ${token}` ? json(503, { code: 'maintenance' }) : json(401, {})) : undefined) });
  const fns = fnCalls(calls);
  assert.equal(fns[0].headers.Authorization, undefined);
  assert.equal(fns[0].headers.apikey, undefined);
  assert.equal(fns[1].headers.Authorization, `Bearer ${ANON_KEY}`);
  assert.notEqual(fns[2].headers.Authorization, `Bearer ${token}`);
  assert.equal(fns[2].headers.Authorization.slice(0, -2), `Bearer ${token}`.slice(0, -2) + '', 'only the last signature character differs');
  assert.equal(fns[3].headers.Authorization, `Bearer ${token}`);
  assert.equal(code, 0);
  assert.deepEqual(lines.slice(0, 4).map(l => l.replace(/ms=\d+/, 'ms=N')), [
    'PASS no-authorization: 401 none ms=N', 'PASS anon-bearer: 401 none ms=N', 'PASS tampered-token: 401 none ms=N',
    'PASS authenticated-ticket: 503 maintenance ms=N']);
  assert.ok(calls.at(-1).path.startsWith('/auth/v1/logout?scope=local'), 'the session is signed out again');
});

test('the tampered token flips the lowest bit of the last signature byte', () => {
  const token = fakeJwt();
  const changed = tamper(token);
  const a = Buffer.from(token.split('.')[2], 'base64url');
  const b = Buffer.from(changed.split('.')[2], 'base64url');
  assert.equal(a.length, b.length);
  assert.equal(a.at(-1) ^ b.at(-1), 1);
  assert.deepEqual(a.subarray(0, -1), b.subarray(0, -1));
  assert.equal(changed.split('.').slice(0, 2).join('.'), token.split('.').slice(0, 2).join('.'));
});

test('the mapping run ends after /status and never requests a deletion', async () => {
  const { calls, lines, code } = await drive(['--window-mapping', 'C'], { handler: call => {
    if (!call.path.startsWith('/functions/v1/')) return undefined;
    const route = routeOf(call);
    if (route === 'request') return json(401, { code: 'reauthenticate' });
    if (route === 'status') return json(200, { code: 'not_deleted' });
    if (call.body) return json(400, { code: 'unexpected_field' });
    return json(401, {});
  } });
  assert.equal(code, 0);
  const fns = fnCalls(calls);
  assert.equal(fns.some(call => routeOf(call) === 'ticket' && !call.body && call.headers.Authorization), false, 'no ticket is ever issued');
  const requests = fns.filter(call => routeOf(call) === 'request');
  assert.equal(requests.length, 1, 'one request, with a wrong ticket');
  assert.notEqual(requests[0].body.ticket, undefined);
  assert.equal(routeOf(fns.at(-1)), 'status', 'the function calls end with /status');
  assert.equal(fns[2].headers.Authorization, undefined, 'step 3 sends apikey only');
  assert.equal(lines[0], `user=${USER_ID}`);
  assert.equal(lines.at(-1), 'LEFT IN PLACE C: holds a request row; clean up with --window-delete C');
  assert.ok(calls.some(call => call.path.startsWith('/auth/v1/logout?scope=local')), 'signed out before the last line');
  assert.ok(!calls.some(call => /account_gone|pf_delete_own/.test(call.path)));
});

test('the mapping run refuses S, N, A and B', async () => {
  for (const letter of ['S', 'N', 'A', 'B']) {
    const { code, calls } = await drive(['--window-mapping', letter]);
    assert.equal(code, 2, letter);
    assert.deepEqual(calls, [], letter);
  }
  for (const letter of ['S', 'N', 'A', 'B']) assert.equal((await drive(['--window-delete', letter])).code, 2, letter);
  for (const mode of ['--paused-smoke', '--signing', '--rpc-denied']) {
    for (const letter of ['N', 'A', 'B']) assert.equal((await drive([mode, letter])).code, 2, `${mode} ${letter}`);
  }
});

test('the signing read prints alg, iss and anonymous_sign_ins only', async () => {
  const token = fakeJwt();
  const { code, lines, calls } = await drive(['--signing', 'S'], { token });
  assert.equal(code, 0);
  assert.deepEqual(lines, ['alg=ES256', `iss=${URL_OK}/auth/v1`, 'anonymous_sign_ins=false']);
  assert.ok(lines.every(line => !JWT_SHAPE.test(line)));
  assert.ok(calls.at(-1).path.startsWith('/auth/v1/logout?scope=local'));
  const unknown = await drive(['--signing', 'S'], { token, handler: call => (call.path === '/auth/v1/settings' ? json(200, {}) : undefined) });
  assert.equal(unknown.lines[2], 'anonymous_sign_ins=unknown');
});

test('an HS256 token or a kid missing from the JWKS fails the signing read', async () => {
  const hs = await drive(['--signing', 'S'], { token: fakeJwt({ alg: 'HS256', kid: 'k1' }) });
  assert.equal(hs.code, 1);
  assert.ok(hs.lines.every(line => line.startsWith('FAIL')));
  const missing = await drive(['--signing', 'S'], { token: fakeJwt({ alg: 'ES256', kid: 'other' }) });
  assert.equal(missing.code, 1);
  assert.match(missing.lines.join(' '), /kid is not in the JWKS/);
  assert.equal(classifySigning({ keys: [{ alg: 'HS256', kid: 'k1' }], header: { alg: 'ES256', kid: 'k1' } }).ok, false);
});

test('the denied check sends only all-zero UUIDs and fails on any 2xx', async () => {
  const denial = call => (call.headers['Accept-Profile'] ? json(406, { code: 'PGRST106' })
    : json(call.headers.Authorization ? 403 : 401, { code: '42501' }));
  const ok = await drive(['--rpc-denied', 'S'], { handler: call => (call.path.startsWith('/rest/v1/rpc/') ? denial(call) : undefined) });
  assert.equal(ok.code, 0);
  const rpcCalls = ok.calls.filter(call => call.path.startsWith('/rest/v1/rpc/'));
  assert.equal(rpcCalls.length, 2 * (RPCS.length + 1));
  for (const call of rpcCalls) {
    assert.ok(Object.values(call.body).length > 0);
    assert.ok(Object.values(call.body).every(value => value === ZERO), call.path);
  }
  const schema = rpcCalls.filter(call => call.headers['Accept-Profile'] === 'private');
  assert.equal(schema.length, 2);
  assert.ok(schema.every(call => call.headers['Content-Profile'] === 'private' && call.path.endsWith('/deletion_fence_all')));
  assert.equal(rpcCalls.filter(call => call.headers.Authorization).length, RPCS.length + 1, 'half the calls carry the account token');
  // The third call answers 200: the run ends at once.
  let seen = 0;
  const allowed = await drive(['--rpc-denied', 'S'], { handler: call => (call.path.startsWith('/rest/v1/rpc/') ? (++seen === 3 ? json(200, '0') : denial(call)) : undefined) });
  assert.equal(allowed.code, 1);
  assert.equal(allowed.calls.filter(call => call.path.startsWith('/rest/v1/rpc/')).length, 3);
  assert.equal(allowed.lines.filter(line => line.startsWith('FAIL')).length >= 1, true);
  assert.ok(allowed.calls.at(-1).path.startsWith('/auth/v1/logout?scope=local'));
});

test('a 401 without code 42501 fails the denied check as a gateway refusal', async () => {
  const result = await drive(['--rpc-denied', 'S'], { handler: call => (call.path.startsWith('/rest/v1/rpc/') ? json(401, { message: 'Invalid API key' }) : undefined) });
  assert.equal(result.code, 1);
  assert.match(result.lines.join('\n'), /gateway refused the key/);
  assert.equal(classifyDenied([{ role: 'anon', kind: 'rpc', name: 'x', status: 404, code: 'PGRST202' }]).problems[0].includes('signature mismatch'), true);
});

test('the schema case passes only on 406 PGRST106 and a 404 PGRST202 is a signature mismatch', () => {
  const schema = (status, code, role = 'anon') => ({ role, kind: 'schema', name: 'deletion_fence_all', status, code });
  assert.equal(classifyDenied([schema(406, 'PGRST106'), schema(406, 'PGRST106', 'authenticated')]).ok, true);
  for (const [status, code] of [[401, '42501'], [403, '42501'], [404, 'PGRST106'], [406, 'other']]) assert.equal(classifyDenied([schema(status, code)]).ok, false, `${status} ${code}`);
  const mismatch = classifyDenied([schema(404, 'PGRST202')]);
  assert.match(mismatch.problems[0], /signature mismatch/);
  assert.equal(classifyDenied([{ role: 'authenticated', kind: 'rpc', name: 'x', status: 403, code: '42501' }]).ok, true);
  assert.equal(classifyDenied([{ role: 'authenticated', kind: 'rpc', name: 'x', status: 401, code: '42501' }]).ok, false);
});

test('the accounts check prints letters and verdicts only', async () => {
  const env = { ...baseEnv(), PANTRY_DELETE_N_PASSWORD: '' };
  const { code, lines } = await drive(['--accounts', 'SCN'], { env });
  assert.equal(code, 1);
  assert.deepEqual(lines, ['PASS S', 'PASS C', 'FAIL N: credentials missing']);
  for (const line of lines) assert.ok(!line.includes('@') && !line.includes(EMAIL) && !line.includes(PASSWORD));
});

test('the accounts check prints a UUID only with --ids and never an email', async () => {
  const plain = await drive(['--accounts', 'SC']);
  assert.deepEqual(plain.lines, ['PASS S', 'PASS C']);
  const withIds = await drive(['--accounts', 'SC', '--ids']);
  assert.deepEqual(withIds.lines, [`PASS S id=${USER_ID}`, `PASS C id=${USER_ID}`]);
  assert.ok(withIds.lines.every(line => !line.includes('@')));
  assert.equal(fnCalls(withIds.calls).length, 0, 'the function is never called');
  const calls = withIds.calls.filter(call => call.path.startsWith('/auth/v1/logout?scope=local'));
  assert.equal(calls.length, 2, 'each session is signed out');
  const twoHouseholds = await drive(['--accounts', 'S'], { handler: call => (call.path.startsWith('/rest/v1/pantry_households') ? json(200, [{ id: 1 }, { id: 2 }]) : undefined) });
  assert.deepEqual(twoHouseholds.lines, ['FAIL S: 2 households, expected 1']);
  assert.equal(classifyAccounts([{ letter: 'S', credentials: true, signedIn: true, memberships: 1, households: 1, signedOut: true }]).ok, true);
});

test('letters A and B read the PANTRY_TEST names and are refused by every mode but --accounts', async () => {
  const seen = [];
  const accounts = await drive(['--accounts', 'A'], { handler: call => { if (call.path.includes('grant_type=password')) seen.push(call.body); } });
  assert.equal(accounts.code, 0);
  assert.deepEqual(seen, [{ email: 'a.fake@example.test', password: 'fake-a-password' }]);
  for (const mode of ['--signing', '--paused-smoke', '--rpc-denied', '--window-delete', '--window-mapping']) {
    for (const letter of ['A', 'B']) {
      const result = await drive([mode, letter]);
      assert.equal(result.code, 2, `${mode} ${letter}`);
      assert.deepEqual(result.calls, []);
    }
  }
});

test('every function call line carries ms', async () => {
  const fnReply = call => {
    const route = routeOf(call);
    if (route === 'status') return json(200, { code: 'not_deleted' });
    if (route === 'request') return json(401, { code: 'reauthenticate' });
    return json(call.body ? 400 : 401, { code: call.body ? 'unexpected_field' : 'unauthenticated' });
  };
  const mapping = await drive(['--window-mapping', 'C'], { handler: call => (call.path.startsWith('/functions/v1/') ? fnReply(call) : undefined) });
  const smoke = await drive(['--paused-smoke', 'S'], { handler: call => (call.path.startsWith('/functions/v1/') ? json(503, { code: 'maintenance' }) : undefined) });
  for (const { lines } of [mapping, smoke]) {
    const callLines = lines.filter(line => /^(PASS|FAIL) [a-z-]+: \d+ \S+/.test(line));
    assert.ok(callLines.length >= 4);
    for (const line of callLines) assert.match(line, /^(PASS|FAIL) [a-z-]+: \d+ [\w]+ ms=\d+$/, line);
  }
  // The rpc-denied lines are REST calls: no ms.
  const denied = await drive(['--rpc-denied', 'S'], { handler: call => (call.path.startsWith('/rest/v1/rpc/') ? json(401, { code: '42501' }) : undefined) });
  assert.ok(denied.lines.filter(line => line.startsWith('PASS anon-')).every(line => !line.includes('ms=')));
});

test('the window delete passes only on ticket 200, deleted, 401 on the old token, a failed refresh and invalid_credentials', async () => {
  const good = [{ status: 200, code: 'ticket' }, { status: 200 }, { status: 200, code: 'deleted' }, { status: 401 }, { status: 400 }, { status: 400, code: 'invalid_credentials' }, { ok: true }];
  assert.equal(classifyWindow(good).ok, true);
  const variants = [[0, { status: 200, code: 'other' }], [2, { status: 200, code: 'not_deleted' }], [3, { status: 200 }], [4, { status: 200 }], [5, { status: 200 }], [5, { status: 400, code: 'other' }], [6, { ok: false, problem: 'read pantry_items' }]];
  for (const [index, step] of variants) assert.equal(classifyWindow(good.map((s, at) => (at === index ? step : s))).ok, false, `step ${index}`);
  assert.equal(classifyWindow(good.slice(0, 3)).ok, false, 'a run that stops early is not a pass');
  assert.equal(classifyWindow(good.slice(0, 6)).ok, false, 'a run without the stale-token step is not a pass');
  assert.equal((await drive(['--window-delete', 'S'])).code, 2, 'S can never be deleted');
});

// Fake backend for the stale-token step: once `deleted()`, reads are empty and inserts are refused by RLS.
// options.readRows: tables that still return a row; options.insertStatus: a 2xx answer instead of the refusal.
const STALE_TABLES = ['profiles', 'pantry_households', 'pantry_household_members', 'pantry_items', 'pantry_shopping_items'];
const staleHandler = (deleted, options = {}) => call => {
  if (!deleted() || !call.path.startsWith('/rest/v1/')) return undefined;
  const table = call.path.slice('/rest/v1/'.length).split('?')[0];
  if (call.method === 'POST') {
    if (options.insertStatus) return json(options.insertStatus, [{ id: 'row' }]);
    return json(401, { code: '42501', message: options.insertMessage ?? 'new row violates row-level security policy for table "' + table + '"' });
  }
  return json(200, options.readRows?.includes(table) ? [{ id: 'row' }] : []);
};
const windowRun = async (options, tokenValue = fakeJwt()) => {
  const TICKET = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
  let signedIn = 0;
  const handler = call => {
    if (call.path.includes('grant_type=password')) { signedIn++; return signedIn >= 3 ? json(400, GOTRUE_INVALID_REAL) : undefined; }
    if (call.path.includes('grant_type=refresh_token')) return json(400, { code: 'refresh_token_not_found' });
    if (call.path.startsWith('/functions/v1/')) {
      const route = routeOf(call);
      if (route === 'ticket') return signedIn >= 2 ? json(401, { code: 'unauthenticated' }) : json(200, { code: 'ticket', ticket: TICKET });
      return json(200, { code: 'deleted' });
    }
    if (options.noHousehold && signedIn < 3 && call.path.startsWith('/rest/v1/pantry_household_members')) return json(200, []);
    return staleHandler(() => signedIn >= 3, options)(call);
  };
  return drive(['--window-delete', 'C'], { handler, token: tokenValue });
};

test('after the deletion the old token reads the five tables empty and its inserts are refused by RLS, printing names and verdicts only', async () => {
  const token = fakeJwt();
  const result = await windowRun({}, token);
  assert.equal(result.code, 0, result.lines.join('\n'));
  for (const table of STALE_TABLES) assert.ok(result.lines.includes(`PASS stale-token-read ${table}`), table);
  for (const table of ['pantry_items', 'pantry_shopping_items']) assert.ok(result.lines.includes(`PASS stale-token-insert ${table}`), table);
  const old = result.calls.filter(call => call.path.startsWith('/rest/v1/') && call.headers.Authorization === `Bearer ${token}`);
  assert.equal(old.filter(call => call.method === 'GET').length, 5 + 1, 'five table reads plus the household read before the deletion');
  assert.equal(old.filter(call => call.method === 'POST').length, 2);
  assert.ok(old.filter(call => call.method === 'POST').every(call => call.body.household_id === 'h' && call.body.created_by === USER_ID));
  assert.ok(result.lines.every(line => !line.includes(token) && !JWT_SHAPE.test(line)), 'no token in the output');
});

test('a row returned to the old token fails the window delete and names the table', async () => {
  const result = await windowRun({ readRows: ['pantry_items'] });
  assert.equal(result.code, 1);
  assert.ok(result.lines.includes('FAIL stale-token-read pantry_items'));
  assert.ok(result.lines.includes('PASS stale-token-read profiles'));
  assert.ok(result.lines.includes('FAIL window-delete: stale token: read pantry_items'));
});

test('a 2xx insert with the old token fails the window delete and names the table', async () => {
  const result = await windowRun({ insertStatus: 201 });
  assert.equal(result.code, 1);
  assert.ok(result.lines.includes('FAIL stale-token-insert pantry_items'));
  assert.ok(result.lines.includes('FAIL stale-token-insert pantry_shopping_items'));
});

test('with no household id read before the deletion the stale-token step fails and no insert is attempted', async () => {
  const result = await windowRun({ noHousehold: true });
  assert.equal(result.code, 1);
  assert.ok(result.lines.includes('FAIL stale-token-household'));
  assert.ok(result.lines.includes('FAIL window-delete: stale token: household not read'));
  assert.equal(result.calls.filter(call => call.method === 'POST' && call.path.startsWith('/rest/v1/')).length, 0, 'no insert');
  assert.ok(result.lines.every(line => !line.startsWith('PASS stale-token-insert')));
});

test('an insert refused with 42501 by a privilege rather than by row-level security fails the window delete', async () => {
  const result = await windowRun({ insertMessage: 'permission denied for table pantry_items' });
  assert.equal(result.code, 1);
  assert.ok(result.lines.includes('FAIL stale-token-insert pantry_items'));
});

test('the window delete signs out unless the account was deleted, and prints the user first', async () => {
  const TICKET = '99999999-aaaa-4bbb-8ccc-dddddddddddd';
  let signedIn = 0;
  let GOTRUE_INVALID = GOTRUE_INVALID_REAL;
  const deleting = call => {
    const stale = staleHandler(() => signedIn >= 3)(call);
    if (stale) return stale;
    if (call.path.includes('grant_type=password')) { signedIn++; return signedIn >= 3 ? json(400, GOTRUE_INVALID) : undefined; }
    if (call.path.includes('grant_type=refresh_token')) return json(400, { code: 'refresh_token_not_found' });
    if (!call.path.startsWith('/functions/v1/')) return undefined;
    const route = routeOf(call);
    if (route === 'ticket') return signedIn >= 2 ? json(401, { code: 'unauthenticated' }) : json(200, { code: 'ticket', ticket: TICKET });
    return call.body.ticket === TICKET ? json(200, { code: 'deleted' }) : json(400, { code: 'bad_request' });
  };
  const done = await drive(['--window-delete', 'C'], { handler: deleting });
  assert.equal(done.code, 0, done.lines.join('\n'));
  assert.equal(done.lines[0], `user=${USER_ID}`);
  assert.ok(done.lines.every(line => !line.includes(TICKET)));
  assert.equal(done.calls.filter(call => call.path.startsWith('/auth/v1/logout')).length, 0, 'no sign-out after a successful delete');
  const refused = await drive(['--window-delete', 'C'], { handler: call => (call.path.startsWith('/functions/v1/') ? json(503, { code: 'maintenance' }) : undefined) });
  assert.equal(refused.code, 1);
  assert.equal(fnCalls(refused.calls).filter(call => routeOf(call) === 'request').length, 0, 'no request without a ticket');
  assert.equal(refused.calls.filter(call => call.path.startsWith('/auth/v1/logout?scope=local')).length, 1);
});

test('the script never creates accounts', () => {
  const source = require('node:fs').readFileSync(require.resolve('../scripts/check-hosted-deletion.cjs'), 'utf8');
  assert.doesNotMatch(source, /signup|create-test-accounts|verify-hosted/);
});

test('a failed sign-in line names the real GoTrue error_code, not the numeric code', async () => {
  const real = await drive(['--paused-smoke', 'S'], { handler: call => (call.path.includes('grant_type=password') ? json(400, GOTRUE_INVALID_REAL) : undefined) });
  assert.equal(real.code, 1);
  assert.deepEqual(real.lines, ['FAIL sign-in: 400 invalid_credentials']);
  const legacy = await drive(['--paused-smoke', 'S'], { handler: call => (call.path.includes('grant_type=password') ? json(400, { code: 'invalid_credentials' }) : undefined) });
  assert.deepEqual(legacy.lines, ['FAIL sign-in: 400 invalid_credentials']);
  const numericOnly = await drive(['--paused-smoke', 'S'], { handler: call => (call.path.includes('grant_type=password') ? json(400, { code: 400 }) : undefined) });
  assert.deepEqual(numericOnly.lines, ['FAIL sign-in: 400 none'], 'a number is never a code');
});
