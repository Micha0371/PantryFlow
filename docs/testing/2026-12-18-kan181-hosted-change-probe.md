# KAN-181 hosted change-password probe: current password and other sessions (2026-12-18)

**Status:** answered. Every printed line matched its expectation.

## Run details

The details in this section come from the owner and the controller session, not from the probe output.

- **Date:** 2026-12-18. The output reached the controller at about 23:55.
- **Run by:** the owner, once, in the owner's own PowerShell, after the merge of PR #303. This is check H-2 of the KAN-181 design ("R13 on hosted", optional and recommended, after the merge).
- **Code:** the probe ran from the main checkout. It used that checkout's `pantry-flow/.env`, which targets the hosted project (the script refuses any other project URL), and `pantry-flow/scripts/windows-credential.cjs`.
- **Credentials:** the stored probe account, `OWN/PANTRYFLOW_PROBE_EMAIL` and `OWN/PANTRYFLOW_PROBE_PASSWORD`.
- **Ticket:** KAN-181 (Add the in-app Change password with the current-password check (OD-A4)), package H4.
- **Script review:** before the hosted run, an opus review of the script found that a timeout before the change could skip the restore check, plus missing retries and a missing policy check. These were fixed, and a sonnet re-review rated the script safe to run on hosted. Two local dry runs against the local stack passed: a normal run, and a simulated C6 timeout that restored the original password.

## Purpose

The local tests (R13 and R15) run against local Auth. The probe answers the same questions against hosted Auth, with the hosted setting "require the current password" on (FV-A5):
- **Current password:** does hosted Auth refuse a password update without the current password, and with a wrong one?
- **Other sessions:** after a change with the right current password, is the changing session kept and the other session ended?

## Command and safety

```
node .superpowers\sdd\2026-12-18-h4-kan181\probe-change-password.cjs hosted pantry-flow
```

- **Where the script lives:** it is not in the repository. It sits in the git-ignored package folder and runs from the repository root.
- **What it prints:** the step label, the HTTP status and a plain Auth error code.
- **What it never prints:** the project URL, the key, the address, a password, a token, a response body or an error object.
- **What it changes:** only the probe account. C6 changes its password to a throwaway one, and the restore steps R0 to R2 set the original again. Z then signs out every session of the account, so any device signed in as the probe account was signed out too.
- **Exit code:** 0, read by the owner with `$LASTEXITCODE` in the same window right after the run. Exit 0 means the restore was confirmed (R2). It is not a verdict on the other lines; each line is compared with its expectation.

## Results

| Step (as printed) | Expected | Observed | Match |
|---|---|---|---|
| `C1 sign-in, session 1` | 200 | 200 | yes |
| `C2 sign-in, session 2` | 200 | 200 | yes |
| `C3 PUT /user without the current password (session 1)` | 400 `current_password_required` | 400 `current_password_required` | yes |
| `C4 PUT /user with a wrong current password (session 1)` | 400 `current_password_invalid` (another `current_password_*` code also means refused) | 400 `current_password_invalid` | yes |
| `C5 GET /user, session 2, before the change` | 200 | 200 | yes |
| `C6 PUT /user with the right current password (session 1)` | 200 | 200 | yes |
| `C7 GET /user, session 1 (the changing session is kept)` | 200 | 200 | yes |
| `C8 GET /user, session 2 (ended by the change)` | 403 `session_not_found` | 403 `session_not_found` | yes |
| `C9 refresh, session 2` | 400 `refresh_token_not_found` | 400 `refresh_token_not_found` | yes |
| `C10 refresh, session 1` | 200 | 200 | yes |
| `C11 sign-in with the original password` | 400 `invalid_credentials` | 400 `invalid_credentials` | yes |
| `R0 sign-in with the probe's new password` | 200 | 200 | yes |
| `R1 PUT /user, set the original password again` | 200 | 200 | yes |
| `R2 sign-in with the original password` | 200 | 200 | yes |
| `Z sign out every session of the account` | 204 | 204 | yes |
| `done: password is the original again; …` | printed | printed | yes |

The script printed no retry line, no R0b, R0c or R0d line, no `PASSWORD NOT RESTORED` line and no `probe could not complete` line.

## What it means

- **The current password is required on hosted.** Without it, hosted Auth refuses the update (C3: 400 `current_password_required`). With a wrong one, it refuses it too (C4: 400 `current_password_invalid`). Both are the codes the app maps and the local tests pin, so the app's "wrong current password" path matches hosted.
- **A wrong current password changes nothing (inferred from C5 and C6).** After C3 and C4, session 2 was still valid (C5: 200), and the change in C6 then needed the original password. That C6 succeeded with it shows the password was unchanged before C6.
- **A confirmed change keeps this device and ends the others.** The changing session stays valid and can refresh (C7, C10: 200). The other session is ended (C8: 403 `session_not_found`), and its refresh token is gone (C9: 400 `refresh_token_not_found`). This is the behaviour the Change password screen promises: this device stays signed in and the other sessions are signed out.
- **The new password is the only one after the change.** The original password no longer signs in (C11: 400 `invalid_credentials`).

## Limits

- **The probe tests hosted Auth, not the app.** It sends the same update request as the app's `changePassword` (`PUT /user` with `password` and `current_password`), but without the SDK and without the app's reachability check before the update, and it does not run the app. The app's mapping of these answers is covered by `tests/password-change.test.cjs`.
- **An unclear outcome was not exercised on hosted.** A timeout or a 5xx during the change was simulated only locally (`--simulate-c6-timeout`, refused in hosted mode).
- **One run, one account, one point in time.** If the hosted setting "require the current password" or the session handling of hosted Auth changes, the probe needs a new run.

## Raw output

As the owner pasted it, without the first line (a `cd` into the checkout, which showed a local user folder). It contains no token, key, address or password.

```
PS C:\github\own\pantryflow> node .superpowers\sdd\2026-12-18-h4-kan181\probe-change-password.cjs hosted pantry-flow
C1 sign-in, session 1: 200   expected 200
C2 sign-in, session 2: 200   expected 200
C3 PUT /user without the current password (session 1): 400 current_password_required   expected 400 current_password_required
C4 PUT /user with a wrong current password (session 1): 400 current_password_invalid   expected 400 current_password_invalid (local dry run 2026-12-18; another current_password_* code also means refused)
C5 GET /user, session 2, before the change: 200   expected 200
C6 PUT /user with the right current password (session 1): 200   expected 200
C7 GET /user, session 1 (the changing session is kept): 200   expected 200
C8 GET /user, session 2 (ended by the change): 403 session_not_found   expected 403 session_not_found
C9 refresh, session 2: 400 refresh_token_not_found   expected 400 refresh_token_not_found
C10 refresh, session 1: 200   expected 200
C11 sign-in with the original password: 400 invalid_credentials   expected 400 invalid_credentials
R0 sign-in with the probe's new password: 200   expected 200
R1 PUT /user, set the original password again: 200   expected 200
R2 sign-in with the original password: 200   expected 200
Z sign out every session of the account: 204   expected 204
done: password is the original again; compare each line with its expectation
PS C:\github\own\pantryflow> $LASTEXITCODE
0
```

## Records updated

- Coverage matrix, rows R13 and "R13 on hosted" in the KAN-181 section: annotated with this result.
