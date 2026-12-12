# KAN-59 Task 18: deletion phone check and the package Maestro run (2026-12-12)

**Status:** phone items done; P2 failed on its text, was fixed in PR #215 and passed on re-check; the single Maestro run passed on the final app head `423f2b0`.

## Run details

- **Date and times:** 2026-12-12. All times in this record are UTC (CET = UTC+1). Phone items 13:09 to 13:46, P2 re-check about 13:58 to 14:03, Maestro run 14:27 to 15:18, P1 German at 1.3 about 15:30.
- **Ticket:** KAN-59 (Verify deletion isolation, retention disclosures and external requests), plan Task 18.
- **App head for P1 to P6:** `main` at `b67bea664cebb593300d18f56dcb16a503df4a9f` (the merge of PR #214), e2e test build with the in-app deletion flag. Build check `build-e2e.cjs:77-79` passed: the bundle's deletion entry state is `on` (the APK is copied only after that check).
- **APK:** `pantryflow-test-arm64-v8a.apk`, SHA-256 `35f55a9cd4c47dea4f918a9efd68f61a0e97a4609966e1dfeb345749b1c07f20`, version 0.1.4, built from a temporary worktree at that head.
- **Device:** the owner's POCO X6 (23122PCD1G, Android 16, HyperOS), connected by wireless debugging; `adb reverse` for port 54329.
- **Stack:** the local Supabase test stack. The function was served by `node scripts/run-edge-local.cjs session` (admission open) for P1 to P4b and P6, then `session --paused` for P5, then a new open session for the P2 re-check. The P1 German check at scale 1.3 ran with no function session (the fault proxy in front of the stack only), and the Maestro run (`npm run test:e2e`) served the function itself. Every session was ended with `taskkill /T`, then `run-edge-local.cjs stop`; the local admission row read `paused = t` afterwards.
- **Roles:** the agent drove the phone over adb (sign-in with the reserved local fixture account, navigation, typing, taps), ran the fixtures, the fault proxy and the psql reads, and judged P2 to P6 from UI dumps, screenshots and psql. The owner judged TalkBack (P1, P5), the P2 text, and changed the phone clock (P4b).
- **Fixtures:** `seed:account-deletion` before P1 and again before P4a, P4b, P6 and the P2 re-check; `seed:account-deletion-paused` before P5.
- **Order:** P1, P2, P3, P4a, P4b, P6 under the open session, then P5 under the paused session, then the P2 re-check under a new open session, then the Maestro run, then the P1 German check at scale 1.3.
- **Terms:** Confirming = the delete-account form; Unknown = the screen shown when the deletion request got no answer ("We couldn't confirm whether your account was deleted."); `fenced` = the resting state of a request row (not admitted); P6 outcomes (a), (b), (c) are the plan's three sign-out results (no notice / `signout_local_only` / stays on Unknown with `err_signout`).
- **Font scale:** read `1.0` at the start; set to 1.3 and 2.0 with the owner's consent; restored to `1.0`.

## Results

| Item | Result | Observed |
|---|---|---|
| P1 (D14), 13:09-13:17; German 1.3 at about 15:30 | PASS | Confirming screen in English at 1.0, 1.3 and 2.0, and in German at 1.3 and 2.0: the three disclosures, the password field, the destructive button and Cancel are readable and not cut off. In German at 2.0 the field and buttons sit below the fold and the screen scrolls; at 1.3 everything fits on one screen. TalkBack announced every element (owner) in English and German at 1.3 and 2.0. German at 1.3 was checked after the Maestro run, on the APK of head `423f2b0`; PR #215 changed none of this screen's texts except the wrong-password and check-failure notices. German at 1.0 was not checked; the plan does not ask for it. |
| P2 (D03), 13:18:36 | FAIL (text), fixed in PR #215; re-check PASS (below) | A wrong password stayed in Confirming with "The password didn't work, or we couldn't sign you in. Nothing was deleted. Check the password and try again." The owner rejected the text: deleting is not signing in. Nothing was admitted: psql after the submit showed the user present and one request row in the resting state `fenced` with an unused ticket and `attempts = 0`, no `pending` row. The client asks for the ticket before re-authenticating (`pantry-flow/lib/account-deletion.ts:211-216`), so the row is expected; the plan's "nothing is sent" means no deletion request. |
| P3 (D05, D13), submit 13:21:50 | PASS | Full deletion: "Your account was deleted" / "Your account, household and lists were deleted, and this device was signed out." / "Go to sign in" after 2.9 s. Screen captures (about one per second) showed the in-progress text, then the deleted screen: no blank screen and no sign-out text (a flash shorter than the capture interval is not excluded). psql: user, request row and household gone. Force-stop and restart: the sign-in screen with empty fields, no notice and no list rows. |
| P4a (D11), submit 13:25:08 | PASS | Only `delete-account/request` swallowed (see "Fault proxy"). `/__test/state`: one swallowed `POST delete-account/request`, upstream 200. Unknown after 23 s: "We couldn't confirm whether your account was deleted." with Check again, Sign Out and the support contact. After `/__test/restore`, Check again showed the deleted screen with the P3 texts. |
| P4b, submit 13:27:09, foreground about 13:28 | PASS, mechanism 1 | As P4a, the proxy kept swallowing; the account was gone server-side. The owner turned automatic time off and set the clock 2 hours ahead, then brought the app to the foreground: the sign-in screen with no notice within about 18 s; "Account deleted" was never shown. The next sign-in failed with "Invalid email or password." Automatic time restored. |
| P5 (paused), 13:38-13:46 | PASS | Under `session --paused`: the try-later notice "Account deletion isn't available right now. Try again later." appears as `delete-notice` above the form (between the disclosures and the password label), not under the field, at 1.0, 1.3 and 2.0. (a) Submitted with the keyboard open: at 2.0 the button is under the keyboard, so the user scrolls to it; after the submit the notice is fully in view and the keyboard is closed. (b) Large font 1.3 and 2.0: in view. (c) TalkBack announces the notice (owner). (d) A second submit with the keyboard open brings the notice into view again. Cancel returns to Settings. psql: account intact, no `pending` row, `attempts = 0`, `paused = t`. |
| P6, submit 13:35:53 | PASS, outcome (b) | From Unknown (request swallowed, account gone server-side), Sign Out reached the sign-in screen after about 5 s with `signout_local_only`: "You are signed out on this device only. We could not sign out your other devices." This is plan outcome (b): the global logout was answered with a refusal for the deleted account. `signout_stalled` did not appear. The owner keeps this text. The marker cannot be read on a release build; the outcome is the oracle. |

## Fault proxy

The repository's `scripts/phone-fault-proxy.cjs` `/__test/swallow-function` swallows every function call, including `delete-account/ticket`. The ticket then times out after 20 s and the request is never sent, so P4a, P4b and P6 cannot reach Unknown with it. The run used an uncommitted copy with two changed lines: `/__test/swallow-function?function=delete-account/request` swallows only that route (the same pattern as `hang-reads?table=`). Follow-up: KAN-271 (TEST-10).

## Findings and follow-ups

- **P2 text** (owner): fixed in PR #215. A definite wrong password (Auth 400 `invalid_credentials`) now shows "The password is incorrect. Nothing was deleted."; every other failure shows "We couldn't check your password. Nothing was deleted. Check your connection and try again." German texts by the owner.
- **Font size restarts the app** (agent, all screens): changing the system font size recreates the activity (`fontScale` is not in the manifest's `configChanges`), and the app restarts on Pantry, losing the open screen. KAN-270 (UX-69), post-beta.
- **Fault proxy gap:** KAN-271 (TEST-10).

## P2 re-check: PASS

- **APK:** built from `8d6586c8f57526dc5da2c021499162ae2516f7ce` (the PR #215 head) before the merge; `main` had not moved since `b67bea6`, and the merge `423f2b0` has the same tree as `8d6586c` (`0e41c72`, empty diff), so this APK is a build of `423f2b0`. SHA-256 `2b8f885c7a80a4f89b927f77fa64f4ca461183512fdbb567f7c96d794877c2e4`; the build's deletion-entry check passed; the bundle holds the new text and not the old one.
- **Observed** (open session, fresh fixture): a wrong password stays in Confirming with "The password is incorrect. Nothing was deleted." (English) and "Das Passwort ist falsch. Es wurde nichts gelöscht." (German). psql: user present, no `pending` row, `attempts = 0`.

## Maestro run: PASS

- **Head:** `423f2b00f77b6156b3b7c235a3cea2f46951490d` (the merge of PR #215), the final app head of Task 18; it did not move during or after the run. APK as in the P2 re-check (SHA-256 `2b8f885c…`).
- **Command:** `npm run test:e2e` from `pantry-flow/`, no `--flow` (all flows), on the phone over wireless debugging, with the manual session, the fault proxy and every other proxy ended beforehand and `paused = t`.
- **Time:** 14:27:01 to 15:18:14 (51 minutes). Exit code 0.
- **Result:** 17 Maestro runs passed, 0 failed. They cover all 15 flow files; the confirmation unit runs `confirmation-register` and `confirmation-complete` twice by design (first signup, then register, resend and complete; `scripts/run-e2e.cjs:86-95`). Every flow's database verification printed its "Verified …" line, among them:
  - `account-deletion`: account, profile, household and lists gone; the ledger sink saw intent, outcome and `account-deleted`; the second household untouched.
  - `account-deletion-paused`: nothing deleted, no ledger intent or outcome; the second household untouched.
  - `large-font` (font scale 2.0): nothing written.
  The fixture cleanup removed only the reserved local test accounts.
- **Font scale:** read `1.0` before the run and `1.0` after it (`scripts/e2e-flows.cjs` restores `1.0`, which equals the value read).
- **KAN-197 sign-out:** four flows tap `settings-signout` (`confirmation-complete`, `recovery-reset`, `slice-1-1`, `slice-2-shopping`). They assert the sign-in screen, not the absence of a notice. The local Auth log for the run window shows every logout answered with 204 or 403 `session_not_found`, which is the plan's outcome (a) (sign-in, no notice); the one 403 `user_not_found` (15:14:06) belongs to the in-app deletion flow, whose account was already gone and which ends on the deleted screen. So no Settings sign-out took the `signout_local_only` path. This is read from the server log, not asserted on screen.
- **After the run:** `paused = t`.
