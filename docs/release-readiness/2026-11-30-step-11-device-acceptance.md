# Step 11: device acceptance of release candidate 0.1.0 (2) (2026-11-30)

**Purpose:** critical-path step 11 of the [beta entry checklist](2026-11-21-beta-entry-checklist.md) on the release candidate installed from Google Play. It covers four parts:
- the hosted smoke test with sign-up confirmation (B10);
- the B3 re-registration rehearsal;
- the OD-B7 flow-state observation (B4 item b);
- the crash-reporting verification with a verification APK from the release-candidate commit (B2, KAN-104).

**Authorization (owner, 2026-11-30):**
- the session itself ("test please");
- read-only hosted queries on the test accounts, and the B3 rehearsal with the owner's dashboard deletion (approval of 2a and 2b);
- deleting the re-registered test account afterwards (2c: "delete");
- **OD-B7 disposition (a)**, 2026-12-01: see [section 3](#3-od-b7-flow-state-observation).

**Not done:**
- no hosted write by the agent;
- no change to hosted settings;
- no tester invitations.

**Times:** in UTC. The owner reported dashboard times in CET (UTC+1); they are converted here.

**Setting:**

| Item | Value |
|---|---|
| Artifact under test | `com.householdkit.pantryflow` 0.1.0, version code 2, installed from Google Play internal testing ([B11 record](2026-11-30-b11-release-candidate-record.md)) |
| Phone | Owner's POCO X6 (23122PCD1G), Android 16, AVG installed |
| Hosted project | `oiqteedkfwmcertgxqga` |
| Read-only queries | [`step-11/readback.sql`](step-11/readback.sql) (one account: counts, UUIDs and timestamps) and [`step-11/flowstate-ages.sql`](step-11/flowstate-ages.sql) (aggregates). Run with Supabase CLI 3.2.0: `db query --remote=oiqteedkfwmcertgxqga --read-only` from an isolated workdir with the config and migrations of `faba2a7` ([hosted CLI 3 guide](../testing/hosted-cli3.md)). The CLI's read-only mode accepts only a single `SELECT` or `WITH`, so the queries carry no transaction wrapper |
| Never read or kept | Auth codes, code challenges, provider tokens, passwords, email addresses, item names. The test address is the owner's own and isn't recorded here |

## 1. Hosted smoke test (B10)

| Time (UTC) | Step | Result |
|---|---|---|
| between 17:01 and 17:56 (the app process's lifetime in the phone's log) | First registration attempt in the Play app | "Der Server ist nicht erreichbar" almost at once. The Auth-log excerpt the owner sent starts at 23:01:52 and shows no earlier request, so the attempt most likely never reached the server. At 17:44 the PC on the same network also failed to resolve `sentry.io`. A transient local network or DNS fault is likely, but not proven. The app's message is the intended one for a request without an answer (`err_auth_connection`, KAN-122). Not reproduced |
| 23:01:52 | Registration, retried after about 5 hours | `POST /signup` 200. Account `b83a0df6-…` created at 23:01:50; the confirmation email arrived |
| 23:02:48 | Confirmation link | `GET /verify` 303: the email is confirmed. The owner opened this link **on the laptop**, whose browser can't open `pantryflow://`, so the browser stayed blank. This is expected: the app's link works only on the phone |
| 23:04:13 | Sign-in in the app | `POST /token` 200, signed in |
| before 23:17 | Data | One pantry item added, one shopping item added (the read shows 1 pantry item and 2 shopping rows) |
| 23:38:35 | Re-registration (section 2), link opened **on the phone** | The app opened from the link and signed in directly to the pantry list. The flow-state row is gone (0 at 23:42:45), so the app redeemed the confirmation code |

**Checked:**
- **Deep-link target:** on the phone, `pantryflow://auth/callback` resolves to `com.householdkit.pantryflow/.MainActivity` (VIEW, BROWSABLE).
- **Redirect list:** hosted Auth's redirect URLs contain `pantryflow://auth/callback` and `pantryflowtest://auth/callback` (owner's screenshot).

**Result:** sign-up, confirmation from the phone, sign-in and data entry work against hosted with the Play-delivered artifact. **The smoke test passed.**

## 2. B3 re-registration rehearsal (option A)

The [interim runbook](2026-11-21-interim-reset-deletion-runbook.md) steps, on the app-created account `b83a0df6-…` (household `0f9a7164-…`):

| Time (UTC) | Step | By | Result |
|---|---|---|---|
| before 23:18 | Requester verification: request from the test address to the support contact, reply to the registered address, confirming reply | Owner | Done |
| 23:17:22 | Read before (member check) | Agent | Household members **1**; user, identity, session, refresh token, profile, household, membership 1 each; pantry items 1, shopping items 2; flow states 1 |
| 23:18 | **Delete user** in the dashboard | Owner | — |
| 23:19:25 | Read after | Agent | **0** for user, identities, sessions, refresh tokens, one-time tokens, MFA factors, profile, household, memberships, pantry and shopping items. Flow states **1** (section 3) |
| after 23:19 | Closing confirmation to the registered address | Owner | English text, runbook step 4 content (below) |
| 23:38:35 | **Re-registration with the same address** in the Play app; confirmation link opened on the phone | Owner | New account `08e02754-…`, email confirmed, signed in directly to the pantry list |
| 23:42:45 | Read of the new account | Agent | User, identity, session, refresh token, profile 1 each; new household `44a25745-…` with 1 member; **0 pantry and 0 shopping items** (the old data did not return); flow states 0 |

**Closing confirmation (English, chosen by the owner):**

> as requested, we have deleted your PantryFlow account. This removed your account, your profile, your household, your pantry items and your shopping list. They cannot be restored, because the beta keeps no backups. Some technical records remain for a time, such as sign-in records and records of the emails sent. We keep this support correspondence. You can register again at any time with the same address.

**Result:** the interim reset path (delete, then re-register with the same address) works end to end on hosted with the beta artifact. **The rehearsal passed.**

## 3. OD-B7: flow-state observation

**Observed:**
- **Redeemed code:** when the app redeems the confirmation code (link opened on the phone), hosted Auth removes the flow-state row at once (`08e02754-…`: 0 rows, 4 minutes after the sign-up).
- **Code never redeemed:** the row stays (link opened elsewhere, or never clicked). `b83a0df6-…`'s row (created 23:01:50, code issued 23:02:48) remained after the account was deleted, still carrying the deleted user's UUID.

**Age profile of all flow-state rows** (aggregates, 23:43:00):

| Total | Oldest | Older than 7 days | Code issued, not redeemed | Belonging to deleted accounts | Methods |
|---|---|---|---|---|---|
| 8 | 2026-11-09 10:04:53 (21 days) | 7 | 6 | 8 of 8 | `email/signup` only |

**What a row holds:**
- the user's UUID, timestamps, the method and provider;
- the code fields, which were not read;
- no email address.

**Conclusion:** hosted Auth doesn't remove unredeemed rows within at least 21 days, and an account deletion doesn't remove them either.

**Owner disposition 2026-12-01, option (a), "for now":**
- **For the supervised beta:** the observed retention is accepted and documented: unredeemed flow-state rows persist after deletion, for an unknown period.
- **Not the final disposition:** the decision of 2026-11-26 still stands, "indefinite retention is not accepted as the final disposition".
- **Follow-ups:**
  - the privacy notice (B5) mentions these records;
  - the permanent handling (a reviewed deletion step, an automatic cleanup, or Supabase's answer) is decided with KAN-43 (account deletion).
- **Not chosen:** option (b), a reviewed hosted deletion step per account deletion.

## 4. Crash-reporting verification (KAN-104, B2)

| Item | Value |
|---|---|
| Source commit | `faba2a7a9812b96dedf247f82b8b4fb6a22f55ca`, the release-candidate commit, detached and clean |
| Build | `PANTRY_SENTRY_VERIFICATION=1 PANTRY_TEST_ARCHITECTURES=arm64-v8a node scripts/build-e2e.cjs`: the verification build kind, package `com.pantryflow.test`, against the local test stack. The EU DSN came from `.env`, the upload token from Credential Manager; neither value appears in the log |
| First attempt | Failed after 4 min 20 s at the source-map upload: `Could not resolve host: sentry.io`, the same network fault as in section 1. It resolved again minutes later, and the rebuild succeeded |
| APK | `pantryflow-sentry-verification-arm64-v8a.apk`, 36,556,441 bytes, SHA-256 `a1b1852a597650ae2529229d2aa15442b26b77c27a048007075a754e113be906`. **Not a distributable beta artifact** |
| Uploads | JS source map, debug ID `aecae006-a7d2-4f05-8b9d-95c57af39308`; ProGuard mapping; 11 native debug files missing on the server (75 found) |
| Install | `adb install` on the owner's phone, 0.1.0 (2), 17:58 UTC; uninstalled after the session |

**Events:** the triggers were the deep links `pantryflowtest://sentry-verify/js` and `/native`; each crashed the app, and the app was then restarted.

| Event | Issue | Received (UTC) | Release / dist / environment | Stack trace |
|---|---|---|---|---|
| JS error, fatal, `onerror` | **PANTRYFLOW-3** (event `22aed50d…`) | 17:58:42 | `com.pantryflow.test@0.1.0+2` / 2 / `verification` | Resolved to `lib/crash-verification.ts` line 21, with its source line |
| Native crash, `RuntimeException: TEST - Sentry Client Crash` | **PANTRYFLOW-2** (event `e5fe8e15…`) | 17:59:13 | same | Deobfuscated with real line numbers (`RNSentryModuleImpl.java:258`, `RNSentryModule.java:47`) |

**Privacy check of both events** (read with the Sentry CLI, read-only):
- **`user`:** empty (no ID, email, username, IP address or location).
- **`contexts.device`:** has no `id`.
- **Absent:** a request entry, `extra`, JWTs and Supabase keys.
- **Email-like strings:** the only match is the release name.
- **Breadcrumbs:** technical only: app lifecycle; for the native crash also battery, network type and activity lifecycle.
- **Processing errors:** none.

The result matches CRASH-PHONE of 2026-11-29.

**The release AAB itself** was checked in the [release-candidate record](2026-11-30-kan-77-release-candidate.md):
- the bundle contains the EU DSN;
- the release build sets `EXPO_PUBLIC_SENTRY_VERIFICATION` empty, so it registers no trigger;
- no forced crash was made from the production build.

**Result:** the crash-reporting verification on the release-candidate commit **passed**.

## 5. Cleanup

- **Test account `08e02754-…`:** deleted by the owner at 23:44. The read at 23:45:11 shows 0 everywhere, including flow states.
- **Remaining:** the flow-state row of `b83a0df6-…` (section 3, accepted).
- **Phone:** "PantryFlow Tests" uninstalled.
- **Local:** the test stack stopped and its fixtures removed.
- **Kept outside the repository:** the query outputs (JSON with counts, UUIDs and timestamps), in the session's scratch folder.

## Result

| Line | Evidence from this session |
|---|---|
| B10 | Hosted smoke test with sign-up confirmation on the Play-delivered release candidate: passed |
| B3 | Re-registration rehearsal: passed. The interim path is now rehearsed in full: deletion (2026-11-21, 2026-11-26 and today) and re-registration (today) |
| B4 item b | Flow-state observation done; owner disposition (a) for the beta. Items a (legal review) and c (Resend terms in B5) remain |
| B2 | Crash-reporting verification on the release-candidate commit: passed. The B5 disclosure remains |
