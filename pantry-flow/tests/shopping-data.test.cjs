const { test } = require('node:test');
const assert = require('node:assert/strict');
const { withSession, load } = require('./helpers.cjs');
const pagination = load('lib/pagination.ts');
const { validateShoppingName, validateShoppingNote, updateShoppingDetails, parseShoppingItem, assertUniqueOpenName, hasOpenShoppingEntry, shoppingErrorKey,
  fetchAllShoppingItems, insertShoppingItem, renameShoppingItem, setShoppingItemChecked,
  deleteShoppingItem, deleteCompletedShoppingItems, reopenCandidates, splitShoppingItems, unconfirmedWrite } = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': pagination });
const { en } = load('lib/i18n/en.ts');
const { PAGE_SIZE } = pagination;

const row = (id = '1', over = {}) => ({ id, household_id: 'h', pantry_item_id: null, name: 'Milk',
  is_checked: false, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });

test('validation trims edges, keeps interior whitespace and bounds code points', () => {
  for (const bad of ['', '   ', ' ', 'a'.repeat(121)]) {
    assert.throws(() => validateShoppingName(bad), e => e.code === 'PF_INVALID_SHOPPING');
  }
  assert.equal(validateShoppingName(' Milk '), 'Milk');
  assert.equal(validateShoppingName('Milk  Fridge'), 'Milk  Fridge');
  assert.doesNotThrow(() => validateShoppingName('\u{1F34E}'.repeat(120)));
});

test('parsing rejects malformed rows', () => {
  for (const change of [{ is_checked: 'false' }, { is_checked: true, completed_at: null },
    { completed_at: '2026-01-02' }, { pantry_item_id: 5 }, { household_id: null }, { name: ' Milk ' }]) {
    assert.throws(() => parseShoppingItem(row('1', change)));
  }
  assert.doesNotThrow(() => parseShoppingItem(row('1', { pantry_item_id: null, created_by: null })));
  assert.doesNotThrow(() => parseShoppingItem(row('1', { is_checked: true, completed_at: '2026-01-02' })));
});

test('open-name uniqueness ignores completed items and self', () => {
  const open = [row('a')];
  const done = [row('a', { is_checked: true, completed_at: '2026-01-02' })];
  for (const name of ['milk', ' MILK ', ' milk ']) {
    assert.throws(() => assertUniqueOpenName(open, name), e => e.code === '23505');
    assert.doesNotThrow(() => assertUniqueOpenName(done, name));
  }
  assert.doesNotThrow(() => assertUniqueOpenName(open, 'Milk', 'a'));
  assert.doesNotThrow(() => assertUniqueOpenName([row('b', { name: 'Milk Fridge' })], 'Milk  Fridge'));
});

test('error mapping follows the contract', () => {
  const table = [['23505', 'err_duplicate_shopping_item'], ['42501', 'err_shopping_permission'],
    ['PGRST116', 'err_shopping_missing'], ['PF_SHOPPING_MISSING', 'err_shopping_missing'],
    ['PF_INVALID_SHOPPING', 'err_shopping_invalid'], ['23503', 'err_shopping_link_missing'],
    ['23514', 'err_save_shopping'], ['23502', 'err_save_shopping'], ['22P02', 'err_save_shopping'],
    ['XX000', 'err_save_shopping'], ['PF_WRITE_UNCONFIRMED', 'err_change_unconfirmed']];
  for (const [code, key] of table) {
    assert.equal(shoppingErrorKey({ code }), key);
    assert.ok(key in en);
  }
  // Only the name check maps to the name message; other check violations are generic.
  const check = constraint => ({ code: '23514',
    message: `new row for relation "pantry_shopping_items" violates check constraint "${constraint}"` });
  assert.equal(shoppingErrorKey(check('shopping_name_valid')), 'err_shopping_invalid');
  assert.equal(shoppingErrorKey(check('shopping_completion_valid')), 'err_save_shopping');
  assert.equal(shoppingErrorKey({ code: '23514', message: 42 }), 'err_save_shopping');
  // The name message names the name rule; the link message never does.
  assert.match(en.err_shopping_invalid, /name/);
  assert.doesNotMatch(en.err_shopping_link_missing, /name|120/);
  for (const value of [new Error('offline'), null, 'str', undefined]) {
    assert.equal(shoppingErrorKey(value), 'err_save_shopping');
  }
  for (const k of ['err_load_shopping', 'err_save_shopping', 'err_duplicate_shopping_item',
    'err_shopping_invalid', 'err_shopping_link_missing', 'err_shopping_permission', 'err_shopping_missing']) assert.ok(en[k]);
});

test('reads page beyond the server cap and never return partial lists', async () => {
  const rows = Array.from({ length: 1207 }, (_, i) => row(String(i)));
  const ranges = []; const calls = [];
  const client = { from(t) { calls.push(['from', t]); return { select() { return this; },
    eq(...a) { calls.push(['eq', ...a]); return this; },
    order(...a) { calls.push(['order', ...a]); return this; }, range(from, to) {
      ranges.push([from, to]); return Promise.resolve({ data: rows.slice(from, to + 1), count: rows.length, error: null });
    } }; } };
  const result = await fetchAllShoppingItems(withSession(client), 'h');
  assert.equal(result.length, 1207);
  assert.equal(new Set(result.map(it => it.id)).size, 1207);
  assert.deepEqual(ranges[1], [PAGE_SIZE, PAGE_SIZE * 2 - 1]);
  assert.deepEqual(calls[0], ['from', 'pantry_shopping_items']);
  assert.deepEqual(calls.filter(c => c[0] === 'eq')[0], ['eq', 'household_id', 'h']);
  assert.deepEqual(calls.filter(c => c[0] === 'order').slice(0, 2),
    [['order', 'created_at', { ascending: false }], ['order', 'id', { ascending: false }]]);

  const small = { from() { return { select() { return this; }, eq() { return this; },
    order() { return this; }, range() { return Promise.resolve({ data: [row()], count: 100, error: null }); } }; } };
  await assert.rejects(fetchAllShoppingItems(withSession(small), 'h'), /row limit/);
  small.from = () => ({ select() { return this; }, eq() { return this; }, order() { return this; },
    range() { return Promise.resolve({ error: new Error('offline') }); } });
  await assert.rejects(fetchAllShoppingItems(withSession(small), 'h'), /offline/);
});

test('writes send only contract columns and scope by household', async () => {
  const log = [];
  const make = (data) => {
    const q = { insert(p) { log.push(['insert', p]); return q; }, update(p) { log.push(['update', p]); return q; },
      delete() { log.push(['delete']); return q; }, eq(...a) { log.push(['eq', ...a]); return q; },
      select(...a) { log.push(['select', ...a]); return q; },
      single() { return Promise.resolve({ data: data(), error: null }); },
      then(res, rej) { return Promise.resolve({ data: data(), error: null }).then(res, rej); } };
    return q;
  };
  let next = row('1');
  const client = withSession({ from(t) { log.push(['from', t]); return make(() => next); } });

  await insertShoppingItem(client, 'h', 'u', { name: ' Milk ' });
  assert.deepEqual(log.find(l => l[0] === 'insert'),
    ['insert', { household_id: 'h', name: 'Milk', pantry_item_id: null, created_by: 'u' }]);
  log.length = 0;
  await insertShoppingItem(client, 'h', 'u', { name: 'Milk', pantryItemId: 'p' });
  assert.equal(log.find(l => l[0] === 'insert')[1].pantry_item_id, 'p');

  log.length = 0;
  await renameShoppingItem(client, 'h', '1', ' Oats ');
  assert.deepEqual(log.filter(l => l[0] !== 'from'),
    [['update', { name: 'Oats' }], ['eq', 'id', '1'], ['eq', 'household_id', 'h'], ['select']]);

  log.length = 0;
  next = row('1', { is_checked: true, completed_at: '2026-01-02' });
  await setShoppingItemChecked(client, 'h', '1', true);
  assert.deepEqual(log.filter(l => l[0] !== 'from'),
    [['update', { is_checked: true }], ['eq', 'id', '1'], ['eq', 'household_id', 'h'], ['select']]);

  log.length = 0;
  next = [{ id: '1' }];
  await deleteShoppingItem(client, 'h', '1');
  assert.deepEqual(log.filter(l => l[0] !== 'from'),
    [['delete'], ['eq', 'id', '1'], ['eq', 'household_id', 'h'], ['select', 'id']]);
  next = [];
  await assert.rejects(deleteShoppingItem(client, 'h', '1'), e => e.code === 'PF_SHOPPING_MISSING');
});

test('writes reject malformed rows and invalid names before any request', async () => {
  const calls = [];
  const make = data => {
    const q = { insert() { return q; }, update() { return q; }, eq() { return q; }, select() { return q; },
      single() { return Promise.resolve({ data, error: null }); } };
    return q;
  };
  const client = data => withSession({ from(t) { calls.push(t); return make(data); } });
  const malformed = client(row('1', { is_checked: 'yes' }));
  await assert.rejects(insertShoppingItem(malformed, 'h', 'u', { name: 'Milk' }), /Invalid shopping item/);
  await assert.rejects(renameShoppingItem(malformed, 'h', '1', 'Oats'), /Invalid shopping item/);
  assert.equal(calls.length, 2);
  calls.length = 0;
  const ok = client(row('1'));
  await assert.rejects(insertShoppingItem(ok, 'h', 'u', { name: '   ' }), e => e.code === 'PF_INVALID_SHOPPING');
  await assert.rejects(renameShoppingItem(ok, 'h', '1', '   '), e => e.code === 'PF_INVALID_SHOPPING');
  assert.equal(calls.length, 0);
});

test('every shopping operation reports failures as a rejected promise, never a synchronous throw', async () => {
  const calls = [];
  const client = { from(t) { calls.push(t); return {}; } };
  const invalid = [
    ['insert', () => insertShoppingItem(client, 'h', 'u', { name: '   ' })],
    ['rename', () => renameShoppingItem(client, 'h', '1', '   ')],
  ];
  for (const [label, call] of invalid) {
    let result;
    try { result = call(); } catch (e) { assert.fail(`${label} threw synchronously: ${e.message}`); }
    assert.ok(result instanceof Promise, `${label} returns a Promise`);
    await assert.rejects(result, e => e.code === 'PF_INVALID_SHOPPING');
  }
  assert.equal(calls.length, 0);
  const boom = withSession({ from() { throw new Error('boom'); } });
  const throwing = [
    ['fetch', () => fetchAllShoppingItems(withSession(boom), 'h')],
    ['check', () => setShoppingItemChecked(boom, 'h', '1', true)],
    ['delete', () => deleteShoppingItem(boom, 'h', '1')],
  ];
  for (const [label, call] of throwing) {
    let result;
    try { result = call(); } catch (e) { assert.fail(`${label} threw synchronously: ${e.message}`); }
    assert.ok(result instanceof Promise, `${label} returns a Promise`);
    await assert.rejects(result, /boom/);
  }
});

test('splitShoppingItems separates open from completed and orders completions newest first', () => {
  const items = [row('open-b'), row('done-old', { is_checked: true, completed_at: '2026-01-01' }),
    row('open-a'), row('done-new', { is_checked: true, completed_at: '2026-01-03' })];
  const { open, completed } = splitShoppingItems(items);
  assert.deepEqual(open.map(i => i.id), ['open-b', 'open-a']);
  assert.deepEqual(completed.map(i => i.id), ['done-new', 'done-old']);
  const tied = splitShoppingItems([row('a', { is_checked: true, completed_at: '2026-01-01' }),
    row('c', { is_checked: true, completed_at: '2026-01-01' }), row('b', { is_checked: true, completed_at: '2026-01-01' })]);
  assert.deepEqual(tied.completed.map(i => i.id), ['c', 'b', 'a']);
});

test('splitShoppingItems keeps a settling checked entry in open at its position', () => {
  const items = [row('a'), row('b', { is_checked: true, completed_at: '2026-01-02' }), row('c'), row('d', { is_checked: true, completed_at: '2026-01-03' })];
  const { open, completed } = splitShoppingItems(items, new Set(['b']));
  assert.deepEqual(open.map(i => i.id), ['a', 'b', 'c']);
  assert.deepEqual(completed.map(i => i.id), ['d']);
  assert.deepEqual(splitShoppingItems(items, new Set()).open.map(i => i.id), ['a', 'c']);
});

// KAN-127: a shopping write the server may have committed is never reported as failed.
test('a shopping write with an unknown outcome maps to the could-not-be-confirmed message', () => {
  assert.equal(shoppingErrorKey(unconfirmedWrite({ message: 'AbortError', code: '' })), 'err_change_unconfirmed');
  assert.equal(shoppingErrorKey(new Error('offline')), 'err_save_shopping', 'an unwrapped uncoded error keeps the save message');
});

// KAN-138: no prompt for an item that is already open on the list.
test('hasOpenShoppingEntry is true for an open linked row', () => {
  assert.equal(hasOpenShoppingEntry([row('1', { pantry_item_id: 'p1', name: 'Other' })], { name: 'Milk', pantryItemId: 'p1' }), true);
});
test('hasOpenShoppingEntry matches an open row by trimmed, case-insensitive name', () => {
  assert.equal(hasOpenShoppingEntry([row('1', { name: ' milk ' })], { name: 'Milk', pantryItemId: 'p1' }), true);
  assert.equal(hasOpenShoppingEntry([row('1', { name: 'Milk' })], { name: ' milk ', pantryItemId: 'p1' }), true);
});
test('hasOpenShoppingEntry ignores a checked row with the same name or link', () => {
  assert.equal(hasOpenShoppingEntry([row('1', { is_checked: true })], { name: 'Milk', pantryItemId: 'p1' }), false);
  assert.equal(hasOpenShoppingEntry([row('1', { is_checked: true, pantry_item_id: 'p1', name: 'X' })], { name: 'Milk', pantryItemId: 'p1' }), false);
});
test('hasOpenShoppingEntry is false for another name and another link, and for an empty list', () => {
  assert.equal(hasOpenShoppingEntry([row('1', { name: 'Eggs', pantry_item_id: 'p2' })], { name: 'Milk', pantryItemId: 'p1' }), false);
  assert.equal(hasOpenShoppingEntry([], { name: 'Milk', pantryItemId: 'p1' }), false);
});

test('deleteCompletedShoppingItems filters by household, is_checked and the given ids and returns the deleted ids (KAN-136)', async () => {
  const log = [];
  let next = [{ id: 'a' }, { id: 'b' }];
  const q = { delete() { log.push(['delete']); return q; }, eq(...a) { log.push(['eq', ...a]); return q; },
    in(...a) { log.push(['in', ...a]); return q; },
    select(c) { log.push(['select', c]); return Promise.resolve({ data: next, error: null }); } };
  const client = withSession({ from(t) { log.push(['from', t]); return q; } });
  assert.deepEqual(await deleteCompletedShoppingItems(client, 'h', ['a', 'b']), ['a', 'b']);
  assert.deepEqual(log, [['from', 'pantry_shopping_items'], ['delete'], ['eq', 'household_id', 'h'], ['eq', 'is_checked', true], ['in', 'id', ['a', 'b']], ['select', 'id']]);
  next = [];
  assert.deepEqual(await deleteCompletedShoppingItems(client, 'h', ['a']), []);
  const boom = withSession({ from: () => ({ delete: () => ({ eq: () => ({ eq: () => ({ in: () => ({ select: () => Promise.resolve({ data: null, error: { code: 'x' } }) }) }) }) }) }) });
  await assert.rejects(deleteCompletedShoppingItems(boom, 'h', ['a']), e => e.code === 'x');
});

test('reopenCandidates skips open names (case, spaces), repeated completed names and open pantry links (KAN-136)', () => {
  const done = (id, over) => row(id, { is_checked: true, ...over });
  const items = [
    row('o1', { name: 'Milk' }), row('o2', { name: 'Bread', pantry_item_id: 'p-bread' }),
    done('c1', { name: '  milk ', completed_at: '2026-01-02' }),
    done('c2', { name: 'Rice', completed_at: '2026-01-03' }),
    done('c3', { name: 'rice', completed_at: '2026-01-04' }),
    done('c4', { name: 'Loaf', pantry_item_id: 'p-bread', completed_at: '2026-01-05' }),
    done('c5', { name: 'Eggs', completed_at: '2026-01-06' }),
  ];
  // The newest completion of a repeated name wins, in the completed section's order.
  assert.deepEqual(reopenCandidates(items).map(i => i.id), ['c5', 'c3']);
  assert.deepEqual(reopenCandidates([]), []);
  assert.deepEqual(reopenCandidates([row('o')]), []);
});

test('parsing accepts a missing category and note as null and keeps unknown categories', () => {
  assert.equal(parseShoppingItem(row('1')).category, null);
  assert.equal(parseShoppingItem(row('1')).note, null);
  const full = parseShoppingItem(row('1', { category: 'dairy', note: 'Oat, 2 cans' }));
  assert.deepEqual([full.category, full.note], ['dairy', 'Oat, 2 cans']);
  assert.equal(parseShoppingItem(row('1', { category: 'from_the_future', note: null })).category, 'from_the_future');
});

test('parsing rejects a category or note that is not a string or null', () => {
  for (const change of [{ note: 5 }, { note: false }, { category: 5 }, { category: {} }]) {
    assert.throws(() => parseShoppingItem(row('1', change)));
  }
});

test('note validation trims, maps blank to null and bounds code points', () => {
  assert.equal(validateShoppingNote(undefined), null);
  assert.equal(validateShoppingNote(null), null);
  assert.equal(validateShoppingNote('   '), null);
  assert.equal(validateShoppingNote('  2 cans '), '2 cans');
  assert.equal(validateShoppingNote('\u{1F34E}'.repeat(80)), '\u{1F34E}'.repeat(80));
  assert.throws(() => validateShoppingNote('\u{1F34E}'.repeat(81)), e => e.code === 'PF_INVALID_SHOPPING');
});

function recorder() {
  const calls = [];
  const builder = { select() { return this; }, single() { return Promise.resolve({ data: row('1'), error: null }); },
    eq() { return this; } };
  const client = { from() { return { insert(v) { calls.push(['insert', v]); return builder; },
    update(v) { calls.push(['update', v]); return builder; } }; } };
  return { calls, client: withSession(client) };
}

test('insert sends category and note only when given', async () => {
  const bare = recorder();
  await insertShoppingItem(bare.client, 'h', 'u', { name: 'Milk' });
  assert.deepEqual(Object.keys(bare.calls[0][1]).sort(), ['created_by', 'household_id', 'name', 'pantry_item_id']);
  const full = recorder();
  await insertShoppingItem(full.client, 'h', 'u', { name: 'Milk', category: 'dairy', note: ' 2 l ' });
  assert.equal(full.calls[0][1].category, 'dairy');
  assert.equal(full.calls[0][1].note, '2 l');
  const cleared = recorder();
  await insertShoppingItem(cleared.client, 'h', 'u', { name: 'Milk', category: null, note: '  ' });
  assert.equal(cleared.calls[0][1].category, null);
  assert.equal(cleared.calls[0][1].note, null);
  await assert.rejects(insertShoppingItem(recorder().client, 'h', 'u', { name: 'Milk', note: 'x'.repeat(81) }),
    e => e.code === 'PF_INVALID_SHOPPING');
});

test('updateShoppingDetails sends one update with name, category and note', async () => {
  const r = recorder();
  await updateShoppingDetails(r.client, 'h', '1', { name: ' Milk ', category: 'bakery', note: '' });
  assert.deepEqual(r.calls, [['update', { name: 'Milk', category: 'bakery', note: null }]]);
  await assert.rejects(updateShoppingDetails(recorder().client, 'h', '1', { name: '', category: null, note: null }),
    e => e.code === 'PF_INVALID_SHOPPING');
});

test('completing and reopening send only is_checked, so the note and category stay (KAN-159)', async () => {
  const r = recorder();
  await setShoppingItemChecked(r.client, 'h', '1', true);
  await setShoppingItemChecked(r.client, 'h', '1', false);
  assert.deepEqual(r.calls, [['update', { is_checked: true }], ['update', { is_checked: false }]]);
});
