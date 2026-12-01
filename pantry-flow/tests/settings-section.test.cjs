const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-152 (UX-25): each Settings group is a card on the screen background, with its
// heading above the card in the shopping list's section-header style.

const theme = load('lib/theme.ts');
const native = { Text: 'Text', View: 'View', StyleSheet: { create: s => s, flatten: s => Object.assign({}, ...[].concat(s).filter(Boolean)) } };
const { SettingsSection } = load('components/SettingsSection.tsx', { 'react-native': native, '@/lib/theme': theme });

function mount() {
  let view;
  act(() => {
    view = create(React.createElement(SettingsSection, { title: 'Language', testID: 'sec' },
      React.createElement('Text', { testID: 'child' }, 'content')));
  });
  const heading = view.root.findAll(n => n.type === 'Text' && n.props.children === 'Language')[0];
  const child = view.root.findAll(n => n.props.testID === 'child')[0];
  // The card is the nearest View above the content.
  let card = child.parent;
  while (card && card.type !== 'View') card = card.parent;
  return { view, heading, card, child };
}

test('the group content sits in a card: surface background, 1 px border, row radius and padding', () => {
  const { view, card } = mount();
  assert.equal(card.props.testID, undefined);
  assert.equal(card.props.style.backgroundColor, theme.colors.surface);
  assert.equal(card.props.style.borderWidth, 1);
  assert.equal(card.props.style.borderColor, theme.colors.border);
  assert.equal(card.props.style.borderRadius, theme.radii.md);
  assert.equal(card.props.style.padding, theme.spacing.lg);
  act(() => view.unmount());
});

test('the heading keeps the header role, sits above the card, outside it, in the section-header style', () => {
  const { view, heading, card } = mount();
  assert.equal(heading.props.accessibilityRole, 'header');
  let node = heading.parent;
  while (node && node !== card) node = node.parent;
  assert.equal(node, null, 'heading is not inside the card');
  const wrapper = card.parent;
  const kids = wrapper.children.filter(c => typeof c !== 'string');
  assert.ok(kids.indexOf(heading) < kids.indexOf(card), 'heading before card');
  const style = heading.props.style;
  assert.equal(style.fontSize, theme.typography.small.fontSize);
  assert.equal(style.color, theme.colors.textMuted);
  assert.equal(style.textTransform, 'uppercase');
  act(() => view.unmount());
});

test('the section keeps its testID on the outer wrapper', () => {
  const { view } = mount();
  assert.equal(view.root.findAll(n => n.props.testID === 'sec' && n.type === 'View').length, 1);
  act(() => view.unmount());
});
