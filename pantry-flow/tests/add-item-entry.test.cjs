const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');

// KAN-94 (UX-04): Return on the name field saves and keeps Add Item open for the next item.
const theme = load('lib/theme.ts');
const constants = load('lib/constants.ts');
const pagination = load('lib/pagination.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': pagination });
const { en } = load('lib/i18n/en.ts');
const alertNative = state => ({ Alert: { alert: (...args) => state.alerts.push(args) } });
const native = { Text: 'Text', View: 'View', Platform: { OS: 'ios' }, ScrollView: 'ScrollView',
  KeyboardAvoidingView: 'KeyboardAvoidingView', StyleSheet: { create: s => s } };
const mutation = load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: () => {} } });
const inlineError = load('components/InlineError.tsx', { 'react-native': { Text: 'Text', View: 'View' } });

function setup({ addItem, items } = {}) {
  let pantryItems = items; // mutable: the household's pantry grows while the form is open
  const state = { added: [], back: 0, announced: [], focused: 0, alerts: [], dispatched: 0, guard: [] };
  const saved = [];
  const defaultAdd = async input => {
    if (saved.some(n => n.toLowerCase() === input.name.toLowerCase())) throw { code: '23505' };
    saved.push(input.name);
    state.added.push(input);
    const created = { id: String(saved.length), ...input };
    if (pantryItems) pantryItems = [...pantryItems, created];
    return created;
  };
  const add = addItem ? input => { state.added.push(input); return addItem(input, saved); } : defaultAdd;
  // The navigation guard is stood in for: router.back() asks the registered callback first, as React Navigation does.
  const expoRouter = { useRouter: () => ({ back: () => {
    const last = state.guard[state.guard.length - 1];
    if (last && last.prevent && last.callback) last.callback({ data: { action: { type: 'POP' } }, repeat: () => { state.dispatched++; state.back++; } });
    else state.back++;
  } }), usePreventRemove: (prevent, callback) => { state.guard.push({ prevent, callback }); return () => { state.disabled = true; }; } };
  const guard = load('hooks/useDiscardGuard.ts', { 'react-native': { ...native, ...alertNative(state) }, 'expo-router': expoRouter,
    '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] ?? key }) } });
  const { default: Screen } = load('app/add-item.tsx', {
    '@/hooks/useDiscardGuard': guard, 'react-native': native, '@/lib/theme': theme, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'), '@/lib/pantry-data': pantryData,
    '@/lib/i18n': { useTranslation: () => ({ t: key => en[key] ?? key }) },
    '@/lib/accessibility': { announce: m => state.announced.push(m) },
    'expo-router': expoRouter,
    '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/components/OptionChips': { OptionChips: 'OptionChips' }, '@/components/InlineError': inlineError,
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/components/FormFooter': { FormFooter: 'FormFooter' }, '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/hooks/useItemMutation': mutation, '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/hooks/usePantryItems': { usePantryItems: () => ({ householdId: 'h', ...(pantryItems ? { items: pantryItems } : {}), loading: false, error: null, retry: () => {}, addItem: add }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen), { createNodeMock: () => ({ focus: () => { state.focused++; } }) }); });
  const input = () => renderer.root.findByProps({ testID: 'add-item-name' });
  const button = id => renderer.root.findByProps({ testID: id });
  const chips = prefix => renderer.root.findAll(n => n.type === 'OptionChips' && n.props.testIDPrefix === prefix)[0];
  const type = text => act(() => input().props.onChangeText(text));
  const submit = () => input().props.onSubmitEditing();
  const savedText = () => {
    const nodes = renderer.root.findAll(n => n.props.testID === 'add-item-saved' && typeof n.type === 'string');
    return nodes.length ? nodes[0].findAllByType('Text').flatMap(x => x.children).join('') || nodes[0].children.join('') : '';
  };
  const dialog = () => state.alerts[state.alerts.length - 1];
  const press = style => act(() => dialog()[2].find(b => b.style === style).onPress());
  const choose = (kind, value) => act(() => chips(`add-item-${kind}`).props.onChange(value));
  const setPantry = next => { pantryItems = next; act(() => renderer.update(React.createElement(Screen))); };
  return { state, renderer, setPantry, input, button, chips, type, submit, savedText, choose, dialog, press,
    cleanup: () => { try { act(() => renderer.unmount()); } catch { /* already unmounted */ } } };
}

test('Return with a valid name adds once, clears the name, keeps category and location, stays open and shows the confirmation', async () => {
  const h = setup();
  try {
    h.choose('category', 'dairy'); h.choose('location', 'fridge');
    h.type('Milk');
    await act(async () => { h.submit(); });
    assert.deepEqual(h.state.added, [{ name: 'Milk', category: 'dairy', location: 'fridge' }]);
    assert.equal(h.input().props.value, '');
    assert.equal(h.chips('add-item-category').props.value, 'dairy');
    assert.equal(h.chips('add-item-location').props.value, 'fridge');
    assert.equal(h.state.back, 0);
    assert.match(h.savedText(), /Added:/);
    assert.match(h.savedText(), /Milk/);
    assert.equal(h.input().props.returnKeyType, 'next');
    assert.equal(h.input().props.submitBehavior, 'submit');
    assert.deepEqual(h.state.announced, [`Milk, ${en.item_added_announcement}`]);
    assert.ok(h.state.focused >= 1, 'name input re-focused');
  } finally { h.cleanup(); }
});

test('an empty name adds nothing, shows no error and leaves the button disabled (KAN-208)', async () => {
  const h = setup();
  try {
    assert.equal(h.button('add-item-save').props.disabled, true);
    await act(async () => { h.submit(); });
    h.type('   ');
    assert.equal(h.button('add-item-save').props.disabled, true);
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, null);
    assert.deepEqual(h.state.added, []);
    assert.equal(h.state.back, 0);
    h.type('Milk');
    assert.equal(h.button('add-item-save').props.disabled, false);
  } finally { h.cleanup(); }
});

test('an overlong name still shows the length error and adds nothing', async () => {
  const h = setup();
  try {
    h.type('x'.repeat(pantryData.ITEM_NAME_MAX + 1));
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, en.err_item_name_length);
    assert.deepEqual(h.state.added, []);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('after a successful add the button is disabled and a second tap adds nothing and shows no error (KAN-208)', async () => {
  const h = setup();
  try {
    h.type('Milk');
    await act(async () => { h.submit(); });
    assert.equal(h.state.added.length, 1);
    assert.equal(h.button('add-item-save').props.disabled, true);
    await act(async () => { h.button('add-item-save').props.onPress(); });
    assert.equal(h.state.added.length, 1);
    assert.equal(h.input().props.error, null);
  } finally { h.cleanup(); }
});

test('the counter appears at 100 and shows 120/120 at the limit (KAN-208)', () => {
  const h = setup();
  try {
    const count = () => h.input().props.hint;
    assert.equal(h.input().props.hintTestID, 'add-item-name-count');
    h.type('x'.repeat(99));
    assert.equal(count(), undefined);
    h.type('x'.repeat(100));
    assert.equal(count(), '100/120');
    h.type('x'.repeat(pantryData.ITEM_NAME_MAX));
    assert.equal(count(), '120/120');
    h.type('x'.repeat(pantryData.ITEM_NAME_MAX + 1));
    assert.equal(count(), '120/120', 'the display is capped');
  } finally { h.cleanup(); }
});

test('a duplicate (including one saved earlier in this visit) shows the duplicate error and keeps the name', async () => {
  const h = setup();
  try {
    h.type('Milk');
    await act(async () => { h.submit(); });
    h.type('milk');
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, en.err_duplicate_item);
    assert.equal(h.input().props.value, 'milk');
    assert.equal(h.savedText(), '', 'the confirmation is replaced by the error');
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('a failed save keeps name, category and location', async () => {
  const h = setup({ addItem: async () => { throw new Error('offline'); } });
  try {
    h.choose('category', 'dairy'); h.choose('location', 'fridge');
    h.type('Milk');
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, en.err_save_item);
    assert.equal(h.input().props.value, 'Milk');
    assert.equal(h.chips('add-item-category').props.value, 'dairy');
    assert.equal(h.chips('add-item-location').props.value, 'fridge');
    assert.equal(h.state.back, 0);
    assert.deepEqual(h.state.announced, []);
  } finally { h.cleanup(); }
});

test('Return then the Add Item button while busy creates one item', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    assert.equal(h.state.added.length, 1);
    await act(async () => { pending.resolve({}); });
    assert.equal(h.state.added.length, 1);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('repeated Return while busy creates one item', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); h.submit(); });
    act(() => { h.submit(); });
    await act(async () => { pending.resolve({}); });
    assert.equal(h.state.added.length, 1);
    assert.equal(h.state.announced.length, 1);
  } finally { h.cleanup(); }
});

test('the Add Item button saves, stays open, clears the name and the error, confirms and keeps focus (KAN-145)', async () => {
  let fail = true;
  const h = setup({ addItem: async (input, saved) => { if (fail) throw new Error('offline'); saved.push(input.name); return {}; } });
  try {
    h.type('Milk');
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    assert.equal(h.input().props.error, en.err_save_item);
    fail = false;
    const focusedBefore = h.state.focused;
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    assert.equal(h.state.added.length, 2);
    assert.equal(h.state.back, 0);
    assert.equal(h.input().props.value, '');
    assert.equal(h.input().props.error, null);
    assert.equal(h.savedText(), 'Added: Milk');
    assert.deepEqual(h.state.announced, ['Milk, added']);
    assert.ok(h.state.focused > focusedBefore, 'name input re-focused');
  } finally { h.cleanup(); }
});

test('category and location keep the last choice after the Add Item button saves (KAN-145)', async () => {
  const h = setup();
  try {
    h.choose('category', 'dairy'); h.choose('location', 'fridge');
    h.type('Milk');
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    h.type('Cheese');
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    assert.deepEqual(h.state.added, [
      { name: 'Milk', category: 'dairy', location: 'fridge' },
      { name: 'Cheese', category: 'dairy', location: 'fridge' },
    ]);
    assert.equal(h.chips('add-item-category').props.value, 'dairy');
    assert.equal(h.chips('add-item-location').props.value, 'fridge');
  } finally { h.cleanup(); }
});

test('Cancel before any save closes without saving, after the discard dialog (KAN-145)', () => {
  const h = setup();
  try {
    assert.equal(h.button('add-item-cancel').props.label, en.common_cancel);
    h.type('Milk');
    act(() => h.button('add-item-cancel').props.onPress());
    h.press('destructive'); // KAN-147: a typed name asks first
    assert.equal(h.state.back, 1);
    assert.equal(h.state.added.length, 0);
  } finally { h.cleanup(); }
});

test('Done closes after the Add Item button saved (KAN-145)', async () => {
  const g = setup();
  try {
    g.type('Milk');
    await act(async () => { await g.button('add-item-save').props.onPress(); });
    assert.equal(g.button('add-item-cancel').props.label, en.common_done);
    assert.equal(g.state.back, 0);
    act(() => g.button('add-item-cancel').props.onPress());
    assert.equal(g.state.back, 1);
    assert.equal(g.state.added.length, 1);
  } finally { g.cleanup(); }
});

test('Cancel reads Done after a Return save and closes without adding', async () => {
  const h = setup();
  try {
    assert.equal(h.button('add-item-cancel').props.label, en.common_cancel);
    h.type('Milk');
    await act(async () => { h.submit(); });
    assert.equal(h.button('add-item-cancel').props.label, en.common_done);
    assert.equal(en.common_done, 'Done');
    act(() => h.button('add-item-cancel').props.onPress());
    assert.equal(h.state.back, 1);
    assert.equal(h.state.added.length, 1);
  } finally { h.cleanup(); }
});

test('a save resolving after close does not navigate or update state', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.join(' '));
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    act(() => h.renderer.unmount());
    await act(async () => { pending.resolve({}); });
    assert.equal(h.state.back, 0);
    assert.deepEqual(h.state.announced, []);
    assert.equal(h.state.added.length, 1);
    assert.deepEqual(errors, []);
  } finally { console.error = original; h.cleanup(); }
});

test('text typed while a Return save is pending is not cleared when that save succeeds', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    assert.notEqual(h.input().props.editable, false);
    h.type('Eggs');
    await act(async () => { pending.resolve({}); });
    assert.equal(h.input().props.value, 'Eggs');
    assert.match(h.savedText(), /Milk/);
  } finally { h.cleanup(); }
});

test('a Return save is announced once: the confirmation is not also a live region', async () => {
  const h = setup();
  try {
    h.type('Milk');
    await act(async () => { h.submit(); });
    const node = h.renderer.root.findAll(n => n.props.testID === 'add-item-saved' && typeof n.type === 'string')[0];
    assert.equal(node.props.accessibilityLiveRegion, undefined);
    assert.match(h.savedText(), /Milk/);
    assert.deepEqual(h.state.announced, ['Milk, added']);
  } finally { h.cleanup(); }
});

for (const [label, failure, key] of [['duplicate', { code: '23505' }, 'err_duplicate_item'], ['network', new Error('offline'), 'err_save_item']]) {
  test(`a ${label} failure after the user typed new text prefixes the error with the submitted name and keeps the new text`, async () => {
    const pending = deferred();
    const h = setup({ addItem: () => pending.promise });
    try {
      h.type(' Milk ');
      act(() => { h.submit(); });
      h.type('Eggs');
      await act(async () => { pending.reject(failure); });
      assert.equal(h.input().props.error, `Milk: ${en[key]}`);
      assert.equal(h.input().props.value, 'Eggs');
    } finally { h.cleanup(); }
  });
}

test('a failure while the field still holds the submitted text shows the unprefixed error', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    await act(async () => { pending.reject(new Error('offline')); });
    assert.equal(h.input().props.error, en.err_save_item);
  } finally { h.cleanup(); }
});

test('a name with surrounding whitespace is saved and confirmed trimmed and the field clears', async () => {
  const h = setup();
  try {
    h.type(' Oats ');
    await act(async () => { h.submit(); });
    assert.deepEqual(h.state.added, [{ name: 'Oats', category: 'other', location: 'pantry' }]);
    assert.equal(h.savedText(), 'Added: Oats');
    assert.equal(h.input().props.value, '');
    assert.deepEqual(h.state.announced, ['Oats, added']);
  } finally { h.cleanup(); }
});

test('typing clears a stale error', async () => {
  const h = setup();
  try {
    h.type('Milk');
    await act(async () => { h.submit(); });
    h.type('milk');
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, en.err_duplicate_item);
    h.type('Oat');
    assert.equal(h.input().props.error, null);
  } finally { h.cleanup(); }
});

test('the category and location chips are radio groups named after their section (KAN-100)', () => {
  const h = setup();
  try {
    assert.equal(h.chips('add-item-category').props.accessibilityLabel, en.item_category);
    assert.equal(h.chips('add-item-location').props.accessibilityLabel, en.item_location);
  } finally { h.cleanup(); }
});

// KAN-147 (UX-20): leaving with unsaved input asks first; hardware Back, the header back and Cancel/Done all run through one guard.
const back = h => act(() => h.button('add-item-cancel').props.onPress());
const lastGuard = h => h.state.guard[h.state.guard.length - 1];

test('Cancel with a typed name asks with the discard dialog and does not leave yet', () => {
  const h = setup();
  try {
    h.type('Milk');
    back(h);
    assert.equal(h.state.alerts.length, 1);
    const [title, message, buttons] = h.dialog();
    assert.equal(title, 'Discard this item?');
    assert.equal(message, 'What you entered will be lost.');
    assert.deepEqual(buttons.map(b => [b.text, b.style]), [['Keep editing', 'cancel'], ['Discard', 'destructive']]);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('Keep editing stays on the screen with the input intact', () => {
  const h = setup();
  try {
    h.type('Milk');
    back(h);
    act(() => h.dialog()[2][0].onPress());
    assert.equal(h.state.back, 0);
    assert.equal(h.input().props.value, 'Milk');
    assert.equal(lastGuard(h).prevent, true, 'still guarded');
  } finally { h.cleanup(); }
});

test('Discard leaves once by dispatching the prevented action, without asking twice', () => {
  const h = setup();
  try {
    h.type('Milk');
    back(h);
    h.press('destructive');
    assert.equal(h.state.back, 1);
    assert.equal(h.state.dispatched, 1);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(lastGuard(h).prevent, false, 'the guard is off once the discard is confirmed');
  } finally { h.cleanup(); }
});

test('an empty form leaves without a dialog', () => {
  const h = setup();
  try {
    assert.equal(lastGuard(h).prevent, false);
    back(h);
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('a name of only spaces is not unsaved input', () => {
  const h = setup();
  try {
    h.type('   ');
    back(h);
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('right after a successful save the form is clean and Done leaves without a dialog', async () => {
  const h = setup();
  try {
    h.choose('category', 'dairy');
    h.type('Milk');
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    back(h);
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('changing only the category asks', () => {
  const h = setup();
  try {
    h.choose('category', 'dairy');
    assert.equal(lastGuard(h).prevent, true);
    back(h);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('changing only the location asks', () => {
  const h = setup();
  try {
    h.choose('location', 'fridge');
    back(h);
    assert.equal(h.state.alerts.length, 1);
  } finally { h.cleanup(); }
});

test('changing the category after a save makes the form dirty again', async () => {
  const h = setup();
  try {
    h.type('Milk');
    await act(async () => { await h.button('add-item-save').props.onPress(); });
    h.choose('category', 'dairy');
    back(h);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('restoring the starting category is clean again', () => {
  const h = setup();
  try {
    h.choose('category', 'dairy'); h.choose('category', 'other');
    back(h);
    assert.equal(h.state.alerts.length, 0);
  } finally { h.cleanup(); }
});

test('hardware Back and the header back raise the same guard callback as the button', () => {
  const h = setup();
  try {
    h.type('Milk');
    // Those exits never touch the button: the navigator calls the registered callback with the prevented action.
    act(() => lastGuard(h).callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { h.state.back++; } }));
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
    h.press('destructive');
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('Back while a save is pending asks with the discard dialog (KAN-147 fix round 1)', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    back(h);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
    await act(async () => { pending.resolve({}); });
  } finally { h.cleanup(); }
});

test('Keep editing during a pending save stays on the screen', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    back(h);
    act(() => h.dialog()[2][0].onPress());
    assert.equal(h.state.back, 0);
    assert.equal(h.input().props.value, ''); // KAN-202: the submitted name has left the field
    await act(async () => { pending.resolve({}); });
  } finally { h.cleanup(); }
});

test('once the pending save has succeeded, leaving no longer asks', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    await act(async () => { pending.resolve({}); });
    assert.equal(lastGuard(h).prevent, false);
    back(h);
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

// KAN-156 (UX-28): the chips are ordered by use once, when the form opens.
const pantry = (...pairs) => pairs.map(([category, location]) => ({ category, location }));

test('the chips open ordered by the household use and keep that order while the pantry grows across two saves', async () => {
  const h = setup({ items: pantry(['produce', 'fridge'], ['produce', 'fridge'], ['dairy', 'pantry'], ['dairy', 'fridge'], ['produce', 'other']) });
  try {
    const order = () => [h.chips('add-item-category').props.options.join(), h.chips('add-item-location').props.options.join()];
    const opened = order();
    assert.equal(opened[0].split(',').slice(0, 2).join(), 'produce,dairy');
    assert.equal(opened[1].split(',')[0], 'fridge');
    assert.equal(opened[0].split(',').at(-1), 'other');
    // Each saved item is added to the provider's items; without the once-only order, snacks and the freezer would rise.
    h.choose('category', 'snacks'); h.choose('location', 'freezer');
    for (const name of ['Chips', 'Crackers', 'Pretzels', 'Popcorn']) {
      h.type(name);
      await act(async () => { h.submit(); });
    }
    assert.equal(h.state.added.length, 4);
    assert.deepEqual(order(), opened);
  } finally { h.cleanup(); }
});

test('without loaded items the chips keep the fixed order, also after items arrive while the form is open (F1-2)', () => {
  const h = setup();
  try {
    assert.deepEqual(h.chips('add-item-category').props.options, [...constants.CATEGORIES]);
    assert.deepEqual(h.chips('add-item-location').props.options, [...constants.LOCATIONS]);
    h.setPantry(pantry(['snacks', 'freezer'], ['snacks', 'freezer'], ['dairy', 'freezer']));
    assert.deepEqual(h.chips('add-item-category').props.options, [...constants.CATEGORIES]);
    assert.deepEqual(h.chips('add-item-location').props.options, [...constants.LOCATIONS]);
  } finally { h.cleanup(); }
});

// KAN-202 (UX-55): the field clears on submit; one save at a time; an Enter during a save is held and sent after it succeeds.
test('submit clears the field before the save answers', () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    assert.equal(h.input().props.value, '');
    assert.deepEqual(h.state.added, [{ name: 'Milk', category: 'other', location: 'pantry' }]);
  } finally { h.cleanup(); }
});

test('typing and Enter during a pending save sends the second name after the first succeeds, never "breadeggs"', async () => {
  const first = deferred();
  const h = setup({ addItem: (input, saved) => { if (input.name === 'bread') return first.promise; saved.push(input.name); return Promise.resolve({}); } });
  try {
    h.choose('category', 'dairy');
    h.type('bread');
    act(() => { h.submit(); });
    h.type('eggs');
    h.choose('location', 'fridge');
    act(() => { h.submit(); });
    // The held Enter keeps the category and location of its own Enter, whatever is chosen afterwards.
    h.choose('category', 'canned');
    h.choose('location', 'freezer');
    assert.deepEqual(h.state.added.map(a => a.name), ['bread'], 'one save at a time');
    await act(async () => { first.resolve({}); });
    assert.deepEqual(h.state.added.map(a => a.name), ['bread', 'eggs']);
    assert.deepEqual(h.state.added[0], { name: 'bread', category: 'dairy', location: 'pantry' });
    assert.deepEqual(h.state.added[1], { name: 'eggs', category: 'dairy', location: 'fridge' });
    assert.equal(h.input().props.value, '');
    assert.equal(h.savedText(), 'Added: eggs');
    // The baseline is what the item was saved with: choosing it again is clean, the later choice is not.
    assert.equal(lastGuard(h).prevent, true);
    h.choose('category', 'dairy'); h.choose('location', 'fridge');
    assert.equal(lastGuard(h).prevent, false);
  } finally { h.cleanup(); }
});

test('a failed save with an empty field puts the name back', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type(' Milk ');
    act(() => { h.submit(); });
    await act(async () => { pending.reject(new Error('offline')); });
    assert.equal(h.input().props.value, ' Milk ');
    assert.equal(h.input().props.error, en.err_save_item);
  } finally { h.cleanup(); }
});

test('a blank Enter during a pending save shows no error and sends nothing', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    act(() => { h.submit(); });
    h.type('   ');
    act(() => { h.submit(); });
    assert.equal(h.input().props.error, null);
    await act(async () => { pending.resolve({}); });
    assert.equal(h.state.added.length, 1);
    assert.equal(h.input().props.error, null);
  } finally { h.cleanup(); }
});

test('a queued Enter is not sent after the screen closed', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    h.type('Eggs');
    act(() => { h.submit(); });
    act(() => h.renderer.unmount());
    await act(async () => { pending.resolve({}); });
    assert.equal(h.state.added.length, 1);
  } finally { h.cleanup(); }
});

test('Back during a pending save still asks', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Milk');
    act(() => { h.submit(); });
    assert.equal(h.input().props.value, '');
    assert.equal(lastGuard(h).prevent, true);
    back(h);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
    await act(async () => { pending.resolve({}); });
  } finally { h.cleanup(); }
});

// KAN-202 fix round 1: a held Enter moves its text out of the field, so typing on never merges with it.
test('a held Enter clears the field; typing a third name never merges, and the held name is sent on success', async () => {
  const first = deferred();
  const h = setup({ addItem: input => input.name === 'bread' ? first.promise : Promise.resolve({}) });
  try {
    h.type('bread');
    act(() => { h.submit(); });
    h.type('eggs');
    act(() => { h.submit(); });
    assert.equal(h.input().props.value, '');
    h.type('milk');
    await act(async () => { first.resolve({}); });
    assert.deepEqual(h.state.added.map(a => a.name), ['bread', 'eggs']);
    assert.equal(h.input().props.value, 'milk');
  } finally { h.cleanup(); }
});


// KAN-202 fix round 2: held names form a FIFO queue; a failure stops it and nothing typed is lost silently.
test('three Enters during one pending save leave the field empty each time, and all three are sent in order on success', async () => {
  const first = deferred();
  const h = setup({ addItem: input => input.name === 'bread' ? first.promise : Promise.resolve({}) });
  try {
    h.type('bread');
    act(() => { h.submit(); });
    for (const n of ['eggs', 'milk', 'rice']) {
      h.type(n);
      act(() => { h.submit(); });
      assert.equal(h.input().props.value, '');
    }
    h.type('tea');
    await act(async () => { first.resolve({}); });
    assert.deepEqual(h.state.added.map(a => a.name), ['bread', 'eggs', 'milk', 'rice']);
    assert.equal(h.input().props.value, 'tea');
  } finally { h.cleanup(); }
});

const failWithTwoQueued = async typed => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  for (const n of ['bread', 'eggs', 'milk']) { h.type(n); act(() => { h.submit(); }); }
  if (typed) h.type(typed);
  await act(async () => { pending.reject(new Error('offline')); });
  return h;
};

test('a failure with two queued names lists the failed and both unsent names, and an empty field gets the failed name back', async () => {
  const h = await failWithTwoQueued(null);
  try {
    assert.equal(h.input().props.error, `bread, eggs, milk: ${en.err_save_item}`);
    assert.equal(h.input().props.value, 'bread');
    assert.equal(h.state.added.length, 1);
  } finally { h.cleanup(); }
});

test('a failure with two queued names leaves a field the user is typing in unchanged', async () => {
  const h = await failWithTwoQueued('rice');
  try {
    assert.equal(h.input().props.error, `bread, eggs, milk: ${en.err_save_item}`);
    assert.equal(h.input().props.value, 'rice');
  } finally { h.cleanup(); }
});

test('a queued save that fails after an earlier queued save succeeded stops there and names it and the rest', async () => {
  const gate = deferred(); let n = 0;
  const h = setup({ addItem: async input => { if (n++ === 0) await gate.promise; if (input.name === 'eggs') throw new Error('offline'); return {}; } });
  try {
    for (const name of ['bread', 'eggs', 'milk', 'rice']) { h.type(name); act(() => { h.submit(); }); }
    await act(async () => { gate.resolve(); await gate.promise; });
    assert.deepEqual(h.state.added.map(a => a.name), ['bread', 'eggs']);
    assert.equal(h.input().props.error, `eggs, milk, rice: ${en.err_save_item}`);
    assert.equal(h.input().props.value, 'eggs');
  } finally { h.cleanup(); }
});

// UX-55 (usability 2026-12-05): a restored failed name is selected, so the next keystroke replaces it.
test('a failed save with nothing typed since restores the name selected in the same render', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Bread');
    act(() => { h.submit(); });
    assert.equal(h.input().props.selection, undefined);
    await act(async () => { pending.reject({ code: '23505' }); });
    assert.equal(h.input().props.value, 'Bread');
    assert.deepEqual(h.input().props.selection, { start: 0, end: 5 });
    // The next keystroke (natively replacing the selection) hands the cursor back to the field.
    h.type('Jam');
    assert.equal(h.input().props.value, 'Jam');
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});

// On Android the restored text reaches the field one native update before its selection (76 ms on a local
// emulator, longer on CI): keystrokes in that gap arrive as "<restored><typed>" (CI "RiceSalt").
test('keystrokes that land before the native selection still replace the restored name', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Bread');
    act(() => { h.submit(); });
    await act(async () => { pending.reject({ code: '23505' }); });
    h.type('BreadJ');
    assert.equal(h.input().props.value, 'J');
    // A second keystroke can reach native before the correction does.
    h.type('BreadJa');
    assert.equal(h.input().props.value, 'Ja');
    h.type('Jam');
    assert.equal(h.input().props.value, 'Jam');
    // Once the field no longer starts with the restored name, typing is plain typing again.
    h.type('Bread');
    h.type('Bread rolls');
    assert.equal(h.input().props.value, 'Bread rolls');
  } finally { h.cleanup(); }
});

test('once the field reports the restored name selected, text that starts with it is kept (a paste, a one-letter name)', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('a');
    act(() => { h.submit(); });
    await act(async () => { pending.reject({ code: '23505' }); });
    // From here the native selection replaces the name by itself; a cursor move or a paste is the user's.
    act(() => { h.input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 1 } } }); });
    h.type('a');
    h.type('ab');
    assert.equal(h.input().props.value, 'ab');
  } finally { h.cleanup(); }
});

test('a selection report that is not the whole restored name keeps it pending', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Rice');
    act(() => { h.submit(); });
    await act(async () => { pending.reject({ code: '23505' }); });
    // The text arrives before its selection: its own report must not end the guard.
    act(() => { h.input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 0 } } }); });
    h.type('RiceS');
    assert.equal(h.input().props.value, 'S');
  } finally { h.cleanup(); }
});

test('a submit ends the pending restored name', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Bread');
    act(() => { h.submit(); });
    await act(async () => { pending.reject({ code: '23505' }); });
    act(() => { h.submit(); });
    assert.equal(h.input().props.value, '');
    h.type('Bread rolls');
    assert.equal(h.input().props.value, 'Bread rolls');
  } finally { h.cleanup(); }
});

test('a tap into the restored name lets the next keystrokes add to it', async () => {
  const h = await failWithTwoQueued(null);
  try {
    assert.equal(h.input().props.value, 'bread');
    act(() => { h.input().props.onPressIn(); });
    h.type('bread rolls');
    assert.equal(h.input().props.value, 'bread rolls');
  } finally { h.cleanup(); }
});

test('a failure with unsent queued names and an empty field selects the restored failed name', async () => {
  const h = await failWithTwoQueued(null);
  try {
    assert.equal(h.input().props.value, 'bread');
    assert.deepEqual(h.input().props.selection, { start: 0, end: 5 });
    // The native report of the applied selection (or a cursor move) releases control without changing the text.
    act(() => { h.input().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 5 } } }); });
    assert.equal(h.input().props.value, 'bread');
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});

test('a failure after typing on restores nothing and selects nothing', async () => {
  const h = await failWithTwoQueued('rice');
  try {
    assert.equal(h.input().props.value, 'rice');
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});

test('a failure with the user typing on (no queue) restores nothing and selects nothing', async () => {
  const pending = deferred();
  const h = setup({ addItem: () => pending.promise });
  try {
    h.type('Bread');
    act(() => { h.submit(); });
    h.type('Jam');
    await act(async () => { pending.reject({ code: '23505' }); });
    assert.equal(h.input().props.value, 'Jam');
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});

test('validation errors keep the typed text and select nothing', async () => {
  const h = setup();
  try {
    await act(async () => { h.submit(); });
    h.type('x'.repeat(pantryData.ITEM_NAME_MAX + 1));
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.error, en.err_item_name_length);
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});

test('a successful save selects nothing', async () => {
  const h = setup();
  try {
    h.type('Bread');
    await act(async () => { h.submit(); });
    assert.equal(h.input().props.value, '');
    assert.equal(h.input().props.selection, undefined);
  } finally { h.cleanup(); }
});
