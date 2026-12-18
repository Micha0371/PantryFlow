# KAN-56 hosted recovery on a real phone (package H3), 2026-12-16 and 2026-12-18

KAN-56 (Verify real recovery delivery, deep links and authentication regressions). Plan: [2026-12-16 H3 plan](../planning/2026-12-16-package-h3-plan.md); run sheet: [phone checklist](2026-12-16-kan-56-phone-checklist.md). Run by the controller with the owner; no subagent touched the phone or hosted.

## Result

All KAN-56 Android criteria passed on hosted with the Play build:
- a delivered recovery link works from a warm start (S2) and from a force-stopped start (S3); the new password signs in, and in S2 the old one was refused;
- used (S4), malformed (S6), superseded (S5) and expired (S9) links show the "expired or already used" text and create no session;
- resend inside the cooldown and a restart inside it send nothing (S5); a kill after the exchange brings the reset screen back (S7);
- sign-up confirmation works (S1); a link opened while signed in is blocked without touching the session (S8);
- cleanup by in-app deletion left 0 rows for the account (Cleanup).

Not covered: iOS (KAN-47, deferred); the app changes merged after the tested build (see "Build"); native Sentry payloads (R14, see the release-path review).

## Build, backend and times

- **Build:** PantryFlow 0.1.4 (6) from Play internal testing, built from `dffbce3`, package `com.householdkit.pantryflow`; `dumpsys package` on 2026-12-18: versionCode 6, versionName 0.1.4, installed 2026-12-15 03:28 (unchanged between the two session days). Owner's POCO X6 (Android 16). Phone language German.
- **Not in this build** (`git log dffbce3..a5ec37a -- pantry-flow/lib pantry-flow/app`): KAN-277 refactor of the deletion and recovery paths (`57b8089`, `b0ff287`), KAN-207 email carried between reset and sign-in (`23e79a9`, `6f0a19a`, `e5a9c90`), KAN-300 Enter submits (`251bad2`), KAN-217 Sign Out confirmation (`2f7fc47`), and the non-auth KAN-294 and KAN-214. Owner decision D6: qualify 0.1.4 (6) as it is; the next release check repeats S2 and S4 on its build.
- **Backend:** hosted `oiqteedkfwmcertgxqga`, Auth 2.199.0.
- **Times** are local (CET, UTC+1). Server times come from the hosted Auth log (owner screenshots) and from `auth.flow_state` and `auth.sessions` timestamps; email arrival times are the owner's minute readings on the phone.
- **Session days:** S1 to S7 on 2026-12-16 02:20-02:45; a pause (owner, network); S5, S9, S6, S10 and the cleanup on 2026-12-18 13:30-13:58. The disposable account existed throughout, signed out or signed in as noted.

## Hosted settings read (owner screenshots, 2026-12-16 ~02:20)

| Setting | Value |
|---|---|
| Site URL | `https://householdkit.app/pantryflow` |
| Redirect URLs | `pantryflow://auth/callback`, `pantryflowtest://auth/callback`, `pantryflow://auth/reset` (3). The reset entry was already present: the owner added it at an earlier agent's request some days before; the date was not recorded. No hosted change was made in this package (plan Task 3 not needed). |
| Templates | Reset password ("Reset Your Password") and Confirm signup ("Confirm Your Signup"): defaults, link `{{ .ConfirmationURL }}` |
| Rate limits | Emails 30/h; token verifications 30 per 5 min per IP; sign-ups and sign-ins 30 per 5 min per IP; minimum interval per user 60 s |
| Email | Custom SMTP on (Resend), sender name PantryFlow, sender domain `auth.householdkit.app` |
| Email provider | Magic links and email OTP off; email OTP expiry 3600 s |
| Versions | Auth 2.199.0, PostgREST 14.18, Postgres 17.11.0.003 |

## Release-path review before the session (plan Task 4a, D7)

One independent read-only review on opus of `dffbce3` (redirect scheme, deep-link routing, crash and breadcrumb scrubbing, hosted-vs-local error mapping), 2026-12-16 ~02:15. No Critical or Important finding. Two Minor, hosted-only items, both carried as known behaviour, no ticket:
- **M1:** `/auth/v1/recover` is aborted after 15 s (`lib/auth-timeout.ts`); a non-429 error returns "couldn't send" with no cooldown, and auth-js removes the stored verifier on any error. If hosted mail sending took longer than 15 s, the email could still arrive with a dead link. Not observed: every request in this session answered and showed "sent" (S5 and S9 confirmed in the Auth log).
- **M2:** the spec's NeutralSent residual (a hosted per-user interval over 60 s). Hosted reads 60 s, equal to the app's cooldown; requests in this session were at least 65 s apart.
- Not verifiable from code: native Sentry Android breadcrumbs and crash payloads (they bypass `beforeSend`), and the Android system log line for the VIEW intent.

## Scenarios

"Expired text" is `reset_link_expired`: "This link has expired or was already used. Request a new one." (German on the phone: "Dieser Link ist abgelaufen oder wurde schon verwendet. Fordere einen neuen an.").

| # | Steps | Observed | Server evidence | Result |
|---|---|---|---|---|
| S1 | Register; open the confirmation link | Email 02:22 (owner minute); app opened signed in on the Pantry list | Account created 02:23:15, confirmed; 1 identity, session, profile, household and membership | PASS |
| S2 | Signed out, request; Home; open the link (warm); set P2 | Request 02:25:32 (controller clock); email 02:26; reset screen ("Set a new password", "For {address}"); after submit the "Your password was changed" text | Before submit: the recovery session (amr `recovery`, created 02:26:24) with one live refresh token. After submit: sessions 0, refresh tokens 0, one-time tokens 0. The old password P1 then failed, P2 signed in | PASS |
| S8 | Signed out, request; sign in with P2; open the link | Email 02:33; dialog "You're signed in as {address}…", no Change password pointer; Stay signed in kept the Pantry list | `/recover` 02:32:15; `/verify` 303 02:33:45 (code issued); session `9d94bca3` unchanged before and after, no new session, no `/token` | PASS |
| S3 | Signed out, request; force-stop; open the link (cold); set P3 | Email 02:35; the app cold-started on the reset screen; "changed" text | `/recover` 02:35:14, `/verify` 02:36:21, `/token` 200 02:36:25, `PUT /user` 200 02:37:10, `/logout` 204 and 403 02:37:10; then sessions 0, refresh tokens 0 (S8's sign-in ended too) | PASS |
| S4 | Open the S3 link again | Expired text, no form, no session | `/verify` 403 "One-time token not found" 02:38:10 | PASS |
| S7 | Request; open the link; force-stop before submitting; reopen; submit | Email 02:39; the reset screen came back after the reopen, no tabs. The submit ran into a router outage: the owner saw the "We couldn't confirm whether your password was changed" text (owner's later confirmation) | `/recover` 02:39:00, `/verify` 02:39:44, `/token` 200 02:39:53, **no `PUT /user`**, `/logout` 204 and 403 02:40:34; sign-ins with P4 failed (02:42:10, 02:42:48); P3 then signed in | PASS for the kill case (R09). The submit is an unplanned real network loss: the app claimed nothing, proved the global sign-out, and the password stayed P3 (R10 shape on hosted) |
| — | Unplanned extra request during the outage | Owner tapped send once while the router was down; opening the link later showed the expired text | `/recover` 200 02:43:49; `/verify` 303 02:44:18 (code issued); no `/token` followed (the exchange failed on the device: network, or the M1 verifier removal; not decidable); the second open at 02:44:58 got `/verify` 403, which shows the expired text | Recorded, not a scenario |
| S5 | Request R1; send again; force-stop, reopen, Forgot password inside 60 s; R2 after 65 s; open R1's link, then R2's; Cancel | Wait line both times; email R1 13:33, R2 13:34; R1's link: expired text; R2's link: reset screen; Cancel: sign-in screen | Exactly two new recovery rows (12:32:28Z, 12:33:45Z: the cooldown taps sent nothing); after R2's exchange and Cancel: sessions 0, refresh tokens 0 | PASS (R02 resend and restart; R08 / FV-A3 on hosted) |
| S6 | `adb shell am start … -d "pantryflow://auth/reset?code=not-a-real-code"` | Sign-in screen with the expired text (German), no session | `/token` 404 "no valid flow state found" 13:37:42 | PASS (R04 malformed). Side effect: the call removed the verifier of the request made just before (S9, first try), so S9 was repeated with a new request |
| S9 | Request; wait over 6 min; open the link | Email 13:39; opened about 13:45:39 (server `/verify`); expired text, no form | `/recover` 13:38:50; `/verify` 303 13:45:39; `/token` 422 "flow state has expired" 13:45:44 (414 s after the request) | PASS (R04 expired; F3 lifetime on hosted) |
| S10 | Sign in with P3 | Pantry list | — | PASS |
| S11 | TalkBack (optional, D5) | Skipped by the owner | — | Not run (KAN-64 stays open) |

Each sign-out in the Auth log screenshot of 2026-12-16 (Settings sign-outs at 02:31:40 and 02:34:51, the final sign-outs of S3 at 02:37:10 and S7 at 02:40:34) shows as a pair in the same second: `/logout` 204 (the raw global logout) and `/logout` 403 "Session not found" (the local removal afterwards, whose session is already gone). Expected by the spec (only the 204 is evidence).

**Email delivery:** every email arrived in the minute of its request or the next one (owner readings at minute resolution; S1's reading 02:22 is a minute before the account's server creation time 02:23:15, so the owner's minute or the phone clock is off by up to a minute). 10 auth emails in total, under the 30/h cap.

## Hosted reads

Read-only `db query --remote=oiqteedkfwmcertgxqga --read-only` from the isolated workdir, `Target:` checked each time (production). Owner go 2026-12-16 for read A ([`kan-56/account-id.sql`](kan-56/account-id.sql)), B ([step-11 `readback.sql`](../release-readiness/step-11/readback.sql)) and C ([`kan-56/sessions.sql`](kan-56/sessions.sql)) at the run sheet's points; read B after S5 approved on 2026-12-18. **Deviation:** read B also ran after S8, S3 and S7 and twice during the investigations (same unchanged text, read-only); the owner was told on 2026-12-18. Outputs stayed in the scratchpad; ids are shortened here. Read A returns the full account id into a scratch file only (used to fill `__USER__`); read C shortens ids in SQL.

| Read | When | Result (shortened) |
|---|---|---|
| A | after S1 | n 1, confirmed, created 02:23:15 |
| B | after S1 | users 1, identities 1, sessions 1, refresh tokens 1, one-time tokens 0, profile 1, household `f0742dba` 1, members 1, items 0, `flow_state` 0 (project total 6) |
| C | S2 before the submit | `1eeed720`, amr `recovery`, created 02:26:24, live refresh tokens 1 |
| B | after S2 | sessions 0, refresh tokens 0, one-time tokens 0, `flow_state` 0 |
| C | S8 before and after | `9d94bca3`, amr `password`, created 02:32:47, live refresh tokens 1, identical both times |
| B | S8 | `flow_state` 1: the S8 request (code issued at the open, never exchanged) |
| B | after S3, S7 | sessions 0, refresh tokens 0 |
| B | after S5 | `flow_state` 4 for the account (S8's, the outage request's, R1, R2); after R2 and Cancel: 3, sessions 0 |
| B | after cleanup | users 0, identities 0, sessions 0, refresh tokens 0, one-time tokens 0, MFA 0, profile 0, households 0, members 0, items 0, shopping 0, `flow_state` 0 (project total 6). Re-run with `__HOUSEHOLD__` = the S1 household: household, members and items 0 |

## Cleanup (D3 (a))

The owner deleted the account in the app on 2026-12-18 (Settings > Account > Delete account), ending on the deletion-confirmed screen. Read-back at 13:58: 0 in every row above, including the account's unredeemed recovery rows in `auth.flow_state` (at least the 3 counted after S5, plus whatever S9's two requests left; no read ran between S9 and the deletion), deleted in the deletion transaction (OD-B7 (a)). A deletion record is kept per the privacy policy (not read here). The scratch files holding full ids were deleted on 2026-12-18 after the cleanup read.

## Limits and follow-ups

- **iOS:** not run; KAN-47 (deferred).
- **Later app changes:** the KAN-277, KAN-207, KAN-300 and KAN-217 changes after `dffbce3` are not covered (D6). The next release build's check repeats S2 and S4.
- **R14 on the device:** native Sentry payloads were not inspected (review note above).
- **S7's submit** was not a clean success path; S2 and S3 cover the success path warm and cold.
- **Owner-facing items waiting for KAN-56** (not changed here): the website's "forgotten password" sentence, and the privacy-text drift D1 in [the public readiness verification](../release-readiness/2026-12-14-public-readiness-verification.md).
