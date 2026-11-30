# B11 artifact-trust record: release candidate 0.1.0 (2) (DIST-01, KAN-116)

**Purpose:** the B11 record for the final release candidate. It is one document in two sections (owner decision 2026-11-30):
- **before upload** (critical-path step 9): filled in on 2026-11-30;
- **after install** (critical-path step 11): filled in once the release candidate is installed on the phone from Google Play.

**Context:**
- **Distribution channel:** Google Play internal testing (owner decision 2026-11-30).
- **The earlier AVG warning:** it concerned the self-built test app `com.pantryflow.test`, and is recorded and closed by the owner's decision ([original-warning record](2026-11-30-dist-01-original-warning.md)).
- **The preliminary build's check:** [here](2026-11-29-dist-01-preliminary-scan.md).
- **No proof about the old APK:** qualifying this artifact proves nothing about the old test APK.

## Before upload (2026-11-30)

| Check | Result |
|---|---|
| Artifact | `pantryflow-0.1.0-2-faba2a7.aab`, 68,614,371 bytes ([release-candidate record](2026-11-30-kan-77-release-candidate.md)) |
| Source commit | `faba2a7a9812b96dedf247f82b8b4fb6a22f55ca` (main after #131); built from a clean checkout; recorded in `pantry-flow/release-builds.json` as version code 2 |
| SHA-256 | `e6c55b3fdeddbe5ac1404f1893fff4cf1a4c380e566e3345714fb9e367efdabd`, recomputed with `Get-FileHash`; matches the builder's record |
| Upload signature | `jarsigner -verify` exits 0. Signer `CN=PantryFlow upload key`, SHA384withRSA, RSA 4096, SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2`. `-strict` gives the same notes as for the preliminary build: self-signed, no timestamp, POSIX attributes, and the JarInputStream message on all 1,366 entries ([explained there](2026-11-29-dist-01-preliminary-scan.md)) |
| App-signing certificate | **Not known yet.** With Play App Signing, Google signs the APKs testers receive with its app-signing key. That certificate's SHA-256 is recorded after the upload, from Play Console (App integrity) |
| Builder inspection | No problems (manifest, permissions, backup rules, bundle); EU Sentry DSN in the bundle confirmed separately |
| AVG scan | AVG Antivirus 26.9.11171.0, definitions `26113004`, on-demand scan (`ashQuick.exe`) of the AAB and an unpacked copy (1,366 files, including 108 native libraries and the DEX files). **"Keine Bedrohung gefunden"**: read by the owner in AVG's window on 2026-11-30. AVG didn't write it to a readable log. Its file shield also saw all 1,366 files being written; all remained, and nothing was quarantined |
| Online scanners | None used. Uploading the artifact to one needs the owner's approval |

## After install (critical-path step 11, pending)

To be recorded once the release candidate is installed from Google Play on the owner's phone (POCO X6, Android 16, AVG installed):
- the artifact Play delivered: the installed version (0.1.0, code 2) and the app-signing certificate's SHA-256 from Play Console;
- whether Google Play Protect or AVG shows any warning at install or on first start, with the full warning, the detection name and a screenshot (testing guide, KAN-116 item 4). A warning on the release app blocks B11 until it has a disposition. The release app `com.householdkit.pantryflow` must not be trusted in AVG beforehand (KAN-116 item 2 decision);
- the owner's distribution-trust confirmation for the beta.

**B11 stays open** until the after-install section is complete.
