const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

const fab = load('lib/fab-visibility.ts');
const theme = load('lib/theme.ts');

// Feeds a scroll path through the reducer (content 2000, frame 800 unless given); returns `visible` after each step.
const run = (path, content = 2000, frame = 800) => {
  let s = fab.initialFabScroll;
  return path.map(y => { s = fab.nextFabScroll(s, y, content, frame); return s.visible; });
};

test('UX-03 reducer: hides once the list has gone down 24 dp from where the run started, not before', () => {
  let s = { visible: true, lastY: 100, anchorY: 100, dir: 1 };
  s = fab.nextFabScroll(s, 123, 2000, 800);
  assert.equal(s.visible, true);
  s = fab.nextFabScroll(s, 124, 2000, 800);
  assert.equal(s.visible, false);
});

test('UX-03 reducer: many small down moves add up to the 24 dp', () => {
  let s = { visible: true, lastY: 100, anchorY: 100, dir: 1 };
  const seen = [110, 120, 123, 124, 140].map(y => { s = fab.nextFabScroll(s, y, 2000, 800); return s.visible; });
  assert.deepEqual(seen, [true, true, true, false, false]);
});

test('UX-03 reducer: shows after an upward move of 8 dp, not before', () => {
  let s = { visible: false, lastY: 500, anchorY: 300, dir: 1 };
  s = fab.nextFabScroll(s, 493, 2000, 800);
  assert.equal(s.visible, false);
  s = fab.nextFabScroll(s, 492, 2000, 800);
  assert.equal(s.visible, true);
});

test('UX-03 reducer: a turn restarts the measurement from the turning point', () => {
  // Down to 230 (hidden), up to 222 (8 dp: shown), then 23 dp down from the turn stays visible and 24 hides.
  assert.deepEqual(run([200, 230, 222, 245]), [false, false, true, true]);
  assert.deepEqual(run([200, 230, 222, 246]), [false, false, true, false]);
});

test('UX-03 reducer: always visible near the top (offset below 24)', () => {
  assert.deepEqual(run([300, 400, 23]), [false, false, true]);
  assert.deepEqual(run([0, 10, 23]), [true, true, true]);
  // Only the top rule shows this: a 7 dp up move (below SHOW_AFTER) inside the top zone.
  assert.deepEqual(run([28, 21]), [false, true]);
});

test('UX-03 reducer: always visible when the content does not exceed the frame', () => {
  assert.deepEqual(run([0, 50, 100, 150], 800, 800), [true, true, true, true]);
  assert.deepEqual(run([0, 50, 100, 150], 500, 800), [true, true, true, true]);
  // The list shrinks to fit after being hidden: shown again, and the old position is forgotten. The state reset is
  // what the `range > 0` guard adds: the visibility alone would also follow from the clamp and the top rule.
  const s = fab.nextFabScroll({ visible: false, lastY: 400, anchorY: 100, dir: 1 }, 400, 700, 800);
  assert.deepEqual(s, fab.initialFabScroll);
});

test('UX-03 reducer: an unknown (NaN) content or frame height resets to the initial state', () => {
  const hidden = { visible: false, lastY: 400, anchorY: 100, dir: 1 };
  assert.deepEqual(fab.nextFabScroll(hidden, 400, NaN, 800), fab.initialFabScroll);
  assert.deepEqual(fab.nextFabScroll(hidden, 400, 2000, NaN), fab.initialFabScroll);
});

test('UX-03 reducer: an iOS bounce past either end is not read as a turn', () => {
  // The scrollable range ends at 1200 (2000 - 800): rebounding from 1250 to 1240 is no upward move.
  assert.deepEqual(run([1000, 1100, 1200, 1250, 1240]), [false, false, false, false, false]);
  // Overscroll above the top reads as the top.
  assert.deepEqual(run([300, 400, -40]), [false, false, true]);
});

// ---- the screen ----

function screen({ screenReader = false, reduceMotion = false, items = ['a', 'b', 'c'], overlap = 0, filter = null } = {}) {
  const log = { timings: [], values: [], renders: [] };
  const listeners = [];
  class Value { constructor(v) { this.v = v; log.values.push(this); } setValue(v) { this.v = v; } }
  const native = { Text: 'Text', View: 'View', TextInput: 'TextInput', ActivityIndicator: 'Spinner', Pressable: 'Pressable', Modal: 'Modal',
    Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove: () => {} }) },
    Keyboard: { dismiss: () => {}, addListener: () => ({ remove: () => {} }) }, StyleSheet: { create: s => s, absoluteFill: {} },
    useWindowDimensions: () => ({ width: 400, height: 800 }), findNodeHandle: () => null,
    RefreshControl: 'RefreshControl', ScrollView: 'ScrollView',
    FlatList: props => React.createElement('FlatList', props, props.data.map(item => React.createElement(React.Fragment, { key: props.keyExtractor(item) }, props.renderItem({ item })))),
    Animated: { View: props => { log.renders.push(props.pointerEvents); return React.createElement('AnimatedView', props); }, Value, timing: (v, cfg) => ({ start: () => { log.timings.push(cfg); v.setValue(cfg.toValue); } }) },
    AccessibilityInfo: { setAccessibilityFocus: () => {},
      isScreenReaderEnabled: () => Promise.resolve(screenReader), isReduceMotionEnabled: () => Promise.resolve(reduceMotion),
      addEventListener: (name, cb) => { const l = { name, cb }; listeners.push(l); return { remove: () => listeners.splice(listeners.indexOf(l), 1) }; } } };
  const t = key => key;
  const expoRouter = { useFocusEffect: cb => React.useEffect(() => cb(), [cb]), useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }),
    useScrollToTop: () => {}, router: { navigate: () => {} } };
  const { default: Screen } = load('app/(tabs)/index.tsx', {
    'react-native': native, 'expo-router': expoRouter, '@expo/vector-icons': { Ionicons: 'Icon' }, '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/InlineError': { InlineError: 'InlineError' }, '@/components/Button': { Button: 'Button' },
    '@/components/PantryItem': { PantryItem: 'Row' }, '@/components/StatusSelector': { StatusSelector: 'Selector' },
    '@/components/SearchField': { SearchField: 'SearchField' }, '@/components/FilterSheet': { FilterSheet: 'FilterSheet' },
    '@/hooks/useItemMutation': { useItemMutation: () => ({ busy: false, run: async () => {} }) },
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ invalidate: () => {} }), notice: () => {} },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, refreshError: null }) },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => overlap },
    '@/hooks/useSingleOpen': { useSingleOpen: () => { const go = () => {}; go.isLocked = () => false; return go; } },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/hooks/useFabVisibility': load('hooks/useFabVisibility.ts', { 'react-native': native }),
    '@/lib/pantry-data': { PANTRY_STATUS_CONFLICT: 'c', PANTRY_STATUS_UNKNOWN: 'u', itemSaveErrorKey: () => 'k' },
    '@/lib/pantry-shopping': { planSingleRestock: () => ({ kind: 'skip' }), cartIsActive: () => false, restockOutcome: () => 'added' },
    '@/lib/shopping-data': { hasOpenShoppingEntry: () => false, isUnconfirmedWrite: () => false, shoppingErrorKey: () => 'k' },
    '@/lib/pantry-search': { filterPantryItems: (list, f) => (filter && f.query === filter.query ? [] : list) },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ householdId: 'h', items: items.map(id => ({ id, name: id, category: 'dairy', status: 'in_stock' })), loading: false, error: null,
      retry: () => {}, refresh: () => {}, refreshing: false, refreshError: null, setItemStatus: async () => ({}), isUnconfirmed: () => false }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen), { createNodeMock: () => ({}) }); });
  const wrap = () => renderer.root.findByType('AnimatedView');
  const scroll = (y, content = 2000, frame = 800) => act(() => renderer.root.findByType('FlatList').props.onScroll(
    { nativeEvent: { contentOffset: { y }, contentSize: { height: content }, layoutMeasurement: { height: frame } } }));
  return { log, listeners, renderer, wrap, scroll, settle: () => act(async () => {}), unmount: () => act(() => renderer.unmount()) };
}

const props = w => ({ pe: w.props.pointerEvents, hidden: w.props.accessibilityElementsHidden, imp: w.props.importantForAccessibility });
const SHOWN = { pe: 'box-none', hidden: false, imp: 'auto' };
const HIDDEN = { pe: 'none', hidden: true, imp: 'no-hide-descendants' };

test('UX-03: the Add button is visible at first and the list reports scrolls every frame', async () => {
  const h = screen();
  try {
    await h.settle();
    assert.deepEqual(props(h.wrap()), SHOWN);
    assert.equal(h.renderer.root.findByType('FlatList').props.scrollEventThrottle, 16);
    assert.equal(h.renderer.root.findByProps({ testID: 'pantry-fab-add' }).props.accessibilityLabel, 'item_add_button');
  } finally { h.unmount(); }
});

test('UX-03: a scroll down hides the button (off screen, untappable, out of the accessibility tree) and a scroll up shows it', async () => {
  const h = screen();
  try {
    await h.settle();
    h.scroll(100); h.scroll(130);
    assert.deepEqual(props(h.wrap()), HIDDEN);
    const slide = h.log.values[0];
    assert.equal(slide.v, 56 + theme.spacing.xl, 'slid down by its own height plus the bottom offset');
    assert.equal(h.log.timings.at(-1).useNativeDriver, true);
    h.scroll(120);
    assert.deepEqual(props(h.wrap()), SHOWN);
    assert.equal(slide.v, 0);
  } finally { h.unmount(); }
});

test('UX-03: a screen reader keeps the button visible, and turning it on mid-scroll brings it back', async () => {
  const on = screen({ screenReader: true });
  try {
    await on.settle();
    on.scroll(100); on.scroll(400);
    assert.deepEqual(props(on.wrap()), SHOWN);
  } finally { on.unmount(); }
  const later = screen();
  try {
    await later.settle();
    later.scroll(100); later.scroll(400);
    assert.deepEqual(props(later.wrap()), HIDDEN);
    act(() => later.listeners.filter(l => l.name === 'screenReaderChanged').forEach(l => l.cb(true)));
    assert.deepEqual(props(later.wrap()), SHOWN);
  } finally { later.unmount(); }
});

test('UX-03: reduce motion switches the position without an animation', async () => {
  const h = screen({ reduceMotion: true });
  try {
    await h.settle();
    h.scroll(100); h.scroll(400);
    assert.deepEqual(props(h.wrap()), HIDDEN);
    assert.equal(h.log.values[0].v, 56 + theme.spacing.xl);
    assert.equal(h.log.timings.length, 0);
  } finally { h.unmount(); }
});

test('UX-03: a list that does not scroll keeps the button visible, and so does the empty pantry', async () => {
  const short = screen();
  try {
    await short.settle();
    short.scroll(100, 700, 800); short.scroll(130, 700, 800);
    assert.deepEqual(props(short.wrap()), SHOWN);
  } finally { short.unmount(); }
  const empty = screen({ items: [] });
  try {
    await empty.settle();
    assert.deepEqual(props(empty.wrap()), SHOWN);
    assert.equal(empty.renderer.root.findAllByType('FlatList').length, 0);
  } finally { empty.unmount(); }
});

test('UX-03: the accessibility listeners are removed on unmount', async () => {
  const h = screen();
  await h.settle();
  assert.equal(h.listeners.length, 2);
  h.unmount();
  assert.equal(h.listeners.length, 0);
});

test('UX-03: the hidden distance includes the keyboard lift', async () => {
  const h = screen({ overlap: 120 });
  try {
    await h.settle();
    h.scroll(100); h.scroll(400);
    assert.equal(h.log.values[0].v, 56 + theme.spacing.xl + 120);
  } finally { h.unmount(); }
});

test('UX-03: the button shows again at the top after the list unmounts and remounts', async () => {
  const h = screen({ filter: { query: 'zzz' } });
  try {
    await h.settle();
    h.scroll(100); h.scroll(400);
    assert.deepEqual(props(h.wrap()), HIDDEN);
    act(() => h.renderer.root.findByType('SearchField').props.onChangeText('zzz'));
    assert.equal(h.renderer.root.findAllByType('FlatList').length, 0);
    assert.deepEqual(props(h.wrap()), SHOWN);
    act(() => h.renderer.root.findByType('SearchField').props.onChangeText(''));
    // The remounted list reports its (empty) first layout at offset 0: still shown.
    act(() => h.renderer.root.findByType('FlatList').props.onLayout({ nativeEvent: { layout: { height: 800 } } }));
    act(() => h.renderer.root.findByType('FlatList').props.onContentSizeChange(400, 2000));
    assert.deepEqual(props(h.wrap()), SHOWN);
  } finally { h.unmount(); }
});

test('UX-03: no slide when the list comes back after a hidden button (the first render is already visible)', async () => {
  const h = screen({ filter: { query: 'zzz' } });
  try {
    await h.settle();
    h.scroll(100); h.scroll(400);
    const offscreen = 56 + theme.spacing.xl;
    const staleScroll = h.renderer.root.findByType('FlatList').props.onScroll;
    act(() => h.renderer.root.findByType('SearchField').props.onChangeText('zzz'));
    assert.deepEqual(props(h.wrap()), SHOWN);
    // A late event from the unmounted list lands while the no-match state is shown: it must not survive the return.
    act(() => staleScroll({ nativeEvent: { contentOffset: { y: 700 }, contentSize: { height: 2000 }, layoutMeasurement: { height: 800 } } }));
    h.log.timings.length = 0;
    h.log.renders.length = 0;
    act(() => h.renderer.root.findByType('SearchField').props.onChangeText(''));
    assert.equal(h.renderer.root.findAllByType('FlatList').length, 1);
    assert.deepEqual(h.log.renders, ['box-none'], 'every committed render after the switch is visible');
    assert.equal(h.log.timings.some(c => c.toValue === offscreen), false, 'no animation toward off screen');
  } finally { h.unmount(); }
});

test('UX-03: the initial scroll state is frozen', () => {
  assert.equal(Object.isFrozen(fab.initialFabScroll), true);
});

const geometry = load('lib/fab-geometry.ts');
const fabStyle = h => {
  const btn = h.renderer.root.findByProps({ testID: 'pantry-fab-add' });
  // style is a function of { pressed }; flatten the unpressed result
  return Object.assign({}, ...[].concat(btn.props.style({ pressed: false })).filter(Boolean));
};

test('KAN-215: the list bottom clears the Add button by a margin, derived from its geometry', () => {
  assert.equal(geometry.LIST_BOTTOM_CLEARANCE, geometry.FAB_SIZE + geometry.FAB_OFFSET + geometry.FAB_CLEARANCE_MARGIN);
  assert.ok(geometry.FAB_CLEARANCE_MARGIN > 0);
  const h = screen();
  try {
    const list = h.renderer.root.findByType('FlatList');
    assert.equal(list.props.contentContainerStyle.paddingBottom, geometry.LIST_BOTTOM_CLEARANCE);
    const style = fabStyle(h);
    assert.equal(style.bottom, geometry.FAB_OFFSET);
    assert.equal(style.height, geometry.FAB_SIZE);
  } finally { h.unmount(); }
});

test('KAN-215: with the keyboard open the padding stays and the overlap moves list and button together', () => {
  const h = screen({ overlap: 300 });
  try {
    const list = h.renderer.root.findByType('FlatList');
    assert.equal(list.props.style.marginBottom, 300);
    assert.equal(list.props.contentContainerStyle.paddingBottom, geometry.LIST_BOTTOM_CLEARANCE);
    assert.equal(fabStyle(h).bottom, geometry.FAB_OFFSET + 300);
  } finally { h.unmount(); }
});

test('KAN-215: empty and no-match states get no clearance padding', () => {
  const noPadding = h => {
    const scrolls = h.renderer.root.findAllByType('ScrollView');
    assert.ok(scrolls.length > 0);
    for (const s of scrolls) assert.equal([].concat(s.props.contentContainerStyle).filter(Boolean).some(st => st.paddingBottom != null), false);
  };
  const empty = screen({ items: [] });
  try { noPadding(empty); } finally { empty.unmount(); }
  const none = screen({ filter: { query: 'x' } });
  try {
    act(() => none.renderer.root.findByType('SearchField').props.onChangeText('x'));
    assert.equal(none.renderer.root.findAllByType('FlatList').length, 0);
    noPadding(none);
  } finally { none.unmount(); }
});
