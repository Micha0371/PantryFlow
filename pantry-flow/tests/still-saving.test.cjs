const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-171 (UX-34): a write that runs 5 s shows "Still saving…". The hint claims nothing about the outcome.
const theme = load('lib/theme.ts');
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const { useStillSaving, STILL_SAVING_DELAY_MS } = load('hooks/useStillSaving.ts');

function mount(element) { let renderer; act(() => { renderer = create(element); }); return renderer; }

test('the approved texts are pinned in English and German', () => {
  assert.equal(STILL_SAVING_DELAY_MS, 5000);
  assert.equal(en.still_saving_hint, 'Still saving…');
  assert.equal(de.still_saving_hint, 'Wird noch gespeichert …');
});

function hookHarness(initial, delay) {
  const seen = { values: [] };
  function Probe({ busy }) { const value = useStillSaving(busy, delay); seen.values.push(value); return null; }
  const renderer = mount(React.createElement(Probe, { busy: initial }));
  return { seen, set: busy => act(() => renderer.update(React.createElement(Probe, { busy }))), renderer,
    last: () => seen.values[seen.values.length - 1] };
}

test('the hook is false before the delay, true at the delay, and false at once when busy ends', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const h = hookHarness(true);
    act(() => mock.timers.tick(STILL_SAVING_DELAY_MS - 1));
    assert.equal(h.last(), false);
    act(() => mock.timers.tick(1));
    assert.equal(h.last(), true);
    h.set(false);
    assert.equal(h.last(), false);
    // The next save starts from zero: no hint before its own 5 s.
    h.set(true);
    assert.equal(h.last(), false);
    act(() => mock.timers.tick(STILL_SAVING_DELAY_MS - 1));
    assert.equal(h.last(), false);
    act(() => mock.timers.tick(1));
    assert.equal(h.last(), true);
    act(() => h.renderer.unmount());
  } finally { mock.timers.reset(); }
});

test('a save that ends before the delay never shows the hint, and unmounting clears the timer', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const h = hookHarness(true);
    act(() => mock.timers.tick(3000));
    h.set(false);
    act(() => mock.timers.tick(STILL_SAVING_DELAY_MS * 2));
    assert.equal(h.seen.values.includes(true), false);
    const g = hookHarness(true);
    act(() => g.renderer.unmount());
    const before = g.seen.values.length;
    act(() => mock.timers.tick(STILL_SAVING_DELAY_MS * 2));
    assert.equal(g.seen.values.length, before);
    act(() => h.renderer.unmount());
  } finally { mock.timers.reset(); }
});

function hintHarness(announced) {
  const native = { Text: 'Text', StyleSheet: { create: s => s } };
  const { StillSavingHint } = load('components/StillSavingHint.tsx', { 'react-native': native, '@/lib/theme': theme,
    '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] }) }, '@/lib/accessibility': { announce: m => announced.push(m) } });
  const view = visible => React.createElement(StillSavingHint, { visible, testID: 'hint' });
  const renderer = mount(view(false));
  return { renderer, set: visible => act(() => renderer.update(view(visible))), find: () => renderer.root.findAllByType('Text') };
}

test('the hint is hidden until visible, shows the muted text, and announces once per appearance', () => {
  const announced = [];
  const h = hintHarness(announced);
  assert.equal(h.find().length, 0);
  assert.deepEqual(announced, []);
  h.set(true);
  assert.equal(h.find().length, 1);
  assert.deepEqual(announced, ['Still saving…']);
  const text = h.find()[0];
  assert.equal(text.props.children, 'Still saving…');
  const style = Object.assign({}, ...[text.props.style].flat(Infinity).filter(Boolean));
  assert.equal(style.color, theme.colors.textMuted);
  assert.equal(style.fontSize, theme.typography.small.fontSize);
  // The Text is not a live region: the announcement is the only speech.
  assert.equal(text.props.accessibilityLiveRegion, undefined);
  assert.equal(text.props.accessibilityRole, undefined);
  h.set(true);
  assert.equal(announced.length, 1);
  h.set(false);
  assert.equal(h.find().length, 0);
  h.set(true);
  assert.equal(announced.length, 2);
  act(() => h.renderer.unmount());
});

// Each form screen drives the hint from its own save state and places it above, not inside, the footer.
const SCREENS = {
  add: { file: 'app/add-item.tsx', id: 'add-item-still-saving' },
  edit: { file: 'app/edit-item/[id].tsx', id: 'edit-item-still-saving' },
  shopping: { file: 'app/shopping-item/[id].tsx', id: 'shopping-item-still-saving' },
};
const item = { id: '1', household_id: 'h', name: 'Milk', category: 'dairy', location: 'fridge', status: 'in_stock' };
const shoppingItem = { id: '1', household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: false,
  completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' };

function renderScreen(kind, { busy, prompting = false }) {
  const calls = [];
  const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable', ScrollView: 'ScrollView',
    KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' }, Alert: { alert: () => {} }, StyleSheet: { create: s => s },
    Keyboard: { isVisible: () => false, addListener: () => ({ remove: () => {} }) },
    AppState: { addEventListener: () => ({ remove: () => {} }) } };
  const { default: Screen } = load(SCREENS[kind].file, {
    'react-native': native, '@/lib/theme': theme, '@/lib/constants': load('lib/constants.ts'), '@/lib/chip-order': load('lib/chip-order.ts'),
    '@/lib/i18n': { useTranslation: () => ({ t: key => key }) }, '@/lib/accessibility': { announce: () => {} },
    'expo-router': { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({ id: '1' }) },
    '@/components/InlineError': { InlineError: 'InlineError' }, '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' }, '@/components/OptionChips': { OptionChips: 'Chips' },
    '@/components/AuthGate': { AuthGate: ({ children }) => children }, '@/components/MissingItemState': { MissingItemState: 'Missing' },
    '@/components/FormFooter': { FormFooter: 'FormFooter' },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => ({ overlap: 0, screenRef: { current: null }, scrollRef: { current: null }, onFocus: () => {} }) },
    '@/hooks/useItemMutation': { useItemMutation: () => ({ busy, run: async () => {} }) },
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ prompting, offer: () => {} }) },
    '@/hooks/useStillSaving': { useStillSaving: value => { calls.push(value); return value; } },
    '@/components/StillSavingHint': { StillSavingHint: 'Hint' },
    '@/hooks/useFormError': load('hooks/useFormError.ts'), '@/hooks/useDiscardGuard': { useDiscardGuard: () => {} },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/lib/pantry-data': { ITEM_NAME_MAX: 80, itemSaveErrorKey: () => 'err', isUnconfirmedWrite: () => false },
    '@/lib/shopping-data': { SHOPPING_NAME_MAX: 80, shoppingErrorKey: () => 'err' },
    '@/hooks/usePantryItems': { usePantryItems: () => ({ householdId: 'h', items: [item], loading: false, error: null, retry: () => {},
      addItem: async () => item, getItem: () => item, updateItem: async () => item, deleteItem: async () => {} }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ loading: false, error: null, retry: () => {}, getItem: () => shoppingItem,
      items: [], updateDetails: async () => {}, renameItem: async () => {}, deleteItem: async () => {} }) },
  });
  const renderer = mount(React.createElement(Screen));
  return { renderer, calls };
}

for (const [kind, busy, prompting, expected] of [
  ['add', true, false, true], ['add', false, false, false],
  ['edit', true, false, true], ['edit', false, false, false],
  // While the shopping prompt is open the item is already saved: no "still saving".
  ['edit', true, true, false],
  ['shopping', true, false, true], ['shopping', false, false, false],
]) {
  test(`${kind} (busy ${busy}, prompting ${prompting}): the hint is ${expected ? 'on' : 'off'} and sits directly above the footer`, () => {
    const { renderer, calls } = renderScreen(kind, { busy, prompting });
    try {
      const hint = renderer.root.findByType('Hint');
      assert.equal(hint.props.testID, SCREENS[kind].id);
      assert.equal(hint.props.visible, expected);
      assert.equal(calls.at(-1), expected);
      const footer = renderer.root.findByType('FormFooter');
      assert.equal(footer.findAll(n => n === hint).length, 0, 'the hint is outside the footer');
      const order = footer.parent.children.map(c => (c === footer ? 'footer' : (c.props && c.props.testID === SCREENS[kind].id ? 'hint' : 'other')));
      assert.equal(order.indexOf('hint') + 1, order.indexOf('footer'), 'the hint is directly above the footer');
    } finally { act(() => renderer.unmount()); }
  });
}
