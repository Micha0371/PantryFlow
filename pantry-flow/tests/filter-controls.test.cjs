const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-195 / KAN-153: the shared Filters button and chips keep 48 dp targets, and the row they sit in wraps.
const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', StyleSheet: { create: s => s } };
const flat = style => [].concat(style).flat().filter(Boolean).reduce((a, s) => ({ ...a, ...s }), {});
const controls = load('components/FilterControls.tsx', { 'react-native': native, '@/lib/theme': load('lib/theme.ts'),
  '@/lib/i18n': { useTranslation: () => ({ t: key => key }) }, '@expo/vector-icons': { Ionicons: 'Icon' } });

test('the Filters button, the active-filter chip and the Low-or-out chip style are at least 48 dp high', () => {
  let renderer;
  act(() => { renderer = create(React.createElement(React.Fragment, null,
    React.createElement(controls.FilterButton, { count: 2, onPress: () => {}, testIDPrefix: 'x-filter' }),
    React.createElement(controls.ActiveFilterChip, { label: 'Dairy', onRemove: () => {}, testID: 'x-chip' }))); });
  try {
    const pressables = renderer.root.findAllByType('Pressable');
    assert.equal(pressables.length, 2, 'the button and the chip, found through the real components');
    for (const p of pressables) assert.ok(flat(p.props.style).minHeight >= 48, String(p.props.testID));
  } finally { act(() => renderer.unmount()); }
  // The pantry's Low-or-out chip is drawn with these styles.
  assert.ok(controls.filterChipStyles.chip.minHeight >= 48);
  assert.ok(flat([controls.filterChipStyles.chip, controls.filterChipStyles.chipIdle]).minHeight >= 48);
});

test('the filter row wraps, so a chip drops to the next line at large font instead of scrolling', () => {
  assert.equal(controls.filterRowStyle.flexWrap, 'wrap');
  assert.equal(controls.filterRowStyle.flexDirection, 'row');
});
