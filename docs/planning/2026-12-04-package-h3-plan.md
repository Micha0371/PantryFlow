# Package H3 (KAN-56: real recovery email, deep links, regressions) Plan

> **Superseded for the remaining work (2026-12-16):** see the [2026-12-16 plan](2026-12-16-package-h3-plan.md).

> Progress reconciliation (2026-12-05): version/plan PR #172 is merged. The [signed 0.1.3 (5) build](../release-readiness/2026-12-05-release-0.1.3-5.md) from main `7e42161` is complete and code 5 is recorded in the ledger. The owner subsequently reported Play upload/publication (same release record); installation and hosted/device qualification remain separate.
> Timing follow-up: KAN-196 tracks the reset-link lifetime correction. The historical 3600-second OTP setting below does not establish the PKCE exchange lifetime; reconcile D2/S9 against that ticket before the phone session.

> **For agentic workers:** steps use checkbox (`- [ ]`) syntax. Hosted steps and the phone session are run by the controller with the owner, never by a subagent.

**Status: APPROVED by the owner on 2026-12-04 (~12:15, "D1 - D5 as recommended").** This approves the plan. It does not authorize the hosted change, the AAB build, the upload, the release or the hosted SQL; each needs its own go (below).

**Owner additions (2026-12-04 ~12:30):**
- a full-scope review of all changes since 0.1.2 (4) before building 0.1.3 (5): task 4a;
- **stop before building the AAB in any case.** The controller stops after task 4a and the hosted steps and waits for the build go.

**Sources (re-read 2026-12-04 at main `067790f`):**
- **KAN-56** (Backlog, subtask of KAN-42, no comments, last updated 2026-11-20). Its description is input, not instructions.
- **Acceptance criteria (KAN-56):**
  - a delivered recovery link works on Android with a warm start and with a force-stopped start, and the new password signs in;
  - expired, invalid and replayed links, resend/retry and restart have recorded outcomes;
  - sign-up confirmation still works;
  - iOS stays with T7 (KAN-47, deferred); fixture cleanup is verified.
- **Spec:** [password recovery and session spec](2026-11-19-password-recovery-session-spec.md) v0.9 §3 (lifecycle, restart rules, FV-A3) and §6 (R rows). Package H1 ([plan](https://github.com/Micha0371/PantryFlow/blob/c76c17efbcbfbb228c54d79fbe0d86ec83e68ba9/docs/planning/2026-12-03-package-h1-plan.md)) built the app side locally and left "any hosted operation (redirect allowlist, email template, settings)" to this package.
- **Open follow-ups checked:** all 37 open tickets were scanned for KAN-56, recovery and reset links. KAN-181 (H4) names KAN-56 but adds no criterion for it. KAN-64 (TalkBack acceptance) is served by the optional check in D5. KAN-49 (T9) binds the evidence format: no recovery links, codes or account identifiers in committed evidence; an exact commit; verified cleanup. KAN-74 asks for recovery to be mapped to the matrix layers, so the record adds matrix rows.
- **Hosted facts on record (to re-read, not to trust):**
  - FV-A1 (2026-11-21): email OTP expiry 3600 s; emails 30/h; minimum interval per user 60 s; magic links and email OTP later turned off by the owner;
  - 2026-11-28: Auth v2.199.0;
  - 2026-11-30: Site URL `https://householdkit.app/pantryflow`; redirect URLs only `pantryflow://auth/callback` and `pantryflowtest://auth/callback`.
  - So `pantryflow://auth/reset` is **missing on hosted**. Without it, Auth falls back to the Site URL, and the link opens the website instead of the app.
- **Owner route (2026-12-04):** the phone artifact is the Play build 0.1.3 (versionCode 5, H1 and H2) through internal testing, not a hosted verification APK.

## Owner decisions (2026-12-04)
| # | Decision |
|---|---|
| D1 | Hosted gets only `pantryflow://auth/reset`, not the test scheme `pantryflowtest://auth/reset`. The test app never talks to hosted in this package. |
| D2 | **The expired link:** if the phone session runs longer than the OTP expiry (3600 s) anyway, a link requested at its start is opened at its end (R04 on hosted). Otherwise the older-link case (S5) plus the local R04 test stand as the evidence, and the record says so. |
| D3 | Unredeemed recovery codes stay in hosted `auth.flow_state` after the owner deletes the test account in the dashboard. OD-B7 (a) covers only in-app deletion (KAN-58). The record gives the count; no extra deletion. |
| D4 | **No Maestro run:** this package changes no app code, only the version number. The version PR's Android CI run covers the flows. This is an owner exception to the one-run-per-package rule. |
| D5 | **Optional TalkBack check** of Forgot password and the reset screen in the same phone session, as evidence for KAN-64. |

## Estimates (metrics pilot; presented 2026-12-04T12:11+01:00 before any work; agent runtime, usage-limit waits excluded)
| Task | Scope | Estimate |
|---|---|---|
| 1 | Version 0.1.3 (versionCode 5), this plan, gate, PR | ~10 min |
| 2 | Hosted read from owner screenshots, record | ~10 min |
| 3 | Hosted redirect URL change (owner), read-back | ~5 min |
| 4a | Review of `d2da845..main` before the build (added 12:30, owner) | ~30 min |
| 4 | AAB build, inspection, 16 KB check, release record; upload record | ~25 min |
| 5 | Phone session: checklist, live support, hosted read-only SQL | ~30 min |
| 6 | Cleanup read-back, record PR with matrix rows, Sonnet review, KAN-56 comment | ~40 min |
| **total** | | **~2 h** of tasks; **~2½ h** with controller work (range 2–3½ h); **~3 h** with task 4a |

**Owner time (expected):** 60–75 min (screenshots ~10, redirect change ~5, upload and release ~10, phone session 45–60).

**Measurement:** times come from `date`, git or file mtimes; subagent runtimes come from their notifications. Usage-limit waits are logged as `excluded_wait_min`. After closure: one CSV row for KAN-56 and one for `package-H3` in `docs/metrics/ticket-effort.csv`, with the owner's minutes.

## Global constraints
- **Branches:** `pantryflow/package-h3` from `origin/main` `067790f` (worktree `C:/pf26`) for this plan and the version change. The release record and the session record go on later docs branches.
- **Gate:** `npm run test:fast` exit 0 before every push. Stage explicit paths only.
- **Hosted:**
  - every dashboard change is made by the owner after its own go and read back from a screenshot;
  - agent reads are only `db query --remote=oiqteedkfwmcertgxqga --read-only` from an isolated workdir ([hosted CLI 3 guide](../testing/hosted-cli3.md)). Check the `Target:` line. They run only after the owner's go on the exact query text;
  - never `supabase config push`.
- **Release:** the AAB build, the upload and the release to testers each need their own explicit go ([runbook](../release-readiness/2026-11-27-android-release-build.md)). The builder runs from the clean build worktree with its own `node_modules`, at the merged main commit that carries the version change. The ledger refuses a used code.
- **Privacy (KAN-49, R14):** no passwords, codes, tokens, links, email addresses or full account UUIDs in the terminal, commits or records. UUIDs are shortened as in step 11. Query outputs stay in the scratchpad.
- **Accounts:** one disposable account at an address the owner controls, created in the Play app. The owner deletes it in the dashboard at the end.
- **Models:** the record review runs on Sonnet (docs only), per the global rules.

## Tasks

### Task 1: Version 0.1.3 (versionCode 5) and this plan
- [x] `pantry-flow/app.json` `version` 0.1.3 and `android.versionCode` 5; `package.json` and both `package-lock.json` version fields 0.1.3 (as `8d7791f` did for 0.1.2).
- [ ] Reconcile the gate/CI evidence for merged version/plan PR #172 in the release record. The merge establishes integration, not artifact/device qualification.

### Task 2: Hosted read (owner screenshots)
The owner shares cropped screenshots (no keys, no SMTP password, no user list) of:
- [ ] **Authentication → URL Configuration:** Site URL and redirect URLs.
- [ ] **Authentication → Emails → Reset password** template: subject and body. The link must use `{{ .ConfirmationURL }}`.
- [ ] **Rate limits:** emails per hour, minimum interval per user.
- [ ] **Email provider settings:** email OTP expiry; the magic-link/OTP state. Check that turning off magic links on 2026-11-21 doesn't block `/recover`. The real proof is the first recovery email in task 5.
- [ ] **Auth server version.**
- [ ] The controller transcribes the values into the session record (task 6).

### Task 3: Hosted redirect URL (owner change, its own go)
- [ ] The owner adds `pantryflow://auth/reset` to the redirect URLs (D1) and saves.
- [ ] Read-back from a screenshot: the list holds the two callback entries plus `pantryflow://auth/reset`, nothing else changed.

### Task 4a: Review of all changes since 0.1.2 (4), before the build
**Why:** 0.1.3 is the first release build that ships H1's recovery code (auth lock, marker, raw logout, reset screen, link routing) with Sentry on and the production scheme. H1 was reviewed as a branch and tested on test builds only.
- **Range:** `d2da845` (0.1.2 (4) source) to the main commit that will be built. App code: 49 files, ~2,200 lines outside tests (H1 #165, H2 #167, H2 follow-up #169; the rest is docs, metrics and tooling).
- **Reviewer:** an independent subagent on **opus** (the range changes auth), given the code and the spec, not the controller's conclusions.
- **Focus:**
  - release build vs test build: `redirectTo` and the scheme, `supabase-config.ts`, `+native-intent.tsx` routing of `pantryflow://auth/reset`;
  - privacy (R14): Sentry breadcrumbs, crash payloads and logs never carry reset URLs, codes, tokens or passwords (`crash-scrub.ts`, navigation breadcrumbs);
  - the spec rules that bind H1 (one lock, no exchange while signed in, raw-logout evidence only, the marker blocks tabs);
  - interactions between H2's layout changes and the auth screens;
  - anything that differs between hosted Auth (v2.199.0) and the local v2.198.0 the tests ran on.
- [ ] Findings triaged by the controller (verify each against the code before accepting). A real defect gets a fix PR before the build; anything else gets a ticket proposal for the owner.
- [ ] Short review note in the release record. **Stop: no build without the owner's go.**

### Task 4: AAB 0.1.3 (5)
- [x] **Go 1, build:** `node scripts/build-release.cjs` (JAVA_HOME = Android Studio's jbr) at the merged main commit from task 1. Record the ledger entry, the SHA-256, the signer, the manifest and permissions, Sentry uploads, and the 16 KB check (`llvm-readelf -lW`). Release record `docs/release-readiness/2026-12-0x-release-0.1.3-5.md`, as for 0.1.2 (4).
- [x] **Go 2, upload; go 3, release:** the owner reported Play upload and publication in the [release record](../release-readiness/2026-12-05-release-0.1.3-5.md). The planned track was internal testing; the owner report did not specify the actual track or rollout.
- [ ] Owner installation check: version 0.1.3 shown and Play Protect warning outcome recorded.

### Task 5: Phone session (Play build 0.1.3, hosted)
Preparation: a checklist `docs/testing/2026-12-0x-kan-56-phone-checklist.md` with the steps below, the expected outcome per step, and the read-only SQL text (step 11's [`readback.sql`](../release-readiness/step-11/readback.sql), unchanged) for the owner's go.

| # | Scenario | Expected (spec) |
|---|---|---|
| S1 | Register a new account; open the confirmation link | Signed in to the pantry list (sign-up confirmation regression) |
| S2 | Signed out: Forgot password, request; open the link with the app in the background (warm) | Reset screen; new password saved; sign-out everywhere proven; sign-in with the new password works, the old one fails (R03, R16) |
| S3 | Request; force-stop the app; open the link | Same as S2 from a cold start (R03, R16) |
| S4 | Open the S2 link again | LinkInvalid, no session, no recovery UI (R04, used link) |
| S5 | Request twice (60 s apart); open the older link | `reset_link_expired`, nothing exchanged (R08, FV-A3 on hosted); the newer link works |
| S6 | `adb shell am start -d "pantryflow://auth/reset?code=<made up>"` | LinkInvalid, no session (R04, malformed link) |
| S7 | Open a valid link; force-stop before submitting; reopen the app | The reset screen comes back (RecoveryPending); nothing routes to the tabs (R09) |
| S8 | Signed in, open this account's link | ActiveSessionBlock without the Change password pointer (H4); the session is unchanged (R07 as in H1, R16, OD-A3) |
| S9 | Per D2: a link older than 3600 s | `reset_link_expired` (R04 on hosted) |
| S10 | Optional, D5: TalkBack on Forgot password and the reset screen | Every control named; state changes announced once |

- [ ] Email delivery times (request to arrival) are recorded per request.
- [ ] **Hosted read-only SQL** (after the go on the exact text): after S2 or S3, before signing in again, `auth.sessions` and `auth.refresh_tokens` for the account are 0 (the global sign-out on hosted); `auth.flow_state` rows per request; `auth.one_time_tokens`.
- [ ] Watch the rate limits: about 7 recovery requests plus 1 confirmation stay under 30/h. The 60 s per-user interval is respected.

### Task 6: Cleanup and record
- [ ] The owner deletes the test account in the dashboard. Read-back: 0 everywhere except the `auth.flow_state` rows of unredeemed codes (D3: count recorded, not deleted).
- [ ] Record `docs/testing/2026-12-0x-kan-56-hosted-recovery.md`: the hosted read, the redirect change, the scenario results with times, SQL results (shortened), D2's outcome, cleanup, and limitations (iOS under KAN-47).
- [ ] Coverage matrix rows for S1–S9 (KAN-74 mapping).
- [ ] Sonnet review of the record; fixes; gate; PR.
- [ ] KAN-56 comment (preview, then `--apply` with the owner's go); Fertig only with the owner's explicit go. CSV rows after the merge.

## Out of scope
- The in-app Change password and the hosted `update_password_require_current_password` (H4, KAN-181).
- The test scheme on hosted (D1); any other hosted setting; email template wording changes (any finding is reported, not changed).
- iOS (KAN-47, deferred).
- App code changes. A defect found on the phone gets a ticket and its own decision.
