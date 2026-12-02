const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred, inertReactNative } = require('./helpers.cjs');

// KAN-158 (DATA-04): a newer app version may store a category or location this build does not know.
// Reading tolerates it, shows it as Other and never rewrites it unless the user picks a value.
const constants = load('lib/constants.ts');
const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
const theme = load('lib/theme.ts');
const row = (over = {}) => ({ id: '1', household_id: 'h', name: 'Milk', status: 'in_stock',
  category: 'dairy', location: 'fridge', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const unknown = (over = {}) => row({ category: 'spices', location: 'garage', ...over });

test('parsing a row with an unknown category and location keeps the row and the stored values', () => {
  const parsed = data.parseItem(unknown());
  assert.equal(parsed.category, 'spices');
  assert.equal(parsed.location, 'garage');
});

test('parsing still rejects an invalid status', () => {
  assert.throws(() => data.parseItem(unknown({ status: 'invalid' })));
});

test('parsing still rejects a row without a usable name', () => {
  assert.throws(() => data.parseItem(unknown({ name: '   ' })));
});

test('an unknown category displays as the Other category key', () => {
  assert.equal(constants.categoryKey('spices'), 'other');
});

test('a known category keeps its own key', () => {
  assert.equal(constants.categoryKey('dairy'), 'dairy');
});

test('an inherited object property name is not a known category', () => {
  assert.equal(constants.categoryKey('constructor'), 'other');
});

test('an unknown location displays as the Other location key', () => {
  assert.equal(constants.locationKey('garage'), 'other');
});

test('a known location keeps its own key', () => {
  assert.equal(constants.locationKey('freezer'), 'freezer');
});

test('a newly chosen unknown category is still rejected on write', () => {
  assert.throws(() => data.validateItem(unknown({ location: 'fridge' })));
});

test('a newly chosen unknown location is still rejected on write', () => {
  assert.throws(() => data.validateItem(unknown({ category: 'dairy' })));
});

test('a write passes the stored unknown category through when it is unchanged', () => {
  const out = data.validateItem(row({ category: 'spices' }), { category: 'spices', location: 'fridge' });
  assert.equal(out.category, 'spices');
});

test('a write passes the stored unknown location through when it is unchanged', () => {
  const out = data.validateItem(row({ location: 'garage' }), { category: 'dairy', location: 'garage' });
  assert.equal(out.location, 'garage');
});

test('a different unknown category than the stored one is rejected', () => {
  assert.throws(() => data.validateItem(row({ category: 'deli_x' }), { category: 'spices', location: 'fridge' }));
});

// Provider fixture: scripted Supabase mock that records update payloads.
function fixture() {
  const calls = [], queue = [], reads = [];
  const supabase = { auth: { getSession: async () => ({ data: { session: null }, error: null }) }, from() {
    const call = { payload: undefined, filters: {} };
    calls.push(call);
    const next = () => Promise.resolve(queue.shift());
    const chain = {
      update(payload) { call.payload = payload; return chain; },
      select() { return chain; },
      eq(key, value) { call.filters[key] = value; return chain; },
      single: next, maybeSingle: next,
    };
    return chain;
  } };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  const { PantryProvider, usePantryItems } = load('hooks/usePantryItems.tsx', {
    ...boundary, './household-list': load('hooks/household-list.ts', boundary),
    '@/lib/pantry-data': { ...data, fetchAllItems: () => { const d = deferred(); reads.push(d); return d.promise; } },
  });
  let api;
  function One() { api = usePantryItems(); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(PantryProvider, null, React.createElement(One))); });
  return { calls, queue, reads, get api() { return api; }, dispose() { act(() => renderer.unmount()); } };
}
const ok = value => ({ data: value, error: null });

test('a loaded item with unknown values stays in the list with its stored values', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([unknown()]));
  assert.equal(f.api.items.length, 1);
  assert.equal(f.api.items[0].category, 'spices');
  assert.equal(f.api.items[0].location, 'garage');
  f.dispose();
});

test('renaming an item with unknown values writes the stored category and location unchanged', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([unknown()]));
  f.queue.push(ok(unknown({ name: 'Oat milk' })));
  await act(async () => { await f.api.updateItem('1', { name: 'Oat milk', category: 'spices', location: 'garage', status: 'in_stock' }); });
  assert.deepEqual(f.calls[0].payload, { name: 'Oat milk', category: 'spices', location: 'garage', status: 'in_stock' });
  f.dispose();
});

test('picking a real category on an item with an unknown one writes the picked value', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([unknown()]));
  f.queue.push(ok(unknown({ category: 'dairy' })));
  await act(async () => { await f.api.updateItem('1', { name: 'Milk', category: 'dairy', location: 'garage', status: 'in_stock' }); });
  assert.equal(f.calls[0].payload.category, 'dairy');
  assert.equal(f.calls[0].payload.location, 'garage');
  f.dispose();
});

test('an update cannot introduce an unknown value that is not the stored one', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([unknown()]));
  await act(async () => {
    await assert.rejects(f.api.updateItem('1', { name: 'Milk', category: 'deli_x', location: 'garage', status: 'in_stock' }), /Invalid pantry item/);
  });
  assert.equal(f.calls.length, 0);
  f.dispose();
});

test('a status change on an item with unknown values writes only the status and keeps the row', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([unknown()]));
  f.queue.push(ok(unknown({ status: 'low' })));
  await act(async () => { await f.api.setItemStatus('1', 'low'); });
  assert.deepEqual(f.calls[0].payload, { status: 'low' });
  assert.equal(f.api.items[0].status, 'low');
  assert.equal(f.api.items[0].category, 'spices');
  f.dispose();
});

// Edit screen: what the form hands to updateItem.
function renderEdit(item, items) {
  let pantryItems = items;
  const state = { saved: [] };
  const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable',
    ScrollView: 'ScrollView', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' },
    Alert: { alert: () => {} }, StyleSheet: { create: s => s } };
  const expoRouter = { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({ id: '1' }),
    usePreventRemove: () => {} };
  const t = key => key;
  const guard = load('hooks/useDiscardGuard.ts', { 'react-native': native, 'expo-router': expoRouter, '@/lib/i18n': { useTranslation: () => ({ t }) } });
  let renderer;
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
    '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: () => {} } }),
    '@/lib/pantry-data': data,
    '@/hooks/usePantryItems': { usePantryItems: () => ({ ...(pantryItems ? { items: pantryItems } : {}), loading: false, error: null, retry: () => {},
      getItem: () => item,
      updateItem: async (id, input) => { state.saved.push(input); return { ...item, ...input }; },
      deleteItem: async () => {} }) },
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ prompting: false, offer: async () => {} }) },
  });
  act(() => { renderer = create(React.createElement(Screen)); });
  const byId = id => renderer.root.findByProps({ testID: id });
  const chips = prefix => renderer.root.findAll(n => n.type === 'OptionChips' && n.props.testIDPrefix === prefix)[0];
  return { state, chips, cleanup: () => act(() => renderer.unmount()),
    setPantry: next => { pantryItems = next; act(() => renderer.update(React.createElement(Screen))); },
    type: text => act(() => byId('edit-item-name').props.onChangeText(text)),
    chooseStatus: s => act(() => byId(`edit-item-status-${s}`).props.onPress()),
    save: () => act(async () => { await byId('edit-item-save').props.onPress(); }) };
}

test('saving a rename on the edit screen sends the stored unknown category and location', async () => {
  const h = renderEdit(unknown());
  try {
    h.type('Oat milk');
    await h.save();
    assert.equal(h.state.saved.length, 1);
    assert.equal(h.state.saved[0].category, 'spices');
    assert.equal(h.state.saved[0].location, 'garage');
  } finally { h.cleanup(); }
});

test('saving a status change on the edit screen sends the stored unknown category and location', async () => {
  const h = renderEdit(unknown());
  try {
    h.chooseStatus('low');
    await h.save();
    assert.equal(h.state.saved[0].status, 'low');
    assert.equal(h.state.saved[0].category, 'spices');
    assert.equal(h.state.saved[0].location, 'garage');
  } finally { h.cleanup(); }
});

test('the edit screen offers Other as the selected chip for an unknown category', () => {
  const h = renderEdit(unknown());
  try {
    assert.equal(h.chips('edit-item-category').props.value, 'other');
  } finally { h.cleanup(); }
});

test('the edit screen offers Other as the selected chip for an unknown location', () => {
  const h = renderEdit(unknown());
  try {
    assert.equal(h.chips('edit-item-location').props.value, 'other');
  } finally { h.cleanup(); }
});

test('picking a category on the edit screen replaces the stored unknown category', async () => {
  const h = renderEdit(unknown());
  try {
    act(() => h.chips('edit-item-category').props.onChange('dairy'));
    await h.save();
    assert.equal(h.state.saved[0].category, 'dairy');
    assert.equal(h.state.saved[0].location, 'garage');
  } finally { h.cleanup(); }
});

test('picking Other on the edit screen replaces the stored unknown category with other', async () => {
  const h = renderEdit(unknown());
  try {
    act(() => h.chips('edit-item-category').props.onChange('other'));
    await h.save();
    assert.equal(h.state.saved[0].category, 'other');
  } finally { h.cleanup(); }
});

// KAN-156 (UX-28): Edit Item orders the chips by use and still shows the item's own value selected.
test('the edit screen orders the chips by use and shows the current value of the item selected', () => {
  const stored = row({ category: 'grains', location: 'cabinet' });
  const items = [stored, row({ category: 'snacks', location: 'fridge' }), row({ category: 'snacks', location: 'fridge' })];
  const h = renderEdit(stored, items);
  try {
    assert.equal(h.chips('edit-item-category').props.options[0], 'snacks');
    assert.equal(h.chips('edit-item-location').props.options[0], 'fridge');
    assert.equal(h.chips('edit-item-category').props.options.at(-1), 'other');
    assert.equal(h.chips('edit-item-category').props.value, 'grains');
    assert.equal(h.chips('edit-item-location').props.value, 'cabinet');
  } finally { h.cleanup(); }
});

test('the edit screen still shows an unknown stored value as Other with the ordered chips', () => {
  const stored = unknown();
  const h = renderEdit(stored, [stored, row({ category: 'dairy' }), row({ category: 'dairy' })]);
  try {
    assert.equal(h.chips('edit-item-category').props.options[0], 'dairy');
    assert.equal(h.chips('edit-item-category').props.value, 'other');
    assert.equal(h.chips('edit-item-location').props.value, 'other');
  } finally { h.cleanup(); }
});

test('the edit screen keeps its chip order when the pantry changes while the form is open', () => {
  const stored = row({ category: 'grains', location: 'cabinet' });
  const h = renderEdit(stored, [stored, row({ category: 'snacks', location: 'fridge' })]);
  try {
    const order = () => [h.chips('edit-item-category').props.options.join(), h.chips('edit-item-location').props.options.join()];
    const opened = order();
    h.setPantry([stored, ...Array.from({ length: 4 }, () => row({ category: 'dairy', location: 'freezer' }))]);
    assert.deepEqual(order(), opened);
  } finally { h.cleanup(); }
});

test('the edit screen keeps the fixed order when items arrive after it opened (F1-2)', () => {
  const stored = row({ category: 'grains', location: 'cabinet' });
  const h = renderEdit(stored);
  try {
    assert.deepEqual(h.chips('edit-item-category').props.options, [...constants.CATEGORIES]);
    h.setPantry([stored, row({ category: 'snacks', location: 'fridge' }), row({ category: 'snacks', location: 'fridge' })]);
    assert.deepEqual(h.chips('edit-item-category').props.options, [...constants.CATEGORIES]);
    assert.deepEqual(h.chips('edit-item-location').props.options, [...constants.LOCATIONS]);
  } finally { h.cleanup(); }
});
