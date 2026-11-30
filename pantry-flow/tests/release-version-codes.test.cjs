'use strict';
// Every AAB build gets its own version code (owner rule 2026-11-30). The builder keeps a tracked
// ledger of the codes it has built and refuses a code that is not higher than all of them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { versionCodeProblems, readBuildLedger, recordBuild, LEDGER_FILE } = require('../scripts/build-release.cjs');

const root = path.resolve(__dirname, '..');
const entry = (versionCode, extra = {}) => ({
  versionCode, versionName: '0.1.0', sourceCommit: 'a'.repeat(40), sha256: 'b'.repeat(64),
  artifact: `pantryflow-0.1.0-${versionCode}-aaaaaaa.aab`, builtAt: '2026-11-30T12:00:00.000Z', ...extra,
});

test('a version code above every built code passes; the first build of an empty ledger passes', () => {
  assert.deepEqual(versionCodeProblems(1, []), []);
  assert.deepEqual(versionCodeProblems(2, [entry(1)]), []);
  assert.deepEqual(versionCodeProblems(5, [entry(1), entry(3)]), []);
});

test('a code that was already built, or one below the highest built code, is refused with the reason', () => {
  const same = versionCodeProblems(1, [entry(1)]);
  assert.equal(same.length, 1);
  assert.match(same[0], /version code 1/);
  assert.match(same[0], /highest code already built \(1\)/);
  assert.equal(versionCodeProblems(2, [entry(1), entry(3)]).length, 1);
});

test('a malformed ledger is refused instead of being read as empty', () => {
  assert.match(versionCodeProblems(2, { builds: [] })[0], /release-builds\.json/);
  assert.match(versionCodeProblems(2, [entry('1')])[0], /release-builds\.json/);
  assert.match(versionCodeProblems(2, [entry(0)])[0], /release-builds\.json/);
});

test('recording a build appends its code and refuses a code that is already in the ledger', () => {
  const ledger = [entry(1)];
  const next = recordBuild(ledger, entry(2, { trial: true }));
  assert.deepEqual(next.map(e => e.versionCode), [1, 2]);
  assert.equal(next[1].trial, true);
  assert.deepEqual(ledger.map(e => e.versionCode), [1], 'the input ledger is not changed');
  assert.throws(() => recordBuild(next, entry(2)), /already/);
});

test('the ledger is read from the given folder; a missing ledger is an error, not an empty list', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-ledger-'));
  try {
    assert.throws(() => readBuildLedger(dir), new RegExp(LEDGER_FILE.replace('.', '\\.')));
    fs.writeFileSync(path.join(dir, LEDGER_FILE), JSON.stringify([entry(4)]));
    assert.deepEqual(readBuildLedger(dir).map(e => e.versionCode), [4]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the tracked ledger holds the preliminary build, and app.json never falls below a built code', () => {
  const ledger = readBuildLedger(root);
  const preliminary = ledger.find(e => e.versionCode === 1);
  assert.ok(preliminary, 'the preliminary KAN-77 build used code 1');
  assert.equal(preliminary.sourceCommit, 'a54641608304eac2bc992c6d1cc6c0dfa672ac5d');
  assert.equal(preliminary.sha256, 'd6474db13cdb4693da0a7c5162a7da51707d2cd67419197e35d4226f7f6816ae');
  const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const highest = Math.max(...ledger.map(e => e.versionCode));
  assert.ok(config.expo.android.versionCode >= highest, `app.json versionCode ${config.expo.android.versionCode} is below ${highest}`);
});

test('the builder checks the ledger before building and records the code as soon as an AAB exists', () => {
  // Wiring check: the release build itself needs the keystore, so it can't run here.
  const source = fs.readFileSync(path.join(root, 'scripts', 'build-release.cjs'), 'utf8');
  const preflight = source.slice(source.indexOf('function preflight('), source.indexOf('function buildBundle('));
  assert.match(preflight, /versionCodeProblems\(config\.expo\.android\.versionCode, readBuildLedger\(root\)\)/);
  const build = source.slice(source.indexOf('async function build()'), source.indexOf('async function inspectOnly('));
  const recorded = build.indexOf('writeBuildLedger(');
  assert.ok(recorded > build.indexOf('fs.copyFileSync(built, artifact)'), 'recorded after the AAB is copied');
  assert.ok(recorded < build.indexOf('await inspectArtifact('), 'recorded before the inspection, so a failed inspection still uses up the code');
});
