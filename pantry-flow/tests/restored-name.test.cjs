const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// UX-55: keystrokes that reach a restored failed name before its native selection replace it.
const { typeOverRestoredName } = load('lib/restored-name.ts');

test('without a pending restored name the change is plain typing', () => {
  assert.deepEqual(typeOverRestoredName(null, 'BreadJ'), { text: 'BreadJ', pending: null });
});

test('text typed after a pending restored name replaces it and the name stays pending', () => {
  assert.deepEqual(typeOverRestoredName('Bread', 'BreadJ'), { text: 'J', pending: 'Bread' });
});

test('a change that leaves the field at the restored name keeps it, still pending', () => {
  assert.deepEqual(typeOverRestoredName('Bread', 'Bread'), { text: 'Bread', pending: 'Bread' });
});

test('a change that no longer starts with the restored name ends it', () => {
  assert.deepEqual(typeOverRestoredName('Bread', 'J'), { text: 'J', pending: null });
  assert.deepEqual(typeOverRestoredName('Bread', 'Brea'), { text: 'Brea', pending: null });
  assert.deepEqual(typeOverRestoredName('Bread', ''), { text: '', pending: null });
});
