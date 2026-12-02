const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const constants = load('lib/constants.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': load('lib/pagination.ts') });
const { filterItemsByName, filterPantryItems } = load('lib/pantry-search.ts', { './pantry-data': pantryData });
const items = (...names) => names.map((name, i) => ({ id: String(i), name }));

test('an empty or whitespace-only query returns the same array reference', () => {
  const list = items('Milk', 'Rice');
  for (const q of ['', '   ', '\t\n', '\u00a0']) assert.equal(filterItemsByName(list, q), list);
});

test('matching is a case-insensitive substring of the trimmed query', () => {
  const list = items('Milk', 'Buttermilk', 'Rice');
  assert.deepEqual(filterItemsByName(list, '  mIL ').map(i => i.name), ['Milk', 'Buttermilk']);
});

test('German characters lower-case consistently', () => {
  const list = items('Äpfel', 'Apfel');
  assert.deepEqual(filterItemsByName(list, 'äp').map(i => i.name), ['Äpfel']);
  assert.deepEqual(filterItemsByName(items('Äpfel'), 'ae'), []);
});

test('order is preserved', () => {
  const list = items('Zucker Milk', 'Milk', 'Almond Milk');
  assert.deepEqual(filterItemsByName(list, 'milk').map(i => i.id), ['0', '1', '2']);
});

// KAN-93 (D-G-5): every condition combines with AND.
const stock = [
  { id: '1', name: 'Milk', status: 'low', category: 'dairy' },
  { id: '2', name: 'Cheese', status: 'in_stock', category: 'dairy' },
  { id: '3', name: 'Butter', status: 'out', category: 'dairy' },
  { id: '4', name: 'Bread', status: 'low', category: 'bakery' },
  { id: '5', name: 'Widget', status: 'out', category: 'made-up' },
];
const none = { query: '', restock: false, notOnList: false, category: 'all' };
const ids = (f, onList = () => false) => filterPantryItems(stock, { ...none, ...f }, onList).map(i => i.id);

test('no condition keeps everything and returns the same array reference', () => {
  assert.equal(filterPantryItems(stock, none, () => false), stock);
});

test('Low or out keeps low and out, in order', () => {
  assert.deepEqual(ids({ restock: true }), ['1', '3', '4', '5']);
});

test('Low or out and a category combine', () => {
  assert.deepEqual(ids({ restock: true, category: 'dairy' }), ['1', '3']);
});

test('not on the list drops the items for which onList is true, and combines with Low or out', () => {
  const onList = item => item.id === '1' || item.id === '2';
  assert.deepEqual(ids({ notOnList: true }, onList), ['3', '4', '5']);
  assert.deepEqual(ids({ notOnList: true, restock: true }, onList), ['3', '4', '5']);
  assert.deepEqual(ids({ notOnList: true, category: 'dairy' }, onList), ['3']);
  assert.deepEqual(ids({ notOnList: true, restock: true, category: 'dairy' }, onList), ['3']);
});

test('onList is not consulted unless notOnList is set', () => {
  assert.deepEqual(ids({ restock: true }, () => { throw new Error('unexpected'); }), ['1', '3', '4', '5']);
});

test('search and category combine, case-insensitively', () => {
  assert.deepEqual(ids({ query: ' B', category: 'dairy' }), ['3']);
  assert.deepEqual(ids({ query: 'b', category: 'bakery' }), ['4']);
});

test('an unknown category counts as Other', () => {
  assert.deepEqual(ids({ category: 'other' }), ['5']);
  assert.deepEqual(ids({ category: 'made-up' }), []);
});
