// Isolated build workspace: production app.json/source files are never modified.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { applyWindowsNativePaths } = require('./windows-native-paths.cjs');
const { APP_FOLDERS, APP_FILES } = require('./release-config.cjs');
const { e2eSentryEnv, bundleHasSentryDsn, SENTRY_TOKEN_CREDENTIAL } = require('./sentry-build-env.cjs');
const { readWindowsCredential } = require('./windows-credential.cjs');
const { deletionEntryState } = require('./build-release.cjs');
// Metro fails to resolve through the node_modules junction when its target has a
// lowercase drive letter (a cwd of c:\...), so normalize the drive letter.
const root = path.resolve(__dirname, '..').replace(/^[a-z](?=:)/, drive => drive.toUpperCase());
const work = path.join(root, '.verification/e2e-app');
try {
const publicEnv = JSON.parse(fs.readFileSync(path.join(root, '.verification/e2e-env.json'), 'utf8'));
if (!['http://10.0.2.2:54329', 'http://127.0.0.1:54329'].includes(publicEnv.EXPO_PUBLIC_SUPABASE_URL)) {
  throw new Error('Only emulator host access or device ADB reverse to local Supabase is allowed');
}
const architectures = process.env.PANTRY_TEST_ARCHITECTURES || 'x86_64';
if (!['x86_64', 'arm64-v8a', 'x86_64,arm64-v8a'].includes(architectures)) throw new Error('Unsupported test APK architectures');
fs.mkdirSync(work, { recursive: true });
// The same folders as the release workspace, including the brand images (KAN-129).
for (const name of APP_FOLDERS) {
  const target = path.resolve(work, name);
  if (!target.startsWith(path.resolve(root, '.verification') + path.sep)) throw new Error('Unsafe generated-source target');
  fs.rmSync(target, { recursive: true, force: true });
  fs.cpSync(path.join(root, name), target, { recursive: true, force: true });
}
// app.json is copied too and rewritten for the test package below.
for (const name of APP_FILES) fs.copyFileSync(path.join(root, name), path.join(work, name));
const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
config.expo.name = 'PantryFlow Tests';
config.expo.scheme = 'pantryflowtest';
config.expo.android.package = 'com.pantryflow.test';
// Local-only HTTP transport, confined to the separate test APK.
config.expo.android.usesCleartextTraffic = true;
fs.writeFileSync(path.join(work, 'app.json'), JSON.stringify(config));
if (!fs.existsSync(path.join(work, 'node_modules'))) fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
// KAN-104: test builds report nothing to Sentry; only PANTRY_SENTRY_VERIFICATION=1 makes the separate
// verification build (DSN from PANTRY_SENTRY_DSN, environment "verification", forced-crash trigger).
const verification = process.env.PANTRY_SENTRY_VERIFICATION === '1';
// Only the verification build reads the upload token (Credential Manager), so its stack traces are readable.
const token = verification ? readWindowsCredential(SENTRY_TOKEN_CREDENTIAL) : '';
const sentryEnv = e2eSentryEnv({ verification, dsn: process.env.PANTRY_SENTRY_DSN, token });
// Inlined EXPO_PUBLIC_ values live in Metro's cache: clear it so a previous build's DSN cannot remain.
fs.rmSync(path.join(require('node:os').tmpdir(), 'metro-cache'), { recursive: true, force: true });
// EXPO_PUBLIC_ACCOUNT_DELETION=1 shows the in-app Delete account entry (KAN-58/KAN-74) in every e2e build; a release build shows it only when built with --deletion-entry=on. The server stays paused unless the runner opens it for the deletion flow.
const env = { ...process.env, ...publicEnv, EXPO_PUBLIC_ACCOUNT_DELETION: '1', EXPO_NO_DOTENV: '1', CI: '1', ...sentryEnv };
execFileSync(process.execPath, [path.join(root, 'node_modules/expo/bin/cli'), 'prebuild', '--platform', 'android', '--no-install'], { cwd: work, env, stdio: 'inherit' });
const linked = JSON.parse(execFileSync(process.execPath, [path.join(root, 'node_modules/expo-modules-autolinking/bin/expo-modules-autolinking'),
  'resolve', '--platform', 'android', '--json'], { cwd: work, env, encoding: 'utf8' }));
if (!linked.modules?.some(module => module.packageName === 'expo-file-system')) {
  throw new Error('Native regression: expo-file-system is absent from Android autolinking; fonts/assets will fail');
}
if (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies['expo-crypto'] &&
    !linked.modules?.some(module => module.packageName === 'expo-crypto')) {
  throw new Error('Native regression: expo-crypto is absent; secure confirmation cannot run');
}
const manifest = path.join(work, 'android/app/src/main/AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');
xml = xml.replace(/\sandroid:usesCleartextTraffic="[^"]*"/g, '').replace('<application ', '<application android:usesCleartextTraffic="true" ');
fs.writeFileSync(manifest, xml);
if (process.platform === 'win32') {
  // Keep generated caches inside the repository, outside the deeper test app.
  applyWindowsNativePaths(path.join(work, 'android'), path.resolve(root, '../.cxx').replaceAll('\\', '/'));
}
// Release JS bundle/lifecycle with a disposable debug-signed test package.
const gradle = process.platform === 'win32' ? path.join(work, 'android/gradlew.bat') : './gradlew';
execFileSync(gradle, [':app:assembleRelease', `-PreactNativeArchitectures=${architectures}`, '--max-workers=2', '--no-daemon'], {
  cwd: path.join(work, 'android'), env, stdio: 'inherit', shell: process.platform === 'win32',
});
// The bundle must match the build kind: no Sentry DSN in a test build, the EU DSN in a verification build.
const bundle = path.join(work, 'android/app/build/generated/assets/react/release/index.android.bundle');
const bundleBytes = fs.readFileSync(bundle);
const hasDsn = bundleHasSentryDsn(bundleBytes);
if (hasDsn !== verification) throw new Error(verification ? 'Verification build: the bundle has no Sentry DSN' : 'Test build: the bundle contains a Sentry DSN');
// The flag is set above, so the bundle must carry exactly the on marker (KAN-59); 'both' or 'absent' means the marker is not readable.
const entryState = deletionEntryState(bundleBytes);
if (entryState !== 'on') throw new Error(`Test build: the bundle's in-app deletion state is ${entryState}, expected on`);
const base = verification ? 'pantryflow-sentry-verification' : 'pantryflow-test';
const apkName = architectures === 'x86_64' ? `${base}.apk` : `${base}-${architectures.replace(',', '-')}.apk`;
fs.copyFileSync(path.join(work, 'android/app/build/outputs/apk/release/app-release.apk'), path.join(root, '.verification', apkName));

} catch (error) {
  try { execFileSync(process.execPath, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), path.join(root, 'scripts/e2e-fixtures.ts'), 'cleanup'], { cwd: root, stdio: 'inherit' }); }
  catch (cleanupError) { console.error('Local fixture cleanup also failed:', cleanupError.message); }
  throw error;
}
