const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// KAN-156 (UX-28): chips ordered by how often the household uses them.
const { orderByUsage } = load('lib/chip-order.ts');
const OPTIONS = ['dairy', 'grains', 'produce', 'other'];

test('options are ordered by count, most used first', () => {
  assert.deepEqual(orderByUsage(OPTIONS, ['produce', 'grains', 'produce', 'grains', 'produce', 'dairy']),
    ['produce', 'grains', 'dairy', 'other']);
});

test('equal counts keep the fixed order', () => {
  assert.deepEqual(orderByUsage(OPTIONS, ['produce', 'grains']), ['grains', 'produce', 'dairy', 'other']);
});

test('no values keep the fixed order', () => {
  assert.deepEqual(orderByUsage(OPTIONS, []), OPTIONS);
});

test('Other stays last even when it is the most used', () => {
  assert.deepEqual(orderByUsage(OPTIONS, ['other', 'other', 'other', 'grains']), ['grains', 'dairy', 'produce', 'other']);
});

test('values that are not options are ignored', () => {
  assert.deepEqual(orderByUsage(OPTIONS, ['bakery', 'bakery', 'bakery', 'constructor', 'grains']),
    ['grains', 'dairy', 'produce', 'other']);
});

test('the result contains every option once and leaves the inputs unchanged', () => {
  const options = Object.freeze([...OPTIONS]);
  const values = Object.freeze(['produce', 'produce']);
  const result = orderByUsage(options, values);
  assert.deepEqual([...result].sort(), [...OPTIONS].sort());
  assert.deepEqual(options, OPTIONS);
  assert.notEqual(result, options);
});

test('options without an Other entry are ordered by count alone', () => {
  assert.deepEqual(orderByUsage(['a', 'b', 'c'], ['c', 'c', 'b']), ['c', 'b', 'a']);
});
