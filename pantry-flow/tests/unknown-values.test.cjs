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

test('parsing keeps a row with an unknown status, which displays as unknown (KAN-338)', () => {
  const parsed = data.parseItem(unknown({ status: 'expired' }));
  assert.equal(parsed.status, 'expired');
  assert.equal(constants.statusKey(parsed.status), 'unknown');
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

// KAN-338 (DATA-05): a migration may add a status value or allow longer names. The oldest supported build is the
// first one that contains this change; builds up to 0.1.5 still refuse such rows and are protected only by the
// migration order rule in docs/process/risk-tiers.md.
const longName = 'n'.repeat(200);
const pagination = load('lib/pagination.ts');
const shoppingData = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': pagination });
const pantryShopping = load('lib/pantry-shopping.ts');
const newer = () => [row({ id: '1', status: 'expired' }), row({ id: '2', name: longName })];

// The real read of a provider (fetchAll...) over a client that answers one page.
function listProvider(file, dataPath, dataModule, rows) {
  const supabase = { auth: { getSession: async () => ({ data: { session: null }, error: null }) }, from() {
    const chain = { select: () => chain, eq: () => chain, order: () => chain,
      range: async (from, to) => ({ data: rows.slice(from, to + 1), count: rows.length, error: null }) };
    return chain;
  } };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  return load(file, { ...boundary, './household-list': load('hooks/household-list.ts', boundary), [dataPath]: dataModule });
}

test('the pantry screen lists rows with an unknown status and a 200-character name, not the load error (KAN-338)', async () => {
  const provider = listProvider('hooks/usePantryItems.tsx', '@/lib/pantry-data', data, newer());
  const native = { Keyboard: { dismiss: () => {} }, Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable',
    Platform: { OS: 'android' }, StyleSheet: { create: s => s, absoluteFill: {} }, Animated: { View: 'AnimatedView' },
    RefreshControl: 'RefreshControl', Alert: { alert: () => {} },
    FlatList: ({ data: list }) => React.createElement('FlatList', { ids: list.map(item => item.id) }) };
  const t = key => key;
  const { default: Screen } = load('app/(tabs)/index.tsx', {
    'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' }, '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    'expo-router': { useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }), useScrollToTop: () => {}, useFocusEffect: () => {} },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/InlineError': { InlineError: 'InlineError' },
    '@/components/Button': { Button: 'Button' }, '@/components/PantryItem': { PantryItem: 'PantryItem' },
    '@/components/StatusSelector': { StatusSelector: 'StatusSelector' }, '@/components/SearchField': { SearchField: 'SearchField' },
    '@/components/FilterSheet': { FilterSheet: 'FilterSheet' }, '@/lib/pantry-search': { filterPantryItems: list => list },
    '@/hooks/useItemMutation': { useItemMutation: () => ({ busy: false, run: async () => {} }) },
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ invalidate: () => {} }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ items: [], loading: false, error: null, refreshError: null }) },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/hooks/useSingleOpen': { useSingleOpen: () => Object.assign(() => {}, { isLocked: () => false }) },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/lib/pantry-data': data, '@/lib/shopping-data': shoppingData, '@/lib/pantry-shopping': pantryShopping, '@/hooks/usePantryItems': provider,
  });
  let renderer;
  await act(async () => { renderer = create(React.createElement(provider.PantryProvider, null, React.createElement(Screen))); });
  try {
    assert.deepEqual(renderer.root.findByType('FlatList').props.ids, ['1', '2']);
    assert.equal(renderer.root.findAll(n => n.props.children === 'err_load_items').length, 0);
  } finally { act(() => renderer.unmount()); }
});

test('the shopping list loads a row with a 200-character name, without a load error (KAN-338)', async () => {
  const shoppingRow = (id, name) => ({ id, household_id: 'h', pantry_item_id: null, name, is_checked: false, category: null,
    note: null, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' });
  const provider = listProvider('hooks/useShoppingItems.tsx', '@/lib/shopping-data', shoppingData,
    [shoppingRow('1', longName), shoppingRow('2', 'Milk')]);
  let api;
  function One() { api = provider.useShoppingItems(); return null; }
  let renderer;
  await act(async () => { renderer = create(React.createElement(provider.ShoppingProvider, null, React.createElement(One))); });
  try {
    assert.equal(api.error, null);
    assert.deepEqual(api.items.map(item => item.name), [longName, 'Milk']);
  } finally { act(() => renderer.unmount()); }
});

test('a shopping read keeps a long name and still refuses a blank or untrimmed one, and a write refuses the long one (KAN-338)', () => {
  const stored = name => ({ id: '1', household_id: 'h', pantry_item_id: null, name, is_checked: false, completed_at: null,
    created_by: null, created_at: 'a', updated_at: 'a' });
  assert.equal(shoppingData.parseShoppingItem(stored(longName)).name, longName);
  for (const name of ['', '   ', ' Milk ']) assert.throws(() => shoppingData.parseShoppingItem(stored(name)));
  assert.throws(() => shoppingData.validateShoppingName(longName), error => error.code === 'PF_INVALID_SHOPPING');
});

test('statusKey keeps the known statuses and maps anything else, inherited names included, to unknown (KAN-338)', () => {
  for (const status of constants.STATUSES) assert.equal(constants.statusKey(status), status);
  for (const status of ['expired', 'constructor', '__proto__', '']) assert.equal(constants.statusKey(status), 'unknown');
});

test('a write passes the stored unknown status through when it is unchanged, and refuses a new one (KAN-338)', () => {
  const stored = row({ status: 'expired' });
  assert.equal(data.validateItem(stored, stored).status, 'expired');
  assert.equal(data.validateItem(row({ status: 'low' }), stored).status, 'low');
  assert.throws(() => data.validateItem(row({ status: 'frozen_solid' }), stored));
  assert.throws(() => data.validateItem(row({ status: 'expired' }), row()));
});

test('a write passes an unchanged long name through, and refuses a new or edited long one (KAN-338)', () => {
  const stored = row({ name: longName });
  assert.equal(data.validateItem(stored, stored).name, longName);
  assert.throws(() => data.validateItem(row({ name: `${longName}x` }), stored));
  assert.throws(() => data.validateItem(row({ name: longName }), row()));
  assert.throws(() => data.validateItem(row({ name: longName })));
});

test('restocking and marking as In Stock leave an item with an unknown status alone (KAN-338)', () => {
  const items = [row({ id: '1', status: 'expired' }), row({ id: '2', name: 'Eggs', status: 'low' })];
  const plan = pantryShopping.planRestock(items, []);
  assert.deepEqual([plan.add.map(i => i.id), plan.reactivate, plan.skip], [['2'], [], []]);
  const bought = items.map(item => ({ id: `s${item.id}`, pantry_item_id: item.id, name: item.name, is_checked: true,
    completed_at: '2026-01-02', created_at: '2026-01-01' }));
  assert.deepEqual(pantryShopping.planMarkInStock(items, bought).mark.map(i => i.id), ['2']);
});

test('a status change from or to an unknown status offers no shopping add (KAN-338)', () => {
  assert.equal(pantryShopping.offersShoppingAdd('expired', 'low'), false);
  assert.equal(pantryShopping.offersShoppingAdd('expired', 'out'), false);
  assert.equal(pantryShopping.offersShoppingAdd('in_stock', 'expired'), false);
});

test('picking a known status on an item with an unknown one writes it against the stored value (KAN-338)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row({ status: 'expired' })]));
  f.queue.push(ok(row({ status: 'low' })));
  await act(async () => { await f.api.setItemStatus('1', 'low'); });
  assert.deepEqual(f.calls[0].payload, { status: 'low' });
  assert.equal(f.calls[0].filters.status, 'expired');
  assert.equal(f.api.items[0].status, 'low');
  f.dispose();
});

test('renaming an item with an unknown status or a long name writes the stored values unchanged (KAN-338)', async () => {
  for (const [stored, change] of [[row({ status: 'expired' }), { name: 'Oat milk' }], [row({ name: longName }), { status: 'low' }]]) {
    const f = fixture();
    await act(async () => f.reads[0].resolve([stored]));
    const written = { name: stored.name, category: stored.category, location: stored.location, status: stored.status, ...change };
    f.queue.push(ok({ ...stored, ...written }));
    await act(async () => { await f.api.updateItem('1', written); });
    assert.deepEqual(f.calls[0].payload, written);
    f.dispose();
  }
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
  return { state, chips, byId, cleanup: () => act(() => renderer.unmount()),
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

test('a rename on the edit screen keeps an unknown status, with no status pill selected (KAN-338)', async () => {
  const h = renderEdit(unknown({ status: 'expired' }));
  try {
    for (const s of constants.STATUSES) assert.equal(h.byId(`edit-item-status-${s}`).props.accessibilityState.checked, false);
    h.type('Oat milk');
    await h.save();
    assert.equal(h.state.saved[0].status, 'expired');
  } finally { h.cleanup(); }
});

test('picking a status on the edit screen replaces an unknown one (KAN-338)', async () => {
  const h = renderEdit(unknown({ status: 'expired' }));
  try {
    h.chooseStatus('out');
    await h.save();
    assert.equal(h.state.saved[0].status, 'out');
  } finally { h.cleanup(); }
});

test('the edit screen saves an unchanged long name and refuses an edited long one (KAN-338)', async () => {
  const h = renderEdit(row({ name: longName }));
  try {
    assert.equal(h.byId('edit-item-name').props.maxLength, 200);
    h.chooseStatus('low');
    await h.save();
    assert.equal(h.state.saved[0].name, longName);
    h.type(longName.slice(1));
    await h.save();
    assert.equal(h.state.saved.length, 1);
    assert.equal(h.byId('edit-item-name').props.error, 'err_item_name_length');
  } finally { h.cleanup(); }
});

// Fix round 1: an unknown status set on another device must not be overwritten by the compare-and-set retry.
// Both cases go through setItemStatus, the write behind the status sheet and "mark bought items as In Stock";
// they differ only in the status this device had loaded.
for (const seen of ['low', 'out']) {
  test(`setItemStatus from a loaded '${seen}': an unknown status set elsewhere is a conflict, not overwritten, and the list takes it (KAN-338)`, async () => {
    const f = fixture();
    await act(async () => f.reads[0].resolve([row({ status: seen })]));
    f.queue.push(ok(null), ok(row({ status: 'expired' })));
    let failure;
    await act(async () => { await f.api.setItemStatus('1', 'in_stock').catch(error => { failure = error; }); });
    assert.equal(failure?.code, data.PANTRY_STATUS_CONFLICT);
    assert.equal(failure.current.status, 'expired');
    assert.equal(f.calls.filter(call => call.payload).length, 1);
    assert.equal(f.calls.length, 2);
    assert.equal(f.api.items[0].status, 'expired');
    assert.equal(pantryShopping.markOutcome(undefined, failure), 'failed');
    assert.equal(pantryShopping.endsMarkRun(failure), false);
    f.dispose();
  });
}

// The shopping provider over a client that records writes and answers each with the written row.
function shoppingWrites(stored) {
  const writes = [];
  const supabase = { auth: { getSession: async () => ({ data: { session: null }, error: null }) }, from() {
    let written;
    const record = payload => { writes.push(payload); written = { ...stored, ...payload }; return chain; };
    const chain = { select: () => chain, eq: () => chain, order: () => chain, insert: record, update: record,
      range: async () => ({ data: [stored], count: 1, error: null }),
      single: async () => ({ data: written, error: null }) };
    return chain;
  } };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user: { id: 'u' } }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: 'h', loading: false, error: null, refreshHousehold: async () => {} }) } };
  const provider = load('hooks/useShoppingItems.tsx', { ...boundary, './household-list': load('hooks/household-list.ts', boundary), '@/lib/shopping-data': shoppingData });
  let api;
  function One() { api = provider.useShoppingItems(); return null; }
  let renderer;
  const mount = () => act(async () => { renderer = create(React.createElement(provider.ShoppingProvider, null, React.createElement(One))); });
  return { writes, mount, get api() { return api; }, dispose() { act(() => renderer.unmount()); } };
}
const longEntry = { id: '1', household_id: 'h', pantry_item_id: null, name: longName, is_checked: false, category: null,
  note: null, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' };
const invalidName = error => error.code === 'PF_INVALID_SHOPPING';

test('a shopping save keeps an unchanged long name and refuses a changed long one (KAN-338)', async () => {
  const f = shoppingWrites(longEntry);
  await f.mount();
  try {
    await act(async () => { await f.api.updateDetails('1', { name: longName, category: 'dairy', note: 'two' }); });
    assert.deepEqual(f.writes, [{ name: longName, category: 'dairy', note: 'two' }]);
    await act(async () => { await assert.rejects(f.api.updateDetails('1', { name: `${longName}x`, category: null, note: null }), invalidName); });
    await act(async () => { await assert.rejects(f.api.updateDetails('unknown-id', { name: longName, category: null, note: null }), invalidName); });
    assert.equal(f.writes.length, 1);
  } finally { f.dispose(); }
});

test('only a restored entry may be added with a long name (KAN-338)', async () => {
  const f = shoppingWrites({ ...longEntry, name: 'Milk' });
  await f.mount();
  try {
    await act(async () => { await assert.rejects(f.api.addItem({ name: longName }), invalidName); });
    await act(async () => { await assert.rejects(f.api.addItem({ name: `${longName}x` }, { storedName: longName }), invalidName); });
    assert.equal(f.writes.length, 0);
    await act(async () => { await f.api.addItem({ name: longName, note: 'two' }, { storedName: longName }); });
    assert.equal(f.writes[0].name, longName);
    assert.equal(f.writes[0].note, 'two');
  } finally { f.dispose(); }
});
