const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const { appVersionLabel } = load('lib/app-version.ts');

test('appVersionLabel adds the Android build number when there is one', () => {
  assert.equal(appVersionLabel({ version: '0.1.0', android: { versionCode: 2 } }), '0.1.0 (2)');
});

test('appVersionLabel shows the bare version without a build number', () => {
  assert.equal(appVersionLabel({ version: '0.1.0' }), '0.1.0');
  assert.equal(appVersionLabel({ version: '0.1.0', android: {} }), '0.1.0');
});

test('appVersionLabel is null without a version', () => {
  assert.equal(appVersionLabel({ android: { versionCode: 2 } }), null);
  assert.equal(appVersionLabel(null), null);
  assert.equal(appVersionLabel(undefined), null);
});
