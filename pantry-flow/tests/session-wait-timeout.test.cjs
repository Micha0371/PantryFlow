const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { createClient } = require('@supabase/supabase-js');
const { load, deferred, inertReactNative } = require('./helpers.cjs');

// KAN-137 (UX-14): a data request first waits for the session. When the token refresh behind that
// wait never answers, a list read, the household lookup and a sign-out waited forever. The refresh
// request itself stays excluded from request timeouts (see lib/auth-timeout.ts); only the WAIT ends,
// after the data timeout, with the screen's load error or sign-out error. Retry then reads again.
const { DATA_REQUEST_TIMEOUT_MS, boundedWait } = load('lib/auth-timeout.ts');
const pantryData = load('lib/pantry-data.ts');
const shoppingData = load('lib/shopping-data.ts');

const withFakeTimers = async body => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try { await body(ms => mock.timers.tick(ms)); } finally { mock.timers.reset(); }
};

// The providers' real read side, with the data layer replaced by reads the test controls.
function mountList(hookFile, hookName, Provider, dataStub, fetchName) {
  const reads = [];
  const data = { ...(dataStub === '@/lib/pantry-data' ? pantryData : shoppingData), [fetchName]: () => { const d = deferred(); reads.push(d); return d.promise; } };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase: {} }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  const hooks = load(hookFile, { ...boundary, './household-list': load('hooks/household-list.ts', boundary), [dataStub]: data });
  let value;
  function Probe() { value = hooks[hookName](); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(hooks[Provider], null, React.createElement(Probe))); });
  return { reads, get value() { return value; }, dispose: () => act(() => renderer.unmount()) };
}

for (const [label, hookFile, hookName, Provider, dataStub, fetchName, loadError] of [
  ['pantry', 'hooks/usePantryItems.tsx', 'usePantryItems', 'PantryProvider', '@/lib/pantry-data', 'fetchAllItems', 'err_load_items'],
  ['shopping', 'hooks/useShoppingItems.tsx', 'useShoppingItems', 'ShoppingProvider', '@/lib/shopping-data', 'fetchAllShoppingItems', 'err_load_shopping'],
]) {
  test(`${label}: a read whose session wait never ends shows the load error after the data timeout`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(hookFile, hookName, Provider, dataStub, fetchName);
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

  test(`${label}: Retry after the timed-out wait reads again and shows the answer`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(hookFile, hookName, Provider, dataStub, fetchName);
      try {
        await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
        assert.equal(m.value.error, loadError);
        act(() => { void m.value.retry(); });
        assert.equal(m.reads.length, 2, 'Retry started a second read');
        assert.equal(m.value.error, null);
        await act(async () => m.reads[1].resolve([]));
        assert.equal(m.value.error, null);
        assert.equal(m.value.loading, false);
      } finally { m.dispose(); }
    });
  });

  test(`${label}: an answer that arrives after the timeout does not replace the load error`, async () => {
    await withFakeTimers(async tick => {
      const m = mountList(hookFile, hookName, Provider, dataStub, fetchName);
      try {
        await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
        assert.equal(m.value.error, loadError);
        await act(async () => m.reads[0].resolve([{ id: 'late', household_id: 'h' }]));
        assert.equal(m.value.error, loadError, 'the late answer is ignored');
        assert.equal(m.value.items.length, 0);
      } finally { m.dispose(); }
    });
  });
}

test('the household lookup whose session wait never ends ends as household_unavailable, and Retry looks again', async () => {
  await withFakeTimers(async tick => {
    const lookups = [];
    const supabase = { from() { return { select() { return this; }, eq() { return this; },
      maybeSingle() { const d = deferred(); lookups.push(d); return d.promise; } }; } };
    const { useHousehold } = load('hooks/useHousehold.ts', { '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) } });
    let value;
    function Probe() { value = useHousehold(); return null; }
    let renderer;
    act(() => { renderer = create(React.createElement(Probe)); });
    try {
      await act(async () => tick(DATA_REQUEST_TIMEOUT_MS));
      assert.equal(value.error, 'household_unavailable');
      assert.equal(value.loading, false);
      act(() => { void value.refreshHousehold(); });
      assert.equal(lookups.length, 2);
      await act(async () => lookups[1].resolve({ data: { household_id: 'h' }, error: null }));
      assert.equal(value.householdId, 'h');
      assert.equal(value.error, null);
    } finally { act(() => renderer.unmount()); }
  });
});

test('the real client: a session restore that never answers holds a query back, and the bounded wait ends it', async () => {
  await withFakeTimers(async tick => {
    const sent = [];
    const client = createClient('http://pantryflow.invalid', 'anon-key', {
      global: { fetch: input => { sent.push(String(input)); return Promise.resolve(new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })); } },
      auth: { storage: { getItem: () => new Promise(() => {}), setItem: async () => {}, removeItem: async () => {} }, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const outcome = Promise.allSettled([boundedWait(client.from('t').select('*'))]);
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
