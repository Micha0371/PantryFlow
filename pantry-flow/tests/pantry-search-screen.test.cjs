const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

const theme = load('lib/theme.ts');
const constants = load('lib/constants.ts');
const pagination = load('lib/pagination.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': pagination });
const pantryShopping = load('lib/pantry-shopping.ts');
const statusMenu = load('lib/status-menu.ts');
const pantrySearch = load('lib/pantry-search.ts', { './pantry-data': pantryData });
const t = key => key;
// Echoes keys by default; a catalogue makes a render resolve the real texts.
const i18nFor = dict => { const tr = dict ? key => dict[key] ?? key : t; const api = { t: tr }; return { useTranslation: () => api }; };
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const FILTER_NODE = { measureInWindow: cb => cb(1, 2, 3, 4) };
const NODE = { measureInWindow: cb => cb(10, 20, 30, 40) };
const mk = (id, name, status = 'in_stock', category = 'dairy') => ({ id, household_id: 'h', name, category, location: 'fridge', status });

function render(initial, dict) {
  const i18n = i18nFor(dict);
  const log = { refreshes: [], writes: [], announced: [], nav: [], dismissed: 0, listeners: [], removed: 0, scrolls: [], tabs: [], focusedTab: true,
    emit: (name, e) => log.listeners.filter(l => l.name === name).forEach(l => l.cb(e)) };
  const store = { items: initial, household: 'h', shopping: { items: [], error: null }, force: () => {}, refreshing: false, refreshError: null };
  const native = { Text: 'Text', View: 'View', TextInput: 'TextInput', ActivityIndicator: 'Spinner', Pressable: 'Pressable', Modal: 'Modal',
    Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove: () => {} }) }, Keyboard: { dismiss: () => { log.dismissed += 1; },
      addListener: (name, cb) => { const l = { name, cb }; log.listeners.push(l); return { remove: () => { log.removed += 1; log.listeners.splice(log.listeners.indexOf(l), 1); } }; } }, StyleSheet: { create: s => s, absoluteFill: {} }, Animated: { View: 'AnimatedView' },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    AccessibilityInfo: { setAccessibilityFocus: () => {} }, findNodeHandle: () => null,
    RefreshControl: 'RefreshControl', ScrollView: 'ScrollView',
    FlatList: React.forwardRef((props, ref) => {
      React.useImperativeHandle(ref, () => ({ scrollToOffset: o => log.scrolls.push(o) }));
      const header = props.ListHeaderComponent ? [React.createElement(React.Fragment, { key: 'header' }, props.ListHeaderComponent)] : [];
      return React.createElement('FlatList', props, header.concat(props.data.map(item =>
        React.createElement(React.Fragment, { key: props.keyExtractor(item) }, props.renderItem({ item })))));
    }) };
  const prompt = { invalidate: () => {}, offer: () => {}, wouldOffer: (saved, previous) => pantryShopping.offersShoppingAdd(previous, saved.status) }; // stable, like the real hook
  // Stand-ins for the tab navigator: `tabPress` listeners on the screen's navigation object, and useScrollToTop as
  // the library does it (a press on the focused tab scrolls the ref'd list to the top).
  const navigation = { isFocused: () => log.focusedTab,
    addListener: (name, cb) => { const l = { name, cb }; log.tabs.push(l); return () => log.tabs.splice(log.tabs.indexOf(l), 1); } };
  log.pressTab = () => { const e = { defaultPrevented: false }; log.tabs.filter(l => l.name === 'tabPress').forEach(l => l.cb(e)); };
  // useFocusEffect runs on mount and again on every return to the screen (log.refocus), cleaning up when it blurs.
  const focusListeners = new Set();
  log.refocus = () => act(() => focusListeners.forEach(fire => fire()));
  const expoRouter = { useFocusEffect: cb => {
    const [returns, setReturns] = React.useState(0);
    React.useEffect(() => { const fire = () => setReturns(n => n + 1); focusListeners.add(fire); return () => focusListeners.delete(fire); }, []);
    React.useEffect(() => cb(), [cb, returns]);
  }, useNavigation: () => navigation,
    useScrollToTop: ref => React.useEffect(() => navigation.addListener('tabPress', () => {
      if (navigation.isFocused() && ref.current) ref.current.scrollToOffset({ offset: 0 });
    }), [ref]) };
  const mutation = load('hooks/useItemMutation.ts', { 'expo-router': expoRouter });
  const selector = load('components/StatusSelector.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaInsetsContext: React.createContext(null) },
    '@/lib/theme': theme, '@/lib/i18n': i18n, '@/lib/status-menu': statusMenu });
  const row = load('components/PantryItem.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': theme, '@/lib/constants': constants, './StatusBadge': { StatusBadge: 'Badge' }, '@/lib/i18n': i18n });
  const filterSheet = load('components/FilterSheet.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-native-safe-area-context': { SafeAreaInsetsContext: React.createContext(null) }, '@/lib/theme': theme, '@/lib/i18n': i18n });
  const field = load('components/SearchField.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': theme, '@/lib/i18n': i18n });
  const { default: Screen } = load('app/(tabs)/index.tsx', {
    'react-native': native, 'expo-router': expoRouter, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': theme, '@/lib/i18n': i18n,
    '@/components/EmptyState': { EmptyState: 'EmptyState' },
    '@/components/InlineError': load('components/InlineError.tsx', { 'react-native': native }), '@/components/Button': { Button: 'Button' },
    '@/components/PantryItem': row, '@/components/FilterSheet': filterSheet, '@/components/StatusSelector': selector, '@/components/SearchField': field,
    '@/hooks/useItemMutation': mutation,
    '@/hooks/useKeyboardOverlap': load('hooks/useKeyboardOverlap.ts', { 'react-native': native }),
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => prompt, notice: () => {} },
    '@/hooks/useSingleOpen': { useSingleOpen: () => { const go = p => log.nav.push(p); go.isLocked = () => false; return go; } },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/lib/accessibility': { announce: m => log.announced.push(m) },
    '@/lib/pantry-data': pantryData, '@/lib/pantry-shopping': pantryShopping, '@/lib/status-menu': statusMenu,
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: store.shopping.items, loading: false, error: store.shopping.error, addItem: async () => ({}), reopenItem: async () => ({}) }) },
    '@/lib/shopping-data': load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') }),
    '@/lib/pantry-search': pantrySearch,
    '@/hooks/usePantryItems': { usePantryItems: () => {
      const [, bump] = React.useState(0);
      store.force = () => bump(n => n + 1);
      return { householdId: store.household, items: store.items, loading: false, error: null, retry: () => {},
        refresh: reason => { log.refreshes.push(reason); }, refreshing: store.refreshing, refreshError: store.refreshError,
        setItemStatus: (...a) => { log.writes.push(a); return Promise.reject(new Error('no writes expected')); },
        addItem: (...a) => log.writes.push(a), updateItem: (...a) => log.writes.push(a), deleteItem: (...a) => log.writes.push(a),
        isUnconfirmed: () => false };
    } },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen), { createNodeMock: el => (el.props.testID === 'pantry-filter-open' ? FILTER_NODE : NODE) }); });
  // ActiveFilterChip takes a testID prop and forwards it to its Pressable: the host element is the one that is pressed (KAN-195).
  const by = id => {
    const hosts = renderer.root.findAllByProps({ testID: id }).filter(n => typeof n.type === 'string');
    assert.equal(hosts.length, 1, `exactly one host element with testID ${id}, found ${hosts.length}`);
    return hosts[0];
  };
  const has = id => renderer.root.findAllByProps({ testID: id }).length > 0;
  const ids = () => renderer.root.findAll(n => n.type === 'Pressable' && /^pantry-item-\d+$/.test(String(n.props.testID)))
    .map(n => n.props.testID.slice('pantry-item-'.length));
  const type = text => act(() => by('pantry-search').props.onChangeText(text));
  const set = fn => act(() => { fn(); store.force(); });
  return { renderer, log, store, by, has, ids, type, set, unmount: () => act(() => renderer.unmount()) };
}
const base = () => [mk('1', 'Milk'), mk('2', 'Oat milk'), mk('3', 'Eggs')];

test('typing filters rows by name and clearing restores the full list', () => {
  const h = render(base());
  try {
    assert.deepEqual(h.ids(), ['1', '2', '3']);
    assert.equal(h.has('pantry-search-clear'), false);
    h.type('MILK');
    assert.deepEqual(h.ids(), ['1', '2']);
    act(() => h.by('pantry-search-clear').props.onPress());
    assert.deepEqual(h.ids(), ['1', '2', '3']);
    assert.equal(h.by('pantry-search').props.value, '');
    assert.equal(h.has('pantry-search-clear'), false);
  } finally { h.unmount(); }
});

test('the field is a labelled search input that keeps taps and dismisses on drag', () => {
  const h = render(base());
  try {
    const input = h.by('pantry-search');
    assert.equal(input.props.accessibilityRole, 'search');
    assert.equal(input.props.accessibilityLabel, 'pantry_search_label');
    assert.equal(input.props.placeholder, 'pantry_search_placeholder');
    assert.equal(input.props.returnKeyType, 'search');
    const list = h.renderer.root.findByType('FlatList');
    assert.equal(list.props.keyboardShouldPersistTaps, 'handled');
    assert.equal(list.props.keyboardDismissMode, 'on-drag');
    h.type('a');
    assert.equal(h.by('pantry-search-clear').props.accessibilityLabel, 'pantry_search_clear');
  } finally { h.unmount(); }
});

test('a whitespace-only query shows the full list', () => {
  const h = render(base());
  try {
    h.type('   ');
    assert.deepEqual(h.ids(), ['1', '2', '3']);
    assert.equal(h.has('pantry-search-no-match'), false);
  } finally { h.unmount(); }
});

test('no match shows its own state with the query and a clear action, and no EmptyState', () => {
  const h = render(base());
  try {
    h.type('  zzz ');
    assert.equal(h.has('pantry-search-no-match'), true);
    assert.equal(h.renderer.root.findAllByType('EmptyState').length, 0);
    assert.equal(h.renderer.root.findAllByType('FlatList').length, 0);
    const texts = h.by('pantry-search-no-match').findAllByType('Text').map(n => n.props.children);
    assert.deepEqual(texts, ['pantry_search_no_match_title', '"zzz"']);
    const clear = h.by('pantry-search-no-match-clear');
    assert.equal(clear.props.label, 'pantry_search_clear');
    act(() => clear.props.onPress());
    assert.equal(h.has('pantry-search-no-match'), false);
    assert.deepEqual(h.ids(), ['1', '2', '3']);
  } finally { h.unmount(); }
});

test('an empty pantry shows EmptyState and no search field', () => {
  const h = render([]);
  try {
    assert.equal(h.renderer.root.findAllByType('EmptyState').length, 1);
    assert.equal(h.has('pantry-search'), false);
  } finally { h.unmount(); }
});

test('results follow add, rename, delete and status change while a query is active', () => {
  const h = render(base());
  try {
    h.type('milk');
    assert.deepEqual(h.ids(), ['1', '2']);
    h.set(() => { h.store.items = [...h.store.items, mk('4', 'Almond milk')]; });
    assert.deepEqual(h.ids(), ['1', '2', '4']);
    h.set(() => { h.store.items = h.store.items.map(i => (i.id === '3' ? { ...i, name: 'Milk powder' } : i)); });
    assert.deepEqual(h.ids(), ['1', '2', '3', '4']);
    h.set(() => { h.store.items = h.store.items.filter(i => i.id !== '2'); });
    assert.deepEqual(h.ids(), ['1', '3', '4']);
    h.set(() => { h.store.items = h.store.items.map(i => (i.id === '1' ? { ...i, status: 'out' } : i)); });
    assert.deepEqual(h.ids(), ['1', '3', '4']);
    assert.equal(h.by('pantry-item-status-1').props.accessibilityLabel, 'Milk, status_out');
    h.set(() => { h.store.items = h.store.items.map(i => (i.id === '1' ? { ...i, name: 'Bread' } : i)); });
    assert.deepEqual(h.ids(), ['3', '4']);
  } finally { h.unmount(); }
});

test('a household change clears the query', () => {
  const h = render(base());
  try {
    h.type('milk');
    h.set(() => { h.store.household = 'other'; });
    assert.equal(h.by('pantry-search').props.value, '');
    assert.deepEqual(h.ids(), ['1', '2', '3']);
  } finally { h.unmount(); }
});

test('the selector closes when its item leaves the results', () => {
  const h = render(base());
  try {
    act(() => h.by('pantry-item-status-1').props.onPress());
    assert.equal(h.has('status-modal'), true);
    h.type('egg');
    assert.equal(h.has('status-modal'), false);
    assert.equal(h.log.writes.length, 0);
  } finally { h.unmount(); }
});

test('the result count is announced once after typing pauses', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(base());
  try {
    h.type('m');
    ctx.mock.timers.tick(500);
    h.type('mi');
    ctx.mock.timers.tick(500);
    assert.deepEqual(h.log.announced, []);
    ctx.mock.timers.tick(100);
    assert.deepEqual(h.log.announced, ['2 pantry_search_results_many']);
    ctx.mock.timers.tick(5000);
    assert.equal(h.log.announced.length, 1);
    h.type('egg');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_search_results_one');
    h.type('zzz');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_search_no_match_title');
    const n = h.log.announced.length;
    h.type('');
    ctx.mock.timers.tick(2000);
    assert.equal(h.log.announced.length, n, 'an empty query announces nothing');
  } finally { h.unmount(); }
});

test('search never calls a write', () => {
  const h = render(base());
  try {
    h.type('milk');
    h.type('zzz');
    act(() => h.by('pantry-search-no-match-clear').props.onPress());
    h.type('egg');
    act(() => h.by('pantry-search-clear').props.onPress());
    assert.deepEqual(h.log.writes, []);
  } finally { h.unmount(); }
});

test('the keyboard is dismissed when a row, a status control or the add button is pressed', () => {
  const h = render(base());
  try {
    act(() => h.by('pantry-item-1').props.onPress());
    assert.equal(h.log.dismissed, 1);
    assert.deepEqual(h.log.nav, ['/edit-item/1']);
    act(() => h.by('pantry-item-status-1').props.onPress());
    assert.equal(h.log.dismissed, 2);
    assert.equal(h.has('status-modal'), true);
    act(() => h.by('pantry-fab-add').props.onPress());
    assert.equal(h.log.dismissed, 3);
    assert.equal(h.log.nav.at(-1), '/add-item');
  } finally { h.unmount(); }
});

test('an emptied pantry drops the stale query so a later add shows the full list', () => {
  const h = render(base());
  try {
    h.type('milk');
    assert.deepEqual(h.ids(), ['1', '2']);
    h.set(() => { h.store.items = []; });
    assert.equal(h.renderer.root.findAllByType('EmptyState').length, 1);
    h.set(() => { h.store.items = [mk('9', 'Bread'), mk('10', 'Tea')]; });
    assert.deepEqual(h.ids(), ['9', '10']);
    assert.equal(h.has('pantry-search-no-match'), false);
    assert.equal(h.by('pantry-search').props.value, '');
  } finally { h.unmount(); }
});

const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const fabBottom = h => flat(h.by('pantry-fab-add').props.style({ pressed: false })).bottom;
const listFrame = h => flat(h.renderer.root.findByType('FlatList').props.style).marginBottom || 0;
const listPad = h => flat(h.renderer.root.findByType('FlatList').props.contentContainerStyle).paddingBottom;

test('the add button and list clear the keyboard and return when it hides (KAN-92)', () => {
  const h = render(base());
  try {
    const normalFab = fabBottom(h);
    const normalPad = listPad(h);
    assert.equal(normalFab, theme.spacing.xl);
    // The screen is stubbed at window y 20..60; a keyboard top at 10 overlaps it by 50.
    act(() => h.log.emit('keyboardDidShow', { endCoordinates: { height: 300, screenY: 10 } }));
    assert.equal(fabBottom(h), theme.spacing.xl + 50);
    assert.equal(listFrame(h), 50, 'the list frame ends above the keyboard');
    assert.equal(listPad(h), normalPad, 'the content padding no longer carries the overlap');
    act(() => h.log.emit('keyboardDidHide', {}));
    assert.equal(fabBottom(h), normalFab);
    assert.equal(listPad(h), normalPad);
    assert.equal(listFrame(h), 0);
  } finally { h.unmount(); }
});

test('the empty-pantry ScrollView frame also ends above the keyboard (KAN-184)', () => {
  const h = render([]);
  try {
    const frame = () => flat(h.by('pantry-list').props.style).marginBottom || 0;
    assert.equal(frame(), 0);
    act(() => h.log.emit('keyboardDidShow', { endCoordinates: { height: 300, screenY: 10 } }));
    assert.equal(frame(), 50);
    act(() => h.log.emit('keyboardDidHide', {}));
    assert.equal(frame(), 0);
  } finally { h.unmount(); }
});

test('a keyboard below the screen bottom (tab bar area only) does not lift anything', () => {
  const h = render(base());
  try {
    act(() => h.log.emit('keyboardDidShow', { endCoordinates: { height: 300, screenY: 500 } }));
    assert.equal(fabBottom(h), theme.spacing.xl);
  } finally { h.unmount(); }
});

test('keyboard listeners are removed on unmount', () => {
  const h = render(base());
  assert.equal(h.log.listeners.length, 2);
  h.unmount();
  assert.equal(h.log.listeners.length, 0);
  assert.equal(h.log.removed, 2);
});

// KAN-135: pull, tab focus and the list's refresh state.
test('the list pulls through a RefreshControl wired to refresh(pull) and reports refreshing', () => {
  const h = render(base());
  try {
    assert.deepEqual(h.log.refreshes, ['focus'], 'focusing the tab asks for a throttled refresh once');
    const list = h.by('pantry-list');
    assert.equal(list.props.refreshControl.type, 'RefreshControl');
    assert.equal(list.props.refreshControl.props.refreshing, false);
    act(() => list.props.refreshControl.props.onRefresh());
    assert.deepEqual(h.log.refreshes, ['focus', 'pull']);
    h.set(() => { h.store.refreshing = true; });
    assert.equal(h.by('pantry-list').props.refreshControl.props.refreshing, true);
    assert.equal(h.ids().length, 3, 'the rows stay while refreshing');
  } finally { h.unmount(); }
});

test('a failed refresh shows the load message above the rows and the rows stay', () => {
  const h = render(base());
  try {
    const shown = () => h.renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'pantry-refresh-error');
    assert.equal(shown().length, 0);
    h.set(() => { h.store.refreshError = 'err_load_items'; });
    assert.equal(shown()[0].props.children, 'err_load_items');
    assert.equal(h.ids().length, 3);
    assert.equal(h.has('pantry-list'), true);
  } finally { h.unmount(); }
});

test('KAN-206: the failed-refresh message says how to retry, and the hint goes with the message', () => {
  const h = render(base());
  try {
    const hint = () => h.renderer.root.findAll(n => n.type === 'Text' && n.props.testID === 'pantry-refresh-hint');
    assert.equal(hint().length, 0);
    h.set(() => { h.store.refreshError = 'err_load_items'; });
    assert.equal(hint()[0].props.children, 'refresh_error_hint');
    h.set(() => { h.store.refreshError = null; });
    assert.equal(hint().length, 0);
  } finally { h.unmount(); }
});

test('an empty pantry is pullable: its scroll container carries the same RefreshControl', () => {
  const h = render([]);
  try {
    const scroll = h.by('pantry-list');
    assert.equal(scroll.type, 'ScrollView');
    assert.equal(scroll.props.contentContainerStyle.flexGrow, 1);
    assert.equal(scroll.props.refreshControl.type, 'RefreshControl');
    assert.equal(scroll.props.refreshControl.props.refreshing, false);
    assert.equal(h.renderer.root.findAllByType('EmptyState').length, 1);
    act(() => scroll.props.refreshControl.props.onRefresh());
    assert.deepEqual(h.log.refreshes, ['focus', 'pull']);
    h.set(() => { h.store.refreshing = true; });
    assert.equal(h.by('pantry-list').props.refreshControl.props.refreshing, true);
  } finally { h.unmount(); }
});

test('UX-11: the RefreshControl shows refreshing while the list re-reads after an unconfirmed change, rows kept', () => {
  const h = render(base());
  try {
    assert.equal(h.by('pantry-list').props.refreshControl.props.refreshing, false);
    h.set(() => { h.store.refreshing = true; });
    assert.equal(h.by('pantry-list').props.refreshControl.props.refreshing, true);
    assert.equal(h.ids().length, 3, 'the rows stay while the re-read runs');
    h.set(() => { h.store.refreshing = false; });
    assert.equal(h.by('pantry-list').props.refreshControl.props.refreshing, false);
  } finally { h.unmount(); }
});

// KAN-93 (D-G-5): the filter row under the search field.
const mixed = () => [mk('1', 'Milk', 'low'), mk('2', 'Bread', 'in_stock', 'bakery'), mk('3', 'Eggs', 'out'), mk('4', 'Rice', 'in_stock', 'pantry')];
const toggleNames = h => h.renderer.root.findAll(n => n.type === 'Pressable' && n.props.accessibilityRole === 'checkbox').map(n => n.props.testID);
const chip = (h, id) => act(() => h.by(id).props.onPress());
// The category and Not on the list controls live in the Filters sheet (UX-52): open it once, then press (picking leaves it open).
const sheetOpen = h => h.has('pantry-filter-title');
const openSheet = h => { if (!sheetOpen(h)) act(() => h.by('pantry-filter-open').props.onPress()); };
const pick = (h, id) => { openSheet(h); chip(h, id); };
const closeSheet = h => act(() => h.by('pantry-filter-done').props.onPress());

test('the pantry shows a wrapping filter row: Low or out, the Filters button and no category radios', () => {
  const h = render(mixed());
  try {
    const row = h.by('pantry-filter-row');
    assert.equal(row.props.style.flexWrap, 'wrap');
    assert.equal(h.renderer.root.findAllByType('ScrollView').some(n => n.props.accessibilityLabel === 'pantry_filter_label'), false);
    assert.deepEqual(toggleNames(h), ['pantry-filter-restock']);
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, false);
    const open = h.by('pantry-filter-open');
    assert.equal(open.props.accessibilityRole, 'button');
    assert.equal(open.props.accessibilityLabel, 'filter_open');
    assert.equal(h.has('pantry-filter-active-category'), false);
    assert.equal(h.has('pantry-filter-open-count'), false);
    assert.equal(h.has('pantry-filter-dairy'), false, 'the radios are in the closed sheet');
    assert.equal(h.has('pantry-filter-not-on-list'), false);
  } finally { h.unmount(); }
});

test('the sheet offers All, the present categories and Not on the list', () => {
  const h = render(mixed());
  try {
    openSheet(h);
    for (const key of ['all', 'dairy', 'other', 'bakery']) assert.equal(h.has(`pantry-filter-${key}`), true, key);
    assert.equal(h.by('pantry-filter-all').props.accessibilityState.checked, true);
    assert.equal(h.by('pantry-filter-not-on-list').props.accessibilityRole, 'checkbox');
    assert.equal(h.by('pantry-filter-sheet').props.accessibilityViewIsModal, true);
  } finally { h.unmount(); }
});

test('open, pick Dairy, Done: the list is filtered, the chip shows and the count is announced once', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(mixed());
  try {
    openSheet(h);
    chip(h, 'pantry-filter-dairy');
    assert.equal(sheetOpen(h), true, 'picking leaves the sheet open');
    closeSheet(h);
    assert.equal(sheetOpen(h), false);
    assert.deepEqual(h.ids(), ['1', '3']);
    const tag = h.by('pantry-filter-active-category');
    assert.equal(tag.props.accessibilityLabel, 'filter_remove_a11y');
    assert.equal(tag.props.accessibilityRole, 'button');
    ctx.mock.timers.tick(5000);
    assert.deepEqual(h.log.announced, ['2 pantry_search_results_many']);
  } finally { h.unmount(); }
});

test('the chip clears the category', () => {
  const h = render(mixed());
  try {
    pick(h, 'pantry-filter-bakery');
    closeSheet(h);
    assert.deepEqual(h.ids(), ['2']);
    act(() => h.by('pantry-filter-active-category').props.onPress());
    assert.deepEqual(h.ids(), ['1', '2', '3', '4']);
    assert.equal(h.has('pantry-filter-active-category'), false);
  } finally { h.unmount(); }
});

test('the Filters button counts the category and Not on the list, not Low or out', () => {
  const h = render(mixed());
  try {
    const label = () => h.by('pantry-filter-open').props.accessibilityLabel;
    const badge = () => h.renderer.root.findAllByProps({ testID: 'pantry-filter-open-count' });
    chip(h, 'pantry-filter-restock');
    assert.equal(label(), 'filter_open');
    assert.equal(badge().length, 0);
    pick(h, 'pantry-filter-bakery');
    assert.equal(label(), 'filter_open_a11y');
    assert.equal(badge()[0].props.children, 1);
    assert.equal(badge()[0].props.importantForAccessibility, 'no-hide-descendants');
    pick(h, 'pantry-filter-not-on-list');
    assert.equal(badge()[0].props.children, 2);
  } finally { h.unmount(); }
});

test('Clear all with filters active announces the count exactly once', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(mixed());
  try {
    h.type('e');
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-dairy');
    ctx.mock.timers.tick(600);
    const n = h.log.announced.length;
    openSheet(h);
    act(() => h.by('pantry-filter-clear-all').props.onPress());
    ctx.mock.timers.tick(5000);
    // The search stays, so the new count is announced once, not once per cleared filter.
    assert.equal(h.log.announced.length, n + 1, 'one announcement after Clear all');
  } finally { h.unmount(); }
});

test('Clear all resets the category, Not on the list and Low or out, keeps the search, and stays open', () => {
  const h = render(mixed());
  try {
    h.type('e');
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-dairy');
    pick(h, 'pantry-filter-not-on-list');
    act(() => h.by('pantry-filter-clear-all').props.onPress());
    assert.equal(sheetOpen(h), true);
    assert.equal(h.by('pantry-filter-all').props.accessibilityState.checked, true);
    assert.equal(h.by('pantry-filter-not-on-list').props.accessibilityState.checked, false);
    assert.equal(h.by('pantry-search').props.value, 'e');
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, false);
    assert.equal(h.has('pantry-filter-active-category'), false);
  } finally { h.unmount(); }
});

test('Back closes the sheet', () => {
  const h = render(mixed());
  try {
    openSheet(h);
    act(() => h.renderer.root.findByType('Modal').props.onRequestClose());
    assert.equal(sheetOpen(h), false);
  } finally { h.unmount(); }
});

test('the sheet closes when the household changes and when the pantry empties', () => {
  const h = render(mixed());
  try {
    openSheet(h);
    h.set(() => { h.store.household = 'other'; });
    assert.equal(sheetOpen(h), false);
    openSheet(h);
    h.set(() => { h.store.items = []; });
    assert.equal(sheetOpen(h), false);
  } finally { h.unmount(); }
});

test('the Filters button is offered only when the sheet would have content', () => {
  const h = render([mk('1', 'Milk', 'low'), mk('2', 'Cheese')]);
  try {
    assert.equal(h.has('pantry-filter-open'), true, 'Not on the list exists while the cart is visible');
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    assert.equal(h.has('pantry-filter-open'), false);
    assert.equal(h.has('pantry-filter-restock'), true);
    h.set(() => { h.store.items = mixed(); });
    assert.equal(h.has('pantry-filter-open'), true, 'two categories are a choice');
  } finally { h.unmount(); }
});

test('the sheet closes when its content disappears', () => {
  const h = render([mk('1', 'Milk', 'low'), mk('2', 'Bread', 'in_stock', 'bakery')]);
  try {
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    openSheet(h);
    h.set(() => { h.store.items = h.store.items.filter(i => i.id !== '2'); });
    assert.equal(sheetOpen(h), false);
  } finally { h.unmount(); }
});

test('an empty pantry shows no filter row', () => {
  const h = render([]);
  try {
    assert.equal(h.has('pantry-filter-restock'), false);
  } finally { h.unmount(); }
});

test('Low or out keeps low and out rows, combines with the search, and toggles back', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    assert.deepEqual(h.ids(), ['1', '3']);
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, true);
    h.type('egg');
    assert.deepEqual(h.ids(), ['3']);
    chip(h, 'pantry-filter-restock');
    assert.deepEqual(h.ids(), ['3']);
    h.type('');
    assert.deepEqual(h.ids(), ['1', '2', '3', '4']);
  } finally { h.unmount(); }
});

test('the category chips filter, and a category that is no longer present resets to All', () => {
  const h = render(mixed());
  try {
    pick(h, 'pantry-filter-bakery');
    assert.deepEqual(h.ids(), ['2']);
    h.set(() => { h.store.items = h.store.items.filter(i => i.id !== '2'); });
    assert.deepEqual(h.ids(), ['1', '3', '4']);
    assert.equal(h.has('pantry-filter-bakery'), false);
    assert.equal(h.by('pantry-filter-all').props.accessibilityState.checked, true);
    assert.equal(h.has('pantry-filter-active-category'), false);
  } finally { h.unmount(); }
});

test('Not on the list keeps rows without an open shopping entry and is hidden when the list failed to load', () => {
  const h = render(mixed());
  try {
    h.set(() => { h.store.shopping = { items: [{ id: 's', name: 'Milk', is_checked: false, pantry_item_id: '1' }], error: null }; });
    pick(h, 'pantry-filter-not-on-list');
    assert.deepEqual(h.ids(), ['2', '3', '4']);
    chip(h, 'pantry-filter-restock');
    assert.deepEqual(h.ids(), ['3']);
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    openSheet(h);
    assert.equal(h.has('pantry-filter-not-on-list'), false);
    assert.deepEqual(h.ids(), ['1', '3'], 'a hidden toggle filters nothing');
  } finally { h.unmount(); }
});

test('Not on the list is not offered while the shopping list failed to load', () => {
  const h = render(mixed());
  try {
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    openSheet(h);
    assert.equal(h.has('pantry-filter-not-on-list'), false);
  } finally { h.unmount(); }
});

test('Show all clears the query and every filter when the filters leave no result', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-bakery');
    closeSheet(h);
    assert.equal(h.has('pantry-filter-no-match'), true);
    assert.equal(h.has('pantry-search-no-match'), false);
    assert.equal(h.renderer.root.findAllByType('FlatList').length, 0);
    assert.equal(h.has('pantry-filter-restock'), true, 'the row stays so a filter can be undone');
    h.type('milk');
    const button = h.by('pantry-filter-show-all');
    assert.equal(button.props.label, 'filter_show_all');
    act(() => button.props.onPress());
    assert.equal(h.by('pantry-search').props.value, '');
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, false);
    openSheet(h);
    assert.equal(h.by('pantry-filter-all').props.accessibilityState.checked, true);
    assert.deepEqual(h.ids(), ['1', '2', '3', '4']);
  } finally { h.unmount(); }
});

test('with only a query active the existing no-match state stays', () => {
  const h = render(mixed());
  try {
    h.type('zzz');
    assert.equal(h.has('pantry-search-no-match'), true);
    assert.equal(h.has('pantry-filter-no-match'), false);
  } finally { h.unmount(); }
});

const noMatchTexts = (h, id) => h.by(id).findAllByType('Text').map(n => n.props.children);

test('KAN-205: two active filters and no match say that the filters combine', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-bakery');
    closeSheet(h);
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_filter_no_match_all']);
    assert.equal(h.by('pantry-filter-show-all').props.label, 'filter_show_all');
    h.type('milk');
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_filter_no_match_all', '"milk"']);
  } finally { h.unmount(); }
});

test('KAN-205: Not on the list counts as a filter only while it is active', () => {
  const h = render(mixed());
  try {
    h.set(() => { h.store.shopping = { items: [{ id: 's1', name: 'Milk', is_checked: false, pantry_item_id: '1' }, { id: 's3', name: 'Eggs', is_checked: false, pantry_item_id: '3' }], error: null }; });
    pick(h, 'pantry-filter-not-on-list');
    chip(h, 'pantry-filter-restock');
    closeSheet(h);
    assert.deepEqual(h.ids(), []);
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_filter_no_match_all']);
    // The list fails to load: Not on the list stops counting, so Low or out alone remains.
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    h.set(() => { h.store.items = h.store.items.map(i => ({ ...i, status: 'in_stock' })); });
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_search_no_match_title']);
  } finally { h.unmount(); }
});

test('KAN-205: one filter and no match keep No matching items', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    h.set(() => { h.store.items = h.store.items.map(i => ({ ...i, status: 'in_stock' })); });
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_search_no_match_title']);
  } finally { h.unmount(); }
});

test('KAN-205: the search text does not count as a filter', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    h.type('zzz');
    assert.deepEqual(noMatchTexts(h, 'pantry-filter-no-match'), ['pantry_search_no_match_title', '"zzz"']);
  } finally { h.unmount(); }
});

test('KAN-205: the announcement says that the filters combine exactly when the title does', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-bakery');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_filter_no_match_all');
    h.type('zzz');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_filter_no_match_all');
    pick(h, 'pantry-filter-all');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_search_no_match_title', 'one filter plus a query keeps the old text');
  } finally { h.unmount(); }
});

test('filters reset on a household change and when the pantry empties', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-bakery');
    h.set(() => { h.store.household = 'other'; });
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, false);
    openSheet(h);
    assert.equal(h.by('pantry-filter-all').props.accessibilityState.checked, true);
    chip(h, 'pantry-filter-restock');
    h.set(() => { h.store.items = []; });
    h.set(() => { h.store.items = mixed(); });
    assert.equal(h.by('pantry-filter-restock').props.accessibilityState.checked, false);
    assert.deepEqual(h.ids(), ['1', '2', '3', '4']);
  } finally { h.unmount(); }
});

test('a status change to In Stock under Low or out removes the row and closes its selector without a crash', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    act(() => h.by('pantry-item-status-1').props.onPress());
    assert.equal(h.has('status-modal'), true);
    h.set(() => { h.store.items = h.store.items.map(i => (i.id === '1' ? { ...i, status: 'in_stock' } : i)); });
    assert.deepEqual(h.ids(), ['3']);
    assert.equal(h.has('status-modal'), false);
  } finally { h.unmount(); }
});

test('the count is announced once per filter change and nothing when everything is cleared', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    ctx.mock.timers.tick(600);
    assert.deepEqual(h.log.announced, ['2 pantry_search_results_many']);
    ctx.mock.timers.tick(5000);
    assert.equal(h.log.announced.length, 1);
    pick(h, 'pantry-filter-bakery');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), 'pantry_filter_no_match_all');
    assert.equal(h.log.announced.length, 2);
    const n = h.log.announced.length;
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-all');
    ctx.mock.timers.tick(2000);
    assert.equal(h.log.announced.length, n, 'no filter is active, so nothing is announced');
  } finally { h.unmount(); }
});

test('the filters never call a write', () => {
  const h = render(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-bakery');
    act(() => h.by('pantry-filter-show-all').props.onPress());
    assert.deepEqual(h.log.writes, []);
  } finally { h.unmount(); }
});

test('a hidden Not on the list toggle is no filter: clearing the last real filter announces nothing', ctx => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const h = render(mixed());
  try {
    pick(h, 'pantry-filter-not-on-list');
    h.set(() => { h.store.shopping = { items: [], error: 'err_load_shopping' }; });
    ctx.mock.timers.tick(2000);
    chip(h, 'pantry-filter-restock');
    ctx.mock.timers.tick(600);
    assert.equal(h.log.announced.at(-1), '2 pantry_search_results_many');
    const n = h.log.announced.length;
    chip(h, 'pantry-filter-restock');
    ctx.mock.timers.tick(2000);
    assert.equal(h.log.announced.length, n, 'the list is unfiltered, so nothing is announced');
  } finally { h.unmount(); }
});

test('entering the Pantry tab from another tab scrolls the list to the top', () => {
  const s = render(base());
  s.log.focusedTab = false; // another tab is showing; pressing the Pantry tab enters it
  act(() => s.log.pressTab());
  assert.deepEqual(s.log.scrolls, [{ offset: 0, animated: false }]);
  s.unmount();
});

test('pressing the active Pantry tab scrolls the list to the top once', () => {
  const s = render(base());
  act(() => s.log.pressTab());
  assert.deepEqual(s.log.scrolls, [{ offset: 0 }]);
  s.unmount();
});

test('returning from Edit Item or Add Item (no tab press) keeps the list position', () => {
  const s = render(base());
  s.set(() => { s.log.focusedTab = false; }); // a pushed screen covers the tabs
  s.set(() => { s.log.focusedTab = true; }); // back on the Pantry tab
  s.log.refocus(); // the navigator fires the screen's focus effects again; no tab was pressed
  assert.deepEqual(s.log.scrolls, []);
  s.unmount();
});

test('the tab press listeners are removed on unmount', () => {
  const s = render(base());
  s.unmount();
  assert.equal(s.log.tabs.length, 0);
});

test('the Filters button label fills {count} from the real catalogues (EN and DE)', () => {
  const run = (dict, expected) => {
    const h = render(mixed(), dict);
    try {
      const label = () => h.by('pantry-filter-open').props.accessibilityLabel;
      assert.equal(label(), expected.none);
      pick(h, 'pantry-filter-bakery');
      assert.equal(label(), expected.one);
      pick(h, 'pantry-filter-not-on-list');
      assert.equal(label(), expected.two);
    } finally { h.unmount(); }
  };
  run(en, { none: 'Filters', one: 'Filters, 1 active', two: 'Filters, 2 active' });
  run(de, { none: 'Filter', one: 'Filter, 1 aktiv', two: 'Filter, 2 aktiv' });
});

test('the sheet gets the ref attached to the Filters button for focus return', () => {
  const h = render(mixed());
  try {
    const sheet = h.renderer.root.findAll(n => n.props && 'returnFocusTo' in n.props && 'onClearAll' in n.props)[0];
    assert.equal(sheet.props.returnFocusTo.current, FILTER_NODE, 'the node of the pantry-filter-open button, not any other element');
    assert.equal(h.by('pantry-filter-open').props.testID, 'pantry-filter-open');
  } finally { h.unmount(); }
});

test('the count badge grows with its text at large fonts (no fixed height)', () => {
  const h = render(mixed());
  try {
    pick(h, 'pantry-filter-bakery');
    const badge = h.by('pantry-filter-open-count').parent.props.style;
    assert.ok(badge.minHeight >= 22 && badge.minWidth >= 22);
    assert.equal(badge.height, undefined);
  } finally { h.unmount(); }
});

test('the pantry filter row renders the same testIDs as before the shared controls (KAN-195)', () => {
  const h = render(mixed());
  try {
    assert.deepEqual(['pantry-filter-row', 'pantry-filter-restock', 'pantry-filter-open'].map(id => h.has(id)), [true, true, true]);
    pick(h, 'pantry-filter-bakery');
    for (const id of ['pantry-filter-open-count', 'pantry-filter-active-category', 'pantry-filter-modal', 'pantry-filter-scrim', 'pantry-filter-sheet',
      'pantry-filter-title', 'pantry-filter-all', 'pantry-filter-bakery', 'pantry-filter-not-on-list', 'pantry-filter-clear-all', 'pantry-filter-done']) {
      assert.equal(h.has(id), true, id);
    }
    assert.equal(h.by('pantry-filter-title').findByType('Text').props.children, 'pantry_filter_label');
    assert.equal(h.by('pantry-filter-open-count').props.children, 1);
    assert.equal(h.by('pantry-filter-active-category').props.accessibilityLabel, 'filter_remove_a11y');
    act(() => h.by('pantry-filter-active-category').props.onPress());
    assert.equal(h.has('pantry-filter-active-category'), false);
  } finally { h.unmount(); }
});

// KAN-294: a no-match view is pullable, so a load error can be retried from it.
const filterNoMatch = h => { chip(h, 'pantry-filter-restock'); pick(h, 'pantry-filter-bakery'); closeSheet(h); };
const searchNoMatch = h => h.type('zzz');
for (const [name, id, enter] of [['search', 'pantry-search-no-match', searchNoMatch], ['filter', 'pantry-filter-no-match', filterNoMatch]]) {
  test(`KAN-294: the ${name} no-match view sits in a scroll container that pulls to refresh`, () => {
    const h = render(mixed());
    try {
      enter(h);
      const scroll = h.by('pantry-no-match-scroll');
      assert.equal(scroll.type, 'ScrollView');
      assert.equal(scroll.findAll(n => n.props.testID === id).length > 0, true, 'the no-match view is inside the scroll container');
      assert.equal(scroll.props.refreshControl.type, 'RefreshControl');
      assert.equal(scroll.props.refreshControl.props.refreshing, false);
      assert.equal(scroll.props.keyboardShouldPersistTaps, 'handled');
      assert.equal(scroll.props.keyboardDismissMode, 'on-drag');
      assert.equal(scroll.props.contentContainerStyle.flexGrow, 1);
      act(() => scroll.props.refreshControl.props.onRefresh());
      assert.deepEqual(h.log.refreshes, ['focus', 'pull']);
      h.set(() => { h.store.refreshing = true; });
      assert.equal(h.by('pantry-no-match-scroll').props.refreshControl.props.refreshing, true);
    } finally { h.unmount(); }
  });

  test(`KAN-294: the ${name} no-match scroll frame ends above the keyboard (KAN-184)`, () => {
    const h = render(mixed());
    try {
      enter(h);
      const frame = () => flat(h.by('pantry-no-match-scroll').props.style).marginBottom || 0;
      assert.equal(frame(), 0);
      act(() => h.log.emit('keyboardDidShow', { endCoordinates: { height: 300, screenY: 10 } }));
      assert.equal(frame(), 50);
    } finally { h.unmount(); }
  });

  test(`KAN-294: with a load error the ${name} no-match view shows the retry hint and a pull retries`, () => {
    const h = render(mixed());
    try {
      enter(h);
      h.set(() => { h.store.refreshError = 'err_load_items'; });
      assert.equal(h.has(id), true);
      assert.equal(h.has('pantry-refresh-error'), true);
      assert.equal(h.by('pantry-refresh-hint').props.children, 'refresh_error_hint');
      act(() => h.by('pantry-no-match-scroll').props.refreshControl.props.onRefresh());
      assert.deepEqual(h.log.refreshes, ['focus', 'pull']);
    } finally { h.unmount(); }
  });
}

// KAN-214 (UX-65): a hint on the Pantry points to the Shopping tab's bulk action while that action is offered.
const hintOn = (items, shopping = { items: [], error: null }) => {
  const h = render(items);
  h.set(() => { h.store.shopping = shopping; });
  return h;
};
test('the restock hint shows with Low or out on and a Low or out item not on the shopping list', () => {
  const h = hintOn(mixed());
  try {
    assert.equal(h.has('pantry-restock-hint'), false, 'off while the filter is off');
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-restock-hint'), true);
    assert.equal(h.by('pantry-restock-hint').props.children, 'pantry_restock_hint');
    assert.equal(h.by('pantry-restock-hint').props.numberOfLines, undefined);
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-restock-hint'), false);
  } finally { h.unmount(); }
});
test('the restock hint resolves the owner-approved texts', () => {
  const en0 = render(mixed(), en); const de0 = render(mixed(), de);
  try {
    chip(en0, 'pantry-filter-restock'); chip(de0, 'pantry-filter-restock');
    assert.equal(en0.by('pantry-restock-hint').props.children, 'Tip: on the Shopping tab you can add all low and out items at once.');
    assert.equal(de0.by('pantry-restock-hint').props.children, 'Tipp: Auf dem Tab Einkauf kannst du alle knappen und fehlenden Artikel auf einmal hinzufügen.');
  } finally { en0.unmount(); de0.unmount(); }
});
test('the restock hint is absent when nothing is Low or out (no-match view)', () => {
  const h = hintOn(base());
  try {
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-filter-no-match'), true);
    assert.equal(h.has('pantry-restock-hint'), false);
  } finally { h.unmount(); }
});
test('the restock hint is absent when every Low or out item is already open on the shopping list', () => {
  const open = [{ id: 's1', name: 'Milk', is_checked: false, pantry_item_id: '1' }, { id: 's3', name: 'Eggs', is_checked: false, pantry_item_id: '3' }];
  const h = hintOn(mixed(), { items: open, error: null });
  try {
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-restock-hint'), false);
    h.set(() => { h.store.shopping = { items: open.slice(0, 1), error: null }; });
    assert.equal(h.has('pantry-restock-hint'), true, 'one Low or out item is still missing from the list');
  } finally { h.unmount(); }
});
test('the restock hint judges all pantry items, not only the rows the filters leave', () => {
  const h = hintOn([mk('1', 'Milk', 'low'), mk('3', 'Eggs', 'out', 'bakery'), mk('4', 'Rice', 'in_stock', 'pantry')], { items: [{ id: 's1', name: 'Milk', is_checked: false, pantry_item_id: '1' }], error: null });
  try {
    chip(h, 'pantry-filter-restock');
    pick(h, 'pantry-filter-dairy');
    assert.deepEqual(h.ids(), ['1'], 'Eggs is outside this category but not on the list');
    assert.equal(h.has('pantry-restock-hint'), true);
  } finally { h.unmount(); }
});
test('the restock hint is absent while the shopping list is unavailable', () => {
  const h = hintOn(mixed(), { items: [], error: 'err_load_shopping' });
  try {
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-restock-hint'), false);
  } finally { h.unmount(); }
});
test('the restock hint is absent while a pantry refresh failed', () => {
  const h = hintOn(mixed());
  try {
    chip(h, 'pantry-filter-restock');
    assert.equal(h.has('pantry-restock-hint'), true);
    h.set(() => { h.store.refreshError = 'err_refresh'; });
    assert.equal(h.has('pantry-restock-hint'), false);
  } finally { h.unmount(); }
});
