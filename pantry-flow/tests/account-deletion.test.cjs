const test = require('node:test');
const assert = require('node:assert/strict');
const { load, deferred } = require('./helpers.cjs');
const { createAccountDeletion, DELETION_MARKER_KEY, parseMarker } = load('lib/account-deletion.ts');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const TICKET = '33333333-3333-4333-8333-333333333333';
const answer = (status, code = null, ticket = null) => ({ status, code, ticket });

// One app installation: the storage survives a "kill" (a new service over the same storage), memory does not.
function install(initial = {}) {
  const store = new Map(Object.entries(initial));
  const failing = { setItem: false };
  return {
    store, failing,
    storage: {
      getItem: async key => (store.has(key) ? store.get(key) : null),
      setItem: async (key, value) => { if (failing.setItem) throw new Error('disk full'); store.set(key, value); },
      removeItem: async key => { store.delete(key); },
      getAllKeys: async () => [...store.keys()],
    },
  };
}
function build({ disk = install(), user = A, calls: script = {}, sessionResult = { kind: 'ready', accessToken: 'temp-token' } } = {}) {
  const log = [];
  const state = { user, signOutFails: false, resets: 0, sessions: [] };
  const deps = {
    storage: disk.storage,
    main: () => (state.user ? { userId: state.user, accessToken: `main-${state.user}` } : null),
    call: async (path, token, body) => {
      log.push({ path, token, body, markerAtCall: disk.store.get(DELETION_MARKER_KEY) ?? null });
      const next = script[path];
      if (next === undefined) throw new Error(`unscripted ${path}`);
      return typeof next === 'function' ? next(token, body) : next;
    },
    createSession: userId => {
      const session = { userId, signIns: 0, revokes: 0, deletedSignals: 0,
        freshSignIn: async () => { session.signIns++; return typeof sessionResult === 'function' ? sessionResult() : sessionResult; },
        revoke: async () => { session.revokes++; return { kind: 'proven' }; },
        accountDeleted: () => { session.deletedSignals++; } };
      state.sessions.push(session);
      return session;
    },
    localSignOut: async () => { log.push({ path: 'signOut' }); if (state.signOutFails) throw new Error('offline'); },
    resetProviders: () => { state.resets++; },
    now: () => Date.UTC(2026, 11, 6, 12, 0, 0),
  };
  const service = createAccountDeletion(deps);
  return { service, log, state, disk, deps, paths: () => log.map(entry => entry.path), requests: () => log.filter(e => e.path === 'request') };
}
async function startConfirm(h) {
  await h.service.resume();
  assert.equal(h.service.open(), true);
  assert.equal(h.service.snapshot().phase, 'confirming');
}
const submit = (h) => h.service.submit('person@example.test', 'fake-password');
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

test('Confirming: cancel sends nothing; open needs a checked, marker-free account', async () => {
  const h = build();
  assert.equal(h.service.open(), false, 'the marker has not been read yet');
  await startConfirm(h);
  h.service.cancel();
  assert.equal(h.service.snapshot().phase, 'signed_in');
  assert.deepEqual(h.log, []);
});

test('happy path: ticket, fresh sign-in, marker BEFORE the single request, then Deleted -> CleanedUp', async () => {
  const disk = install({ user_language: 'de', 'pf.auth.credential_op': '{}', 'pending_language:x': 'en', 'sb-local-auth-token': 'session', other: 'keep' });
  const h = build({ disk, calls: { ticket: answer(200, 'ticket', TICKET), request: answer(200, 'deleted') } });
  await startConfirm(h);
  await submit(h);
  assert.deepEqual(h.paths().slice(0, 2), ['ticket', 'request']);
  const request = h.requests()[0];
  assert.deepEqual(request.body, { ticket: TICKET });
  assert.equal(request.token, 'temp-token', 'the delete request carries the fresh temporary session');
  assert.equal(h.log[0].token, 'main-' + A, 'the ticket uses the main session');
  const marker = JSON.parse(request.markerAtCall);
  assert.deepEqual(marker, { user_id: A, request: 'dispatching', at: '2026-12-06T12:00:00.000Z' });
  assert.equal(h.service.snapshot().phase, 'cleaned_up');
  assert.equal(h.state.sessions[0].deletedSignals, 1);
  assert.equal(h.paths().includes('signOut'), true);
  assert.deepEqual([...disk.store.keys()].sort(), ['other', 'user_language']);
  assert.equal(h.state.resets, 1);
  assert.equal(h.service.gateFor(null), 'deleted');
  h.service.acknowledge();
  assert.equal(h.service.snapshot().phase, 'signed_in');
});

test('cleanup tolerates a failing local signOut', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(200, 'deleted') } });
  h.state.signOutFails = true;
  await startConfirm(h);
  await submit(h);
  assert.equal(h.service.snapshot().phase, 'cleaned_up');
  assert.equal(h.disk.store.has(DELETION_MARKER_KEY), false);
  assert.equal(h.state.resets, 1);
});

test('410 already_deleted on the request or the ticket is Deleted', async () => {
  const one = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(410, 'already_deleted') } });
  await startConfirm(one); await submit(one);
  assert.equal(one.service.snapshot().phase, 'cleaned_up');
  const two = build({ calls: { ticket: answer(410, 'already_deleted') } });
  await startConfirm(two); await submit(two);
  assert.equal(two.service.snapshot().phase, 'cleaned_up');
  assert.deepEqual(two.paths().filter(p => p === 'request'), []);
});

test('FreshAuth failures return to Confirming and send no request', async () => {
  for (const [name, config] of [
    ['ticket refused', { calls: { ticket: answer(429, 'rate_limited') } }],
    ['ticket network failure', { calls: { ticket: () => { throw new Error('offline'); } } }],
    ['wrong password', { calls: { ticket: answer(200, 'ticket', TICKET) }, sessionResult: { kind: 'rejected' } }],
    ['sign-in cleanup pending', { calls: { ticket: answer(200, 'ticket', TICKET) }, sessionResult: { kind: 'cleanup_pending' } }],
  ]) {
    const h = build(config);
    await startConfirm(h);
    await submit(h);
    assert.equal(h.service.snapshot().phase, 'confirming', name);
    assert.deepEqual(h.requests(), [], name);
    assert.equal(h.disk.store.has(DELETION_MARKER_KEY), false, name);
    if (h.state.sessions[0]) assert.equal(h.state.sessions[0].revokes, 1, `${name}: the temporary session is revoked`);
  }
});

test('OD-2: a marker that cannot be saved means nothing is sent', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(200, 'deleted') } });
  await startConfirm(h);
  h.disk.failing.setItem = true;
  await submit(h);
  assert.deepEqual(h.requests(), []);
  assert.equal(h.service.snapshot().phase, 'confirming');
  assert.deepEqual(h.service.snapshot().notice, { kind: 'marker_failed' });
  assert.equal(h.state.sessions[0].revokes, 1);
  assert.equal(h.service.gateFor(A), 'clear');
});

test('Rejected: every definitive answer clears the marker, revokes the temporary session and returns to SignedIn', async () => {
  const table = [
    [answer(401, 'reauthenticate'), 'reauthenticate'], [answer(401, 'not_fresh'), 'not_fresh'],
    [answer(409, 'in_progress'), 'in_progress'], [answer(409, 'extra_members'), 'ineligible'],
    [answer(429, 'rate_limited'), 'rate_limited'], [answer(500, 'not_deleted'), 'not_deleted'],
    [answer(503, 'try_later'), 'try_later'], [answer(503, 'maintenance'), 'maintenance'],
  ];
  for (const [response, code] of table) {
    const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: response } });
    await startConfirm(h);
    await submit(h);
    assert.equal(h.service.snapshot().phase, 'signed_in', code);
    assert.deepEqual(h.service.snapshot().notice, { kind: 'rejected', code });
    assert.equal(h.disk.store.has(DELETION_MARKER_KEY), false, code);
    assert.equal(h.state.sessions[0].revokes, 1, code);
    assert.equal(h.requests().length, 1, code);
    assert.equal(h.service.gateFor(A), 'clear', code);
  }
});

test('Unknown (503 unknown): marker stays, the session stays in memory, no automatic retry, a new deletion is refused', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown') } });
  await startConfirm(h);
  await submit(h);
  await flush();
  assert.equal(h.service.snapshot().phase, 'unknown');
  assert.equal(h.state.sessions[0].revokes, 0);
  assert.ok(h.disk.store.has(DELETION_MARKER_KEY));
  assert.equal(h.requests().length, 1, 'never retried');
  assert.equal(h.paths().includes('status'), false, 'reconciling is user or restart driven');
  assert.equal(h.service.gateFor(A), 'unknown');
  assert.equal(h.service.open(), false);
  assert.deepEqual(h.service.snapshot().notice, { kind: 'not_available', reason: 'reconcile_first' });
  assert.equal(h.requests().length, 1);
});

test('timeout or network loss after send is Unknown too, never a failure', async () => {
  for (const request of [() => { throw new Error('timeout'); }, answer(502, null), answer(200, 'surprise')]) {
    const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request } });
    await startConfirm(h);
    await submit(h);
    assert.equal(h.service.snapshot().phase, 'unknown');
    assert.ok(h.disk.store.has(DELETION_MARKER_KEY));
    assert.equal(h.requests().length, 1);
  }
});

test('Unknown -> Reconciling -> Deleted, and -> not_deleted; both are terminal, and only then may a new deletion start', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown'), status: answer(200, 'deleted') } });
  await startConfirm(h); await submit(h);
  assert.equal(await h.service.reconcile(), 'deleted');
  assert.equal(h.service.snapshot().phase, 'cleaned_up');
  assert.equal(h.state.sessions[0].deletedSignals, 1);
  assert.equal(h.log.find(e => e.path === 'status').token, 'main-' + A, 'status uses the main session');

  const g = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown'), status: answer(200, 'not_deleted') } });
  await startConfirm(g); await submit(g);
  assert.equal(await g.service.reconcile(), 'not_deleted');
  assert.equal(g.service.snapshot().phase, 'signed_in');
  assert.deepEqual(g.service.snapshot().notice, { kind: 'not_deleted' });
  assert.equal(g.disk.store.has(DELETION_MARKER_KEY), false);
  assert.equal(g.state.sessions[0].revokes, 1);
  assert.equal(g.service.gateFor(A), 'clear');
  assert.equal(g.service.open(), true, 'terminal result: a new deletion may start');
  assert.equal(g.requests().length, 1, 'reconciling never re-sent the request');
});

test('non-terminal reconcile results keep Unknown and the marker: unknown, offline, session_not_found, a plain 200', async () => {
  for (const status of [answer(503, 'unknown'), () => { throw new Error('offline'); }, answer(403, 'session_not_found'),
    answer(200, null), answer(200, 'exists'), answer(401, 'unauthenticated')]) {
    const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown'), status } });
    await startConfirm(h); await submit(h);
    assert.equal(await h.service.reconcile(), 'unknown');
    assert.equal(h.service.snapshot().phase, 'unknown');
    assert.ok(h.disk.store.has(DELETION_MARKER_KEY));
    assert.equal(h.service.gateFor(A), 'unknown');
    assert.equal(h.service.open(), false);
    assert.equal(h.requests().length, 1);
  }
});

test('409 superseded reconciles at once and a second reconcile shares the running one', async () => {
  const status = deferred();
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(409, 'superseded'), status: () => status.promise } });
  await startConfirm(h);
  const running = submit(h);
  await flush();
  assert.equal(h.service.snapshot().phase, 'reconciling');
  assert.equal(h.service.gateFor(A), 'reconciling');
  const again = h.service.reconcile();
  status.resolve(answer(200, 'not_deleted'));
  await running;
  assert.equal(await again, 'not_deleted');
  assert.equal(h.paths().filter(p => p === 'status').length, 1);
  assert.equal(h.requests().length, 1);
});

test('a kill after dispatch and before the response: a new service over the same storage reconciles', async () => {
  const hang = deferred();
  const first = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: () => hang.promise } });
  await startConfirm(first);
  void submit(first);
  await flush();
  assert.equal(first.service.snapshot().phase, 'dispatched');
  assert.equal(first.service.gateFor(A), 'clear', 'the in-flight screen owns the view');
  // The process dies: only the storage survives.
  const surviving = first.disk.store.get(DELETION_MARKER_KEY);
  const copy = () => install({ [DELETION_MARKER_KEY]: surviving });
  const second = build({ disk: copy(), calls: { status: answer(200, 'deleted') } });
  assert.equal(second.service.gateFor(A), 'checking', 'protected views wait for the marker read');
  await second.service.resume();
  assert.equal(second.paths()[0], 'status');
  assert.equal(second.service.snapshot().phase, 'cleaned_up');
  assert.deepEqual(second.requests(), []);

  const thirdDisk = copy();
  const third = build({ disk: thirdDisk, calls: { status: answer(503, 'unknown') } });
  await third.service.resume();
  assert.equal(third.service.gateFor(A), 'unknown');
  assert.equal(third.service.snapshot().phase, 'unknown');
  const restartDisk = copy();
  const restart = build({ disk: restartDisk, calls: { status: answer(200, 'not_deleted') } });
  await restart.service.resume();
  assert.equal(restart.service.gateFor(A), 'clear');
  assert.equal(restartDisk.store.has(DELETION_MARKER_KEY), false);
});

test('an unreadable or invalid marker still blocks and reconciles', async () => {
  for (const raw of ['not json', '{"user_id":"x"}', '[]']) {
    const h = build({ disk: install({ [DELETION_MARKER_KEY]: raw }), calls: { status: answer(200, 'not_deleted') } });
    await h.service.resume();
    assert.equal(h.paths()[0], 'status', raw);
    assert.equal(h.service.gateFor(A), 'clear');
    assert.equal(h.disk.store.has(DELETION_MARKER_KEY), false);
  }
  assert.equal(parseMarker(null), null);
  assert.equal(parseMarker('x'), 'unreadable');
});

test('re-registration: a new UUID is not bound by an old marker', async () => {
  const disk = install({ [DELETION_MARKER_KEY]: JSON.stringify({ user_id: A, request: 'dispatching', at: '2026-12-06T10:00:00.000Z' }) });
  const h = build({ disk, user: B });
  assert.equal(h.service.gateFor(B), 'checking');
  await h.service.resume();
  assert.equal(h.service.gateFor(B), 'clear');
  assert.deepEqual(h.log, [], 'no status call for someone else\'s marker');
  assert.equal(h.service.open(), true);
  assert.ok(disk.store.has(DELETION_MARKER_KEY), 'the old marker is left alone');
});

test('two-account switching: the first account\'s Unknown state does not leak to the second, and returns with the first', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown'), status: answer(200, 'not_deleted') } });
  await startConfirm(h); await submit(h);
  assert.equal(h.service.gateFor(A), 'unknown');
  h.state.user = B;
  assert.equal(h.service.gateFor(B), 'checking');
  await h.service.resume();
  assert.equal(h.service.gateFor(B), 'clear');
  assert.equal(h.service.snapshot().phase, 'signed_in');
  assert.equal(h.state.sessions[0].revokes, 1, 'the first account\'s temporary session is not left behind');
  assert.equal(h.paths().includes('status'), false);
  h.state.user = A;
  await h.service.resume();
  assert.equal(h.paths().filter(p => p === 'status').length, 1, 'signing back in reconciles the first account');
  assert.equal(h.service.gateFor(A), 'clear');
});

test('scope guard: a response arriving after another account signed in is dropped without cleaning that account up', async () => {
  const response = deferred();
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: () => response.promise } });
  await startConfirm(h);
  const running = submit(h);
  await flush();
  h.state.user = B;
  response.resolve(answer(200, 'deleted'));
  await running;
  assert.equal(h.paths().includes('signOut'), false);
  assert.equal(h.state.resets, 0);
  assert.ok(h.disk.store.has(DELETION_MARKER_KEY), 'the marker stays for the first account');
});

test('gate: no user is clear; a marker for the signed-in user blocks even in phase signed_in', async () => {
  const h = build({ disk: install({ [DELETION_MARKER_KEY]: JSON.stringify({ user_id: A, request: 'dispatching', at: 'x' }) }), calls: { status: answer(503, 'unknown') } });
  assert.equal(h.service.gateFor(null), 'clear');
  await h.service.resume();
  assert.notEqual(h.service.gateFor(A), 'clear');
});

test('subscribers hear every transition', async () => {
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: answer(503, 'unknown') } });
  const seen = [];
  const off = h.service.subscribe(() => seen.push(h.service.snapshot().phase));
  await startConfirm(h); await submit(h);
  off();
  assert.deepEqual([...new Set(seen)], ['signed_in', 'confirming', 'fresh_auth', 'dispatched', 'unknown']);
});

// --- AuthProvider and AuthGate integration -------------------------------------------------------
const React = require('react');
const { create, act } = require('react-test-renderer');
const { authProviderBoundary } = require('./helpers.cjs');
const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const sessionFor = userId => ({ access_token: `${b64url({ alg: 'none' })}.${b64url({ session_id: 's', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`,
  refresh_token: 'fake-refresh', user: { id: userId } });
async function mountProvider(t, { userId = A, marker, status, signOut, flag = '1', readFails = false }) {
  const flagBefore = process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
  if (flag === null) delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION; else process.env.EXPO_PUBLIC_ACCOUNT_DELETION = flag;
  t.after(() => { if (flagBefore === undefined) delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION; else process.env.EXPO_PUBLIC_ACCOUNT_DELETION = flagBefore; });
  const store = new Map();
  const storage = { store, getItem: async k => { if (readFails && k === DELETION_MARKER_KEY) throw new Error('storage down'); return store.has(k) ? store.get(k) : null; }, setItem: async (k, v) => { store.set(k, v); },
    removeItem: async k => { store.delete(k); }, getAllKeys: async () => [...store.keys()] };
  if (marker) storage.store.set(DELETION_MARKER_KEY, JSON.stringify(marker));
  storage.store.set('user_language', 'de');
  let stored = sessionFor(userId), authListener;
  const signOuts = [], fetched = [];
  const supabase = { auth: {
    getSession: async () => ({ data: { session: stored }, error: null }),
    onAuthStateChange: cb => { authListener = cb; return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async options => {
      signOuts.push(options); stored = null; authListener?.('SIGNED_OUT', null);
      if (signOut) await signOut();
      return { error: null };
    },
  } };
  const boundary = authProviderBoundary();
  t.mock.method(globalThis, 'fetch', async (url, init) => { fetched.push({ url: String(url), headers: init.headers });
    const next = await status(); return { status: next.status, json: async () => next.body }; });
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...boundary, './feature-flags': load('lib/feature-flags.ts'), './supabase': { supabase }, 'expo-linking': { createURL: p => p },
    './native-auth-crypto': { assertSecurePkce() {} }, './i18n': { useTranslation: () => ({ locale: 'en' }) },
    './profile-language': { setPendingLanguage: async () => {} }, './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
    '@react-native-async-storage/async-storage': storage });
  let value, renderer;
  const seen = [];
  function Consumer() { value = useAuth(); seen.push(value.session ? value.deletionGate : 'nosession'); return null; }
  await act(async () => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
  return { get value() { return value; }, seen, storage, emit(event, next) { act(() => authListener(event, next)); }, signOuts, fetched, async settle() { await act(async () => { await flush(); }); },
    done() { act(() => renderer.unmount()); } };
}
const markerFor = user_id => ({ user_id, request: 'dispatching', at: '2026-12-06T10:00:00.000Z' });

test('AuthProvider: a marker holds the gate closed through the status request, and not_deleted opens it', async t => {
  const pending = deferred();
  const p = await mountProvider(t, { marker: markerFor(A), status: () => pending.promise });
  try {
    await p.settle();
    assert.equal(p.seen.includes('clear'), false, 'protected views were never offered while the marker was unresolved');
    assert.equal(p.value.deletionGate, 'reconciling');
    assert.match(p.fetched[0].url, /\/functions\/v1\/delete-account\/status$/);
    assert.equal(p.fetched[0].headers.Authorization, 'Bearer ' + p.value.session.access_token);
    pending.resolve({ status: 200, body: { code: 'not_deleted' } });
    await p.settle();
    assert.equal(p.value.deletionGate, 'clear');
    assert.equal(p.storage.store.has(DELETION_MARKER_KEY), false);
    assert.equal(p.fetched.length, 1);
  } finally { p.done(); }
});

test('AuthProvider: an unresolved status keeps the gate on unknown, an offline start too', async t => {
  const p = await mountProvider(t, { marker: markerFor(A), status: async () => { throw new Error('offline'); } });
  try {
    await p.settle();
    assert.equal(p.value.deletionGate, 'unknown');
    assert.ok(p.storage.store.has(DELETION_MARKER_KEY));
  } finally { p.done(); }
});

test('AuthProvider: deleted status signs out locally, clears PantryFlow keys, keeps the language and ends the session', async t => {
  const p = await mountProvider(t, { marker: markerFor(A), status: async () => ({ status: 200, body: { code: 'deleted' } }) });
  try {
    await p.settle();
    assert.deepEqual(p.signOuts, [{ scope: 'local' }]);
    assert.equal(p.value.session, null);
    assert.equal(p.value.deletionGate, 'deleted');
    assert.deepEqual([...p.storage.store.keys()], ['user_language']);
  } finally { p.done(); }
});

test('AuthProvider: without a marker (or another account\'s) there is no status call and the gate is clear', async t => {
  for (const marker of [undefined, markerFor(B)]) {
    const p = await mountProvider(t, { marker, status: async () => { throw new Error('must not be called'); } });
    try {
      await p.settle();
      assert.equal(p.value.deletionGate, 'clear');
      assert.deepEqual(p.fetched, []);
    } finally { p.done(); }
  }
});

test('AuthGate: unresolved deletion hides the views; the deletion screens opt in; the deleted state needs no block once the session is gone', () => {
  const theme = load('lib/theme.ts');
  const mount = (deletionGate, props = {}, session = { user: { id: A } }) => {
    let mounted = 0;
    const { AuthGate } = load('components/AuthGate.tsx', {
      'react-native': { View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', StyleSheet: { create: s => s } },
      'expo-router': { Redirect: 'Redirect' }, './Button': { Button: 'Button' },
      '@/hooks/useErrorAnnouncement': { useErrorAnnouncement: () => {} },
      '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t: key => key }) },
      '@/lib/auth': { useAuth: () => ({ loading: false, error: null, session, credentialOp: null, recoverySession: false, retrySession: async () => {}, deletionGate }) },
    });
    function Private() { mounted++; return React.createElement('Private'); }
    let renderer;
    act(() => { renderer = create(React.createElement(AuthGate, props, React.createElement(Private))); });
    act(() => renderer.unmount());
    return mounted;
  };
  for (const gate of ['checking', 'reconciling', 'unknown']) {
    assert.equal(mount(gate, { requireSession: true }), 0, gate);
    assert.equal(mount(gate, { requireSession: true, allowDeletion: true }), 1, `${gate} with allowDeletion`);
  }
  assert.equal(mount('clear'), 1);
  assert.equal(mount('deleted', {}, null), 1, 'the session is gone');
  assert.equal(mount('deleted'), 0, 'a live session in the deleted state is blocked until the local sign-out ends');
  assert.equal(mount('deleted', { allowDeletion: true }), 1);
});

// Task 5 (carry-over): an unresolved deletion leaves a spinner on every other route, so those routes send the user to the deletion
// screen, where "Check again" and the support contact are. 'checking' is only the moment before the marker is read: it waits.
test('AuthGate: an Unknown or Reconciling gate sends the other routes to the deletion screen; the deletion screen itself stays', () => {
  const theme = load('lib/theme.ts');
  const mount = (deletionGate, props = {}) => {
    const { AuthGate } = load('components/AuthGate.tsx', {
      'react-native': { View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', StyleSheet: { create: s => s } },
      'expo-router': { Redirect: 'Redirect' }, './Button': { Button: 'Button' },
      '@/hooks/useErrorAnnouncement': { useErrorAnnouncement: () => {} },
      '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t: key => key }) },
      '@/lib/auth': { useAuth: () => ({ loading: false, error: null, session: { user: { id: A } }, credentialOp: null, recoverySession: false, retrySession: async () => {}, deletionGate }) },
    });
    let renderer;
    act(() => { renderer = create(React.createElement(AuthGate, props, React.createElement('Private'))); });
    const redirects = renderer.root.findAllByType('Redirect').map(r => r.props.href);
    act(() => renderer.unmount());
    return redirects;
  };
  for (const gate of ['unknown', 'reconciling']) {
    assert.deepEqual(mount(gate, { requireSession: true }), ['/delete-account'], gate);
    assert.deepEqual(mount(gate, { requireSession: true, allowDeletion: true }), [], `${gate} on the deletion screen`);
  }
  assert.deepEqual(mount('checking', { requireSession: true }), []);
  assert.deepEqual(mount('clear', { requireSession: true }), []);
});

test('sign-out during dispatched: the same user signing back in reconciles, and the gate is not clear until it resolves', async () => {
  const hang = deferred(), status = deferred();
  const h = build({ calls: { ticket: answer(200, 'ticket', TICKET), request: () => hang.promise, status: () => status.promise } });
  await startConfirm(h);
  const running = submit(h);
  await flush();
  assert.equal(h.service.snapshot().phase, 'dispatched');
  h.state.user = null;
  hang.resolve(answer(503, 'unknown'));
  await running;
  assert.equal(h.service.snapshot().phase, 'unknown', 'not stuck in dispatched');
  assert.ok(h.disk.store.has(DELETION_MARKER_KEY));
  h.state.user = A;
  const resuming = h.service.resume();
  await flush();
  assert.equal(h.paths().filter(p => p === 'status').length, 1);
  assert.equal(h.service.gateFor(A), 'reconciling');
  status.resolve(answer(200, 'not_deleted'));
  await resuming;
  assert.equal(h.service.gateFor(A), 'clear');
  assert.equal(h.requests().length, 1);
  assert.equal(h.service.open(), true, 'not busy after the terminal result');
});

test('sign-out during fresh_auth: nothing was sent, no marker, and the state is clean and not busy', async () => {
  const ticket = deferred();
  const h = build({ calls: { ticket: () => ticket.promise, request: answer(200, 'deleted') } });
  await startConfirm(h);
  const running = submit(h);
  await flush();
  assert.equal(h.service.snapshot().phase, 'fresh_auth');
  h.state.user = null;
  ticket.resolve(answer(200, 'ticket', TICKET));
  await running;
  assert.deepEqual(h.requests(), []);
  assert.equal(h.service.snapshot().phase, 'signed_in');
  h.state.user = A;
  await h.service.resume();
  assert.equal(h.service.gateFor(A), 'clear');
  assert.equal(h.service.open(), true);
});

// Final review, Important 2: a paused server refuses at the ticket stage, which is where a paused server is met in practice.
test('ticket-stage maintenance: stays in Confirming with the try-later notice, no sign-in, no marker, no request', async () => {
  const h = build({ calls: { ticket: answer(503, 'maintenance'), request: answer(200, 'deleted') } });
  await startConfirm(h);
  await submit(h);
  assert.equal(h.service.snapshot().phase, 'confirming');
  assert.deepEqual(h.service.snapshot().notice, { kind: 'ticket_failed', code: 'maintenance' });
  assert.deepEqual(h.paths(), ['ticket']);
  assert.equal(h.state.sessions.length, 0, 'no temporary session, so no sign-in');
  assert.equal(h.disk.store.has(DELETION_MARKER_KEY), false);
  assert.equal(h.service.gateFor(A), 'clear');
});

// Final review, Important 3: the SDK's sign-out request has no timeout; a hang must not leave the service at Deleted.
test('a local sign-out that never answers still ends in CleanedUp, with the keys removed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const disk = install({ user_language: 'de', 'sb-auth': 'session', 'pf.x': '1' });
  const h = build({ disk, calls: { ticket: answer(200, 'ticket', TICKET), request: answer(200, 'deleted') } });
  h.deps.localSignOut = () => new Promise(() => {});
  await startConfirm(h);
  const running = submit(h);
  await flush();
  assert.equal(h.service.snapshot().phase, 'deleted');
  t.mock.timers.tick(20000);
  await running;
  assert.equal(h.service.snapshot().phase, 'cleaned_up');
  assert.deepEqual([...h.disk.store.keys()], ['user_language']);
  h.service.acknowledge();
  assert.equal(h.service.snapshot().phase, 'signed_in', 'not stuck');
});

test('AuthProvider: a local sign-out that answers late does not clear a session established after it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const hang = deferred();
  const p = await mountProvider(t, { marker: markerFor(A), status: async () => ({ status: 200, body: { code: 'deleted' } }), signOut: () => hang.promise });
  try {
    await p.settle();
    t.mock.timers.tick(20000);
    await p.settle();
    assert.equal(p.value.deletion.snapshot().phase, 'cleaned_up', 'the hung sign-out did not hold the deletion');
    const newer = sessionFor(B);
    p.emit('SIGNED_IN', newer);
    assert.equal(p.value.session, newer);
    hang.resolve();
    await p.settle();
    assert.equal(p.value.session, newer, 'the late sign-out left the newer session alone');
  } finally { p.done(); }
});

// Final review, Minor 1: a build without in-app deletion never reads the marker, so a failing read cannot lock anybody.
test('AuthProvider: with the deletion flag off the marker is not read and a failing storage read leaves the gate clear', async t => {
  const p = await mountProvider(t, { marker: markerFor(A), status: async () => { throw new Error('must not be called'); }, flag: null });
  try {
    await p.settle();
    assert.equal(p.value.deletionGate, 'clear');
    assert.deepEqual(p.fetched, []);
  } finally { p.done(); }
  const failing = await mountProvider(t, { status: async () => { throw new Error('must not be called'); }, flag: null, readFails: true });
  try {
    await failing.settle();
    assert.equal(failing.value.deletionGate, 'clear');
    assert.deepEqual(failing.fetched, []);
  } finally { failing.done(); }
});
