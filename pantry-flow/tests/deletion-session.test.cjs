const test = require('node:test');
const assert = require('node:assert/strict');
const { load, deferred } = require('./helpers.cjs');
const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const SESSION = '33333333-3333-4333-8333-333333333333';
const FOREIGN = '44444444-4444-4444-8444-444444444444';
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function harness({ expiry = 4000, network } = {}) {
  let time = 1000000, nextTimer = 1;
  const timers = new Map(), calls = [], claims = new Map();
  const payload = (access = 'temporary-access', user = USER, session = SESSION, exp = expiry) => {
    claims.set(access, { sub: user, session_id: session, exp });
    return { access_token: access, refresh_token: `refresh-${access}`, user: { id: user } };
  };
  const initial = payload();
  const response = (status, body = {}) => ({ status, json: async () => body });
  const fetch = async (url, init) => {
    calls.push({ path: new URL(url).pathname + new URL(url).search, ...init });
    const custom = network?.(calls.at(-1), { payload, response });
    if (custom !== undefined) return custom;
    if (url.includes('grant_type=password')) return response(200, initial);
    if (url.endsWith('/user')) return response(200, { id: USER });
    if (url.includes('/logout')) return response(204);
    throw new Error('Unexpected raw Auth call');
  };
  const { createDeletionSession } = load('lib/deletion-session.ts');
  const options = { baseUrl: 'https://auth.example.test', anonKey: 'public-key', userId: USER,
    fetch, now: () => time, timeoutMs: 20, decodeClaims: token => claims.get(token),
    setTimer: callback => { const id = nextTimer++; timers.set(id, callback); return id; },
    clearTimer: id => timers.delete(id),
  };
  const session = createDeletionSession(options);
  return { session, options, calls, payload, response, timers,
    async deadline() { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } await flush(); },
    setTime(value) { time = value; },
  };
}
const count = (h, text) => h.calls.filter(call => call.path.includes(text)).length;

test('raw fresh sign-in checks immutable current identity and never publishes to a main client or storage', async () => {
  const h = harness();
  assert.equal(h.session.state(), 'idle');
  assert.deepEqual(await h.session.freshSignIn('person@example.test', 'fake-password'), { kind: 'ready', accessToken: 'temporary-access' });
  assert.deepEqual(h.calls.map(call => call.path), ['/auth/v1/token?grant_type=password', '/auth/v1/user']);
  assert.equal(h.calls[1].headers.Authorization, 'Bearer temporary-access');
  assert.equal(h.session.state(), 'ready');
  assert.deepEqual(await h.session.freshSignIn('person@example.test', 'another-password'), { kind: 'rejected' });
  assert.equal(count(h, 'grant_type=password'), 1);
  assert.deepEqual(Object.keys(h.session).sort(), ['accountDeleted', 'freshSignIn', 'invalidateUI', 'revoke', 'state']);
  assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
  assert.equal(h.calls.at(-1).path, '/auth/v1/logout?scope=local');
  assert.ok(h.calls.every(call => !call.path.includes('scope=global') && !call.path.includes('scope=others')));
});

test('wrong account can never become ready and only its temporary session is locally revoked', async () => {
  const h = harness({ network: (call, { payload, response }) => {
    if (call.path.includes('grant_type=password')) return response(200, payload('wrong-access', OTHER));
    if (call.path.endsWith('/user')) return response(200, { id: OTHER });
  } });
  assert.deepEqual(await h.session.freshSignIn('wrong@example.test', 'fake-password'), { kind: 'rejected' });
  await flush();
  assert.equal(h.session.state(), 'proven');
  assert.equal(h.calls.at(-1).headers.Authorization, 'Bearer wrong-access');
});

test('current-user lookup mismatch rejects even when the sign-in payload names the expected user', async () => {
  const h = harness({ network: (call, { response }) => call.path.endsWith('/user') ? response(200, { id: OTHER }) : undefined });
  assert.equal((await h.session.freshSignIn('x@example.test', 'fake-password')).kind, 'rejected');
  await flush();
  assert.equal(h.session.state(), 'proven');
});

test('UI invalidation retains cleanup custody and a late sign-in cannot become dispatch authority', async () => {
  const answer = deferred();
  const h = harness({ network: call => call.path.includes('grant_type=password') ? answer.promise : undefined });
  const signingIn = h.session.freshSignIn('x@example.test', 'fake-password');
  await h.deadline();
  assert.deepEqual(await signingIn, { kind: 'cleanup_pending' });
  h.session.invalidateUI();
  answer.resolve(h.response(200, h.payload()));
  await flush();
  assert.equal(h.session.state(), 'proven');
  assert.equal(count(h, '/logout'), 1);
});

test('stalled rotating refresh has bounded callers, one in-flight request, no abort/replay and late cleanup only', async () => {
  const answer = deferred();
  const h = harness({ expiry: 1010, network: call => call.path.includes('grant_type=refresh_token') ? answer.promise : undefined });
  assert.equal((await h.session.freshSignIn('x@example.test', 'fake-password')).kind, 'ready');
  const first = h.session.revoke();
  await flush();
  await h.deadline();
  assert.deepEqual(await first, { kind: 'cleanup_pending' });
  const second = h.session.revoke();
  await flush();
  assert.equal(count(h, 'grant_type=refresh_token'), 1);
  assert.equal(h.calls.find(call => call.path.includes('grant_type=refresh_token')).signal, undefined);
  await h.deadline();
  assert.deepEqual(await second, { kind: 'cleanup_pending' });
  answer.resolve(h.response(200, h.payload('rotated-access', USER, SESSION, 5000)));
  await flush();
  assert.equal(h.session.state(), 'proven');
  assert.equal(count(h, 'grant_type=refresh_token'), 1);
  assert.ok(h.calls.filter(call => call.path.includes('/logout')).every(call => call.headers.Authorization === 'Bearer rotated-access'));
  assert.equal(count(h, 'grant_type=password'), 1);
});

test('lost rotation response never replays old refresh token on repeated cleanup', async () => {
  const answer = deferred();
  const h = harness({ expiry: 1010, network: call => {
    if (call.path.includes('grant_type=refresh_token')) return answer.promise;
    if (call.path.includes('/logout')) return { status: 503, json: async () => ({}) };
  } });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  const pending = h.session.revoke();
  await flush();
  answer.reject(new Error('synthetic credential-bearing provider error must never escape'));
  assert.deepEqual(await pending, { kind: 'cleanup_pending' });
  h.setTime(1020000);
  assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
  assert.equal(count(h, 'grant_type=refresh_token'), 1);
});

test('refresh answer must match both owned user and session; mismatches never become logout authority', async () => {
  for (const [user, sid] of [[OTHER, SESSION], [USER, FOREIGN]]) {
    const h = harness({ expiry: 1010, network: (call, { payload, response }) => {
      if (call.path.includes('grant_type=refresh_token')) return response(200, payload('foreign-access', user, sid, 5000));
      if (call.path.includes('/logout')) return response(503);
    } });
    await h.session.freshSignIn('x@example.test', 'fake-password');
    assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
    assert.ok(h.calls.filter(call => call.path.includes('/logout')).every(call => call.headers.Authorization === 'Bearer temporary-access'));
    await h.session.revoke();
    assert.equal(count(h, 'grant_type=refresh_token'), 1);
  }
});

test('authoritative account deletion drops credentials and late refresh cannot resurrect custody or logout', async () => {
  const answer = deferred();
  const h = harness({ expiry: 1010, network: call => call.path.includes('grant_type=refresh_token') ? answer.promise : undefined });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  const pending = h.session.revoke();
  await flush();
  h.session.accountDeleted();
  answer.resolve(h.response(200, h.payload('late-access', USER, SESSION, 5000)));
  assert.deepEqual(await pending, { kind: 'deleted' });
  await flush();
  assert.equal(h.session.state(), 'deleted');
  assert.equal(count(h, '/logout'), 0);
  assert.deepEqual(await h.session.revoke(), { kind: 'deleted' });
});

test('logout body stalls are bounded and nonexpired bad_jwt is never a revocation proof', async () => {
  const body = deferred();
  const h = harness({ network: call => call.path.includes('/logout') ? { status: 403, json: () => body.promise } : undefined });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  const pending = h.session.revoke();
  await flush(); await h.deadline();
  assert.deepEqual(await pending, { kind: 'cleanup_pending' });
  body.resolve({ code: 'bad_jwt' });
  await flush();
  assert.equal(h.session.state(), 'cleanup_pending');
  assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
  assert.equal(count(h, 'grant_type=refresh_token'), 0);
});

test('only documented local logout and refresh-not-found responses prove session absence', async () => {
  for (const [status, code, proven] of [[403, 'session_not_found', true], [401, 'session_not_found', false],
    [403, 'refresh_token_not_found', false], [404, 'session_not_found', false], [500, 'session_not_found', false]]) {
    const h = harness({ network: (call, { response }) => call.path.includes('/logout') ? response(status, { error_code: code }) : undefined });
    await h.session.freshSignIn('x@example.test', 'fake-password');
    assert.equal((await h.session.revoke()).kind, proven ? 'proven' : 'cleanup_pending');
  }
  const h = harness({ expiry: 1010, network: (call, { response }) => call.path.includes('grant_type=refresh_token')
    ? response(400, { error_code: 'refresh_token_not_found' }) : undefined });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
  assert.equal(count(h, '/logout'), 0);
});

test('fresh-session response body and identity lookup stalls remain bounded without surrendering late cleanup custody', async () => {
  for (const stage of ['body', 'identity']) {
    const barrier = deferred();
    const h = harness({ network: (call, { response }) => {
      if (stage === 'body' && call.path.includes('grant_type=password')) return { status: 200, json: () => barrier.promise };
      if (stage === 'identity' && call.path.endsWith('/user')) return barrier.promise;
    } });
    const pending = h.session.freshSignIn('x@example.test', 'fake-password');
    await flush(); await h.deadline();
    assert.deepEqual(await pending, { kind: 'cleanup_pending' });
    barrier.resolve(stage === 'body' ? h.payload() : h.response(200, { id: USER }));
    await flush();
    assert.equal(h.session.state(), 'proven');
  }
});

test('expired bad_jwt triggers at most one refresh then retries local logout with the rotated session', async () => {
  const h = harness({ network: (call, { payload, response }) => {
    if (call.path.includes('/logout') && call.headers.Authorization === 'Bearer temporary-access') {
      h.setTime(5000000); // Access expired between the proactive check and the server response.
      return response(403, { code: 'bad_jwt' });
    }
    if (call.path.includes('grant_type=refresh_token')) return response(200, payload('retry-access', USER, SESSION, 9000));
  } });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
  assert.equal(count(h, 'grant_type=refresh_token'), 1);
  assert.equal(count(h, '/logout'), 2);
  assert.equal(h.calls.at(-1).headers.Authorization, 'Bearer retry-access');
});

test('a 5xx body claiming refresh_token_not_found is not authoritative session absence', async () => {
  const h = harness({ expiry: 1010, network: (call, { response }) => {
    if (call.path.includes('grant_type=refresh_token')) return response(503, { code: 'refresh_token_not_found' });
    if (call.path.includes('/logout')) return response(503);
  } });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
});

test('unreadable successful sign-in payload never supplies dispatch authority or claims proven revocation', async () => {
  const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password')
    ? response(200, { access_token: 'malformed', refresh_token: 'fake-refresh', user: { id: USER } }) : undefined });
  assert.deepEqual(await h.session.freshSignIn('x@example.test', 'fake-password'), { kind: 'cleanup_pending' });
  assert.equal(h.session.state(), 'cleanup_pending');
  assert.equal(count(h, '/user'), 0);
  assert.equal(count(h, '/logout'), 0);
});

test('authoritative deletion before late fresh-auth response prevents identity lookup and token adoption', async () => {
  const answer = deferred();
  const h = harness({ network: call => call.path.includes('grant_type=password') ? answer.promise : undefined });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  h.session.accountDeleted();
  answer.resolve(h.response(200, h.payload()));
  assert.deepEqual(await pending, { kind: 'deleted' });
  assert.equal(count(h, '/user'), 0);
  assert.equal(count(h, '/logout'), 0);
});

test('credentials held during a stalled current-user check are cleanup custody, never ready state', async () => {
  const identity = deferred();
  const h = harness({ network: call => call.path.endsWith('/user') ? identity.promise : undefined });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  await flush();
  assert.equal(h.session.state(), 'cleanup_pending');
  identity.resolve(h.response(200, { id: USER }));
  assert.equal((await pending).kind, 'ready');
  assert.equal(h.session.state(), 'ready');
});


test('caller configuration mutation cannot retarget fresh authentication', async () => {
  const h = harness({ network: (call, { payload, response }) => {
    if (call.path.includes('grant_type=password')) return response(200, payload('foreign-access', OTHER));
    if (call.path.endsWith('/user')) return response(200, { id: OTHER });
  } });
  h.options.userId = OTHER;
  h.options.fetch = () => { throw new Error('replacement transport must never run'); };
  assert.equal((await h.session.freshSignIn('x@example.test', 'fake-password')).kind, 'rejected');
  await flush();
  assert.equal(h.session.state(), 'proven');
  assert.equal(h.calls.at(-1).headers.Authorization, 'Bearer foreign-access');
});

test('target deletion retains cleanup custody for a late foreign sign-in', async () => {
  const answer = deferred(), logout = deferred();
  const h = harness({ network: call => {
    if (call.path.includes('grant_type=password')) return answer.promise;
    if (call.path.includes('/logout')) return logout.promise;
  } });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  h.session.accountDeleted();
  answer.resolve(h.response(200, h.payload('foreign-access', OTHER)));
  assert.equal((await pending).kind, 'cleanup_pending');
  await flush();
  assert.equal(h.session.state(), 'cleanup_pending');
  assert.equal(count(h, '/user'), 0);
  assert.equal(count(h, '/logout'), 1);
  assert.equal(h.calls.at(-1).headers.Authorization, 'Bearer foreign-access');
  logout.resolve(h.response(204));
  await flush();
  assert.equal(h.session.state(), 'deleted');
});

test('target deletion does not discard foreign credentials held during identity lookup', async () => {
  const identity = deferred(), logout = deferred();
  const h = harness({ network: (call, { payload, response }) => {
    if (call.path.includes('grant_type=password')) return response(200, payload('foreign-access', OTHER));
    if (call.path.endsWith('/user')) return identity.promise;
    if (call.path.includes('/logout')) return logout.promise;
  } });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  await flush();
  h.session.accountDeleted();
  await flush();
  assert.equal(count(h, '/logout'), 1);
  identity.resolve(h.response(200, { id: OTHER }));
  assert.equal((await pending).kind, 'cleanup_pending');
  logout.resolve(h.response(204));
  await flush();
  assert.equal(h.session.state(), 'deleted');
});

test('foreign cleanup proves complete even while its current-user lookup remains stalled forever', async () => {
  const identity = deferred(), logout = deferred();
  const h = harness({ network: (call, { payload, response }) => {
    if (call.path.includes('grant_type=password')) return response(200, payload('foreign-access', OTHER));
    if (call.path.endsWith('/user')) return identity.promise;
    if (call.path.includes('/logout')) return logout.promise;
  } });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  await flush();
  h.session.accountDeleted();
  await flush();
  assert.equal(h.session.state(), 'cleanup_pending');
  logout.resolve(h.response(204));
  await flush();
  // Deliberately never release identity: it has no authority to acquire credentials.
  assert.equal(h.session.state(), 'deleted');
  assert.deepEqual(await h.session.revoke(), { kind: 'deleted' });
  await h.deadline();
  assert.deepEqual(await pending, { kind: 'deleted' });
});

test('target deletion completes held target credentials despite an indefinitely stalled identity lookup', async () => {
  const identity = deferred();
  const h = harness({ network: call => call.path.endsWith('/user') ? identity.promise : undefined });
  const pending = h.session.freshSignIn('x@example.test', 'fake-password');
  await flush();
  h.session.accountDeleted();
  assert.equal(h.session.state(), 'deleted');
  assert.deepEqual(await h.session.revoke(), { kind: 'deleted' });
  await h.deadline();
  assert.deepEqual(await pending, { kind: 'deleted' });
  assert.equal(count(h, '/logout'), 0);
});

test('many bounded cleanup callers share exactly one late refresh continuation and one local logout', async () => {
  const rotation = deferred();
  const h = harness({ expiry: 1010, network: call => call.path.includes('grant_type=refresh_token') ? rotation.promise : undefined });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  for (let i = 0; i < 4; i++) {
    const pending = h.session.revoke();
    await flush(); await h.deadline();
    assert.deepEqual(await pending, { kind: 'cleanup_pending' });
  }
  assert.equal(count(h, 'grant_type=refresh_token'), 1);
  assert.equal(count(h, '/logout'), 0);
  rotation.resolve(h.response(200, h.payload('rotated-access', USER, SESSION, 5000)));
  await flush();
  assert.equal(count(h, '/logout'), 1);
  assert.equal(h.calls.at(-1).headers.Authorization, 'Bearer rotated-access');
  assert.equal(h.session.state(), 'proven');
});

test('stalled local logout body releases the driver for a real retry; late old body cannot restart refresh', async () => {
  const body = deferred();
  let first = true;
  const h = harness({ network: call => {
    if (call.path.includes('/logout') && first) {
      first = false;
      return { status: 403, json: () => body.promise };
    }
  } });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  const pending = h.session.revoke();
  await flush();
  const firstLogout = h.calls.find(call => call.path.includes('/logout'));
  await h.deadline();
  assert.deepEqual(await pending, { kind: 'cleanup_pending' });
  assert.equal(firstLogout.signal.aborted, true);
  assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
  h.setTime(9000000);
  body.resolve({ code: 'bad_jwt' });
  await flush();
  assert.equal(count(h, '/logout'), 2);
  assert.equal(count(h, 'grant_type=refresh_token'), 0);
});

test('a local logout proof arriving after ignored abort still completes same-session custody', async () => {
  const body = deferred();
  const h = harness({ network: call => call.path.includes('/logout') ? { status: 403, json: () => body.promise } : undefined });
  await h.session.freshSignIn('x@example.test', 'fake-password');
  const pending = h.session.revoke();
  await flush(); await h.deadline();
  assert.deepEqual(await pending, { kind: 'cleanup_pending' });
  body.resolve({ code: 'session_not_found' });
  await flush();
  assert.equal(h.session.state(), 'proven');
});

test('unknown successful grant identity cannot be discharged by deletion of only the target account', async () => {
  const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password')
    ? response(200, { access_token: 'unreadable', refresh_token: 'synthetic-refresh', user: { id: OTHER } }) : undefined });
  assert.deepEqual(await h.session.freshSignIn('x@example.test', 'fake-password'), { kind: 'cleanup_pending' });
  h.session.accountDeleted();
  assert.equal(h.session.state(), 'cleanup_pending');
  assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
});


test('definitive password-grant refusal rejects authentication with proven empty cleanup custody', async () => {
  for (const status of [400, 401, 403, 429]) {
    const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password')
      ? response(status, { code: 'synthetic_auth_refusal' }) : undefined });
    assert.deepEqual(await h.session.freshSignIn('x@example.test', 'wrong-synthetic-password'), { kind: 'rejected' });
    assert.equal(h.session.state(), 'proven');
    assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
    assert.equal(count(h, '/user'), 0);
    assert.equal(count(h, '/logout'), 0);
    assert.equal(count(h, 'grant_type=refresh_token'), 0);
  }
});

test('only the invalid-credentials refusal carries the password reason; other 4xx answers stay plain rejections', async () => {
  for (const body of [{ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, { code: 'invalid_credentials' }]) {
    const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password') ? response(400, body) : undefined });
    assert.deepEqual(await h.session.freshSignIn('x@example.test', 'wrong-synthetic-password'), { kind: 'rejected', reason: 'invalid_credentials' });
    assert.equal(h.session.state(), 'proven');
    assert.deepEqual(await h.session.revoke(), { kind: 'proven' });
  }
  for (const [status, body] of [[429, { error_code: 'over_request_rate_limit' }], [400, { error_code: 'validation_failed' }], [401, { error_code: 'invalid_credentials' }]]) {
    const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password') ? response(status, body) : undefined });
    assert.deepEqual(await h.session.freshSignIn('x@example.test', 'wrong-synthetic-password'), { kind: 'rejected' });
  }
});

test('server grant failures stay ambiguous and never claim definitive rejection or empty custody', async () => {
  for (const status of [500, 502, 503]) {
    const h = harness({ network: (call, { response }) => call.path.includes('grant_type=password')
      ? response(status, { code: 'synthetic_server_error' }) : undefined });
    assert.deepEqual(await h.session.freshSignIn('x@example.test', 'synthetic-password'), { kind: 'cleanup_pending' });
    assert.equal(h.session.state(), 'cleanup_pending');
    assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
    h.session.accountDeleted();
    assert.equal(h.session.state(), 'cleanup_pending', 'target deletion cannot discharge an unknown foreign session');
    assert.equal(count(h, '/logout'), 0);
  }
});

test('lost grant response stays ambiguous without credential diagnostics or a second sign-in attempt', async () => {
  const h = harness({ network: call => call.path.includes('grant_type=password')
    ? Promise.reject(new Error('synthetic private transport error')) : undefined });
  assert.deepEqual(await h.session.freshSignIn('x@example.test', 'synthetic-password'), { kind: 'cleanup_pending' });
  assert.deepEqual(await h.session.revoke(), { kind: 'cleanup_pending' });
  assert.deepEqual(await h.session.freshSignIn('x@example.test', 'synthetic-password'), { kind: 'rejected' });
  assert.equal(count(h, 'grant_type=password'), 1);
});
