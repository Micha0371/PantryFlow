const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TEST_PACKAGE, sha256File, installedHash, installDecision, installFailure } = require('../scripts/e2e-install.cjs');

// KAN-123 (TEST-05): a device run skips `adb install` only when the installed base.apk is byte-identical to the local APK.
// adb is a stub answering from a table: no device, emulator or network is involved.
const BASE = '/data/app/~~abc==/com.pantryflow.test-xyz==/base.apk';
const hashOf = text => crypto.createHash('sha256').update(text).digest('hex');
const LOCAL = hashOf('build-a');

// Answers `pm path` and `sha256sum` like a phone; `fail` names a command (by its third word) that throws instead.
function phone({ paths = [BASE], hash = LOCAL, fail } = {}) {
  const calls = [];
  const query = args => {
    calls.push(args.join(' '));
    if (fail && args[1] === fail) throw new Error(`adb ${args.join(' ')} exited 1`);
    if (args[1] === 'pm') return paths.map(p => `package:${p}`).join('\n') + (paths.length ? '\n' : '');
    if (args[1] === 'sha256sum') return `${hash}  ${args[2]}\n`;
    throw new Error(`unexpected adb ${args.join(' ')}`);
  };
  return { query, calls };
}
const decide = (device, extra = {}) => installDecision({ target: 'device', localHash: () => LOCAL, query: device.query, ...extra });

test('the same hash skips the install, comparing the installed base.apk with the local APK', () => {
  const device = phone();
  const decision = decide(device);
  assert.equal(decision.install, false);
  assert.match(decision.reason, /same build/);
  assert.deepEqual(device.calls, [`shell pm path ${TEST_PACKAGE}`, `shell sha256sum ${BASE}`]);
});

test('a different hash installs', () => {
  const decision = decide(phone({ hash: hashOf('build-b') }));
  assert.equal(decision.install, true);
  assert.match(decision.reason, /differs/);
});

test('a missing package installs without asking for a hash', () => {
  const device = phone({ paths: [] });
  assert.equal(decide(device).install, true);
  assert.deepEqual(device.calls, [`shell pm path ${TEST_PACKAGE}`]);
});

test('a failed command installs: pm path, sha256sum, or reading the local APK', () => {
  for (const fail of ['pm', 'sha256sum']) {
    const decision = decide(phone({ fail }));
    assert.equal(decision.install, true, fail);
    assert.match(decision.reason, /could not be checked/, fail);
  }
  const unreadable = decide(phone(), { localHash: () => { throw new Error('ENOENT'); } });
  assert.equal(unreadable.install, true);
});

test('an answer that is not one plain base.apk or not a hash installs', () => {
  for (const paths of [[BASE, BASE.replace('base.apk', 'split_config.arm64_v8a.apk')], ['/data/app/x;rm -rf/base.apk'], ['/data/app/x/other.apk']]) {
    const device = phone({ paths });
    assert.equal(decide(device).install, true, paths.join(','));
    assert.equal(device.calls.length, 1, 'no sha256sum on such a path');
  }
  assert.equal(decide(phone({ hash: 'sha256sum: not found' })).install, true);
  assert.equal(decide(phone({ hash: LOCAL.toUpperCase() })).install, true, 'only the lower-case hex that sha256sum prints counts');
});

test('the emulator and CI always install and never query the device or read the APK', () => {
  const device = phone();
  for (const target of [undefined, 'emulator', 'Device']) {
    const decision = installDecision({ target, localHash: () => { throw new Error('read'); }, query: device.query });
    assert.equal(decision.install, true);
  }
  assert.deepEqual(device.calls, []);
});

test('installedHash returns the installed hash, or null when not installed', () => {
  assert.equal(installedHash(phone().query), LOCAL);
  assert.equal(installedHash(phone({ paths: [] }).query), null);
});

test('sha256File hashes the file bytes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-install-'));
  try {
    const file = path.join(dir, 'pantryflow-test.apk');
    fs.writeFileSync(file, 'build-a');
    assert.equal(sha256File(file), LOCAL);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a refused install names INSTALL_FAILED_USER_RESTRICTED and the remedy; other failures keep the plain message', () => {
  const refused = installFailure(1, 'Performing Streamed Install\nadb: failed to install x.apk: Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]\n');
  assert.match(refused, /^adb install exited 1: INSTALL_FAILED_USER_RESTRICTED/);
  assert.match(refused, /approve the install prompt/);
  assert.equal(installFailure(1, 'Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]'), 'adb install exited 1');
});
