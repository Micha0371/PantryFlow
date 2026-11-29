# KAN-77 preliminary signed build (2026-11-29)

**Purpose:** critical-path step 5. It shows whether the signing and artifact-verification pipeline works on the current baseline. It is **not** the final release candidate.

**Authorization:** the owner gave the GO on 2026-11-29 for one preliminary, internal four-ABI signed AAB from main `a546416`.
- **Within it:** the Sentry source-map and debug-file uploads of the release build, which fall under the authorized Sentry integration.
- **Not authorized:** a Google Play upload, tester distribution, the beta launch, and designating this artifact as the final release candidate.

## Build

**Source:**
- **Commit:** `a54641608304eac2bc992c6d1cc6c0dfa672ac5d`, main after #110. Main CI was green on it, Android included.
- **Checkout:** a clean, detached worktree with its own `npm ci --ignore-scripts` and the Expo Windows patch.
- **`.env`:** the hosted Supabase values from the owner's `.env`, plus the project's EU Sentry DSN, read from Sentry's API. No values were printed.

**Builder:** `node scripts/build-release.cjs` ([runbook](2026-11-27-android-release-build.md)), with `JAVA_HOME` set to Android Studio's `jbr`. Gradle finished `BUILD SUCCESSFUL` in 15 min 52 s.

**Credentials:** the upload-key password and the Sentry token were read from Windows Credential Manager inside the build. Neither appears in the log.

## Artifact

| Field | Value |
|---|---|
| File | `pantryflow-0.1.0-1-a546416.aab`, 68,612,745 bytes, kept locally for KAN-77 and B11 (not in the repository) |
| SHA-256 | `d6474db13cdb4693da0a7c5162a7da51707d2cd67419197e35d4226f7f6816ae` |
| Package and version | `com.householdkit.pantryflow`, versionName 0.1.0, versionCode 1 |
| SDK levels | min 24, target 36 |
| Signer | the owner's upload certificate, SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2` |
| Hosted project | `oiqteedkfwmcertgxqga` |
| ABIs | armeabi-v7a, arm64-v8a, x86, x86_64 |
| Permissions | `INTERNET`, `VIBRATE`, `ACCESS_NETWORK_STATE`, and the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (signature level) |

**Sentry (KAN-104):**
- **Bundle:** contains the project's EU DSN (`bundleHasSentryDsn`).
- **JS source map:** uploaded, debug ID `d8115d29-b0e1-43a6-b8b8-4c4bcd01cc42`.
- **ProGuard (R8) mapping:** uploaded, `b4724410-bdfa-3786-8805-b856e777495f`.
- **Native debug files:** uploaded as well.

## Inspection

**Result at build time: one problem.** `android.permission.ACCESS_NETWORK_STATE` was not reviewed. It comes from the Sentry SDK's Android module (`@sentry/react-native`'s manifest) and gives crash reports the connection type and network events.
- **Owner decision 2026-11-29:** accepted. It is a normal permission, granted at install without a prompt, and B5 discloses the network details.
- **Added to the reviewed list** with a test (coverage matrix REL-CONFIG-07).

**Re-inspection after the change:** `node scripts/build-release.cjs inspect` on the same file (same SHA-256) reports no problems. No rebuild was needed.

**Why CI didn't catch it:** no CI job inspected the real merged release manifest. That check ran only in the local release build, so #109 added the permission unnoticed.
- **Now:** the `release-manifest` CI job runs the inspection for every Android-relevant change (owner decision 2026-11-29, REL-CONFIG-08).
- **Second finding:** since #110, the inspection itself failed on Sentry's upload task. It now runs with uploads off and no token.

**Verification crash trigger:** not shown at the bytecode level. The trigger's code is in the bundle, as designed. It registers only when the build-time flag `EXPO_PUBLIC_SENTRY_VERIFICATION` is `'1'`. The release build sets that flag empty (`releaseSentryEnv`, tested), and Metro inlines it through a literal access (tested). Hermes' compiler can't read the compiled bundle back, so this rests on the build's construction and its tests. The production-artifact check of critical-path step 11 covers the final release candidate.

## Not done

- No upload to Google Play.
- No installation on a tester device.
- No distribution.
- No hosted request beyond the build itself, which makes none.

The final release candidate needs its own build approval once the release baseline is frozen.
