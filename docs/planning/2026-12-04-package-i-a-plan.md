# Package I-a (KAN-57 close-out) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: APPROVED scope (owner, 2026-12-04 ~06:10, "going with your recommendations").**
- **Sources:**
  - the I-a plan presented on 2026-12-04;
  - deletion spec and overview v0.11.5 (re-read at main `067790f`);
  - KAN-57 (re-read: Backlog, 2 comments, last 2026-11-20).
- **Branch:** `pantryflow/package-i-a` (worktree `C:/pf25`) from `origin/main` `067790f`.
- **Docs and evidence only.** No migration, no app code, no hosted change.

**Goal:** close the remaining feasibility and decision gaps of the deletion design. The result is spec v0.12, ready for the owner's approval of KAN-57, with a one-page approval summary.

## Owner decisions (2026-12-04)
| # | Decision |
|---|---|
| 1 | **OD-B3 accepted:** 5 deletion requests per user per 24 h; a **5-minute** in-flight window. The spec used 2 minutes (§5.1 ISSUE_TICKET, §5.3 two devices, D09); v0.12 changes all three to 5 minutes, and the summary flags it. |
| 2 | **Go for the local throwaway rounds:** the D25 extension, plus Edge FV-B4, B6 and B8 with a throwaway function. |
| 3 | **Go for hosted read-only SQL:** FV-B3, and FV-B1/B9/B10 by privileges. **The exact queries are shown to the owner before running**; they run only after the owner's go on that text. |
| 4 | **Moved to I-c as post-deploy checks:** the "it actually runs" parts of hosted FV-B1, B9 and B10, and FV-B4 at the hosted Edge gateway. |
| 5 | **FV-B7 (Resend idempotency) moves to I-c.** No Resend account, domain or key is set up now. |
| 6 | **Codex evidence review of v0.12:** the controller writes a review brief, and the owner runs Codex (as for v0.7 to v0.11.5). OD-B5a (how often to check for `ledger_failed`) goes into the summary as an open owner decision. |
| 7 | **No Maestro run** for this docs-only package. This is an owner exception to the one-run-per-package rule. |

**Also fixed in v0.12 (found in the re-check):**
- Overview §4 shows OD-B4 and OD-B7 as "Open", although the 2026-11-26 appendix records the owner's decisions. The table rows get those decisions; OD-B7 keeps its verification condition.
- FV-A1 is done (record `docs/testing/2026-11-21-hosted-auth-read-fv-a1.md`), but the overview header and §3 still list it as open. One gap remains: the hosted access-token lifetime wasn't captured (OD-A8 keeps 3600 s). The owner reads it in the dashboard at the hosted step (task 3).

## Estimates (metrics pilot; recorded 2026-12-04T06:20+01:00 before the first dispatch; agent runtime, owner waits excluded)
| Task | Scope | Estimate |
|---|---|---|
| 1 | Round 4a: D25 extension, local stack | ~2 h |
| 2 | Round 4b: Edge FV-B4/B6/B8, local stack with a throwaway function | ~3 h |
| 3 | Hosted read-only SQL: queries, owner go, run, record | ~1 h |
| 4 | Spec and overview v0.12, approval summary | ~2 h |
| 5 | Codex brief (~30 min); response to Codex (~1 h) | ~1½ h |
| package | final review (sonnet), fix wave, gate, PR, CI | ~1 h |
| **total** | | **~10½ h** (range 9–12½ h; up to ~16 h with the H1 calibration) |

**Note (owner, 2026-12-04 ~06:40, after recording):** the "up to ~16 h with the H1 calibration" bound is void. H1's figures included inactivity while waiting for usage-limit resets. The recorded estimates above stay unchanged for calibration. Usage-limit waits in this package are logged as `excluded_wait_min`; the first was ~06:2x to 06:31.

**Measurement:** times come from `date`, git or file mtimes; agent runtimes come from the subagent notifications. After closure: one CSV row for KAN-57 and one for `package-I-a`.

## Global constraints
- **Isolation of local rounds:**
  - each round runs its own disposable stack with a unique project id (`pf-fv4a-20261204`, `pf-fv4b-20261204`) and its own port range (58xxx, 59xxx);
  - each runs in an isolated workdir outside the repository (`C:/pffv4/...`);
  - the rounds never touch `pantryflow-tests` (543xx) or any other container;
  - they run **one at a time** (low RAM);
  - teardown with `supabase stop --no-backup` for that project id only, then 0 matching containers, volumes and networks;
  - identity checks before start, before teardown and after.
- **Secrets:** never printed. `supabase start/status/stop` output goes to files that are never read or printed; keys are read only into memory by scripts. No `.env`, `kong.yml`, `docker inspect` or connection strings are printed. Run a key-pattern scan over the evidence before committing.
- **Repository:** experimental SQL and scripts stay outside the repository. Only the evidence notes and sanitized SQL prototypes (`docs/testing/evidence/`, labelled "prototype, not a migration") are committed. **No file under `pantry-flow/supabase/`** changes.
- **Hosted:** only `db query --remote=oiqteedkfwmcertgxqga --read-only` from an isolated workdir, as in `docs/testing/hosted-cli3.md`. Check the `Target:` line. The controller runs it, never a subagent. Run only after the owner's go on the exact query text.
- **Results:** local results stay labelled local, and hosted results hosted. Demonstrated behaviour is kept apart from provider or documentation claims.
- **Gate:** `npm run test:fast` exit 0 before push (docs guards). Stage explicit paths only.
- **Models:** round subagents and doc writers on sonnet; the final review on sonnet (docs-only branch).

## Tasks

### Task 1: Round 4a, the D25 extension (local)
**Spec under test:** v0.11.5 §4.2 (prefix table), §5.1 ENSURE_ROW, D25 "Open".
**Prototype base:** `docs/testing/evidence/2026-11-19-fv3b-deletion-protocol.sql`. Adapt it to v0.11.5:
- the request table's FK is named `account_deletion_requests_user_fk`;
- ENSURE_ROW catches `foreign_key_violation`, reads `GET STACKED DIAGNOSTICS` `CONSTRAINT_NAME`, `TABLE_NAME` and `SCHEMA_NAME`, and re-raises only its own constraint on `public.account_deletion_requests` as `P0001 PF_DELETION_ACCOUNT_GONE`;
- every other error propagates unchanged;
- the IN_PROGRESS window is 5 minutes (OD-B3).

- [ ] **A1:** `PF_DELETION_ACCOUNT_GONE` arrives through PostgREST as `P0001` with its message from each of the three wrappers: issue, admit and FENCE_ALL. The user is deleted between steps through the real `pf_delete_own_account`.
- [ ] **A2, controls that must stay raw `23503`:**
  - a scratch table with an FK to `auth.users`, through an insert and through an RPC;
  - a **same-named constraint `account_deletion_requests_user_fk` on an unrelated table** (another schema or table name);
  - a constraint whose name contains the name as a substring.
- [ ] **A3:** message-language independence. Raise the same violation under a non-English `lc_messages`, if the image ships that locale; otherwise record that it couldn't be shown. The classification must not change.
- [ ] **A4, OD-B3 regression:**
  - the 6th admission inside 24 h gets `PF_DELETION_RATE_LIMITED`, and the window resets after 24 h (time moved through the row's `attempts_window_start`, not the clock);
  - ISSUE_TICKET on a `pending` row with `started_at` 4 min ago gets `IN_PROGRESS`, and with 6 min ago it supersedes.
- [ ] **A5:** regression of the full v0.11.5 prefix table (round-3 D25 set) against the adapted prototype.
- [ ] **Evidence:**
  - `docs/testing/2026-12-04-account-lifecycle-feasibility-round4a.md` (header, case table with expected / observed / verdict, discrepancies against v0.11.5, cleanup evidence);
  - the prototype `docs/testing/evidence/2026-12-04-fv4a-deletion-protocol.sql`.
- [ ] Controller verification (independent of the report): key scan, cleanup, raw outputs against the verdicts. Commit `docs(testing): round 4a, D25 ACCOUNT_GONE extension and OD-B3 limits (KAN-57)`.

### Task 2: Round 4b, Edge FV-B4, FV-B6 and FV-B8 (local, throwaway function)
**Setup:**
- a disposable stack with the edge runtime enabled and the round-4a prototype applied;
- one throwaway function `fv-probe` in the isolated workdir, never in the repository's `supabase/functions`;
- `verify_jwt = true`;
- it uses supabase-js 2.119.0 from the main checkout's `node_modules` by absolute path or an `npm:` import; no install into the repository.

- [ ] **FV-B4, verified claims at the gateway and in the function:**
  - the gateway refuses a missing, tampered or other-project token;
  - the function verifies the same token itself (JWKS or `getClaims`) and reads `iss`, `aud`, `role`, `exp`, `is_anonymous`, `sub`, `session_id` and `amr`;
  - after a refresh, `amr` `password.timestamp` is unchanged while `iat` changes;
  - a new sign-in gives a new timestamp;
  - a recovery or OTP session has no `password` entry;
  - a signed-out session gives `getUser` 403 `session_not_found`, and a deleted user gives 403 `user_not_found`;
  - **the §3 check table is implemented once in the probe and run as a matrix:** 300 s boundary, +60 s skew, `iat` ignored.
- [ ] **FV-B6, rate-limit keying:**
  - local `sign_in_sign_ups` limit set low (e.g. 5 per 5 min) in the throwaway config;
  - compare direct sign-ins from the host with sign-ins sent from inside the function: separate or shared buckets;
  - whether a client-supplied `X-Forwarded-For` (and the configured rate-limit header) changes the key;
  - record which source address Auth sees.
  - Hosted keying stays a provider assumption (documentation reference, no hosted test).
- [ ] **FV-B8, fence lock timeout inside an invocation:**
  - hold a guarded delete's row lock (a direct pg session inside `pf_delete_own_account`'s transaction, paused before commit);
  - invoke the function, which calls FENCE_OWN and FENCE_ALL through PostgREST: the 5 s `55P03` and the 8 s `57014` arrive inside one invocation;
  - measure the total time against the local edge wall-clock and CPU limits;
  - note what PostgREST's pool does under three parallel invocations.
  - Record the local values; the hosted values (authenticator timeouts) come from task 3, and the hosted invocation limits stay an I-c check.
- [ ] **Evidence:**
  - `docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md`;
  - the probe source as `docs/testing/evidence/2026-12-04-fv4b-probe.ts` (prototype, not a function of the app).
- [ ] Controller verification as in task 1. Commit `docs(testing): round 4b, Edge freshness claims, limiter keying, fence timeouts in a function (KAN-57)`.

### Task 3: Hosted read-only SQL (FV-B3, FV-B1/B9/B10 privileges)
- [ ] Write `docs/testing/evidence/2026-12-04-hosted-deletion-read.sql`, catalog reads only, no user rows:
  - **FV-B3:** every FK from `auth.*` to `auth.users` with its `ON DELETE` action; `auth.flow_state` has no FK; the Auth migration version.
  - **FV-B1:** the owner of `auth.users`; `has_table_privilege('postgres', 'auth.users', 'TRIGGER')`; existing triggers on `auth.users` (names and functions only).
  - **FV-B9:** `has_table_privilege('postgres', 'auth.users', 'DELETE')`; schema usage on `auth`; whether `private` exists and who owns it.
  - **FV-B10 and FV-B8 settings:** the `rolconfig` of `authenticator`, `anon`, `authenticated` and `service_role` (statement and lock timeouts; `pgrst.db_schemas` if present); default privileges for `anon` and `authenticated` in `public`.
  - **OD-B7 (optional, aggregate only):** the `auth.flow_state` row count and the age of the oldest row. That shows whether the 24 h cleanup runs. No ids or user data.
- [ ] **STOP:** show the owner the exact file text. Wait for the go. Ask the owner to read the access-token lifetime in the dashboard (FV-A1 gap).
- [ ] Run from an isolated workdir with `--read-only`, an absolute `--file` and a `Target:` line check. Record in `docs/testing/2026-12-04-hosted-deletion-read.md`, with hosted results separate from local ones.
- [ ] Commit `docs(testing): hosted read-only catalog read for deletion FV-B1/B3/B9/B10 (KAN-57)`.

### Task 4: Spec and overview v0.12, approval summary
- [ ] **Deletion spec v0.12:**
  - OD-B3 accepted (5 / 24 h, 5-minute window; 2 → 5 min in §5.1, §5.3 and D09);
  - D25 closed or qualified by round 4a;
  - FV-B1/B3/B9/B10 hosted status from task 3, with the "runs" parts moved to I-c;
  - FV-B4/B6/B8 local status from round 4b, with the hosted parts in I-c;
  - FV-B7 moved to I-c;
  - §8 FV table updated.
- [ ] **Overview v0.12:**
  - header "Remaining before implementation authorization" rewritten;
  - §3 status: FV-A1 done, with the access-token gap or its value;
  - §4 rows: OD-B3 accepted; OD-B4 decided (90 days after case closure, subject to legal review); OD-B7 decided (no extra privileged deletion), with its verification open (hosted cleanup or KAN-77);
  - **Outcome (2026-12-04):** the hosted read showed overdue rows, so the cleanup is not confirmed (wording per the Codex review, V12-3), and OD-B7 was reopened for a new owner decision (spec v0.12 R-2b).
  - §5 sequence: an I-c post-deploy check list (hosted FV-B1/B9/B10 runs, FV-B4 gateway, FV-B7, hosted FV-B8 invocation limits, D26).
- [ ] **`docs/planning/2026-12-04-kan57-approval-summary.md`**, one page for the owner:
  - what is approved by closing KAN-57;
  - what is not (implementation KAN-58, deploy KAN-59, hosted changes);
  - the decisions taken;
  - the open owner decisions (OD-B5a; the OD-B3 2 → 5 min change to confirm). **Outcome 2026-12-04:** OD-B5a daily during the beta and before any restore; 5 minutes confirmed; OD-B7 (reopened) decided as option (a), conditional;
  - the residual risks;
  - the I-c check list.
- [ ] Commit `docs(spec): account deletion v0.12, OD-B3, round 4 and hosted read evidence, approval summary (KAN-57)`.

### Task 5: Codex review brief, then response
- [ ] `docs/reviews/2026-12-04/README.md` brief:
  - the commit range;
  - the files to review;
  - the questions: do the round-4 results support the v0.12 claims; is anything local labelled hosted; are the I-c moves complete; are there contradictions between spec, overview and summary.
- [ ] **STOP:** the owner runs Codex and passes the result back.
- [ ] Response: v0.12.x fixes; record the review in the README. Commit per round.

### Final
- [ ] Final review (sonnet, docs-only), one fix wave if needed.
- [ ] `npm run test:fast` exit 0. Push; PR; CI. The owner merges.
- [ ] **Jira:** a KAN-57 comment with the result (preview, then `--apply`, with the owner's go). **KAN-57 → Fertig only after the owner approves the summary.**
- [ ] Metrics rows (KAN-57, `package-I-a`); ask the owner for human minutes.
- [ ] Cleanup: the `C:/pffv4` workdirs (keep evidence notes only), worktree `C:/pf25` after the merge (junction first, no `--force`).
