# DIST-01 original antivirus warning (2026-11-30)

**Purpose:** KAN-116 (DIST-01) scope item 1, recovering what exists about the original warning (owner request 2026-11-30). This record is about the **old test APK only**. It says nothing about the distribution artifact, which is qualified separately: [preliminary check](2026-11-29-dist-01-preliminary-scan.md), and later the B11 record on the final release candidate.

## Where the details came from

The coverage matrix (KAN-39/KAN-84 section, commit `f26840b`, 2026-11-18) recorded only that AVG flagged the sideloaded test APK, that the warning was dismissed, and that screenshots stayed in ignored `.verification`.

**Those screenshots are gone.** They were in the worktree `build/s10`, which has since been removed.

**But the agent session that ran the phone check kept a copy.** Its local transcript holds:
- the screenshot as the agent read it;
- the install command and its output.

On 2026-11-30, the screenshot was extracted from the transcript into the ignored `pantry-flow/.verification/dist01-original-warning/2026-11-18T002422Z-t2b-start.png` (SHA-256 `a2546007a14e072cac74d7523affff0094b97140091b6575c0ba2d0dcacb6c02`, 216,064 bytes). No other mention of an AVG warning about an APK was found in the project's session transcripts from 16 to 19 November.

## The warning

| Field | Value |
|---|---|
| When | 2026-11-18, 01:24 local time (00:24 UTC), seconds after the APK below was installed and started |
| Device | Xiaomi 23122PCD1G, Android 16, arm64-v8a (the KAN-39 phone) |
| Antivirus | AVG AntiVirus for Android, version not recorded |
| Notification | "Scan abgeschlossen · Jetzt", with the buttons "Deinstallieren" and "Anzeigen" |
| Text (TalkBack caption on the screenshot) | "Scan abgeschlossen, AVG AntiVirus hat die App PantryFlow Tests als verdächtig erkannt. Wir empfehlen, sie zu deinstallieren." ("Scan complete, AVG AntiVirus detected the app PantryFlow Tests as suspicious. We recommend uninstalling it.") |
| Detection name | **Not recovered.** The notification shows none. It would have been behind "Anzeigen", which wasn't opened |
| Action taken | dismissed (coverage matrix). The session asked the owner to swipe the notification away without tapping either button. The app stayed installed, and the phone checks continued on it |

## The flagged APK

| Field | Value |
|---|---|
| App | "PantryFlow Tests", package `com.pantryflow.test`, the e2e test build (not the release package `com.householdkit.pantryflow`) |
| File | `pantryflow-test-arm64-v8a.apk`, 33,362,072 bytes |
| SHA-256 | `edd34a47284383821cae686ffb709cfd124ebc1999ca4b8fa4d19b32233bdc55`, from the install output |
| Source | commit `ed07f54` ("KAN-39: announce a screen's error after TalkBack speaks the tab"); the worktree was clean at install |
| Build | the project's e2e test build, made locally in `build/s10` |
| Signer | not recorded |
| Still available | **No.** On 2026-11-30, no APK of this size was found in the main checkout's `.verification` and `build` folders, or in the `.verification` folders of the `C:\pf*` worktrees. `build/s10` has been removed |

**Not checked:**
- **Phone:** whether the app is still installed, and whether AVG's history on the phone still lists the detection. Only the owner can look in AVG's app.
- **Earlier APKs:** whether the test APKs installed on the same phone before this one (for example `0c0615c`, the same night) were also flagged. The transcript records no warning for them.

## Not the same event

On 2026-11-12, **AVG on the PC** reported a connection to `client.h-vpn.org` during a local test run. That was investigated at the time, and no link to the project was found: not in the repository, its dependencies, Maestro, the Gradle cache or the DNS cache. That was a PC web-protection alert, not a warning about an APK, and it isn't part of DIST-01.

## What this leaves open

**Item 2: investigating the detection.**
- **Without a detection name or the file**, the old warning can't be analyzed further from the repository side.
- **Options:**
  - the owner opens AVG's scan history on the phone and records the detection name and details;
  - the APK is rebuilt from `ed07f54` for an analysis. The result would be a new file, not the original one.
- **Uploading either to an online scanner needs the owner's approval.**

**This record doesn't show that the warning was harmless.** It also doesn't show that it wasn't. The detection was "suspicious", not a named threat, and that is all the evidence says.
