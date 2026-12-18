# Package H3 (KAN-56: real recovery email, deep links, regressions) Plan, 2026-12-16

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax. Hosted steps and the phone session are run by the controller with the owner, never by a subagent.

**Status: APPROVED by the owner on 2026-12-16 (~02:11, "approved, D2 D3 D6 D7 D8 as recommended").** Approval of this plan authorizes no hosted change, hosted query, AAB build, upload, push, merge or Jira write; each needs its own go.

This plan replaces the [2026-12-04 plan](2026-12-04-package-h3-plan.md) for the remaining work. Owner decisions D1, D4 and D5 carry over. D2 and D3 are asked again because their premises changed. Done there: version 0.1.3 (5), its AAB, and the owner's Play upload (release record 2026-12-05). Open there: everything else; no KAN-56 comment exists, and KAN-56 has not changed since 2026-11-20 (read 2026-12-16 02:06).

## Sources (read 2026-12-16 at origin/main `a5ec37a`)

- **KAN-56** (Backlog, subtask of KAN-42). Acceptance criteria:
  - a delivered recovery link works on Android from a warm start and from a force-stopped start, and the new password signs in;
  - expired, invalid and replayed links, resend/retry and restart have recorded outcomes;
  - sign-up confirmation still works;
  - iOS stays with KAN-47 (deferred); fixture cleanup is verified.
- **Spec:** [password recovery and session spec](2026-11-19-password-recovery-session-spec.md) §3 (NeutralSent: "within 5 minutes", 60 s device cooldown; §3.4 FV-A3) and §6 (R03, R04, R08, R09, R16, G01).
- **Coverage matrix** row "F3 flow-state lifetime (KAN-196)": a link must be exchanged within **300 s of the request** (local probe: 315 s gives `flow_state_expired`, shown as `reset_link_expired`; 250 s works). Hosted confirmation is this package.
- **Deletion spec** OD-B7(a) and OD-1: in-app deletion deletes the account's `auth.flow_state` rows in its transaction. The hosted job `pf_purge_orphan_flow_states` (hourly, active per the 2026-12-15 activation record A5) removes rows whose `user_id` has no `auth.users` row, so a dashboard deletion leaves them for at most about an hour.
- **Hosted facts on record (to re-read in Task 2, not to trust):** redirect URLs `pantryflow://auth/callback` and `pantryflowtest://auth/callback` only (2026-11-30, owner screenshot, step-11 record); no later record adds `pantryflow://auth/reset`. Auth v2.199.0 (2026-12-07). Email OTP expiry 3600 s, emails 30/h, minimum interval 60 s (FV-A1, 2026-11-21). Minimum password length 15 (KAN-82).
- **Phone artifact:** the owner's phone has **0.1.4 (6)** from Play internal testing (built from `dffbce3`, 2026-12-14; installed 2026-12-15). It includes KAN-196, KAN-197 and KAN-218. `git log dffbce3..origin/main -- pantry-flow/lib pantry-flow/app` lists app changes it does **not** include: KAN-277 refactor of the deletion and recovery paths (`57b8089`, `b0ff287`), KAN-207 email carried between reset and sign-in (`23e79a9`, `6f0a19a`, `e5a9c90`), KAN-300 Enter submits (`251bad2`), KAN-217 Sign Out confirmation (`2f7fc47`), and the non-auth KAN-294 and KAN-214.
- **Task 4a of the old plan never ran:** neither release record (0.1.3 (5), 0.1.4 (6)) holds it. The recovery code in 0.1.4 (6) was reviewed per branch (KAN-196, KAN-197, KAN-218: opus final reviews), not as a release-build range.

## Tickets to do first

Searched Backlog, In Arbeit (In Progress), Zu erledigen (To Do) and Deferred, plus the sdd README "Ticket placement" sections, 2026-12-16 02:07. No ticket must come first; recommendations per hit:

| Ticket | Relation | Recommendation |
|---|---|---|
| KAN-118 (NATIVE-01: native lifecycle gaps) | Asks for the complete physical-device email-confirmation journey and recovery deep links | **Fold in as evidence only:** S1 to S9 serve those two parts; a KAN-118 comment links the record. Its other scenarios (session expiry, network transitions) stay out |
| KAN-64 (TalkBack and VoiceOver acceptance) | D5 optional TalkBack check | Leave as D5 (optional S11); no other KAN-64 work |
| KAN-74 (matrix and fixture coverage) | Recovery mapped to matrix layers | Fold in: the record adds the matrix rows (Task 6) |
| KAN-220 (AUTH-REC-04, Deferred post-beta) | Rare stalled read in ReauthRequired | Leave: no scenario here reaches it, and it needs code |
| KAN-181 (H4, Change password) | Next package by the owner's order | Leave: after H3. S8 records the block without the Change password pointer |
| KAN-215, KAN-216 (font-size layout) | Pantry screen only, not the auth screens | Leave |
| KAN-279 (ARCH: recovery cohesion) | Refactor of recovery code | Leave: a refactor after qualification, not before |

## Owner decisions

| # | Decision | Status |
|---|---|---|
| D1 | Hosted gets only `pantryflow://auth/reset`, not the test scheme. | Carried over (2026-12-04) |
| D2 | **Expired link (new premise: 300 s):** S9 runs on hosted. Request a link, wait 6 minutes by the clock, open it: expected `reset_link_expired`, no session. | Approved 2026-12-16: run S9 as written |
| D3 | **Cleanup route:** (a) the owner deletes the disposable account **in the app** (Settings > Account > Delete account; also exercises live in-app deletion; its `flow_state` rows go in the same transaction; a deletion record is kept per the privacy policy), or (b) in the dashboard (rows of unredeemed codes stay until the hourly orphan purge). Either way the read-back expects `auth.flow_state` = 0 for the account, for (b) after the next full hour. | Approved 2026-12-16: (a) |
| D4 | No Maestro run: this package changes no app code. | Carried over (2026-12-04) |
| D5 | Optional TalkBack check of Forgot password and the reset screen (S11), evidence for KAN-64. | Carried over (2026-12-04) |
| D6 | **Artifact:** (a) qualify **0.1.4 (6)** as it is; the record names the build and lists the later auth changes as not covered, and the next release check repeats S2 and S4 on its build; or (b) build a new release AAB from main first (its own build go, upload and rollout; adds about 1 h of owner time). | Approved 2026-12-16: (a), 0.1.4 (6) as it is |
| D7 | **Task 4a re-scoped:** one read-only **opus** review of the release-only paths in `dffbce3` (the `redirectTo` scheme and `supabase-config.ts`, `+native-intent.tsx` routing of `pantryflow://auth/reset`, crash and breadcrumb scrubbing of reset URLs and codes, R14), given the code and the spec only. Or skip it, and the record says the phone session tests the routing but not R14. | Approved 2026-12-16: run it |
| D8 | **Plan file:** this new file, with a one-line pointer added to the 2026-12-04 plan; or rewrite the 2026-12-04 file in place. | Approved 2026-12-16: new file + pointer |

## Estimate (written 2026-12-16T02:08+01:00, before any implementation step)

**~2.5 h, range 1.5-4 h of active agent runtime** (usage-limit waits excluded), for D2 to D8 as recommended:

| Task | Scope | Estimate |
|---|---|---|
| 1 | This plan (tickets, estimate, decisions) | ~20 min (done at approval) |
| 2 | Hosted read from owner screenshots, transcribed | ~10 min |
| 3 | Redirect URL change (owner), read-back | ~5 min |
| 4a | Opus review of the release paths (D7), triage | ~20 min |
| 5 | Checklist and SQL text; live phone session with the owner; SQL reads | ~60 min |
| 6 | Cleanup read-back; record with matrix rows; sonnet review and fixes; gate; PR; Jira comments; close | ~35 min |

**Owner time (expected):** ~70-90 min: screenshots ~10, redirect change ~5, phone session 50-65 (S9 alone has a 6-minute wait, filled by other scenarios), in-app deletion ~5, go messages.

**Measurement:** times from `date`, git and file mtimes; usage-limit waits go to `excluded_wait_min`. One row for KAN-56 (one-ticket package rule) into `metrics-row-pending.csv` in the handoff folder, for the next daily metrics PR.

## Constraints

- **Worktree** `C:/pfh3`, branch `docs/h3-kan56` from origin/main `a5ec37a`. The PR is docs-only (plan, checklist, record, matrix rows).
- **Gate:** `npm run test:fast` exit 0 before the push (the matrix and docs guards read these files). Stage named paths only.
- **Hosted:** dashboard changes are made by the owner, each with its own go and a screenshot read-back. Agent reads are only `db query --remote=oiqteedkfwmcertgxqga --read-only --output-format json --file <absolute path>` from an isolated workdir ([hosted CLI 3 guide](../testing/hosted-cli3.md)), each after the owner's go on the exact query text; check the `Target:` line (stderr, captured to a file, printed masked). Never `supabase config push`.
- **Privacy (KAN-49, R14):** no passwords, codes, tokens, links, email addresses or full UUIDs in the terminal, commits or records. SQL output stays in the scratchpad; UUIDs are shortened.
- **Account:** one disposable account at an address the owner controls, created in the Play app in S1.
- **Reviews (tier H, docs-only PR):** sonnet review of the record PR. The redirect URL is a hosted auth setting but no code: its evidence is the owner's before and after screenshots, with no opus review of the PR. Opus only for D7. Models passed explicitly.
- **STOPs:** each hosted change and query, the push and PR, the merge (a go naming the PR, `github.py merge N --sha <head>`), every Jira write (KAN-56 Fertig only with its own go), deleting the remote branch.

## Tasks

### Task 2: Hosted read (owner screenshots)
The owner shares cropped screenshots (no keys, no SMTP password, no user list):
- [x] Authentication > URL Configuration: Site URL and redirect URLs.
- [x] Authentication > Emails > Reset password template: subject and body; the link uses `{{ .ConfirmationURL }}`. Confirm signup template the same.
- [x] Rate limits: emails per hour, minimum interval per user; SMTP provider in use (custom or built-in, no credentials).
- [x] Email provider settings: email OTP expiry; magic link state.
- [x] Auth server version.
- [x] **Read 2026-12-16 ~02:20 (owner screenshots, 7):** Site URL `https://householdkit.app/pantryflow`. Redirect URLs (3): `pantryflow://auth/callback`, `pantryflowtest://auth/callback`, **`pantryflow://auth/reset` (already present)**. The reset password and confirm signup templates are the defaults; both links use `{{ .ConfirmationURL }}`. Emails 30/h; minimum interval per user 60 s; token verifications 30 per 5 min per IP; sign-ups and sign-ins 30 per 5 min per IP. Custom SMTP on (Resend, sender name PantryFlow, sender domain `auth.householdkit.app`). Magic links and email OTP off; email OTP expiry 3600 s. Auth 2.199.0, PostgREST 14.18, Postgres 17.11.0.003. Transcribed into the record in Task 6. No surprise. Because the per-user interval (60 s) equals the app's cooldown (review M2), requests in the session are at least 65 s apart.

### Task 3: Hosted redirect URL
- [x] **Not needed:** Task 2 found `pantryflow://auth/reset` already in the list, with the two callback entries and nothing else (D1 holds: no test-scheme reset entry). The owner added it at an earlier agent's request several days before 2026-12-16 (owner, 2026-12-16); the date was never recorded, so the record says that. No hosted change in this package.

### Task 4a: Release-path review (D7)
- [x] One independent read-only subagent on **opus**: `dffbce3` code for the paths named in D7, plus spec §3 and R14. Output: findings with file and line. **Done 2026-12-16 ~02:15: no Critical or Important finding.** The scheme and redirect, deep-link routing (warm and cold), JS-side scrubbing (R14) and hosted-vs-local mapping are clean. Not verifiable from code: native Sentry breadcrumbs, the hosted redirect list, and hosted error-code parity.
- [x] Controller triage, each verified against the code. Minor M1 confirmed: `/auth/v1/recover` is a form request aborted after 15 s (`auth-timeout.ts`), and a non-429 error returns `failed` with no cooldown (`password-recovery.ts` `requestPasswordReset`). If hosted SMTP makes `/recover` slower than 15 s, the email can still arrive while the app says it could not send. Phone check: time each request to "sent". Minor M2 is the spec's recorded NeutralSent residual (a hosted per-user interval over 60 s); Task 2 reads the interval. No ticket now; the record carries both. A real defect gets a ticket proposal and an owner decision on whether the phone session still runs (it qualifies the build as it is).

### Task 5: Phone session (Play build 0.1.4 (6), hosted)
**Done 2026-12-16 02:20-02:45 and 2026-12-18 13:30-13:58** (pause for a router outage and the owner); all scenarios passed except S11 (skipped by the owner); results in the [record](../testing/2026-12-16-kan-56-hosted-recovery.md).
Preparation: checklist `docs/testing/2026-12-16-kan-56-phone-checklist.md` with the steps below, the expected outcome per step, the clock times to keep, and the read-only SQL texts for the owner's go:
- `account-id.sql`: the disposable account's id by email, written to a scratch file and never printed (the owner types the address into the file locally, or the query matches by `created_at` in the session window; decided in the checklist);
- step 11's [`readback.sql`](../release-readiness/step-11/readback.sql) with the id filled in (counts, timestamps, `flow_state` rows without codes).

Every link is opened within 5 minutes of its request unless expiry is the point. Each request waits for the 60 s device cooldown.

| # | Scenario | Expected (spec) |
|---|---|---|
| S1 | Register a new account; open the confirmation link | Signed in to the pantry list (sign-up confirmation regression, G01) |
| S2 | Signed out: Forgot password, request; open the link with the app in the background (warm) | Reset screen "Set a new password", "For {email}"; new password saved; global sign-out proven (SQL: sessions and refresh tokens 0 before signing in again); new password signs in, the old one fails (R03, R16) |
| S3 | Request; force-stop the app; open the link (cold) | As S2 from a cold start (R03, R16) |
| S4 | Open the S3 link again | `reset_link_expired`, no session, no recovery UI (R04, used link) |
| S5 | Request; tap Send again within 60 s; force-stop and reopen inside the 60 s, try again; after 60 s request again; open the older link, then the newer one within 5 min of its request | Inside 60 s: wait line, button disabled, no second email (resend/retry and restart, R02); the older link: `reset_link_expired` (R08, FV-A3 on hosted); the newer link: reset screen (then Cancel: recovery session ends, password unchanged) |
| S6 | `adb shell am start -d "pantryflow://auth/reset?code=<made up>"` (or the owner pastes a malformed link) | LinkInvalid, no session (R04, malformed) |
| S7 | Request; open the link; force-stop before submitting; reopen the app | The reset screen returns (RecoveryPending); no route to the tabs (R09); then submit a new password |
| S8 | Request while signed out (the app offers it only there), sign in with the current password, then open the link within 5 min | ActiveSessionBlock without the Change password pointer (H4); "Stay signed in" leaves the session id unchanged (SQL before and after); no exchange (R07 as built, R16, OD-A3) |
| S9 | (D2) Request; wait 6 minutes by the clock (run S6 meanwhile); open the link | `reset_link_expired`, no session (R04 expired, F3 on hosted) |
| S10 | Sign in with the final password | Pantry list (G01 sign-in) |
| S11 | Optional, D5: TalkBack on Forgot password and the reset screen | Every control named; state changes announced once |

- [x] Request-to-arrival times per email (owner reads the received time; the controller logs the request time with `date`).
- [x] Hosted read-only SQL after S2's or S3's 200 (before signing in again) and around S8; `flow_state` rows per request.
- [x] Rate limits: about 7 recovery requests plus 1 confirmation, at least 60 s apart, under the read cap.

### Task 6: Cleanup and record
- [x] Cleanup per D3; read-back with `readback.sql`: `auth.users` 0, sessions, refresh tokens, identities, one-time tokens, profile, household, items 0, `auth.flow_state` 0 for the id (for D3 (b): after the next full hour).
- [x] Record `docs/testing/2026-12-16-kan-56-hosted-recovery.md`: hosted read, redirect change, D7 review summary, scenario results with clock and email times, shortened SQL results, cleanup, limitations (iOS under KAN-47; the app changes after `dffbce3` not covered, per D6).
- [x] Coverage matrix rows for S1 to S9 (KAN-74); update the F3 row's "Hosted" residual.
- [ ] Sonnet review of the diff; fixes; gate; push and PR (go).
- [ ] KAN-56 comment and a KAN-118 evidence comment (preview, then `--apply` with the owner's go). KAN-56 Fertig only with its own go.
- [ ] Close: metrics row to `metrics-row-pending.csv`; next steps listed: the website "forgotten password" sentence and the privacy-text drift D1 (`docs/release-readiness/2026-12-14-public-readiness-verification.md`), both unchanged in this package.

## Out of scope

- The in-app Change password and hosted `update_password_require_current_password` (H4, KAN-181).
- The test scheme on hosted (D1), any other hosted setting, email template wording (findings are reported, not changed).
- iOS (KAN-47, deferred). App code changes: a defect found on the phone gets a ticket and its own decision.
- The website and the privacy policy (changed after KAN-56, in their own package).
