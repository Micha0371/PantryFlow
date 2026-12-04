const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// UX-52 / KAN-191: the pantry Filters sheet (option b), as a component.
const theme = load('lib/theme.ts');
const t = key => key;
const InsetsContext = React.createContext(null);
const flat = style => [].concat(style).flat().reduce((a, s) => ({ ...a, ...s }), {});
const mount = (overrides = {}, insets = null) => {
  const focused = [];
  const calls = { change: [], notOnList: 0, clear: 0, close: 0 };
  const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', Modal: 'Modal', ScrollView: 'ScrollView',
    StyleSheet: { create: s => s, absoluteFill: {} }, useWindowDimensions: () => ({ width: 400, height: 800 }),
    AccessibilityInfo: { setAccessibilityFocus: handle => focused.push(handle) }, findNodeHandle: node => node.id };
  const { FilterSheet } = load('components/FilterSheet.tsx', { 'react-native': native, '@/lib/theme': theme,
    '@/lib/i18n': { useTranslation: () => ({ t }) }, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaInsetsContext: InsetsContext } });
  const returnFocusTo = { current: { id: 'pantry-filter-open' } };
  const props = { open: true, title: 'sheet_title', onClose: () => { calls.close += 1; }, categories: ['dairy', 'bakery'], category: 'all',
    onCategoryChange: key => calls.change.push(key), showNotOnList: true, notOnList: false,
    onNotOnListChange: () => { calls.notOnList += 1; }, onClearAll: () => { calls.clear += 1; }, returnFocusTo, ...overrides };
  let renderer;
  const wrap = p => React.createElement(InsetsContext.Provider, { value: insets }, React.createElement(FilterSheet, p));
  const draw = p => act(() => { renderer.update(wrap(p)); });
  act(() => { renderer = create(wrap(props), { createNodeMock: el => ({ id: el.props.testID }) }); });
  const by = id => renderer.root.findByProps({ testID: id });
  const has = id => renderer.root.findAllByProps({ testID: id }).length > 0;
  return { renderer, props, calls, focused, by, has, draw, unmount: () => act(() => renderer.unmount()) };
};

test('the sheet is a slide-up modal that closes on Back and on a scrim tap, and is hidden while closed', () => {
  const h = mount();
  try {
    const modal = h.renderer.root.findByType('Modal');
    assert.equal(modal.props.transparent, true);
    assert.equal(modal.props.animationType, 'slide');
    act(() => modal.props.onRequestClose());
    act(() => h.by('pantry-filter-scrim').props.onPress());
    assert.equal(h.calls.close, 2);
    assert.equal(h.by('pantry-filter-sheet').props.accessibilityViewIsModal, true);
    h.draw({ ...h.props, open: false });
    assert.equal(h.renderer.root.findAllByType('Modal').length, 0);
  } finally { h.unmount(); }
});

test('title, sections and radios: All plus the present categories with checked state and 48 dp rows', () => {
  const h = mount({ category: 'bakery' });
  try {
    assert.equal(h.by('pantry-filter-title').findByType('Text').props.children, 'sheet_title');
    assert.deepEqual(['all', 'dairy', 'bakery'].map(k => h.by(`pantry-filter-${k}`).props.accessibilityState.checked), [false, false, true]);
    assert.equal(h.by('pantry-filter-dairy').props.accessibilityRole, 'radio');
    assert.equal(h.by('pantry-filter-dairy').props.accessibilityLabel, 'cat_dairy');
    assert.equal(h.by('pantry-filter-all').props.accessibilityLabel, 'filter_all');
    const style = [].concat(h.by('pantry-filter-dairy').props.style({ pressed: false })).flat().reduce((a, s) => ({ ...a, ...s }), {});
    assert.ok(style.minHeight >= 48);
    const texts = h.renderer.root.findAllByType('Text').map(n => n.props.children).flat();
    assert.ok(texts.includes('item_category'));
    assert.ok(texts.includes('filter_section_list'));
    act(() => h.by('pantry-filter-dairy').props.onPress());
    assert.deepEqual(h.calls.change, ['dairy']);
    assert.equal(h.calls.close, 0, 'picking leaves the sheet open');
  } finally { h.unmount(); }
});

test('the checkbox shows only with the cart, the category section only with options', () => {
  const h = mount({ showNotOnList: false, categories: [] });
  try {
    assert.equal(h.has('pantry-filter-not-on-list'), false);
    assert.equal(h.has('pantry-filter-all'), false);
    assert.equal(h.has('pantry-filter-clear-all'), true);
    h.draw({ ...h.props, showNotOnList: true, notOnList: true });
    const box = h.by('pantry-filter-not-on-list');
    assert.equal(box.props.accessibilityRole, 'checkbox');
    assert.equal(box.props.accessibilityState.checked, true);
    act(() => box.props.onPress());
    assert.equal(h.calls.notOnList, 1);
  } finally { h.unmount(); }
});

test('Clear all and Done are buttons; Done closes, Clear all keeps the sheet open', () => {
  const h = mount();
  try {
    const clear = h.by('pantry-filter-clear-all');
    const done = h.by('pantry-filter-done');
    assert.equal(clear.props.accessibilityRole, 'button');
    assert.equal(done.props.accessibilityRole, 'button');
    assert.equal(clear.props.accessibilityLabel, 'filter_clear_all');
    assert.equal(done.props.accessibilityLabel, 'common_done');
    act(() => clear.props.onPress());
    assert.deepEqual([h.calls.clear, h.calls.close], [1, 0]);
    act(() => done.props.onPress());
    assert.equal(h.calls.close, 1);
  } finally { h.unmount(); }
});

test('the content scrolls and the buttons sit outside the scroller so they stay reachable', () => {
  const h = mount();
  try {
    const scroller = h.renderer.root.findByType('ScrollView');
    assert.equal(scroller.findAllByProps({ testID: 'pantry-filter-done' }).length, 0);
    assert.equal(scroller.findAllByProps({ testID: 'pantry-filter-all' }).length > 0, true);
  } finally { h.unmount(); }
});

test('focus goes to the title on open and returns to the Filters button on close', () => {
  const h = mount();
  try {
    assert.deepEqual(h.focused, ['pantry-filter-title']);
    h.draw({ ...h.props, open: false });
    assert.deepEqual(h.focused, ['pantry-filter-title', 'pantry-filter-open']);
  } finally { h.unmount(); }
});

test('the buttons clear the bottom inset (gesture bar or 3-button navigation), with a fallback without a provider', () => {
  const withInset = mount({}, { top: 0, bottom: 24, left: 0, right: 0 });
  try {
    const buttons = withInset.by('pantry-filter-done').parent;
    assert.equal(flat(buttons.props.style).paddingBottom, theme.spacing.lg + 24);
  } finally { withInset.unmount(); }
  const without = mount();
  try {
    assert.equal(flat(without.by('pantry-filter-done').parent.props.style).paddingBottom, theme.spacing.lg);
  } finally { without.unmount(); }
});

test('the section headings are not read twice: the group label carries the name, the visible heading is hidden', () => {
  const h = mount();
  try {
    const group = h.renderer.root.findAll(n => n.props.accessibilityRole === 'radiogroup')[0];
    assert.equal(group.props.accessibilityLabel, 'item_category');
    const heading = group.findAllByType('Text').find(n => n.props.children === 'item_category');
    assert.equal(heading.props.importantForAccessibility, 'no');
    assert.equal(heading.props.accessible, false);
    // The Not on the list checkbox has no group label, so its heading stays readable.
    const list = h.by('pantry-filter-not-on-list').parent;
    const listHeading = list.findAllByType('Text').find(n => n.props.children === 'filter_section_list');
    assert.notEqual(listHeading.props.importantForAccessibility, 'no');
  } finally { h.unmount(); }
});

test('title and testIDPrefix are parameters: the shopping sheet shares the component and keeps the pantry ids away (KAN-195)', () => {
  const h = mount({ title: 'shopping_filter_title', testIDPrefix: 'shopping-filter', showNotOnList: false });
  try {
    assert.equal(h.by('shopping-filter-title').findByType('Text').props.children, 'shopping_filter_title');
    for (const id of ['modal', 'scrim', 'sheet', 'all', 'dairy', 'bakery', 'clear-all', 'done']) assert.equal(h.has(`shopping-filter-${id}`), true, id);
    assert.equal(h.renderer.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('pantry-filter')).length, 0);
    assert.equal(h.has('shopping-filter-not-on-list'), false);
    h.by('shopping-filter-dairy').props.onPress();
    h.by('shopping-filter-clear-all').props.onPress();
    h.by('shopping-filter-done').props.onPress();
    assert.deepEqual([h.calls.change, h.calls.clear, h.calls.close], [['dairy'], 1, 1]);
  } finally { h.unmount(); }
});

test('without a testIDPrefix the ids stay the pantry ones', () => {
  const h = mount();
  try {
    assert.equal(h.has('pantry-filter-sheet'), true);
    assert.equal(h.has('pantry-filter-done'), true);
  } finally { h.unmount(); }
});
