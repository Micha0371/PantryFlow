const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { load } = require('./helpers.cjs');

test('a loaded module runs under its own TS file name', () => {
  assert.equal(load('tests/fixtures/loader-throws.ts').where, path.resolve(__dirname, 'fixtures/loader-throws.ts'));
});

test('an error from a loaded module names its TS file in the stack', () => {
  let caught;
  try { load('tests/fixtures/loader-throws.ts').boom(); } catch (err) { caught = err; }
  assert.ok(caught, 'boom() must throw');
  assert.ok(caught.stack.includes('loader-throws.ts'), caught.stack);
});
