const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');
const { parseShoppingView, shoppingViewKey } = load('lib/shopping-view.ts');
const { createAccountDeletion } = load('lib/account-deletion.ts');

// One hook mounted with a fake AsyncStorage; `reads` and `writes` record what it was asked.
function mount(storage, initialUser) {
  const reports = [];
  const { useShoppingView } = load('hooks/useShoppingView.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    '@/lib/shopping-view': { parseShoppingView, shoppingViewKey },
    '@/lib/crash-reporting': { reportHandledError: (_sdk, site, error) => reports.push({ site, error }) },
  });
  const seen = { current: null };
  function Probe({ userId }) { seen.current = useShoppingView(userId); return null; }
  let renderer;
  act(() => { renderer = create(React.createElement(Probe, { userId: initialUser })); });
  return { seen, reports, rerender: userId => act(() => { renderer.update(React.createElement(Probe, { userId })); }) };
}
const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); }); };

test('parses only list and tiles', () => {
  assert.equal(parseShoppingView('tiles'), 'tiles');
  for (const raw of ['list', null, '', 'grid', 'TILES']) assert.equal(parseShoppingView(raw), 'list');
});

test('key is removed by the account-deletion cleanup', async () => {
  const store = new Map([[shoppingViewKey('u1'), 'tiles'], ['other', 'keep']]);
  const storage = {
    getItem: async k => (store.has(k) ? store.get(k) : null), setItem: async (k, v) => { store.set(k, v); },
    removeItem: async k => { store.delete(k); }, getAllKeys: async () => [...store.keys()],
  };
  const service = createAccountDeletion({
    storage, main: () => ({ userId: 'u1', accessToken: 't' }),
    call: async path => (path === 'ticket' ? { status: 200, code: 'ticket', ticket: 'tk' } : { status: 200, code: 'deleted', ticket: null }),
    createSession: () => ({ freshSignIn: async () => ({ kind: 'ready', accessToken: 'tmp' }), revoke: async () => ({ kind: 'proven' }), accountDeleted() {} }),
    localSignOut: async () => {}, resetProviders() {}, now: () => 0,
  });
  await service.resume();
  assert.equal(service.open(), true);
  await service.submit('a@example.test', 'fake-password');
  assert.equal(service.snapshot().phase, 'cleaned_up');
  assert.equal(store.has(shoppingViewKey('u1')), false);
  assert.equal(store.get('other'), 'keep');
});

test('defaults to list before the read answers and without a user', async () => {
  const read = deferred();
  const calls = [];
  const storage = { getItem: key => { calls.push(key); return read.promise; }, setItem: async () => {} };
  const pending = mount(storage, 'u1');
  assert.equal(pending.seen.current.view, 'list');
  const none = mount(storage, undefined);
  assert.equal(none.seen.current.view, 'list');
  assert.deepEqual(calls, [shoppingViewKey('u1')], 'no read without a user');
  read.resolve('tiles');
  await settle();
});

test('restores the stored choice', async () => {
  const h = mount({ getItem: async () => 'tiles', setItem: async () => {} }, 'u1');
  await settle();
  assert.equal(h.seen.current.view, 'tiles');
});

test('setView persists', async () => {
  const writes = [];
  const h = mount({ getItem: async () => null, setItem: async (k, v) => { writes.push([k, v]); } }, 'u1');
  await settle();
  act(() => h.seen.current.setView('tiles'));
  assert.equal(h.seen.current.view, 'tiles');
  assert.deepEqual(writes, [[shoppingViewKey('u1'), 'tiles']]);
});

test('a late read does not override a newer choice', async () => {
  const read = deferred();
  const h = mount({ getItem: () => read.promise, setItem: async () => {} }, 'u1');
  act(() => h.seen.current.setView('tiles'));
  read.resolve('list');
  await settle();
  assert.equal(h.seen.current.view, 'tiles');
});

test('isolates accounts', async () => {
  const late = deferred();
  const values = { [shoppingViewKey('u1')]: 'tiles' };
  let first = true;
  const h = mount({ getItem: key => (key === shoppingViewKey('u1') && !first ? late.promise : Promise.resolve(values[key] ?? null)), setItem: async () => {} }, 'u1');
  await settle();
  assert.equal(h.seen.current.view, 'tiles');
  first = false;
  h.rerender('u2');
  await settle();
  assert.equal(h.seen.current.view, 'list');
  // A u1 read that answers after the switch is ignored.
  h.rerender('u1');
  h.rerender('u2');
  late.resolve('tiles');
  await settle();
  assert.equal(h.seen.current.view, 'list');
});

test('read failure falls back to list', async () => {
  const h = mount({ getItem: async () => { throw new Error('disk'); }, setItem: async () => {} }, 'u1');
  await settle();
  assert.equal(h.seen.current.view, 'list');
});

test('write failure keeps the new view', async () => {
  const h = mount({ getItem: async () => null, setItem: async () => { throw new Error('disk full'); } }, 'u1');
  await settle();
  act(() => h.seen.current.setView('tiles'));
  await settle();
  assert.equal(h.seen.current.view, 'tiles');
  assert.equal(h.reports.length, 1);
  assert.equal(h.reports[0].site, 'shopping-view-write');
});
