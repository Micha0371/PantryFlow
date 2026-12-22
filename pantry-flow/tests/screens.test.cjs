const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');
const theme = load('lib/theme.ts');
const native = { Keyboard: { dismiss: () => {} }, Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', FlatList: 'FlatList', RefreshControl: 'RefreshControl',
  Pressable: 'Pressable', ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: { OS: 'ios' }, StyleSheet: { create: styles => styles }, Animated: { View: 'AnimatedView' } };
const t = key => key;
// KAN-39: the real announcement hook and live region, with a recording AccessibilityInfo.
const inlineError = load('components/InlineError.tsx', { 'react-native': { Text: 'Text', View: 'View' } });
const makeShared = announced => {
const announcement = load('hooks/useErrorAnnouncement.ts', {
  '@/lib/accessibility': load('lib/accessibility.ts', { 'react-native': { Platform: { OS: 'android' }, AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } } }),
  'expo-router': { useFocusEffect: callback => React.useEffect(callback, [callback]) } });
const shared = { 'react-native': native, '@/lib/theme': theme,
  '@/components/MissingItemState': load('components/MissingItemState.tsx', { 'react-native': native, '@/lib/theme': theme, '@/components/Button': { Button: 'Button' }, '@/lib/i18n': { useTranslation: () => ({ t }) } }),
  '@/components/BrandHeader': { BrandHeader: 'BrandHeader' }, '@/components/FormFooter': { FormFooter: 'FormFooter' }, '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
  '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/components/Button': { Button: 'Button' },
  '@/hooks/useErrorAnnouncement': announcement, '@/components/InlineError': inlineError,
  '@/hooks/useFormError': load('hooks/useFormError.ts'), '@/hooks/useDiscardGuard': { useDiscardGuard: () => () => {} },
  '@/lib/auth-error': load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') }),
  '@/lib/email-shape': load('lib/email-shape.ts'),
  '@/lib/password-policy': load('lib/password-policy.ts'),
  '@/components/NewPasswordField': load('components/NewPasswordField.tsx', { 'react-native': native, '@/lib/theme': theme,
    '@/components/Input': { Input: 'Input' }, '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/lib/accessibility': { announce: () => {} },
    '@/lib/password-policy': load('lib/password-policy.ts') }),
  // KAN-61: the Settings language row is inert in the sign-out tests.
  '@/components/OptionChips': { OptionChips: 'OptionChips' }, '@/lib/language': load('lib/language.ts'), '@/lib/profile-language': {},
  // KAN-139: the Settings sections and the version row are inert here; tests/legal-links.test.cjs covers them.
  '@/components/SettingsSection': load('components/SettingsSection.tsx', { 'react-native': native, '@/lib/theme': theme }),
  '@/lib/app-version': load('lib/app-version.ts'), 'expo-constants': { __esModule: true, default: { expoConfig: null } },
  // B5: the privacy links in Settings are inert here; tests/legal-links.test.cjs covers them.
  '@/components/LegalLinks': { LegalLinks: 'LegalLinks' },
  // UX-01B list wiring: modules the pantry list imports, inert in these tests.
  '@/components/StatusSelector': { StatusSelector: 'StatusSelector' },
  '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ prompting: false, offer: () => {}, invalidate: () => {}, wouldOffer: (saved, previous) => load('lib/pantry-shopping.ts').offersShoppingAdd(previous, saved.status) }), notice: () => {} },
  '@/lib/pantry-data': load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': load('lib/constants.ts'), './pagination': load('lib/pagination.ts') }),
  '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'),
  // The cart on each row (KAN-151): an empty, loaded shopping list.
  '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, addItem: async () => ({}), reopenItem: async () => ({}) }) },
  '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
  '@/lib/accessibility': { announce: () => {} },
  // KAN-92 search: inert here; the rows come through unfiltered.
  '@/components/SearchField': { SearchField: 'SearchField' },
  '@/components/FilterSheet': { FilterSheet: 'FilterSheet' }, '@/lib/pantry-search': { filterPantryItems: items => items },
  '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: callback => React.useEffect(callback, [callback]) } }), };
return shared;
};
const shared = () => makeShared([]);
const politeRegions = renderer => renderer.root.findAll(n => n.type === 'View' && n.props.accessibilityLiveRegion === 'polite');
// The real single-open hook runs with the same router stub; the list stays focused.
const routerStubs = (push, navigate = () => {}) => {
  const expoRouter = { useRouter: () => ({ push }), router: { navigate: route => navigate(route) }, useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }), useScrollToTop: () => {}, useFocusEffect: callback => React.useEffect(callback, [callback]) };
  return { 'expo-router': expoRouter, '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 }, '@/hooks/useSingleOpen': load('hooks/useSingleOpen.ts', { 'expo-router': expoRouter }) };
};

test('initial inventory loading shows progress without claiming an empty pantry', () => {
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(() => {}), '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items: [], loading: true, error: null }) },
  });
  let renderer;
  try {
    act(() => { renderer = create(React.createElement(Screen)); });
    assert.equal(renderer.root.findAllByType('EmptyState').length, 0);
    assert.equal(renderer.root.findAllByType('Spinner').length, 1);
  } finally { if (renderer) act(() => renderer.unmount()); }
});

test('a failed initial pantry load shows retry instead of claiming the pantry is empty', () => {
  let retries = 0;
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(() => {}), '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items: [], loading: false, error: 'err_load_items', retry: () => retries++ }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  assert.equal(renderer.root.findAllByType('EmptyState').length, 0);
  act(() => renderer.root.findByType('Button').props.onPress());
  assert.equal(retries, 1);
  act(() => renderer.unmount());
});

test('empty pantry offers add navigation and populated pantry opens the selected item', ctx => {
  const navigation = [];
  let items = [];
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(route => navigation.push(route)),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items, loading: false, error: null, isUnconfirmed: () => false }) },
  });
  // The add action and the rows share one lock (KAN-38). The list never blurs
  // here, so the one-second fallback releases it before the row tap. The
  // test-scoped mock is restored after the test, even when an assertion fails.
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    act(() => renderer.root.findByType('EmptyState').props.onCtaPress());
    assert.deepEqual(navigation, ['/add-item']);
    ctx.mock.timers.tick(1000);
    items = [{ id: 'selected-item', name: 'Milk' }];
    act(() => renderer.update(React.createElement(Screen)));
    assert.equal(renderer.root.findAllByType('EmptyState').length, 0);
    const row = renderer.root.findByType('FlatList').props.renderItem({ item: items[0] }).props.children[0];
    act(() => row.props.onPress());
    assert.equal(navigation.at(-1), '/edit-item/selected-item');
  } finally { act(() => renderer.unmount()); }
});

test('the empty pantry shows the new subtitle and its second button switches to the Shopping tab (KAN-97)', () => {
  const navigation = [];
  const { en } = load('lib/i18n/en.ts');
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(() => {}, route => navigation.push(route)),
    '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] ?? key }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items: [], loading: false, error: null, isUnconfirmed: () => false }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const empty = renderer.root.findByType('EmptyState');
    assert.equal(empty.props.title, 'Your pantry is empty');
    assert.equal(empty.props.subtitle, en.empty_pantry_subtitle);
    assert.equal(empty.props.secondaryLabel, 'Go to shopping list');
    act(() => empty.props.onSecondaryPress());
    assert.deepEqual(navigation, ['/(tabs)/shopping']);
  } finally { act(() => renderer.unmount()); }
});

test('fast repeated pantry row taps open one edit screen, even on different rows (KAN-33)', () => {
  const navigation = [];
  const items = [{ id: 'a', name: 'Milk' }, { id: 'b', name: 'Eggs' }];
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(route => navigation.push(route)),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items, loading: false, error: null, isUnconfirmed: () => false }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const tap = item => renderer.root.findByType('FlatList').props.renderItem({ item }).props.children[0].props.onPress();
    act(() => { tap(items[0]); tap(items[0]); tap(items[1]); });
    assert.deepEqual(navigation, ['/edit-item/a']);
  } finally { act(() => renderer.unmount()); }
});

test('fast repeated add taps open one add screen (KAN-38)', () => {
  const navigation = [];
  let items = [];
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(route => navigation.push(route)),
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items, loading: false, error: null, isUnconfirmed: () => false }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const cta = renderer.root.findByType('EmptyState').props.onCtaPress;
    act(() => { cta(); cta(); });
    assert.deepEqual(navigation, ['/add-item']);
  } finally { act(() => renderer.unmount()); }

  navigation.length = 0;
  items = [{ id: 'a', name: 'Milk' }];
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const fab = () => renderer.root.findByProps({ testID: 'pantry-fab-add' }).props.onPress();
    const row = () => renderer.root.findByType('FlatList').props.renderItem({ item: items[0] }).props.children[0].props.onPress();
    act(() => { fab(); fab(); row(); });
    assert.deepEqual(navigation, ['/add-item']);
  } finally { act(() => renderer.unmount()); }
});

test('email-confirmation signup shows instructions and does not navigate to the pantry', async () => {
  const navigation = [];
  const { default: Register } = load('app/(auth)/register.tsx', { ...shared(),
    'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: path => navigation.push(path) }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/Input': { Input: 'Input' },
    '@/lib/auth': { useAuth: () => ({ signUp: async () => 'confirmation_required' }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Register)); });
  const inputs = renderer.root.findAllByType('Input');
  act(() => { inputs[0].props.onChangeText('Alice'); inputs[1].props.onChangeText('a@example.com'); inputs[2].props.onChangeText('milk and eggs on tuesday'); inputs[3].props.onChangeText('milk and eggs on tuesday'); });
  await act(async () => renderer.root.findByType('Button').props.onPress());
  assert.deepEqual(navigation, []);
  assert.match(JSON.stringify(renderer.toJSON()), /auth_check_email_message/);
  act(() => renderer.unmount());
});

test('sign-out failure is visible and does not navigate away', async () => {
  let navigation = 0;
  const { default: Settings } = load('app/(tabs)/settings.tsx', { ...shared(),
    'react-native': { ...native, Alert: { alert: (_t, _m, buttons) => buttons[1].onPress() } }, // KAN-217: Sign Out confirms first; these tests press the confirm button.
    'expo-router': { useRouter: () => ({ replace: () => navigation++ }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/lib/auth': { useAuth: () => ({ signOut: async () => { throw new Error('offline'); } }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Settings)); });
  await act(async () => renderer.root.findAllByType('Button').find(button => button.props.testID === 'settings-signout').props.onPress());
  assert.equal(navigation, 0);
  assert.match(JSON.stringify(renderer.toJSON()), /err_signout/);
  assert.equal(renderer.root.findAllByType('Button').find(button => button.props.testID === 'settings-signout').props.loading, false);
  act(() => renderer.unmount());
});

test('protected routes do not mount children during restoration, failure or signed-out access', () => {
  let state = { loading: true, error: null, session: null }, mounted = 0;
  const { AuthGate } = load('components/AuthGate.tsx', { ...shared(),
    'expo-router': { Redirect: 'Redirect' }, './Button': { Button: 'Button' },
    '@/lib/auth': { useAuth: () => ({ ...state, retrySession: async () => {} }) },
  });
  function Private() { mounted++; return React.createElement('Private'); }
  const tree = () => React.createElement(AuthGate, { requireSession: true }, React.createElement(Private));
  let renderer;
  act(() => { renderer = create(tree()); });
  assert.equal(mounted, 0);
  state = { loading: false, error: 'err_restore_session', session: null };
  act(() => renderer.update(tree()));
  assert.equal(mounted, 0);
  state = { loading: false, error: null, session: null };
  act(() => renderer.update(tree()));
  assert.equal(renderer.root.findByType('Redirect').props.href, '/(auth)/login');
  assert.equal(mounted, 0);
  state = { loading: false, error: null, session: { user: { id: 'u' } } };
  act(() => renderer.update(tree()));
  assert.equal(mounted, 1);
  act(() => renderer.unmount());
});

for (const [file, label] of [['app/add-item.tsx', 'item_add_button'], ['app/edit-item/[id].tsx', 'item_save_button']]) {
  test(`${file} translates a server unique-constraint rejection without navigating`, async () => {
    const constants = load('lib/constants.ts');
    const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
    const { en } = load('lib/i18n/en.ts');
    const mutation = load('hooks/useItemMutation.ts', { 'expo-router': {
      useFocusEffect: callback => React.useEffect(callback, [callback]),
    } });
    let navigations = 0;
    const existing = { id: '1', household_id: 'h', name: 'Oat milk', category: 'dairy', location: 'fridge', status: 'in_stock' };
    const duplicate = async () => { throw { code: '23505' }; };
    const { default: Screen } = load(file, { ...shared(),
      'expo-router': { useRouter: () => ({ back: () => navigations++ }), useLocalSearchParams: () => ({ id: '1' }) },
      '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] ?? key }) },
      '@/components/AuthGate': { AuthGate: ({ children }) => children },
      '@/components/Input': { Input: 'Input' }, '@/components/OptionChips': { OptionChips: 'OptionChips' },
      '@/hooks/useItemMutation': mutation, '@/lib/pantry-data': data, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'),
      '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
      '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
      '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'),
      '@/hooks/useShoppingPrompt': load('hooks/useShoppingPrompt.ts', { 'react-native': native,
        '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
        '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
        '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'), '@/lib/i18n': { useTranslation: () => ({ t }) },
        '@/hooks/household-scope': { useHouseholdScope: () => ({ householdId: 'h' }) } }),
      '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, householdId: 'h', loading: false, error: null,
        addItem: duplicate, updateItem: duplicate, getItem: () => existing }) },
    });
    let renderer;
    act(() => { renderer = create(React.createElement(Screen)); });
    act(() => renderer.root.findByType('Input').props.onChangeText('milk'));
    await act(async () => renderer.root.findAllByType('Button').find(button => button.props.label === en[label]).props.onPress());
    assert.equal(renderer.root.findByType('Input').props.error, en.err_duplicate_item);
    assert.equal(navigations, 0);
    act(() => renderer.unmount());
  });
}

test('a failed pantry load is announced on the focused tab after the tab is spoken (KAN-39)', () => {
  const announced = [];
  const shared = () => makeShared(announced);
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(),
    ...routerStubs(() => {}), '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items: [], loading: false, error: 'err_load_items', retry: () => {} }) },
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    act(() => { renderer = create(React.createElement(Screen)); });
    act(() => mock.timers.tick(1000));
    assert.deepEqual(announced, ['err_load_items']);
    const alert = renderer.root.find(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
    assert.equal(alert.props.children, 'err_load_items');
  } finally { if (renderer) act(() => renderer.unmount()); mock.timers.reset(); }
});

test('a sign-out failure appears inside a live region that was already mounted (KAN-39)', async () => {
  const { default: Settings } = load('app/(tabs)/settings.tsx', { ...shared(),
    'react-native': { ...native, Alert: { alert: (_t, _m, buttons) => buttons[1].onPress() } }, // KAN-217: Sign Out confirms first; these tests press the confirm button.
    'expo-router': { useRouter: () => ({ replace: () => {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/lib/auth': { useAuth: () => ({ signOut: async () => { throw new Error('offline'); } }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Settings)); });
  try {
    const [region] = politeRegions(renderer);
    assert.ok(region, 'the live region exists before any error');
    assert.equal(region.findAllByType('Text').length, 0);
    await act(async () => renderer.root.findAllByType('Button').find(button => button.props.testID === 'settings-signout').props.onPress());
    assert.equal(politeRegions(renderer)[0], region);
    const alert = region.findByType('Text');
    assert.equal(alert.props.accessibilityRole, 'alert');
    assert.equal(alert.props.children, 'err_signout');
  } finally { act(() => renderer.unmount()); }
});

test('a session restore failure is announced without a screen focus (KAN-39)', () => {
  const announced = [];
  const shared = () => makeShared(announced);
  let state = { loading: true, error: null, session: null };
  const { AuthGate } = load('components/AuthGate.tsx', { ...shared(),
    'expo-router': { Redirect: 'Redirect' }, './Button': { Button: 'Button' },
    '@/lib/auth': { useAuth: () => ({ ...state, retrySession: async () => {} }) },
  });
  const tree = () => React.createElement(AuthGate, null, React.createElement('Private'));
  let renderer;
  act(() => { renderer = create(tree()); });
  try {
    assert.deepEqual(announced, []);
    state = { loading: false, error: 'err_restore_session', session: null };
    act(() => renderer.update(tree()));
    assert.deepEqual(announced, ['err_restore_session']);
    assert.equal(renderer.root.find(n => n.type === 'Text' && n.props.accessibilityRole === 'alert').props.children,
      'err_restore_session');
  } finally { act(() => renderer.unmount()); }
});

test('an Add Item load error appears inside a live region that was already mounted (KAN-39)', () => {
  const constants = load('lib/constants.ts');
  const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
  let pantry = { refresh: () => {}, refreshing: false, refreshError: null, householdId: 'h', loading: false, error: null, retry: () => {}, addItem: async () => ({}) };
  const { default: Screen } = load('app/add-item.tsx', { ...shared(),
    'expo-router': { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({}) },
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/components/Input': { Input: 'Input' }, '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': {
      useFocusEffect: callback => React.useEffect(callback, [callback]) } }),
    '@/lib/pantry-data': data, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'),
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
    '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
    '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'),
    '@/hooks/usePantryItems': { usePantryItems: () => pantry },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const before = politeRegions(renderer);
    assert.equal(before.length, 1, 'one live region for the load error before it appears');
    assert.equal(before[0].findAllByType('Text').length, 0);
    pantry = { ...pantry, error: 'err_load_items' };
    act(() => renderer.update(React.createElement(Screen)));
    assert.equal(politeRegions(renderer)[0], before[0]);
    const alert = before[0].findByType('Text');
    assert.equal(alert.props.accessibilityRole, 'alert');
    assert.equal(alert.props.children, 'err_load_items');
    assert.ok(renderer.root.findAllByType('Button').some(b => b.props.label === 'common_retry'));
  } finally { act(() => renderer.unmount()); }
});

for (const [file, label] of [['app/add-item.tsx', 'item_add_button'], ['app/edit-item/[id].tsx', 'item_save_button']]) {
  test(`${file}: Save twice with the same validation error announces it the second time (KAN-84)`, async () => {
  const announced = [];
  const shared = () => makeShared(announced);
    const constants = load('lib/constants.ts');
    const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
    const { en } = load('lib/i18n/en.ts');
    const input = load('components/Input.tsx', {
      'react-native': { Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: s => s } },
      '@/lib/theme': theme, './InlineError': inlineError,
      '@/lib/accessibility': load('lib/accessibility.ts', { 'react-native': { Platform: { OS: 'android' },
        AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } } }) });
    const existing = { id: '1', household_id: 'h', name: 'Oat milk', category: 'dairy', location: 'fridge', status: 'in_stock' };
    const { default: Screen } = load(file, { ...shared(),
      'expo-router': { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({ id: '1' }),
        useFocusEffect: callback => React.useEffect(callback, [callback]) },
      '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] ?? key }) },
      '@/components/AuthGate': { AuthGate: ({ children }) => children },
      '@/components/Input': input, '@/components/OptionChips': { OptionChips: 'OptionChips' },
      '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': {
        useFocusEffect: callback => React.useEffect(callback, [callback]) } }),
      '@/lib/pantry-data': data, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'),
      '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
      '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
      '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'),
      '@/hooks/useShoppingPrompt': load('hooks/useShoppingPrompt.ts', { 'react-native': native,
        '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
        '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
        '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'), '@/lib/i18n': { useTranslation: () => ({ t }) },
        '@/hooks/household-scope': { useHouseholdScope: () => ({ householdId: 'h' }) } }),
      '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, householdId: 'h', loading: false, error: null,
        addItem: async () => ({}), updateItem: async () => ({}), getItem: () => existing }) },
    });
    let renderer;
    act(() => { renderer = create(React.createElement(Screen)); });
    try {
      act(() => renderer.root.findByType('TextInput').props.onChangeText('x'.repeat(121)));
      const save = () => renderer.root.findAllByType('Button').find(button => button.props.label === en[label]).props.onPress();
      await act(async () => save());
      assert.equal(renderer.root.findByType(input.Input).props.error, en.err_item_name_length);
      assert.deepEqual(announced, [], 'the first error is spoken by the live region');
      await act(async () => save());
      assert.deepEqual(announced, [en.err_item_name_length]);
    } finally { act(() => renderer.unmount()); }
  });
}

for (const [file, fill, failing] of [
  ['app/(auth)/login.tsx', inputs => { inputs[0].props.onChangeText('a@example.com'); inputs[1].props.onChangeText('wrong'); },
    { signIn: async () => { throw new Error('denied'); } }],
  ['app/(auth)/register.tsx', inputs => { inputs[0].props.onChangeText('Alice'); inputs[1].props.onChangeText('a@example.com'); inputs[2].props.onChangeText('milk and eggs on tuesday'); inputs[3].props.onChangeText('milk and eggs on tuesday'); },
    { signUp: async () => { throw new Error('denied'); } }],
]) {
  test(`${file}: each failed submit gives the error field a new announceKey (KAN-84)`, async () => {
    const { default: Screen } = load(file, { ...shared(),
      'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: () => {} }) },
      'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      '@/components/Input': { Input: 'Input' },
      '@/lib/auth': { useAuth: () => failing },
    });
    let renderer;
    act(() => { renderer = create(React.createElement(Screen)); });
    try {
      act(() => fill(renderer.root.findAllByType('Input')));
      // The form error sits on the password field (registration's email and repeat fields have their own).
      const field = () => renderer.root.findAllByType('Input').find(i => String(i.props.testID).endsWith('-password'));
      const before = field().props.announceKey;
      await act(async () => renderer.root.findByType('Button').props.onPress());
      const first = field().props.announceKey;
      await act(async () => renderer.root.findByType('Button').props.onPress());
      assert.ok(field().props.error);
      assert.notEqual(first, before);
      assert.notEqual(field().props.announceKey, first);
    } finally { act(() => renderer.unmount()); }
  });
}

test('sign-in shows the connection message for an unreachable server and the credential message only for a rejection (KAN-122)', async () => {
  const { AuthApiError, AuthRetryableFetchError } = require('@supabase/supabase-js');
  let failure;
  const { default: Screen } = load('app/(auth)/login.tsx', { ...shared(),
    'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: () => {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/Input': { Input: 'Input' },
    '@/lib/auth': { useAuth: () => ({ signIn: async () => { throw failure; } }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const inputs = renderer.root.findAllByType('Input');
    act(() => { inputs[0].props.onChangeText('a@example.com'); inputs[1].props.onChangeText('correct-password'); });
    const shown = async error => {
      failure = error;
      await act(async () => renderer.root.findByType('Button').props.onPress());
      return renderer.root.findAllByType('Input').find(i => 'error' in i.props).props.error;
    };
    assert.equal(await shown(new AuthRetryableFetchError('Network request failed', 0)), 'err_auth_connection');
    assert.equal(await shown(new AuthApiError('Invalid login credentials', 400, 'invalid_credentials')), 'err_login_failed');
  } finally { act(() => renderer.unmount()); }
});

test('registration shows the connection message for an unreachable server and its own message for a rejection (KAN-122 review)', async () => {
  const { AuthApiError, AuthRetryableFetchError } = require('@supabase/supabase-js');
  let failure;
  const { default: Screen } = load('app/(auth)/register.tsx', { ...shared(),
    'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: () => {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/Input': { Input: 'Input' },
    '@/lib/auth': { useAuth: () => ({ signUp: async () => { throw failure; } }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  try {
    const inputs = renderer.root.findAllByType('Input');
    act(() => { inputs[0].props.onChangeText('Alice'); inputs[1].props.onChangeText('a@example.com'); inputs[2].props.onChangeText('milk and eggs on tuesday'); inputs[3].props.onChangeText('milk and eggs on tuesday'); });
    const shown = async error => {
      failure = error;
      await act(async () => renderer.root.findByType('Button').props.onPress());
      // The form error sits on the password field (the email and repeat fields have their own).
      return renderer.root.findAllByType('Input').find(i => i.props.testID === 'register-password').props.error;
    };
    assert.equal(await shown(new AuthRetryableFetchError('Network request failed', 0)), 'err_auth_connection');
    assert.equal(await shown(new AuthApiError('Password is too weak', 422, 'weak_password')), 'err_register_failed');
    // Section 2.6: the server's minimum gets its own message (the length reason comes from the real body, see auth-error tests).
    const { AuthWeakPasswordError } = require('@supabase/supabase-js');
    assert.equal(await shown(new AuthWeakPasswordError('Password should be at least 15 characters.', 422, ['length'])), 'err_password_length');
  } finally { act(() => renderer.unmount()); }
});

test('the Edit Item screen announces a missing item or failed load as an alert (final review I1)', () => {
  const announced = [];
  const shared = () => makeShared(announced);
  const constants = load('lib/constants.ts');
  const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
  const { default: Screen } = load('app/edit-item/[id].tsx', { ...shared(),
    'expo-router': { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({ id: '1' }),
      useFocusEffect: callback => React.useEffect(callback, [callback]) },
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/components/Input': { Input: 'Input' }, '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': {
      useFocusEffect: callback => React.useEffect(callback, [callback]) } }),
    '@/lib/pantry-data': data, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'),
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
    '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
    '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'),
    '@/hooks/useShoppingPrompt': load('hooks/useShoppingPrompt.ts', { 'react-native': native,
      '@/hooks/useShoppingItems': { useShoppingItems: () => ({ addItem: async () => ({}) }) },
      '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
      '@/lib/pantry-shopping': load('lib/pantry-shopping.ts'), '@/lib/i18n': { useTranslation: () => ({ t }) },
      '@/hooks/household-scope': { useHouseholdScope: () => ({ householdId: 'h' }) } }),
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, householdId: 'h', loading: false, error: 'err_load_items',
      retry: () => {}, updateItem: async () => ({}), deleteItem: async () => {}, getItem: () => undefined }) },
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    act(() => { renderer = create(React.createElement(Screen)); });
    const alert = renderer.root.find(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
    assert.equal(alert.props.children, 'err_load_items');
    act(() => mock.timers.tick(1000));
    assert.deepEqual(announced, ['err_load_items']);
  } finally { if (renderer) act(() => renderer.unmount()); mock.timers.reset(); }
});

// Package 5 review M4: a Pantry load error on an unfocused tab is not announced
// until the user opens that tab.
test('a pantry load error on an unfocused tab is announced only once the tab is focused', () => {
  const announced = [];
  const shared = () => makeShared(announced);
  let setFocused;
  const focusable = load('hooks/useErrorAnnouncement.ts', {
    '@/lib/accessibility': load('lib/accessibility.ts', { 'react-native': { Platform: { OS: 'android' }, AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } } }),
    'expo-router': { useFocusEffect: callback => {
      const [focused, set] = React.useState(false);
      setFocused = set;
      React.useEffect(() => (focused ? callback() : undefined), [focused, callback]);
    } } });
  const { default: Screen } = load('app/(tabs)/index.tsx', { ...shared(), '@/hooks/useErrorAnnouncement': focusable,
    ...routerStubs(() => {}), '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/PantryItem': { PantryItem: 'Item' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ refresh: () => {}, refreshing: false, refreshError: null, items: [], loading: false, error: 'err_load_items', retry: () => {} }) },
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  let renderer;
  try {
    act(() => { renderer = create(React.createElement(Screen)); });
    act(() => mock.timers.tick(5000));
    assert.deepEqual(announced, [], 'nothing while another tab is visible');
    act(() => setFocused(true));
    act(() => mock.timers.tick(1000));
    assert.deepEqual(announced, ['err_load_items']);
  } finally { if (renderer) act(() => renderer.unmount()); mock.timers.reset(); }
});

// KAN-82 / section 2.6 (P12, P15, P16): registration shows the shared new-password feedback and refuses
// a password under the minimum or over the maximum before sending; it sends the password exactly as
// typed. Sign-in asks for the saved password, shows no policy or length feedback and submits any
// non-empty value (existing accounts keep shorter passwords, owner decision 2026-11-28).
const { en: english } = load('lib/i18n/en.ts');
const tEn = key => english[key];
const AE = String.fromCodePoint(0xe4);
const EMOJI = String.fromCodePoint(0x1f600);
const TOO_LONG = english.auth_password_too_long;
// A stub field that renders its trailing control (the KAN-182 eye), so the tree has it like the device.
const inputWithTrailing = props => React.createElement('Input', props, props.trailing);

function passwordScreen(file, auth, extra = {}) {
  const base = shared();
  const i18n = { useTranslation: () => ({ t: tEn }) };
  const { default: Screen } = load(file, { ...base,
    'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: () => {} }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@/components/Input': { Input: inputWithTrailing },
    '@/lib/i18n': i18n,
    '@/components/NewPasswordField': load('components/NewPasswordField.tsx', { 'react-native': native, '@/lib/theme': theme,
      '@/components/Input': { Input: inputWithTrailing }, '@/lib/i18n': i18n, '@/lib/accessibility': { announce: () => {} },
      '@/lib/password-policy': base['@/lib/password-policy'] }),
    '@/lib/auth': { useAuth: () => auth }, ...extra,
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  const inputs = () => renderer.root.findAllByType('Input');
  const password = () => inputs().find(i => String(i.props.testID).endsWith('password'));
  const email = () => inputs().find(i => String(i.props.testID).endsWith('email'));
  // Only registration has it (KAN-329); fill() types the same password into both.
  const repeat = () => inputs().find(i => i.props.testID === 'register-repeat');
  return { renderer, inputs, password, email, repeat, error: () => password().props.error, emailError: () => email().props.error,
    fill: value => act(() => { inputs()[0].props.onChangeText('Alice'); inputs()[1].props.onChangeText('a@example.com'); password().props.onChangeText(value); repeat()?.props.onChangeText(value); }),
    submit: () => act(async () => renderer.root.findByType('Button').props.onPress()) };
}

test('M-01: registration refuses a malformed email with the email message and sends nothing', async () => {
  // Quality assessment 2026-11-30: Auth answers a malformed email with validation_failed, which the
  // password mapping showed as "This password can't be used". The screen now checks the shape first.
  const sent = [];
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async (...args) => { sent.push(args); return 'confirmation_required'; } });
  try {
    for (const email of ['max mustermann@web.de', 'name@web,de', 'name.example.com']) {
      s.fill('milk and eggs on tuesday');
      act(() => { s.inputs()[1].props.onChangeText(email); });
      await s.submit();
      // Review of #129: the email's message sits on the email field, not on the password field.
      assert.equal(s.emailError(), 'Enter a valid email address, like name@example.com.', email);
      assert.equal(s.error() ?? null, null, 'the password field shows no error for an email problem');
    }
    act(() => { s.inputs()[1].props.onChangeText('alice@example'); });
    assert.equal(s.emailError() ?? null, null, 'typing in the email field clears its error');
    assert.deepEqual(sent, [], 'nothing is sent while the email is malformed');
    s.fill('milk and eggs on tuesday');
    act(() => { s.inputs()[1].props.onChangeText('  alice@example.com  '); });
    await s.submit();
    assert.equal(sent.length, 1, 'a well-formed email (surrounding spaces trimmed) is sent');
    assert.equal(sent[0][1], 'alice@example.com');
  } finally { act(() => s.renderer.unmount()); }
});

test('M-01 review: a server validation_failed for the email shows on the email field and clears when the email changes', async () => {
  const { AuthApiError } = require('@supabase/supabase-js');
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => { throw new AuthApiError('Unable to validate email address: invalid format', 400, 'validation_failed'); } });
  try {
    // An address the loose shape check lets through, which Auth refuses.
    s.fill('milk and eggs on tuesday');
    act(() => { s.inputs()[1].props.onChangeText('info@m\u00fcller.de'); });
    await s.submit();
    assert.equal(s.emailError(), 'Enter a valid email address, like name@example.com.');
    assert.equal(s.error() ?? null, null, 'the password field is not blamed');
    act(() => { s.inputs()[1].props.onChangeText('info@mueller.de'); });
    assert.equal(s.emailError() ?? null, null);
  } finally { act(() => s.renderer.unmount()); }
});

test('KAN-82: registration refuses a password under the minimum or over 72 bytes with the status text, and sends nothing', async () => {
  const sent = [];
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async (...args) => { sent.push(args); return 'confirmation_required'; } });
  try {
    s.fill('fourteen chars');
    assert.equal(s.renderer.root.findByType('Button').props.disabled, false, 'a short password can be submitted and is explained');
    await s.submit();
    assert.equal(s.error(), '1 more character needed');
    s.fill('a');
    await s.submit();
    assert.equal(s.error(), '14 more characters needed');
    s.fill(EMOJI.repeat(14));
    await s.submit();
    assert.equal(s.error(), '1 more character needed', '14 emoji are 14 characters, not 28');
    s.fill(AE.repeat(37));
    await s.submit();
    assert.equal(s.error(), TOO_LONG, '37 umlauts are 74 bytes');
    s.fill('a'.repeat(73));
    await s.submit();
    assert.equal(s.error(), TOO_LONG);
    assert.deepEqual(sent, [], 'nothing was sent to the server');
  } finally { act(() => s.renderer.unmount()); }
  // Boundaries are accepted (a successful sign-up leaves the form, so each value gets its own screen).
  for (const ok of ['a'.repeat(15), AE.repeat(15), EMOJI.repeat(15), AE.repeat(36), 'a'.repeat(72), EMOJI.repeat(18)]) {
    const accepted = [];
    const b = passwordScreen('app/(auth)/register.tsx', { signUp: async (...args) => { accepted.push(args); return 'confirmation_required'; } });
    try {
      b.fill(ok);
      await b.submit();
      assert.deepEqual(accepted.map(args => args[2]), [ok]);
    } finally { act(() => b.renderer.unmount()); }
  }
});

test('KAN-82: a refused submit counts as a failed submit, so a repeated identical error is announced (KAN-84)', async () => {
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => 'confirmation_required' });
  try {
    s.fill('short');
    await s.submit();
    const first = s.password().props.announceKey;
    await s.submit();
    assert.equal(s.password().props.announceKey, first + 1);
  } finally { act(() => s.renderer.unmount()); }
});

test('KAN-82: registration sends the password exactly as typed: no trimming, truncation or normalization', async () => {
  const sent = [];
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async (...args) => { sent.push(args); return 'confirmation_required'; } });
  try {
    const decomposed = '  Gru' + String.fromCodePoint(0x308) + 'sse an alle  '; // u + U+0308: must not be normalized to NFC
    s.fill(decomposed);
    await s.submit();
    assert.equal(sent.length, 1);
    assert.equal(sent[0][2], decomposed);
    assert.notEqual(sent[0][2], decomposed.normalize('NFC'));
  } finally { act(() => s.renderer.unmount()); }
});

test('P16: a client-valid password rejected by the server shows the mapped message and is not treated as success', async () => {
  const { AuthWeakPasswordError, AuthApiError } = require('@supabase/supabase-js');
  let failure;
  const replaced = [];
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => { throw failure; } },
    { 'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: route => replaced.push(route) }) } });
  try {
    s.fill('milk and eggs on tuesday');
    for (const [error, expected] of [
      [new AuthWeakPasswordError('x', 422, ['pwned']), english.err_password_pwned],
      [new AuthWeakPasswordError('x', 422, ['length']), english.err_password_length],
      [new AuthWeakPasswordError('x', 422, ['characters']), english.err_password_characters],
    ]) {
      failure = error;
      await s.submit();
      assert.equal(s.error(), expected);
    }
    assert.deepEqual(replaced, [], 'no navigation as if the account existed');
    assert.equal(s.renderer.root.findAllByType('Text').some(n => n.props.children === english.auth_check_email_title), false);
  } finally { act(() => s.renderer.unmount()); }
});

test('P16: the screen hands the submitted password to the server-error mapping', async () => {
  const seen = [];
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => { throw new Error('rejected'); } },
    { '@/lib/auth-error': { signUpErrorKey: (error, password) => { seen.push(password); return 'err_register_failed'; } } });
  try {
    s.fill('milk and eggs on tuesday');
    await s.submit();
    assert.deepEqual(seen, ['milk and eggs on tuesday']);
  } finally { act(() => s.renderer.unmount()); }
});

test('P12: registration shows the policy line and the toggle on its password field; no placeholder', () => {
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => 'confirmation_required' });
  try {
    const p = s.password().props;
    assert.equal(p.autoComplete, 'new-password');
    assert.equal(p.textContentType, 'newPassword');
    assert.equal(p.placeholder, undefined);
    assert.equal(p.accessibilityHint, english.auth_password_policy);
    // One rendered (host) eye button (KAN-182); the component wrapping it carries the same testID.
    assert.equal(s.renderer.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'register-password-toggle').length, 1);
    assert.equal(s.renderer.root.findAll(n => n.props.testID === 'register-password-policy').length, 1);
  } finally { act(() => s.renderer.unmount()); }
});

test('P15: sign-in shows no policy or length feedback, asks for the saved password, and submits a 6-character legacy password', async () => {
  const signedIn = [];
  const s = passwordScreen('app/(auth)/login.tsx', { signIn: async (...args) => { signedIn.push(args); } });
  try {
    const p = s.password().props;
    assert.equal(p.autoComplete, 'current-password');
    assert.equal(p.textContentType, 'password');
    assert.equal(p.autoCorrect, false);
    assert.equal(p.autoCapitalize, 'none');
    assert.equal(p.placeholder, undefined, 'sign-in states no minimum: older accounts keep shorter passwords');
    assert.equal(p.accessibilityHint, undefined);
    assert.equal(s.renderer.root.findByType('Button').props.disabled, true, 'sign-in still needs an email and a password');
    act(() => { s.inputs()[0].props.onChangeText('a@example.com'); s.password().props.onChangeText('abc123'); });
    const text = s.renderer.root.findAll(n => n.type === 'Text').map(n => [n.props.children].flat().join('')).join('|');
    assert.doesNotMatch(text, /15|characters|needed|Minimum|at least/i);
    // P15 forbids policy and length feedback only; the eye (KAN-182, owner 2026-12-03) is on every password field, sign-in included.
    // (The privacy-policy link, KAN-193, is a link and not password feedback.)
    assert.equal(s.renderer.root.findAll(n => /policy|status/.test(String(n.props.testID)) && !/^login-privacy-(policy|error)$/.test(String(n.props.testID))).length, 0);
    assert.equal(s.renderer.root.findAll(n => typeof n.type === 'string' && n.props.testID === 'login-password-toggle').length, 1);
    assert.equal(s.renderer.root.findByType('Button').props.disabled, false);
    await s.submit();
    assert.deepEqual(signedIn, [['a@example.com', 'abc123']]);
  } finally { act(() => s.renderer.unmount()); }
});

// Owner decision 2026-11-28 (phone check): after a refused submit only the red error shows; typing in
// the password field again clears it, and the live status line returns.
test('registration: typing after a refused submit clears the error and brings the status line back', async () => {
  const s = passwordScreen('app/(auth)/register.tsx', { signUp: async () => 'confirmation_required' });
  try {
    s.fill('a'.repeat(73));
    await s.submit();
    assert.equal(s.error(), TOO_LONG);
    const statusTexts = () => s.renderer.root.findAll(n => n.props.testID === 'register-password-status' && typeof n.type === 'string');
    assert.equal(statusTexts().length, 0, 'only the red error shows');
    act(() => s.password().props.onChangeText('a'.repeat(72)));
    assert.equal(s.error(), null, 'typing clears the error');
    assert.equal(statusTexts().length, 1, 'the status line is back');
  } finally { act(() => s.renderer.unmount()); }
});
