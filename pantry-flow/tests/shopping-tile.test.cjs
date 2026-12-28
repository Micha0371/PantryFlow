const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-319: the Tiles view tile and the List / Tiles switch.
const en = load('lib/i18n/en.ts');
const de = load('lib/i18n/de.ts');
const enStrings = en.en || en.default || en;
const deStrings = de.de || de.default || de;
const { colors } = load('lib/theme.ts');
// Each call has its own mocks, so a test that needs a font scale or records focus calls shares no state.
function loadComponents(fontScale = 1) {
  const focused = [];
  const mocks = {
    'react-native': { Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: s => s },
      useWindowDimensions: () => ({ fontScale }),
      AccessibilityInfo: { setAccessibilityFocus: h => focused.push(h) }, findNodeHandle: n => n?.id ?? null },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': load('lib/theme.ts'),
    '@/lib/i18n': { useTranslation: () => ({ t: key => key }) },
  };
  return { focused,
    ShoppingTile: load('components/ShoppingTile.tsx', mocks).ShoppingTile,
    ShoppingViewSwitch: load('components/ShoppingViewSwitch.tsx', mocks).ShoppingViewSwitch };
}
const { ShoppingTile, ShoppingViewSwitch } = loadComponents();

const item = (over = {}) => ({ id: 'i1', household_id: 'h', pantry_item_id: null, name: 'Milk', note: null,
  is_checked: false, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const flat = style => [style].flat(Infinity).filter(Boolean).reduce((acc, s) => ({ ...acc, ...s }), {});
const styleOf = node => (typeof node.props.style === 'function'
  ? flat(node.props.style({ pressed: false })) : flat(node.props.style));

function withRender(element, fn) {
  let r;
  act(() => { r = create(element); });
  try { fn(r.root); } finally { act(() => r.unmount()); }
}
const visibleText = root => {
  const walk = n => (typeof n === 'string' ? n : n.children.map(walk).join(''));
  return walk(root.findAllByType('Text')[0]);
};
const tile = (props, fn) => withRender(React.createElement(ShoppingTile, props), fn);

test('tile is one checkbox with name and note', () => {
  tile({ item: item({ note: '2 L' }), onToggle: () => {} }, root => {
    const t = root.findByProps({ testID: 'shopping-tile-i1' });
    assert.equal(t.props.accessibilityRole, 'checkbox');
    assert.equal(t.props.accessibilityLabel, 'Milk, 2 L');
    assert.deepEqual(t.props.accessibilityState, { checked: false, disabled: false });
    assert.equal(visibleText(root), 'Milk · 2 L');
    assert.equal(root.findByType('Icon').props.name, 'ellipse-outline');
  });
});

test('open tile note is textMuted, name is text', () => {
  tile({ item: item({ note: '2 L' }), onToggle: () => {} }, root => {
    const [outer, note] = root.findAllByType('Text');
    assert.equal(flat(outer.props.style).color, colors.text);
    assert.equal(flat(note.props.style).color, colors.textMuted);
    assert.equal(visibleText(root), 'Milk · 2 L');
  });
});

test('tile pressed state uses the screen background, no opacity', () => {
  tile({ item: item(), onToggle: () => {} }, root => {
    const s = flat(root.findByProps({ testID: 'shopping-tile-i1' }).props.style({ pressed: true }));
    assert.equal(s.backgroundColor, colors.bg);
    assert.equal(s.opacity, undefined);
  });
});

test('tile without note is labelled by the name', () => {
  tile({ item: item(), onToggle: () => {} }, root => {
    const t = root.findByProps({ testID: 'shopping-tile-i1' });
    assert.equal(t.props.accessibilityLabel, 'Milk');
    assert.equal(visibleText(root), 'Milk');
    assert.equal(root.findAllByType('Text').length, 1);
  });
});

test('tap calls onToggle once; pending disables it', () => {
  let calls = 0;
  tile({ item: item(), onToggle: () => { calls += 1; } }, root => {
    act(() => { root.findByProps({ testID: 'shopping-tile-i1' }).props.onPress(); });
    assert.equal(calls, 1);
  });
  tile({ item: item(), onToggle: () => { calls += 1; }, pending: true }, root => {
    const t = root.findByProps({ testID: 'shopping-tile-i1' });
    assert.equal(t.props.disabled, true);
    assert.equal(t.props.accessibilityState.disabled, true);
  });
  assert.equal(calls, 1);
});

test('checked tile shows the checkmark and stays opaque', () => {
  tile({ item: item({ is_checked: true, completed_at: '2026-01-02' }), onToggle: () => {} }, root => {
    const t = root.findByProps({ testID: 'shopping-tile-i1' });
    assert.equal(t.props.accessibilityState.checked, true);
    assert.equal(root.findByType('Icon').props.name, 'checkmark-circle');
    for (const pressed of [false, true]) {
      const s = flat(t.props.style({ pressed }));
      assert.ok(s.opacity === undefined || s.opacity >= 1, `opacity ${s.opacity} (pressed ${pressed})`);
    }
    const textStyle = flat(root.findAllByType('Text')[0].props.style);
    assert.equal(textStyle.opacity, undefined);
  });
});

test('long name and note are not truncated', () => {
  tile({ item: item({ name: 'N'.repeat(120), note: 'x'.repeat(80) }), onToggle: () => {} }, root => {
    for (const text of root.findAllByType('Text')) {
      assert.equal(text.props.numberOfLines, undefined);
      assert.equal(text.props.ellipsizeMode, undefined);
    }
    const s = styleOf(root.findByProps({ testID: 'shopping-tile-i1' }));
    assert.equal(s.maxWidth, '100%');
    assert.equal(s.flexShrink, 1);
  });
});

test('tile meets 48 dp', () => {
  tile({ item: item(), onToggle: () => {} }, root => {
    const s = styleOf(root.findByProps({ testID: 'shopping-tile-i1' }));
    assert.ok(s.minHeight >= 48);
    assert.ok(s.minWidth >= 48);
  });
});

// KAN-319 F1: a moved tile asks for TalkBack focus when it mounts where it lands.
function mountFocusTile(focusOnMount) {
  const { ShoppingTile: Tile, focused } = loadComponents();
  const calls = [];
  const element = on => React.createElement(Tile, { item: item(), onToggle: () => {}, focusOnMount: on, onFocused: () => calls.push('focused') });
  let r;
  act(() => { r = create(element(focusOnMount), { createNodeMock: () => ({ id: 'tile-node' }) }); });
  return { r, calls, focused, update: on => act(() => r.update(element(on))) };
}

test('tile asks for focus once when it mounts with focusOnMount', () => {
  const { r, calls, focused, update } = mountFocusTile(true);
  try {
    update(true);
    assert.deepEqual(focused, ['tile-node']);
    assert.equal(calls.length, 1);
  } finally { act(() => r.unmount()); }
});

test('tile without focusOnMount never asks for focus', () => {
  const { r, calls, focused } = mountFocusTile(false);
  try {
    assert.deepEqual(focused, []);
    assert.equal(calls.length, 0);
  } finally { act(() => r.unmount()); }
});

test('focusOnMount turning true after mount does nothing', () => {
  const { r, calls, focused, update } = mountFocusTile(false);
  try {
    update(true);
    assert.deepEqual(focused, []);
    assert.equal(calls.length, 0);
  } finally { act(() => r.unmount()); }
});

test('switch marks exactly one segment selected and reports the other on press', () => {
  const seen = [];
  withRender(React.createElement(ShoppingViewSwitch, { value: 'list', onChange: v => seen.push(v) }), root => {
    const group = root.findByProps({ testID: 'shopping-view-switch' });
    assert.equal(group.props.accessibilityRole, 'radiogroup');
    assert.equal(group.props.accessibilityLabel, 'shopping_view_label');
    const list = root.findByProps({ testID: 'shopping-view-list' });
    const tiles = root.findByProps({ testID: 'shopping-view-tiles' });
    assert.equal(list.props.accessibilityRole, 'radio');
    assert.deepEqual(list.props.accessibilityState, { selected: true });
    assert.deepEqual(tiles.props.accessibilityState, { selected: false });
    assert.ok(styleOf(list).minHeight >= 48 && styleOf(tiles).minHeight >= 48);
    act(() => { tiles.props.onPress(); });
    assert.deepEqual(seen, ['tiles']);
  });
  withRender(React.createElement(ShoppingViewSwitch, { value: 'tiles', onChange: v => seen.push(v) }), root => {
    assert.equal(root.findByProps({ testID: 'shopping-view-tiles' }).props.accessibilityState.selected, true);
    assert.equal(root.findByProps({ testID: 'shopping-view-list' }).props.accessibilityState.selected, false);
    act(() => { root.findByProps({ testID: 'shopping-view-list' }).props.onPress(); });
    assert.deepEqual(seen, ['tiles', 'list']);
  });
});

const segmentsOf = root => ['list', 'tiles'].map(key => root.findByProps({ testID: `shopping-view-${key}` }));
const switchWith = (props, fn, Switch = ShoppingViewSwitch) => withRender(React.createElement(Switch, { value: 'list', onChange: () => {}, ...props }), fn);

test('compact switch never shrinks', () => {
  switchWith({ compact: true }, root => {
    const group = flat(root.findByProps({ testID: 'shopping-view-switch' }).props.style);
    for (const s of [group, ...segmentsOf(root).map(styleOf)]) {
      assert.equal(s.flexShrink, 0);
      // `flex: 1` would give a basis of 0 on native, whatever flexShrink says.
      assert.equal(s.flex, undefined);
      assert.ok(s.flexBasis === undefined || s.flexBasis === 'auto', `flexBasis ${s.flexBasis}`);
    }
    for (const s of segmentsOf(root).map(styleOf)) {
      assert.ok(s.minWidth >= 48);
      assert.ok(s.minHeight >= 48);
    }
  });
});

test('full-width switch shares its row between the two segments', () => {
  switchWith({}, root => {
    assert.equal(flat(root.findByProps({ testID: 'shopping-view-switch' }).props.style).alignSelf, 'stretch');
    for (const s of segmentsOf(root).map(styleOf)) {
      assert.equal(s.flex, 1);
      assert.ok(s.minWidth >= 48);
      assert.ok(s.minHeight >= 48);
    }
  });
});

test('switch is one joined control', () => {
  for (const compact of [false, true]) {
    switchWith({ compact }, root => {
      const group = flat(root.findByProps({ testID: 'shopping-view-switch' }).props.style);
      assert.ok(group.borderWidth > 0);
      assert.equal(group.borderColor, colors.fieldBorder);
      assert.ok(!group.gap, `gap ${group.gap}`);
      const [list, tiles] = segmentsOf(root).map(styleOf);
      assert.ok(!list.borderWidth && !tiles.borderWidth);
      assert.equal(list.backgroundColor, colors.primaryDark);
      assert.equal(tiles.backgroundColor, colors.surface);
    });
  }
});

test('only the unselected segment changes its background when pressed', () => {
  switchWith({}, root => {
    const [list, tiles] = segmentsOf(root).map(n => flat(n.props.style({ pressed: true })));
    assert.equal(list.backgroundColor, colors.primaryDark);
    assert.equal(tiles.backgroundColor, colors.bg);
    assert.equal(tiles.opacity, undefined);
  });
});

test('switch segments are icons with spoken labels (KAN-319 option C)', () => {
  switchWith({ value: 'list' }, root => {
    const [list, tiles] = segmentsOf(root);
    assert.equal(list.props.accessibilityLabel, 'shopping_view_list');
    assert.equal(tiles.props.accessibilityLabel, 'shopping_view_tiles');
    assert.equal(root.findByProps({ testID: 'shopping-view-switch' }).findAllByType('Text').length, 0);
    assert.equal(list.findByType('Icon').props.name, 'list-outline');
    assert.equal(tiles.findByType('Icon').props.name, 'grid-outline');
    assert.equal(list.findByType('Icon').props.color, colors.primaryOn);
    assert.equal(tiles.findByType('Icon').props.color, colors.text);
  });
});

test('switch icons follow the font scale', () => {
  for (const [scale, size] of [[0.9, 20], [1, 22], [2, 44]]) {
    switchWith({ compact: scale < 1.3 }, root => {
      for (const seg of segmentsOf(root)) {
        assert.equal(seg.findByType('Icon').props.size, size, `at ${scale}`);
        assert.ok(styleOf(seg).minWidth >= 48 && styleOf(seg).minHeight >= 48);
      }
    }, loadComponents(scale).ShoppingViewSwitch);
  }
});

test('strings exist in EN and DE', () => {
  assert.deepEqual(
    [enStrings.shopping_view_label, enStrings.shopping_view_list, enStrings.shopping_view_tiles],
    ['View', 'List', 'Tiles']);
  assert.deepEqual(
    [deStrings.shopping_view_label, deStrings.shopping_view_list, deStrings.shopping_view_tiles],
    ['Ansicht', 'Liste', 'Kacheln']);
});
