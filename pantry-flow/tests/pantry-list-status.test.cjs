const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');

const theme = load('lib/theme.ts');
const constants = load('lib/constants.ts');
const pagination = load('lib/pagination.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': pagination });
const shoppingData = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': pagination });
const pantryShopping = load('lib/pantry-shopping.ts');
const statusMenu = load('lib/status-menu.ts');
const t = key => key;
const NODE = { measureInWindow: cb => cb(10, 20, 30, 40) };
const mk = (id, name, status) => ({ id, household_id: 'h', name, category: 'dairy', location: 'fridge', status });

function render({ items: initial = [mk('1', 'Milk', 'in_stock')], addItem, shopping = [], reopenItem, deleteItem, shoppingLoading = false, shoppingError = null, pantryLoading = false } = {}) {
  const log = { alerts: [], writes: [], adds: [], reopens: [], deletes: [], announced: [], nav: [], onAlert: null };
  const store = { shopping, items: initial, unconfirmed: new Set(), household: 'h', scopeLive: true, force: () => {}, impl: null, pantryRefreshError: null, shoppingRefreshError: null };
  const cleanups = [];
  const set = fn => act(() => { fn(); store.force(); });
  store.commit = (id, status) => { store.items = store.items.map(i => (i.id === id ? { ...i, status } : i)); store.force(); };

  const native = { Keyboard: { dismiss: () => {} }, Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable', Modal: 'Modal',
    Platform: { OS: 'android' }, StyleSheet: { create: s => s, absoluteFill: {} }, Animated: { View: 'AnimatedView' },
    useWindowDimensions: () => ({ width: 400, height: 800 }),
    AccessibilityInfo: { setAccessibilityFocus: () => {} }, findNodeHandle: () => null,
    Alert: { alert: (...args) => { log.alerts.push(args); log.onAlert?.(); } },
    RefreshControl: 'RefreshControl',
    FlatList: ({ data, renderItem, keyExtractor, extraData }) => {
      // Like the real list: rows re-render only when data or extraData change.
      const last = React.useRef(null);
      const same = last.current && last.current.data === data && last.current.extra.length === extraData.length
        && last.current.extra.every((v, i) => v === extraData[i]);
      if (!same) {
        last.current = { data, extra: extraData,
          out: React.createElement('FlatList', null, data.map(item => React.createElement(React.Fragment, { key: keyExtractor(item) }, renderItem({ item })))) };
      }
      return last.current.out;
    } };
  const expoRouter = { useNavigation: () => ({ isFocused: () => true, addListener: () => () => {} }), useScrollToTop: () => {}, useFocusEffect: cb => React.useEffect(() => { const c = cb(); cleanups.push(c); return c; }, [cb]) };
  const mutation = load('hooks/useItemMutation.ts', { 'expo-router': expoRouter });
  const shoppingStub = { useShoppingItems: () => ({ loading: shoppingLoading, error: shoppingError, refreshError: store.shoppingRefreshError, items: store.shopping, scopeCheck: () => () => store.scopeLive !== false,
    addItem: async (input, options) => { log.adds.push(input); return (addItem ?? (async () => ({})))(input, options); },
    reopenItem: async id => { log.reopens.push(id); return (reopenItem ?? (async () => ({})))(id); },
    deleteItem: async id => { log.deletes.push(id); return (deleteItem ?? (async () => { store.shopping = store.shopping.filter(e => e.id !== id); store.force(); }))(id); } }) };
  const prompt = load('hooks/useShoppingPrompt.ts', { 'react-native': native, '@/hooks/useShoppingItems': shoppingStub,
    '@/lib/shopping-data': shoppingData, '@/lib/pantry-shopping': pantryShopping, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/hooks/household-scope': { useHouseholdScope: () => ({ householdId: store.household }) } });
  const selector = load('components/StatusSelector.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaInsetsContext: React.createContext(null) },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/lib/status-menu': statusMenu });
  const row = load('components/PantryItem.tsx', { 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': theme, '@/lib/constants': constants, './StatusBadge': { StatusBadge: 'Badge' }, '@/lib/i18n': { useTranslation: () => ({ t }) } });
  const { default: Screen } = load('app/(tabs)/index.tsx', {
    'react-native': native, 'expo-router': expoRouter, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/EmptyState': { EmptyState: 'EmptyState' }, '@/components/InlineError': { InlineError: 'InlineError' }, '@/components/Button': { Button: 'Button' },
    '@/components/PantryItem': row, '@/components/StatusSelector': selector,
    '@/hooks/useItemMutation': mutation, '@/hooks/useShoppingPrompt': prompt, '@/hooks/useShoppingItems': shoppingStub,
    '@/lib/shopping-data': shoppingData,
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/hooks/useSingleOpen': { useSingleOpen: () => {
      const go = path => { log.nav.push(path); log.navLocked = true; };
      go.isLocked = () => Boolean(log.navLocked);
      return go;
    } },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/lib/accessibility': { announce: m => log.announced.push(m) },
    '@/lib/pantry-data': pantryData, '@/lib/pantry-shopping': pantryShopping,
    '@/lib/status-menu': statusMenu,
    '@/components/SearchField': { SearchField: 'SearchField' }, '@/components/FilterSheet': { FilterSheet: 'FilterSheet' }, '@/lib/pantry-search': { filterPantryItems: items => items },
    '@/hooks/usePantryItems': { usePantryItems: () => {
      const [, bump] = React.useState(0);
      store.force = () => bump(n => n + 1);
      return { householdId: store.household, items: store.items, loading: pantryLoading, error: null, retry: () => {},
        refresh: () => {}, refreshing: false, refreshError: store.pantryRefreshError,
        setItemStatus: (id, next) => { log.writes.push([id, next]); return store.impl(id, next); },
        isUnconfirmed: id => store.unconfirmed.has(id) };
    } },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen), { createNodeMock: () => NODE }); });
  const by = id => renderer.root.findByProps({ testID: id });
  const has = id => renderer.root.findAllByProps({ testID: id }).length > 0;
  const label = id => by(`pantry-item-status-${id}`).props.accessibilityLabel;
  const open = id => act(() => by(`pantry-item-status-${id}`).props.onPress());
  const choose = status => act(() => by(`status-option-${status}`).props.onPress());
  const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });
  const press = text => log.alerts.at(-1)[2].find(b => b.text === text).onPress();
  const titles = () => log.alerts.map(a => a[0]);
  return { renderer, log, store, set, by, has, label, open, choose, flush, press, titles,
    blur: () => act(() => { cleanups.forEach(c => c?.()); }), unmount: () => act(() => renderer.unmount()) };
}
const changed = (id, name, from, to) => async () => ({ kind: 'changed', item: mk(id, name, to), previous: from });
async function change(h, id, status) { h.open(id); h.choose(status); await h.flush(); }

test('changing to the same status closes the selector without any call', async () => {
  const h = render({ items: [mk('1', 'Milk', 'low')] });
  h.store.impl = changed('1', 'Milk', 'low', 'low');
  try {
    h.open('1');
    assert.equal(h.has('status-modal'), true);
    h.choose('low');
    await h.flush();
    assert.equal(h.has('status-modal'), false);
    assert.equal(h.log.writes.length, 0);
    assert.equal(h.log.alerts.length, 0);
  } finally { h.unmount(); }
});

test('in stock to low, in stock to out, low to out and out to low prompt; changes to in stock do not', async () => {
  const cases = [['in_stock', 'low', true], ['in_stock', 'out', true], ['low', 'out', true], ['out', 'low', true],
    ['low', 'in_stock', false], ['out', 'in_stock', false]];
  for (const [from, to, prompts] of cases) {
    const h = render({ items: [mk('1', 'Milk', from)] });
    h.store.impl = async (id, next) => { h.store.commit(id, next); return { kind: 'changed', item: mk('1', 'Milk', next), previous: from }; };
    try {
      await change(h, '1', to);
      assert.deepEqual(h.titles(), prompts ? ['shopping_prompt_title'] : [], `${from} to ${to}`);
    } finally { h.unmount(); }
  }
});

test('an already result never prompts and announces the database status', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock')] });
  h.store.impl = async () => ({ kind: 'already', item: mk('1', 'Milk', 'low') });
  try {
    await change(h, '1', 'low');
    assert.equal(h.log.alerts.length, 0);
    assert.deepEqual(h.log.announced, ['Milk, status_low']);
  } finally { h.unmount(); }
});

test('a change to out on an item already open on the list shows no dialog but is announced (KAN-138)', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock')],
    shopping: [{ id: 's1', name: 'Milk', pantry_item_id: '1', is_checked: false }] });
  h.store.impl = changed('1', 'Milk', 'in_stock', 'out');
  try {
    await change(h, '1', 'out');
    assert.equal(h.log.alerts.length, 0);
    assert.deepEqual(h.log.announced, ['Milk, status_out']);
  } finally { h.unmount(); }
});

test('the prompt uses the returned name and id', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock')] });
  h.store.impl = changed('1', 'Oat milk', 'in_stock', 'low');
  try {
    await change(h, '1', 'low');
    assert.equal(h.log.alerts[0][1], 'Oat milk');
    await act(async () => { h.press('shopping_prompt_add'); await h.flush(); });
    assert.deepEqual(h.log.adds, [{ name: 'Oat milk', pantryItemId: '1', category: 'dairy' }]);
  } finally { h.unmount(); }
});

test('the badge keeps the old status while saving and after a failure', async () => {
  const h = render();
  const write = deferred();
  h.store.impl = () => write.promise;
  try {
    h.open('1'); h.choose('low'); await h.flush();
    assert.equal(h.label('1'), 'Milk, status_in_stock');
    write.reject({ code: 'x' });
    await h.flush();
    assert.equal(h.label('1'), 'Milk, status_in_stock');
  } finally { h.unmount(); }
});

test('a failed status write shows Status not changed with the mapped reason', async () => {
  for (const [error, message] of [[{ code: 'x' }, 'err_save_item'], [{ code: 'PF_PANTRY_MISSING' }, 'err_item_missing']]) {
    const h = render();
    h.store.impl = async () => { throw error; };
    try {
      await change(h, '1', 'low');
      assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['status_not_changed_title', message]]);
    } finally { h.unmount(); }
  }
});

test('a failed shopping add after a successful change shows the shopping notice and keeps the new status', async () => {
  const h = render({ addItem: async () => { throw { code: '23505' }; } });
  h.store.impl = async (id, next) => { h.store.commit(id, next); return { kind: 'changed', item: mk('1', 'Milk', next), previous: 'in_stock' }; };
  try {
    await change(h, '1', 'low');
    await act(async () => { h.press('shopping_prompt_add'); await h.flush(); });
    assert.deepEqual(h.titles(), ['shopping_prompt_title', 'shopping_prompt_failed_title']);
    assert.equal(h.log.alerts[1][1], 'Milk\nerr_duplicate_shopping_item');
    assert.equal(h.label('1'), 'Milk, status_low');
  } finally { h.unmount(); }
});

test('a double tap on an option or a second status control writes once', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] });
  const write = deferred();
  h.store.impl = () => write.promise;
  try {
    h.open('1');
    const tap = h.by('status-option-low').props.onPress;
    act(() => { tap(); tap(); });
    await h.flush();
    assert.deepEqual(h.log.writes, [['1', 'low']]);
    h.open('2');
    assert.equal(h.has('status-modal'), false, 'no selector while the write is in flight');
    assert.equal(h.log.writes.length, 1);
    write.reject({ code: 'x' });
    await h.flush();
  } finally { h.unmount(); }
});

test('other status controls are disabled only while the write is in flight', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] });
  const write = deferred();
  h.store.impl = () => write.promise;
  const disabled = id => Boolean(h.by(`pantry-item-status-${id}`).props.disabled);
  try {
    assert.deepEqual([disabled('1'), disabled('2')], [false, false]);
    h.open('1'); h.choose('low'); await h.flush();
    assert.deepEqual([disabled('1'), disabled('2')], [true, true]);
    write.reject({ code: 'x' });
    await h.flush();
    assert.deepEqual([disabled('1'), disabled('2')], [false, false]);
  } finally { h.unmount(); }
});

test('the changed item edit action is disabled while its write is in flight and re-enabled after success, failure and a missing record', async () => {
  const outcomes = [
    ['success', async () => ({ kind: 'changed', item: mk('1', 'Milk', 'in_stock'), previous: 'out' })],
    ['failure', async () => { throw { code: 'x' }; }],
    ['missing', async () => { throw { code: 'PF_PANTRY_MISSING' }; }]];
  for (const [name, outcome] of outcomes) {
    const h = render({ items: [mk('1', 'Milk', 'out'), mk('2', 'Eggs', 'in_stock')] });
    const gate = deferred();
    h.store.impl = async (...args) => { await gate.promise; return outcome(...args); };
    const edit = id => Boolean(h.by(`pantry-item-${id}`).props.disabled);
    try {
      h.open('1'); h.choose('in_stock'); await h.flush();
      assert.deepEqual([edit('1'), edit('2')], [true, false], `${name} in flight`);
      gate.resolve();
      await h.flush();
      assert.deepEqual([edit('1'), edit('2')], [false, false], `${name} settled`);
    } finally { h.unmount(); }
  }
});

test('a lost prompt leaves the status controls usable', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] });
  h.store.impl = async (id, next) => ({ kind: 'changed', item: mk(id, id === '1' ? 'Milk' : 'Eggs', next), previous: 'in_stock' });
  try {
    await change(h, '1', 'low');
    assert.equal(h.log.alerts.length, 1, 'prompt never answered');
    assert.equal(h.by('pantry-item-status-2').props.disabled, false);
    await change(h, '2', 'out');
    assert.deepEqual(h.log.writes, [['1', 'low'], ['2', 'out']]);
  } finally { h.unmount(); }
});

test('a newer change invalidates an unanswered prompt', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] });
  h.store.impl = async (id, next) => ({ kind: 'changed', item: mk(id, id === '1' ? 'Milk' : 'Eggs', next), previous: 'in_stock' });
  try {
    await change(h, '1', 'low');
    const firstAdd = h.log.alerts[0][2].find(b => b.text === 'shopping_prompt_add');
    await change(h, '2', 'out');
    await act(async () => { firstAdd.onPress(); await h.flush(); });
    assert.deepEqual(h.log.adds, []);
  } finally { h.unmount(); }
});

test('the selector closes on blur and a later choice writes nothing', async () => {
  const h = render();
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    h.open('1');
    const stale = h.by('status-option-low').props.onPress;
    h.blur();
    assert.equal(h.has('status-modal'), false);
    act(() => { stale(); });
    await h.flush();
    assert.equal(h.log.writes.length, 0);
    assert.equal(h.log.alerts.length, 0);
    h.open('1');
    assert.equal(h.has('status-modal'), false, 'no selector opens while unfocused');
  } finally { h.unmount(); }
});

test('the status control is ignored while a navigation is pending', () => {
  for (const start of [
    h => act(() => h.by('pantry-item-1').props.onPress()),
    h => act(() => h.by('pantry-fab-add').props.onPress())]) {
    const h = render();
    try {
      start(h);
      assert.equal(h.log.nav.length, 1);
      h.open('1');
      assert.equal(h.has('status-modal'), false);
    } finally { h.unmount(); }
  }
});

test('a newer non-prompting change invalidates an unanswered prompt', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'low')] });
  h.store.impl = async (id, next) => ({ kind: 'changed', item: mk(id, id === '1' ? 'Milk' : 'Eggs', next),
    previous: id === '1' ? 'in_stock' : 'low' });
  try {
    await change(h, '1', 'low');
    const firstAdd = h.log.alerts[0][2].find(b => b.text === 'shopping_prompt_add');
    await change(h, '2', 'in_stock');
    assert.equal(h.log.alerts.length, 1, 'the second change does not prompt');
    await act(async () => { firstAdd.onPress(); await h.flush(); });
    assert.deepEqual(h.log.adds, []);
  } finally { h.unmount(); }
});

test('a completion after the list lost focus shows no prompt and no notice', async () => {
  for (const write of [
    () => Promise.resolve({ kind: 'changed', item: mk('1', 'Milk', 'low'), previous: 'in_stock' }),
    () => Promise.reject({ code: 'x' })]) {
    const h = render();
    const gate = deferred();
    h.store.impl = async () => { await gate.promise; return write(); };
    try {
      h.open('1'); h.choose('low'); await h.flush();
      h.blur();
      gate.resolve();
      await h.flush();
      assert.equal(h.log.alerts.length, 0);
      assert.equal(h.log.announced.length, 0);
    } finally { h.unmount(); }
  }
});

test('the selector closes when its item leaves the list', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] });
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    h.open('1');
    assert.equal(h.has('status-modal'), true);
    h.set(() => { h.store.items = h.store.items.filter(i => i.id !== '1'); });
    assert.equal(h.has('status-modal'), false);
    assert.equal(h.log.writes.length, 0);
  } finally { h.unmount(); }
});

test('the result is announced only when no prompt follows', async () => {
  const h = render({ items: [mk('1', 'Milk', 'low'), mk('2', 'Eggs', 'in_stock')] });
  h.store.impl = async (id, next) => (id === '1'
    ? { kind: 'changed', item: mk('1', 'Milk', next), previous: 'low' }
    : { kind: 'already', item: mk('2', 'Eggs', 'out') });
  try {
    await change(h, '1', 'in_stock');
    assert.deepEqual(h.log.announced, ['Milk, status_in_stock']);
    await change(h, '2', 'out');
    assert.deepEqual(h.log.announced, ['Milk, status_in_stock', 'Eggs, status_out']);
    assert.equal(h.log.alerts.length, 0);
    h.store.impl = changed('1', 'Milk', 'low', 'out');
    await change(h, '1', 'out');
    assert.equal(h.log.alerts.length, 1);
    assert.equal(h.log.announced.length, 2, 'a prompt follows, so nothing is announced');
  } finally { h.unmount(); }
});

test('opening the selector passes the status control ref for focus return', () => {
  const h = render();
  try {
    h.open('1');
    const sel = h.renderer.root.findAll(n => n.props && n.props.returnFocusTo && n.props.anchor)[0];
    assert.equal(sel.props.returnFocusTo.current, NODE);
    assert.deepEqual(sel.props.anchor, { x: 10, y: 20, width: 30, height: 40 });
  } finally { h.unmount(); }
});

test('a prompt requested inside the locked operation blocks a second selection (lock gap)', async () => {
  const h = render({ items: [mk('1', 'Milk', 'in_stock')] });
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    h.open('1');
    const stale = h.by('status-option-out').props.onPress;
    h.log.onAlert = () => { stale(); };
    h.choose('low');
    await h.flush();
    assert.equal(h.log.alerts.length, 1);
    assert.deepEqual(h.log.writes, [['1', 'low']]);
  } finally { h.unmount(); }
});

test('an uncertain outcome shows Status change not confirmed, never prompts, and keeps edit disabled until confirmed', async () => {
  const h = render();
  h.store.impl = async () => {
    h.store.unconfirmed.add('1');
    throw { code: 'PF_PANTRY_STATUS_UNKNOWN' };
  };
  const edit = () => Boolean(h.by('pantry-item-1').props.disabled);
  try {
    await change(h, '1', 'low');
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['status_unconfirmed_title', 'err_status_unconfirmed']]);
    assert.equal(edit(), true);
    assert.equal(h.label('1'), 'Milk, status_in_stock');
    h.set(() => { h.store.unconfirmed.delete('1'); });
    assert.equal(edit(), false);
  } finally { h.unmount(); }
});

test('a timed-out session wait shows the plain not-changed message, not the unconfirmed one (KAN-161)', async () => {
  const h = render();
  const { awaitSessionBeforeWrite } = load('lib/auth-timeout.ts');
  const error = await awaitSessionBeforeWrite({ auth: { getSession: () => new Promise(() => {}) } }, 1).then(() => assert.fail('the wait should time out'), e => e);
  h.store.impl = async () => { throw error; };
  try {
    await change(h, '1', 'low');
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['status_not_changed_title', 'err_save_item']]);
    assert.equal(h.label('1'), 'Milk, status_in_stock');
  } finally { h.unmount(); }
});

test('a conflict shows the conflict message and the reconciled status', async () => {
  const h = render();
  h.store.impl = async () => { h.store.commit('1', 'out'); throw { code: 'PF_PANTRY_STATUS_CONFLICT' }; };
  try {
    await change(h, '1', 'low');
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['status_not_changed_title', 'err_status_conflict']]);
    assert.equal(h.label('1'), 'Milk, status_out');
  } finally { h.unmount(); }
});

test('a household change while the prompt is open makes a later Add do nothing', async () => {
  const h = render();
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    await change(h, '1', 'low');
    assert.equal(h.log.alerts.length, 1);
    h.set(() => { h.store.household = 'other'; });
    await act(async () => { h.press('shopping_prompt_add'); await h.flush(); });
    assert.deepEqual(h.log.adds, []);
  } finally { h.unmount(); }
});

// ---- cart button on the row (KAN-151) ----
const cartId = id => `pantry-item-cart-${id}`;
const iconOf = h => h.by(cartId('1')).findAllByType('Icon')[0].props.name;
const cartLabel = h => h.by(cartId('1')).props.accessibilityLabel;
const openEntry = (id, name, over = {}) => ({ id, name, pantry_item_id: null, is_checked: false, ...over });
const pressCart = (h, id = '1') => act(() => { h.by(cartId(id)).props.onPress(); });

test('the cart shows the add state, or the on-list state when an open entry exists, for any status', async () => {
  for (const status of ['in_stock', 'low', 'out']) {
    const h = render({ items: [mk('1', 'Milk', status)] });
    try {
      assert.equal(cartLabel(h), 'Milk, pantry_add_to_shopping');
      assert.equal(iconOf(h), 'cart-outline');
    } finally { h.unmount(); }
  }
  const h = render({ shopping: [openEntry('s1', ' milk ')] });
  try {
    assert.equal(cartLabel(h), 'pantry_on_shopping_list_remove_a11y');
    assert.equal(iconOf(h), 'cart');
  } finally { h.unmount(); }
});

test('a completed entry alone leaves the cart in the add state', () => {
  const h = render({ shopping: [openEntry('s1', 'Milk', { is_checked: true })] });
  try { assert.equal(cartLabel(h), 'Milk, pantry_add_to_shopping'); } finally { h.unmount(); }
});

test('the cart is hidden while the shopping list is loading or failed, or the pantry is loading', () => {
  for (const options of [{ shoppingLoading: true }, { shoppingError: 'err_load_shopping' }, { pantryLoading: true }]) {
    const h = render(options);
    try { assert.equal(h.has(cartId('1')), false, JSON.stringify(options)); } finally { h.unmount(); }
  }
});

test('the cart is hidden while the pantry list has a failed re-read and shown again once it clears (KAN-132)', () => {
  const h = render();
  try {
    h.set(() => { h.store.pantryRefreshError = 'err_load_items'; });
    assert.equal(h.has(cartId('1')), false);
    h.set(() => { h.store.pantryRefreshError = null; });
    assert.equal(h.has(cartId('1')), true);
  } finally { h.unmount(); }
});

test('the cart is hidden while the shopping list has a failed re-read and shown again once it clears (KAN-132)', () => {
  const h = render();
  try {
    h.set(() => { h.store.shoppingRefreshError = 'err_load_shopping'; });
    assert.equal(h.has(cartId('1')), false);
    h.set(() => { h.store.shoppingRefreshError = null; });
    assert.equal(h.has(cartId('1')), true);
  } finally { h.unmount(); }
});

test('a tap adds the item once with its link, announces it, switches the icon and never writes the status', async () => {
  let h;
  h = render({ addItem: async input => { h.store.shopping = [openEntry('n1', input.name, { pantry_item_id: input.pantryItemId })]; h.store.force(); } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.adds, [{ name: 'Milk', pantryItemId: '1', category: 'dairy' }]);
    assert.deepEqual(h.log.reopens, []);
    assert.deepEqual(h.log.announced, ['pantry_added_to_shopping']);
    assert.deepEqual(h.log.writes, []);
    assert.equal(h.label('1'), 'Milk, status_in_stock');
    assert.equal(iconOf(h), 'cart');
    assert.equal(h.log.alerts.length, 0);
  } finally { h.unmount(); }
});

test('a tap reactivates the completed entry instead of adding, and writes no status', async () => {
  const h = render({ items: [mk('1', 'Milk', 'low')], shopping: [openEntry('c1', 'Milk', { is_checked: true, pantry_item_id: '1' })] });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.reopens, ['c1']);
    assert.deepEqual(h.log.adds, []);
    assert.deepEqual(h.log.announced, ['shopping_restock_reactivated']);
    assert.deepEqual(h.log.writes, []);
  } finally { h.unmount(); }
});

test('a tap on an active cart deletes exactly that entry, writes no status and shows the inactive cart (KAN-213)', async () => {
  const h = render({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' }), openEntry('s2', 'Eggs')] });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.deletes, ['s1']);
    assert.deepEqual([h.log.adds, h.log.reopens, h.log.writes, h.log.alerts], [[], [], [], []]);
    assert.equal(iconOf(h), 'cart-outline');
    assert.equal(cartLabel(h), 'Milk, pantry_add_to_shopping');
  } finally { h.unmount(); }
});

test('the linked entry is removed before a same-name unlinked one (KAN-213 D-1b)', async () => {
  const h = render({ shopping: [openEntry('s0', 'milk'), openEntry('s1', 'Milk drink', { pantry_item_id: '1' })] });
  try { pressCart(h); await h.flush(); assert.deepEqual(h.log.deletes, ['s1']); } finally { h.unmount(); }
});

test('an unlinked open entry with the same normalized name is removed (KAN-213 D-1b)', async () => {
  const h = render({ shopping: [openEntry('s1', ' MILK ')] });
  try { pressCart(h); await h.flush(); assert.deepEqual(h.log.deletes, ['s1']); } finally { h.unmount(); }
});

test('rename regression: an entry linked to a renamed item is not B\'s cart; B\'s tap skips, A\'s tap deletes (KAN-213 owner fix)', async () => {
  const h = render({
    items: [mk('1', 'Oat milk', 'in_stock'), mk('2', 'Milk', 'in_stock')],
    shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' })],
  });
  try {
    assert.equal(h.by(cartId('2')).props.accessibilityLabel, 'Milk, pantry_add_to_shopping');
    assert.equal(h.by(cartId('2')).findAllByType('Icon')[0].props.name, 'cart-outline');
    assert.equal(h.by(cartId('1')).props.accessibilityLabel, 'pantry_on_shopping_list_remove_a11y');
    pressCart(h, '2');
    await h.flush();
    assert.deepEqual([h.log.deletes, h.log.adds, h.log.reopens], [[], [], []]);
    assert.deepEqual(h.log.announced, ['shopping_restock_skipped']);
    assert.equal(undoRows(h).length, 0);
    pressCart(h, '1');
    await h.flush();
    assert.deepEqual(h.log.deletes, ['s1']);
  } finally { h.unmount(); }
});

test('the cart stays active until the server confirmed the delete (KAN-213)', async () => {
  const write = deferred();
  const h = render({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' })], deleteItem: () => write.promise });
  try {
    pressCart(h);
    await h.flush();
    assert.equal(iconOf(h), 'cart');
    assert.equal(h.by(cartId('1')).props.accessibilityState.busy, true);
    await act(async () => { h.store.shopping = []; write.resolve(); await h.flush(); });
    assert.equal(iconOf(h), 'cart-outline');
  } finally { h.unmount(); }
});

test('a second tap while the delete runs does nothing (KAN-213)', async () => {
  const write = deferred();
  const h = render({ shopping: [openEntry('s1', 'Milk')], deleteItem: () => write.promise });
  try {
    pressCart(h);
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.deletes, ['s1']);
    write.resolve();
    await h.flush();
  } finally { h.unmount(); }
});

test('a rejected delete keeps the cart active and shows the named failure notice (KAN-213, KAN-173)', async () => {
  const h = render({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' })], deleteItem: async () => { throw { code: '42501' }; } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['cart_remove_failed_title', 'Milk\nerr_shopping_permission']]);
    assert.equal(iconOf(h), 'cart');
    assert.deepEqual(h.log.announced, []);
    assert.equal(h.by(cartId('1')).props.accessibilityState.disabled, false);
  } finally { h.unmount(); }
});

test('an ambiguous delete shows the unconfirmed notice and announces nothing (KAN-213)', async () => {
  const h = render({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' })], deleteItem: async () => { throw { code: 'PF_WRITE_UNCONFIRMED' }; } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['cart_remove_unconfirmed_title', 'Milk\nerr_change_unconfirmed']]);
    assert.deepEqual(h.log.announced, []);
    assert.equal(iconOf(h), 'cart');
  } finally { h.unmount(); }
});

test('removing an entry another phone already removed is done: no notice, no Undo row, the cart shows the list as it is (KAN-213)', async () => {
  const gone = async function () { throw { code: 'PF_SHOPPING_MISSING' }; };
  let h;
  h = render({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' })],
    deleteItem: async id => { h.store.shopping = h.store.shopping.filter(e => e.id !== id); h.store.force(); await gone(); } });
  try {
    assert.equal(iconOf(h), 'cart');
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.alerts, []);
    assert.equal(undoRows(h).length, 0);
    assert.deepEqual(h.log.announced, []);
    assert.equal(iconOf(h), 'cart-outline');
  } finally { h.unmount(); }
});

test('a second tap while the request runs does nothing, and the cart is busy', async () => {
  const write = deferred();
  const h = render({ addItem: () => write.promise });
  try {
    pressCart(h);
    pressCart(h);
    await h.flush();
    assert.equal(h.log.adds.length, 1);
    assert.equal(h.by(cartId('1')).props.accessibilityState.busy, true);
    assert.equal(h.by(cartId('1')).props.accessibilityState.disabled, true);
    write.resolve({});
    await h.flush();
    assert.equal(h.by(cartId('1')).props.accessibilityState.busy, false);
  } finally { h.unmount(); }
});

test('the pending state is per item: another row can still be added meanwhile', async () => {
  const write = deferred();
  const h = render({ items: [mk('1', 'Milk', 'low'), mk('2', 'Eggs', 'out')], addItem: input => (input.pantryItemId === '1' ? write.promise : Promise.resolve({})) });
  try {
    pressCart(h);
    pressCart(h, '2');
    await h.flush();
    assert.deepEqual(h.log.adds.map(a => a.pantryItemId), ['1', '2']);
  } finally { h.unmount(); }
});

test('a shopping add that fails after the user switched tab shows one notice naming the item (KAN-160)', async () => {
  const gate = deferred();
  const h = render({ addItem: async () => { await gate.promise; throw { code: '23505' }; } });
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    await change(h, '1', 'low');
    await act(async () => { h.press('shopping_prompt_add'); await h.flush(); });
    h.blur();
    gate.resolve();
    await h.flush();
    assert.deepEqual(h.log.alerts.slice(1).map(a => [a[0], a[1]]), [['shopping_prompt_failed_title', 'Milk\nerr_duplicate_shopping_item']]);
  } finally { h.unmount(); }
});

test('no notice for a shopping add that fails after the scope ended (KAN-160)', async () => {
  const gate = deferred();
  const h = render({ addItem: async () => { await gate.promise; throw { code: '23505' }; } });
  h.store.impl = changed('1', 'Milk', 'in_stock', 'low');
  try {
    await change(h, '1', 'low');
    await act(async () => { h.press('shopping_prompt_add'); await h.flush(); });
    h.blur();
    h.store.scopeLive = false;
    gate.resolve();
    await h.flush();
    assert.equal(h.log.alerts.length, 1);
  } finally { h.unmount(); }
});

test('a duplicate answer from another phone counts as already on the list, not as an error', async () => {
  const h = render({ addItem: async () => { throw { code: '23505' }; } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.announced, ['shopping_restock_skipped']);
    assert.equal(h.log.alerts.length, 0);
  } finally { h.unmount(); }
});

test('a failed add shows the not-added notice with the mapped reason, announces nothing and the tap can be repeated', async () => {
  for (const [error, message] of [[{ code: 'x' }, 'err_save_shopping'], [{ code: '42501' }, 'err_shopping_permission']]) {
    const h = render({ addItem: async () => { throw error; } });
    try {
      pressCart(h);
      await h.flush();
      assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['shopping_prompt_failed_title', `Milk\n${message}`]]);
      assert.deepEqual(h.log.announced, []);
      assert.equal(h.by(cartId('1')).props.accessibilityState.disabled, false);
    } finally { h.unmount(); }
  }
});

test('an unconfirmed cart add names the item under the unconfirmed title(KAN-173, KAN-174)', async () => {
  const h = render({ addItem: async () => { throw { code: 'PF_WRITE_UNCONFIRMED' }; } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['shopping_add_unconfirmed_title', 'Milk\nerr_change_unconfirmed']]);
  } finally { h.unmount(); }
});

test('a failed reactivation shows the same notice', async () => {
  const h = render({ shopping: [openEntry('c1', 'Milk', { is_checked: true })], reopenItem: async () => { throw { code: 'PF_SHOPPING_MISSING' }; } });
  try {
    pressCart(h);
    await h.flush();
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['shopping_prompt_failed_title', 'Milk\nerr_shopping_missing']]);
  } finally { h.unmount(); }
});

// KAN-213 part 2: the inline Undo row. In this harness it is an inert host element; its props are the screen contract.
const undoRows = h => h.renderer.root.findAllByType('CartUndoRow');
const undoRow = h => undoRows(h)[0];
const removable = (over = {}) => ({ shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1', category: 'dairy', note: '2 l' })], ...over });
const pressUndo = h => act(() => { undoRow(h).props.onUndo(); });

test('the Undo row appears only after a confirmed removal, announced, directly beneath its own row (KAN-213)', async () => {
  const h = render(removable({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock'), mk('3', 'Rice', 'in_stock')] }));
  try {
    assert.equal(undoRows(h).length, 0);
    pressCart(h, '2'); // not linked to an entry: adds, no Undo
    await h.flush();
    assert.equal(undoRows(h).length, 0);
    pressCart(h);
    await h.flush();
    assert.equal(undoRows(h).length, 1);
    assert.equal(undoRow(h).props.name, 'Milk');
    assert.equal(undoRow(h).props.busy, false);
    const order = h.renderer.root.findByType('FlatList').children.map(c => c.props.item?.id ?? 'undo');
    assert.deepEqual(order, ['1', 'undo', '2', '3']);
    assert.deepEqual(h.log.announced.slice(-1), ['cart_removed_announce']);
  } finally { h.unmount(); }
});

test('no Undo row after a rejected or an ambiguous delete (KAN-213)', async () => {
  for (const code of ['42501', 'PF_WRITE_UNCONFIRMED']) {
    const h = render(removable({ deleteItem: async () => { throw { code }; } }));
    try {
      pressCart(h);
      await h.flush();
      assert.equal(undoRows(h).length, 0, code);
      assert.equal(h.log.announced.includes('cart_removed_announce'), false);
    } finally { h.unmount(); }
  }
});

test('Undo re-creates the entry with the captured name, link, category and note, then collapses (KAN-213 D-3a)', async () => {
  let h;
  h = render(removable({ addItem: async input => { h.store.shopping = [openEntry('n1', input.name, { pantry_item_id: input.pantryItemId })]; h.store.force(); } }));
  try {
    pressCart(h);
    await h.flush();
    pressUndo(h);
    await h.flush();
    assert.deepEqual(h.log.adds, [{ name: 'Milk', pantryItemId: '1', category: 'dairy', note: '2 l' }]);
    assert.equal(undoRows(h).length, 0);
    assert.equal(iconOf(h), 'cart');
    assert.deepEqual(h.log.alerts, []);
  } finally { h.unmount(); }
});

test('Undo answers "Already on the list" and collapses on a duplicate (23505) (KAN-213 D-3a)', async () => {
  const h = render(removable({ addItem: async () => { throw { code: '23505' }; } }));
  try {
    pressCart(h);
    await h.flush();
    pressUndo(h);
    await h.flush();
    assert.deepEqual(h.log.announced.slice(-1), ['shopping_restock_skipped']);
    assert.equal(undoRows(h).length, 0);
    assert.deepEqual(h.log.alerts, []);
  } finally { h.unmount(); }
});

test('a failed Undo shows the named failure notice, never claims a restore and keeps the row for a retry (KAN-213)', async () => {
  let fail = true;
  const h = render(removable({ addItem: async () => { if (fail) throw { code: '42501' }; } }));
  try {
    pressCart(h);
    await h.flush();
    const before = h.log.announced.length;
    pressUndo(h);
    await h.flush();
    assert.deepEqual(h.log.alerts.map(a => [a[0], a[1]]), [['shopping_prompt_failed_title', 'Milk\nerr_shopping_permission']]);
    assert.equal(undoRows(h).length, 1);
    assert.equal(undoRow(h).props.busy, false);
    assert.equal(h.log.announced.length, before);
    fail = false;
    pressUndo(h);
    await h.flush();
    assert.equal(h.log.adds.length, 2);
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('a second Undo press while the first runs does nothing and the row is busy (KAN-213)', async () => {
  const write = deferred();
  const h = render(removable({ addItem: () => write.promise }));
  try {
    pressCart(h);
    await h.flush();
    pressUndo(h);
    pressUndo(h);
    await h.flush();
    assert.equal(h.log.adds.length, 1);
    assert.equal(undoRow(h).props.busy, true);
    write.resolve();
    await h.flush();
  } finally { h.unmount(); }
});

test('the row goes away when its timer expires (KAN-213)', async () => {
  const h = render(removable());
  try {
    pressCart(h);
    await h.flush();
    act(() => { undoRow(h).props.onExpire(); });
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('another cart tap or a status change dismisses the row (KAN-213)', async () => {
  const h = render(removable({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')] }));
  h.store.impl = async (id, next) => ({ kind: 'already', item: mk(id, 'Milk', next) });
  try {
    pressCart(h);
    await h.flush();
    assert.equal(undoRows(h).length, 1);
    pressCart(h, '2');
    await h.flush();
    assert.equal(undoRows(h).length, 0);
    h.set(() => { h.store.shopping = [openEntry('s1', 'Milk', { pantry_item_id: '1' })]; });
    pressCart(h);
    await h.flush();
    assert.equal(undoRows(h).length, 1);
    await change(h, '2', 'low');
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('only one Undo row exists: a second removal replaces the first (KAN-213)', async () => {
  const h = render(removable({ items: [mk('1', 'Milk', 'in_stock'), mk('2', 'Eggs', 'in_stock')],
    shopping: [openEntry('s1', 'Milk', { pantry_item_id: '1' }), openEntry('s2', 'Eggs', { pantry_item_id: '2' })] }));
  try {
    pressCart(h, '1');
    await h.flush();
    pressCart(h, '2');
    await h.flush();
    assert.equal(undoRows(h).length, 1);
    assert.equal(undoRow(h).props.name, 'Eggs');
  } finally { h.unmount(); }
});

test('a household switch drops the Undo row, and it is not shown again when the household switches back (KAN-213)', async () => {
  const h = render(removable());
  try {
    pressCart(h);
    await h.flush();
    h.set(() => { h.store.household = 'other'; });
    assert.equal(undoRows(h).length, 0);
    h.set(() => { h.store.household = 'h'; });
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('a removal that confirms after the scope changed shows no Undo row, and a late Undo answer is dropped silently (KAN-213)', async () => {
  const write = deferred();
  const h = render(removable({ deleteItem: () => write.promise }));
  try {
    pressCart(h);
    await h.flush();
    h.store.scopeLive = false;
    write.resolve();
    await h.flush();
    assert.equal(undoRows(h).length, 0);
    assert.equal(h.log.announced.includes('cart_removed_announce'), false);
  } finally { h.unmount(); }
  const late = deferred();
  const g = render(removable({ addItem: () => late.promise }));
  try {
    pressCart(g);
    await g.flush();
    pressUndo(g);
    g.set(() => { g.store.household = 'other'; });
    late.reject({ code: '42501' });
    await g.flush();
    assert.deepEqual(g.log.alerts, []);
    assert.equal(g.log.announced.includes('pantry_added_to_shopping'), false);
  } finally { g.unmount(); }
});

test('leaving the tab drops the row (KAN-213)', async () => {
  const h = render(removable());
  try {
    pressCart(h);
    await h.flush();
    h.blur();
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('an expiry while Undo is in flight does not drop the row, so a failed Undo can be retried (KAN-213)', async () => {
  const write = deferred();
  let first = true;
  const h = render(removable({ addItem: () => { if (first) { first = false; return write.promise; } return Promise.resolve({}); } }));
  try {
    pressCart(h);
    await h.flush();
    pressUndo(h);
    await h.flush();
    act(() => { undoRow(h).props.onExpire(); });
    assert.equal(undoRows(h).length, 1);
    write.reject({ code: '42501' });
    await h.flush();
    assert.equal(undoRows(h).length, 1);
    assert.equal(undoRow(h).props.busy, false);
    pressUndo(h);
    await h.flush();
    assert.equal(h.log.adds.length, 2);
    assert.equal(undoRows(h).length, 0);
  } finally { h.unmount(); }
});

test('Undo of a long-named entry asks to restore it, so the name is not refused (KAN-338)', async () => {
  const name = 'n'.repeat(200);
  const options = [];
  const h = render(removable({ shopping: [openEntry('s1', name, { pantry_item_id: '1' })], addItem: async (input, option) => { options.push([input.name, option]); } }));
  try {
    pressCart(h);
    await h.flush();
    pressUndo(h);
    await h.flush();
    assert.deepEqual(options, [[name, { storedName: name }]]);
  } finally { h.unmount(); }
});
