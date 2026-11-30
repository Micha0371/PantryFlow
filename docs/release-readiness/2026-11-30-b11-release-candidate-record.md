# B11 artifact-trust record: release candidate 0.1.0 (2) (DIST-01, KAN-116)

**Purpose:** the B11 record for the final release candidate. It is one document in two sections (owner decision 2026-11-30):
- **before upload** (critical-path step 9): filled in on 2026-11-30;
- **after install** (critical-path step 11): filled in on 2026-11-30.

**Result: B11 met on 2026-11-30**, with the owner's distribution-trust approval (end of this document).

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
| App-signing certificate | Known only after the upload. With Play App Signing, Google signs the APKs testers receive with its app-signing key. Recorded in the after-install section |
| Builder inspection | No problems (manifest, permissions, backup rules, bundle); EU Sentry DSN in the bundle confirmed separately |
| AVG scan | AVG Antivirus 26.9.11171.0, definitions `26113004`, on-demand scan (`ashQuick.exe`) of the AAB and an unpacked copy (1,366 files, including 108 native libraries and the DEX files). **"Keine Bedrohung gefunden"**: read by the owner in AVG's window on 2026-11-30. AVG didn't write it to a readable log. Its file shield also saw all 1,366 files being written; all remained, and nothing was quarantined |
| Online scanners | None used. Uploading the artifact to one needs the owner's approval |

## After install (2026-11-30)

**Upload and install:**
- **Upload:** the owner uploaded the release candidate to Google Play internal testing on 2026-11-30, with Play App Signing and a Google-generated app-signing key. The owner had opened the release on 2026-11-27 without uploading.
- **Install:** from Play on the owner's phone (POCO X6, Android 16, AVG installed), at 2026-11-30 18:01:12 (`firstInstallTime`).
- **Method:** the facts below were read over `adb` (`dumpsys package`) and from the installed `base.apk`, pulled from the phone, with `apksigner` (build-tools 37.0.0).

| Check | Result |
|---|---|
| Installed version | `com.householdkit.pantryflow` 0.1.0, version code 2. Installer `com.android.vending` (Google Play). Four split APKs: base, arm64_v8a, de, xxhdpi |
| Signature used on this phone | APK Signature Scheme v2 and v3.0, one signer: `CN=Android, OU=Android, O=Google Inc.`, RSA 4096, certificate SHA-256 `E6:85:29:EF:DD:1B:48:94:3F:71:73:6B:2B:97:50:01:78:0B:C9:0F:58:EF:AD:A0:FE:3B:EE:39:F8:13:42:9A`. `apksigner verify` exits 0 for SDK 24–31 and for SDK 32–36 |
| Source stamp | Google Play's source stamp, certificate SHA-256 `3257d599a49d2c961a471ca9843f59d341a405884583fc087df4237b733bbd6d`, verified: Play delivered this APK |
| Play Console (App integrity → App signing) | **Current app signing key**, labeled "Quantum-ready (beta)":<br>- classical key `20:18:52:2D:87:64:00:18:BF:1E:9A:15:D2:9C:A5:76:69:91:11:A4:34:F9:D4:23:5B:04:ED:1F:DD:C2:EA:D8`;<br>- post-quantum key `F2:20:9B:E9:00:4A:1B:81:57:03:DE:D4:86:9E:E2:7D:30:CF:C8:4C:65:D6:8B:45:B3:20:29:5A:2E:99:58:97`.<br>**Previous app signing key** (first used 27 Nov 2026 11:12): `E6:85:29:…:42:9A`, the certificate on the phone.<br>Source: the owner's copy of all fingerprints and a screenshot, 2026-11-30 |
| How the keys fit | Android up to 16 uses the v3.0 signer, which carries the previous key. The installed APK also has a third signing block (ID `0x70e1c89f`, 24,737 bytes), the v3.2 hybrid signer for SDK 37 and later; `apksigner` reports it for that range. It contains the certificates of both current keys: their SHA-256 values were computed from the DER certificates in the block. JDK 21 has no ML-DSA, so that block's signature wasn't verified here; Android 16 doesn't use it |
| Upload key | Not on the installed APK, as expected with Play App Signing. Play Console's upload key certificate (owner's copy, 2026-11-30) is SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2`, identical to the release candidate's signer (before-upload section) |
| Play Protect and AVG | No warning at install or on first start (owner, 2026-11-30). The app opened to the login screen |

**Owner's distribution-trust approval:** given on 2026-11-30 ("b11 approved"), after this section's facts. **B11 is met.** Inviting testers still needs its own approval (critical-path step 12).
