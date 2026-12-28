const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');
const theme = load('lib/theme.ts');
const dismissOnly = r => r.filter(x => x !== 'keyboard-dismiss');
const t = key => key;
const shoppingViewLib = load('lib/shopping-view.ts');
const fakeStorage = () => { const store = new Map(); return { getItem: async k => (store.has(k) ? store.get(k) : null), setItem: async (k, v) => { store.set(k, v); } }; };
const makeShared = (announced, pushes, alerts = [], fontScale = 1) => {
const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', SectionList: 'SectionList', RefreshControl: 'RefreshControl', ScrollView: 'ScrollView',
  Pressable: 'Pressable', Modal: 'Modal', useWindowDimensions: () => ({ fontScale }), Alert: { alert: (...args) => { alerts.push(args); } }, StyleSheet: { create: styles => styles, absoluteFill: {} }, AccessibilityInfo: { setAccessibilityFocus: () => {} }, findNodeHandle: () => null,
  Keyboard: { dismiss: () => { pushes.push('keyboard-dismiss'); } },
  AppState: { addEventListener: () => ({ remove: () => {} }) } };
// The real single-open hook runs with the same router stub; the list stays focused.
const routerStubs = push => {
  const expoRouter = { useRouter: () => ({ push }), useFocusEffect: callback => React.useEffect(callback, [callback]) };
  return { 'expo-router': expoRouter, '@/hooks/useSingleOpen': load('hooks/useSingleOpen.ts', { 'expo-router': expoRouter }) };
};
const announcing = { Platform: { OS: 'android' }, AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } };
const accessibility = load('lib/accessibility.ts', { 'react-native': announcing });
const i18n = { useTranslation: () => ({ t }) };
const filterControls = load('components/FilterControls.tsx', { 'react-native': native, '@/lib/theme': theme, '@/lib/i18n': i18n, '@expo/vector-icons': { Ionicons: 'Icon' } });
return { ...routerStubs(route => pushes.push(route)), 'react-native': native,
  '@/lib/accessibility': accessibility,
  '@/hooks/useErrorAnnouncement': load('hooks/useErrorAnnouncement.ts', { '@/lib/accessibility': accessibility,
    'expo-router': { useFocusEffect: callback => React.useEffect(callback, [callback]) } }),
  '@/components/InlineError': load('components/InlineError.tsx', { 'react-native': { Text: 'Text', View: 'View' } }),
  '@/hooks/useFormError': load('hooks/useFormError.ts'), '@/lib/theme': theme, '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/lib/i18n': i18n, '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
  '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/FilterControls': filterControls, '@/components/FilterSheet': load('components/FilterSheet.tsx', { 'react-native': native, '@/lib/theme': theme, '@/lib/i18n': i18n, '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaInsetsContext: React.createContext(null) } }), '@/components/ShoppingItem': { ShoppingItem: 'Row' },
  // KAN-319: the real view hook (fake storage), tile and switch run; the signed-in user is fixed.
  '@/lib/auth': { useAuth: () => ({ user: { id: 'u1' } }) },
  '@/lib/shopping-view': shoppingViewLib,
  '@/hooks/useShoppingView': load('hooks/useShoppingView.ts', { '@react-native-async-storage/async-storage': { __esModule: true, default: fakeStorage() },
    '@/lib/shopping-view': shoppingViewLib, '@/lib/crash-reporting': { reportHandledError: () => {} } }),
  '@/components/ShoppingTile': load('components/ShoppingTile.tsx', { 'react-native': native, '@/lib/theme': theme, '@expo/vector-icons': { Ionicons: 'Icon' } }),
  '@/components/ShoppingViewSwitch': load('components/ShoppingViewSwitch.tsx', { 'react-native': native, '@/lib/theme': theme, '@/lib/i18n': i18n, '@expo/vector-icons': { Ionicons: 'Icon' } }),
  '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
  '@/lib/pantry-shopping': load('lib/pantry-shopping.ts') };
};

const row = (id, over = {}) => ({ id, household_id: 'h', pantry_item_id: null, name: id, is_checked: false,
  completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const done = (id, at) => row(id, { is_checked: true, completed_at: at });

const mount = element => { let renderer; act(() => { renderer = create(element); }); return renderer; };
function render(state, announced = [], alerts = []) {
  const { default: Screen } = load('app/(tabs)/shopping.tsx', { ...makeShared(announced, [], alerts, state.fontScale),
    '@/hooks/usePantryItems': { usePantryItems: () => ({ items: state.pantry ?? [], loading: false, error: null, refresh: () => {}, retry: () => {}, setItemStatus: state.setItemStatus, ...state.pantryState }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, retry: () => {}, refresh: reason => { (state.refreshes ?? []).push(reason); }, refreshing: false, refreshError: null, ...state }) } });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  return renderer;
}

test('initial shopping load shows progress without claiming an empty list', () => {
  const r = render({ loading: true });
  try {
    assert.equal(r.root.findAllByType('Spinner').length, 1);
    assert.equal(r.root.findAllByType('EmptyState').length, 0);
  } finally { act(() => r.unmount()); }
});

test('a refresh keeps the visible list instead of a spinner', () => {
  const r = render({ loading: true, items: [row('a')] });
  try {
    assert.equal(r.root.findAllByType('SectionList').length, 1);
    assert.equal(r.root.findAllByType('Spinner').length, 0);
  } finally { act(() => r.unmount()); }
});

test('a failed load shows the error with retry, not an empty list', () => {
  let retries = 0;
  const r = render({ error: 'err_load_shopping', retry: () => { retries++; } });
  try {
    const alert = r.root.findAll(n => n.type === 'Text' && n.props.accessibilityRole === 'alert');
    assert.equal(alert.length, 1);
    assert.match(JSON.stringify(alert[0].props.children), /err_load_shopping/);
    assert.equal(r.root.findAllByType('EmptyState').length, 0);
    act(() => r.root.findByProps({ testID: 'shopping-retry' }).props.onPress());
    assert.equal(retries, 1);
  } finally { act(() => r.unmount()); }
});

test('a failed load is announced to TalkBack once, after the tab is spoken (KAN-39)', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const announced = [];
    const r = render({ error: 'err_load_shopping' }, announced);
    try {
      assert.deepEqual(announced, []);
      act(() => mock.timers.tick(1000));
      assert.deepEqual(announced, ['err_load_shopping']);
    } finally { act(() => r.unmount()); }
    const okAnnounced = [];
    const ok = render({ items: [row('a')] }, okAnnounced);
    try {
      act(() => mock.timers.tick(1000));
      assert.deepEqual(okAnnounced, []);
    } finally { act(() => ok.unmount()); }
  } finally { mock.timers.reset(); }
});

test('an empty list shows the empty state without an add action', () => {
  const r = render({});
  try {
    const props = r.root.findByType('EmptyState').props;
    assert.equal(props.title, 'shopping_empty_title');
    assert.equal(props.subtitle, 'shopping_empty_subtitle');
    assert.equal(props.ctaLabel, undefined);
  } finally { act(() => r.unmount()); }
});

test('open items come before completed items, each under its heading', () => {
  const r = render({ items: [done('d1', '2026-01-02'), row('o'), done('d2', '2026-01-03')] });
  try {
    const list = r.root.findByType('SectionList').props;
    assert.deepEqual(list.sections.map(s => s.data.map(i => i.id)), [['o'], ['d2', 'd1']]);
    assert.deepEqual(list.sections.map(s => s.key), ['open', 'completed']);
    assert.deepEqual(list.sections.map(s => s.title), ['shopping_section_open', 'shopping_section_completed']);
    assert.equal(list.renderItem({ item: row('o') }).props.item.is_checked, false);
    assert.equal(list.renderItem({ item: done('d', 'x') }).props.item.is_checked, true);
    const header = mount(list.renderSectionHeader({ section: list.sections[1] }));
    assert.equal(header.root.findByProps({ testID: 'shopping-section-completed' }).type, 'Text');
    assert.equal(mount(list.renderSectionHeader({ section: list.sections[0] })).root.findByProps({ testID: 'shopping-section-open' }).type, 'Text');
  } finally { act(() => r.unmount()); }
  const r2 = render({ items: [row('o')] });
  try {
    assert.deepEqual(r2.root.findByType('SectionList').props.sections.map(s => s.key), ['open']);
  } finally { act(() => r2.unmount()); }
});

test('G4: the Open and Completed section titles are headings for TalkBack (KAN-63)', () => {
  const r = render({ items: [done('d1', '2026-01-02'), row('o')] });
  try {
    const list = r.root.findByType('SectionList').props;
    for (const [i, id] of [[0, 'shopping-section-open'], [1, 'shopping-section-completed']]) {
      const header = mount(list.renderSectionHeader({ section: list.sections[i] }));
      assert.equal(header.root.findByProps({ testID: id }).props.accessibilityRole, 'header', id);
    }
  } finally { act(() => r.unmount()); }
});

// ---- Inline add ----
// Node string stubs: these pin the screen's wiring and contract props. They do not
// establish real Android keyboard behaviour (Maestro covers that).
function renderAdd(state, fontScale = 1) {
  const pushes = [];
  const focusCalls = [];
  const appListeners = [];
  const removed = [];
  const focusStub = React.forwardRef((props, ref) => {
    const handle = { focus: () => focusCalls.push('focus'), blur: () => focusCalls.push('blur') };
    if (typeof ref === 'function') ref(handle); else if (ref) ref.current = handle;
    return React.createElement('Input', props);
  });
  const shared = makeShared([], pushes);
  const { default: Screen } = load('app/(tabs)/shopping.tsx', { ...shared,
    'react-native': { ...shared['react-native'], useWindowDimensions: () => ({ fontScale }), AppState: { addEventListener: (type, cb) => {
      appListeners.push({ type, cb }); return { remove: () => removed.push(type) }; } } },
    '@/components/Input': { Input: focusStub },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ items: [], loading: false, error: null, refresh: () => {}, retry: () => {} }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ householdId: 'h', items: [], loading: false,
      error: null, retry: () => {}, addItem: async () => row('new'), refresh: () => {}, refreshing: false, refreshError: null, ...state }) } });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  const input = () => renderer.root.findByType('Input');
  const submit = () => renderer.root.findByProps({ testID: 'shopping-add-submit' });
  const appState = state => act(() => { for (const l of appListeners) if (l.type === 'change') l.cb(state); });
  return { renderer, input, submit, focusCalls, pushes, appState, appListeners, removed };
}

test('adding submits the typed name once, clears the field and keeps focus', async () => {
  const calls = []; const d = deferred();
  const { renderer, input, submit, focusCalls } = renderAdd({ addItem: arg => { calls.push(arg); return d.promise; } });
  try {
    assert.equal(input().props.testID, 'shopping-add-input');
    assert.equal(input().props.placeholder, 'shopping_add_placeholder');
    // KAN-100 (L2): the field keeps a name for screen readers once text replaces the placeholder.
    assert.equal(input().props.accessibilityLabel, 'shopping_add_label');
    assert.equal(input().props.submitBehavior, 'submit');
    assert.equal(submit().props.label, 'shopping_add_button');
    act(() => input().props.onChangeText(' Milk '));
    act(() => { submit().props.onPress(); submit().props.onPress(); });
    assert.deepEqual(calls, [{ name: ' Milk ' }]);
    await act(async () => { d.resolve(row('m')); await d.promise; });
    assert.equal(input().props.value, '');
    act(() => input().props.onChangeText('Eggs'));
    await act(async () => { input().props.onSubmitEditing(); });
    assert.deepEqual(calls, [{ name: ' Milk ' }, { name: 'Eggs' }]);
    assert.deepEqual(focusCalls, []);
  } finally { act(() => renderer.unmount()); }
});

test('a rejected add keeps the text and shows the translated error', async () => {
  let fail = true;
  const { renderer, input, submit } = renderAdd({ addItem: async () => {
    if (fail) throw Object.assign(new Error('dup'), { code: '23505' });
    return row('m');
  } });
  try {
    act(() => input().props.onChangeText(' Milk '));
    await act(async () => { submit().props.onPress(); });
    assert.equal(input().props.value, ' Milk ');
    assert.equal(input().props.error, 'err_duplicate_shopping_item');
    fail = false;
    await act(async () => { submit().props.onPress(); });
    assert.equal(input().props.value, '');
    assert.equal(input().props.error, null);
  } finally { act(() => renderer.unmount()); }
});

test('editing the field after a rejected add clears the error', async () => {
  const { renderer, input, submit } = renderAdd({ addItem: async () => {
    throw Object.assign(new Error('dup'), { code: '23505' });
  } });
  try {
    for (const edit of ['', ' Milk', 'Oat milk']) {
      act(() => input().props.onChangeText(' Milk '));
      await act(async () => { submit().props.onPress(); });
      assert.equal(input().props.error, 'err_duplicate_shopping_item');
      act(() => input().props.onChangeText(edit));
      assert.equal(input().props.value, edit);
      assert.equal(input().props.error, null, `editing to ${JSON.stringify(edit)} clears the error`);
    }
  } finally { act(() => renderer.unmount()); }
});

// KAN-37: an add that fails after the field was edited must not put its error
// under text it is not about.
const duplicate = () => Object.assign(new Error('dup'), { code: '23505' });

test('a failed add after the field was edited names the submitted item (KAN-37)', async () => {
  const d = deferred();
  const { renderer, input, submit } = renderAdd({ addItem: () => d.promise });
  try {
    act(() => input().props.onChangeText(' Milk '));
    act(() => { submit().props.onPress(); });
    act(() => input().props.onChangeText('Eggs'));
    await act(async () => { d.reject(duplicate()); await d.promise.catch(() => {}); });
    assert.equal(input().props.value, 'Eggs');
    assert.equal(input().props.error, 'Milk: err_duplicate_shopping_item');
    act(() => input().props.onChangeText('Egg'));
    assert.equal(input().props.error, null);
  } finally { act(() => renderer.unmount()); }
});

test('a failed add after an edit back to the submitted text names the item (KAN-202: only an empty field gets the plain error)', async () => {
  const d = deferred();
  const { renderer, input, submit } = renderAdd({ addItem: () => d.promise });
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => { submit().props.onPress(); });
    act(() => input().props.onChangeText('Eggs'));
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { d.reject(duplicate()); await d.promise.catch(() => {}); });
    assert.equal(input().props.error, 'Milk: err_duplicate_shopping_item');
  } finally { act(() => renderer.unmount()); }
});

test('text typed while an add is in flight is kept', async () => {
  const d = deferred();
  const { renderer, input, submit } = renderAdd({ addItem: () => d.promise });
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => { submit().props.onPress(); });
    assert.notEqual(input().props.editable, false);
    act(() => input().props.onChangeText('Eggs'));
    assert.notEqual(input().props.editable, false);
    await act(async () => { d.resolve(row('m')); await d.promise; });
    assert.equal(input().props.value, 'Eggs');
  } finally { act(() => renderer.unmount()); }
});

test('the add bar never moves focus itself', async () => {
  let fail = false;
  const { renderer, input, submit, focusCalls } = renderAdd({ addItem: async () => {
    if (fail) throw new Error('boom');
    return row('m');
  } });
  try {
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { submit().props.onPress(); });
    fail = true;
    act(() => input().props.onChangeText('Eggs'));
    await act(async () => { submit().props.onPress(); });
    assert.deepEqual(focusCalls, []);
  } finally { act(() => renderer.unmount()); }
});

// KAN-149 (UX-22): returning from the background must not bring the keyboard back over the tab bar.
test('going to the background closes the keyboard and blurs the add field, and the typed text stays', () => {
  const { renderer, input, appState, focusCalls, pushes } = renderAdd({});
  try {
    act(() => input().props.onChangeText('Mi'));
    appState('background');
    assert.deepEqual(focusCalls, ['blur']);
    assert.deepEqual(pushes, ['keyboard-dismiss']);
    assert.equal(input().props.value, 'Mi');
  } finally { act(() => renderer.unmount()); }
});

test('inactive and active app states leave the keyboard and the field alone', () => {
  const { renderer, appState, focusCalls, pushes } = renderAdd({});
  try {
    appState('inactive');
    appState('active');
    assert.deepEqual(focusCalls, []);
    assert.deepEqual(pushes, []);
  } finally { act(() => renderer.unmount()); }
});

test('an add in the foreground keeps the focus: no blur and no keyboard dismiss', async () => {
  const { renderer, input, submit, focusCalls, pushes } = renderAdd({});
  try {
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { submit().props.onPress(); });
    assert.equal(input().props.value, '');
    assert.deepEqual(focusCalls, []);
    assert.deepEqual(pushes, []);
  } finally { act(() => renderer.unmount()); }
});

test('unmounting removes the background listener', () => {
  const { renderer, appListeners, removed } = renderAdd({});
  assert.equal(appListeners.length, 1);
  act(() => renderer.unmount());
  assert.deepEqual(removed, ['change']);
});

test('Add is disabled without a household', () => {
  const { renderer, submit } = renderAdd({ householdId: null });
  try { assert.equal(submit().props.disabled, true); } finally { act(() => renderer.unmount()); }
});

test('Add is disabled while the field is empty (KAN-208)', async () => {
  const calls = [];
  const { renderer, input, submit } = renderAdd({ addItem: async arg => { calls.push(arg); return row('m'); } });
  try {
    assert.equal(submit().props.disabled, true);
    await act(async () => { submit().props.onPress(); input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('   '));
    assert.equal(submit().props.disabled, true);
    await act(async () => { submit().props.onPress(); });
    assert.deepEqual(calls, []);
    assert.equal(input().props.error, null);
    act(() => input().props.onChangeText('Milk'));
    assert.equal(submit().props.disabled, false);
  } finally { act(() => renderer.unmount()); }
});

test('after a successful add the button is disabled and an extra tap sends nothing and shows no error (KAN-208)', async () => {
  const calls = [];
  const { renderer, input, submit } = renderAdd({ addItem: async arg => { calls.push(arg); return row('m'); } });
  try {
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { submit().props.onPress(); });
    assert.equal(calls.length, 1);
    assert.equal(submit().props.disabled, true);
    await act(async () => { submit().props.onPress(); });
    assert.equal(calls.length, 1);
    assert.equal(input().props.error, null);
  } finally { act(() => renderer.unmount()); }
});

test('the counter appears at 100 and shows 120/120 at the limit (KAN-208)', () => {
  const { renderer, input } = renderAdd({});
  try {
    assert.equal(input().props.hintTestID, 'shopping-add-count');
    act(() => input().props.onChangeText('x'.repeat(99)));
    assert.equal(input().props.hint, undefined);
    act(() => input().props.onChangeText('x'.repeat(100)));
    assert.equal(input().props.hint, '100/120');
    act(() => input().props.onChangeText('x'.repeat(120)));
    assert.equal(input().props.hint, '120/120');
    act(() => input().props.onChangeText('x'.repeat(121)));
    assert.equal(input().props.hint, '120/120', 'the display is capped');
  } finally { act(() => renderer.unmount()); }
});

test('keyboard submit without a household does not add', async () => {
  const calls = [];
  const { renderer, input } = renderAdd({ householdId: null, addItem: async arg => { calls.push(arg); return row('m'); } });
  try {
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { input().props.onSubmitEditing(); });
    assert.deepEqual(calls, []);
  } finally { act(() => renderer.unmount()); }
});

test('the add field minimum width scales with the font so the button wraps at large sizes (UX-50, KAN-189)', () => {
  for (const [scale, expected] of [[1, 160], [2, 320]]) {
    const { renderer } = renderAdd({}, scale);
    try {
      let field = renderer.root.findByType('Input');
      while (field.type !== 'View') field = field.parent;
      const style = [].concat(field.props.style).flat().reduce((a, b) => ({ ...a, ...b }), {});
      assert.equal(style.minWidth, expected);
      assert.equal(style.flex, 1);
    } finally { act(() => renderer.unmount()); }
  }
});

test('the add bar wraps so the field keeps a usable width at large fonts (UX-50, KAN-189)', async () => {
  const calls = [];
  const { renderer, input, submit } = renderAdd({ addItem: async arg => { calls.push(arg); return row('m'); } });
  try {
    const bar = renderer.root.findAll(n => n.type === 'View' && n.props.style && n.props.style.flexDirection === 'row' && n.props.style.flexWrap === 'wrap'
      && n.findAllByProps({ testID: 'shopping-add-submit' }).length > 0)[0];
    assert.ok(bar, 'the add bar wraps');
    assert.equal(bar.props.style.flexDirection, 'row');
    assert.equal(bar.props.style.flexWrap, 'wrap');
    const field = bar.children.find(c => c.type === 'View');
    // Style values only; the wrap itself is checked in the controller's device screenshots.
    const fieldStyle = Object.assign({}, ...[].concat(field.props.style).flat());
    assert.equal(fieldStyle.flex, 1);
    assert.equal(fieldStyle.minWidth, 160);
    assert.equal(fieldStyle.flexBasis, undefined);
    // The add error and the field stay in one container.
    assert.equal(field.findAllByType('Input').length, 1);
    // Style values only; alignSelf would push the button down beside an error.
    assert.equal(bar.props.style.justifyContent, 'flex-end');
    assert.equal(bar.props.style.alignItems, 'flex-start');
    assert.equal(submit().props.style.alignSelf, undefined);
    act(() => input().props.onChangeText('Eggs'));
    await act(async () => { input().props.onSubmitEditing(); });
    assert.deepEqual(calls, [{ name: 'Eggs' }]);
  } finally { act(() => renderer.unmount()); }
});

test('the add field limits the name length like the edit modal', () => {
  const { renderer, input } = renderAdd({});
  try { assert.equal(input().props.maxLength, 120); } finally { act(() => renderer.unmount()); }
});

test('the add bar shows with items and empty, not in the error or loading states', () => {
  for (const state of [{ items: [row('a')] }, {}]) {
    const { renderer, input } = renderAdd(state);
    try { assert.equal(input().props.testID, 'shopping-add-input'); } finally { act(() => renderer.unmount()); }
  }
  for (const state of [{ error: 'err_load_shopping' }, { loading: true }]) {
    const { renderer } = renderAdd(state);
    try { assert.equal(renderer.root.findAllByType('Input').length, 0); } finally { act(() => renderer.unmount()); }
  }
});

test('the list keeps the first tap with the keyboard open', () => {
  const { renderer } = renderAdd({ items: [row('a')] });
  try {
    assert.equal(renderer.root.findByType('SectionList').props.keyboardShouldPersistTaps, 'handled');
  } finally { act(() => renderer.unmount()); }
});

// ---- Complete and reopen ----
function renderToggle(state) {
  const r = renderAdd(state);
  const rowProps = item => r.renderer.root.findByType('SectionList').props.renderItem({ item }).props;
  const alerts = () => r.renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'shopping-action-error');
  return { ...r, rowProps, alerts };
}

test('tapping an open item\'s circle completes it once even on a double tap', async () => {
  const calls = []; const d = deferred();
  const item = row('1');
  const { renderer, rowProps, alerts } = renderToggle({ items: [item], completeItem: id => { calls.push(id); return d.promise; } });
  try {
    act(() => { rowProps(item).onToggle(); rowProps(item).onToggle(); });
    assert.deepEqual(calls, ['1']);
    assert.equal(alerts().length, 0);
    assert.equal(rowProps(item).pending, true);
    await act(async () => { d.resolve(); await d.promise; });
    assert.equal(rowProps(item).pending, false);
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('tapping a completed item\'s circle reopens it', async () => {
  const calls = [];
  const item = done('1', '2026-01-02');
  const { renderer, rowProps } = renderToggle({ items: [item],
    completeItem: async () => { calls.push('complete'); }, reopenItem: async id => { calls.push(`reopen:${id}`); } });
  try {
    await act(async () => { rowProps(item).onToggle(); });
    assert.deepEqual(calls, ['reopen:1']);
  } finally { act(() => renderer.unmount()); }
});

test('a failed toggle shows the translated error and keeps the list', async () => {
  let fail = true;
  const items = [row('1')];
  const { renderer, rowProps, alerts } = renderToggle({ items, completeItem: async () => {
    if (fail) throw Object.assign(new Error('gone'), { code: 'PGRST116' });
  } });
  try {
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(alerts().length, 1);
    assert.equal(alerts()[0].props.accessibilityRole, 'alert');
    assert.match(JSON.stringify(alerts()[0].props.children), /err_shopping_missing/);
    assert.equal(renderer.root.findByType('SectionList').props.sections[0].data[0], items[0]);
    assert.equal(rowProps(items[0]).pending, false);
    // A later successful toggle does not hide the failure; only a new start clears it.
    fail = false;
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('a successful add clears a stale toggle error', async () => {
  const items = [row('1')];
  const { renderer, rowProps, alerts, input } = renderToggle({ items,
    completeItem: async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); } });
  try {
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(alerts().length, 1);
    act(() => input().props.onChangeText('Eggs'));
    await act(async () => { renderer.root.findByProps({ testID: 'shopping-add-submit' }).props.onPress(); });
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('a new toggle start clears the previous toggle error immediately', async () => {
  const items = [row('1'), row('2')]; const d = deferred();
  const { renderer, rowProps, alerts } = renderToggle({ items,
    completeItem: id => { if (id === '1') throw Object.assign(new Error('gone'), { code: 'PGRST116' }); return d.promise; } });
  try {
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(alerts().length, 1);
    act(() => { rowProps(items[1]).onToggle(); });
    assert.equal(alerts().length, 0);
    await act(async () => { d.resolve(); await d.promise; });
  } finally { act(() => renderer.unmount()); }
});

test('a late success of another toggle does not hide an earlier failure', async () => {
  const items = [row('a'), row('b')]; const da = deferred(); const db = deferred();
  const { renderer, rowProps, alerts } = renderToggle({ items,
    completeItem: id => (id === 'a' ? da.promise : db.promise) });
  try {
    act(() => { rowProps(items[1]).onToggle(); rowProps(items[0]).onToggle(); });
    await act(async () => { da.reject(Object.assign(new Error('gone'), { code: 'PGRST116' })); await da.promise.catch(() => {}); });
    assert.equal(alerts().length, 1);
    await act(async () => { db.resolve(); await db.promise; });
    assert.equal(alerts().length, 1);
  } finally { act(() => renderer.unmount()); }
});

test('a household change clears the toggle error', async () => {
  const items = [row('1')];
  const state = { items, householdId: 'h', completeItem: async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); } };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(alerts().length, 1);
    state.householdId = 'h2';
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('pending toggles on different items run independently', async () => {
  const calls = []; const d1 = deferred(); const d2 = deferred();
  const a = row('a'); const b = row('b');
  const { renderer, rowProps } = renderToggle({ items: [a, b],
    completeItem: id => { calls.push(id); return id === 'a' ? d1.promise : d2.promise; } });
  try {
    act(() => { rowProps(a).onToggle(); rowProps(b).onToggle(); });
    assert.deepEqual(calls, ['a', 'b']);
    assert.equal(rowProps(a).pending, true);
    assert.equal(rowProps(b).pending, true);
    await act(async () => { d1.resolve(); await d1.promise; });
    assert.equal(rowProps(a).pending, false);
    assert.equal(rowProps(b).pending, true);
    await act(async () => { d2.resolve(); await d2.promise; });
  } finally { act(() => renderer.unmount()); }
});

// ---- Edit modal navigation ----
test('pressing a row name opens the edit modal for that item', () => {
  const item = row('1');
  const r = renderAdd({ items: [item] });
  const { pushes } = r;
  try {
    const props = r.renderer.root.findByType('SectionList').props.renderItem({ item }).props;
    act(() => props.onPress());
    assert.deepEqual(pushes, ['keyboard-dismiss', '/shopping-item/1']);
  } finally { act(() => r.renderer.unmount()); }
});

test('fast repeated row taps open one edit screen, even on different rows (KAN-33)', () => {
  const a = row('a'); const b = row('b');
  const r = renderAdd({ items: [a, b] });
  const { pushes } = r;
  try {
    const tap = item => r.renderer.root.findByType('SectionList').props.renderItem({ item }).props.onPress();
    act(() => { tap(a); tap(a); tap(b); });
    assert.deepEqual(dismissOnly(pushes), ['/shopping-item/a']);
  } finally { act(() => r.renderer.unmount()); }
});

test('a pending toggle from an obsolete household cannot show an error in the new list', async () => {
  const d = deferred(); const item = row('old');
  const state = { householdId: 'h', items: [item], completeItem: () => d.promise };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    act(() => { rowProps(item).onToggle(); });
    state.householdId = 'h2'; state.items = [row('new', { household_id: 'h2' })];
    act(() => renderer.update(React.createElement(renderer.root.type)));
    await act(async () => {
      d.reject(Object.assign(new Error('old permission failure'), { code: '42501' }));
      await d.promise.catch(() => {});
    });
    assert.equal(alerts().length, 0);
    assert.equal(renderer.root.findByType('SectionList').props.sections[0].data[0].id, 'new');
  } finally { act(() => renderer.unmount()); }
});

test('a pending add from an obsolete household cannot show an error or block a new add', async () => {
  const old = deferred(); const current = deferred(); const calls = [];
  const state = { householdId: 'h', addItem: input => { calls.push(input.name); return old.promise; } };
  const { renderer, input, submit } = renderAdd(state);
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => submit().props.onPress());
    state.householdId = 'h2'; state.addItem = value => { calls.push(value.name); return current.promise; };
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(input().props.value, '');
    assert.equal(submit().props.loading, false);
    act(() => input().props.onChangeText('Eggs'));
    act(() => submit().props.onPress());
    assert.deepEqual(calls, ['Milk', 'Eggs']);
    await act(async () => {
      old.reject(Object.assign(new Error('old duplicate'), { code: '23505' }));
      await old.promise.catch(() => {});
    });
    assert.equal(input().props.error, null);
    assert.equal(input().props.value, ''); // KAN-202: the field cleared when Eggs was submitted
    assert.equal(submit().props.loading, true);
    await act(async () => { current.resolve(row('e')); await current.promise; });
    assert.equal(input().props.value, '');
    assert.equal(submit().props.loading, false);
  } finally { act(() => renderer.unmount()); }
});

test('returning to a household does not revive an earlier add completion or clear its new draft', async () => {
  const d = deferred();
  const state = { householdId: 'h', addItem: () => d.promise };
  const { renderer, input, submit } = renderAdd(state);
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => submit().props.onPress());
    state.householdId = null;
    act(() => renderer.update(React.createElement(renderer.root.type)));
    state.householdId = 'h';
    act(() => renderer.update(React.createElement(renderer.root.type)));
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { d.resolve(row('m')); await d.promise; });
    assert.equal(input().props.value, 'Milk');
    assert.equal(submit().props.loading, false);
  } finally { act(() => renderer.unmount()); }
});

// A toggle error belongs to the item that failed. It names that item and goes away once
// the item is removed or changed by a later successful write (updated_at is server-set).
const alertText = alerts => alerts().map(a => [].concat(a.props.children).join('')).join('|');

test('a toggle error names its item and stays while that item is unchanged', async () => {
  const milk = row('1', { name: 'Milk' }); const eggs = row('2', { name: 'Eggs' });
  const state = { items: [milk, eggs], completeItem: async id => { if (id === '1') throw new Error('offline'); } };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    await act(async () => { rowProps(milk).onToggle(); });
    assert.equal(alertText(alerts), 'Milk: err_save_shopping');
    state.items = [milk, { ...eggs, name: 'Free-range eggs', updated_at: '2026-01-05' }];
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(alertText(alerts), 'Milk: err_save_shopping');
  } finally { act(() => renderer.unmount()); }
});

test('a toggle error disappears once its item is removed', async () => {
  const milk = row('1', { name: 'Milk' });
  const state = { items: [milk], completeItem: async () => { throw new Error('offline'); } };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    await act(async () => { rowProps(milk).onToggle(); });
    assert.equal(alerts().length, 1);
    state.items = [];
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('a toggle error disappears once its item is changed by a later write', async () => {
  const milk = row('1', { name: 'Milk' });
  const state = { items: [milk], completeItem: async () => { throw new Error('offline'); } };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    await act(async () => { rowProps(milk).onToggle(); });
    assert.equal(alerts().length, 1);
    state.items = [{ ...milk, name: 'Oat milk', updated_at: '2026-01-05' }];
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(alerts().length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('a missing-item error stays after the row is dropped and names the item', async () => {
  const milk = row('1', { name: 'Milk' });
  const state = { items: [milk, row('2')], completeItem: async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); } };
  const { renderer, rowProps, alerts } = renderToggle(state);
  try {
    await act(async () => { rowProps(milk).onToggle(); });
    state.items = [row('2')];
    act(() => renderer.update(React.createElement(renderer.root.type)));
    assert.equal(alertText(alerts), 'Milk: err_shopping_missing');
  } finally { act(() => renderer.unmount()); }
});

// ---- Remove (KAN-175) ----
// renderAdd's Alert records nothing reachable, so these mount the screen with a recording one.
function renderRemove(state, alerts) {
  const { default: Screen } = load('app/(tabs)/shopping.tsx', { ...makeShared([], [], alerts),
    '@/hooks/usePantryItems': { usePantryItems: () => ({ items: [], loading: false, error: null, refresh: () => {}, retry: () => {}, setItemStatus: state.setItemStatus }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ householdId: 'h', items: [], loading: false, error: null, retry: () => {}, refresh: () => {}, refreshing: false, refreshError: null, ...state }) } });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  const rowProps = item => renderer.root.findByType('SectionList').props.renderItem({ item }).props;
  const errors = () => renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'shopping-action-error');
  return { renderer, rowProps, errors };
}

test('each row gets a remove handler; cancel keeps the entry and confirm deletes once (KAN-175)', async () => {
  const calls = [];
  const milk = row('1', { name: 'Milk' });
  const state = { items: [milk, done('2', '2026-01-02')], deleteItem: async id => { calls.push(id); } };
  const alerts = [];
  const { renderer, rowProps } = renderRemove(state, alerts);
  try {
    assert.equal(typeof rowProps(state.items[1]).onRemove, 'function');
    act(() => { rowProps(milk).onRemove(); });
    const [title, message, actions] = alerts[0];
    assert.equal(title, 'shopping_remove_confirm_title');
    assert.equal(message, 'shopping_remove_confirm_message');
    assert.deepEqual(actions.map(a => [a.text, a.style]), [['common_cancel', 'cancel'], ['shopping_remove', 'destructive']]);
    assert.deepEqual(calls, [], 'asking does not delete');
    assert.equal(typeof actions[0].onPress, 'function', 'cancel releases the open prompt');
    await act(async () => { actions[1].onPress(); });
    assert.deepEqual(calls, ['1']);
  } finally { act(() => renderer.unmount()); }
});

test('a double tap on the confirm sends one delete and the row is pending meanwhile (KAN-175)', async () => {
  const calls = []; const d = deferred();
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const { renderer, rowProps } = renderRemove({ items: [milk], deleteItem: id => { calls.push(id); return d.promise; } }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); });
    act(() => { alerts[0][2][1].onPress(); alerts[0][2][1].onPress(); });
    assert.deepEqual(calls, ['1']);
    assert.equal(rowProps(milk).pending, true);
    assert.equal(rowProps(milk).removeBusy, true);
    act(() => { rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 1, 'no second prompt while the delete runs');
    await act(async () => { d.resolve(); await d.promise; });
    assert.equal(rowProps(milk).pending, false);
    assert.equal(rowProps(milk).removeBusy, false);
  } finally { act(() => renderer.unmount()); }
});

test('a fast double tap on Remove opens one prompt; Cancel, Remove and dismiss each release it (KAN-175)', async () => {
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const { renderer, rowProps } = renderRemove({ items: [milk], deleteItem: async () => {} }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 1, 'the second tap opens no second dialog');
    act(() => { alerts[0][2][0].onPress(); });
    act(() => { rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 2, 'after Cancel a new tap asks again');
    act(() => { alerts[1][3].onDismiss(); });
    act(() => { rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 3, 'after a dismiss a new tap asks again');
    await act(async () => { alerts[2][2][1].onPress(); });
    act(() => { rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 4, 'after Remove a new tap asks again');
  } finally { act(() => renderer.unmount()); }
});

test('no remove prompt while the toggle of the entry is pending (KAN-175)', async () => {
  const d = deferred(); const deletes = [];
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const { renderer, rowProps } = renderRemove({ items: [milk],
    completeItem: () => d.promise, deleteItem: async id => { deletes.push(id); } }, alerts);
  try {
    act(() => { rowProps(milk).onToggle(); });
    act(() => { rowProps(milk).onRemove(); });
    assert.equal(alerts.length, 0);
    await act(async () => { d.resolve(); await d.promise; });
    assert.deepEqual(deletes, []);
  } finally { act(() => renderer.unmount()); }
});

test('a confirmed prompt does not delete once the entry started a toggle meanwhile (KAN-175)', async () => {
  const d = deferred(); const deletes = [];
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const { renderer, rowProps } = renderRemove({ items: [milk],
    completeItem: () => d.promise, deleteItem: async id => { deletes.push(id); } }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); });
    act(() => { rowProps(milk).onToggle(); });
    await act(async () => { alerts[0][2][1].onPress(); });
    assert.deepEqual(deletes, []);
    await act(async () => { d.resolve(); await d.promise; });
  } finally { act(() => renderer.unmount()); }
});

test('a coded failure of the delete shows the inline action error naming the entry (KAN-175)', async () => {
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const { renderer, rowProps, errors } = renderRemove({ items: [milk],
    deleteItem: async () => { throw Object.assign(new Error('denied'), { code: '42501' }); } }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); });
    await act(async () => { alerts[0][2][1].onPress(); });
    assert.equal(alertText(errors), 'Milk: err_shopping_permission');
    assert.equal(rowProps(milk).pending, false);
  } finally { act(() => renderer.unmount()); }
});

test('an unconfirmed delete shows the could-not-be-confirmed message (KAN-127)', async () => {
  const milk = row('1', { name: 'Milk' });
  const alerts = [];
  const real = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') });
  const { renderer, rowProps, errors } = renderRemove({ items: [milk],
    deleteItem: async () => { throw real.unconfirmedWrite(new Error('abort')); } }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); });
    await act(async () => { alerts[0][2][1].onPress(); });
    assert.equal(alertText(errors), 'Milk: err_change_unconfirmed');
  } finally { act(() => renderer.unmount()); }
});

test('removing an entry linked to a pantry item does not write the pantry item (KAN-175)', async () => {
  const milk = row('1', { name: 'Milk', pantry_item_id: 'p1' });
  const alerts = []; const pantryWrites = [];
  const { renderer, rowProps } = renderRemove({ items: [milk], deleteItem: async () => {},
    setItemStatus: async (...a) => { pantryWrites.push(a); } }, alerts);
  try {
    act(() => { rowProps(milk).onRemove(); });
    await act(async () => { alerts[0][2][1].onPress(); });
    assert.deepEqual(pantryWrites, []);
  } finally { act(() => renderer.unmount()); }
});

test('a failed toggle error appears inside a live region that was already mounted (KAN-39)', async () => {
  const items = [row('1')];
  const { renderer, rowProps, alerts } = renderToggle({ items, completeItem: async () => {
    throw Object.assign(new Error('gone'), { code: 'PGRST116' });
  } });
  const regions = () => renderer.root.findAll(n => n.type === 'View' && n.props.accessibilityLiveRegion === 'polite');
  try {
    const before = regions();
    assert.equal(before.length, 4, 'live regions for the action, bulk, refresh and pantry-unavailable messages exist before any appears');
    assert.equal(alerts().length, 0);
    await act(async () => { rowProps(items[0]).onToggle(); });
    assert.equal(regions()[0], before[0]);
    assert.equal(alerts().length, 1);
    assert.equal(alerts()[0].parent, before[0]);
  } finally { act(() => renderer.unmount()); }
});

test('each failed add gives the field a new announceKey, so a repeated error is spoken (KAN-84)', async () => {
  const { renderer, input, submit } = renderAdd({ addItem: async () => { throw duplicate(); } });
  try {
    act(() => input().props.onChangeText('Milk'));
    const before = input().props.announceKey;
    await act(async () => { submit().props.onPress(); });
    const first = input().props.announceKey;
    await act(async () => { submit().props.onPress(); });
    assert.equal(input().props.error, 'err_duplicate_shopping_item');
    assert.notEqual(first, before);
    assert.notEqual(input().props.announceKey, first);
  } finally { act(() => renderer.unmount()); }
});

// KAN-135: pull, tab focus and the list's refresh state.
test('the list pulls through a RefreshControl wired to refresh(pull) and reports refreshing', () => {
  const refreshes = [];
  const r = render({ items: [row('a')], refreshes, refreshing: true });
  try {
    assert.deepEqual(refreshes, ['focus'], 'focusing the tab asks for a throttled refresh once');
    const list = r.root.findByProps({ testID: 'shopping-list' });
    assert.equal(list.props.refreshControl.type, 'RefreshControl');
    assert.equal(list.props.refreshControl.props.refreshing, true);
    act(() => list.props.refreshControl.props.onRefresh());
    assert.deepEqual(refreshes, ['focus', 'pull']);
  } finally { act(() => r.unmount()); }
});

test('a failed refresh shows the load message above the rows and the rows stay', () => {
  const shown = renderer => renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'shopping-refresh-error');
  const quiet = render({ items: [row('a')] });
  try { assert.equal(shown(quiet).length, 0); } finally { act(() => quiet.unmount()); }
  const r = render({ items: [row('a')], refreshError: 'err_load_shopping' });
  try {
    assert.equal(shown(r)[0].props.children, 'err_load_shopping');
    assert.equal(r.root.findAllByType('SectionList').length, 1);
    assert.equal(r.root.findAllByType('Spinner').length, 0);
  } finally { act(() => r.unmount()); }
});

test('KAN-206: the failed-refresh message says how to retry, and the hint goes with the message', () => {
  const hint = renderer => renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'shopping-refresh-hint');
  const quiet = render({ items: [row('a')] });
  try { assert.equal(hint(quiet).length, 0); } finally { act(() => quiet.unmount()); }
  const r = render({ items: [row('a')], refreshError: 'err_load_shopping' });
  try { assert.equal(hint(r)[0].props.children, 'refresh_error_hint'); } finally { act(() => r.unmount()); }
});

test('an empty shopping list is pullable: its scroll container carries the same RefreshControl', () => {
  const refreshes = [];
  const r = render({ items: [], refreshes, refreshing: true });
  try {
    const scroll = r.root.findByProps({ testID: 'shopping-list' });
    assert.equal(scroll.type, 'ScrollView');
    assert.equal(scroll.props.contentContainerStyle.flexGrow, 1);
    assert.equal(scroll.props.refreshControl.props.refreshing, true);
    assert.equal(r.root.findAllByType('EmptyState').length, 1);
    act(() => scroll.props.refreshControl.props.onRefresh());
    assert.deepEqual(refreshes, ['focus', 'pull']);
  } finally { act(() => r.unmount()); }
});

// ---- Clear completed / put all back (KAN-136) ----
function bulk(state) {
  const alerts = [];
  const r = render({ householdId: 'h', ...state }, [], alerts);
  const sections = () => r.root.findByType('SectionList').props.sections;
  const header = () => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: sections().find(s => s.key === 'completed') }));
  return { r, alerts, buttons: () => { const h = header(); return { clear: h.root.findAllByProps({ testID: 'shopping-clear-completed' }), reopen: h.root.findAllByProps({ testID: 'shopping-reopen-completed' }) }; } };
}
const press = button => { act(() => button.props.onPress()); };
const pressAsync = async button => { await act(async () => { button.props.onPress(); }); };
const bulkError = r => r.root.findByProps({ testID: 'shopping-bulk-error' }).props.message;

test('the completed header shows both actions only when there are completed items (KAN-136)', () => {
  const { r, alerts, buttons } = bulk({ items: [row('o'), done('d', '2026-01-02')] });
  try {
    const { clear, reopen } = buttons();
    assert.equal(clear.length, 1); assert.equal(reopen.length, 1);
    assert.equal(clear[0].props.label, 'shopping_clear_completed');
    assert.equal(reopen[0].props.label, 'shopping_reopen_completed');
  } finally { act(() => r.unmount()); }
  const open = render({ items: [row('o')] });
  try {
    assert.deepEqual(open.root.findByType('SectionList').props.sections.map(s => s.key), ['open']);
  } finally { act(() => open.unmount()); }
});

test('clear completed asks first; cancel deletes nothing, confirm clears (KAN-136)', async () => {
  const calls = [];
  const { r, alerts, buttons } = bulk({ items: [done('d', '2026-01-02')], clearCompleted: async () => { calls.push('clear'); } });
  try {
    press(buttons().clear[0]);
    assert.equal(alerts.length, 1);
    const [title, message, actions] = alerts[0];
    assert.equal(title, 'shopping_clear_completed_title');
    assert.equal(message, 'shopping_clear_completed_message');
    assert.deepEqual(actions.map(a => [a.text, a.style]), [['common_cancel', 'cancel'], ['shopping_clear_completed_confirm', 'destructive']]);
    assert.deepEqual(calls, [], 'asking does not clear');
    assert.equal(actions[0].onPress, undefined);
    assert.deepEqual(calls, []);
    await act(async () => { actions[1].onPress(); });
    assert.deepEqual(calls, ['clear']);
    assert.equal(bulkError(r), null);
  } finally { act(() => r.unmount()); }
});

test('a failed clear shows its message, an unclear one the unconfirmed message; buttons are disabled meanwhile (KAN-136)', async () => {
  const d = deferred();
  let next = () => d.promise;
  const { r, alerts, buttons } = bulk({ items: [done('d', '2026-01-02')], clearCompleted: () => next() });
  const confirm = async () => { press(buttons().clear[0]); await act(async () => { alerts.at(-1)[2][1].onPress(); }); };
  try {
    press(buttons().clear[0]);
    act(() => { alerts.at(-1)[2][1].onPress(); });
    assert.equal(buttons().clear[0].props.disabled, true);
    assert.equal(buttons().reopen[0].props.disabled, true);
    await act(async () => { d.reject(Object.assign(new Error('x'), { code: 'PF' })); await d.promise.catch(() => {}); });
    assert.equal(bulkError(r), 'err_shopping_clear_completed');
    assert.equal(buttons().clear[0].props.disabled, false);
    const real = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') });
    next = async () => { throw real.unconfirmedWrite(new Error('abort')); };
    await confirm();
    assert.equal(bulkError(r), 'err_change_unconfirmed');
    next = async () => {};
    await confirm();
    assert.equal(bulkError(r), null);
  } finally { act(() => r.unmount()); }
});

test('a timed-out session wait shows the plain clear and reopen messages, never the unconfirmed one (KAN-161)', async () => {
  const error = await timedOutWait();
  assert.equal(error.code, SESSION_WAIT_TIMEOUT);
  const { r, alerts, buttons } = bulk({ items: [done('d', '2026-01-02')], clearCompleted: async () => { throw error; }, reopenCompleted: async () => { throw error; } });
  try {
    press(buttons().clear[0]);
    await act(async () => { alerts.at(-1)[2][1].onPress(); });
    assert.equal(bulkError(r), 'err_shopping_clear_completed');
    assert.equal(buttons().clear[0].props.disabled, false);
    await pressAsync(buttons().reopen[0]);
    assert.equal(bulkError(r), 'err_shopping_reopen_completed');
    assert.equal(buttons().reopen[0].props.disabled, false);
  } finally { act(() => r.unmount()); }
});

test('put all back reopens through the provider without asking; a failure shows the error (KAN-136)', async () => {
  let calls = 0; let fail = false;
  const { r, alerts, buttons } = bulk({ items: [done('d', '2026-01-02')], reopenCompleted: async () => { calls++; if (fail) throw new Error('x'); } });
  try {
    await pressAsync(buttons().reopen[0]);
    assert.equal(calls, 1);
    assert.equal(alerts.length, 0, 'no confirmation');
    assert.equal(bulkError(r), null);
    fail = true;
    await pressAsync(buttons().reopen[0]);
    assert.equal(bulkError(r), 'err_shopping_reopen_completed');
  } finally { act(() => r.unmount()); }
});

// ---- Final review: the bulk error does not outlive its context ----
async function failedClear(state) {
  const { r, alerts, buttons } = bulk({ items: [done('d', '2026-01-02')], clearCompleted: async () => { throw Object.assign(new Error('x'), { code: 'PF' }); }, ...state });
  press(buttons().clear[0]);
  await act(async () => { alerts.at(-1)[2][1].onPress(); });
  assert.equal(bulkError(r), 'err_shopping_clear_completed');
  return { r, buttons };
}

test('the bulk error disappears after a successful add (final review)', async () => {
  const { r } = await failedClear({ addItem: async () => {} });
  try {
    const input = r.root.findByProps({ testID: 'shopping-add-input' });
    act(() => input.props.onChangeText('Milk'));
    await act(async () => { r.root.findByProps({ testID: 'shopping-add-input' }).props.onSubmitEditing(); });
    assert.equal(bulkError(r), null);
  } finally { act(() => r.unmount()); }
});

test('the bulk error disappears when a toggle starts (final review)', async () => {
  const state = { completeItem: async () => {}, reopenItem: async () => {} };
  const { r } = await failedClear({ items: [row('o'), done('d', '2026-01-02')], ...state });
  try {
    const open = mount(r.root.findByType('SectionList').props.renderItem({ item: row('o') }));
    await act(async () => { open.root.findByType('Row').props.onToggle(); });
    assert.equal(bulkError(r), null);
  } finally { act(() => r.unmount()); }
});

test('the bulk error is hidden once no completed entry is left (final review)', async () => {
  const state = { householdId: 'h', items: [done('d', '2026-01-02')], clearCompleted: async () => { throw Object.assign(new Error('x'), { code: 'PF' }); } };
  const alerts = [];
  const r = render(state, [], alerts);
  try {
    const header = mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } }));
    press(header.root.findByProps({ testID: 'shopping-clear-completed' }));
    await act(async () => { alerts.at(-1)[2][1].onPress(); });
    assert.equal(bulkError(r), 'err_shopping_clear_completed');
    state.items = [];
    act(() => r.root.findByProps({ testID: 'shopping-add-input' }).props.onChangeText('x'));
    assert.equal(bulkError(r), null);
  } finally { act(() => r.unmount()); }
});

// The error a screen receives when the session wait before a write timed out, made by the real bounded wait.
const { awaitSessionBeforeWrite, SESSION_WAIT_TIMEOUT } = load('lib/auth-timeout.ts');
const timedOutWait = () => awaitSessionBeforeWrite({ auth: { getSession: () => new Promise(() => {}) } }, 1).then(() => assert.fail('the wait should time out'), error => error);

// ---- Add low and out pantry items to the list (KAN-146) ----
// KAN-203: updated_at 01-03 is after the 01-02 ticks of the fixtures, so a completed entry of a Low item is offered again.
const stock = (id, name, status = 'low', over = {}) => ({ id, household_id: 'h', name, status, category: 'other', location: 'pantry', updated_at: '2026-01-03', ...over });
const dup = () => Object.assign(new Error('dup'), { code: '23505' });
function restock(state) {
  const alerts = []; const calls = [];
  const live = { householdId: 'h', addItem: async arg => { calls.push(['add', arg]); return row('n'); },
    reopenItem: async id => { calls.push(['reopen', id]); }, ...state };
  const r = render(live, [], alerts);
  const button = () => r.root.findAllByProps({ testID: 'shopping-add-from-pantry' }).filter(n => n.type === 'Button');
  const confirm = async () => { act(() => button()[0].props.onPress()); await act(async () => { alerts.at(-1)[2][1].onPress(); }); };
  return { r, alerts, calls, button, confirm, live };
}

test('the add-from-pantry button shows above the list, also when the list is empty (KAN-146)', () => {
  for (const items of [[], [row('o')]]) {
    const { r, button } = restock({ items, pantry: [stock('p1', 'Milk')] });
    try {
      assert.equal(button().length, 1);
      assert.equal(button()[0].props.label, 'shopping_add_from_pantry');
      assert.equal(button()[0].props.disabled, false);
    } finally { act(() => r.unmount()); }
  }
});

test('the add-from-pantry button is hidden for stale lists and when nothing would change (KAN-146)', () => {
  const pantry = [stock('p1', 'Milk')];
  const hidden = [
    { pantryState: { loading: true } }, { pantryState: { error: 'err_load_items' } },
    { loading: true, items: [row('o')] }, { error: 'err_load_shopping' },
    { pantry: [stock('p1', 'Salt', 'in_stock')] }, { pantry: [], items: [row('o')] },
    { items: [row('Milk')] }, { items: [row('x', { pantry_item_id: 'p1', name: 'Other' })] },
  ];
  for (const state of hidden) {
    const { r, button } = restock({ pantry, ...state });
    try { assert.equal(button().length, 0, JSON.stringify(state)); } finally { act(() => r.unmount()); }
  }
});

test('tapping asks with the names; cancel changes nothing (KAN-146)', () => {
  const { r, alerts, calls, button } = restock({ items: [done('Eggs', '2026-01-02')],
    pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs', 'out'), stock('p3', 'Salt', 'in_stock')] });
  try {
    act(() => button()[0].props.onPress());
    const [title, message, actions] = alerts[0];
    assert.equal(title, 'shopping_add_from_pantry_title');
    assert.equal(message, 'Milk, Eggs');
    assert.deepEqual(actions.map(a => [a.text, a.style]), [['common_cancel', 'cancel'], ['shopping_prompt_add', undefined]]);
    assert.equal(actions[0].onPress, undefined);
    assert.deepEqual(calls, []);
    assert.equal(alerts.length, 1);
  } finally { act(() => r.unmount()); }
});

test('confirming adds and reactivates each entry once and reports the lines (KAN-146)', async () => {
  const { r, alerts, calls, confirm } = restock({
    items: [done('Eggs', '2026-01-02'), row('Rice')],
    pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs', 'out'), stock('p3', 'Rice'), stock('p4', 'Salt', 'in_stock')] });
  try {
    await confirm();
    assert.deepEqual(calls, [['add', { name: 'Milk', pantryItemId: 'p1', category: 'other' }], ['reopen', 'Eggs']]);
    const [title, message, actions] = alerts.at(-1);
    assert.equal(title, 'shopping_restock_result_title');
    assert.equal(message, 'shopping_restock_added: 1\nMilk\nshopping_restock_reactivated: 1\nEggs\nshopping_restock_skipped: 1\nRice');
    assert.deepEqual(actions.map(a => a.text), ['common_done']);
  } finally { act(() => r.unmount()); }
});

test('six names are cut to five with the "more" text, in run order (KAN-172)', async () => {
  const { r, alerts, confirm } = restock({ pantry: ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => stock('p' + i, n)) });
  try {
    await confirm();
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 6\nA, B, C, D, E result_names_more');
  } finally { act(() => r.unmount()); }
});

test('the button is disabled while the writes run and a second tap asks nothing (KAN-146)', async () => {
  const d = deferred(); const calls = [];
  const { r, alerts, button } = restock({ pantry: [stock('p1', 'Milk')], addItem: arg => { calls.push(arg); return d.promise; } });
  try {
    act(() => button()[0].props.onPress());
    act(() => { alerts[0][2][1].onPress(); });
    assert.equal(button()[0].props.disabled, true);
    act(() => button()[0].props.onPress());
    assert.equal(alerts.length, 1);
    await act(async () => { d.resolve(row('n')); await d.promise; });
    assert.equal(button()[0].props.disabled, false);
    assert.equal(calls.length, 1);
  } finally { act(() => r.unmount()); }
});

test('a duplicate answer counts as skipped, not failed (KAN-146)', async () => {
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs')],
    addItem: async arg => { if (arg.name === 'Milk') throw dup(); return row('n'); } });
  try {
    await confirm();
    assert.equal(alerts.at(-1)[0], 'shopping_restock_result_title');
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 1\nEggs\nshopping_restock_skipped: 1\nMilk');
  } finally { act(() => r.unmount()); }
});

test('a failed write is never reported as a success but lists what succeeded (KAN-146)', async () => {
  const names = [];
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
    addItem: async arg => { names.push(arg.name); if (arg.name === 'Eggs') throw Object.assign(new Error('no'), { code: '42501' }); return row('n'); } });
  try {
    await confirm();
    assert.deepEqual(names, ['Milk', 'Eggs', 'Rice']);
    assert.equal(alerts.at(-1)[0], 'err_shopping_add_from_pantry');
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 2\nMilk, Rice\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('an unconfirmed write counts as failed (KAN-146)', async () => {
  const real = load('lib/write-outcome.ts');
  const { r, alerts, confirm } = restock({ items: [done('Eggs', '2026-01-02')], pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs')],
    addItem: async () => row('n'), reopenItem: async () => { throw real.unconfirmedWrite(new Error('abort')); } });
  try {
    await confirm();
    assert.equal(alerts.at(-1)[0], 'err_shopping_add_from_pantry');
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 1\nMilk\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('when every write fails the error alert has no success lines (KAN-146)', async () => {
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk')], addItem: async () => { throw new Error('x'); } });
  try {
    await confirm();
    assert.deepEqual([alerts.at(-1)[0], alerts.at(-1)[1]], ['err_shopping_add_from_pantry', 'shopping_result_check: 1\nMilk']);
  } finally { act(() => r.unmount()); }
});

test('a write that throws nothing is still a failure, never a success (KAN-146)', async () => {
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk')], addItem: async () => { throw undefined; } });
  try {
    await confirm();
    assert.deepEqual([alerts.at(-1)[0], alerts.at(-1)[1]], ['err_shopping_add_from_pantry', 'shopping_result_check: 1\nMilk']);
  } finally { act(() => r.unmount()); }
});

test('an unconfirmed write stops the run: later entries are not attempted (KAN-146, R6)', async () => {
  const real = load('lib/write-outcome.ts'); const names = [];
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
    addItem: async arg => { names.push(arg.name); if (arg.name === 'Eggs') throw real.unconfirmedWrite(new Error('abort')); return row('n'); } });
  try {
    await confirm();
    assert.deepEqual(names, ['Milk', 'Eggs']);
    assert.equal(alerts.at(-1)[0], 'err_shopping_add_from_pantry');
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 1\nMilk\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('a timed-out session wait stops the restock run: later entries are not attempted, counted as failed (KAN-161)', async () => {
  const names = []; const error = await timedOutWait();
  const { r, alerts, confirm } = restock({ pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
    addItem: async arg => { names.push(arg.name); if (arg.name === 'Eggs') throw error; return row('n'); } });
  try {
    await confirm();
    assert.deepEqual(names, ['Milk', 'Eggs']);
    assert.equal(alerts.at(-1)[0], 'err_shopping_add_from_pantry');
    assert.equal(alerts.at(-1)[1], 'shopping_restock_added: 1\nMilk\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('the add-from-pantry button is hidden while the shopping re-read failed and shown again once it clears (KAN-132)', () => {
  const state = { pantry: [stock('p1', 'Milk')], refreshError: 'err_load_shopping' };
  const { r, button, live } = restock(state);
  try {
    assert.equal(button().length, 0);
    live.refreshError = null;
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(button().length, 1);
  } finally { act(() => r.unmount()); }
});

test('the add-from-pantry button is hidden while the pantry re-read failed and shown again once it clears (KAN-132)', () => {
  const state = { pantry: [stock('p1', 'Milk')], pantryState: { refreshError: 'err_load_items' } };
  const { r, button, live } = restock(state);
  try {
    assert.equal(button().length, 0);
    live.pantryState = {};
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(button().length, 1);
  } finally { act(() => r.unmount()); }
});

test('the button shows its loading state while the writes run (KAN-146)', async () => {
  const d = deferred();
  const { r, alerts, button } = restock({ pantry: [stock('p1', 'Milk')], addItem: () => d.promise });
  try {
    assert.equal(button()[0].props.loading, false);
    act(() => button()[0].props.onPress());
    act(() => { alerts[0][2][1].onPress(); });
    assert.equal(button()[0].props.loading, true);
    await act(async () => { d.resolve(row('n')); await d.promise; });
    assert.equal(button()[0].props.loading, false);
  } finally { act(() => r.unmount()); }
});

// ---- Mark bought items as In Stock (KAN-150) ----
const inStock = (id, name) => ({ kind: 'changed', item: stock(id, name, 'in_stock'), previous: 'low' });
const linkedDone = (id, pantryId) => row(id, { is_checked: true, completed_at: '2026-01-02', pantry_item_id: pantryId });
function mark(state) {
  const alerts = []; const calls = [];
  const live = { householdId: 'h', setItemStatus: async (id, next) => { calls.push([id, next]); return inStock(id, id); }, ...state };
  const r = render(live, [], alerts);
  const header = () => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } }));
  const button = () => header().root.findAllByProps({ testID: 'shopping-mark-in-stock' }).filter(n => n.type === 'Button');
  const confirm = async () => { press(button()[0]); await act(async () => { alerts.at(-1)[2][1].onPress(); }); };
  return { r, alerts, calls, button, confirm, live };
}
const markable = { items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2')], pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs', 'out')] };

test('the mark-in-stock button sits with the completed-section actions (KAN-150)', () => {
  const { r, button } = mark(markable);
  try {
    assert.equal(button().length, 1);
    assert.equal(button()[0].props.label, 'shopping_mark_in_stock');
    assert.equal(button()[0].props.disabled, false);
  } finally { act(() => r.unmount()); }
});

test('the mark-in-stock button is hidden for stale lists and when nothing would change (KAN-150)', () => {
  const hidden = [
    { pantryState: { loading: true } }, { pantryState: { error: 'err_load_items' } }, { loading: true },
    { pantry: [stock('p1', 'Milk', 'in_stock'), stock('p2', 'Eggs', 'in_stock')] }, { pantry: [] },
    { items: [row('o', { pantry_item_id: 'p1' }), done('free', '2026-01-02')] },
  ];
  for (const state of hidden) {
    const { r, button } = mark({ ...markable, ...state });
    try { assert.equal(button().length, 0, JSON.stringify(state)); } finally { act(() => r.unmount()); }
  }
  const failed = render({ ...markable, error: 'err_load_shopping' });
  try { assert.equal(failed.root.findAllByProps({ testID: 'shopping-mark-in-stock' }).length, 0); } finally { act(() => failed.unmount()); }
});

test('tapping asks with the names; cancel writes nothing (KAN-150)', () => {
  const { r, alerts, calls, button } = mark(markable);
  try {
    press(button()[0]);
    const [title, message, actions] = alerts[0];
    assert.equal(title, 'shopping_mark_in_stock_title');
    assert.equal(message, 'Milk, Eggs');
    assert.deepEqual(actions.map(a => [a.text, a.style]), [['common_cancel', 'cancel'], ['shopping_mark_in_stock_confirm', undefined]]);
    assert.equal(actions[0].onPress, undefined);
    assert.deepEqual(calls, []);
  } finally { act(() => r.unmount()); }
});

test('confirming sets each item In Stock once and reports the done line (KAN-150)', async () => {
  const { r, alerts, calls, confirm } = mark({ ...markable, items: [...markable.items, linkedDone('c3', 'p1')] });
  try {
    await confirm();
    assert.deepEqual(calls, [['p1', 'in_stock'], ['p2', 'in_stock']]);
    const [title, message, actions] = alerts.at(-1);
    assert.equal(title, 'shopping_mark_in_stock_result_title');
    assert.equal(message, 'shopping_mark_in_stock_done: 2\nMilk, Eggs');
    assert.deepEqual(actions.map(a => a.text), ['common_done', 'shopping_clear_completed']);
  } finally { act(() => r.unmount()); }
});

test('the button is gone once the pantry shows the items In Stock (KAN-150)', () => {
  const { r, button } = mark({ ...markable, pantry: [stock('p1', 'Milk', 'in_stock'), stock('p2', 'Eggs', 'in_stock')] });
  try { assert.equal(button().length, 0); } finally { act(() => r.unmount()); }
});

test('the button is disabled while the writes run and a second tap asks nothing (KAN-150)', async () => {
  const d = deferred();
  const { r, alerts, button } = mark({ ...markable, setItemStatus: () => d.promise });
  try {
    press(button()[0]);
    act(() => { alerts[0][2][1].onPress(); });
    assert.equal(button()[0].props.disabled, true);
    press(button()[0]);
    assert.equal(alerts.length, 1);
    await act(async () => { d.resolve(inStock('p1', 'Milk')); await d.promise; });
    assert.equal(button()[0].props.disabled, false);
  } finally { act(() => r.unmount()); }
});

test('already, a conflict that landed In Stock and a missing item are counted, never errors (KAN-150)', async () => {
  const conflict = Object.assign(new Error('c'), { code: 'PF_PANTRY_STATUS_CONFLICT', current: stock('p2', 'Eggs', 'in_stock') });
  const missing = Object.assign(new Error('m'), { code: 'PF_PANTRY_MISSING' });
  const { r, alerts, confirm } = mark({
    items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2'), linkedDone('c3', 'p3'), linkedDone('c4', 'p4')],
    pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice'), stock('p4', 'Oil')],
    setItemStatus: async id => {
      if (id === 'p1') return { kind: 'already', item: stock('p1', 'Milk', 'in_stock') };
      if (id === 'p2') throw conflict;
      if (id === 'p3') throw missing;
      return inStock(id, id);
    } });
  try {
    await confirm();
    assert.equal(alerts.at(-1)[0], 'shopping_mark_in_stock_result_title');
    assert.equal(alerts.at(-1)[1], 'shopping_mark_in_stock_done: 1\nOil\nshopping_mark_in_stock_already: 2\nMilk, Eggs\nshopping_mark_in_stock_missing: 1\nRice');
  } finally { act(() => r.unmount()); }
});

test('a pantry item that left the loaded list counts as missing (KAN-150)', async () => {
  const { r, alerts, confirm } = mark({ ...markable, setItemStatus: async () => { throw new Error('Invalid pantry item'); } });
  try {
    await confirm();
    assert.equal(alerts.at(-1)[0], 'shopping_mark_in_stock_result_title');
    assert.equal(alerts.at(-1)[1], 'shopping_mark_in_stock_missing: 2\nMilk, Eggs');
  } finally { act(() => r.unmount()); }
});

test('a failed write shows the error title with the succeeded lines and the run goes on (KAN-150)', async () => {
  const ids = [];
  const { r, alerts, confirm } = mark({ items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2'), linkedDone('c3', 'p3')],
    pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
    setItemStatus: async id => { ids.push(id); if (id === 'p2') throw Object.assign(new Error('no'), { code: '42501' }); return inStock(id, id); } });
  try {
    await confirm();
    assert.deepEqual(ids, ['p1', 'p2', 'p3']);
    assert.equal(alerts.at(-1)[0], 'err_shopping_mark_in_stock');
    assert.equal(alerts.at(-1)[1], 'shopping_mark_in_stock_done: 2\nMilk, Rice\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('a timed-out session wait ends the mark run after one wait: no further write, the failure title, the button usable again (KAN-161)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const writes = []; const waits = { count: 0 };
    const client = { auth: { getSession: () => { waits.count++; return new Promise(() => {}); } },
      from() { writes.push('request'); throw new Error('no request may be made'); } };
    const pantryData = load('lib/pantry-data.ts');
    const { r, alerts, button } = mark({ items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2'), linkedDone('c3', 'p3')],
      pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
      setItemStatus: (id, next) => pantryData.writeItemStatus(client, 'h', id, 'low', next) });
    try {
      press(button()[0]);
      await act(async () => { alerts.at(-1)[2][1].onPress(); });
      assert.equal(button()[0].props.disabled, true, 'busy while waiting');
      await act(async () => { mock.timers.tick(20000); });
      await act(async () => {});
      assert.equal(waits.count, 1, 'one wait, not one per item');
      assert.deepEqual(writes, [], 'no request');
      assert.equal(alerts.at(-1)[0], 'err_shopping_mark_in_stock');
      assert.equal(alerts.at(-1)[1], 'shopping_result_check: 1\nMilk');
      assert.equal(button()[0].props.disabled, false);
    } finally { act(() => r.unmount()); }
  } finally { mock.timers.reset(); }
});

test('an unconfirmed write is an error and ends the run (KAN-150, R6)', async () => {
  const ids = [];
  const { r, alerts, confirm } = mark({ items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2'), linkedDone('c3', 'p3')],
    pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs'), stock('p3', 'Rice')],
    setItemStatus: async id => { ids.push(id); if (id === 'p2') throw Object.assign(new Error('u'), { code: 'PF_PANTRY_STATUS_UNKNOWN' }); return inStock(id, id); } });
  try {
    await confirm();
    assert.deepEqual(ids, ['p1', 'p2']);
    assert.equal(alerts.at(-1)[0], 'err_shopping_mark_in_stock');
    assert.equal(alerts.at(-1)[1], 'shopping_mark_in_stock_done: 1\nMilk\nshopping_result_check: 1\nEggs');
  } finally { act(() => r.unmount()); }
});

test('an uncoded failure also ends the run; with nothing succeeded the message is empty (KAN-150)', async () => {
  const ids = [];
  const { r, alerts, confirm } = mark({ ...markable, setItemStatus: async id => { ids.push(id); throw new Error('x'); } });
  try {
    await confirm();
    assert.deepEqual(ids, ['p1']);
    assert.deepEqual([alerts.at(-1)[0], alerts.at(-1)[1]], ['err_shopping_mark_in_stock', 'shopping_result_check: 1\nMilk']);
  } finally { act(() => r.unmount()); }
});

test('marking changes no shopping entry and offers no add prompt (KAN-150)', async () => {
  const calls = [];
  const { r, alerts, confirm } = mark({ ...markable, completeItem: async () => calls.push('complete'), reopenItem: async () => calls.push('reopen'),
    addItem: async () => calls.push('add'), clearCompleted: async () => calls.push('clear'), reopenCompleted: async () => calls.push('reopenAll') });
  try {
    await confirm();
    assert.deepEqual(calls, []);
    assert.deepEqual(alerts.map(a => a[0]), ['shopping_mark_in_stock_title', 'shopping_mark_in_stock_result_title']);
  } finally { act(() => r.unmount()); }
});

test('UX-11: the RefreshControl shows refreshing while the list re-reads after an unconfirmed change, rows kept', () => {
  const r = render({ items: [row('a'), row('b')], refreshing: true });
  try {
    const list = r.root.findByProps({ testID: 'shopping-list' });
    assert.equal(list.props.refreshControl.props.refreshing, true);
    assert.equal(r.root.findAllByType('SectionList').length, 1, 'the list stays while the re-read runs');
    assert.equal(r.root.findAllByType('Spinner').length, 0);
  } finally { act(() => r.unmount()); }
});

test('the mark-in-stock button is hidden while the shopping re-read failed and shown again once it clears (KAN-132)', () => {
  const state = { ...markable, refreshError: 'err_load_shopping' };
  const { r, button, live } = mark(state);
  try {
    assert.equal(button().length, 0);
    live.refreshError = null;
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(button().length, 1);
  } finally { act(() => r.unmount()); }
});

test('the mark-in-stock button is hidden while the pantry re-read failed and shown again once it clears (KAN-132)', () => {
  const state = { ...markable, pantryState: { refreshError: 'err_load_items' } };
  const { r, button, live } = mark(state);
  try {
    assert.equal(button().length, 0);
    live.pantryState = {};
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(button().length, 1);
  } finally { act(() => r.unmount()); }
});

test('the mark-in-stock button shows its loading state while the writes run (KAN-150)', async () => {
  const d = deferred();
  const { r, alerts, button } = mark({ ...markable, setItemStatus: () => d.promise });
  try {
    assert.equal(button()[0].props.loading, false);
    press(button()[0]);
    act(() => { alerts[0][2][1].onPress(); });
    assert.equal(button()[0].props.loading, true);
    await act(async () => { d.resolve(inStock('p1', 'Milk')); await d.promise; });
    assert.equal(button()[0].props.loading, false);
  } finally { act(() => r.unmount()); }
});

// ---- One bulk run at a time across the four controls (final review) ----
// Fixture: both pantry items Low, both entries bought and linked (so restock reactivates both), all four controls show.
function fourControls(pending) {
  const alerts = []; const calls = [];
  const r = render({ householdId: 'h', items: [linkedDone('c1', 'p1'), linkedDone('c2', 'p2')], pantry: [stock('p1', 'Milk'), stock('p2', 'Eggs')],
    addItem: async () => { calls.push('add'); return row('n'); },
    reopenItem: () => { calls.push('reopen'); return pending.reopen ?? Promise.resolve(); },
    reopenCompleted: () => { calls.push('reopenAll'); return pending.reopenAll ?? Promise.resolve(); },
    clearCompleted: () => { calls.push('clear'); return pending.clear ?? Promise.resolve(); },
    setItemStatus: () => { calls.push('mark'); return pending.mark ?? Promise.resolve(inStock('p1', 'Milk')); } }, [], alerts);
  const header = () => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } })).root;
  const controls = () => {
    const h = header();
    const get = id => (h.findAllByProps({ testID: id }).concat(r.root.findAllByProps({ testID: id })).filter(n => n.type === 'Button'))[0];
    return { restock: get('shopping-add-from-pantry'), reopenAll: get('shopping-reopen-completed'),
      clear: get('shopping-clear-completed'), mark: get('shopping-mark-in-stock') };
  };
  return { r, alerts, calls, controls };
}
const startRun = {
  restock: ({ controls, alerts }) => { const b = controls().restock; act(() => b.props.onPress()); act(() => { alerts.at(-1)[2][1].onPress(); }); },
  reopenAll: ({ controls }) => { const b = controls().reopenAll; act(() => b.props.onPress()); },
  clear: ({ controls, alerts }) => { const b = controls().clear; act(() => b.props.onPress()); act(() => { alerts.at(-1)[2][1].onPress(); }); },
  mark: ({ controls, alerts }) => { const b = controls().mark; act(() => b.props.onPress()); act(() => { alerts.at(-1)[2][1].onPress(); }); },
};
for (const running of ['restock', 'reopenAll', 'clear', 'mark']) {
  test(`while ${running} runs, the other three bulk controls are disabled and start nothing (final review)`, async () => {
    const d = deferred();
    const pending = {};
    if (running === 'reopenAll') pending.reopenAll = d.promise;
    if (running === 'clear') pending.clear = d.promise;
    if (running === 'mark') pending.mark = d.promise;
    if (running === 'restock') pending.reopen = d.promise;
    const fixture = fourControls(pending);
    const { r, alerts, calls, controls } = fixture;
    try {
      startRun[running](fixture);
      const others = Object.keys(startRun).filter(k => k !== running);
      for (const k of others) assert.equal(controls()[k].props.disabled, true, `${k} disabled`);
      const alertsBefore = alerts.length; const callsBefore = [...calls];
      for (const k of others) { const b = controls()[k]; act(() => b.props.onPress()); }
      assert.equal(alerts.length, alertsBefore);
      assert.deepEqual(calls, callsBefore);
    } finally { act(() => r.unmount()); }
  });
}

// ---- KAN-157: the pantry read failed, so adding from it is unavailable ----
const unavailable = r => r.root.findAllByProps({ testID: 'shopping-pantry-unavailable' }).filter(n => n.type === 'Text');
const pantryFailed = over => restock({ pantry: [stock('p1', 'Milk')], pantryState: { refreshError: 'err_load_items' }, ...over });

test('a failed pantry re-read shows the explanation and hides the pantry buttons (KAN-157)', () => {
  const { r, button } = pantryFailed({});
  try {
    assert.equal(unavailable(r).length, 1);
    assert.equal(unavailable(r)[0].children[0], 'shopping_pantry_unavailable');
    assert.equal(button().length, 0);
  } finally { act(() => r.unmount()); }
});

test('a failed pantry load shows the explanation too (KAN-157)', () => {
  const { r, button } = pantryFailed({ pantryState: { error: 'err_load_items' } });
  try {
    assert.equal(unavailable(r).length, 1);
    assert.equal(button().length, 0);
  } finally { act(() => r.unmount()); }
});

test('the explanation is absent while the pantry is only loading (KAN-157)', () => {
  const { r } = restock({ pantry: [], pantryState: { loading: true } });
  try { assert.equal(unavailable(r).length, 0); } finally { act(() => r.unmount()); }
});

test('the explanation is absent when the pantry is fine (KAN-157)', () => {
  const { r } = restock({ pantry: [stock('p1', 'Milk')] });
  try { assert.equal(unavailable(r).length, 0); } finally { act(() => r.unmount()); }
});

test('the explanation is absent when the shopping list itself failed (KAN-157)', () => {
  const { r } = pantryFailed({ error: 'err_load_shopping' });
  try { assert.equal(unavailable(r).length, 0); } finally { act(() => r.unmount()); }
});

test('the explanation appears inside the live region that was already mounted (KAN-157)', () => {
  const { r, live } = restock({ pantry: [stock('p1', 'Milk')] });
  try {
    const regions = () => r.root.findAll(n => n.type === 'View' && n.props.accessibilityLiveRegion === 'polite');
    const before = regions().length;
    live.pantryState = { refreshError: 'err_load_items' };
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(unavailable(r).length, 1);
    assert.equal(regions().length, before, 'the text appears inside a live region that already existed');
    assert.equal(r.root.findAll(n => n.type === 'Text' && n.props.accessibilityLiveRegion).length, 0, 'no live region on the text itself');
  } finally { act(() => r.unmount()); }
});

test('a pull on the Shopping tab re-reads the shopping list and the pantry (KAN-157)', () => {
  const refreshes = []; const pantryRefreshes = [];
  const { r } = restock({ items: [row('a')], refreshes, pantryState: { refresh: reason => { pantryRefreshes.push(reason); } } });
  try {
    act(() => r.root.findByProps({ testID: 'shopping-list' }).props.refreshControl.props.onRefresh());
    assert.deepEqual(refreshes, ['focus', 'pull']);
    assert.deepEqual(pantryRefreshes, ['focus', 'pull']);
  } finally { act(() => r.unmount()); }
});

test('focusing the Shopping tab also asks the pantry for a throttled re-read (KAN-157)', () => {
  const pantryRefreshes = [];
  const { r } = restock({ pantryState: { refresh: reason => { pantryRefreshes.push(reason); } } });
  try { assert.deepEqual(pantryRefreshes, ['focus']); } finally { act(() => r.unmount()); }
});

test('a pull after a failed first pantry load retries that load (KAN-157)', () => {
  const retries = []; const pantryRefreshes = [];
  const { r } = pantryFailed({ pantryState: { error: 'err_load_items', retry: () => { retries.push('retry'); }, refresh: reason => { pantryRefreshes.push(reason); } } });
  try {
    act(() => r.root.findByProps({ testID: 'shopping-list' }).props.refreshControl.props.onRefresh());
    assert.deepEqual(retries, ['retry', 'retry']);
    assert.deepEqual(pantryRefreshes, []);
  } finally { act(() => r.unmount()); }
});

test('the pantry buttons and the shopping list state follow a good pantry read (KAN-157)', () => {
  const { r, button, live } = pantryFailed({});
  try {
    assert.equal(button().length, 0);
    live.pantryState = { refreshError: null };
    act(() => r.update(React.createElement(r.root.type)));
    assert.equal(unavailable(r).length, 0);
    assert.equal(button().length, 1);
  } finally { act(() => r.unmount()); }
});

// ---- Category filter (KAN-153) ----
const withCategory = (id, category, over = {}) => row(id, { category, ...over });
// The host element: a shared component that takes a testID prop forwards it, so findByProps alone would return the component.
const host = (r, id) => {
  const hosts = r.root.findAllByProps({ testID: id }).filter(n => typeof n.type === 'string');
  assert.equal(hosts.length, 1, `exactly one host element with testID ${id}, found ${hosts.length}`);
  return hosts[0];
};
const has = (r, id) => r.root.findAllByProps({ testID: id }).length > 0;
const fTap = (r, id) => act(() => host(r, id).props.onPress());
// The Filters sheet (KAN-195): a pick opens it if needed and leaves it open, like the pantry's.
const sheetOpen = r => has(r, 'shopping-filter-sheet');
const pick = (r, key) => { if (!sheetOpen(r)) fTap(r, 'shopping-filter-open'); fTap(r, `shopping-filter-${key}`); };
// The category now applied: the active chip's label, or 'all'.
const current = r => has(r, 'shopping-filter-active-category')
  ? host(r, 'shopping-filter-active-category').findByType('Text').props.children.replace('cat_', '') : 'all';
const shownIds = r => r.root.findByType('SectionList').props.sections.map(s => s.data.map(i => i.id));
// The mutable state object is read on every render, so a test can change the list and update.
const update = (r, state, patch) => { Object.assign(state, patch); act(() => r.update(React.createElement(r.root.type))); };

test('shopping shows Filters only with two or more categories', () => {
  const r = render({ items: [withCategory('a', 'bakery'), withCategory('b', 'dairy', { is_checked: true, completed_at: 'x' }), withCategory('c', 'bakery')] });
  try {
    assert.equal(has(r, 'shopping-filter-open'), true);
    assert.equal(r.root.findByProps({ testID: 'shopping-filter-open' }).props.accessibilityRole, 'button');
    assert.equal(has(r, 'shopping-filter-active-category'), false);
    assert.equal(has(r, 'shopping-filter-open-count'), false);
    assert.equal(sheetOpen(r), false, 'the sheet starts closed');
    assert.equal(r.root.findAllByProps({ testID: 'shopping-filter-row' }).length > 0, true);
  } finally { act(() => r.unmount()); }
  const one = render({ items: [withCategory('a', 'bakery'), row('b', { category: 'bakery' })] });
  try { assert.equal(has(one, 'shopping-filter-open'), false); } finally { act(() => one.unmount()); }
});

test('the sheet offers All and the present categories in category order, titled for the shopping list, with no Not on the list', () => {
  const r = render({ items: [withCategory('a', 'bakery'), withCategory('b', 'dairy'), withCategory('c', 'bakery')] });
  fTap(r, 'shopping-filter-open');
  try {
    assert.equal(has(r, 'pantry-filter-sheet'), false);
    assert.equal(r.root.findByProps({ testID: 'shopping-filter-title' }).findByType('Text').props.children, 'shopping_filter_title');
    const radios = r.root.findAll(n => n.props.accessibilityRole === 'radio' && n.props.testID.startsWith('shopping-filter')).map(n => n.props.testID);
    assert.deepEqual(radios, ['shopping-filter-all', 'shopping-filter-dairy', 'shopping-filter-bakery']);
    assert.equal(has(r, 'shopping-filter-not-on-list'), false);
    assert.equal(has(r, 'shopping-filter-clear-all'), true);
    assert.equal(has(r, 'shopping-filter-done'), true);
  } finally { act(() => r.unmount()); }
});

test('picking a category keeps the sheet open, Done closes it, the chip shows the category and its x sets All', () => {
  const r = render({ items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
  try {
    pick(r, 'dairy');
    assert.equal(sheetOpen(r), true);
    assert.equal(current(r), 'dairy');
    assert.deepEqual(shownIds(r), [['o1']]);
    fTap(r, 'shopping-filter-done');
    assert.equal(sheetOpen(r), false);
    assert.equal(has(r, 'shopping-filter-active-category'), true);
    assert.equal(host(r, 'shopping-filter-active-category').props.accessibilityLabel, 'filter_remove_a11y'.replace('{name}', 'cat_dairy'));
    fTap(r, 'shopping-filter-active-category');
    assert.equal(current(r), 'all');
    assert.deepEqual(shownIds(r), [['o1', 'o2']]);
  } finally { act(() => r.unmount()); }
});

test('Clear all in the shopping sheet sets All and leaves the sheet open', () => {
  const r = render({ items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
  try {
    pick(r, 'bakery');
    fTap(r, 'shopping-filter-clear-all');
    assert.equal(current(r), 'all');
    assert.equal(sheetOpen(r), true);
  } finally { act(() => r.unmount()); }
});

test('Back (onRequestClose) and the scrim close the sheet', () => {
  const r = render({ items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
  try {
    fTap(r, 'shopping-filter-open');
    act(() => r.root.findByType('Modal').props.onRequestClose());
    assert.equal(sheetOpen(r), false);
    fTap(r, 'shopping-filter-open');
    fTap(r, 'shopping-filter-scrim');
    assert.equal(sheetOpen(r), false);
  } finally { act(() => r.unmount()); }
});

test('the count badge shows 1 while a category is set and not at All', () => {
  const r = render({ items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
  try {
    assert.equal(has(r, 'shopping-filter-open-count'), false);
    pick(r, 'dairy');
    assert.equal(r.root.findByProps({ testID: 'shopping-filter-open-count' }).props.children, 1);
    assert.equal(r.root.findByProps({ testID: 'shopping-filter-open' }).props.accessibilityLabel, 'filter_open_a11y'.replace('{count}', '1'));
    pick(r, 'all');
    assert.equal(has(r, 'shopping-filter-open-count'), false);
  } finally { act(() => r.unmount()); }
});

test('the sheet closes when the list falls below two categories (D-5)', () => {
  const state = { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] };
  const r = render(state);
  try {
    fTap(r, 'shopping-filter-open');
    assert.equal(sheetOpen(r), true);
    update(r, state, { items: [withCategory('o1', 'dairy')] });
    assert.equal(sheetOpen(r), false);
    assert.equal(has(r, 'shopping-filter-open'), false);
    // It stays closed when a second category returns.
    update(r, state, { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
    assert.equal(sheetOpen(r), false);
  } finally { act(() => r.unmount()); }
});

test('a linked entry is filed under its pantry item category', () => {
  const r = render({ items: [withCategory('a', 'bakery', { pantry_item_id: 'p' }), withCategory('b', 'bakery')], pantry: [{ id: 'p', name: 'Milk', status: 'in_stock', category: 'dairy' }] });
  try {
    fTap(r, 'shopping-filter-open');
    assert.deepEqual(r.root.findAll(n => n.props.accessibilityRole === 'radio' && n.props.testID.startsWith('shopping-filter')).map(n => n.props.testID), ['shopping-filter-all', 'shopping-filter-dairy', 'shopping-filter-bakery']);
  } finally { act(() => r.unmount()); }
});

test('a category filters both sections', () => {
  const r = render({ items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery'),
    withCategory('d1', 'dairy', { is_checked: true, completed_at: 'x' }), withCategory('d2', 'bakery', { is_checked: true, completed_at: 'y' })] });
  try {
    assert.deepEqual(shownIds(r), [['o1', 'o2'], ['d2', 'd1']]);
    pick(r, 'dairy');
    assert.equal(current(r), 'dairy');
    assert.deepEqual(shownIds(r), [['o1'], ['d1']]);
    pick(r, 'all');
    assert.deepEqual(shownIds(r), [['o1', 'o2'], ['d2', 'd1']]);
  } finally { act(() => r.unmount()); }
});

test('ticking off under a filter keeps the entry visible in Completed', () => {
  const state = { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] };
  const r = render(state);
  try {
    pick(r, 'dairy');
    assert.deepEqual(shownIds(r), [['o1']]);
    update(r, state, { items: [withCategory('o1', 'dairy', { is_checked: true, completed_at: 'x' }), withCategory('o2', 'bakery')] });
    assert.equal(current(r), 'dairy');
    assert.deepEqual(r.root.findByType('SectionList').props.sections.map(s => [s.key, s.data.map(i => i.id)]), [['completed', ['o1']]]);
  } finally { act(() => r.unmount()); }
});

test('a category that is no longer present resets the filter to All, and stays reset', () => {
  const state = { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] };
  const r = render(state);
  try {
    pick(r, 'dairy');
    update(r, state, { items: [withCategory('o2', 'bakery'), withCategory('o3', 'frozen')] });
    assert.equal(current(r), 'all');
    assert.deepEqual(shownIds(r), [['o2', 'o3']]);
    update(r, state, { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] });
    assert.equal(current(r), 'all');
  } finally { act(() => r.unmount()); }
});

test('a free add under a category filter is stored with that category, and unfiltered it stays plain', async () => {
  const calls = [];
  const state = { householdId: 'h', items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')], addItem: async arg => { calls.push(arg); return row('n'); } };
  const r = render(state);
  try {
    const input = () => r.root.findByType('Input');
    act(() => input().props.onChangeText('Milk'));
    await act(async () => { r.root.findByProps({ testID: 'shopping-add-submit' }).props.onPress(); });
    pick(r, 'dairy');
    act(() => input().props.onChangeText('Cheese'));
    await act(async () => { r.root.findByProps({ testID: 'shopping-add-submit' }).props.onPress(); });
    assert.deepEqual(calls, [{ name: 'Milk' }, { name: 'Cheese', category: 'dairy' }]);
  } finally { act(() => r.unmount()); }
});

test('each filter change announces the visible count once', () => {
  const announced = [];
  const state = { items: [withCategory('o1', 'dairy'), withCategory('o2', 'dairy'), withCategory('o3', 'bakery')] };
  const r = render(state, announced);
  try {
    assert.deepEqual(announced, []);
    pick(r, 'dairy');
    assert.deepEqual(announced, ['2 pantry_search_results_many']);
    pick(r, 'dairy');
    update(r, state, { refreshing: true });
    assert.equal(announced.length, 1);
    pick(r, 'bakery');
    assert.deepEqual(announced.slice(1), ['pantry_search_results_one']);
  } finally { act(() => r.unmount()); }
});

test('emptying the list under a filter announces nothing', () => {
  const announced = [];
  const state = { items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] };
  const r = render(state, announced);
  try {
    pick(r, 'dairy');
    assert.equal(announced.length, 1);
    update(r, state, { items: [] });
    assert.equal(has(r, 'shopping-filter-open'), false);
    assert.equal(announced.length, 1);
  } finally { act(() => r.unmount()); }
});

test('a household change resets the filter to All', () => {
  const state = { householdId: 'h1', items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')] };
  const r = render(state);
  try {
    pick(r, 'dairy');
    assert.equal(current(r), 'dairy');
    update(r, state, { householdId: 'h2' });
    assert.equal(current(r), 'all');
    assert.deepEqual(shownIds(r), [['o1', 'o2']]);
  } finally { act(() => r.unmount()); }
});

// ---- Finish the trip from the In Stock result (KAN-176 / UX-39) ----
const headerLabels = (r) => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } }))
  .root.findAllByType('Button').map(b => b.props.testID);
const clearAction = alerts => alerts.at(-1)[2].find(a => a.text === 'shopping_clear_completed');

test('a clean mark run offers Clear completed next to Done and clears exactly the completed entries shown at the run start (KAN-176)', async () => {
  const cleared = [];
  const state = { ...markable, clearCompleted: async ids => { cleared.push(ids); } };
  const { r, alerts, confirm } = mark({ ...state,
    setItemStatus: async id => { state.items = [...state.items, linkedDone('late', 'p9')]; return inStock(id, id); } });
  try {
    await confirm();
    const actions = alerts.at(-1)[2];
    assert.deepEqual(actions.map(a => a.text), ['common_done', 'shopping_clear_completed']);
    assert.equal(actions[1].style, undefined);
    await act(async () => { actions[1].onPress(); });
    assert.deepEqual(cleared, [['c1', 'c2']], 'the entry completed during the run stays');
    assert.equal(alerts.length, 2, 'no second confirmation');
  } finally { act(() => r.unmount()); }
});

test('the result dialog Clear completed reports a failed clear through the bulk error (KAN-176)', async () => {
  const { r, alerts, confirm } = mark({ ...markable, clearCompleted: async () => { throw Object.assign(new Error('x'), { code: 'PF' }); } });
  try {
    await confirm();
    await act(async () => { clearAction(alerts).onPress(); });
    assert.equal(bulkError(r), 'err_shopping_clear_completed');
  } finally { act(() => r.unmount()); }
});

test('a mark run with a failed item offers only Done (KAN-176)', async () => {
  const { r, alerts, confirm } = mark({ ...markable, setItemStatus: async id => { if (id === 'p2') throw Object.assign(new Error('no'), { code: '42501' }); return inStock(id, id); } });
  try {
    await confirm();
    assert.deepEqual(alerts.at(-1)[2].map(a => a.text), ['common_done']);
  } finally { act(() => r.unmount()); }
});

test('a mark run that ended early offers only Done (KAN-176)', async () => {
  const { r, alerts, confirm } = mark({ ...markable, setItemStatus: async () => { throw new Error('x'); } });
  try {
    await confirm();
    assert.deepEqual(alerts.at(-1)[2].map(a => a.text), ['common_done']);
  } finally { act(() => r.unmount()); }
});

test('the Completed header order is Mark In Stock, Put all back, Clear completed (KAN-176)', () => {
  const r = render({ householdId: 'h', ...markable });
  try {
    assert.deepEqual(headerLabels(r), ['shopping-mark-in-stock', 'shopping-reopen-completed', 'shopping-clear-completed']);
  } finally { act(() => r.unmount()); }
  const noMark = render({ householdId: 'h', items: [done('d', '2026-01-02')] });
  try {
    assert.deepEqual(headerLabels(noMark), ['shopping-reopen-completed', 'shopping-clear-completed']);
  } finally { act(() => noMark.unmount()); }
});

test('with a category filter active the bulk buttons are hidden, the completed entries stay, and All shows them again (KAN-179)', () => {
  const state = { householdId: 'h', pantry: [{ ...stock('p1', 'Milk'), category: 'dairy' }], items: [withCategory('o1', 'dairy'), withCategory('o2', 'bakery'),
    withCategory('d1', 'dairy', { is_checked: true, completed_at: 'x', pantry_item_id: 'p1' })] };
  const r = render(state);
  try {
    assert.deepEqual(headerLabels(r), ['shopping-mark-in-stock', 'shopping-reopen-completed', 'shopping-clear-completed']);
    pick(r, 'dairy');
    assert.deepEqual(headerLabels(r), []);
    assert.deepEqual(r.root.findByType('SectionList').props.sections.map(s => [s.key, s.data.map(i => i.id)]), [['open', ['o1']], ['completed', ['d1']]]);
    const header = mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed', title: 'T' } }));
    assert.equal(header.root.findAllByProps({ testID: 'shopping-section-completed' }).length > 0, true, 'the heading stays');
    pick(r, 'all');
    assert.deepEqual(headerLabels(r), ['shopping-mark-in-stock', 'shopping-reopen-completed', 'shopping-clear-completed']);
  } finally { act(() => r.unmount()); }
});

// ---- Back closes the bulk dialogs (KAN-204) ----
test('clear, restock and mark dialogs are cancelable and dismissing them writes nothing', async () => {
  const writes = [];
  const record = name => async (...args) => { writes.push([name, ...args]); return row('n'); };
  const dismiss = alert => { assert.equal(alert[3]?.cancelable, true, String(alert[0])); act(() => alert[3].onDismiss?.()); };

  const clear = bulk({ items: [done('d', '2026-01-02')], clearCompleted: record('clear') });
  try { press(clear.buttons().clear[0]); dismiss(clear.alerts.at(-1)); } finally { act(() => clear.r.unmount()); }

  const restocking = restock({ pantry: [stock('p1', 'Milk')], addItem: record('add'), reopenItem: record('reopen') });
  try {
    act(() => restocking.button()[0].props.onPress());
    dismiss(restocking.alerts.at(-1));
    await restocking.confirm();
    assert.equal(restocking.alerts.at(-1)[0], 'shopping_restock_result_title');
    dismiss(restocking.alerts.at(-1));
  } finally { act(() => restocking.r.unmount()); }
  writes.length = 0;

  const marking = mark({ ...markable, setItemStatus: async id => { writes.push(['mark', id]); return inStock(id, id); }, clearCompleted: record('clear') });
  try {
    press(marking.button()[0]);
    dismiss(marking.alerts.at(-1));
    assert.deepEqual(writes, [], 'dismissing the questions writes nothing');
    await marking.confirm();
    assert.equal(marking.alerts.at(-1)[0], 'shopping_mark_in_stock_result_title');
    writes.length = 0;
    dismiss(marking.alerts.at(-1));
    assert.deepEqual(writes, [], 'Back on the result is Done: it clears nothing');
  } finally { act(() => marking.r.unmount()); }
});

// KAN-202 (UX-55): the field clears on submit; one add at a time; an Enter during an add is held and sent after it succeeds.
test('submit clears the field before the save answers', () => {
  const d = deferred();
  const { renderer, input, submit } = renderAdd({ addItem: () => d.promise });
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => { submit().props.onPress(); });
    assert.equal(input().props.value, '');
  } finally { act(() => renderer.unmount()); }
});

test('typing and Enter during a pending save sends the second name after the first succeeds, never "breadeggs"', async () => {
  const first = deferred(); const calls = [];
  const { renderer, input } = renderAdd({ addItem: arg => { calls.push(arg); return calls.length === 1 ? first.promise : Promise.resolve(row('e')); } });
  try {
    act(() => input().props.onChangeText('bread'));
    act(() => { input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('eggs'));
    act(() => { input().props.onSubmitEditing(); });
    assert.deepEqual(calls, [{ name: 'bread' }], 'one save at a time');
    await act(async () => { first.resolve(row('b')); await first.promise; });
    assert.deepEqual(calls, [{ name: 'bread' }, { name: 'eggs' }]);
    assert.equal(input().props.value, '');
  } finally { act(() => renderer.unmount()); }
});

test('a queued add keeps the category active at its Enter, not at the send', async () => {
  const first = deferred(); const calls = [];
  const items = [withCategory('o1', 'dairy'), withCategory('o2', 'bakery')];
  const r = render({ householdId: 'h', items, addItem: arg => { calls.push(arg); return calls.length === 1 ? first.promise : Promise.resolve(row('e')); } });
  try {
    const input = () => r.root.findByType('Input');
    act(() => input().props.onChangeText('bread'));
    act(() => { input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('eggs'));
    act(() => { input().props.onSubmitEditing(); });
    pick(r, 'dairy');
    act(() => input().props.onChangeText('milk'));
    act(() => { input().props.onSubmitEditing(); });
    pick(r, 'bakery');
    await act(async () => { first.resolve(row('b')); await first.promise; });
    assert.deepEqual(calls, [{ name: 'bread' }, { name: 'eggs' }, { name: 'milk', category: 'dairy' }]);
  } finally { act(() => r.unmount()); }
});

test('a failed save with an empty field puts the name back', async () => {
  const d = deferred();
  const { renderer, input, submit } = renderAdd({ addItem: () => d.promise });
  try {
    act(() => input().props.onChangeText(' Milk '));
    act(() => { submit().props.onPress(); });
    await act(async () => { d.reject(duplicate()); await d.promise.catch(() => {}); });
    assert.equal(input().props.value, ' Milk ');
    assert.equal(input().props.error, 'err_duplicate_shopping_item');
  } finally { act(() => renderer.unmount()); }
});

test('a blank Enter during a pending save shows no error and sends nothing', async () => {
  const d = deferred(); const calls = [];
  const { renderer, input } = renderAdd({ addItem: arg => { calls.push(arg); return d.promise; } });
  try {
    act(() => input().props.onChangeText('Milk'));
    act(() => { input().props.onSubmitEditing(); });
    act(() => { input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('  '));
    act(() => { input().props.onSubmitEditing(); });
    assert.equal(input().props.error, null);
    await act(async () => { d.resolve(row('m')); await d.promise; });
    assert.equal(calls.length, 1);
    assert.equal(input().props.error, null);
  } finally { act(() => renderer.unmount()); }
});

test('a queued Enter is not sent after the screen unmounted', async () => {
  const d = deferred(); const calls = [];
  const { renderer, input } = renderAdd({ addItem: arg => { calls.push(arg); return d.promise; } });
  act(() => input().props.onChangeText('Milk'));
  act(() => { input().props.onSubmitEditing(); });
  act(() => input().props.onChangeText('Eggs'));
  act(() => { input().props.onSubmitEditing(); });
  act(() => renderer.unmount());
  await act(async () => { d.resolve(row('m')); await d.promise; });
  assert.equal(calls.length, 1);
});

// KAN-202 fix round 1: a held Enter moves its text out of the field, so typing on never merges with it.
test('a held Enter clears the field; typing a third name never merges, and the held name is sent on success', async () => {
  const first = deferred(); const calls = [];
  const { renderer, input } = renderAdd({ addItem: arg => { calls.push(arg); return calls.length === 1 ? first.promise : Promise.resolve(row('x')); } });
  try {
    act(() => input().props.onChangeText('bread'));
    act(() => { input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('eggs'));
    act(() => { input().props.onSubmitEditing(); });
    assert.equal(input().props.value, '');
    act(() => input().props.onChangeText('milk'));
    await act(async () => { first.resolve(row('b')); await first.promise; });
    assert.deepEqual(calls, [{ name: 'bread' }, { name: 'eggs' }]);
    assert.equal(input().props.value, 'milk');
  } finally { act(() => renderer.unmount()); }
});


// KAN-202 fix round 2: held names form a FIFO queue; a failure stops it and nothing typed is lost silently.
test('three Enters during one pending save leave the field empty each time, and all three are sent in order on success', async () => {
  const first = deferred(); const calls = [];
  const { renderer, input } = renderAdd({ addItem: arg => { calls.push(arg.name); return calls.length === 1 ? first.promise : Promise.resolve(row('x')); } });
  try {
    act(() => input().props.onChangeText('bread'));
    act(() => { input().props.onSubmitEditing(); });
    for (const n of ['eggs', 'milk', 'rice']) {
      act(() => input().props.onChangeText(n));
      act(() => { input().props.onSubmitEditing(); });
      assert.equal(input().props.value, '');
    }
    act(() => input().props.onChangeText('tea'));
    await act(async () => { first.resolve(row('b')); await first.promise; });
    assert.deepEqual(calls, ['bread', 'eggs', 'milk', 'rice']);
    assert.equal(input().props.value, 'tea');
  } finally { act(() => renderer.unmount()); }
});

const failWithTwoQueued = async typed => {
  const d = deferred(); const calls = [];
  const h = renderAdd({ addItem: arg => { calls.push(arg.name); return d.promise; } });
  for (const n of ['bread', 'eggs', 'milk']) {
    act(() => h.input().props.onChangeText(n));
    act(() => { h.input().props.onSubmitEditing(); });
  }
  if (typed) act(() => h.input().props.onChangeText(typed));
  await act(async () => { d.reject(duplicate()); await d.promise.catch(() => {}); });
  return { ...h, calls };
};

test('a failure with two queued names lists the failed and both unsent names, and an empty field gets the failed name back', async () => {
  const { renderer, input, calls } = await failWithTwoQueued(null);
  try {
    assert.equal(input().props.error, 'bread, eggs, milk: err_duplicate_shopping_item');
    assert.equal(input().props.value, 'bread');
    assert.deepEqual(calls, ['bread']);
  } finally { act(() => renderer.unmount()); }
});

test('a failure with two queued names leaves a field the user is typing in unchanged', async () => {
  const { renderer, input } = await failWithTwoQueued('rice');
  try {
    assert.equal(input().props.error, 'bread, eggs, milk: err_duplicate_shopping_item');
    assert.equal(input().props.value, 'rice');
  } finally { act(() => renderer.unmount()); }
});

test('a queued save that fails after an earlier queued save succeeded stops there and names it and the rest', async () => {
  const calls = []; const gate = deferred(); let n = 0;
  const { renderer, input } = renderAdd({ addItem: async arg => { calls.push(arg.name); if (n++ === 0) await gate.promise; if (arg.name === 'eggs') throw duplicate(); return row('x'); } });
  try {
    for (const name of ['bread', 'eggs', 'milk', 'rice']) {
      act(() => input().props.onChangeText(name));
      act(() => { input().props.onSubmitEditing(); });
    }
    await act(async () => { gate.resolve(); await gate.promise; });
    assert.deepEqual(calls, ['bread', 'eggs']);
    assert.equal(input().props.error, 'eggs, milk, rice: err_duplicate_shopping_item');
    assert.equal(input().props.value, 'eggs');
  } finally { act(() => renderer.unmount()); }
});

// ---- Ticked rows hold still before they move to Completed (KAN-203) ----
const TICKED_AT = '2026-01-02T10:00:00+00:00';
// completeItem writes the tick into the mutable state, as the provider's refresh would.
function settlingState(extra = {}) {
  const state = { items: [row('a'), row('b'), row('c')], pantry: [], householdId: 'h',
    completeItem: async id => { state.items = state.items.map(i => i.id === id ? { ...i, is_checked: true, completed_at: TICKED_AT } : i); }, ...extra };
  return state;
}
// An empty Completed section is not listed, so pad to [open, completed].
const shownTwo = r => { const [open, done = []] = shownIds(r); return [open, done]; };
const sectionItem = (r, id) => r.root.findByType('SectionList').props.sections.flatMap(s => s.data).find(i => i.id === id);
const tickRow = async (r, id) => { await act(async () => { r.root.findByType('SectionList').props.renderItem({ item: sectionItem(r, id) }).props.onToggle(); }); };
const tickFor = ms => act(() => mock.timers.tick(ms));

test('a ticked row stays in Open, ticked, until 1.5 s after the last tick (KAN-203)', async () => {
  const state = settlingState();
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []]);
    assert.equal(sectionItem(r, 'a').is_checked, true);
    tickFor(1499);
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []]);
    tickFor(1);
    assert.deepEqual(shownTwo(r), [['b', 'c'], ['a']]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('a second tick within 1.5 s restarts the wait; both move together (KAN-203)', async () => {
  const state = settlingState();
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    tickFor(1000);
    await tickRow(r, 'b');
    tickFor(1000);
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []], 'the first tick alone would have settled by now');
    tickFor(500);
    assert.deepEqual(shownTwo(r), [['c'], ['b', 'a']]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('the wait does not run while a tick write is still pending (KAN-203)', async () => {
  const d = deferred();
  const state = settlingState({ completeItem: id => { if (id === 'b') return d.promise; state.items = state.items.map(i => i.id === id ? { ...i, is_checked: true, completed_at: TICKED_AT } : i); return Promise.resolve(); } });
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    act(() => { r.root.findByType('SectionList').props.renderItem({ item: sectionItem(r, 'b') }).props.onToggle(); });
    tickFor(5000);
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []], 'nothing moves while b is pending');
    await act(async () => { state.items = state.items.map(i => i.id === 'b' ? { ...i, is_checked: true, completed_at: TICKED_AT } : i); d.resolve(); await d.promise; });
    tickFor(1500);
    assert.deepEqual(shownTwo(r), [['c'], ['b', 'a']]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

// A focus stub that can lose focus: the real hook runs its cleanup on blur.
function renderBlurrable(state) {
  const listeners = [];
  const alerts = [];
  const shared = makeShared([], [], alerts);
  const useFocusStub = callback => {
    const [on, setOn] = React.useState(true);
    React.useEffect(() => { listeners.push(setOn); return () => { listeners.splice(listeners.indexOf(setOn), 1); }; }, []);
    React.useEffect(() => (on ? callback() : undefined), [callback, on]);
  };
  const { default: Screen } = load('app/(tabs)/shopping.tsx', { ...shared, 'expo-router': { useRouter: () => ({ push() {} }), useFocusEffect: useFocusStub },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ items: state.pantry ?? [], loading: false, error: null, refresh: () => {}, retry: () => {}, setItemStatus: state.setItemStatus }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, retry: () => {}, refresh: () => {}, refreshing: false, refreshError: null, ...state }) } });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  return { r: renderer, alerts, blur: () => act(() => listeners.slice().forEach(set => set(false))) };
}

test('a bulk action, a filter change and a blur move settling rows at once (KAN-203)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    // Blur.
    const blurState = settlingState();
    const b = renderBlurrable(blurState);
    try {
      await tickRow(b.r, 'a');
      assert.deepEqual(shownTwo(b.r), [['a', 'b', 'c'], []]);
      b.blur();
      assert.deepEqual(shownTwo(b.r), [['b', 'c'], ['a']]);
    } finally { act(() => b.r.unmount()); }
    // Filter change.
    const filterState = settlingState({ items: [withCategory('a', 'dairy'), withCategory('b', 'bakery'), withCategory('c', 'dairy')] });
    const f = render(filterState);
    try {
      await tickRow(f, 'a');
      assert.deepEqual(shownTwo(f), [['a', 'b', 'c'], []]);
      pick(f, 'bakery');
      pick(f, 'all');
      assert.deepEqual(shownTwo(f), [['b', 'c'], ['a']]);
    } finally { act(() => f.unmount()); }
    // A bulk action: the restock run starts.
    const bulkState = settlingState({ pantry: [stock('p9', 'Rice')], addItem: async () => row('n'), reopenItem: async () => {} });
    const alerts = [];
    const k = render(bulkState, [], alerts);
    try {
      await tickRow(k, 'a');
      assert.deepEqual(shownTwo(k), [['a', 'b', 'c'], []]);
      const button = k.root.findAllByProps({ testID: 'shopping-add-from-pantry' }).filter(n => n.type === 'Button')[0];
      act(() => button.props.onPress());
      await act(async () => { alerts.at(-1)[2][1].onPress(); });
      assert.deepEqual(shownTwo(k).map(ids => ids.filter(id => ['a', 'b', 'c'].includes(id))), [['b', 'c'], ['a']]);
    } finally { act(() => k.unmount()); }
  } finally { mock.timers.reset(); }
});

test('a failed tick leaves the row open and unticked (KAN-203)', async () => {
  const state = settlingState({ completeItem: async id => {
    if (id === 'a') throw new Error('offline');
    state.items = state.items.map(i => i.id === id ? { ...i, is_checked: true, completed_at: TICKED_AT } : i);
  } });
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    assert.equal(sectionItem(r, 'a').is_checked, false);
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []]);
    await tickRow(r, 'b');
    tickFor(1500);
    assert.deepEqual(shownTwo(r), [['a', 'c'], ['b']]);
    assert.equal(sectionItem(r, 'a').is_checked, false);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('unticking leaves the settling set alone: the unticked row is simply open (KAN-203)', async () => {
  const state = settlingState({ items: [row('a'), done('z', TICKED_AT)], reopenItem: async id => { state.items = state.items.map(i => i.id === id ? { ...i, is_checked: false, completed_at: null } : i); } });
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    assert.deepEqual(shownTwo(r), [['a'], ['z']]);
    await tickRow(r, 'z');
    assert.deepEqual(shownTwo(r), [['a', 'z'], []]);
    tickFor(5000);
    assert.deepEqual(shownTwo(r), [['a', 'z'], []]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('unmount clears the settle timer (KAN-203)', async () => {
  const live = new Set();
  let realSet; let realClear;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    // Wrap the mocked timers to see which settle timers are still pending.
    realSet = globalThis.setTimeout; realClear = globalThis.clearTimeout;
    globalThis.setTimeout = (fn, ms, ...rest) => { const h = realSet(fn, ms, ...rest); if (ms === 1500) live.add(h); return h; };
    globalThis.clearTimeout = h => { live.delete(h); return realClear(h); };
    const r = render(settlingState());
    await tickRow(r, 'a');
    assert.equal(live.size, 1, 'a settle timer runs');
    act(() => r.unmount());
    assert.equal(live.size, 0, 'unmounting cleared it');
  } finally { if (realSet) { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; } mock.timers.reset(); }
});

test('ticking a Low item shows no Add low and out button until its pantry item changes (KAN-203)', async () => {
  const milk = row('m', { pantry_item_id: 'p1', name: 'Milk' });
  const state = settlingState({ items: [milk], pantry: [stock('p1', 'Milk', 'low', { updated_at: '2026-01-01T00:00:00+00:00' })] });
  const r = render(state);
  const button = () => r.root.findAllByProps({ testID: 'shopping-add-from-pantry' }).filter(n => n.type === 'Button');
  try {
    assert.equal(button().length, 0, 'open entry: nothing to offer');
    await tickRow(r, 'm');
    assert.equal(button().length, 0, 'just ticked: no offer');
    update(r, state, { pantry: [stock('p1', 'Milk', 'low', { updated_at: '2026-01-03T00:00:00+00:00' })] });
    assert.equal(button().length, 1, 'changed after the tick: offered again');
  } finally { act(() => r.unmount()); }
});

test('unticking a settling row while the reopen is pending never moves it to Completed and back (KAN-203)', async () => {
  const d = deferred();
  const state = settlingState({ reopenItem: id => d.promise.then(() => { state.items = state.items.map(i => i.id === id ? { ...i, is_checked: false, completed_at: null } : i); }) });
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    await tickRow(r, 'b');
    act(() => { r.root.findByType('SectionList').props.renderItem({ item: sectionItem(r, 'a') }).props.onToggle(); });
    tickFor(1500);
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []], 'the wait holds while the reopen runs: nothing moves');
    await act(async () => { d.resolve(); await d.promise; });
    assert.deepEqual(shownTwo(r), [['a', 'b', 'c'], []], 'a is open again, b waits for its own 1.5 s');
    tickFor(1500);
    assert.deepEqual(shownTwo(r), [['a', 'c'], ['b']]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

// KAN-203: every bulk run flushes the settling rows first, not only the restock run.
test('Put all back, Clear completed and Mark In Stock move settling rows at once (KAN-203)', async () => {
  const settled = r => shownTwo(r).map(ids => ids.filter(id => ['a', 'b'].includes(id)));
  const completedButton = (r, testID) => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } }))
    .root.findAllByProps({ testID }).filter(n => n.type === 'Button')[0];
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    // Put all back (runs without asking).
    const back = settlingState({ items: [row('a'), row('b'), done('z', TICKED_AT)], reopenCompleted: async () => {} });
    const k = render(back);
    try {
      await tickRow(k, 'a');
      assert.deepEqual(settled(k), [['a', 'b'], []]);
      const putBack = completedButton(k, 'shopping-reopen-completed');
      await act(async () => { putBack.props.onPress(); });
      assert.deepEqual(settled(k), [['b'], ['a']], 'a moved to Completed before the bulk run');
    } finally { act(() => k.unmount()); }
    // Clear completed (asks, then runs).
    const alerts = [];
    const clear = settlingState({ items: [row('a'), row('b'), done('z', TICKED_AT)], clearCompleted: async () => {} });
    const c = render(clear, [], alerts);
    try {
      await tickRow(c, 'a');
      assert.deepEqual(settled(c), [['a', 'b'], []]);
      const clearButton = completedButton(c, 'shopping-clear-completed');
      act(() => clearButton.props.onPress());
      await act(async () => { alerts.at(-1)[2][1].onPress(); });
      assert.deepEqual(settled(c), [['b'], ['a']]);
    } finally { act(() => c.unmount()); }
    // Mark In Stock (asks, then runs).
    const markAlerts = [];
    const markState = settlingState({ items: [row('a'), row('b'), linkedDone('c1', 'p1')], pantry: [stock('p1', 'Milk', 'low')], householdId: 'h',
      setItemStatus: async id => inStock(id, id) });
    const m = render(markState, [], markAlerts);
    try {
      await tickRow(m, 'a');
      assert.deepEqual(settled(m), [['a', 'b'], []]);
      const markButton = completedButton(m, 'shopping-mark-in-stock');
      act(() => markButton.props.onPress());
      await act(async () => { markAlerts.at(-1)[2][1].onPress(); });
      assert.deepEqual(settled(m), [['b'], ['a']]);
    } finally { act(() => m.unmount()); }
  } finally { mock.timers.reset(); }
});

// Saves `name`, runs `beforeFailure` while that save is pending, then fails it as a duplicate.
const failAsDuplicate = async (name, beforeFailure) => {
  const d = deferred();
  const screen = renderAdd({ addItem: () => d.promise });
  act(() => screen.input().props.onChangeText(name));
  act(() => { screen.submit().props.onPress(); });
  beforeFailure?.(screen);
  await act(async () => { d.reject(duplicate()); await d.promise.catch(() => {}); });
  return screen;
};

// UX-55 (usability 2026-12-05): a restored failed name is selected, so the next keystroke replaces it.
test('a failed save with nothing typed since restores the name selected in the same render', async () => {
  const { renderer, input } = await failAsDuplicate('Bread', saving => assert.equal(saving.input().props.selection, undefined));
  try {
    assert.equal(input().props.value, 'Bread');
    assert.deepEqual(input().props.selection, { start: 0, end: 5 });
    act(() => input().props.onChangeText('Jam'));
    assert.equal(input().props.value, 'Jam');
    assert.equal(input().props.selection, undefined);
  } finally { act(() => renderer.unmount()); }
});

// On Android the restored text reaches the field one native update before its selection: keystrokes in
// that gap arrive as "<restored><typed>" (CI "RiceSalt").
test('keystrokes that land before the native selection still replace the restored name', async () => {
  const { renderer, input } = await failAsDuplicate('Bread');
  try {
    act(() => input().props.onChangeText('BreadJ'));
    assert.equal(input().props.value, 'J');
    act(() => input().props.onChangeText('BreadJa'));
    assert.equal(input().props.value, 'Ja');
    act(() => input().props.onChangeText('Jam'));
    assert.equal(input().props.value, 'Jam');
    act(() => input().props.onChangeText('Bread'));
    act(() => input().props.onChangeText('Bread rolls'));
    assert.equal(input().props.value, 'Bread rolls');
  } finally { act(() => renderer.unmount()); }
});

test('once the field reports the restored name selected, text that starts with it is kept (a paste)', async () => {
  const { renderer, input } = await failAsDuplicate('Rice');
  try {
    act(() => { input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 0 } } }); });
    act(() => { input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 4 } } }); });
    act(() => input().props.onChangeText('Rice pudding'));
    assert.equal(input().props.value, 'Rice pudding');
  } finally { act(() => renderer.unmount()); }
});

test('sending the restored name again ends it, and a held Enter during that save empties the field', async () => {
  const gate = deferred();
  let calls = 0;
  const { renderer, input } = renderAdd({ addItem: async () => { if (calls++ === 0) throw duplicate(); await gate.promise; } });
  try {
    act(() => input().props.onChangeText('Bread'));
    await act(async () => { input().props.onSubmitEditing(); });
    assert.equal(input().props.value, 'Bread');
    // Sent again (pending), then a held Enter while that save runs: the field empties both times.
    act(() => { input().props.onSubmitEditing(); });
    act(() => input().props.onChangeText('Bread'));
    act(() => { input().props.onSubmitEditing(); });
    assert.equal(input().props.value, '');
    act(() => input().props.onChangeText('Bread rolls'));
    assert.equal(input().props.value, 'Bread rolls');
    await act(async () => { gate.resolve(); await gate.promise; });
  } finally { act(() => renderer.unmount()); }
});

test('a tap into the restored name lets the next keystrokes add to it', async () => {
  const { renderer, input } = await failAsDuplicate('Bread');
  try {
    act(() => { input().props.onPressIn(); });
    act(() => input().props.onChangeText('Bread rolls'));
    assert.equal(input().props.value, 'Bread rolls');
  } finally { act(() => renderer.unmount()); }
});

test('a failure with unsent queued names and an empty field selects the restored failed name', async () => {
  const gate = deferred();
  const { renderer, input } = renderAdd({ addItem: async () => { await gate.promise; throw duplicate(); } });
  try {
    for (const name of ['bread', 'eggs', 'milk']) {
      act(() => input().props.onChangeText(name));
      act(() => { input().props.onSubmitEditing(); });
    }
    await act(async () => { gate.resolve(); await gate.promise; });
    assert.equal(input().props.value, 'bread');
    assert.deepEqual(input().props.selection, { start: 0, end: 5 });
    act(() => { input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 5 } } }); });
    assert.equal(input().props.value, 'bread');
    assert.equal(input().props.selection, undefined);
  } finally { act(() => renderer.unmount()); }
});

test('a failure after typing on restores nothing and selects nothing', async () => {
  const { renderer, input } = await failAsDuplicate('Bread', saving => act(() => saving.input().props.onChangeText('Jam')));
  try {
    assert.equal(input().props.value, 'Jam');
    assert.equal(input().props.selection, undefined);
  } finally { act(() => renderer.unmount()); }
});

// The shopping field has no validation error of its own: a blank submit goes to addItem like any name.
test('a successful save selects nothing', async () => {
  const { renderer, input, submit } = renderAdd({ addItem: async () => row('b') });
  try {
    act(() => input().props.onChangeText('Bread'));
    await act(async () => { submit().props.onPress(); });
    assert.equal(input().props.value, '');
    assert.equal(input().props.selection, undefined);
  } finally { act(() => renderer.unmount()); }
});

// ---- KAN-319: List / Tiles view ----
const pickView = (r, view) => act(() => r.root.findByProps({ testID: `shopping-view-${view}` }).props.onPress());
const hasSwitch = r => r.root.findAllByProps({ testID: 'shopping-view-switch' }).length > 0;
// Tiles mode: each section holds one group; the group renders one tile per entry.
const groupsOf = r => r.root.findByType('SectionList').props.sections.map(s => ({ key: s.key, ids: s.data.flatMap(g => g.items.map(i => i.id)), data: s.data }));
const tileIds = r => groupsOf(r).map(g => g.ids);
const tileFor = (r, id) => {
  const list = r.root.findByType('SectionList').props;
  const group = list.sections.flatMap(s => s.data).find(g => g.items?.some(i => i.id === id));
  return mount(list.renderItem({ item: group })).root.findByProps({ testID: `shopping-tile-${id}` });
};
const tapTile = async (r, id) => { const tile = tileFor(r, id); await act(async () => { tile.props.onPress(); }); };

test('the view switch is hidden on the empty list and shown with entries (KAN-319)', () => {
  const empty = render({});
  try { assert.equal(hasSwitch(empty), false); } finally { act(() => empty.unmount()); }
  const full = render({ items: [row('a')] });
  try {
    assert.equal(hasSwitch(full), true);
    assert.equal(full.root.findByType('SectionList').props.sections[0].data[0].id, 'a', 'List is the default');
  } finally { act(() => full.unmount()); }
});

test('the switch stays when the active filter shows no entry (KAN-319)', () => {
  const state = { items: [withCategory('a', 'dairy'), withCategory('b', 'bakery')] };
  const r = render(state);
  try {
    const sheet = r.root.findAll(n => typeof n.props.onCategoryChange === 'function')[0];
    act(() => sheet.props.onCategoryChange('dairy'));
    update(r, state, { items: [withCategory('b', 'bakery'), withCategory('c', 'bakery')] });
    assert.equal(hasSwitch(r), true);
  } finally { act(() => r.unmount()); }
});

const twoCategories = () => [withCategory('a', 'dairy'), withCategory('b', 'bakery')];
const switchInFilterRow = r => host(r, 'shopping-filter-row').findAllByProps({ testID: 'shopping-view-switch' }).length > 0;

test('switch shares the Filters row below font scale 1.3 (KAN-319)', () => {
  for (const fontScale of [1, 1.29]) {
    const r = render({ fontScale, items: twoCategories() });
    try {
      assert.equal(switchInFilterRow(r), true, `at ${fontScale}`);
      assert.equal(host(r, 'shopping-filter-row').findAllByProps({ testID: 'shopping-filter-open' }).length > 0, true);
      host(r, 'shopping-view-switch');
    } finally { act(() => r.unmount()); }
  }
});

test('switch takes its own row from font scale 1.3 (KAN-319)', () => {
  for (const fontScale of [1.3, 2]) {
    const r = render({ fontScale, items: twoCategories() });
    try {
      assert.equal(switchInFilterRow(r), false, `at ${fontScale}`);
      host(r, 'shopping-view-switch');
    } finally { act(() => r.unmount()); }
  }
});

test('without a Filters row the switch still renders (KAN-319)', () => {
  const r = render({ items: [withCategory('a', 'dairy')] });
  try {
    assert.equal(has(r, 'shopping-filter-row'), false);
    host(r, 'shopping-view-switch');
  } finally { act(() => r.unmount()); }
});

test('tiles and list show the same entries in the same order for All and for a category filter (KAN-319)', () => {
  const state = { items: [withCategory('a', 'dairy'), withCategory('b', 'bakery'), done('d1', '2026-01-02'), withCategory('c', 'dairy'), done('d2', '2026-01-03')] };
  const r = render(state);
  try {
    const listIds = shownIds(r);
    pickView(r, 'tiles');
    assert.deepEqual(r.root.findByType('SectionList').props.sections.map(s => s.key), ['open', 'completed']);
    assert.deepEqual(tileIds(r), listIds);
    assert.equal(r.root.findByType('SectionList').props.sections[0].data[0].id, 'tiles-open');
    const sheet = r.root.findAll(n => typeof n.props.onCategoryChange === 'function')[0];
    act(() => sheet.props.onCategoryChange('dairy'));
    const filteredTiles = tileIds(r);
    pickView(r, 'list');
    assert.deepEqual(shownIds(r), filteredTiles);
    assert.deepEqual(filteredTiles, [['a', 'c']]);
  } finally { act(() => r.unmount()); }
});

test('tiles: the group renders tiles in a wrapping row with its own testID (KAN-319)', () => {
  const r = render({ items: [row('a'), done('d', '2026-01-02')] });
  try {
    pickView(r, 'tiles');
    const list = r.root.findByType('SectionList').props;
    const open = mount(list.renderItem({ item: list.sections[0].data[0] }));
    const group = open.root.findByProps({ testID: 'shopping-tiles-open' });
    assert.equal(group.props.style.flexDirection, 'row');
    assert.equal(group.props.style.flexWrap, 'wrap');
    assert.ok(mount(list.renderItem({ item: list.sections[1].data[0] })).root.findByProps({ testID: 'shopping-tiles-completed' }));
    assert.equal(list.keyExtractor(list.sections[0].data[0]), 'tiles-open');
  } finally { act(() => r.unmount()); }
});

test('tile tap ticks and reopens through completeItem / reopenItem (KAN-319)', async () => {
  const calls = [];
  const state = settlingState({ items: [row('a'), done('z', TICKED_AT)], completeItem: async id => { calls.push(['complete', id]); }, reopenItem: async id => { calls.push(['reopen', id]); } });
  const r = render(state);
  try {
    pickView(r, 'tiles');
    await tapTile(r, 'a');
    await tapTile(r, 'z');
    assert.deepEqual(calls, [['complete', 'a'], ['reopen', 'z']]);
  } finally { act(() => r.unmount()); }
});

test('duplicate tile taps while pending send one write (KAN-319)', async () => {
  const d = deferred();
  let writes = 0;
  const state = settlingState({ completeItem: () => { writes += 1; return d.promise; } });
  const r = render(state);
  try {
    pickView(r, 'tiles');
    const tile = tileFor(r, 'a');
    act(() => { tile.props.onPress(); });
    act(() => { tile.props.onPress(); });
    assert.equal(writes, 1);
    assert.equal(tileFor(r, 'a').props.accessibilityState.disabled, true, 'the tile is pending');
    await act(async () => { d.resolve(); await d.promise; });
  } finally { act(() => r.unmount()); }
});

test('tiles: two quick ticks settle together, 1.5 s after the last write answers (KAN-319)', async () => {
  const state = settlingState();
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    pickView(r, 'tiles');
    await tapTile(r, 'a');
    tickFor(1000);
    await tapTile(r, 'b');
    tickFor(1000);
    assert.deepEqual(tileIds(r), [['a', 'b', 'c']], 'a would have settled alone by now');
    tickFor(500);
    assert.deepEqual(tileIds(r), [['c'], ['b', 'a']]);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('a switch during a pending tick keeps it pending in both views and does not restart settling (KAN-319)', async () => {
  const d = deferred();
  const state = settlingState({ completeItem: id => { if (id === 'b') return d.promise; state.items = state.items.map(i => i.id === id ? { ...i, is_checked: true, completed_at: TICKED_AT } : i); return Promise.resolve(); } });
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    await tickRow(r, 'a');
    tickFor(1000);
    act(() => { r.root.findByType('SectionList').props.renderItem({ item: sectionItem(r, 'b') }).props.onToggle(); });
    pickView(r, 'tiles');
    assert.equal(tileFor(r, 'b').props.accessibilityState.disabled, true, 'b stays pending in Tiles');
    pickView(r, 'list');
    assert.equal(r.root.findByType('SectionList').props.renderItem({ item: sectionItem(r, 'b') }).props.pending, true, 'b stays pending in List');
    await act(async () => { state.items = state.items.map(i => i.id === 'b' ? { ...i, is_checked: true, completed_at: TICKED_AT } : i); d.resolve(); await d.promise; });
    pickView(r, 'tiles');
    tickFor(1499);
    assert.deepEqual(tileIds(r), [['a', 'b', 'c']]);
    pickView(r, 'list');
    tickFor(1);
    assert.deepEqual(shownTwo(r), [['c'], ['b', 'a']], 'switching restarted nothing: the wait ran from the last answer');
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
});

test('switching keeps the filter, the add-field text and a visible error (KAN-319)', async () => {
  const shared = makeShared([], []);
  const state = { householdId: 'h', items: [withCategory('a', 'dairy'), withCategory('b', 'bakery')], completeItem: async () => { throw Object.assign(new Error('x'), { code: '42501' }); } };
  const { default: Screen } = load('app/(tabs)/shopping.tsx', { ...shared,
    '@/hooks/usePantryItems': { usePantryItems: () => ({ items: [], loading: false, error: null, refresh: () => {}, retry: () => {} }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, retry: () => {}, refresh: () => {}, refreshing: false, refreshError: null, ...state }) } });
  let r;
  act(() => { r = create(React.createElement(Screen)); });
  try {
    act(() => r.root.findByProps({ testID: 'shopping-add-input' }).props.onChangeText('Oat'));
    act(() => r.root.findAll(n => typeof n.props.onCategoryChange === 'function')[0].props.onCategoryChange('dairy'));
    await act(async () => { r.root.findByType('SectionList').props.renderItem({ item: r.root.findByType('SectionList').props.sections[0].data[0] }).props.onToggle(); });
    const error = () => r.root.findByProps({ testID: 'shopping-action-error' }).props.message;
    const before = error();
    assert.ok(before, 'a failed tick shows its error');
    pickView(r, 'tiles');
    assert.equal(r.root.findByProps({ testID: 'shopping-add-input' }).props.value, 'Oat');
    assert.deepEqual(tileIds(r), [['a']]);
    assert.equal(error(), before);
    pickView(r, 'list');
    assert.equal(r.root.findByProps({ testID: 'shopping-add-input' }).props.value, 'Oat');
    assert.deepEqual(shownIds(r), [['a']]);
    assert.equal(error(), before);
  } finally { act(() => r.unmount()); }
});

test('the Completed header and its bulk buttons render the same in tiles (KAN-319)', () => {
  const r = render({ items: [row('a'), done('d', '2026-01-02')] });
  try {
    const headerIds = () => {
      const list = r.root.findByType('SectionList').props;
      const header = mount(list.renderSectionHeader({ section: list.sections[1] }));
      return header.root.findAll(n => typeof n.props.testID === 'string').map(n => n.props.testID);
    };
    const inList = headerIds();
    pickView(r, 'tiles');
    assert.deepEqual(headerIds(), inList);
    assert.ok(inList.includes('shopping-section-completed-header'));
    assert.equal(r.root.findByType('SectionList').props.stickySectionHeadersEnabled, undefined);
  } finally { act(() => r.unmount()); }
});

// ---- KAN-319 F1: TalkBack focus follows a moved tile ----
// The tile element the group renders, without mounting it: a mounted tile with focusOnMount would clear the request.
const tileElement = (r, id) => {
  const list = r.root.findByType('SectionList').props;
  const group = list.sections.flatMap(s => s.data).find(g => g.items?.some(i => i.id === id));
  return React.Children.toArray(list.renderItem({ item: group }).props.children).find(el => el.props.item.id === id);
};
const asksFocus = (r, id) => tileElement(r, id).props.focusOnMount;
const sectionOf = (r, id) => groupsOf(r).find(g => g.ids.includes(id)).key;
const reopening = state => async id => { state.items = state.items.map(i => i.id === id ? { ...i, is_checked: false, completed_at: null } : i); };

// Runs `fn` on a Tiles screen with mocked timers.
async function onTiles(state, fn) {
  let r;
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    r = render(state);
    pickView(r, 'tiles');
    await fn(r);
  } finally { if (r) act(() => r.unmount()); mock.timers.reset(); }
}

test('a ticked tile asks for focus where it lands after settling (KAN-319 F1)', async () => {
  await onTiles(settlingState(), async r => {
    await tapTile(r, 'b');
    assert.equal(sectionOf(r, 'b'), 'open');
    assert.equal(asksFocus(r, 'b'), true);
    tickFor(1500);
    assert.equal(sectionOf(r, 'b'), 'completed');
    assert.equal(asksFocus(r, 'b'), true);
    assert.equal(asksFocus(r, 'a'), false);
    assert.equal(asksFocus(r, 'c'), false);
    act(() => tileElement(r, 'b').props.onFocused());
    assert.equal(asksFocus(r, 'b'), false);
  });
});

test('the last open tile asks for focus in Completed (KAN-319 F1)', async () => {
  await onTiles(settlingState({ items: [row('a'), done('d1', TICKED_AT)] }), async r => {
    await tapTile(r, 'a');
    tickFor(1500);
    assert.deepEqual(groupsOf(r).map(g => g.key), ['completed']);
    assert.equal(asksFocus(r, 'a'), true);
  });
});

test('a reopened tile asks for focus in To buy (KAN-319 F1)', async () => {
  const state = settlingState({ items: [row('a'), done('d1', TICKED_AT)] });
  state.reopenItem = reopening(state);
  await onTiles(state, async r => {
    await tapTile(r, 'd1');
    assert.equal(sectionOf(r, 'd1'), 'open');
    assert.equal(asksFocus(r, 'd1'), true);
  });
});

test('a reopen inside the settle time leaves no request behind (KAN-319 F1)', async () => {
  const state = settlingState();
  state.reopenItem = reopening(state);
  await onTiles(state, async r => {
    await tapTile(r, 'b');
    await tapTile(r, 'b');
    assert.equal(asksFocus(r, 'b'), false);
    tickFor(1500);
    assert.equal(sectionOf(r, 'b'), 'open');
    assert.equal(asksFocus(r, 'b'), false);
  });
});

test('a failed tick never asks for focus (KAN-319 F1)', async () => {
  await onTiles(settlingState({ completeItem: async () => { throw new Error('offline'); } }), async r => {
    await tapTile(r, 'b');
    tickFor(1500);
    assert.equal(sectionOf(r, 'b'), 'open');
    assert.equal(asksFocus(r, 'b'), false);
  });
});

test('a failed tick drops the request, so a later tick from elsewhere takes no focus (KAN-319 F1)', async () => {
  const state = settlingState({ completeItem: async () => { throw new Error('offline'); } });
  await onTiles(state, async r => {
    await tapTile(r, 'b');
    update(r, state, { items: state.items.map(i => i.id === 'b' ? { ...i, is_checked: true, completed_at: TICKED_AT } : i) });
    tickFor(1500);
    assert.equal(sectionOf(r, 'b'), 'completed');
    assert.equal(asksFocus(r, 'b'), false);
  });
});

test('a blur, a filter change, a bulk start or a view switch drops the focus request (KAN-319 F1)', async () => {
  const tickB = async r => {
    pickView(r, 'tiles');
    await tapTile(r, 'b');
    assert.equal(asksFocus(r, 'b'), true);
  };
  const landedWithout = r => {
    assert.equal(sectionOf(r, 'b'), 'completed');
    assert.equal(asksFocus(r, 'b'), false);
  };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    // Blur.
    const b = renderBlurrable(settlingState());
    try {
      await tickB(b.r);
      b.blur();
      landedWithout(b.r);
    } finally { act(() => b.r.unmount()); }
    // Filter change.
    const f = render(settlingState({ items: [withCategory('a', 'dairy'), withCategory('b', 'bakery'), withCategory('c', 'dairy')] }));
    try {
      await tickB(f);
      pick(f, 'bakery');
      pick(f, 'all');
      landedWithout(f);
    } finally { act(() => f.unmount()); }
    // A bulk action: the restock run starts.
    const alerts = [];
    const k = render(settlingState({ pantry: [stock('p9', 'Rice')], addItem: async () => row('n'), reopenItem: async () => {} }), [], alerts);
    try {
      await tickB(k);
      const button = k.root.findAllByProps({ testID: 'shopping-add-from-pantry' }).filter(n => n.type === 'Button')[0];
      act(() => button.props.onPress());
      await act(async () => { alerts.at(-1)[2][1].onPress(); });
      landedWithout(k);
    } finally { act(() => k.unmount()); }
    const completedButton = (r, testID) => mount(r.root.findByType('SectionList').props.renderSectionHeader({ section: { key: 'completed' } }))
      .root.findAllByProps({ testID }).filter(n => n.type === 'Button')[0];
    // A bulk action: Put all back (runs without asking).
    const p = render(settlingState({ items: [row('a'), row('b'), done('z', TICKED_AT)], reopenCompleted: async () => {} }));
    try {
      await tickB(p);
      const putBack = completedButton(p, 'shopping-reopen-completed');
      await act(async () => { putBack.props.onPress(); });
      landedWithout(p);
    } finally { act(() => p.unmount()); }
    // A bulk action: the Mark In Stock run (asks, then runs).
    const markAlerts = [];
    const m = render(settlingState({ items: [row('a'), row('b'), linkedDone('c1', 'p1')], pantry: [stock('p1', 'Milk', 'low')],
      setItemStatus: async id => inStock(id, id) }), [], markAlerts);
    try {
      await tickB(m);
      const markButton = completedButton(m, 'shopping-mark-in-stock');
      act(() => markButton.props.onPress());
      await act(async () => { markAlerts.at(-1)[2][1].onPress(); });
      landedWithout(m);
    } finally { act(() => m.unmount()); }
    // A view switch.
    const v = render(settlingState());
    try {
      await tickB(v);
      pickView(v, 'list');
      pickView(v, 'tiles');
      tickFor(1500);
      landedWithout(v);
    } finally { act(() => v.unmount()); }
  } finally { mock.timers.reset(); }
});

test('the list view passes no focus props (KAN-319 F1)', async () => {
  const r = render(settlingState());
  try {
    await tickRow(r, 'a');
    const list = r.root.findByType('SectionList').props;
    for (const item of list.sections.flatMap(s => s.data)) {
      const props = list.renderItem({ item }).props;
      assert.equal('focusOnMount' in props, false);
      assert.equal('onFocused' in props, false);
    }
  } finally { act(() => r.unmount()); }
});
