# KAN-197 hosted session probe: reuse interval and revoked-session check (2026-12-06)

**Status:** answered. Every printed line matched its expectation.

## Run details

The details in this section come from the owner and the controller session, not from the probe output.

- **Date:** 2026-12-06. The output reached the controller at 23:29.
- **Run by:** the owner, once, in the owner's own terminal, after the merge of PR #195. This was the owner action listed in the PR #195 description.
- **Code:** the probe ran from the main checkout at `57df8b1`, the merge of PR #195. It used that checkout's `pantry-flow/.env`, which targets the hosted project, and `pantry-flow/scripts/windows-credential.cjs`.
- **Credentials:** the stored probe account, `OWN/PANTRYFLOW_PROBE_EMAIL` and `OWN/PANTRYFLOW_PROBE_PASSWORD`.
- **Ticket:** KAN-197 (AUTH-REC-02: Stalled token refresh holds the auth lock in FinalSignOut; late update send after the deadline), plan Task 8.

## Purpose

The probe answers two hosted questions the local tests cannot:
- **A (reuse interval):** does hosted Auth still accept an already-used refresh token, as the app would present it after a restart during a stalled refresh?
- **B (revoked session):** after a proven global logout, does hosted Auth refuse a password update that arrives late?

## Command and safety

```
node .superpowers\sdd\2026-12-06-kan197-plan-draft\probe-session-revocation.cjs pantry-flow
```

- **Where the script lives:** it is not in the repository. It sits in the git-ignored plan folder, run from the repository root.
- **What it prints:** the step label, the HTTP status, a plain Auth error code, and one yes/no in A3.
- **What it never prints:** the project URL, the key, the address, a password, a token, a response body or an error object.
- **What it changes:** only the probe account. Its sessions are ended by design (A5b/A6 by reuse detection, B2 by global logout); the output shows the refusals, not a session list.
- **Password:** B4 sent a wrong current password and was refused, so the password was not changed and no restore ran.
- **Exit code:** 0 (a complete run), read by the owner with `$LASTEXITCODE` in the same PowerShell window right after the run. It is not a verdict; each line is compared with its expectation.

## Results

| Step (as printed) | Expected | Observed | Match |
|---|---|---|---|
| `A1 password sign-in` | 200 | 200 | yes |
| `A2 refresh with R0` | 200 | 200 | yes |
| `A3 refresh with R0 again at once` | 200 | 200 | yes |
| `A3 same token as A2` | yes or no; no expectation | yes | n/a |
| `A4 after 12 s, refresh with R0 (parent of the active token)` | 200 | 200 | yes |
| `A5a refresh with the A4 token` | 200 | 200 | yes |
| `A5b after 12 s, refresh with R0 (grandparent)` | 400 `refresh_token_already_used` | 400 `refresh_token_already_used` | yes |
| `A6 after 12 s, refresh with R2` | 400 (session revoked by reuse detection) | 400 `refresh_token_already_used` | yes |
| `B1a new password sign-in` | 200 | 200 | yes |
| `B1b GET /user` | 200 | 200 | yes |
| `B2 POST /logout?scope=global` | 204 | 204 | yes |
| `B3 GET /user with the revoked token` | 403 `session_not_found` | 403 `session_not_found` | yes |
| `B4 PUT /user with the revoked token and a wrong current password` | 403 `session_not_found` | 403 `session_not_found` | yes |
| `B4: refused, the password was not changed` | printed after a 4xx | printed | yes |
| `B5 refresh with the B1 refresh token` | 400 | 400 `refresh_token_not_found` | yes |
| `done: …` | printed | printed | yes |

The script printed no skipped line, no RESTORE line, no `PASSWORD NOT RESTORED` line and no `probe could not complete` line.

## What it means

- **A: a restart during a stall is safe.** After the 10 s reuse interval, hosted Auth still accepts the stored parent of the active refresh token (A4: 200). Inference: after a restart during a stall the server already rotated, the app gets the active session back rather than ReauthRequired; the probe shows the HTTP 200, not the app. The "restart the app" wording of `signout_stalled` stays as approved.
- **A: older tokens end the session.** A token two rotations old ends it through reuse detection (A5b: 400 `refresh_token_already_used`), and the remaining refresh token is then refused too (A6: 400).
- **B: a revoked session is refused.** After a proven global logout, hosted Auth refuses the user endpoint (B3: 403 `session_not_found`). It also refuses a password update with the revoked token before any password check (B4: 403 `session_not_found`). A password update that arrives after a proven global logout therefore cannot commit. A request already past the session check when the logout happens is not covered and stays open (FV-A9, R10c). With the send window (AUTH-REC-02d), the unsent case is closed twice.
- **B: the refresh token dies with the logout.** The B1 refresh token does not survive the global logout (B5: 400 `refresh_token_not_found`), so FinalSignOut's "proven logout" holds on hosted (inference from B2 and B5).

## Limits

- **A3 does not measure the 10 s interval.** Per GoTrue's token-refresh logic (`token_refresh.go`, read in the final review and not verified here), GoTrue answers a revoked parent of the active token with the active token whatever the interval. A3 and A4 therefore test the same rule: immediate and delayed reuse of the parent. A3's "same token" answer (yes) is consistent with that.
- **Recovery sessions are inferred, not shown.** Producing a recovery session needs the mailbox. That a revoked recovery session is refused is inferred from the shared session check.
- **One run, one account, one point in time.** A change to hosted Auth's reuse settings would need a new run.

## Raw output

Unedited, as the owner pasted it. It contains no token, key, address or password.

```
PS C:\GitHub\own\PantryFlow> node .superpowers\sdd\2026-12-06-kan197-plan-draft\probe-session-revocation.cjs pantry-flow

A1 password sign-in: 200   expected 200
A2 refresh with R0: 200   expected 200
A3 refresh with R0 again at once: 200   expected 200 (inside the 10 s interval)
A3 same token as A2: yes
A4 after 12 s, refresh with R0 (parent of the active token): 200   expected 200
A5a refresh with the A4 token: 200   expected 200
A5b after 12 s, refresh with R0 (grandparent): 400 refresh_token_already_used   expected 400 refresh_token_already_used
A6 after 12 s, refresh with R2: 400 refresh_token_already_used   expected 400 (session revoked by reuse detection)
B1a new password sign-in: 200   expected 200
B1b GET /user: 200   expected 200
B2 POST /logout?scope=global: 204   expected 204
B3 GET /user with the revoked token: 403 session_not_found   expected 403 session_not_found
B4 PUT /user with the revoked token and a wrong current password: 403 session_not_found   expected 403 session_not_found
B4: refused, the password was not changed
B5 refresh with the B1 refresh token: 400 refresh_token_not_found   expected 400
done: compare each line with its expectation; record the output in docs/testing/<date>-kan197-hosted-session-probe.md
PS C:\GitHub\own\PantryFlow> $LASTEXITCODE
0
```

## Records updated

- Password-recovery session spec, section 4.3: the hosted residual is answered and the V5-2 note is annotated as partly answered. The dated text is kept.
- Coverage matrix, rows AUTH-REC-02b and FR-C10: annotated with this result.
