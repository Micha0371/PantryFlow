# DIST-01 preliminary artifact check (2026-11-29)

**Purpose:** a head start on KAN-116 (DIST-01) scope item 3, qualifying the distribution artifact. It checks the signature, SHA-256, source and an antivirus scan of the [preliminary KAN-77 build](2026-11-29-kan-77-preliminary-build.md).

**It is not the B11 record.** That record must be made on the final release candidate (critical-path step 9). DIST-01 items 1, 2 and 4 are not covered here:
1. recovering the original phone warning;
2. investigating that detection;
4. replacing the "dismiss it" guidance.

## Artifact

`pantryflow-0.1.0-1-a546416.aab`, kept locally (not in the repository).

| Check | Result |
|---|---|
| SHA-256 | `d6474db13cdb4693da0a7c5162a7da51707d2cd67419197e35d4226f7f6816ae`, 68,612,745 bytes. Recomputed with `Get-FileHash`; it matches the build record |
| Signature | `jarsigner -verify` (Android Studio `jbr`) exits 0 |
| Signer | `CN=PantryFlow upload key`, SHA384withRSA, RSA 4096, SHA-256 `72:D9:1C:AC:86:55:2C:C8:28:4B:0A:8E:DC:4A:24:B2:50:08:69:DD:56:FC:C9:28:D8:AC:62:F9:FB:76:84:A2`. This matches the build record |
| Source | the build record names commit `a54641608304eac2bc992c6d1cc6c0dfa672ac5d`, main after #110, built from a clean detached worktree |

**What `jarsigner -verify -strict` reports:** "verified, with signer errors", exit 4. Each item is expected for an Android upload key:
- **Errors:** the certificate is self-signed, so Java finds no trusted certification path (PKIX). An upload key has no certificate authority; Google Play identifies it by its fingerprint.
- **No timestamp:** the signature has none. The certificate is valid until 2054-04-14 at the earliest.
- **POSIX attributes:** file permission and symlink attributes are not covered by the signature.
- **"Signed in JarFile but not signed in JarInputStream":** printed for all 1,366 entries. The stream reader only recognizes signatures when the manifest comes first in the archive. In this bundle, `META-INF/MANIFEST.MF` is entry 1,365 of 1,366. The plain verification checks every entry against the signature and passes.

## Antivirus scan

| Field | Value |
|---|---|
| Scanner | AVG Antivirus 26.9.11171.0, definitions `26112906`. AVG is the active antivirus on the build PC; Windows Defender is off because AVG replaced it |
| Scanned | the AAB itself, plus a copy unpacked into a scratch folder: 1,366 files, including 108 native libraries and the DEX files. The unpacked copy means the result doesn't depend on AVG's archive depth |
| Method | AVG's on-demand scan of selected items (`ashQuick.exe`), started on 2026-11-29 at about 23:07 local time |
| Result | **No threats found.** The owner read this in AVG's window; AVG did not write it to a readable log |

**What didn't work:**
- **AVG's command-line scanner:** `ashCmd.exe` crashes (exit `0xE06D7363`) when started without administrator rights. The session couldn't elevate.
- **Settings:** no AVG setting was changed, and protection stayed on.
- **Side effect:** AVG saved a crash dump of the failed scanner. It was not sent to AVG.

**Online scanners:** none were used. Uploading the artifact to one needs the owner's approval (DIST-01 item 2).

## What this doesn't show

- **The phone:** the original warning came from AVG on the owner's phone, about the sideloaded test APK `com.pantryflow.test`. Whether the release build triggers it can only be seen when it is installed on the phone (critical-path step 11). The phone also receives an APK generated from the bundle, not the bundle itself.
- **Reproducibility:** whether a second build from the same commit gives the same content was not checked. It needs a second build and its approval.
- **Validity for the release candidate:** the release candidate is a different artifact. Its SHA-256, signature, source and scan must be recorded again for B11.
