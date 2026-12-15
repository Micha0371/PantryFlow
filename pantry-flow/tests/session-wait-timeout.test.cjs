const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { createClient } = require('@supabase/supabase-js');
const { load, deferred, inertReactNative, signOutBoundary } = require('./helpers.cjs');

// KAN-137 (UX-14): a data request first waits for the session. When the token refresh behind that
// wait never answers, a list read, the household lookup and a sign-out waited forever. The refresh
// request itself stays excluded from request timeouts (see lib/auth-timeout.ts); only the WAIT for
// the session ends, after the data timeout, with the screen's load error or sign-out error. The
// requests that follow keep their own timeouts, one per page. Retry then reads again.
const { DATA_REQUEST_TIMEOUT_MS, boundedWait, awaitSession, awaitSessionBeforeWrite, isSessionWaitTimeout, SESSION_WAIT_TIMEOUT } = load('lib/auth-timeout.ts');

const withFakeTimers = async body => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try { await body(ms => mock.timers.tick(ms)); } finally { mock.timers.reset(); }
};
const flush = () => act(async () => {});

// The providers' real read side and the real data layer, over a client the test controls: the
// session wait and each page request are separate deferred promises.
const pantryRow = id => ({ id, household_id: 'h', name: 'Milk', status: 'in_stock', category: 'dairy', location: 'fridge', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' });
const shoppingRow = id => ({ id, household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: false, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' });
const LISTS = [
  ['pantry', 'hooks/usePantryItems.tsx', 'usePantryItems', 'PantryProvider', 'lib/pantry-data.ts', '@/lib/pantry-data', 'err_load_items', pantryRow],
  ['shopping', 'hooks/useShoppingItems.tsx', 'useShoppingItems', 'ShoppingProvider', 'lib/shopping-data.ts', '@/lib/shopping-data', 'err_load_shopping', shoppingRow],
];
function mountList([, hookFile, hookName, Provider, dataFile, dataStub], { sessionAnswersImmediately = true } = {}) {
  const sessions = [], pages = [];
  const client = {
    auth: { getSession: () => {
      if (sessionAnswersImmediately) return Promise.resolve({ data: { session: null }, error: null });
      const d = deferred(); sessions.push(d); return d.promise;
    } },
    from() { return { select() { return this; }, eq() { return this; }, order() { return this; },
      range(from, to) { const d = deferred(); pages.push({ from, to, resolve: d.resolve }); return d.promise; } }; },
  };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase: client }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  const hooks = load(hookFile, { ...boundary, './household-list': load('hooks/household-list.ts', boundary), [dataStub]: load(dataFile) });
  let value;
  function Probe() { value = hooks[hookName](); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(hooks[Provider], null, React.createElement(Probe))); });
  return { sessions, pages, get value() { return value; }, dispose: () => act(() => renderer.unmount()) };
}
const answer = (rows, count = rows.length) => ({ data: rows, count, error: null });

for (const list of LISTS) {
  const [label, , , , , , loadError, makeRow] = list;

  test(`${label}: a read whose session wait never ends shows the load error after the data timeout`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(list, { sessionAnswersImmediately: false });
      try {
        assert.equal(m.value.loading, true);
        await act(async () => tick(DATA_REQUEST_TIMEOUT_MS - 1));
        assert.equal(m.value.loading, true, 'still waiting just before the timeout');
        await act(async () => tick(1));
        assert.equal(m.value.error, loadError);
        assert.equal(m.value.loading, false);
      } finally { m.dispose(); }
    });
  });

  test(`${label}: no page request starts after a timed-out session wait, even when the session arrives late`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(list, { sessionAnswersImmediately: false });
      try {
        await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
        assert.equal(m.value.error, loadError);
        await act(async () => m.sessions[0].resolve({ data: { session: null }, error: null }));
        assert.equal(m.pages.length, 0, 'the abandoned read requested nothing');
        assert.equal(m.value.error, loadError, 'the late session does not replace the load error');
        assert.equal(m.value.items.length, 0);
      } finally { m.dispose(); }
    });
  });

  test(`${label}: Retry after the timed-out wait waits for the session again and shows the rows`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(list, { sessionAnswersImmediately: false });
      try {
        await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
        assert.equal(m.value.error, loadError);
        act(() => { void m.value.retry(); });
        assert.equal(m.sessions.length, 2, 'Retry waited for the session again');
        assert.equal(m.value.error, null);
        await act(async () => m.sessions[1].resolve({ data: { session: null }, error: null }));
        assert.equal(m.pages.length, 1);
        await act(async () => m.pages[0].resolve(answer([makeRow('1')])));
        assert.equal(m.value.error, null);
        assert.equal(m.value.items.length, 1);
      } finally { m.dispose(); }
    });
  });

  test(`${label}: a quick session and a slow but answered request (19 s) still load`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(list);
      try {
        await flush();
        assert.equal(m.pages.length, 1);
        await act(async () => tick(19000));
        assert.equal(m.value.error, null, 'the session budget does not cover the request');
        await act(async () => m.pages[0].resolve(answer([makeRow('1')])));
        assert.equal(m.value.error, null);
        assert.equal(m.value.items.length, 1);
      } finally { m.dispose(); }
    });
  });

  test(`${label}: a multi-page read whose pages each take 15 s (30 s together) still loads`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(list);
      try {
        await flush();
        await act(async () => tick(15000));
        await act(async () => m.pages[0].resolve(answer(Array.from({ length: 200 }, (_, i) => makeRow(`a${i}`)), 400)));
        assert.equal(m.pages.length, 2, 'the second page was requested');
        await act(async () => tick(15000));
        assert.equal(m.value.error, null, '30 s in, the read is still waiting for its page');
        await act(async () => m.pages[1].resolve(answer(Array.from({ length: 200 }, (_, i) => makeRow(`b${i}`)), 400)));
        assert.equal(m.value.error, null);
        assert.equal(m.value.items.length, 400);
      } finally { m.dispose(); }
    });
  });
}

test('the household lookup whose session wait never ends ends as household_unavailable, and Retry looks again', async () => {
  await withFakeTimers(async tick => {
    const lookups = [], sessions = [];
    const supabase = {
      auth: { getSession: () => { const d = deferred(); sessions.push(d); return d.promise; } },
      from() { return { select() { return this; }, eq() { return this; },
        maybeSingle() { const d = deferred(); lookups.push(d); return d.promise; } }; },
    };
    const { useHousehold } = load('hooks/useHousehold.ts', { '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) } });
    let value;
    function Probe() { value = useHousehold(); return null; }
    let renderer;
    act(() => { renderer = create(React.createElement(Probe)); });
    try {
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
      assert.equal(value.error, 'household_unavailable');
      assert.equal(value.loading, false);
      assert.equal(lookups.length, 0, 'no lookup was sent while the session was pending');
      act(() => { void value.refreshHousehold(); });
      await act(async () => sessions[1].resolve({ data: { session: null }, error: null }));
      assert.equal(lookups.length, 1);
      await act(async () => lookups[0].resolve({ data: { household_id: 'h' }, error: null }));
      assert.equal(value.householdId, 'h');
      assert.equal(value.error, null);
    } finally { act(() => renderer.unmount()); }
  });
});

test('the real client: a session restore that never answers sends no request, and the bounded wait ends as an AbortError', async () => {
  await withFakeTimers(async tick => {
    const sent = [];
    const client = createClient('http://pantryflow.invalid', 'anon-key', {
      global: { fetch: input => { sent.push(String(input)); return Promise.resolve(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })); } },
      auth: { storage: { getItem: () => new Promise(() => {}), setItem: async () => {}, removeItem: async () => {} }, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const outcome = Promise.allSettled([awaitSession(client)]);
    await Promise.resolve();
    tick(DATA_REQUEST_TIMEOUT_MS);
    const [result] = await outcome;
    assert.equal(sent.length, 0, 'no request was sent while the session was pending');
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason.name, 'AbortError');
  });
});

test('boundedWait passes an answer through', async () => {
  assert.equal(await boundedWait(Promise.resolve('ok')), 'ok');
});

test('boundedWait passes a failure through unchanged', async () => {
  const failure = new Error('offline');
  await assert.rejects(boundedWait(Promise.reject(failure)), error => error === failure);
});

// The real settings screen with a sign-out the test controls.
function settingsScreen(signOut) {
  const theme = load('lib/theme.ts');
  const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: s => s },
    Alert: { alert: (_t, _m, buttons) => buttons[1].onPress() } }; // KAN-217: Sign Out confirms first; these tests press the confirm button.
  const navigation = [];
  const InlineError = load('components/InlineError.tsx', { 'react-native': native }).InlineError;
  const { default: Settings } = load('app/(tabs)/settings.tsx', {
    'react-native': native, '@/lib/theme': theme, '@/lib/language': load('lib/language.ts'),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ replace: path => navigation.push(path) }) },
    '@/components/Button': { Button: 'Button' }, '@/components/InlineError': { InlineError },
    '@/components/OptionChips': { OptionChips: 'OptionChips' }, '@/components/LegalLinks': { LegalLinks: 'LegalLinks' },
    '@/components/SettingsSection': load('components/SettingsSection.tsx', { 'react-native': native, '@/lib/theme': theme }),
    '@/lib/app-version': load('lib/app-version.ts'), 'expo-constants': { __esModule: true, default: { expoConfig: null } },
    '@/lib/auth': { useAuth: () => ({ user: { id: 'u1' }, signOut }) },
    '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k, setLocale: () => {} }) },
    '@/lib/profile-language': { saveProfileLanguage: async () => {}, setPendingLanguage: async () => {}, clearPendingLanguage: async () => {}, noteLanguageChoice: () => {} },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Settings)); });
  return { navigation, renderer, button: () => renderer.root.findByProps({ testID: 'settings-signout' }),
    dispose: () => act(() => renderer.unmount()) };
}

// KAN-197: the screen no longer bounds the sign-out itself (the provider's call is bounded inside). It shows err_signout when the call
// rejects (a stalled session read, a marker, a removal the store does not confirm) and routes by the outcome otherwise.
test('a sign-out that rejects shows err_signout, the button is usable again, and nothing is navigated', async () => {
  const f = settingsScreen(() => Promise.reject(new Error('stalled')));
  try {
    await act(async () => { await f.button().props.onPress(); });
    assert.match(JSON.stringify(f.renderer.toJSON()), /err_signout/);
    assert.equal(f.button().props.loading, false);
    assert.equal(f.navigation.length, 0);
  } finally { f.dispose(); }
});

test('after a rejected sign-out, pressing the button again signs out and clears the error', async () => {
  let calls = 0;
  const f = settingsScreen(() => (++calls === 1 ? Promise.reject(new Error('stalled')) : Promise.resolve('signed_out')));
  try {
    await act(async () => { await f.button().props.onPress(); });
    await act(async () => f.button().props.onPress());
    assert.deepEqual(f.navigation, ['/(auth)/login']);
    assert.doesNotMatch(JSON.stringify(f.renderer.toJSON()), /err_signout/);
  } finally { f.dispose(); }
});

test('a sign-out that only reached this device opens the login screen with the signed_out_local notice', async () => {
  const f = settingsScreen(() => Promise.resolve('local'));
  try {
    await act(async () => f.button().props.onPress());
    assert.deepEqual(f.navigation, [{ pathname: '/(auth)/login', params: { notice: 'signed_out_local' } }]);
    assert.doesNotMatch(JSON.stringify(f.renderer.toJSON()), /err_signout/);
  } finally { f.dispose(); }
});

test('the button shows progress while the sign-out is pending', async () => {
  const pending = deferred();
  const f = settingsScreen(() => pending.promise);
  try {
    await act(async () => { void f.button().props.onPress(); });
    assert.equal(f.button().props.loading, true);
    await act(async () => pending.resolve('signed_out'));
    assert.equal(f.button().props.loading, false);
  } finally { f.dispose(); }
});

// The matrix says a sign-out that finishes after the wait still signs the session out: the provider removes the session once the
// (late) global logout answers, so the screen's wait never leaves a signed-out server session behind a signed-in app.
test('a global logout that answers late still clears the session in the auth provider', async () => {
  const restored = deferred(), late = deferred();
  let current = null, restoreCalls = 0;
  const auth = {
    getSession: () => (restoreCalls++ === 0 ? restored.promise : Promise.resolve({ data: { session: current }, error: null })),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => { current = null; return { error: null }; },
  };
  const boundary = signOutBoundary(auth, { answer: () => late.promise });
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...boundary.stubs, './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
    'expo-linking': { createURL: () => 'pantryflow://auth/callback' }, './native-auth-crypto': { assertSecurePkce() {} } });
  let value;
  function Consumer() { value = useAuth(); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
  try {
    current = { access_token: 't', user: { id: 'u', email: 'u@example.test' } };
    await act(async () => restored.resolve({ data: { session: current }, error: null }));
    assert.equal(value.user.id, 'u');
    let outcome;
    await act(async () => { outcome = value.signOut(); });
    assert.equal(value.user.id, 'u', 'still signed in while the logout is pending');
    await act(async () => late.resolve('proven'));
    assert.equal(await outcome, 'signed_out');
    assert.equal(value.session, null);
    assert.equal(value.user, null);
  } finally { act(() => renderer.unmount()); }
});

// KAN-137, cold start: the provider's own session restore waits on the same refresh.
function restoreFixture(getSession) {
  const auth = { getSession, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) };
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { ...require('./helpers.cjs').authProviderBoundary(), './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
    './supabase': { supabase: { auth } }, 'expo-linking': { createURL: () => 'pantryflow://auth/callback' }, './native-auth-crypto': { assertSecurePkce() {} } });
  let value;
  function Consumer() { value = useAuth(); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
  return { get value() { return value; }, dispose: () => act(() => renderer.unmount()) };
}

test('a cold-start session restore that never answers ends in the restore error after the data timeout', async () => {
  await withFakeTimers(async tick => {
    const f = restoreFixture(() => new Promise(() => {}));
    try {
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS - 1));
      assert.equal(f.value.loading, true, 'still restoring just before the timeout');
      await act(async () => tick(1));
      assert.equal(f.value.loading, false);
      assert.equal(f.value.error, 'err_restore_session');
      assert.equal(f.value.session, null);
    } finally { f.dispose(); }
  });
});

test('a quick cold-start session restore is unaffected by the timeout', async () => {
  await withFakeTimers(async tick => {
    const f = restoreFixture(async () => ({ data: { session: { user: { id: 'u' } } }, error: null }));
    try {
      await flush();
      assert.equal(f.value.user.id, 'u');
      assert.equal(f.value.error, null);
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS * 2));
      assert.equal(f.value.user.id, 'u');
      assert.equal(f.value.error, null, 'the cleared timer does not fire into a restored session');
    } finally { f.dispose(); }
  });
});

test('a late answer of the restore call after the timeout is ignored (auth-state listener stubbed): the restore error stays until Retry', async () => {
  await withFakeTimers(async tick => {
    const late = deferred();
    let calls = 0;
    const f = restoreFixture(() => (++calls === 1 ? late.promise : Promise.resolve({ data: { session: { user: { id: 'u' } } }, error: null })));
    try {
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
      assert.equal(f.value.error, 'err_restore_session');
      await act(async () => late.resolve({ data: { session: { user: { id: 'stale' } } }, error: null }));
      assert.equal(f.value.error, 'err_restore_session', 'the late answer did not leave a mixed state');
      assert.equal(f.value.session, null);
      await act(async () => f.value.retrySession());
      assert.equal(f.value.user.id, 'u');
      assert.equal(f.value.error, null);
    } finally { f.dispose(); }
  });
});

// ---- KAN-161 (UX-32): the session wait before every write ends after the data timeout ----
// The write has not started then, so the failure is a confirmed "not sent": coded, never unconfirmed,
// no re-read. A test that waits on a timeout races a named deadline, so a missing timeout fails
// instead of hanging.
const NO_TIMEOUT = 'NO_TIMEOUT_WITHIN_DEADLINE';
// The deadline starts when the outcome is awaited (after the clock was ticked), not when the write starts.
const settles = promise => {
  const settled = promise.then(value => ({ value }), error => ({ error }));
  return { then: (yes, no) => Promise.race([settled, new Promise(resolve => setImmediate(() => resolve({ error: NO_TIMEOUT })))]).then(yes, no) };
};
const sessionOk = { data: { session: null }, error: null };
const writeOutcome = load('lib/write-outcome.ts');

test('awaitSessionBeforeWrite throws the coded error after the data timeout, and the code is a confirmed failure', async () => {
  await withFakeTimers(async tick => {
    const wait = settles(awaitSessionBeforeWrite({ auth: { getSession: () => new Promise(() => {}) } }));
    await Promise.resolve();
    tick(DATA_REQUEST_TIMEOUT_MS - 1);
    tick(1);
    const { error } = await wait;
    assert.notEqual(error, NO_TIMEOUT, 'the wait ended');
    assert.equal(error.code, SESSION_WAIT_TIMEOUT);
    assert.equal(SESSION_WAIT_TIMEOUT, 'PF_SESSION_WAIT_TIMEOUT');
    assert.equal(isSessionWaitTimeout(error), true);
    assert.equal(writeOutcome.isUncodedFailure(error), false);
  });
});

// The error as a screen receives it, made by the real bounded wait (a 1 ms limit, no fake timers).
const timedOutWait = () => awaitSessionBeforeWrite({ auth: { getSession: () => new Promise(() => {}) } }, 1).then(() => assert.fail('the wait should time out'), error => error);

test('a timed-out session wait maps to the existing save error keys, never to unconfirmed or missing', async () => {
  const error = await timedOutWait();
  assert.equal(error.code, SESSION_WAIT_TIMEOUT);
  assert.equal(PANTRY_DATA.itemSaveErrorKey(error), 'err_save_item');
  assert.equal(SHOPPING_DATA.shoppingErrorKey(error), 'err_save_shopping');
});

test('awaitSessionBeforeWrite passes a quick session and an error answer through unchanged', async () => {
  await awaitSessionBeforeWrite({ auth: { getSession: async () => sessionOk } });
  const failure = new Error('offline');
  const { error } = await settles(awaitSessionBeforeWrite({ auth: { getSession: () => Promise.reject(failure) } }));
  assert.equal(error, failure);
  assert.equal(isSessionWaitTimeout(failure), false);
  assert.equal(isSessionWaitTimeout(undefined), false);
  assert.equal(isSessionWaitTimeout(null), false);
});

// A client whose session waits are scripted: each getSession call takes the next script entry
// ('hang' never answers; anything else answers at once).
function scriptedClient(script = []) {
  const log = [];
  const waits = { count: 0 };
  const chain = terminal => {
    const q = {};
    for (const m of ['select', 'eq', 'in', 'order', 'insert', 'update']) q[m] = () => q;
    q.delete = () => { q.deleting = true; return q; };
    q.single = q.maybeSingle = () => Promise.resolve(terminal());
    q.then = (yes, no) => Promise.resolve(terminal()).then(yes, no);
    return q;
  };
  return { log, waits, script,
    auth: { getSession: () => { waits.count++; return script.shift() === 'hang' ? new Promise(() => {}) : Promise.resolve(sessionOk); } },
    from(table) {
      log.push(table);
      const make = table === 'pantry_items' ? pantryRow : shoppingRow;
      const q = chain(() => ({ data: q.deleting ? [{ id: 'w' }] : make('w'), error: null }));
      return q;
    } };
}

const hanging = () => scriptedClient(['hang']);
const SHOPPING_DATA = load('lib/shopping-data.ts');
const PANTRY_DATA = load('lib/pantry-data.ts');
const DATA_WRITES = [
  ['writeItemStatus', c => PANTRY_DATA.writeItemStatus(c, 'h', 'i', 'low', 'out')],
  ['insertShoppingItem', c => SHOPPING_DATA.insertShoppingItem(c, 'h', 'u', { name: 'Milk' })],
  ['renameShoppingItem', c => SHOPPING_DATA.renameShoppingItem(c, 'h', 'i', 'Oats')],
  ['setShoppingItemChecked', c => SHOPPING_DATA.setShoppingItemChecked(c, 'h', 'i', true)],
  ['deleteShoppingItem', c => SHOPPING_DATA.deleteShoppingItem(c, 'h', 'i')],
  ['deleteCompletedShoppingItems', c => SHOPPING_DATA.deleteCompletedShoppingItems(c, 'h', ['a'])],
];
for (const [name, run] of DATA_WRITES) {
  test(`${name}: a session wait that never answers rejects with SESSION_WAIT_TIMEOUT after 20 s and sends no request`, async () => {
    await withFakeTimers(async tick => {
      const client = hanging();
      const outcome = settles(run(client));
      await Promise.resolve();
      tick(DATA_REQUEST_TIMEOUT_MS - 1);
      tick(1);
      const { error } = await outcome;
      assert.notEqual(error, NO_TIMEOUT, 'the write ended at the limit');
      assert.equal(error.code, SESSION_WAIT_TIMEOUT);
      assert.equal(writeOutcome.isUncodedFailure(error), false, 'a confirmed failure, not an unknown outcome');
      assert.equal(client.log.length, 0, 'no request was made');
      assert.equal(client.waits.count, 1);
    });
  });

  test(`${name}: a quick session makes exactly one request`, async () => {
    const client = scriptedClient();
    await run(client);
    assert.equal(client.log.length, 1);
    assert.equal(client.waits.count, 1);
  });
}

test('writeItemStatus: a timed-out wait is not mapped to the unknown-outcome code', async () => {
  await withFakeTimers(async tick => {
    const outcome = settles(DATA_WRITES[0][1](hanging()));
    await Promise.resolve();
    tick(DATA_REQUEST_TIMEOUT_MS);
    const { error } = await outcome;
    assert.notEqual(error, NO_TIMEOUT, 'the write ended at the limit');
    assert.notEqual(error.code, PANTRY_DATA.PANTRY_STATUS_UNKNOWN);
    assert.equal(error.code, SESSION_WAIT_TIMEOUT);
  });
});

test('writeItemStatus with previous === next: a hung session rejects with SESSION_WAIT_TIMEOUT at 20 s and makes no request', async () => {
  await withFakeTimers(async tick => {
    const client = hanging();
    const outcome = settles(PANTRY_DATA.writeItemStatus(client, 'h', 'i', 'low', 'low'));
    await Promise.resolve();
    tick(DATA_REQUEST_TIMEOUT_MS);
    const { error } = await outcome;
    assert.notEqual(error, NO_TIMEOUT, 'the check ended at the limit');
    assert.equal(error.code, SESSION_WAIT_TIMEOUT);
    assert.equal(client.log.length, 0, 'no request was made');
    assert.equal(client.waits.count, 1);
  });
});

// The providers' real write side over the scripted client. The first wait is the initial read.
function mountWritable([, hookFile, hookName, Provider, dataFile, dataStub], rows = []) {
  const client = scriptedClient();
  const base = client.from.bind(client);
  client.from = table => {
    const q = base(table);
    q.range = () => { client.log.push(`${table}.page`); return Promise.resolve({ data: rows, count: rows.length, error: null }); };
    return q;
  };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase: client }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  const hooks = load(hookFile, { ...boundary, './household-list': load('hooks/household-list.ts', boundary), [dataStub]: load(dataFile) });
  let value;
  function Probe() { value = hooks[hookName](); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(hooks[Provider], null, React.createElement(Probe))); });
  return { client, get value() { return value; }, dispose: () => act(() => renderer.unmount()) };
}
const completedRow = (id, name = id) => ({ ...shoppingRow(id), name, is_checked: true, completed_at: '2026-01-02' });
const pantryInput = { name: 'Rice', category: 'other', location: 'pantry' };

const HOOK_WRITES = [
  ['pantry', LISTS[0], 'addItem', v => v.addItem(pantryInput), []],
  ['pantry', LISTS[0], 'updateItem', v => v.updateItem('i1', { ...pantryInput, name: 'Oats' }), [pantryRow('i1')]],
  ['pantry', LISTS[0], 'deleteItem', v => v.deleteItem('i1'), [pantryRow('i1')]],
  ['shopping', LISTS[1], 'addItem', v => v.addItem({ name: 'Rice' }), []],
  ['shopping', LISTS[1], 'renameItem', v => v.renameItem('i1', 'Oats'), [shoppingRow('i1')]],
  ['shopping', LISTS[1], 'completeItem', v => v.completeItem('i1'), [shoppingRow('i1')]],
  ['shopping', LISTS[1], 'reopenItem', v => v.reopenItem('i1'), [completedRow('i1', 'Tea')]],
  ['shopping', LISTS[1], 'deleteItem', v => v.deleteItem('i1'), [shoppingRow('i1')]],
  ['shopping', LISTS[1], 'clearCompleted', v => v.clearCompleted(), [completedRow('w')]],
];
for (const [label, list, name, run, rows] of HOOK_WRITES) {
  test(`${label} ${name}: a timed-out session wait rejects coded at 20 s, sends nothing, re-reads nothing, releases its lock; a retry makes one request`, async () => {
    await withFakeTimers(async tick => {
      const m = mountWritable(list, rows);
      try {
        await flush();
        const before = m.client.log.length;
        assert.equal(m.client.log.filter(entry => entry.endsWith('.page')).length, 1, 'the initial read ran');
        m.client.script.push('hang');
        let outcome;
        act(() => { outcome = settles(run(m.value)); });
        await flush();
        tick(DATA_REQUEST_TIMEOUT_MS);
        await flush();
        const { error } = await outcome;
        assert.notEqual(error, NO_TIMEOUT, 'the write ended at the limit');
        assert.equal(error.code, SESSION_WAIT_TIMEOUT, 'stays coded up to the screen');
        assert.equal(m.client.log.length, before, 'no write request and no re-read');
        // The lock is released and the retry, with a quick session, sends exactly one request.
        await act(async () => { await run(m.value); });
        assert.equal(m.client.log.slice(before).filter(entry => !entry.endsWith('.page')).length, 1, 'a write, not a read');
        assert.equal(m.client.log.length, before + 1, 'one request, no re-read');
      } finally { m.dispose(); }
    });
  });
}

test('shopping reopenCompleted stops at the first timed-out session wait: one wait, not one per entry', async () => {
  await withFakeTimers(async tick => {
    const m = mountWritable(LISTS[1], ['a', 'b', 'c'].map(id => completedRow(id, `Item ${id}`)));
    try {
      await flush();
      const before = m.client.waits.count;
      const requestsBefore = m.client.log.length;
      m.client.script.push('hang', 'hang', 'hang');
      let outcome;
      act(() => { outcome = settles(m.value.reopenCompleted()); });
      await flush();
      tick(DATA_REQUEST_TIMEOUT_MS);
      await flush();
      const { error } = await outcome;
      assert.notEqual(error, NO_TIMEOUT, 'the run ended after the first wait');
      assert.equal(error.code, SESSION_WAIT_TIMEOUT);
      assert.equal(m.client.waits.count - before, 1, 'one wait');
      assert.equal(m.client.log.length, requestsBefore, 'no request');
    } finally { m.dispose(); }
  });
});
