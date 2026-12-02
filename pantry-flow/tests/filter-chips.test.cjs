const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-153: the shared filter row. One horizontally scrolling radio group of 48 dp chips.
// Each render gets its own component instance and scroll log, so no test shares state with another.
function setup() {
  const scrolls = [];
  const ScrollView = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({ scrollTo: arg => scrolls.push(arg) }));
    return React.createElement('ScrollView', props);
  });
  const { FilterChips } = load('components/FilterChips.tsx', {
    'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', ScrollView, StyleSheet: { create: s => s, flatten: s => s } },
    '@/lib/theme': load('lib/theme.ts'),
  });
  return { scrolls, FilterChips };
}
const flat = style => [style].flat(Infinity).filter(Boolean).reduce((acc, s) => ({ ...acc, ...s }), {});

function render(props, FilterChips = setup().FilterChips) {
  let renderer;
  act(() => { renderer = create(React.createElement(FilterChips, { options: ['all', 'dairy', 'bakery'], value: 'all',
    onChange: () => {}, labelFor: k => `L:${k}`, accessibilityLabel: 'Group', testIDPrefix: 'f', ...props })); });
  return renderer;
}

test('one horizontal scrolling radio group named for screen readers', () => {
  const r = render({});
  try {
    const row = r.root.findByType('ScrollView');
    assert.equal(row.props.horizontal, true);
    assert.equal(row.props.accessibilityRole, 'radiogroup');
    assert.equal(row.props.accessibilityLabel, 'Group');
    assert.equal(row.props.keyboardShouldPersistTaps, 'handled');
  } finally { act(() => r.unmount()); }
});

test('chips are 48 dp radios, the selected one is checked, and a tap reports its key', () => {
  const picked = [];
  const r = render({ value: 'dairy', onChange: k => picked.push(k) });
  try {
    const chips = r.root.findAllByType('Pressable');
    assert.deepEqual(chips.map(c => c.props.testID), ['f-all', 'f-dairy', 'f-bakery']);
    for (const c of chips) {
      assert.equal(c.props.accessibilityRole, 'radio');
      assert.ok(flat(c.props.style).minHeight >= 48);
    }
    assert.deepEqual(chips.map(c => c.props.accessibilityState.checked), [false, true, false]);
    assert.deepEqual(chips.map(c => c.findByType('Text').children[0]), ['L:all', 'L:dairy', 'L:bakery']);
    act(() => chips[2].props.onPress());
    assert.deepEqual(picked, ['bakery']);
  } finally { act(() => r.unmount()); }
});

test('the selected chip is scrolled into view once its position is known', () => {
  const { scrolls, FilterChips } = setup();
  const r = render({ value: 'bakery' }, FilterChips);
  try {
    const chips = r.root.findAllByType('Pressable');
    act(() => chips[2].props.onLayout({ nativeEvent: { layout: { x: 300, width: 80 } } }));
    assert.ok(scrolls.length >= 1);
    assert.ok(scrolls.at(-1).x > 0 && scrolls.at(-1).x <= 300);
  } finally { act(() => r.unmount()); }
});

test('toggles come first as checkbox chips of 48 dp with their own state and press', () => {
  const pressed = [];
  const toggles = [
    { key: 'restock', label: 'Low or out', on: true, onPress: () => pressed.push('restock') },
    { key: 'off', label: 'Not on the list', on: false, onPress: () => pressed.push('off') },
  ];
  const r = render({ toggles });
  try {
    const chips = r.root.findAllByType('Pressable');
    assert.deepEqual(chips.map(c => c.props.testID), ['f-restock', 'f-off', 'f-all', 'f-dairy', 'f-bakery']);
    assert.deepEqual(chips.map(c => c.props.accessibilityRole), ['checkbox', 'checkbox', 'radio', 'radio', 'radio']);
    assert.deepEqual(chips.slice(0, 2).map(c => c.props.accessibilityState.checked), [true, false]);
    assert.deepEqual(chips.slice(0, 2).map(c => c.findByType('Text').children[0]), ['Low or out', 'Not on the list']);
    assert.ok(flat(chips[0].props.style).minHeight >= 48);
    act(() => chips[1].props.onPress());
    assert.deepEqual(pressed, ['off']);
    assert.equal(chips[2].props.accessibilityState.checked, true, 'a toggle does not change the radio value');
  } finally { act(() => r.unmount()); }
});

test('toggles are optional', () => {
  const r = render({});
  try {
    assert.equal(r.root.findAllByProps({ accessibilityRole: 'checkbox' }).length, 0);
  } finally { act(() => r.unmount()); }
});

test('EN and DE carry the filter texts', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  for (const key of ['filter_all', 'shopping_filter_label', 'filter_show_all', 'pantry_filter_label', 'pantry_filter_restock', 'pantry_filter_not_on_list']) {
    assert.ok(en[key] && de[key], key);
    assert.notEqual(en[key], de[key]);
  }
  // The approved strings, pinned exactly.
  const approved = {
    filter_all: ['All', 'Alle'],
    shopping_filter_label: ['Filter by category', 'Nach Kategorie filtern'],
    filter_show_all: ['Show all', 'Alle anzeigen'],
    pantry_filter_label: ['Filter pantry', 'Vorrat filtern'],
    pantry_filter_restock: ['Low or out', 'Knapp oder leer'],
    pantry_filter_not_on_list: ['Not on the list', 'Nicht auf der Liste'],
  };
  for (const [key, [e, d]] of Object.entries(approved)) {
    assert.equal(en[key], e, key);
    assert.equal(de[key], d, key);
  }
});
