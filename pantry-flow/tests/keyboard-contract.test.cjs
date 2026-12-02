const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

test('category chips are no scroll responder, so the form ScrollView alone decides the first tap with the keyboard open', () => {
  const { OptionChips } = load('components/OptionChips.tsx', {
    'react-native': { Pressable: 'Pressable', View: 'View', Text: 'Text',
      StyleSheet: { create: value => value } },
    '@/lib/theme': load('lib/theme.ts'),
  });
  let view;
  try {
    act(() => { view = create(React.createElement(OptionChips, {
      options: ['other', 'dairy'], value: 'other', onChange: () => {}, labelFor: value => value,
    })); });
    // KAN-120: the chips wrap in a plain View. The nested horizontal ScrollView that needed
    // keyboardShouldPersistTaps is gone; the enclosing form ScrollView keeps 'handled'.
    assert.equal(view.root.findAllByType('ScrollView').length, 0);
  } finally { if (view) act(() => view.unmount()); }
});
