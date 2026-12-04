const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-147 (UX-20): Edit Item asks before unsaved changes are lost; its own exits (save, confirmed delete) never ask.
const theme = load('lib/theme.ts');
const constants = load('lib/constants.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
const shoppingData = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') });
const pantryShopping = load('lib/pantry-shopping.ts');
const mutation = load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: () => {} } });
const t = key => key;
const item = { id: '1', household_id: 'h', name: 'Milk', category: 'dairy', location: 'fridge', status: 'in_stock' };

function render({ updateItem, deleteItem } = {}) {
  const state = { back: 0, alerts: [], guard: [], deleted: [], saved: [] };
  const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable',
    ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' },
    Alert: { alert: (...args) => state.alerts.push(args) }, StyleSheet: { create: s => s } };
  // The navigation guard is stood in for: router.back() asks the registered callback first, as React Navigation does.
  const expoRouter = {
    useRouter: () => ({ back: () => {
      const last = state.guard.at(-1);
      if (last.prevent) last.callback({ data: { action: { type: 'POP' } }, repeat: () => { state.back++; } });
      else state.back++;
    } }),
    useLocalSearchParams: () => ({ id: '1' }),
    usePreventRemove: (prevent, callback) => { state.guard.push({ prevent, callback }); return () => { state.guard.push({ prevent: false, callback }); }; },
  };
  const guard = load('hooks/useDiscardGuard.ts', { 'react-native': native, 'expo-router': expoRouter, '@/lib/i18n': { useTranslation: () => ({ t }) } });
  const noShopping = { useShoppingItems: () => ({ loading: false, items: [], addItem: async () => ({}) }) };
  let renderer;
  // The provider's row follows a successful save, as the real one does.
  let stored = item;
  const { default: Screen } = load('app/edit-item/[id].tsx', {
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} }, '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/hooks/useDiscardGuard': guard,
    'react-native': native, '@/lib/theme': theme, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'),
    '@/components/MissingItemState': { MissingItemState: 'MissingItemState' },
    '@/components/FormFooter': { FormFooter: 'FormFooter' }, '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/lib/i18n': { useTranslation: () => ({ t }) }, 'expo-router': expoRouter,
    '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/hooks/useItemMutation': mutation, '@/lib/pantry-data': pantryData,
    '@/lib/shopping-data': shoppingData, '@/lib/pantry-shopping': pantryShopping,
    '@/hooks/usePantryItems': { usePantryItems: () => ({ loading: false, error: null, retry: () => {},
      getItem: () => stored,
      updateItem: updateItem ? async (id, input) => { state.saved.push(input); const row = await updateItem(input); stored = { ...item, ...input }; return row; } : async (id, input) => { state.saved.push(input); stored = { ...item, ...input }; return stored; },
      deleteItem: async id => { state.deleted.push(id); if (deleteItem) await deleteItem(); } }) },
    '@/hooks/useShoppingPrompt': load('hooks/useShoppingPrompt.ts', { 'react-native': native,
      '@/hooks/useShoppingItems': noShopping, '@/lib/shopping-data': shoppingData, '@/lib/pantry-shopping': pantryShopping,
      '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/hooks/household-scope': { useHouseholdScope: () => ({ householdId: 'h' }) } }),
  });
  act(() => { renderer = create(React.createElement(Screen)); });
  const byId = id => renderer.root.findByProps({ testID: id });
  const chips = prefix => renderer.root.findAll(n => n.type === 'OptionChips' && n.props.testIDPrefix === prefix)[0];
  return {
    state, cleanup: () => { try { act(() => renderer.unmount()); } catch { /* already unmounted */ } },
    byId,
    name: () => byId('edit-item-name'),
    type: text => act(() => byId('edit-item-name').props.onChangeText(text)),
    cancel: () => act(() => byId('edit-item-cancel').props.onPress()),
    chooseCategory: value => act(() => chips('edit-item-category').props.onChange(value)),
    chooseStatus: s => act(() => byId(`edit-item-status-${s}`).props.onPress()),
    startSave: () => act(() => { void byId('edit-item-save').props.onPress(); }),
    save: () => act(async () => { await byId('edit-item-save').props.onPress(); }),
    guard: () => state.guard.at(-1),
    press: style => act(() => state.alerts.at(-1)[2].find(b => b.style === style).onPress()),
  };
}

test('an unchanged form leaves without a dialog', () => {
  const h = render();
  try {
    assert.equal(h.guard().prevent, false);
    h.cancel();
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('an edited name asks; Keep editing stays with the edit intact', () => {
  const h = render();
  try {
    h.type('Oat milk');
    h.cancel();
    assert.equal(h.state.alerts.length, 1);
    const [title, message, buttons] = h.state.alerts[0];
    assert.deepEqual([title, message], ['item_discard_title', 'item_discard_message']);
    assert.deepEqual(buttons.map(b => [b.text, b.style]), [['item_keep_editing', 'cancel'], ['item_discard_confirm', 'destructive']]);
    assert.equal(h.state.back, 0);
    assert.equal(h.name().props.value, 'Oat milk');
  } finally { h.cleanup(); }
});

test('Discard leaves once without asking twice', () => {
  const h = render();
  try {
    h.type('Oat milk');
    h.cancel();
    h.press('destructive');
    assert.equal(h.state.back, 1);
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.guard().prevent, false);
    assert.deepEqual(h.state.saved, []);
  } finally { h.cleanup(); }
});

test('a changed category alone asks, and changing it back is clean again', () => {
  const h = render();
  try {
    h.chooseCategory('meat');
    assert.equal(h.guard().prevent, true);
    h.chooseCategory('dairy');
    assert.equal(h.guard().prevent, false);
    h.chooseCategory('meat');
    h.cancel();
    assert.equal(h.state.alerts.length, 1);
  } finally { h.cleanup(); }
});

test('a changed status alone asks', () => {
  const h = render();
  try {
    h.chooseStatus('out');
    h.cancel();
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('a successful save leaves without a dialog', async () => {
  const h = render();
  try {
    h.type('Oat milk');
    await h.save();
    assert.deepEqual(h.state.saved.map(s => s.name), ['Oat milk']);
    assert.equal(h.state.alerts.length, 0);
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('a confirmed delete leaves without a discard dialog even with unsaved edits', async () => {
  const h = render();
  try {
    h.type('Oat milk');
    act(() => h.byId('edit-item-delete').props.onPress());
    assert.equal(h.state.alerts.length, 1, 'only the delete confirmation');
    await act(async () => { h.state.alerts.at(-1)[2].find(b => b.style === 'destructive').onPress(); });
    assert.deepEqual(h.state.deleted, ['1']);
    assert.equal(h.state.alerts.length, 1, 'no discard dialog');
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('hardware Back and the header back raise the same guard callback as Cancel', () => {
  const h = render();
  try {
    h.type('Oat milk');
    act(() => h.guard().callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { h.state.back++; } }));
    assert.equal(h.state.alerts.length, 1);
    assert.equal(h.state.back, 0);
    h.press('destructive');
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };

test('Back during a pending save asks, and Keep editing stays', async () => {
  const pending = deferred();
  const h = render({ updateItem: () => pending.promise });
  try {
    h.type('Oat milk');
    h.startSave();
    assert.equal(h.guard().prevent, true);
    act(() => h.guard().callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { h.state.back++; } }));
    assert.equal(h.state.alerts.length, 1);
    assert.deepEqual(h.state.alerts[0].slice(0, 2), ['item_discard_title', 'item_discard_message']);
    assert.equal(h.state.back, 0);
    h.press('cancel');
    assert.equal(h.state.back, 0);
    assert.equal(h.name().props.value, 'Oat milk');
    await act(async () => { pending.resolve({ ...item, name: 'Oat milk' }); });
    assert.equal(h.state.back, 1, 'the normal post-save exit once the question is answered');
    assert.equal(h.state.alerts.length, 1, 'no second question');
  } finally { h.cleanup(); }
});

const askDuringSave = async () => {
  const pending = deferred();
  const h = render({ updateItem: () => pending.promise });
  h.type('Oat milk');
  h.startSave();
  act(() => h.guard().callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { h.state.back++; } }));
  return { h, pending, finish: () => act(async () => { pending.resolve({ ...item, name: 'Oat milk' }); }) };
};

test('a save succeeding while the discard question is open does not close the screen', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    assert.equal(h.state.back, 0);
    assert.equal(h.guard().prevent, false);
  } finally { h.cleanup(); }
});

test('Discard after the save succeeded leaves exactly once', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    h.press('destructive');
    assert.equal(h.state.back, 1);
    assert.equal(h.state.alerts.length, 1);
  } finally { h.cleanup(); }
});

test('Keep editing after the save succeeded stays on a clean form that leaves without asking', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    h.press('cancel');
    assert.equal(h.state.back, 0);
    assert.equal(h.guard().prevent, false);
    h.cancel();
    assert.equal(h.state.back, 1);
    assert.equal(h.state.alerts.length, 1, 'no new question');
  } finally { h.cleanup(); }
});

test('Keep editing after the save succeeded asks again on the next edit and Back', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    h.press('cancel');
    h.type('Oat milk 2');
    assert.equal(h.guard().prevent, true);
    h.cancel();
    assert.equal(h.state.alerts.length, 2, 'the question came back');
    assert.deepEqual(h.state.alerts[1].slice(0, 2), ['item_discard_title', 'item_discard_message']);
    assert.equal(h.state.back, 0);
    h.press('destructive');
    assert.equal(h.state.back, 1, 'Discard still leaves once');
  } finally { h.cleanup(); }
});

test('dismissing the question after the save succeeded also asks again on the next edit', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    act(() => h.state.alerts.at(-1)[3].onDismiss());
    h.type('Oat milk 2');
    h.cancel();
    assert.equal(h.state.alerts.length, 2);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('Discard pressed after the screen has closed does nothing', async () => {
  const { h, finish } = await askDuringSave();
  try {
    await finish();
    h.cleanup();
    h.state.alerts.at(-1)[2].find(b => b.style === 'destructive').onPress();
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('Back during a pending confirmed delete leaves without a discard dialog', async () => {
  const pending = deferred();
  const h = render({ deleteItem: () => pending.promise });
  try {
    act(() => h.byId('edit-item-delete').props.onPress());
    act(() => { h.state.alerts.at(-1)[2].find(b => b.style === 'destructive').onPress(); });
    assert.equal(h.guard().prevent, false);
    h.cancel();
    assert.equal(h.state.alerts.length, 1, 'only the delete confirmation');
    assert.equal(h.state.back, 1);
    await act(async () => { pending.resolve(); });
  } finally { h.cleanup(); }
});

test('an unchanged form with a save in flight also asks', () => {
  const pending = deferred();
  const h = render({ updateItem: () => pending.promise });
  try {
    h.startSave();
    assert.equal(h.guard().prevent, true);
  } finally { h.cleanup(); }
});

test('Discard during a pending save leaves and does not cancel the save', async () => {
  const pending = deferred();
  const h = render({ updateItem: () => pending.promise });
  try {
    h.type('Oat milk');
    h.startSave();
    act(() => h.guard().callback({ data: { action: { type: 'GO_BACK' } }, repeat: () => { h.state.back++; } }));
    h.press('destructive');
    assert.equal(h.state.back, 1);
    assert.deepEqual(h.state.saved.map(s => s.name), ['Oat milk']);
    await act(async () => { pending.resolve({ ...item, name: 'Oat milk' }); });
    assert.deepEqual(h.state.saved.map(s => s.name), ['Oat milk'], 'the request was not repeated');
  } finally { h.cleanup(); }
});

test('after a failed save with an unchanged form, leaving no longer asks', async () => {
  const pending = deferred();
  const h = render({ updateItem: () => pending.promise.then(() => { throw new Error('offline'); }) });
  try {
    h.startSave();
    assert.equal(h.guard().prevent, true);
    await act(async () => { pending.resolve(); });
    assert.equal(h.guard().prevent, false);
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});

test('Cancel while the shopping prompt is open after a saved edit does not ask to discard', async () => {
  const h = render();
  try {
    h.chooseStatus('low');
    h.startSave();
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    assert.equal(h.state.alerts.length, 1, 'only the shopping prompt');
    assert.equal(h.state.alerts[0][0], 'shopping_prompt_title');
    assert.equal(h.guard().prevent, false);
    h.cancel();
    assert.equal(h.state.alerts.length, 1, 'no discard dialog');
    assert.equal(h.state.back, 1);
  } finally { h.cleanup(); }
});

test('Back on the discard question keeps editing; a later Back asks again', () => {
  const h = render();
  try {
    h.type('Oat milk');
    h.cancel();
    assert.equal(h.state.alerts.at(-1)[3].cancelable, true);
    act(() => h.state.alerts.at(-1)[3].onDismiss());
    assert.equal(h.state.back, 0);
    assert.equal(h.name().props.value, 'Oat milk');
    h.cancel();
    assert.equal(h.state.alerts.length, 2, 'the question came back');
    assert.equal(h.state.back, 0);
  } finally { h.cleanup(); }
});
