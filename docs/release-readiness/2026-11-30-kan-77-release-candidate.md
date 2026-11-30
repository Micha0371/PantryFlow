# KAN-77 release candidate 0.1.0 (2) (2026-11-30)

**Purpose:** critical-path step 8, the signed final release candidate for the supervised Android beta. It is built from the commit to be signed off.

**Authorization:** the owner approved the build on 2026-11-30 ("build rc from main"), after the pre-RC reviews and checks:
- an independent review of `a546416..cf655e2`, whose finding (Settings not scrolling) was fixed in #127;
- the owner's approval of the new strings, and the app freeze;
- the phone check LEGAL-PHONE;
- the independent quality assessment and its fixes M-01 and L-04 (#129);
- the independent review of #129 and its follow-up (#131).

**Not authorized:** the Google Play upload, the activation of a test release, and tester invitations. Each needs its own approval.

## Build

**Source:**
- **Commit:** `faba2a7a9812b96dedf247f82b8b4fb6a22f55ca`, main after #131. CI on #131's head (`e801a56`, the same tree) passed every job, including Android and `release-manifest`.
- **Checkout:** a clean, detached worktree, the one used for the preliminary build, moved to `faba2a7`. Its own `node_modules`; the lockfile is unchanged since the preliminary build (blob `a0eb52d`, B6 review 2026-11-30).
- **`.env`:** the hosted Supabase values and the project's EU Sentry DSN. No values were printed.

**Builder:** `node scripts/build-release.cjs` ([runbook](2026-11-27-android-release-build.md)), with `JAVA_HOME` set to Android Studio's `jbr`. Gradle finished `BUILD SUCCESSFUL` in 8 min 20 s.

**Version code:** the builder's preflight accepted code 2, above the ledger's code 1. It then recorded the build in `pantry-flow/release-builds.json` before inspecting it (REL-BUILD-08; the entry is committed with this record).

**Credentials:** the upload-key password and the Sentry token were read from Windows Credential Manager inside the build. Neither appears in the log.

## Artifact

| Field | Value |
|---|---|
| File | `pantryflow-0.1.0-2-faba2a7.aab`, 68,614,371 bytes, kept locally (not in the repository) |
| SHA-256 | `e6c55b3fdeddbe5ac1404f1893fff4cf1a4c380e566e3345714fb9e367efdabd` |
| Package and version | `com.householdkit.pantryflow`, versionName 0.1.0, versionCode 2 |
| SDK levels | min 24, target 36 |
| Signer | the owner's upload certificate, `CN=PantryFlow upload key`, SHA384withRSA, RSA 4096, SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2`; `jarsigner -verify` exits 0 |
| Hosted project | `oiqteedkfwmcertgxqga` |
| ABIs | armeabi-v7a, arm64-v8a, x86, x86_64 |
| Permissions | `INTERNET`, `VIBRATE`, `ACCESS_NETWORK_STATE`, and the app's own `DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (signature level) |

**Sentry (KAN-104):**
- **JS source map:** uploaded for release `com.householdkit.pantryflow@0.1.0+2`, dist 2, debug ID `81bc6c1d-9941-49e8-bc8b-c5d66f73fde4`.
- **ProGuard (R8) mapping:** UUID `b4724410-bdfa-3786-8805-b856e777495f`, the same as the preliminary build's. The Java/Kotlin side is unchanged, so R8 produced the identical mapping, and Sentry reported it as already on the server.
- **Native debug files:** 108 found, all already on the server. The native libraries are unchanged.

## Inspection

**The builder's inspection:** no problems (`"problems": []`):
- the signer;
- the manifest and backup rules, decoded from the AAB itself;
- the release-manifest checks: package, scheme, version, target API 36, backup off, no cleartext or debuggable flag, only reviewed permissions and exported components;
- the bytecode and bundled-source checks: the hosted project, no local addresses, test identities or secret keys.

**Sentry DSN:** the builder's preflight checks the DSN in `.env` (EU ingest of project `pantryflow`). The bundle inside the AAB was checked separately with the project's `bundleHasSentryDsn`: **true**. The string `sentry-verify` is also in the bundle, as expected: the trigger's code ships, but it registers only with the verification flag.

**16 KB memory pages** (critical-path step 8):

| ABI | Libraries | Minimum LOAD alignment |
|---|---|---|
| arm64-v8a | 27 | 0x4000 |
| x86_64 | 27 | 0x4000 |
| armeabi-v7a (32-bit, not required) | 27 | 0x1000 |
| x86 (32-bit, not required) | 27 | 0x1000 |

- **Result:** PASS for both 64-bit ABIs.
- **Method:** NDK 28.2 `llvm-readelf -lW` on every native library extracted from the AAB.
- **Not yet automated:** this check runs by hand; the builder doesn't run it.

**Verification crash trigger:** the same position as for the preliminary build ([record](2026-11-29-kan-77-preliminary-build.md), Inspection). The release build sets `EXPO_PUBLIC_SENTRY_VERIFICATION` empty, so the trigger isn't registered (tested). The bytecode can't be read back to show that directly. Critical-path step 11 verifies crash reporting with a separate verification APK from this commit.

## Not done

- No upload to Google Play, no test-release activation, no distribution.
- No installation of this artifact on a phone yet (step 11, after the upload).
- No hosted request beyond the build itself, which makes none.

The artifact-trust record (B11), with its pre-upload section, is [here](2026-11-30-b11-release-candidate-record.md).
