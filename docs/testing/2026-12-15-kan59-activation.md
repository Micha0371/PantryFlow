# Activating in-app account deletion on hosted — record (2026-12-15, IN PROGRESS)

**Status:** IN PROGRESS. KAN-59 I-c Task 20 (risk tier H). The admission barrier reads `paused = t` until the
owner's un-pause (Part C). Step lines are written as each step happens.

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
