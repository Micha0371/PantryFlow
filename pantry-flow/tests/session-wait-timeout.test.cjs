const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { createClient } = require('@supabase/supabase-js');
const { load, deferred, inertReactNative } = require('./helpers.cjs');

// KAN-137 (UX-14): a data request first waits for the session. When the token refresh behind that
// wait never answers, a list read, the household lookup and a sign-out waited forever. The refresh
// request itself stays excluded from request timeouts (see lib/auth-timeout.ts); only the WAIT for
// the session ends, after the data timeout, with the screen's load error or sign-out error. The
// requests that follow keep their own timeouts, one per page. Retry then reads again.
const { DATA_REQUEST_TIMEOUT_MS, boundedWait, awaitSession } = load('lib/auth-timeout.ts');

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
  const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: s => s } };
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

test('sign-out whose call never ends shows err_signout after the data timeout and the button is usable again', async () => {
  await withFakeTimers(async tick => {
    const f = settingsScreen(() => new Promise(() => {}));
    try {
      await act(async () => { void f.button().props.onPress(); });
      assert.equal(f.button().props.loading, true, 'the button shows progress while waiting');
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
      assert.match(JSON.stringify(f.renderer.toJSON()), /err_signout/);
      assert.equal(f.button().props.loading, false);
      assert.equal(f.navigation.length, 0);
    } finally { f.dispose(); }
  });
});

test('after a timed-out sign-out, pressing the button again signs out', async () => {
  await withFakeTimers(async tick => {
    let calls = 0;
    const f = settingsScreen(() => (++calls === 1 ? new Promise(() => {}) : Promise.resolve()));
    try {
      await act(async () => { void f.button().props.onPress(); });
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
      await act(async () => f.button().props.onPress());
      assert.deepEqual(f.navigation, ['/(auth)/login']);
      assert.doesNotMatch(JSON.stringify(f.renderer.toJSON()), /err_signout/);
    } finally { f.dispose(); }
  });
});

// The matrix says a sign-out that finishes after the timeout still signs the session out: the
// provider's own signOut is unbounded, so the screen's timeout never leaves a signed-out server
// session behind a signed-in app.
test('a sign-out that finishes after the screen gave up still clears the session in the auth provider', async () => {
  const restored = deferred(), finished = deferred();
  const auth = {
    getSession: () => restored.promise,
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: () => finished.promise,
  };
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
    './supabase': { supabase: { auth } }, 'expo-linking': { createURL: () => 'pantryflow://auth/callback' }, './native-auth-crypto': { assertSecurePkce() {} } });
  let value;
  function Consumer() { value = useAuth(); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(AuthProvider, null, React.createElement(Consumer))); });
  try {
    await act(async () => restored.resolve({ data: { session: { user: { id: 'u' } } }, error: null }));
    assert.equal(value.user.id, 'u');
    act(() => { void value.signOut(); });
    await act(async () => finished.resolve({ error: null }));
    assert.equal(value.session, null);
    assert.equal(value.user, null);
  } finally { act(() => renderer.unmount()); }
});

// KAN-137, cold start: the provider's own session restore waits on the same refresh.
function restoreFixture(getSession) {
  const auth = { getSession, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({ error: null }) };
  const { AuthProvider, useAuth } = load('lib/auth.tsx', { './i18n': { useTranslation: () => ({ locale: 'en' }) }, './profile-language': { setPendingLanguage: async () => {} },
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
