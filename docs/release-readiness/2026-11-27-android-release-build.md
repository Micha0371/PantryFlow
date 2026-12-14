# Android release build (KAN-77 step 3)

How the signed Android App Bundle (AAB) for Google Play is built and checked. Written for the owner and for whoever runs the build. The builder is `pantry-flow/scripts/build-release.cjs`; its checks are tested in `pantry-flow/tests/build-release.test.cjs`.

Building an artifact does not authorize uploading or distributing it. The Play upload (KAN-77 step 4) and any tester distribution need the owner's separate approval; the distribution-trust decision is KAN-116 (B11).

## Prerequisites

- **A clean checkout of the commit to release**, normally `main` after merge. The builder refuses uncommitted changes, so the artifact maps to one commit. On Windows use a short checkout path (for example `C:/pfr5`) with its own `node_modules`: deeply nested worktrees can exceed native Ninja path limits even with the CMake staging adjustments.
- **`pantry-flow/.env`** in the build checkout, with the hosted project's `EXPO_PUBLIC_SUPABASE_URL`, its publishable or anon key and `EXPO_PUBLIC_SENTRY_DSN`. The file is git-ignored, so a fresh checkout has none: the owner places it there before the build. The builder's environment pre-check runs before any build step and before a version code is used. It refuses another URL, a missing key, a secret key or a non-anon token, and a DSN that is not for project `pantryflow` on the EU ingest, without printing the key. On 2026-12-14 two attempts stopped at this pre-check and used no code.
- **The upload key**, created by the owner on 2026-11-27:
  - keystore `%USERPROFILE%\.pantryflow-keys\pantryflow-upload.p12` (PKCS12, alias `upload`), outside the repository, with an offline backup;
  - its password in Windows Credential Manager as `OWN/PANTRYFLOW_UPLOAD_KEY`;
  - certificate SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2`.
- **The Sentry upload token** (KAN-104): an organization token (`sntrys_`, scope: upload source maps and create releases) in Windows Credential Manager as `OWN/PANTRYFLOW_SENTRY_AUTH_TOKEN`. The builder refuses any other token type. It reads the token after generating the project, so a missing or wrong token stops the build before Gradle starts.
- **Java** from Android Studio: `JAVA_HOME` set to its `jbr` folder (Java 17) in the shell that runs the build. Without it Gradle uses the `java` on `PATH`; with Java 8 there it stops at start ("Gradle requires JVM 17 or later") before an AAB exists, so no version code is used (seen 2026-12-14).
- **A new version code** in `app.json` (`expo.android.versionCode`), higher than every code in `pantry-flow/release-builds.json`. **Every AAB build gets its own version code** (owner rule, 2026-11-30); Google Play also needs each upload's code to be higher than the last. Trials count as builds.

The password is read from Credential Manager into memory and given to Gradle only through the environment. It is never printed, logged, written to a file or passed as a command argument. The Sentry token is handled the same way. **A release build uploads the JS source maps and the R8 mapping to Sentry**: this is an outward action that is not undone, so each AAB go names it.

## Run

From `pantry-flow/`:

```text
node scripts/build-release.cjs --deletion-entry=on|off
```

`--deletion-entry` is mandatory (a call without it prints the usage and exits 2). `on` builds the app with the in-app account deletion entry (`EXPO_PUBLIC_ACCOUNT_DELETION=1`): the Settings entry and the client deletion service (`lib/auth.tsx`, `enabled: accountDeletionEntryEnabled`) are both on. `off` builds it with both off. The inspection reads the choice back from the bundle and fails if the bundle differs, or if it cannot tell (`both` or `absent`); the code is used up either way. The record gains `accountDeletionEntry`.

The builder strips inherited `EXPO_PUBLIC_*` values only (`prepareReleaseProject` in `release-config.cjs`). Before a build, check that `EXPO_UNSTABLE_TREE_SHAKING`, `EXPO_UNSTABLE_METRO_OPTIMIZE_GRAPH` and `EXPO_NO_CLIENT_ENV_VARS` are unset. Check the build shell's process, user and machine scopes, and read the names only. `.env` cannot set them: the builder runs Expo with `EXPO_NO_DOTENV=1` in a workspace without `.env`, and it reads only `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` and `EXPO_PUBLIC_SENTRY_DSN` from `.env` itself. With tree shaking and graph optimization together the marker can be dropped (`absent`); `EXPO_NO_CLIENT_ENV_VARS` stops inlining (`both`). Either result fails the inspection and uses up the code.

The builder:
1. Checks the clean tree, the `.env` values, the keystore and the release configuration (`app.json`, app source), and that the version code is higher than every code in `release-builds.json`.
2. Generates the production Android project in the ignored `.verification/release-app` and switches release signing to the upload key. Debug builds keep the debug key.
3. Builds the App Bundle with Gradle (`:app:bundleRelease`) for the four standard ABIs.
4. Copies it to `.verification/release/pantryflow-<version>-<versionCode>-<commit>.aab`, **adds the build to `release-builds.json`** (version code, version, commit, SHA-256, file name, time; trials marked), and then inspects that exact file. The code is used up even if the inspection fails. The ledger change leaves the checkout dirty, so the next build can start only after it is committed (with the next version code).
5. Writes a record next to it (`.json`, also printed): SHA-256, size, source commit, package, version, SDK levels, signer, permissions, ABIs and any problems. It exits non-zero on any problem.

A full build takes long on this machine; close memory-hungry applications first.

**Re-inspecting an existing AAB**, read-only (it builds and signs nothing): `node scripts/build-release.cjs inspect <file.aab> [--deletion-entry=on|off]` runs the artifact checks below (all but the source map) and prints the SHA-256, the bundle's `accountDeletionEntry` state and any problems (without `--deletion-entry` the state is reported and is no problem; an AAB built before the marker reads `absent`).

## What the inspection checks

| Check | Source | Rule |
|---|---|---|
| Signer | The AAB | Every signer certificate is the upload key above (`keytool -printcert -jarfile`) |
| Manifest | The AAB's own `base/manifest/AndroidManifest.xml`, decoded from aapt2's protobuf format | The step 1 release-manifest checks: production package and scheme, version, target API 36, backup off with the data extraction rules, no cleartext, network security config or debuggable flag, only reviewed permissions and exported components |
| Backup rules | The AAB's own `base/res/xml/data_extraction_rules.xml`, decoded the same way | Every storage domain excluded from cloud backup and device transfer, nothing included |
| JS bundle (Hermes bytecode) | The AAB's own `base/assets/index.android.bundle` | Points at the hosted project; no emulator address, local Supabase port, test fixture account, test package or scheme; every embedded token has the `anon` role; carries exactly one in-app deletion marker (`pf-build-deletion-entry-on` or `-off`) and it matches `--deletion-entry` (`both` or `absent` is a problem; `inspect` without the option reports the state only) |
| Bundled sources | Metro's source map of the same Gradle run (the AAB carries no source map) | No bundled file contains a local address, a `sb_secret_` prefix, a `service_role` reference, a local port, a fixture account or the test package or scheme, outside the reviewed library expressions. App source is never exempt |

**Why the source map:** Hermes stores strings back to back and may overlap them, so a raw scan of the bytecode cannot tell supabase-js's `"sb_secret_"` prefix check from a real key. The source map lists every bundled file with its source, where string boundaries exist. It comes from the build folder, not the artifact; it is the map of the Gradle run that produced the artifact's bundle. A secret could otherwise only enter through the inlined `EXPO_PUBLIC_` values, which are checked before the build (the Supabase URL and key; the Sentry DSN and the deletion flag are not secrets).

**Reviewed library expressions** (supabase-js 2.119.0), each pinned to its exact text and number of occurrences:

| File below `node_modules` | Expression | Occurrences |
|---|---|---|
| `@supabase/supabase-js/dist/index.cjs` | `key.startsWith("sb_secret_")` (recognises the key format) | 1 |
| | `` `sb_secret_…` `` (doc comment) | 1 |
| | `targets.push("localhost", "127.0.0.1", "[::1]")` (default trace targets) | 1 |
| `@supabase/functions-js/dist/main/FunctionsClient.js` | `` `sb_secret_…` `` (doc comment) | 1 |
| `@supabase/auth-js/dist/main/GoTrueAdminApi.js` | ``Never expose your `service_role` key in the browser.`` | 16 |
| | ``Requires a `service_role` key.`` | 1 |
| `@supabase/storage-js/dist/index.cjs` | ``**Requires the `service_role` key.**`` | 2 |
| | `` `service_role` JWT `` | 2 |

Only those occurrences are exempt: the forbidden strings must not occur anywhere else in these files. A library update that adds an occurrence, or changes a count, fails the build until it is reviewed and the list updated. A test also checks the installed files against the list.

## Trial builds

`PANTRYFLOW_RELEASE_ARCHITECTURES=arm64-v8a` builds one ABI, much faster. The artifact is named `…-trial-arm64-v8a.aab` and its record says "trial, not for upload". Trials check the builder itself; only a full build of a merged commit is uploaded.

## Side-loading a built AAB onto a test phone

For a device check before any Play upload (used for the 0.1.4 (6) paused-server check, 2026-12-14). The owner runs it in their own terminal, because it signs with the upload key. `bundletool` is a jar run with the `jbr` Java:

```text
bundletool build-apks --bundle=<file.aab> --output=<file.apks> --connected-device --device-id <serial> --ks=<upload keystore> --ks-key-alias=upload
bundletool install-apks --apks=<file.apks> --device-id <serial>
```

The serial comes from `adb devices`; give no password argument (bundletool prompts for it). If the Play copy is installed, the install is refused with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`: Play installs builds signed with the app signing key, the side-load is signed with the upload key. This is expected. Uninstall the Play copy first (the app's local data on the phone, such as the session, is lost), and later uninstall the side-load before reinstalling from Play. A side-load is a device check, not a distribution.

## Reproducibility

Two trial builds of the same app source in the same folder produced the same SHA-256 (2026-11-27). Changing the native build cache folder changed it, so a rebuild matches only from the same paths. The record's source commit and SHA-256 identify the uploaded artifact.

## If the upload key is lost or exposed

Play App Signing holds the app signing key; the upload key only authenticates uploads. A lost or exposed upload key is reset through Play Console support, which takes days. Rotate it, record the new certificate fingerprint in the builder and in this document, and never reuse the old password.
