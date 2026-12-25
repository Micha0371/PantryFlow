const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');
const { readContract, writeContract } = require('./list-provider-contract.cjs');
const constants = load('lib/constants.ts');
const data = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
const row = (id = '1', household_id = 'h') => ({ id, household_id, name: 'Milk', status: 'in_stock',
  category: 'dairy', location: 'fridge', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' });

function fixture() {
  let user = { id: 'u' }, household = 'h', scope = { loading: false, error: null };
  let first, second, mutationResult;
  const renders = [];
  const reads = [];
  const refreshes = [];
  const apiCalls = [];
  // KAN-323 (TEST-20): every write records its table, payload and eq() filters, so a test can pin the request shape.
  const requests = [];
  const supabase = { auth: { getSession: async () => ({ data: { session: null }, error: null }) }, from(table) {
    const request = { table, method: null, payload: undefined, filters: [] };
    const write = (method, payload) => { apiCalls.push(method); Object.assign(request, { method, payload }); requests.push(request); };
    return { insert(payload) { write('insert', payload); return this; }, update(payload) { write('update', payload); return this; },
    delete() { write('delete'); return this; }, eq(column, value) { request.filters.push([column, value]); return this; }, select() { return this; },
    // KAN-282: a function answers per request, so writes in flight together can get different answers.
    single() { return Promise.resolve(answer(request)); },
    then(yes, no) { return Promise.resolve(answer(request)).then(yes, no); } }; } };
  const answer = request => typeof mutationResult === 'function' ? mutationResult(request) : mutationResult;
  const listeners = new Set();
  const appState = { listeners, emit: state => { for (const listener of [...listeners]) listener(state); } };
  const reactNative = { AppState: { addEventListener(_type, listener) {
    listeners.add(listener); return { remove: () => listeners.delete(listener) }; } } };
  const boundary = { 'react-native': reactNative, '@/lib/supabase': { supabase }, '@/lib/auth': { useAuth: () => ({ user }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: household, loading: scope.loading, error: scope.error,
      refreshHousehold: async () => { refreshes.push(1); } }) } };
  const { PantryProvider, usePantryItems } = load('hooks/usePantryItems.tsx', {
    ...boundary, './household-list': load('hooks/household-list.ts', boundary),
    '@/lib/pantry-data': { ...data, fetchAllItems: () => { const d = deferred(); reads.push(d); return d.promise; } },
  });
  function One() { first = usePantryItems(); renders.push({ householdId: first.householdId, items: first.items, held: first.getItem('i1') }); return null; }
  function Two() { second = usePantryItems(); return null; }
  const tree = () => React.createElement(PantryProvider, null, React.createElement(One), React.createElement(Two));
  let renderer;
  act(() => { renderer = create(tree()); });
  // Starts a status write that stays pending; the returned function lets it finish.
  const pendWrite = () => {
    const pending = deferred();
    mutationResult = pending.promise;
    act(() => { void first.updateItem('1', { ...row(), status: 'low' }).catch(() => {}); });
    return () => pending.resolve({ data: { ...row(), status: 'low' }, error: null });
  };
  return { reads, renders, apiCalls, requests, refreshes, appState, pendWrite, get first() { return first; }, get second() { return second; },
    mutation(value) { mutationResult = value; },
    change(nextUser, nextHousehold, nextScope = scope) { user = nextUser; household = nextHousehold; scope = nextScope; act(() => renderer.update(tree())); },
    dispose() { act(() => renderer.unmount()); } };
}

test('both consumers observe add, edit and delete; old reads cannot undo a write', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  let refresh;
  act(() => { refresh = f.first.fetchItems(); });
  f.mutation({ data: row(), error: null });
  await act(async () => f.first.addItem(row()));
  assert.equal(f.first.items.length, 1);
  assert.equal(f.second.items.length, 1);
  await act(async () => assert.rejects(f.first.addItem({ ...row(), name: ' milk ' }), error => error.code === '23505'));
  await act(async () => { f.reads[1].resolve([]); await refresh; });
  assert.equal(f.first.items.length, 1);
  f.mutation({ data: { ...row(), status: 'low' }, error: null });
  await act(async () => f.second.updateItem('1', { ...row(), status: 'low' }));
  assert.equal(f.first.items[0].status, 'low');
  f.mutation({ data: [{ id: '1' }], error: null });
  await act(async () => f.second.deleteItem('1'));
  assert.equal(f.first.items.length, 0);
  f.dispose();
});

readContract({ fixture, row, loadError: 'err_load_items' });

// KAN-282: the adapter for the shared write contract. Each answer is looked up by the request's item id
// (or 'add' for an insert) when the request is made. A missing remove answers PGRST116; the empty-result path
// (PANTRY_MISSING) reaches the same dropIfMissing and has its own tests below.
const contractAnswers = new WeakMap();
const contractResults = {
  ok: (op, id) => ({ data: op === 'remove' ? [{ id }] : { ...row(id), name: `${op === 'add' ? 'Item' : 'Edited'} ${id}` }, error: null }),
  missing: () => ({ data: null, error: { message: 'gone', code: 'PGRST116' } }),
  unclear: () => ({ data: null, error: { message: 'TypeError: Network request failed', code: '' } }),
  refused: () => ({ data: null, error: { message: 'denied', code: '42501' } }),
};
const contractWrite = (f, op, id, answer, who = 'first') => {
  if (!contractAnswers.has(f)) {
    const answers = new Map();
    contractAnswers.set(f, answers);
    f.mutation(request => {
      const key = request.method === 'insert' ? 'add' : request.filters.find(([column]) => column === 'id')?.[1];
      const planned = answers.get(key);
      // A coded answer, so a routing slip fails as a refusal instead of passing as an unclear write.
      if (!planned) return { data: null, error: { message: `no planned answer for ${key}`, code: 'TEST_MISROUTED' } };
      return Promise.resolve(planned.answer).then(result => contractResults[result](planned.op, planned.id));
    });
  }
  contractAnswers.get(f).set(op === 'add' ? 'add' : id, { op, id, answer });
  const consumer = f[who];
  if (op === 'add') return consumer.addItem({ ...row(id), name: `Item ${id}` });
  if (op === 'edit') return consumer.updateItem(id, { ...row(id), name: `Edited ${id}` });
  return consumer.deleteItem(id);
};
writeContract({ fixture, row, loadError: 'err_load_items', write: contractWrite, sent: f => f.apiCalls.length,
  edited: item => item.name.startsWith('Edited') });

// KAN-323 (TEST-20): the quality report of 2026-12-20 (QA-04) removed created_by from the insert (M12) and the household
// filter from the delete (M03) and every test still passed. These pin the request shape of add, update and delete.
test('add sends the validated fields with household_id, status in_stock (over any status in the input) and the signed-in user as created_by', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([]));
  f.mutation({ data: row(), error: null });
  await act(async () => f.first.addItem({ name: '  Milk ', category: 'dairy', location: 'fridge', status: 'out' }));
  assert.deepEqual(f.requests, [{ table: 'pantry_items', method: 'insert', filters: [],
    payload: { name: 'Milk', category: 'dairy', location: 'fridge', household_id: 'h', status: 'in_stock', created_by: 'u' } }]);
  f.dispose();
});

test('update and delete each filter by id and household_id', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  f.mutation({ data: { ...row(), status: 'low' }, error: null });
  await act(async () => f.first.updateItem('1', { ...row(), status: 'low' }));
  f.mutation({ data: [{ id: '1' }], error: null });
  await act(async () => f.first.deleteItem('1'));
  assert.deepEqual(f.requests, [
    { table: 'pantry_items', method: 'update', filters: [['id', '1'], ['household_id', 'h']],
      payload: { name: 'Milk', category: 'dairy', location: 'fridge', status: 'low' } },
    { table: 'pantry_items', method: 'delete', filters: [['id', '1'], ['household_id', 'h']], payload: undefined },
  ]);
  f.dispose();
});

// act() flushes the reload effect, but every render it produced is recorded: the one between the
// household change and the effect's setItems([]) still holds the old state and relies on the filter.
test("a household change hides the previous household's rows before the reload effect runs", async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row('i1', 'h')]));
  assert.equal(f.first.getItem('i1').id, 'i1');
  f.renders.length = 0;
  f.change({ id: 'u' }, 'H2');
  const switched = f.renders.filter(render => render.householdId === 'H2');
  assert.ok(switched.length >= 2, 'a render happens before the effect re-render');
  for (const render of switched) {
    assert.deepEqual(render.items, []);
    assert.equal(render.held, null);
  }
  f.dispose();
});

test('a delete that removes no row rejects', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  f.mutation({ data: [], error: null });
  await act(async () => assert.rejects(f.first.deleteItem('missing'), /not deleted/));
  f.dispose();
});

test('a pending update locks the same item against a second screen deleting it', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  const pending = deferred();
  f.mutation(pending.promise);
  let first, second;
  act(() => {
    first = f.first.updateItem('1', { ...row(), status: 'low' });
    second = f.second.deleteItem('1');
  });
  let outcomes;
  await act(async () => {
    pending.resolve({ data: { ...row(), status: 'low' }, error: null });
    outcomes = await Promise.allSettled([first, second]);
  });
  assert.equal(outcomes[0].status, 'fulfilled');
  assert.equal(outcomes[1].status, 'rejected');
  assert.match(outcomes[1].reason.message, /pending/);
  assert.deepEqual(f.apiCalls, ['update']);
  assert.equal(f.first.items[0].status, 'low');
  f.dispose();
});

test('a pending mutation cannot repopulate the next signed-in user cache', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  const pending = deferred();
  f.mutation(pending.promise);
  let updating;
  act(() => { updating = f.first.updateItem('1', { ...row(), status: 'low' }); });
  f.change({ id: 'other-user' }, 'other-household');
  await act(async () => f.reads[1].resolve([row('other-item', 'other-household')]));
  await act(async () => {
    pending.resolve({ data: { ...row(), status: 'low' }, error: null });
    await updating;
  });
  assert.deepEqual(f.first.items.map(item => item.id), ['other-item']);
  f.dispose();
});

test('failed writes preserve existing inventory and allow a subsequent retry', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([row()]));
  // A confirmed (coded) rejection; a write without a database answer is the KAN-127 test below.
  f.mutation({ error: Object.assign(new Error('server rejected the write'), { code: 'XX000' }) });
  await act(async () => {
    await assert.rejects(f.first.updateItem('1', { ...row(), status: 'out' }), /rejected/);
    await assert.rejects(f.first.deleteItem('1'), /rejected/);
    await assert.rejects(f.first.addItem({ ...row(), name: 'Eggs' }), /rejected/);
  });
  assert.equal(f.first.items[0].status, 'in_stock');
  assert.equal(f.first.items.length, 1);
  f.mutation({ data: { ...row(), status: 'out' }, error: null });
  await act(async () => f.first.updateItem('1', { ...row(), status: 'out' }));
  assert.equal(f.first.items[0].status, 'out');
  f.dispose();
});

// KAN-32: a write before the first successful read must not strand the list.
const named = (id, name) => ({ ...row(id), name });
const ids = items => items.map(i => i.id).sort();

test('a pantry write while the first read is in flight ends with the full server list, not a stuck spinner', async () => {
  const f = fixture();
  f.mutation({ data: named('new', 'New'), error: null });
  await act(async () => { await f.first.addItem(named('new', 'New')); });
  await act(async () => f.reads[f.reads.length - 1].resolve([named('new', 'New'), named('a', 'A'), named('b', 'B')]));
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  assert.deepEqual(ids(f.first.items), ['a', 'b', 'new']);
  f.dispose();
});

test('a successful pantry write after a failed load re-reads instead of showing a partial list', async () => {
  const f = fixture();
  await act(async () => f.reads[0].reject(new Error('offline')));
  assert.equal(f.first.error, 'err_load_items');
  f.mutation({ data: named('new', 'New'), error: null });
  await act(async () => { await f.first.addItem(named('new', 'New')); });
  await act(async () => f.reads[f.reads.length - 1].resolve([named('new', 'New'), named('a', 'A')]));
  assert.equal(f.reads.length, 2);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  assert.deepEqual(ids(f.first.items), ['a', 'new']);
  f.dispose();
});

test('a failed pantry write after a failed load keeps the load error and retry recovers', async () => {
  const f = fixture();
  await act(async () => f.reads[0].reject(new Error('offline')));
  f.mutation({ error: new Error('offline') });
  await act(async () => {
    await assert.rejects(f.first.addItem(named('new', 'New')), e => e.code === data.WRITE_UNCONFIRMED && /offline/.test(e.cause.message));
  });
  await act(async () => f.reads[f.reads.length - 1].reject(new Error('offline')));
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, 'err_load_items');
  let retry;
  act(() => { retry = f.first.retry(); });
  await act(async () => { f.reads[f.reads.length - 1].resolve([named('a', 'A')]); await retry; });
  assert.equal(f.first.error, null);
  assert.equal(f.first.loading, false);
  assert.deepEqual(ids(f.first.items), ['a']);
  f.dispose();
});

test('a pantry write on a loaded list issues no re-read', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('a', 'A')]));
  f.mutation({ data: named('new', 'New'), error: null });
  await act(async () => { await f.first.addItem(named('new', 'New')); });
  assert.equal(f.reads.length, 1);
  assert.deepEqual(ids(f.first.items), ['a', 'new']);
  f.dispose();
});

test('a refresh that sees an added pantry row before the insert returns leaves one entry', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('a', 'A')]));
  const pending = deferred();
  f.mutation(pending.promise);
  let adding, refresh;
  act(() => { adding = f.first.addItem(named('new', 'New')); });
  act(() => { refresh = f.second.fetchItems(); });
  await act(async () => { f.reads[1].resolve([named('new', 'New'), named('a', 'A')]); await refresh; });
  await act(async () => { pending.resolve({ data: named('new', 'New'), error: null }); await adding; });
  assert.deepEqual(f.first.items.map(i => i.id), ['new', 'a']);
  assert.deepEqual(f.second.items.map(i => i.id), ['new', 'a']);
  assert.equal(f.first.loading, false);
  f.dispose();
});

// KAN-85 item 2: the re-read after a write on an unloaded list belongs to the
// household that made the write; after a household change it must not run.
test('a write that settles after the same user changes household does not re-read for the new household (KAN-85)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].reject(new Error('offline')));
  const pending = deferred();
  f.mutation(pending.promise);
  let adding;
  act(() => { adding = f.first.addItem(named('new', 'New')); });
  // Same user, so the provider stays mounted and only the household scope changes.
  f.change({ id: 'u' }, 'other-household');
  await act(async () => f.reads[1].resolve([row('other-item', 'other-household')]));
  await act(async () => { pending.resolve({ data: named('new', 'New'), error: null }); await adding; });
  assert.equal(f.first.loading, false, 'the new household list is not stranded loading');
  assert.deepEqual(f.first.items.map(item => item.id), ['other-item']);
  assert.equal(f.reads.length, 2, 'no re-read after the household changed');
  f.dispose();
});

// KAN-85 item 3: a successful write on a loaded list clears an earlier error.
test('a successful write on a loaded list clears an earlier refresh error (KAN-85)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('a', 'A')]));
  let refresh;
  act(() => { refresh = f.first.fetchItems(); });
  await act(async () => { f.reads[1].reject(new Error('offline')); await refresh; });
  assert.equal(f.first.error, 'err_load_items');
  f.mutation({ data: named('new', 'New'), error: null });
  await act(async () => { await f.first.addItem(named('new', 'New')); });
  assert.equal(f.first.error, null);
  assert.equal(f.reads.length, 2, 'a loaded list needs no re-read');
  assert.deepEqual(ids(f.first.items), ['a', 'new']);
  f.dispose();
});

// CR-01 (KAN-115): an item deleted on another device. A write filtered by id and
// household returns zero rows; the provider drops the stale row at once (it must
// not depend on the re-read) and re-reads the household list.
const gone = () => ({ data: null, error: Object.assign(new Error('0 rows'), { code: 'PGRST116' }) });

test('a missing-record update or delete drops the stale row and re-reads (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk'), named('2', 'Eggs')]));
  f.mutation(gone());
  await act(async () => { await assert.rejects(f.first.updateItem('1', named('1', 'Oat milk')), e => e.code === 'PGRST116'); });
  assert.deepEqual(f.first.items.map(i => i.id), ['2'], 'the stale row is dropped before the re-read settles');
  assert.equal(f.reads.length, 2, 'a household re-read started');
  await act(async () => f.reads[1].resolve([named('2', 'Eggs')]));
  assert.deepEqual(f.second.items.map(i => i.id), ['2']);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  f.mutation({ data: [], error: null });
  await act(async () => { await assert.rejects(f.second.deleteItem('2'), e => e.code === data.PANTRY_MISSING); });
  assert.deepEqual(f.first.items, []);
  assert.equal(f.reads.length, 3);
  await act(async () => f.reads[2].resolve([]));
  assert.deepEqual(f.first.items, []);
  assert.equal(f.first.loading, false);
  f.dispose();
});

test('a failed recovery read keeps the missing row out and shows the load error with retry (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk'), named('2', 'Eggs')]));
  f.mutation(gone());
  await act(async () => { await assert.rejects(f.first.updateItem('1', named('1', 'Oat milk')), e => e.code === 'PGRST116'); });
  await act(async () => f.reads[1].reject(new Error('offline')));
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  assert.equal(f.first.error, 'err_load_items');
  assert.equal(f.first.loading, false);
  let retry;
  act(() => { retry = f.first.retry(); });
  await act(async () => { f.reads[2].resolve([named('2', 'Eggs')]); await retry; });
  assert.equal(f.first.error, null);
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  f.dispose();
});

test('a permission failure keeps cached rows and issues no re-read (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk')]));
  const error = Object.assign(new Error('denied'), { code: '42501' });
  f.mutation({ data: null, error });
  await act(async () => {
    await assert.rejects(f.first.updateItem('1', { ...named('1', 'Milk'), status: 'low' }), e => e === error);
    await assert.rejects(f.first.deleteItem('1'), e => e === error);
  });
  assert.equal(f.reads.length, 1);
  assert.deepEqual(f.first.items.map(i => [i.id, i.status]), [['1', 'in_stock']]);
  assert.equal(f.first.error, null);
  assert.equal(f.first.loading, false);
  f.dispose();
});

// KAN-127: a write that ends without a database answer (a timeout, a lost connection) may have
// been committed. It keeps the cached rows, re-reads, and reports an unknown outcome, never a failure.
test('a write without a database answer keeps cached rows, re-reads and reports an unknown outcome (KAN-127)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk')]));
  const writes = [
    () => f.first.addItem({ name: 'Eggs', category: 'dairy', location: 'fridge' }),
    () => f.first.updateItem('1', { ...named('1', 'Milk'), status: 'low' }),
    () => f.first.deleteItem('1'),
  ];
  for (const [index, write] of writes.entries()) {
    for (const error of [{ message: 'AbortError: The operation was aborted.', code: '' }, new TypeError('Network request failed')]) {
      const readsBefore = f.reads.length;
      f.mutation({ data: null, error });
      await act(async () => {
        await assert.rejects(write(), e => e.code === data.WRITE_UNCONFIRMED && e.cause === error, `write ${index}`);
      });
      assert.equal(f.reads.length, readsBefore + 1, `write ${index} re-reads the list`);
      assert.deepEqual(f.first.items.map(i => [i.id, i.status]), [['1', 'in_stock']], `write ${index} keeps the cached rows`);
      await act(async () => f.reads.at(-1).resolve([named('1', 'Milk')]));
    }
  }
  f.dispose();
});

test('the re-read after an unknown add shows the item the server did commit (KAN-127)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk')]));
  f.mutation({ data: null, error: { message: 'AbortError', code: '' } });
  await act(async () => {
    await assert.rejects(f.first.addItem({ name: 'Eggs', category: 'dairy', location: 'fridge' }), e => e.code === data.WRITE_UNCONFIRMED);
  });
  await act(async () => f.reads.at(-1).resolve([named('2', 'Eggs'), named('1', 'Milk')]));
  assert.deepEqual(f.first.items.map(i => i.name), ['Eggs', 'Milk']);
  assert.deepEqual(f.second.items.map(i => i.name), ['Eggs', 'Milk']);
  f.dispose();
});

test('a missing-record re-read loses to a newer read and to a household change (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk')]));
  f.mutation({ data: [], error: null });
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === data.PANTRY_MISSING); });
  assert.equal(f.reads.length, 2);
  let newer;
  act(() => { newer = f.first.fetchItems(); });
  await act(async () => { f.reads[2].resolve([named('1', 'Milk'), named('3', 'Tea')]); await newer; });
  await act(async () => f.reads[1].resolve([]));
  assert.deepEqual(ids(f.first.items), ['1', '3'], 'the older recovery read cannot overwrite the newer one');
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === data.PANTRY_MISSING); });
  assert.equal(f.reads.length, 4);
  f.change({ id: 'u' }, 'h2');
  await act(async () => f.reads[3].resolve([row('old', 'h')]));
  assert.deepEqual(f.first.items, [], 'a recovery read of the old household cannot fill the new one');
  await act(async () => f.reads[4].resolve([row('x', 'h2')]));
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  f.dispose();
});

test('a later successful write wins over a pending recovery read, and the missing row stays out (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk'), named('2', 'Eggs')]));
  f.mutation({ data: [], error: null });
  await act(async () => { await assert.rejects(f.first.deleteItem('1'), e => e.code === data.PANTRY_MISSING); });
  assert.deepEqual(f.first.items.map(i => i.id), ['2']);
  f.mutation({ data: { ...named('2', 'Eggs'), status: 'low' }, error: null });
  await act(async () => { await f.second.updateItem('2', { ...named('2', 'Eggs'), status: 'low' }); });
  await act(async () => f.reads[1].resolve([named('2', 'Eggs')]));
  assert.deepEqual(f.first.items.map(i => [i.id, i.status]), [['2', 'low']]);
  assert.equal(f.first.loading, false);
  f.dispose();
});

test('a missing result that arrives after a household change neither re-reads nor touches the new list (CR-01)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([named('1', 'Milk')]));
  const pending = deferred();
  f.mutation(pending.promise);
  let updating;
  act(() => { updating = f.first.updateItem('1', named('1', 'Oat milk')); });
  f.change({ id: 'u' }, 'h2');
  await act(async () => f.reads[1].resolve([row('x', 'h2')]));
  await act(async () => {
    pending.resolve(gone());
    await assert.rejects(updating, e => e.code === 'PGRST116');
  });
  assert.equal(f.reads.length, 2, 'no recovery read for the new household');
  assert.deepEqual(f.first.items.map(i => i.id), ['x']);
  assert.equal(f.first.loading, false);
  assert.equal(f.first.error, null);
  f.dispose();
});

// ---- KAN-340: the re-read owed after an unknown outcome survives the writes that supersede it ----
const owedRow = (id, name, status = 'in_stock') => ({ ...row(id), name, status });
const owedShown = list => list.map(i => [i.id, i.name, i.status]).sort((a, b) => a[0].localeCompare(b[0]));
const lost = { data: null, error: { message: 'TypeError: Network request failed', code: '' } };
const owedCases = [
  { name: 'edit', write: f => f.first.updateItem('1', owedRow('1', 'Oat milk')),
    server: [owedRow('1', 'Oat milk'), owedRow('2', 'Eggs', 'low')] },
  { name: 'delete', write: f => f.first.deleteItem('1'), server: [owedRow('2', 'Eggs', 'low')] },
  { name: 'add', write: f => f.first.addItem(owedRow('3', 'Bread')),
    server: [owedRow('3', 'Bread'), owedRow('1', 'Milk'), owedRow('2', 'Eggs', 'low')] },
];
for (const { name, write, server } of owedCases) {
  test(`an unclear pantry ${name} followed by another edit before the re-read answers ends in the server state (KAN-340)`, async () => {
    const f = fixture();
    await act(async () => f.reads[0].resolve([owedRow('1', 'Milk'), owedRow('2', 'Eggs')]));
    f.mutation(lost);
    await act(async () => { await assert.rejects(write(f), e => e.code === data.WRITE_UNCONFIRMED); });
    f.mutation({ data: owedRow('2', 'Eggs', 'low'), error: null });
    await act(async () => { await f.first.updateItem('2', owedRow('2', 'Eggs', 'low')); });
    for (let i = 1; i < f.reads.length; i++) await act(async () => f.reads[i].resolve(server));
    assert.deepEqual(owedShown(f.first.items), owedShown(server));
    assert.equal(f.first.refreshError, null);
    f.dispose();
  });
}

// Guard: an unclear status write was already covered by the unconfirmed mark (A1) before KAN-340.
test('an unclear status write followed by another edit ends in the server state and clears the mark (KAN-340)', async () => {
  const f = fixture();
  await act(async () => f.reads[0].resolve([owedRow('1', 'Milk'), owedRow('2', 'Eggs')]));
  f.mutation(lost);
  await act(async () => { await assert.rejects(f.first.setItemStatus('1', 'low')); });
  assert.equal(f.first.isUnconfirmed('1'), true);
  f.mutation({ data: owedRow('2', 'Eggs', 'low'), error: null });
  await act(async () => { await f.first.updateItem('2', owedRow('2', 'Eggs', 'low')); });
  assert.equal(f.reads.length, 3, 'one re-read per write, not two');
  const server = [owedRow('1', 'Milk', 'low'), owedRow('2', 'Eggs', 'low')];
  for (let i = 1; i < f.reads.length; i++) await act(async () => f.reads[i].resolve(server));
  assert.deepEqual(owedShown(f.first.items), owedShown(server));
  assert.equal(f.first.isUnconfirmed('1'), false);
  f.dispose();
});
