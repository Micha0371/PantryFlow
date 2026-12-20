const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-34: an error shown under a form field must be announced by screen readers.
const theme = load('lib/theme.ts');
function loadInput() {
  const announced = [];
  const { Input } = load('components/Input.tsx', {
    'react-native': { Text: 'Text', TextInput: 'TextInput', View: 'View', StyleSheet: { create: s => s } },
    '@/lib/theme': theme,
    '@/lib/accessibility': load('lib/accessibility.ts', { 'react-native': { Platform: { OS: 'android' },
      AccessibilityInfo: { announceForAccessibility: m => announced.push(m) } } }),
    './InlineError': load('components/InlineError.tsx', { 'react-native': { Text: 'Text', View: 'View' } }),
  });
  return { Input, announced };
}
function render(error, { Input } = loadInput()) {
  let renderer;
  act(() => { renderer = create(React.createElement(Input, { error, testID: 'field' })); });
  return renderer;
}
const liveRegion = renderer => renderer.root.findAll(node => node.type === 'View'
  && node.props.accessibilityLiveRegion === 'polite');
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

test('an error under a field is an alert inside a polite live region', () => {
  const renderer = render('Name is required.');
  try {
    const regions = liveRegion(renderer);
    assert.equal(regions.length, 1);
    assert.equal(regions[0].props.collapsable, false);
    const text = regions[0].findByType('Text');
    assert.equal(text.props.children, 'Name is required.');
    assert.equal(text.props.accessibilityRole, 'alert');
  } finally { act(() => renderer.unmount()); }
});

test('without an error the live region is rendered empty', () => {
  const renderer = render(null);
  try {
    const regions = liveRegion(renderer);
    assert.equal(regions.length, 1);
    assert.equal(regions[0].findAllByType('Text').length, 0);
    assert.equal(regions[0].props.style, undefined);
  } finally { act(() => renderer.unmount()); }
});

test('a changed error replaces the text inside the live region', () => {
  const { Input } = loadInput();
  const renderer = render('Name is required.', { Input });
  try {
    act(() => renderer.update(React.createElement(Input, { error: 'This item is already on your shopping list.', testID: 'field' })));
    const regions = liveRegion(renderer);
    assert.equal(regions.length, 1);
    const region = regions[0];
    assert.equal(region.findByType('Text').props.children, 'This item is already on your shopping list.');
  } finally { act(() => renderer.unmount()); }
});

test('the field gets the error border only while an error is shown', () => {
  const { Input } = loadInput();
  const renderer = render('Name is required.', { Input });
  try {
    const field = () => renderer.root.findByType('TextInput');
    assert.equal(flat(field().props.style).borderColor, theme.colors.danger);
    assert.equal(field().props.testID, 'field');
    act(() => renderer.update(React.createElement(Input, { error: null, testID: 'field' })));
    assert.equal(flat(field().props.style).borderColor, theme.colors.fieldBorder);
  } finally { act(() => renderer.unmount()); }
});

// KAN-84 item 3: a failed submit that leaves the same error does not change the
// live region, so TalkBack would stay silent. A new announceKey speaks it once.
test('an unchanged error is announced again when announceKey changes', () => {
  const { Input, announced } = loadInput();
  let renderer;
  const el = (error, announceKey) => React.createElement(Input, { error, announceKey, testID: 'field' });
  act(() => { renderer = create(el('Name is required.', 1)); });
  try {
    assert.deepEqual(announced, [], 'the first appearance is left to the live region');
    act(() => renderer.update(el('Name is required.', 1)));
    assert.deepEqual(announced, [], 'a re-render without a new key says nothing');
    act(() => renderer.update(el('Name is required.', 2)));
    assert.deepEqual(announced, ['Name is required.']);
    act(() => renderer.update(el('Name is too long.', 3)));
    assert.deepEqual(announced, ['Name is required.'], 'a changed error is left to the live region');
    act(() => renderer.update(el(null, 4)));
    assert.deepEqual(announced, ['Name is required.']);
    act(() => renderer.update(el('Name is required.', 5)));
    assert.deepEqual(announced, ['Name is required.'], 'an error that re-appears is left to the live region');
  } finally { act(() => renderer.unmount()); }
});

// Phone check 2026-11-28 (TalkBack): every field said only "Bearbeitungsfeld", because the visible
// label is a separate Text and the TextInput had no accessible name. The label is now its name.
test('a field\'s visible label is its accessible name; an explicit accessibilityLabel wins', () => {
  const { Input } = loadInput();
  let renderer;
  act(() => { renderer = create(React.createElement(Input, { label: 'E-Mail', testID: 'field' })); });
  try {
    assert.equal(renderer.root.findByType('TextInput').props.accessibilityLabel, 'E-Mail');
    act(() => renderer.update(React.createElement(Input, { label: 'Passwort', accessibilityLabel: 'Passwort, Hinweis', testID: 'field' })));
    assert.equal(renderer.root.findByType('TextInput').props.accessibilityLabel, 'Passwort, Hinweis');
    act(() => renderer.update(React.createElement(Input, { testID: 'field' })));
    assert.equal(renderer.root.findByType('TextInput').props.accessibilityLabel, undefined, 'no label, no name');
  } finally { act(() => renderer.unmount()); }
});

test('hintTestID goes on the Text that shows the hint (KAN-208)', () => {
  const { Input } = loadInput();
  let renderer;
  act(() => { renderer = create(React.createElement(Input, { hint: '100/120', hintTestID: 'count', testID: 'field' })); });
  try {
    const hint = renderer.root.findByProps({ testID: 'count' });
    assert.equal(hint.type, 'Text');
    assert.equal(hint.props.children, '100/120');
  } finally { act(() => renderer.unmount()); }
  act(() => { renderer = create(React.createElement(Input, { hint: 'Help', testID: 'field' })); });
  try {
    assert.equal(renderer.root.findAllByType('Text').find(n => n.props.children === 'Help').props.testID, undefined);
  } finally { act(() => renderer.unmount()); }
});

// KAN-312: the field boundary uses fieldBorder (3:1), not the card border; placeholders use mutedOnSurface.
test('the field boundary is fieldBorder and the placeholder is mutedOnSurface (KAN-312)', () => {
  const { Input } = loadInput();
  const renderer = render(null, { Input });
  try {
    const field = renderer.root.findByType('TextInput');
    assert.equal(flat(field.props.style).borderColor, theme.colors.fieldBorder);
    assert.equal(field.props.placeholderTextColor, theme.colors.mutedOnSurface);
  } finally { act(() => renderer.unmount()); }
});
