# KAN-56 phone checklist (package H3), 2026-12-16

Run sheet for Task 5 of the [H3 plan](../planning/2026-12-16-package-h3-plan.md). The controller runs it live with the owner; no subagent. Results go into the session record, not into this file.

- **Build:** PantryFlow 0.1.4 (6) from Play internal testing (`dffbce3`), package `com.householdkit.pantryflow`, on the owner's POCO X6.
- **Backend:** hosted (`oiqteedkfwmcertgxqga`), Auth 2.199.0. Redirect URLs read 2026-12-16: `pantryflow://auth/callback`, `pantryflowtest://auth/callback`, `pantryflow://auth/reset`.
- **Account:** one new disposable account at an address the owner controls. The owner picks the passwords (15 or more characters) and never types them into the chat or a terminal. P1 is set in S1; each completed reset sets a new one (P2, P3, P4).
- **Privacy:** no links, codes, addresses or passwords in the chat, terminal or record. The owner reports what the screen shows and the email's received time (minutes are enough).
- **Clock:** the controller takes every request time with `date` when the owner says "sent". Requests are at least **65 s** apart (60 s app cooldown and 60 s hosted per-user interval). Every link is opened **within 5 minutes** of its request, except in S9.
- **adb:** needed only for S6 (wireless debugging, `IP:port` from the owner). Close floating overlays first.
- **Emails:** about 7 recovery emails plus 1 confirmation, under the 30/h project cap.

## Hosted reads (read-only, each after the owner's go on the exact text)

Run from the main checkout's `pantry-flow/` with CLI 3.2.0:
`node node_modules/supabase/dist/supabase.js db query --remote=oiqteedkfwmcertgxqga --read-only --output-format json --workdir C:/pfwd-00007-00008 --file <absolute path>`.
Output goes to a scratch file (stdout and stderr). The controller checks the `Target:` line and prints only counts, timestamps and 8-character id prefixes.

| Read | File | Placeholders | When |
|---|---|---|---|
| A | [`kan-56/account-id.sql`](kan-56/account-id.sql) | `__SINCE__` = S1 start time (UTC) | after S1; expect `n` = 1, confirmed `true`; the id stays in the scratch file |
| B | [`readback.sql`](../release-readiness/step-11/readback.sql) | `__USER__` = id from A, `__HOUSEHOLD__` = `none` | after A (baseline), after S2's "changed" screen (before signing in again), after cleanup |
| C | [`kan-56/sessions.sql`](kan-56/sessions.sql) | `__USER__` | S8 before and after opening the link |

## Scenarios

| # | Steps | Expected | Spec |
|---|---|---|---|
| S1 | Register with P1; open the confirmation email's link on the phone | App opens, signed in, Pantry list (household created). Then Read A and B | G01 sign-up confirmation |
| S2 | Settings > Sign Out. Sign-in screen > Forgot password > send ("sent" text, "within 5 minutes"). Press Home (app in background). Open the email link | Reset screen "Set a new password", "For {address}". Set P2: "Your password was changed. Please sign in with your new password." Read B: sessions 0, refresh tokens 0. Sign in with P1: fails. Sign in with P2: Pantry list | R03 warm, R16, R11 on hosted |
| S8 | Sign Out. Forgot password > send. Sign in with P2. Read C. Open the email link | Dialog "You're signed in as {address}. Reset links can only be used while signed out." with Stay signed in and Sign out; no Change password pointer (H4 not built). Tap Stay signed in: still signed in. Read C: same `sid8`, no new session | R07 as built, R16, OD-A3 |
| S3 | Sign Out. Forgot password > send. Force-stop the app (Settings > Apps > PantryFlow > Force stop). Open the email link | App cold-starts on the reset screen. Set P3: the changed screen | R03 cold, R16 |
| S4 | Open the S3 email's link again | "This link has expired or was already used. Request a new one." No session, no reset form | R04 used |
| S7 | Forgot password > send. Open the link (reset screen). Force-stop before submitting. Reopen the app from the launcher | The reset screen comes back; no tabs. Set P4: the changed screen | R09, R03 kill after exchange |
| S5 | Forgot password > send (R1). Tap send again at once: the wait line, button disabled. Force-stop, reopen, Forgot password within the 60 s: still the wait line. After 65 s from R1: send (R2). Open R1's link, then R2's link (within 5 min of R2) | Inside 60 s: no second email arrives. R1's link: "expired or already used" text. R2's link: reset screen; tap Cancel: sign-in screen, signed out, P4 unchanged | R02 resend and restart, R08 / FV-A3 on hosted |
| S9 | (after S6) Forgot password > send (R). Wait 6 minutes by the controller's clock. Open R's link | "expired or already used" text, no session | R04 expired, F3 on hosted |
| S6 | (before S9's request: a made-up code that reaches Auth makes auth-js remove the stored verifier of a pending request) `adb shell am start -a android.intent.action.VIEW -d "pantryflow://auth/reset?code=not-a-real-code" com.householdkit.pantryflow` | "expired or already used" text (LinkInvalid), no session | R04 malformed |
| S10 | Sign in with P4 | Pantry list | G01 sign-in |
| S11 | Optional (D5): TalkBack on Forgot password and on the reset screen (from S9's next link, or skip) | Each control is named; state changes are announced once | KAN-64 evidence |

**As run (2026-12-18):** S7's password update (`PUT /user`) never reached hosted (router outage), so P4 was never set: the final password was P3, and S5, S10 and the cleanup used P3 where this sheet says P4. See the record.

## Cleanup (D3 (a))

1. Signed in with P4: Settings > Account > Delete account, as the app asks.
2. Read B: `auth.users` 0; sessions, refresh tokens, identities and one-time tokens 0; profile, household, members and items 0; `auth.flow_state` 0 for the id.
3. Note the deletion record kept per the privacy policy (not read here).

## Stop rules

- A link that opens the browser or the website instead of the app: stop, take a screenshot, check the redirect.
- An app crash, a tab shown during a reset, or a "changed" claim without a reset: stop and record. No app change in this package.
- A request that shows "couldn't send": note the elapsed time (review M1) and whether an email still arrives; continue after 65 s.
