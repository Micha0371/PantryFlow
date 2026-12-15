# Activating in-app account deletion on hosted — record (2026-12-15, ACTIVATED)

**Status:** ACTIVATED 2026-12-15 (barrier open since about 02:20). KAN-59 I-c Task 20 (risk tier H).
Step lines were written as each step happened.

Labels only: accounts are E (deleted in this run) and S (control, never changed); no UUID, email, token, project
ref or code value appears in this record. Raw outputs are in the ignored evidence folder
`pantry-flow/.verification/hosted-00007-00008/` of the main checkout (`t20-<step>-<file>.out`).

## Go

- **Go 6, 2026-12-15 01:56 local (owner):** "Go for Task 20 as in `go-request-task20.r1.md` (SHA-256
  `04cdef1acc41ff96c157effdf2c5563833f44fd63c3778fc13a6f70e8c7dbeea`)." The go request is a local working file;
  its SHA-256 pins the reviewed text (sections 1-14).
- **Short go form (owner decision 2026-12-14 23:52):** this sentence replaces the go request's section 9 wording;
  no step, abort rule or re-pause changed. The go applies to 2026-12-15 and lapses at midnight. No fixed un-pause
  time: the agent reports Part A done and the owner un-pauses when ready (the gap rule applies); hard clock = the
  un-pause time + 45 minutes. By naming the request, the go includes: the covered steps (Parts B to E), the known
  consequences (E is deleted for good; three real ledger mails are sent; after E's run deletion stays open for every
  account on a build with the deletion entry), the acceptance of the eight Task 17 rows and the four owner
  statements below, and the answers Q1 yes, Q2 (b), Q3 yes. The agent asks the owner once, right before the
  un-pause, to confirm the re-pause statement is staged.
- **Build:** `pantryflow-0.1.4-6-dffbce3.aab`, SHA-256
  `44f576518910fe69859b931ec546ebc7e5acede14e49f41b1e962e6c7b0913b1`, `com.householdkit.pantryflow` 0.1.4 (6),
  deletion entry on (release record `docs/release-readiness/2026-12-14-release-0.1.4-6.md`), side-loaded on the
  owner's phone in Task 19b. Not uploaded to Play.
- **Deployed function tree:** `delete-account` `976ed19d99fa04701c09d5d71d455676255c6362` (Task 16 record).

## The eight Task 17 rows, accepted by name (owner, 2026-12-15)

Labels verbatim from the Task 17 result table of `docs/testing/2026-12-07-hosted-00007-00008.md`. This acceptance
is the owner's waiver of the overview §5 activation gate "every post-deploy check above has passed" for these rows.

1. FV-B6 rate-limit keying: "not run (the owner named no method)"
2. FV-B8 pool check: "not run (needs a lock held on hosted, which needs direct database access)"
3. FV-B8 long invocation: "not run (same reason); the printed `ms` values are recorded (phase 8)"
4. FV-B10 `details`: "not run on hosted (no safe hosted trigger; the local proof stands)"
5. FV-B4 other-project token: "not run (the script holds none)"
6. FV-B4 `is_anonymous`: "not run; not applicable: anonymous sign-ins OFF (Task 14 script false)"
7. FV-B7 retention: "not run (only the documented 24 hours is recorded, nothing is observed)"
8. FV-B7 sender domain: "passed, deviation recorded per owner decision 4"

## Owner statements (2026-12-15, with the go)

1. **Daily ledger check:** run by the owner, logged on tab 2 of the support log.
2. **Disclosure follow-up:** the site pages state Confirming disclosures 1 and 3 and the support address, but not
   disclosure 2 (other devices lose access within an hour; offline copy until they reconnect) nor the in-app route.
   Accepted as a site follow-up once the build is available through Play.
3. **Function version basis:** the Task 16 record holds no function version or updated-at. A11's basis is
   "1 deployment, deployed 2026-12-08, Verify JWT on", plus A2's tree hash. Any second deployment stops the run.
4. **C1 disposition (owner decision 2026-12-14 19:37):** until the operator guide fix is merged, a guide section 7
   operator case runs only after a re-pause, so entry B keeps its paused "account gone" reading. The guide fix goes
   into the records PR of this task, which then checks the deploy-gate item "Section 7 entry B before activation".

## Steps

Times are local (CET) unless marked Z.

| Time | Step | Result | Output |
|---|---|---|---|
| 01:56 | B | Record skeleton pushed to `pantryflow/package-i-c-activation` (`585c602`, from `origin/main` `3f399ac`); `ls-remote` equal; pattern scan clean | this file |
| 01:56 | A1 | `git fetch`; agent shell `SUPABASE_*` count `0`; main checkout HEAD `260cc61`; the four hosted scripts equal `origin/main` (`3f399ac`, diff exit 0); CLI `3.2.0`; all six read files and `repause.sql` hash equal to the go request section 2. PASS | — |
| 01:56 | A2 | `delete-account` tree `976ed19d99fa04701c09d5d71d455676255c6362` at `origin/main` and at the main checkout HEAD. PASS | — |
| 01:58 | A3 | KAN-276 graph re-check: Deno 2.1.4 (official Windows zip, SHA-256 equal to its published sum), function folder copied outside the repo, new empty `DENO_DIR`, `deno info --lock --config deno.json index.ts` exit 0; lock lists exactly the 10 versions of the 2026-12-13 register entry (`@supabase/supabase-js`, `auth-js`, `functions-js`, `postgrest-js`, `realtime-js`, `storage-js` 2.119.0, `@supabase/phoenix` 0.4.5, `tslib` 2.8.1, `iceberg-js` 0.8.1, `jose` 6.2.16); OSV batch query 01:58: 0 advisories for each. No hosted access. PASS | scratch, outside the repo |
| 01:59 | A4 | Form R `paused.sql` (hash ok): `Target:` production; `admission|rows|1`, `paused|t`, `rls_active|f`. PASS | `t20-A4-paused.out` |
| 01:59 | A5 | Form R `cron-job.sql`: `ctx|rls_active|job=f|run_details=f`; `jobs|total|1|named|1`; schedule `0 * * * *`, command `SELECT private.purge_orphan_flow_states()`, `active=t`; `runs|succeeded=168|failed=0`, last success 00:00Z (within two hours). PASS | `t20-A5-cron-job.out` |
| 01:59 | A6 | Form R `request-rows-t20.sql`: `rls_active|f`, `param|disposable|1|exempt_fenced|0`, total/pending/disposable/violating `0/0/0/0`. PASS | `t20-A6-request-rows-t20.out` |
| 01:59 | A7 | Form R `slot-count.sql`: `slots|total|0`, `unexpired|0`. PASS | `t20-A7-slot-count.out` |
| 01:59 | A8 | Form R `window-state-e.sql`: `rls_active_any|f`; E and S `auth_user=1|profile=1|households=1|memberships=1`, `req|E|none`, `req|S|none`; **E `items=0|shopping=0|items_by=0|shopping_by=0`: deviation** (oracle `>=1`; go request section 3 item 3). Owner adds one pantry and one shopping item as E; A8 is read again | `t20-A8-window-state-e.out` |
| 02:00 | A8b | `check-hosted-deletion.cjs --accounts E --ids`: exit 0, `PASS E`; the id equals E in `window-state-e.sql` (script comparison, not printed). PASS | `t20-A8b-check-hosted-deletion.out` |
| 01:59 | A9 | Form R `eligibility-census.sql`: 20 lines, `supabase_read_only_user`, `transaction_read_only=on`, all `rls_active` `f`; equal to the census record line for line except `now_utc`: users total 10, eligible 10, five ineligible codes 0, ineligible 0, `households|multi_member|0`, `check|classified_equals_total|PASS`. PASS | `t20-A9-eligibility-census.out` |
| 01:59 | A10 | `migration list` (hosted read): `Target` production; local = remote, exactly 00001-00008. PASS | `t20-A10-migration-list.out` |
| 02:02 | A8 (re-read) | After the owner added items as E: still E `items=0|shopping=0|items_by=0|shopping_by=0` (everything else as before). Deviation stands; no un-pause | `t20-A8r-window-state-e.out` |
| 02:07 | A8 (re-read 2) | E `auth_user=1|profile=1|households=1|memberships=1|items=1|shopping=1|items_by=1|shopping_by=1`, `req|E|none`; S `auth_user=1|profile=1|households=1|memberships=1|items=0|shopping=0|items_by=0|shopping_by=0`, `req|S|none` (the S baseline for D5); `rls_active_any|f`. PASS | `t20-A8r2-window-state-e.out` |
| 02:10 | A1b | Owner, own PowerShell in `pantry-flow`: `SUPABASE_*` count `0` (owner: "all as expected"). PASS | — |
| 02:10 | A11 | Owner, dashboard: `delete-account` 1 deployment, deployed 2026-12-08, Verify JWT on (owner: "all as expected"). PASS | — |
| 02:10 | A12 | Owner, dashboard secrets (names only): the five `PF_*` names present, `PF_LEDGER_URL` absent (owner: "all as expected"). PASS | — |
| 02:10 | A13 | Owner, dashboard: Free plan, no backups, no PITR (owner: "all as expected"). PASS | — |
| 02:10 | A14 | KAN-224 `check-hosted-deletion.cjs --paused-smoke S` (01:10:45Z): exit 0; no-authorization 401 `other`, anon-bearer 401 `unauthenticated`, tampered-token 401 `other` (equal to Task 16); authenticated ticket **503 `maintenance`** (the function answered); `PASS paused-smoke: all calls as expected`. PASS | `t20-A14-check-hosted-deletion.out` |
| 02:10 | A16 | Form R `paused.sql`, `request-rows-t20.sql`, `slot-count.sql` again: `paused|t`; request rows `0/0/0/0`; slots `0/0`. The smoke changed nothing and released its slot. PASS | `t20-A16-*.out` |
| 02:13 | A15 | Owner, dashboard: `delete-account` function log empty for the A14 call (as in Go 4). Project logs show the A14 sequence 02:10:44-46: password sign-in, JWKS, `/auth/v1/user`, RPC `pf_deletion_call_claim` 200, `pf_deletion_issue_ticket` 400 with `P0001 PF_DELETION_PAUSED`, `pf_deletion_call_release` 200, sign-out: the function answered at the barrier and released its slot. D-L is "not observable" (owner Q3); the RPC lines are the stand-in. Log view reaches back at least to 02:04 (the screenshot range). Recorded | owner screenshot, not stored |
| 02:16 | A15 (addendum) | Owner, dashboard Logs (unified, filter Log Type = Edge Function, range "Last 60 minutes"): 4 rows for `/functions/v1/delete-account/ticket`, three 401 at 02:10:45 and one 503 at 02:10:46, equal to A14. This view shows the HTTP status per call, not the function `code`; for D-L it is a stand-in together with the RPC lines | owner screenshot, not stored |
| ~02:22 | C1 | Owner, own PowerShell in `pantry-flow`, form W positional `UPDATE public.account_deletion_admission SET paused=false WHERE id=1`: consent prompt shown, `Target:` the production project, answered Yes in person; exit 0 (re-pause staged in the SQL editor, owner confirmed). Within 30 min of A14 (02:10) | owner shell |
| 02:23 | C2 | Form R `paused.sql` (01:23:11Z): `admission|rows|1`, **`paused|f`**. Un-pause time (read-back minus 3 min) **02:20**; hard clock **03:05**, read back to the owner | `t20-C2-paused.out` |
| 02:25 | D1, D1b | Owner, phone (side-loaded 0.1.4 (6), signed out before): signed in as E by typing; Settings email compared by eye with E's roster email: equal. PASS | — |
| 02:25 | D2 | Owner, phone: Settings, "Delete account in the app", password, delete: "Your account was deleted" screen at 02:25. PASS | — |
| 02:25 | D4 | Form R `paused.sql` (01:25:42Z): `paused|f` (still open). PASS | `t20-D4-paused.out` |
| 02:25 | D5 | Form R `window-state-e.sql` (01:25:43Z): `rls_active_any|f`; E `auth_user=0|profile=0|households=0|memberships=0|items=0|shopping=0|items_by=0|shopping_by=0`, `req|E|none`; S equal to A8 (re-read 2). E held 1 pantry and 1 shopping item before (A8), so the item zeros are evidence; the household, item and shopping zeros also follow by construction once E's only household is gone (plan.md:1767). PASS | `t20-D5-window-state-e.out` |
| 02:25 | D6 | Form R `request-rows-t20.sql`: `rls_active|f`, `param|disposable|1|exempt_fenced|0`, `0/0/0/0`; `slot-count.sql`: `0/0`. PASS | `t20-D6-*.out` |
| 02:25 | D6b | Form R `cron-job.sql`: job present, same schedule and command, `active=t`; `runs|succeeded=169|failed=0`, last success 01:00Z. PASS | `t20-D6b-cron-job.out` |
| — | D8 | Not run: no second device signed in as E (owner, section 3 item 7) | — |
| 02:25 / 02:34 | D3 | Owner, ledger mailbox: `intent-<g_E>` (kind `intent`), `outcome-<g_E>` (kind **`committed`**), `account-deleted-<E>` (kind `account_deleted`), all at 02:25, within three minutes of the D2 screen; Resend's sent list: all delivered. Agent script check: the `account-deleted` UUID equals E in `window-state-e.sql`; intent and outcome carry the same generation `g_E`, equal to the function log's `request_id`. PASS | `t20-D3-subjects.txt` (ignored; values only there) |
| 02:34 | D-L | Owner, dashboard Logs (Edge Function), rows since the un-pause: `POST /functions/v1/delete-account/ticket` 200 at 02:25:16 and `POST .../request` 200 at 02:25:17, nothing else. The row details hold the function's own log lines (one execution, deployment suffix `_1`): boot, `{"code":"ticket"}` 01:25:16.936Z, `{"code":"deleted"}` 01:25:17.899Z. Observable after all (the event details, not the function's Logs tab, show them): exactly one `ticket`, then `deleted`; no re-pause or stop code. PASS | owner log JSON, not stored |
| 02:34 | D9 | Owner, ledger check of guide §3 since the un-pause, without the one-hour filter (Resend's sent list, then the mailbox): exactly one `intent-*` (`g_E`) with its `outcome-<g_E>` kind `committed`, and `account-deleted-<E>`; nothing else. PASS | — |
| 02:34 | D10 | Owner, Sentry, PantryFlow, release `com.householdkit.pantryflow@0.1.4+6`, since the un-pause: no new issue. PASS | — |
| 02:35 | D7 | Owner, phone: sign-in as E with the same email and password: refused. PASS | — |
| 02:35 | Activation | D1-D7 (D1b included) passed before the hard clock 03:05; D6b, D9, D10 passed; D-L passed (observable). D8 not run (no second device). **E's run is inside its oracle: the barrier stays open.** | — |
| 02:35 | E | Main checkout HEAD read again: `260cc61` (unchanged). Secret and e-mail pattern scan over this record: clean. Pushed | — |

## Result

**Activated 2026-12-15.** The admission barrier was lifted at about 02:20 (owner, C1) and stays open (`paused = f`).
E deleted its account in the app at 02:25: the server committed the deletion (D5 zeros, the three ledger mails with
`committed`, the function codes `ticket` then `deleted`), E's sign-in is refused, S and every other account are
untouched, no request row or call slot is left, and the cleanup job runs.

Findings for the owner:

- **Function log visibility (KAN-224):** the `delete-account` Logs tab stayed empty (as in Go 4), but the unified Logs
  view (filter Edge Function) shows each call with its status, and its event details hold the function's own
  `{"code": ...}` lines. Function codes are observable that way.
- **A8 first read:** E held no items at the first read; the owner's first additions did not reach the database
  (cause not determined); the second additions did (A8 re-read 2). No effect on the run.

Next, each with its own go: the records PR (this record, the guide section 7 entry B fix and the deploy-gate item,
the Task 17 row acceptance note, the census lines); Go 7 (Play upload); the first daily ledger check on 2026-12-16,
logged on tab 2; the Play copy reinstall date. Until the Play copy is back, sign in on the side-loaded build only for
a named purpose, never as S or another account to keep.
