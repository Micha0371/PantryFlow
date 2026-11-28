const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-44 phone session 2026-11-28: at the largest font and display size the German footer labels
// broke inside words ("Abbrech-en", "Hinzufü-gen"). Owner decision: when the buttons do not fit side
// by side, stack them. A button reports when its label needs more than one line; the footer then
// stacks for that window width and font scale, and goes back to a row only when either changes.
const theme = load('lib/theme.ts');
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

// Each render loads its own modules and window size (the phone's largest: 320 dp wide, font 1.45).
function modules(windowSize) {
  const footerFit = load('components/footer-fit.ts');
  const native = { ActivityIndicator: 'Spinner', Pressable: 'Pressable', Text: 'Text', View: 'View',
    StyleSheet: { create: s => s, hairlineWidth: 1 }, useWindowDimensions: () => windowSize.current };
  const { Button } = load('components/Button.tsx', { 'react-native': native, '@/lib/theme': theme, './footer-fit': footerFit });
  const { FormFooter } = load('components/FormFooter.tsx', { 'react-native': native, '@/lib/theme': theme, './footer-fit': footerFit,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }) } });
  return { Button, FormFooter };
}

function render() {
  const windowSize = { current: { width: 320, height: 700, fontScale: 1.45, scale: 3.8 } };
  const { Button, FormFooter } = modules(windowSize);
  const tree = () => React.createElement(FormFooter, { overlap: 0 },
    React.createElement(Button, { label: 'Abbrechen', onPress() {}, variant: 'secondary', testID: 'cancel' }),
    React.createElement(Button, { label: 'Hinzufügen', onPress() {}, testID: 'save' }));
  let view;
  act(() => { view = create(tree()); });
  const footer = () => view.root.findByProps({ testID: 'form-footer' });
  const label = id => view.root.findByProps({ testID: id }).findByType('Text');
  // What React Native reports after laying out a label: one entry per rendered line.
  const layout = (id, lines) => act(() => label(id).props.onTextLayout({ nativeEvent: { lines: Array.from({ length: lines }, () => ({})) } }));
  const direction = () => flat(footer().props.style).flexDirection;
  // Each button sits in its own slot; the slot, not the screen, decides the button's width.
  const slots = () => footer().children.map(slot => flat(slot.props.style));
  const order = () => view.root.findAll(n => n.type === 'Pressable').map(n => n.props.testID);
  const resize = changes => { windowSize.current = { ...windowSize.current, ...changes }; act(() => view.update(tree())); };
  return { view, layout, direction, slots, order, resize, dispose: () => act(() => view.unmount()) };
}

test('buttons whose labels fit on one line stay side by side, each in an equal share of the row', () => {
  const f = render();
  try {
    f.layout('cancel', 1);
    f.layout('save', 1);
    assert.equal(f.direction(), 'row');
    assert.deepEqual(f.slots().map(s => s.flex), [1, 1]);
  } finally { f.dispose(); }
});

test('a label that needs a second line stacks the buttons full width, in the same order', () => {
  const f = render();
  try {
    f.layout('cancel', 1);
    f.layout('save', 2);
    assert.equal(f.direction(), 'column');
    assert.deepEqual(f.slots().map(s => s.flex), [undefined, undefined], 'a stacked slot takes its content height, never a flex share that could clip a wrapped label');
    assert.deepEqual(f.order(), ['cancel', 'save'], 'reading and focus order unchanged');
  } finally { f.dispose(); }
});

test('once stacked, the footer stays stacked when the full-width labels then fit on one line', () => {
  const f = render();
  try {
    f.layout('save', 2);
    f.layout('save', 1);
    f.layout('cancel', 1);
    assert.equal(f.direction(), 'column', 'no switching back and forth');
  } finally { f.dispose(); }
});

test('a new window width or font scale tries the row again', () => {
  const f = render();
  try {
    f.layout('save', 2);
    assert.equal(f.direction(), 'column');
    f.resize({ fontScale: 1 });
    assert.equal(f.direction(), 'row');
  } finally { f.dispose(); }
});

test('a button outside a form footer does not report its label lines', () => {
  const { Button } = modules({ current: { width: 320, height: 700, fontScale: 1.45, scale: 3.8 } });
  let view;
  act(() => { view = create(React.createElement(Button, { label: 'Erneut versuchen', onPress() {} })); });
  try {
    assert.equal(view.root.findByType('Text').props.onTextLayout, undefined);
  } finally { act(() => view.unmount()); }
});
