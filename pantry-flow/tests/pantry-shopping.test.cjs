const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { offersShoppingAdd } = load('lib/pantry-shopping.ts');

test('offersShoppingAdd prompts only on a change to low or out', () => {
  for (const [a, b] of [['in_stock', 'low'], ['in_stock', 'out'], ['low', 'out'], ['out', 'low']]) {
    assert.equal(offersShoppingAdd(a, b), true, `${a} -> ${b}`);
  }
  for (const [a, b] of [['low', 'low'], ['out', 'out'], ['low', 'in_stock'], ['out', 'in_stock'], ['in_stock', 'in_stock']]) {
    assert.equal(offersShoppingAdd(a, b), false, `${a} -> ${b}`);
  }
});

// ---- planRestock / restock result (KAN-146) ----
const { planRestock, restockOutcome, summaryLines } = load('lib/pantry-shopping.ts');

const pantry = (id, name, status = 'low') => ({ id, household_id: 'h', name, status, category: 'other', location: 'pantry', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' });
const entry = (id, name, over = {}) => ({ id, household_id: 'h', pantry_item_id: null, name, is_checked: false, completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const completed = (id, name, over = {}) => entry(id, name, { is_checked: true, completed_at: '2026-01-02', ...over });
const ids = list => list.map(x => x.id);

test('planRestock adds, reactivates and skips in the three outcomes', () => {
  const plan = planRestock(
    [pantry('p1', 'Milk'), pantry('p2', 'Eggs', 'out'), pantry('p3', 'Rice')],
    [entry('s1', 'rice'), completed('s2', 'Eggs')]);
  assert.deepEqual(ids(plan.add), ['p1']);
  assert.deepEqual(ids(plan.reactivate), ['s2']);
  assert.deepEqual(ids(plan.skip), ['p3']);
});

test('planRestock skips on an open entry by link or by trimmed, case-insensitive name', () => {
  const plan = planRestock([pantry('p1', 'Milk'), pantry('p2', 'Oat Milk')],
    [entry('s1', 'Whole milk', { pantry_item_id: 'p1' }), entry('s2', '  oat MILK ')]);
  assert.deepEqual(ids(plan.skip), ['p1', 'p2']);
  assert.deepEqual([plan.add.length, plan.reactivate.length], [0, 0]);
});

test('planRestock lets an open entry win over a completed one with the same name', () => {
  const plan = planRestock([pantry('p1', 'Milk')], [completed('c', 'Milk'), entry('o', 'milk')]);
  assert.deepEqual([plan.add.length, plan.reactivate.length, ids(plan.skip)], [0, 0, ['p1']]);
});

test('planRestock prefers the completed entry with the same link over one with the same name', () => {
  const plan = planRestock([pantry('p1', 'Milk')],
    [completed('byName', 'Milk', { completed_at: '2026-01-05' }), completed('byLink', 'Old name', { pantry_item_id: 'p1' })]);
  assert.deepEqual(ids(plan.reactivate), ['byLink']);
  const named = planRestock([pantry('p1', 'Milk')], [completed('byName', 'milk ')]);
  assert.deepEqual(ids(named.reactivate), ['byName']);
});

test('planRestock reactivates at most one completed entry per name and never reuses one', () => {
  const plan = planRestock([pantry('p1', 'Milk'), pantry('p2', 'MILK')],
    [completed('c1', 'Milk', { completed_at: '2026-01-03' }), completed('c2', 'milk', { completed_at: '2026-01-02' })]);
  assert.deepEqual(ids(plan.reactivate), ['c1']);
  assert.deepEqual(ids(plan.skip), ['p2']);
  const two = planRestock([pantry('p1', 'Milk'), pantry('p2', 'Eggs')], [completed('c1', 'Milk'), completed('c2', 'Eggs')]);
  assert.deepEqual(ids(two.reactivate), ['c1', 'c2']);
});

test('planRestock ignores In Stock items and keeps the pantry order', () => {
  const plan = planRestock([pantry('p1', 'Zucchini', 'out'), pantry('p2', 'Salt', 'in_stock'), pantry('p3', 'Apples'), pantry('p4', 'Bread')], []);
  assert.deepEqual(ids(plan.add), ['p1', 'p3', 'p4']);
});

test('planRestock matches a completed entry whose pantry link is gone by name', () => {
  const plan = planRestock([pantry('p1', 'Milk')], [completed('c', 'Milk', { pantry_item_id: null })]);
  assert.deepEqual(ids(plan.reactivate), ['c']);
});

test('restockOutcome: success, duplicate is skipped, any other failure and an unconfirmed write fail', () => {
  const { unconfirmedWrite } = load('lib/write-outcome.ts');
  assert.equal(restockOutcome('added'), 'added');
  assert.equal(restockOutcome('reactivated'), 'reactivated');
  assert.equal(restockOutcome('added', Object.assign(new Error('dup'), { code: '23505' })), 'skipped');
  assert.equal(restockOutcome('reactivated', Object.assign(new Error('dup'), { code: '23505' })), 'skipped');
  assert.equal(restockOutcome('added', new Error('x')), 'failed');
  assert.equal(restockOutcome('added', Object.assign(new Error('x'), { code: '42501' })), 'failed');
  assert.equal(restockOutcome('reactivated', unconfirmedWrite(new Error('abort'))), 'failed');
});

test('summaryLines renders non-zero lines as "Label: n", one per line', () => {
  assert.equal(summaryLines([['Added', 2], ['Back', 0], ['Skipped', 1]]), 'Added: 2\nSkipped: 1');
  assert.equal(summaryLines([['Added', 0]]), '');
});
