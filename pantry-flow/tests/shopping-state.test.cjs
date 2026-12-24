const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');
const { readContract, writeContract } = require('./list-provider-contract.cjs');
const real = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': load('lib/pagination.ts') });
const row = (id = '1', name = 'Milk', checked = false, household_id = 'h') => ({ id, household_id, pantry_item_id: null,
  name, is_checked: checked, completed_at: checked ? '2026-01-02' : null, created_by: 'u',
  created_at: '2026-01-01', updated_at: '2026-01-01' });

function fixture() {
  let user = { id: 'u' }, household = 'h', scope = { loading: false, error: null };
  let first, second;
  const reads = [];
  const calls = [];
  const impl = {};
  const record = op => (...args) => { calls.push(op); return impl[op](...args); };
  const refreshes = [];
  const listeners = new Set();
  const appState = { listeners, emit: state => { for (const listener of [...listeners]) listener(state); } };
  const reactNative = { AppState: { addEventListener(_type, listener) {
    listeners.add(listener); return { remove: () => listeners.delete(listener) }; } } };
  const boundary = { 'react-native': reactNative, '@/lib/supabase': { supabase: {} }, '@/lib/auth': { useAuth: () => ({ user }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: household, loading: scope.loading, error: scope.error,
      refreshHousehold: async () => { refreshes.push(1); } }) } };
  const { ShoppingProvider, useShoppingItems } = load('hooks/useShoppingItems.tsx', {
    ...boundary, './household-list': load('hooks/household-list.ts', boundary),
    '@/lib/shopping-data': { ...real,
      fetchAllShoppingItems: () => { const d = deferred(); reads.push(d); return d.promise; },
      insertShoppingItem: record('insert'), renameShoppingItem: record('rename'),
      setShoppingItemChecked: record('check'), updateShoppingDetails: record('details'), deleteShoppingItem: record('delete'),
      deleteCompletedShoppingItems: record('clearCompleted') },
  });
  function One() { first = useShoppingItems(); return null; }
  function Two() { second = useShoppingItems(); return null; }
  const tree = () => React.createElement(ShoppingProvider, null, React.createElement(One), React.createElement(Two));
  let renderer;
  act(() => { renderer = create(tree()); });
  // Starts a rename that stays pending; the returned function lets it finish.
  const pendWrite = () => {
    const pending = deferred();
    impl.rename = () => pending.promise;
    act(() => { void first.renameItem('1', 'Oat milk').catch(() => {}); });
    return () => pending.resolve(row('1', 'Oat milk'));
  };
  return { reads, calls, impl, refreshes, appState, pendWrite, get first() { return first; }, get second() { return second; },
    useShoppingItems,
    change(nextUser, nextHousehold, nextScope = scope) { user = nextUser; household = nextHousehold; scope = nextScope; act(() => renderer.update(tree())); },
    dispose() { act(() => renderer.unmount()); } };
}

test('both consumers observe add, rename, complete, reopen and delete; old reads cannot undo a write', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  let refresh;
  act(() => { refresh = f.first.fetchItems(); });
  f.impl.insert = async () => row('1', 'Milk');
  await act(async () => { await f.first.addItem({ name: ' Milk ' }); });
  assert.equal(f.first.items.length, 1);
  assert.equal(f.second.items.length, 1);
  await act(async () => { f.reads[1].resolve([]); await refresh; });
  assert.equal(f.first.items.length, 1);
  f.impl.rename = async () => row('1', 'Oat milk');
  await act(async () => { await f.second.renameItem('1', 'Oat milk'); });
  assert.equal(f.first.items[0].name, 'Oat milk');
  f.impl.check = async (_c, _h, _id, checked) => row('1', 'Oat milk', checked);
  await act(async () => { await f.first.completeItem('1'); });
  assert.equal(f.second.items[0].is_checked, true);
  await act(async () => { await f.second.reopenItem('1'); });
  assert.equal(f.first.items[0].is_checked, false);
  assert.equal(f.first.getItem('1').name, 'Oat milk');
  f.impl.delete = async () => {};
  await act(async () => { await f.second.deleteItem('1'); });
  assert.equal(f.first.items.length, 0);
  assert.equal(f.first.getItem('1'), null);
  f.dispose();
});

readContract({ fixture, row: (id, household) => row(id, 'Milk', false, household), loadError: 'err_load_shopping' });

// KAN-282: the adapter for the shared write contract. The provider calls the data function synchronously,
// so each write's answer is bound when it starts.
const contractErrors = {
  missing: () => Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' }),
  unclear: () => new Error('TypeError: Network request failed'),
  refused: () => Object.assign(new Error('denied'), { code: '42501' }),
};
const contractWrite = (f, op, id, answer, who = 'first') => {
  f.impl[{ add: 'insert', edit: 'rename', remove: 'delete' }[op]] = async () => {
    const result = await answer;
    if (result !== 'ok') throw contractErrors[result]();
    return op === 'remove' ? undefined : row(id, `${op === 'add' ? 'Item' : 'Edited'} ${id}`);
  };
  const consumer = f[who];
  if (op === 'add') return consumer.addItem({ name: `Item ${id}` });
  if (op === 'edit') return consumer.renameItem(id, `Edited ${id}`);
  return consumer.deleteItem(id);
};
writeContract({ fixture, row: (id, household) => row(id, 'Milk', false, household), loadError: 'err_load_shopping',
  write: contractWrite, sent: f => f.calls.length, edited: item => item.name.startsWith('Edited') });

test('a household error retries the shared lookup, not the list read', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  const reads = f.reads.length;
  f.change({ id: 'u' }, null, { loading: false, error: 'err_household' });
  assert.equal(f.first.error, 'err_household');
  await act(async () => { await f.first.retry(); });
  assert.equal(f.refreshes.length, 1);
  assert.equal(f.reads.length, reads);
  f.dispose();
});

test('a pending change locks the same item while other items stay available', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), row('2', 'Eggs')]));
  const pending = deferred();
  f.impl.check = () => pending.promise;
  f.impl.delete = async () => {};
  let first, second, other;
  act(() => {
    first = f.first.completeItem('1');
    second = f.second.deleteItem('1');
    other = f.second.deleteItem('2');
  });
  let outcomes;
  await act(async () => {
    pending.resolve(row('1', 'Milk', true));
    outcomes = await Promise.allSettled([first, second, other]);
  });
  assert.equal(outcomes[0].status, 'fulfilled');
  assert.equal(outcomes[1].status, 'rejected');
  assert.equal(outcomes[1].reason.message, 'Shopping item change is already pending');
  assert.equal(outcomes[2].status, 'fulfilled');
  assert.deepEqual(f.calls, ['check', 'delete']);
  assert.deepEqual(f.first.items.map(i => [i.id, i.is_checked]), [['1', true]]);
  await act(async () => { await f.first.deleteItem('1'); });
  assert.equal(f.first.items.length, 0);
  f.dispose();
});

test('client duplicate checks apply to open items only', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), row('2', 'Eggs', true), row('3', 'Bread')]));
  const hasCode = code => e => e.code === code;
  await act(async () => {
    await assert.rejects(f.first.addItem({ name: ' milk ' }), hasCode('23505'));
    await assert.rejects(f.first.renameItem('3', 'MILK'), hasCode('23505'));
    await assert.rejects(f.first.renameItem('3', '   '), hasCode('PF_INVALID_SHOPPING'));
  });
  assert.deepEqual(f.calls, []);
  f.impl.insert = async () => row('4', 'Eggs');
  await act(async () => { await f.first.addItem({ name: 'Eggs' }); });
  assert.deepEqual(f.calls, ['insert']);
  assert.equal(f.first.items.filter(i => i.name === 'Eggs').length, 2);
  f.impl.rename = async () => row('2', 'Milk', true);
  await act(async () => { await f.first.renameItem('2', 'Milk'); });
  assert.deepEqual(f.calls, ['insert', 'rename']);
  await act(async () => { await assert.rejects(f.first.reopenItem('2'), hasCode('23505')); });
  assert.deepEqual(f.calls, ['insert', 'rename']);
  assert.equal(f.first.getItem('2').is_checked, true);
  f.dispose();
});

test('editing an open entry into another open name is refused before anything is sent (KAN-334)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), row('3', 'Bread')]));
  // A lost connection: only the check on the device can still answer "duplicate".
  f.impl.details = async () => { throw new TypeError('Network request failed'); };
  await act(async () => { await assert.rejects(f.first.updateDetails('3', { name: ' MILK ', category: null, note: null }), e => e.code === '23505'); });
  assert.deepEqual(f.calls, []);
  f.dispose();
});

test('failed or malformed writes leave state intact and allow retry', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk', true)]));
  const before = f.first.items;
  // A confirmed (coded) rejection; a write without a database answer is the KAN-127 test below.
  const rejected = () => { throw Object.assign(new Error('server rejected the write'), { code: 'XX000' }); };
  f.impl.rename = async () => rejected();
  f.impl.insert = async () => rejected();
  await act(async () => {
    await assert.rejects(f.first.renameItem('1', 'Oat'), /rejected/);
    await assert.rejects(f.first.addItem({ name: 'Eggs' }), /rejected/);
    // A name the rules refuse is rejected before anything is sent, never as an unknown outcome.
    await assert.rejects(f.first.addItem({ name: '   ' }), e => e.code === 'PF_INVALID_SHOPPING');
  });
  assert.deepEqual(f.first.items, before);
  assert.equal(f.reads.length, 1);
  // A malformed answer arrives after the server accepted the write, so it is not a failure:
  // the outcome is unconfirmed and the list is re-read (KAN-127).
  f.impl.check = async () => real.parseShoppingItem({ id: '1' });
  await act(async () => {
    await assert.rejects(f.first.completeItem('1'), e => e.code === real.WRITE_UNCONFIRMED && /Invalid shopping item/.test(e.cause.message));
  });
  assert.deepEqual(f.first.items, before);
  assert.equal(f.reads.length, 2);
  await act(async () => f.reads[1].resolve([row('1', 'Milk', true)]));
  f.impl.check = async (_c, _h, _id, checked) => row('1', 'Milk', checked);
  await act(async () => { await f.first.reopenItem('1'); });
  assert.equal(f.first.items[0].is_checked, false);
  await act(async () => { await f.first.completeItem('1'); });
  f.impl.check = async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); };
  await act(async () => { await assert.rejects(f.first.reopenItem('1'), e => e.code === 'PGRST116'); });
  assert.equal(f.reads.length, 3);
  await act(async () => f.reads[2].resolve([]));
  assert.equal(f.first.items.length, 0);
  assert.equal(f.first.loading, false);
  f.dispose();
});

test('a missing-record failure re-reads so a row deleted elsewhere disappears', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), row('2', 'Eggs')]));
  f.impl.rename = async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); };
  const original = Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' });
  f.impl.delete = async () => { throw original; };
  let outcome;
  await act(async () => { outcome = await Promise.allSettled([f.first.renameItem('1', 'Oat')]); });
  assert.equal(outcome[0].status, 'rejected');
  assert.equal(outcome[0].reason.code, 'PGRST116');
  assert.equal(f.reads.length, 2);
  await act(async () => f.reads[1].resolve([row('2', 'Eggs')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  await act(async () => { await assert.rejects(f.second.deleteItem('2'), e => e === original); });
  assert.equal(f.reads.length, 3);
  await act(async () => f.reads[2].resolve([]));
  assert.deepEqual(f.first.items, []);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  f.dispose();
});

test('a missing-record re-read loses to a newer read and to a household change', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  f.impl.delete = async () => { throw Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' }); };
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === 'PF_SHOPPING_MISSING'); });
  assert.equal(f.reads.length, 2);
  let newer;
  act(() => { newer = f.first.fetchItems(); });
  await act(async () => { f.reads[2].resolve([row('1', 'Milk'), row('3', 'Tea')]); await newer; });
  await act(async () => f.reads[1].resolve([]));
  assert.deepEqual(f.first.items.map(i => i.id).sort(), ['1', '3']);
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === 'PF_SHOPPING_MISSING'); });
  assert.equal(f.reads.length, 4);
  f.change({ id: 'u' }, 'h2');
  await act(async () => f.reads[3].resolve([row('old', 'Milk', false, 'h')]));
  assert.deepEqual(f.first.items, []);
  await act(async () => f.reads[4].resolve([row('x', 'Tea', false, 'h2')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  f.dispose();
});

// KAN-127: a write that ends without a database answer (a timeout, a lost connection) may have
// been committed. It keeps the cached rows, re-reads, and reports an unknown outcome, never a failure.
test('a write without a database answer keeps cached rows, re-reads and reports an unknown outcome (KAN-127)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  const writes = {
    insert: () => f.first.addItem({ name: 'Eggs' }),
    rename: () => f.first.renameItem('1', 'Oat'),
    check: () => f.first.completeItem('1'),
    reopen: () => f.first.reopenItem('1'),
    delete: () => f.first.deleteItem('1'),
  };
  for (const [name, write] of Object.entries(writes)) {
    for (const error of [{ message: 'AbortError: The operation was aborted.', code: '' }, new TypeError('Network request failed')]) {
      const readsBefore = f.reads.length;
      f.impl[name === 'reopen' ? 'check' : name] = async () => { throw error; };
      await act(async () => {
        await assert.rejects(write(), e => e.code === real.WRITE_UNCONFIRMED && e.cause === error, name);
      });
      assert.equal(f.reads.length, readsBefore + 1, `${name} re-reads the list`);
      assert.deepEqual(f.first.items.map(i => [i.id, i.name, i.is_checked]), [['1', 'Milk', false]], `${name} keeps the cached rows`);
      await act(async () => f.reads.at(-1).resolve([row('1', 'Milk')]));
    }
  }
  assert.equal(f.first.loading, false);
  f.dispose();
});

test('the re-read after an unknown shopping add shows the item the server did commit (KAN-127)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  f.impl.insert = async () => { throw { message: 'AbortError', code: '' }; };
  await act(async () => { await assert.rejects(f.first.addItem({ name: 'Eggs' }), e => e.code === real.WRITE_UNCONFIRMED); });
  await act(async () => f.reads.at(-1).resolve([row('2', 'Eggs'), row('1', 'Milk')]));
  assert.deepEqual(f.first.items.map(i => i.name).sort(), ['Eggs', 'Milk']);
  assert.deepEqual(f.second.items.map(i => i.name).sort(), ['Eggs', 'Milk']);
  f.dispose();
});

test('a pending mutation cannot repopulate the next signed-in user list', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  const pending = deferred();
  f.impl.check = () => pending.promise;
  let completing;
  act(() => { completing = f.first.completeItem('1'); });
  f.change({ id: 'other-user' }, 'other-household');
  await act(async () => f.reads[1].resolve([row('other-item', 'Tea', false, 'other-household')]));
  await act(async () => { pending.resolve(row('1', 'Milk', true)); await completing; });
  assert.deepEqual(f.first.items.map(item => item.id), ['other-item']);
  f.dispose();
});

test('concurrent adds of one name leave exactly one item', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  const first = deferred();
  let n = 0;
  f.impl.insert = () => (++n === 1 ? first.promise : Promise.reject(Object.assign(new Error('dup'), { code: '23505' })));
  let a, b;
  act(() => { a = f.first.addItem({ name: 'Eggs' }); b = f.second.addItem({ name: 'Eggs' }); });
  let outcomes;
  await act(async () => { first.resolve(row('1', 'Eggs')); outcomes = await Promise.allSettled([a, b]); });
  assert.equal(outcomes[0].status, 'fulfilled');
  assert.equal(outcomes[1].status, 'rejected');
  assert.equal(outcomes[1].reason.code, '23505');
  assert.deepEqual(f.first.items.map(i => i.name), ['Eggs']);
  assert.deepEqual(f.second.items.map(i => i.name), ['Eggs']);
  f.dispose();
});

test('a write while the first read is in flight ends with the full server list, not a stuck spinner', async () => {
  const f = fixture();
  f.impl.insert = async () => row('new', 'New');
  await act(async () => { await f.first.addItem({ name: 'New' }); });
  await act(async () => f.reads[f.reads.length - 1].resolve([row('new', 'New'), row('a', 'A'), row('b', 'B')]));
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  assert.deepEqual(f.first.items.map(i => i.id).sort(), ['a', 'b', 'new']);
  f.dispose();
});

test('a successful write after a failed load re-reads instead of showing a partial list', async () => {
  const f = fixture();
  await act(async () => f.reads[0].reject(new Error('offline')));
  assert.equal(f.first.error, 'err_load_shopping');
  f.impl.insert = async () => row('new', 'New');
  await act(async () => { await f.first.addItem({ name: 'New' }); });
  await act(async () => f.reads[f.reads.length - 1].resolve([row('new', 'New'), row('a', 'A')]));
  assert.equal(f.reads.length, 2);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  assert.deepEqual(f.first.items.map(i => i.id).sort(), ['a', 'new']);
  f.dispose();
});

test('a failed write after a failed load keeps the load error and retry recovers', async () => {
  const f = fixture();
  await act(async () => f.reads[0].reject(new Error('offline')));
  f.impl.insert = async () => { throw new Error('offline'); };
  await act(async () => {
    await assert.rejects(f.first.addItem({ name: 'New' }), e => e.code === real.WRITE_UNCONFIRMED && /offline/.test(e.cause.message));
  });
  await act(async () => f.reads[f.reads.length - 1].reject(new Error('offline')));
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, 'err_load_shopping');
  let retry;
  act(() => { retry = f.first.retry(); });
  await act(async () => { f.reads[f.reads.length - 1].resolve([row('a', 'A')]); await retry; });
  assert.equal(f.first.error, null);
  assert.equal(f.first.loading, false);
  assert.deepEqual(f.first.items.map(i => i.id), ['a']);
  f.dispose();
});

test("a write that resolves after a household change does not appear in the new household's list", async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  const pending = deferred();
  f.impl.insert = () => pending.promise;
  let adding;
  act(() => { adding = f.first.addItem({ name: 'Eggs' }); });
  f.change({ id: 'u' }, 'h2');
  await act(async () => f.reads[1].resolve([row('x', 'Tea', false, 'h2')]));
  await act(async () => { pending.resolve(row('late', 'Eggs', false, 'h')); await adding; });
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  f.dispose();
});

test("a read started under the old household cannot populate the new household's list", async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  let oldRead;
  act(() => { oldRead = f.first.fetchItems(); });
  f.change({ id: 'u' }, 'h2');
  await act(async () => { f.reads[1].resolve([row('old', 'Milk', false, 'h')]); await oldRead; });
  assert.deepEqual(f.first.items, []);
  await act(async () => f.reads[2].resolve([row('x', 'Tea', false, 'h2')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  f.dispose();
});

test('useShoppingItems outside ShoppingProvider throws', () => {
  const f = fixture();
  f.dispose();
  const original = console.error; console.error = () => {};
  try {
    assert.throws(() => act(() => { create(React.createElement(() => { f.useShoppingItems(); return null; })); }),
      /useShoppingItems must be used within ShoppingProvider/);
  } finally { console.error = original; }
});

test("a write that settles after a household change does not strand the new household's first read", async () => {
  const f = fixture();
  const pending = deferred();
  f.impl.insert = () => pending.promise;
  let adding;
  act(() => { adding = f.first.addItem({ name: 'Eggs' }); });
  f.change({ id: 'u' }, 'h2');
  assert.equal(f.reads.length, 2);
  await act(async () => { pending.resolve(row('late', 'Eggs', false, 'h')); await adding; });
  await act(async () => f.reads[1].resolve([row('x', 'Tea', false, 'h2')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  f.dispose();
});

test('a refresh that sees an added row before the insert returns leaves one entry', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('a', 'A')]));
  const pending = deferred();
  f.impl.insert = () => pending.promise;
  let adding, refresh;
  act(() => { adding = f.first.addItem({ name: 'Eggs' }); });
  act(() => { refresh = f.second.fetchItems(); });
  await act(async () => { f.reads[1].resolve([row('new', 'Eggs'), row('a', 'A')]); await refresh; });
  await act(async () => { pending.resolve(row('new', 'Eggs')); await adding; });
  assert.deepEqual(f.first.items.map(i => i.id), ['new', 'a']);
  assert.deepEqual(f.second.items.map(i => i.id), ['new', 'a']);
  assert.equal(f.first.loading, false);
  f.dispose();
});

test('an unrelated write cannot cancel missing-record recovery', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), row('2', 'Eggs')]));
  f.impl.delete = async () => { throw Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' }); };
  f.impl.rename = async () => { throw Object.assign(new Error('gone'), { code: 'PGRST116' }); };
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === 'PF_SHOPPING_MISSING'); });
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  f.impl.check = async (_c, _h, _id, checked) => row('2', 'Eggs', checked);
  await act(async () => { await f.second.completeItem('2'); });
  await act(async () => f.reads[1].resolve([row('2', 'Eggs')]));
  assert.deepEqual(f.first.items.map(i => [i.id, i.is_checked]), [['2', true]]);
  assert.equal(f.first.loading, false);
  await act(async () => { await assert.rejects(f.first.renameItem('2', 'Tea'), e => e.code === 'PGRST116'); });
  assert.deepEqual(f.second.items, []);
  f.dispose();
});

// ---- KAN-136: clear completed and put all back ----
const doneRow = (id, name) => row(id, name, true);

test('clear completed removes the deleted rows at once, keeps the others and holds every completed id pending (KAN-136)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  const pending = deferred();
  f.impl.clearCompleted = () => pending.promise;
  let clearing, blocked;
  act(() => { clearing = f.first.clearCompleted(); });
  await act(async () => { blocked = await f.second.deleteItem('2').then(() => 'ok', e => e.message); });
  assert.equal(blocked, 'Shopping item change is already pending');
  const readsBefore = f.reads.length;
  await act(async () => { await f.first.refresh('pull'); });
  assert.equal(f.reads.length, readsBefore, 'no refresh while the bulk write runs');
  await act(async () => { pending.resolve(['2', '3']); await clearing; });
  assert.deepEqual(f.first.items.map(i => i.id), ['1']);
  assert.deepEqual(f.second.items.map(i => i.id), ['1']);
  act(() => { void f.first.refresh('pull'); });
  assert.equal(f.reads.length, readsBefore + 1, 'the ids are released afterwards');
  f.dispose();
});

test('clear completed deletes only the completed ids the list shows; other deleted ids force a re-read (final review)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  let args;
  f.impl.clearCompleted = async (...a) => { args = a; return ['2', '3']; };
  await act(async () => { await f.first.clearCompleted(); });
  assert.deepEqual(args[2].sort(), ['2', '3']);
  assert.equal(f.reads.length, 1, 'the deleted ids match what was seen: no re-read');
  f.impl.clearCompleted = async () => ['2'];
  act(() => { void f.second.refresh('pull'); });
  await act(async () => f.reads[1].resolve([row('1', 'Milk'), doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  const before = f.reads.length;
  await act(async () => { await f.first.clearCompleted(); });
  assert.equal(f.reads.length, before + 1, 'fewer rows deleted than shown: re-read');
  f.dispose();
});

test('updateDetails refuses an 81 code point note with PF_INVALID_SHOPPING and sends no request (UX-30)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  await act(async () => { await assert.rejects(f.first.updateDetails('1', { name: 'Milk', category: null, note: '\u{1F34E}'.repeat(81) }),
    e => e.code === 'PF_INVALID_SHOPPING'); });
  assert.deepEqual(f.calls, []);
  let sent;
  f.impl.details = async (_c, _h, _id, d) => { sent = d; return row('1', 'Milk'); };
  await act(async () => { await f.first.updateDetails('1', { name: 'Milk', category: null, note: '\u{1F34E}'.repeat(80) }); });
  assert.equal(Array.from(sent.note).length, 80, '80 code points are accepted');
  f.dispose();
});

test('clearCompleted(ids) deletes only the given ids that are still completed and visible (UX-39)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), doneRow('2', 'Eggs'), doneRow('3', 'Rice'), doneRow('4', 'Tea')]));
  // 3 is re-opened meanwhile, 9 is not in the list, 4 is not given.
  f.impl.check = async (_c, _h, _id, checked) => row('3', 'Rice', checked);
  await act(async () => { await f.first.reopenItem('3'); });
  let args;
  f.impl.clearCompleted = async (...a) => { args = a; return a[2]; };
  await act(async () => { await f.first.clearCompleted(['2', '3', '9']); });
  assert.deepEqual(args[2], ['2']);
  assert.deepEqual(f.first.items.map(i => i.id).sort(), ['1', '3', '4']);
  f.dispose();
});

test('clear completed with nothing completed does not call the database (KAN-136)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  await act(async () => { await f.first.clearCompleted(); });
  assert.deepEqual(f.calls, []);
  f.dispose();
});

test('a failed clear keeps the rows; an unclear one re-reads and reports an unknown outcome (KAN-136)', async () => {
  const f = fixture();
  const rows = () => [row('1', 'Milk'), doneRow('2', 'Eggs')];
  await act(async () => f.reads[0].resolve(rows()));
  const failure = Object.assign(new Error('denied'), { code: '42501' });
  f.impl.clearCompleted = async () => { throw failure; };
  await act(async () => { await assert.rejects(f.first.clearCompleted(), e => e === failure); });
  assert.deepEqual(f.first.items.map(i => i.id), ['1', '2']);
  assert.equal(f.reads.length, 1, 'a coded failure needs no re-read');
  const abort = { message: 'AbortError: The operation was aborted.', code: '' };
  f.impl.clearCompleted = async () => { throw abort; };
  await act(async () => { await assert.rejects(f.first.clearCompleted(), e => e.code === real.WRITE_UNCONFIRMED && e.cause === abort); });
  assert.equal(f.reads.length, 2, 'an unclear outcome re-reads');
  assert.deepEqual(f.first.items.map(i => i.id), ['1', '2']);
  await act(async () => f.reads[1].resolve([row('1', 'Milk')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['1']);
  f.dispose();
});

test('put all back reopens one completed row per name, skips open names and holds the ids pending (KAN-136)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk'), doneRow('2', 'milk'), doneRow('3', 'Rice'), doneRow('4', 'rice')]));
  const seen = [];
  const gate = deferred();
  f.impl.check = async (_c, _h, id, checked) => {
    seen.push(id);
    if (id === '4') await gate.promise;
    return row(id, 'Rice', checked);
  };
  let reopening;
  act(() => { reopening = f.first.reopenCompleted(); });
  const readsBefore = f.reads.length;
  await act(async () => { await f.first.refresh('pull'); });
  assert.equal(f.reads.length, readsBefore, 'no refresh in the middle of the bulk reopen');
  await act(async () => { gate.resolve(); await reopening; });
  assert.deepEqual(seen, ['4'], 'one Rice only (ties break by id descending); Milk is already open');
  assert.deepEqual(f.second.items.map(i => [i.id, i.is_checked]), [['1', false], ['2', true], ['3', true], ['4', false]]);
  f.dispose();
});

test('put all back continues after one failure and then reports it; an unclear write re-reads (KAN-136)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  const failure = Object.assign(new Error('dup'), { code: '23505' });
  const seen = [];
  f.impl.check = async (_c, _h, id, checked) => {
    seen.push(id);
    if (id === '3') throw failure;
    return row(id, 'Eggs', checked);
  };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e === failure); });
  assert.deepEqual(seen.sort(), ['2', '3']);
  assert.deepEqual(f.first.items.map(i => [i.id, i.is_checked]), [['2', false], ['3', true]]);
  assert.equal(f.reads.length, 2, 'a failed entry re-reads, coded or not');
  f.impl.check = async () => { throw new TypeError('Network request failed'); };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e.code === real.WRITE_UNCONFIRMED); });
  assert.equal(f.reads.length, 3, 'an unclear outcome re-reads');
  f.dispose();
});

test('put all back stops after the first unclear failure instead of trying every row (final review)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice'), doneRow('4', 'Tea')]));
  const seen = [];
  f.impl.check = async (_c, _h, id) => { seen.push(id); throw new TypeError('Network request failed'); };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e.code === real.WRITE_UNCONFIRMED); });
  assert.equal(seen.length, 1);
  assert.equal(f.reads.length, 2);
  f.dispose();
});

// KAN-199: the scope is checked before every write, not only before the loop.
test('reopenCompleted starts no write after the scope ends (KAN-199)', async () => {
  for (const end of ['household', 'unmount']) {
    const f = fixture();
    await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
    const gate = deferred();
    f.impl.check = async (_c, _h, id, checked) => { await gate.promise; return row(id, 'Eggs', checked); };
    let reopening;
    act(() => { reopening = f.first.reopenCompleted(); });
    assert.equal(f.calls.length, 1, 'the first write is held');
    if (end === 'household') f.change({ id: 'u' }, 'h2'); else f.dispose();
    const readsBefore = f.reads.length;
    await act(async () => { gate.resolve(); await reopening; });
    assert.equal(f.calls.length, 1, `${end}: exactly one write`);
    assert.equal(f.reads.length, readsBefore, `${end}: no re-read for the dead scope`);
    if (end === 'household') f.dispose();
  }
});

test('a rejection then a lost response throws the unconfirmed-write error (KAN-199)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  const rejection = Object.assign(new Error('dup'), { code: '23505' });
  const lost = new TypeError('Network request failed');
  let n = 0;
  f.impl.check = async () => { throw n++ === 0 ? rejection : lost; };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e.code === real.WRITE_UNCONFIRMED && e.cause === lost); });
  assert.equal(f.calls.length, 2);
  f.dispose();
});

// UX-11 (KAN-132): the forced re-read after an unconfirmed write shows as refreshing.
test('the re-read after an unconfirmed write is refreshing until it settles, rows kept', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  f.impl.rename = async () => { throw new Error('offline'); };
  await act(async () => { await assert.rejects(f.first.renameItem('1', 'Oat'), e => e.code === real.WRITE_UNCONFIRMED); });
  assert.equal(f.reads.length, 2);
  assert.equal(f.first.refreshing, true);
  assert.equal(f.second.refreshing, true);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.items.length, 1);
  await act(async () => f.reads[1].resolve([row('1', 'Oat')]));
  assert.equal(f.first.refreshing, false);
  assert.equal(f.first.refreshError, null);
  assert.equal(f.first.items[0].name, 'Oat');
  f.dispose();
});

test('a failed re-read after an unconfirmed write stops refreshing, keeps the rows and sets refreshError', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  f.impl.rename = async () => { throw new Error('offline'); };
  await act(async () => { await assert.rejects(f.first.renameItem('1', 'Oat'), e => e.code === real.WRITE_UNCONFIRMED); });
  await act(async () => f.reads[1].reject(new Error('offline')));
  assert.equal(f.first.refreshing, false);
  assert.equal(f.first.refreshError, 'err_load_shopping');
  assert.equal(f.first.error, null);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.items.length, 1);
  f.dispose();
});

test('an ordinary successful shopping write does not show refreshing', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('1', 'Milk')]));
  f.impl.rename = async () => row('1', 'Oat');
  await act(async () => { await f.first.renameItem('1', 'Oat'); });
  assert.equal(f.reads.length, 1);
  assert.equal(f.first.refreshing, false);
  f.dispose();
});

test('put all back drops an entry deleted elsewhere at once, before the re-read answers (KAN-334)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  const missing = Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' });
  f.impl.check = async (_c, _h, id, checked) => {
    if (id === '3') throw missing;
    return row(id, 'Eggs', checked);
  };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e === missing); });
  assert.equal(f.reads.length, 2, 'the re-read is still unanswered');
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  f.dispose();
});

test('the re-read after an unclear put all back is refreshing and keeps the rows when it fails (KAN-334)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([doneRow('2', 'Eggs'), doneRow('3', 'Rice')]));
  f.impl.check = async () => { throw new TypeError('Network request failed'); };
  await act(async () => { await assert.rejects(f.first.reopenCompleted(), e => e.code === real.WRITE_UNCONFIRMED); });
  assert.equal(f.reads.length, 2);
  assert.equal(f.first.refreshing, true);
  assert.equal(f.first.loading, false);
  await act(async () => f.reads[1].reject(new Error('offline')));
  assert.equal(f.first.refreshError, 'err_load_shopping');
  assert.equal(f.first.error, null, 'no full-screen load error');
  assert.equal(f.first.items.length, 2);
  f.dispose();
});

// ---- KAN-340: the re-read owed after an unknown outcome survives the writes that supersede it ----
const lost = () => Promise.reject(new TypeError('Network request failed'));
const shown = list => list.map(i => [i.id, i.name, i.is_checked]).sort((a, b) => a[0].localeCompare(b[0]));
// Answers every re-read the provider started, oldest first, with what the server holds.
const answerReads = async (f, server, from = 1) => {
  for (let i = from; i < f.reads.length; i++) await act(async () => f.reads[i].resolve(server));
};
const listed = async rows => { const f = fixture(); await act(async () => f.reads[0].resolve(rows)); return f; };
const unclearWrite = async (f, op, write) => {
  f.impl[op] = lost;
  await act(async () => { await assert.rejects(write(), e => e.code === real.WRITE_UNCONFIRMED); });
};

const owedCases = [
  { name: 'complete', op: 'check', write: f => f.first.completeItem('1'),
    server: [row('1', 'Milk', true), row('2', 'Eggs', true)] },
  { name: 'add', op: 'insert', write: f => f.first.addItem({ name: 'Bread' }),
    server: [row('3', 'Bread'), row('1', 'Milk'), row('2', 'Eggs', true)] },
  { name: 'rename', op: 'rename', write: f => f.first.renameItem('1', 'Oat milk'),
    server: [row('1', 'Oat milk'), row('2', 'Eggs', true)] },
  { name: 'delete', op: 'delete', write: f => f.first.deleteItem('1'),
    server: [row('2', 'Eggs', true)] },
];
for (const { name, op, write, server } of owedCases) {
  test(`an unclear ${name} followed by a completion before the re-read answers still ends in the server state (KAN-340)`, async () => {
    const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
    await unclearWrite(f, op, () => write(f));
    f.impl.check = async () => row('2', 'Eggs', true);
    await act(async () => { await f.first.completeItem('2'); });
    await answerReads(f, server);
    assert.deepEqual(shown(f.first.items), shown(server));
    assert.equal(f.first.refreshError, null);
    f.dispose();
  });
}

test('an unclear rename followed by a clear-completed before the re-read answers ends in the server state (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), doneRow('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  f.impl.clearCompleted = async () => ['2'];
  await act(async () => { await f.first.clearCompleted(); });
  await answerReads(f, [row('1', 'Oat milk')]);
  assert.deepEqual(shown(f.first.items), shown([row('1', 'Oat milk')]));
  f.dispose();
});

test('an unclear rename followed by a put-all-back before the re-read answers ends in the server state (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), doneRow('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  f.impl.check = async () => row('2', 'Eggs');
  await act(async () => { await f.first.reopenCompleted(); });
  const server = [row('1', 'Oat milk'), row('2', 'Eggs')];
  await answerReads(f, server);
  assert.deepEqual(shown(f.first.items), shown(server));
  f.dispose();
});

for (const { name, op, run, server } of [
  { name: 'clear-completed', op: 'clearCompleted', run: f => f.first.clearCompleted(), server: [row('1', 'Oat milk')] },
  { name: 'put-all-back', op: 'check', run: f => f.first.reopenCompleted(), server: [row('1', 'Oat milk'), row('2', 'Eggs')] },
]) {
  test(`an unclear ${name} followed by a rename before the re-read answers ends in the server state (KAN-340)`, async () => {
    const f = await listed([row('1', 'Milk'), doneRow('2', 'Eggs')]);
    await unclearWrite(f, op, () => run(f));
    f.impl.rename = async () => row('1', 'Oat milk');
    await act(async () => { await f.first.renameItem('1', 'Oat milk'); });
    await answerReads(f, server);
    assert.deepEqual(shown(f.first.items), shown(server));
    f.dispose();
  });
}

test('a re-read answering while the superseding write is still pending is repeated after it, also when that write is refused (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
  await unclearWrite(f, 'check', () => f.first.completeItem('1'));
  const pending = deferred();
  f.impl.rename = () => pending.promise;
  let renaming;
  act(() => { renaming = f.first.renameItem('2', 'Tea'); });
  const server = [row('1', 'Milk', true), row('2', 'Eggs')];
  await act(async () => f.reads[1].resolve(server));
  await act(async () => {
    pending.reject(Object.assign(new Error('refused'), { code: 'XX000' }));
    await assert.rejects(renaming, /refused/);
  });
  assert.equal(f.reads.length, 3);
  await answerReads(f, server, 2);
  assert.deepEqual(shown(f.first.items), shown(server));
  f.dispose();
});

test('an owed re-read that fails shows refreshError and is not repeated by a later write (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  f.impl.check = async (_c, _h, _id, checked) => row('2', 'Eggs', checked);
  await act(async () => { await f.first.completeItem('2'); });
  assert.equal(f.reads.length, 3);
  await act(async () => f.reads[1].reject(new Error('offline')));
  assert.equal(f.first.refreshError, null, 'a superseded read reports nothing');
  await act(async () => f.reads[2].reject(new Error('offline')));
  assert.equal(f.first.refreshError, 'err_load_shopping');
  assert.equal(f.first.refreshing, false);
  await act(async () => { await f.first.reopenItem('2'); });
  assert.equal(f.reads.length, 3);
  f.dispose();
});

test('two unclear writes in a row are settled by exactly one re-read after the last (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  await unclearWrite(f, 'check', () => f.first.completeItem('2'));
  assert.equal(f.reads.length, 3, 'one re-read per unclear write, none added on top');
  const server = [row('1', 'Oat milk'), row('2', 'Eggs', true)];
  await answerReads(f, server);
  assert.deepEqual(shown(f.first.items), shown(server));
  f.impl.check = async (_c, _h, _id, checked) => row('2', 'Eggs', checked);
  await act(async () => { await f.first.reopenItem('2'); });
  assert.equal(f.reads.length, 3, 'nothing is owed any more');
  f.dispose();
});

test('a superseded re-read cannot undo the confirmed write while a re-read is owed (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  f.impl.check = async () => row('2', 'Eggs', true);
  await act(async () => { await f.first.completeItem('2'); });
  await act(async () => f.reads[1].resolve([row('1', 'Milk'), row('2', 'Eggs')]));
  assert.equal(f.first.getItem('2').is_checked, true);
  f.dispose();
});

test('a full read that lands settles the owed re-read (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  let full;
  act(() => { full = f.first.fetchItems(); });
  await act(async () => { f.reads[2].resolve([row('1', 'Oat milk')]); await full; });
  f.impl.check = async () => row('1', 'Oat milk', true);
  await act(async () => { await f.first.completeItem('1'); });
  assert.equal(f.reads.length, 3);
  f.dispose();
});

test('an owed re-read does not carry over to the next household (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  const pending = deferred();
  f.impl.check = () => pending.promise;
  let completing;
  act(() => { completing = f.first.completeItem('2'); });
  f.change({ id: 'u' }, 'h2');
  assert.equal(f.reads.length, 3, "the new household's own load");
  await act(async () => { pending.resolve(row('2', 'Eggs', true)); await completing; });
  assert.equal(f.reads.length, 3, 'the old write re-reads nothing');
  await act(async () => f.reads[2].resolve([row('x', 'Tea', false, 'h2')]));
  f.impl.check = async () => row('x', 'Tea', true, 'h2');
  await act(async () => { await f.first.completeItem('x'); });
  assert.equal(f.reads.length, 3);
  f.dispose();
});

test('a missing-record failure while a re-read is owed fails as refreshError, not as a silent stale list (KAN-340)', async () => {
  const f = await listed([row('1', 'Milk'), row('2', 'Eggs'), row('3', 'Rice')]);
  await unclearWrite(f, 'rename', () => f.first.renameItem('1', 'Oat milk'));
  f.impl.check = async () => { throw Object.assign(new Error('gone'), { code: 'PF_SHOPPING_MISSING' }); };
  await act(async () => { await assert.rejects(f.first.completeItem('2'), e => e.code === 'PF_SHOPPING_MISSING'); });
  assert.equal(f.reads.length, 3);
  await act(async () => f.reads[2].reject(new Error('offline')));
  assert.equal(f.first.refreshError, 'err_load_shopping');
  assert.equal(f.first.error, null, 'no full-screen load error');
  f.impl.check = async (_c, _h, _id, checked) => row('3', 'Rice', checked);
  await act(async () => { await f.first.completeItem('3'); });
  // The rename is still unconfirmed on screen, so the list must keep saying it may be stale.
  assert.equal(f.first.refreshError, 'err_load_shopping');
  assert.equal(f.first.error, null);
  f.dispose();
});
