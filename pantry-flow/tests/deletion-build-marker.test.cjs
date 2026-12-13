'use strict';
// The in-app deletion entry is an explicit choice of each build (KAN-59). The bundle carries one literal that says
// which choice was made, so the build scripts can read it back from the artifact.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');
const { deletionEntryState } = require('../scripts/build-release.cjs');

const root = path.join(__dirname, '..');
const ON = 'pf-build-deletion-entry-on';
const OFF = 'pf-build-deletion-entry-off';

function withFlag(value, body) {
  const before = process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
  if (value === undefined) delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
  else process.env.EXPO_PUBLIC_ACCOUNT_DELETION = value;
  try {
    return body();
  } finally {
    if (before === undefined) delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
    else process.env.EXPO_PUBLIC_ACCOUNT_DELETION = before;
  }
}

test('the build marker follows the flag, and so does the entry function', () => {
  const cases = [['1', ON, true], [undefined, OFF, false], ['', OFF, false], ['true', OFF, false], ['0', OFF, false]];
  for (const [value, marker, entry] of cases) {
    withFlag(value, () => {
      const flags = load('lib/feature-flags.ts');
      assert.equal(flags.ACCOUNT_DELETION_BUILD_MARKER, marker, `marker for ${JSON.stringify(value)}`);
      assert.equal(flags.accountDeletionEntryEnabled(), entry, `entry for ${JSON.stringify(value)}`);
    });
  }
});

test('the marker literals of the app and of the build script are the same text', () => {
  withFlag('1', () => assert.equal(deletionEntryState(Buffer.from(load('lib/feature-flags.ts').ACCOUNT_DELETION_BUILD_MARKER)), 'on'));
  withFlag(undefined, () => assert.equal(deletionEntryState(Buffer.from(load('lib/feature-flags.ts').ACCOUNT_DELETION_BUILD_MARKER)), 'off'));
});

test('the e2e build fails when its bundle does not carry the on marker', () => {
  // Wiring check: the e2e build needs Gradle and an emulator toolchain, so it can't run here.
  const e2e = fs.readFileSync(path.join(root, 'scripts/build-e2e.cjs'), 'utf8');
  assert.match(e2e, /require\('\.\/build-release\.cjs'\)/);
  assert.match(e2e, /deletionEntryState\(/);
  const afterSentry = e2e.slice(e2e.indexOf('bundleHasSentryDsn('));
  assert.match(afterSentry, /deletionEntryState\(bundleBytes\)/);
  assert.match(afterSentry, /entryState !== 'on'\) throw new Error\(/, 'a state other than on stops the build');
  assert.ok(e2e.indexOf('deletionEntryState(bundleBytes)') > e2e.indexOf(':app:assembleRelease'), 'checked on the built bundle');
  assert.equal(e2e.split('readFileSync(bundle)').length - 1, 1, 'the bundle is read once for both checks');
});

// Source to AST only, not Hermes: the production Babel preset inlines the variable and Metro's constant folding
// keeps the taken branch, so exactly one marker literal is left in the module (C6).
test('the production transform leaves exactly one marker literal, for the flag set and unset', () => {
  const babel = require('@babel/core');
  const { getPreset } = (() => ({ getPreset: () => require.resolve('babel-preset-expo') }))();
  const constantFolding = require('metro-transform-plugins').constantFoldingPlugin;
  const file = path.join(root, 'lib/feature-flags.ts');
  const source = fs.readFileSync(file, 'utf8');
  const transform = value => withFlag(value, () => babel.transformSync(source, {
    filename: file, babelrc: false, configFile: false,
    caller: { name: 'metro', bundler: 'metro', platform: 'android', isDev: false },
    presets: [getPreset()],
    plugins: [[constantFolding, {}]],
    sourceType: 'module', compact: true,
  }).code);
  const count = (code, literal) => code.split(literal).length - 1;
  const on = transform('1');
  assert.equal(count(on, ON), 1, on);
  assert.equal(count(on, OFF), 0, on);
  const off = transform(undefined);
  assert.equal(count(off, OFF), 1, off);
  assert.equal(count(off, ON), 0, off);
});
