// KAN-123 (TEST-05): on a physical phone every `adb install` can raise an install prompt, and an unattended prompt
// may be cancelled (INSTALL_FAILED_USER_RESTRICTED). A device run therefore skips the install when the installed test
// app is byte-identical to the local APK: the SHA-256 of the installed base.apk equals the local file's. Never by
// version (test builds share one). Anything else (another build, no package, split APKs, an unreadable answer or
// a failed command) installs as before. The emulator and CI always install.
const crypto = require('node:crypto');
const fs = require('node:fs');

const TEST_PACKAGE = 'com.pantryflow.test';
const sha256File = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// `query(args)` runs one adb command and returns its stdout; it throws on a failure or a timeout.
// Returns the installed base.apk's SHA-256, or null when the package is not installed as one plain APK.
function installedHash(query, pkg = TEST_PACKAGE) {
  const paths = query(['shell', 'pm', 'path', pkg]).split(/\r?\n/).map(line => line.trim())
    .filter(line => line.startsWith('package:')).map(line => line.slice('package:'.length));
  // Only one plain base.apk on a path without shell characters is compared; split APKs always install.
  if (paths.length !== 1 || !/^\/[\w./~=+-]+\/base\.apk$/.test(paths[0])) return null;
  const hash = query(['shell', 'sha256sum', paths[0]]).trim().split(/\s+/)[0];
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error('sha256sum gave no hash');
  return hash;
}

// Decides whether to run `adb install`. `localHash()` hashes the local APK (lazy, so a non-device run never reads it).
// Never throws: any failure while deciding means install.
function installDecision({ target, localHash, query, pkg = TEST_PACKAGE }) {
  if (target !== 'device') return { install: true, reason: 'not a device run' };
  try {
    const installed = installedHash(query, pkg);
    if (!installed) return { install: true, reason: `${pkg} is not installed as a single APK` };
    const local = localHash();
    if (installed === local) return { install: false, reason: `the same build (SHA-256 ${local.slice(0, 12)}...) is already installed` };
    return { install: true, reason: 'the installed build differs from the local APK' };
  } catch (error) {
    return { install: true, reason: `not installed, or the installed build could not be checked (${error.message})` };
  }
}

// The error for a failed `adb install`, naming the cause and the remedy when the phone refused the install.
function installFailure(status, output) {
  const base = `adb install exited ${status}`;
  if (!/INSTALL_FAILED_USER_RESTRICTED/.test(output)) return base;
  return `${base}: INSTALL_FAILED_USER_RESTRICTED, the phone refused the install (the install prompt was cancelled or not answered). `
    + 'Watch the phone and approve the install prompt (on Xiaomi/HyperOS also turn on "Install via USB" in Developer options), then run again.';
}

module.exports = { TEST_PACKAGE, sha256File, installedHash, installDecision, installFailure };
