const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

const { ShoppingItem } = load('components/ShoppingItem.tsx', {
  'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: s => s } },
  '@expo/vector-icons': { Ionicons: 'Icon' },
  '@/lib/theme': load('lib/theme.ts'),
  '@/lib/i18n': { useTranslation: () => ({ t: key => key }) },
});

const item = (over = {}) => ({ id: 'i1', household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: false,
  completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const flat = style => [style].flat(Infinity).filter(Boolean).reduce((acc, s) => ({ ...acc, ...s }), {});

function render(props) {
  let renderer;
  act(() => { renderer = create(React.createElement(ShoppingItem, props)); });
  return renderer;
}
const withRow = (props, fn) => {
  const r = render(props);
  try { fn(r.root); } finally { act(() => r.unmount()); }
};

test('completed item is a checked, disabled checkbox with a struck-through name', () => {
  withRow({ item: item({ is_checked: true, completed_at: '2026-01-02' }) }, root => {
    const toggle = root.findByProps({ testID: 'shopping-toggle-i1' });
    assert.equal(toggle.props.accessibilityRole, 'checkbox');
    assert.equal(toggle.props.accessibilityLabel, 'Milk');
    assert.deepEqual(toggle.props.accessibilityState, { checked: true, disabled: true });
    assert.equal(root.findByType('Icon').props.name, 'checkmark-circle');
    const name = root.findByType('Text');
    assert.equal(flat(name.props.style).textDecorationLine, 'line-through');
  });
});

test('open item is unchecked with an outline icon and no strike-through', () => {
  withRow({ item: item() }, root => {
    const toggle = root.findByProps({ testID: 'shopping-toggle-i1' });
    assert.equal(toggle.props.accessibilityState.checked, false);
    assert.equal(root.findByType('Icon').props.name, 'ellipse-outline');
    assert.equal(flat(root.findByType('Text').props.style).textDecorationLine, undefined);
  });
});

test('toggle is disabled while pending and enabled otherwise when onToggle is given', () => {
  withRow({ item: item(), onToggle: () => {}, pending: true }, root => {
    const toggle = root.findByProps({ testID: 'shopping-toggle-i1' });
    assert.equal(toggle.props.disabled, true);
    assert.equal(toggle.props.accessibilityState.disabled, true);
  });
  withRow({ item: item(), onToggle: () => {} }, root => {
    const toggle = root.findByProps({ testID: 'shopping-toggle-i1' });
    assert.equal(toggle.props.disabled, false);
    assert.equal(toggle.props.accessibilityState.disabled, false);
  });
});

test('name press target is disabled without onPress and enabled with it', () => {
  withRow({ item: item() }, root => {
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.disabled, true);
  });
  withRow({ item: item(), onPress: () => {} }, root => {
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.disabled, false);
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.accessibilityRole, 'button');
  });
});

test('toggle touch target is at least 44pt including hitSlop', () => {
  withRow({ item: item(), onToggle: () => {} }, root => {
    const toggle = root.findByProps({ testID: 'shopping-toggle-i1' });
    const s = flat(toggle.props.style({ pressed: false }));
    const slop = toggle.props.hitSlop;
    const size = 26 + 2 * s.padding;
    assert.ok(size + slop.left + slop.right >= 44, 'horizontal target');
    assert.ok(size + slop.top + slop.bottom >= 44, 'vertical target');
  });
});

test('G6: the name press target is at least 48 dp tall (KAN-63)', () => {
  withRow({ item: item(), onPress: () => {} }, root => {
    const press = root.findByProps({ testID: 'shopping-item-i1' });
    const s = flat(press.props.style({ pressed: false }));
    assert.ok(s.minHeight >= 48, `minHeight was ${s.minHeight}`);
  });
});

test('a note shows under the name in one muted line and is part of the TalkBack name (KAN-159)', () => {
  withRow({ item: item({ note: '250 g' }), onPress: () => {} }, root => {
    const press = root.findByProps({ testID: 'shopping-item-i1' });
    assert.equal(press.props.accessibilityLabel, 'Milk, 250 g');
    const note = root.findByProps({ testID: 'shopping-item-note-i1' });
    assert.equal(note.props.children, '250 g');
    assert.equal(note.props.numberOfLines, 1);
    assert.equal(note.props.ellipsizeMode, 'tail');
  });
});

test('without a note the row has no note line and keeps the name as its TalkBack name', () => {
  withRow({ item: item({ note: null }), onPress: () => {} }, root => {
    assert.equal(root.findAllByProps({ testID: 'shopping-item-note-i1' }).length, 0);
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.accessibilityLabel, undefined);
  });
});

test('an open and a completed row show a 48 dp remove button with a TalkBack name (KAN-175)', () => {
  for (const over of [{}, { is_checked: true, completed_at: '2026-01-02' }]) {
    withRow({ item: item(over), onRemove: () => {} }, root => {
      const remove = root.findByProps({ testID: 'shopping-remove-i1' });
      assert.equal(remove.props.accessibilityRole, 'button');
      assert.equal(remove.props.accessibilityLabel, 'Milk, shopping_remove');
      const s = flat(remove.props.style({ pressed: false }));
      assert.ok(s.minWidth >= 48 && s.minHeight >= 48, 'touch target');
      assert.equal(root.findAllByType('Icon').at(-1).props.name, 'trash-outline');
    });
  }
});

test('a row without onRemove has no remove button', () => {
  withRow({ item: item() }, root => {
    assert.equal(root.findAllByProps({ testID: 'shopping-remove-i1' }).length, 0);
  });
});

test('the remove button is disabled and busy while the row is pending or removing, and calls onRemove', () => {
  let calls = 0;
  withRow({ item: item(), onRemove: () => { calls++; }, pending: true }, root => {
    const remove = root.findByProps({ testID: 'shopping-remove-i1' });
    assert.equal(remove.props.disabled, true);
    assert.equal(remove.props.accessibilityState.disabled, true);
  });
  withRow({ item: item(), onRemove: () => {}, removeBusy: true }, root => {
    const remove = root.findByProps({ testID: 'shopping-remove-i1' });
    assert.equal(remove.props.disabled, true);
    assert.deepEqual(remove.props.accessibilityState, { disabled: true, busy: true });
  });
  withRow({ item: item(), onRemove: () => { calls++; } }, root => {
    const remove = root.findByProps({ testID: 'shopping-remove-i1' });
    assert.equal(remove.props.disabled, false);
    remove.props.onPress();
    assert.equal(calls, 1);
  });
});

test('the name keeps two lines with the remove button present (KAN-175)', () => {
  withRow({ item: item(), onRemove: () => {}, onPress: () => {} }, root => {
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).findByType('Text').props.numberOfLines, 2);
  });
});

test('the name button carries the edit hint only when it is pressable', () => {
  withRow({ item: item(), onPress: () => {} }, root => {
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.accessibilityHint, 'item_edit_hint');
  });
  withRow({ item: item() }, root => {
    assert.equal(root.findByProps({ testID: 'shopping-item-i1' }).props.accessibilityHint, undefined);
  });
});
