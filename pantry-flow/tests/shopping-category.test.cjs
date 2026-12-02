const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { shoppingCategoryOf } = load('lib/shopping-category.ts', { './constants': load('lib/constants.ts') });
const entry = (over = {}) => ({ id: 'e', pantry_item_id: null, category: null, ...over });

test('a linked entry with a loaded pantry item follows the pantry item category', () => {
  const pantry = new Map([['p1', { category: 'dairy' }]]);
  assert.equal(shoppingCategoryOf(entry({ pantry_item_id: 'p1', category: 'bakery' }), pantry), 'dairy');
});

test('a linked entry whose pantry item is not loaded uses its own copy', () => {
  assert.equal(shoppingCategoryOf(entry({ pantry_item_id: 'p1', category: 'bakery' }), new Map()), 'bakery');
});

test('an unlinked entry uses its copy, and no copy is other', () => {
  assert.equal(shoppingCategoryOf(entry({ category: 'bakery' }), new Map()), 'bakery');
  assert.equal(shoppingCategoryOf(entry(), new Map()), 'other');
});

test('an unknown value displays as other', () => {
  const pantry = new Map([['p1', { category: 'from_a_newer_app' }]]);
  assert.equal(shoppingCategoryOf(entry({ pantry_item_id: 'p1' }), pantry), 'other');
  assert.equal(shoppingCategoryOf(entry({ category: 'from_a_newer_app' }), new Map()), 'other');
});
