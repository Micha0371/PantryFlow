# In-app account deletion: operator guide (KAN-58, KAN-59)

**Status: local draft, 2026-12-06; hosted status added 2026-12-11.** Written after package I-b, from the local implementation (migrations 00007 and 00008, the `delete-account` Edge function, the app flow). **Hosted status, 2026-12-11:** migrations 00007 and 00008 are applied, the secrets are set, the function is deployed, the paused smoke and the check window ran, and section 7 ran once on the disposable account X and passed with deviations (see the [run record](../testing/2026-12-07-hosted-00007-00008.md)). Self-service deletion is **not activated**, and what was not exercised on hosted is listed under "Not claimed". Every further hosted step below belongs to I-c (KAN-59 (verify deletion isolation and retention disclosures)) and needs its own owner authorization. The contract is the [deletion specification](../planning/2026-11-19-account-deletion-spec.md) (§4.3 pause-and-drain, §7 ledger and restore); this guide only orders the operator steps and links to it. The support-driven path for requests made outside the app was the [interim runbook](2026-11-21-interim-reset-deletion-runbook.md) B4 path; owner decision N4 (2026-12-08): in force from the merge of the guide-fix docs PR, real requests outside the app run section 7. Spec §7 "External deletion requests" governs the in-protocol variant.

## 1. Deploy paused; deploy is not activation

- Migration 00007 seeds `public.account_deletion_admission` with `paused = true`. While paused, issue-ticket, admission and the delete answer `PF_DELETION_PAUSED` (503 `maintenance` from the function). Fences and `/status` still work, because they skip the barrier.
- The app entry in Settings appears only in a build made with `EXPO_PUBLIC_ACCOUNT_DELETION=1`. A release build without the flag shows no in-app deletion; the web link stays.
- Only the owner lifts the initial pause, after the activation gate in the [lifecycle overview](../planning/2026-11-19-account-lifecycle-overview.md) §5 (every I-c post-deploy check passed, owner approval). The only exception is the I-c check window (overview §5): the owner lifts the pause for a named time on disposable accounts and re-pauses; that is not activation. A maintenance resume never activates self-service deletion. The operator procedure of section 7 is not a lift: it sets `paused = false` only inside its own transaction and restores the previous value before the commit, so no other session ever reads the barrier unpaused (owner decision 3, 2026-12-06).
- Do not disable the `BEFORE DELETE` guard trigger and do not delete from `auth.users` for a user with a request row (dashboard, Admin API or SQL): the guard refuses with `PF_DELETION_USE_FUNCTION`. The dashboard shows only the generic "Failed to delete user: Database error deleting user" for that refusal (seen 2026-12-11); it names neither the guard nor any other cause. This dashboard path remains only for test fixtures and owner-approved test or legacy accounts; owner decision N4 (2026-12-08): in force from the merge of the guide-fix docs PR, every real external deletion request runs section 7; before that the B4 dashboard path applied as written. If a real account without a request row was deleted outside the function (dashboard or Admin API, for example a legacy account approved by the owner), it still gets an `account_deleted` send for its UUID (section 4, step 3), because no function call sent one and the daily check cannot see the deletion otherwise.

### Deploy-gate checklist (every item before the owner lifts the pause)

- [ ] The hosted Auth version and the hosted privileges on `auth.flow_state` are re-read (separately authorized read, spec §7 OD-B7 criteria).
- [ ] **pg_cron on hosted (OD-1, orphan purge).** Where pg_cron is available, applying migration 00007 itself enables the extension and schedules the job at deploy; this is not a separate step. On hosted, a pg_cron install failure is only a WARNING in migration 00007: the migration still applies and **no purge job exists**. After the migration, confirm that the extension is installed and that exactly one job named `pf_purge_orphan_flow_states` exists with schedule `0 * * * *` and command `SELECT private.purge_orphan_flow_states()` (the pgTAP test "orphan purge is scheduled exactly once hourly when pg_cron is installed" is the local contract). If the extension or the job is missing, **do not activate**: enable pg_cron and re-run the schedule block of 00007, or get an owner decision for another disposition.
- [ ] **Hosted PostgreSQL major version is 17 or higher.** Migration 00008 uses `has_table_privilege(..., 'MAINTAIN')`, which exists only from PostgreSQL 17; on an older major it aborts (safely). Check the version before applying.
- [ ] **The hosted project signs with asymmetric keys.** The function's adapter accepts only ES256, RS256 and EdDSA (`adapter.ts`); on a project still using the HS256 shared secret every call answers 401. Confirm the signing keys and the JWKS before the deploy.
- [ ] **The function's hosted secrets are set by name.** `PF_SERVICE_SECRET_KEY` (a dedicated `sb_secret_` key created for this function, so it can be revoked on its own; the function never reads `SUPABASE_SERVICE_ROLE_KEY`), `PF_PUBLIC_AUTH_ISSUER`, `PF_LEDGER_API_KEY`, `PF_LEDGER_FROM` and `PF_LEDGER_TO`; `SUPABASE_URL` is platform-provided. `PF_LEDGER_URL` must be absent from the hosted secrets: unset, the function sends to the Resend API (`DEFAULT_LEDGER_URL` in `ledger.ts`), and a set value would send the intents and the Resend key elsewhere; the owner-run ledger scripts refuse an env file that sets it. Two files hold the `PF_LEDGER_*` values. The secrets file is the one used for `supabase secrets set`. The send file is the one the owner-run ledger scripts read; they parse only `NAME=value` lines, so it holds just the three `PF_LEDGER_*` lines in that form and no `PF_LEDGER_URL`. On 2026-12-11 the secrets file used `NAME: value` lines and the replay script refused it (the send script parses the same way; inferred from its code, not observed), so the send file was a separate copy. Both files hold the same three values and change together. This guide does not claim that `supabase secrets set` reads `NAME=value`. Keep both files in a folder where neither the folder nor any folder above it contains `.git`. A home folder that is itself a git repository refuses every location under it, so use another folder. Check with `git -C <folder> rev-parse` (expect 'not a git repository'). If `PF_SERVICE_SECRET_KEY` is missing or is not an `sb_secret_` key, the function answers every request 503 `try_later` and logs `config_missing` or `config_not_secret_key`. The service client sends the key in the `apikey` header only; the copy supabase-js adds as `Authorization: Bearer` is dropped in `adapter.ts`.
- [ ] **`deno check` of `adapter.ts` and `index.ts` is green in CI on the commit to deploy.** The two files run only in the real Edge runtime and are excluded from the app typecheck. The `fast` job of `.github/workflows/pantryflow-tests.yml` checks both with Deno 2.1.4 (`deno check --no-lock`, with `deno.json` as its config); confirm that step on the deploy commit instead of running it by hand. There is no `deno.lock`: the versions are pinned inline in `adapter.ts` and repeated in `deno.json`, and `pantry-flow/tests/deletion-edge-pins.test.cjs` keeps the two lists identical.
- [ ] **Every real external deletion request** (owner decision N4, 2026-12-08: in force from the merge of the guide-fix docs PR; before that the interim runbook B4 path) is executed only by the procedure in section 7 (owner decision 3, 2026-12-06; the pgTAP cases "operator deletion while paused ..." are the local contract). `/status` creates a request row even while paused; for that user dashboard and Admin API deletion are refused (`PF_DELETION_USE_FUNCTION`) and `private.delete_own_account` is behind the barrier. The guard never expires (spec N1), a row is removed only by the committed deletion, and users with a request row are deleted only through the function, so do not remove the row and do not disable the guard trigger.
- [ ] **Section 7 entry B before activation (post-activation note, 2026-12-12; section 7 step 8):** the "account gone" reading of entry B holds only while the barrier is paused; before the pause is lifted, entry B must tell an in-app deletion under another generation from g's own commit.
- [ ] The Resend setup and FV-B7 (idempotency) are done and a test intent was accepted: no ledger acceptance, no deletion.
- [ ] The other I-c post-deploy checks of the overview §5 have passed on disposable fixtures.
- [ ] The daily ledger check (section 3) is set up and has a named person and place for the log.

### Hosted rollout checklist (I-c Tasks 13 to 17)

Each hosted step needs its own owner go, and none of them is activation. The barrier stays paused throughout, except inside the check window of Task 17. Every hosted CLI command carries `--remote=oiqteedkfwmcertgxqga --workdir <isolated>`; check the `Target:` line before trusting any output.

- [ ] **Task 13, local pre-push.** PR 1 is merged and CI `database` is green on the exact `main` commit to push. The released-build write scan against the 00008 allowlist is clean. The isolated workdir holds exactly 00001–00008 from the committed blobs, with the SHA-256 of 00007 and 00008 recorded, no `.env`, no `SUPABASE_*` variables and nothing linked. The read-only SQL files and the `rollback-00008.sql` template are drafted. Local `paused` reads `t`. The one-file transaction of section 7 step 5 has run once through the local CLI target on fixtures (a success and an ineligible case); a CLI refusal is stop-and-report before Task 16. The disposable accounts S, N, C, D, E, A and B, and the section 7 rehearsal account X, are provisioned under their own go.
- [ ] **Task 14, hosted reads (read-only).** The ledger shows 00001–00006 applied and 00007, 00008 pending; the PostgreSQL major is 17 or higher; the Auth version and the `auth.flow_state` privileges are re-read; pg_cron availability is recorded; the 00008 guard verdict reads `PASS`. The plan and backup state is read in the dashboard and still reads "Free, no backups, no point-in-time recovery"; anything else is stop-and-report (see "Backups and restores" below). The eligibility census is recorded: a count of users per eligibility code and of households with more than one member; a non-zero ineligible count is an owner decision before activation, not an abort of the push. `--accounts SNCDEAB --ids` prints seven `PASS` lines, and `--signing S` shows ES256, RS256 or EdDSA; its `iss` is recorded as the value for `PF_PUBLIC_AUTH_ISSUER`. The before-snapshots are taken, the push dry run lists exactly 00007 and 00008, and `rollback-00008.sql` is completed and hashed.
- [ ] **Task 14b, emergency SQL.** `rollback-00008.sql` and `contain-guard.sql` are rehearsed on the local stack and reviewed; their hashes are recorded. Status on 2026-12-07: both are drafts, not yet rehearsed and not yet in the repository.
- [ ] **Task 15, push.** 00007 and 00008 go in one push with one consent prompt, answered by the owner in person, never with `--yes`. The read-back shows the ledger 00001–00008, `account_deletion_admission` as `(1, true)`, the guard trigger, the grants, exactly one cron job and 0 request rows. `node scripts/verify-hosted.cjs --run` passes with A and B. The owner deletes N in the dashboard, and it succeeds.
- [ ] **Task 16, secrets, deploy, paused smoke.** Section 7 with its identity challenge is on `main`. The secrets are set by name (item above) and `PF_LEDGER_URL` is absent. The function is deployed with `verify_jwt = true`, never with `--no-verify-jwt` and never with `--prune`. The paused smoke passes (below). Real requests kept the interim runbook B4 path until the switch (owner decision N4, 2026-12-08: in force from the merge of the guide-fix docs PR).
- [ ] **Task 17, check window.** The owner runs `node scripts/check-ledger-replay.cjs --env-file <the send file, outside any git checkout>` first (the send file is defined in the secrets item of the deploy-gate checklist); the pause is not lifted unless its first send is accepted. The owner lifts the pause for a named time. `--window-mapping D` runs first, so the Auth admin lookup on the apikey-only key is proven without a deletion (the paused smoke never reaches it); then `--window-delete C`, the refused dashboard deletion of D and `--window-delete D` run inside the window. On 2026-12-11 `--rpc-denied S` ran before the un-pause. The owner runs section 7 end to end on the disposable account X: identity challenge recorded as a fixture, fence, intent, the one-file step 5 through `db query --file`, the step 7 reads, the outcome and `account_deleted` sends. On 2026-12-11 this ran after the re-pause with the barrier paused (owner decision Q2, 2026-12-08), and on its own go, because the support-log check of the window failed (owner decision, 2026-12-11). The step-5 transaction opens the barrier only inside itself; that was not observed on hosted, because every read showed `paused = t`. The run passes when X is gone, the ledger mailbox holds `intent`, `committed` and `account-deleted` for X's generation, and `paused` equals its value before the run. The stale-token check on the deleted fixture C is part of `--window-delete C`: with C's access token held in memory from before its deletion, a select on the five app tables returns no rows and an insert is refused by row-level security (`42501`); it prints table names and verdicts only. One read-only read closes the window: a count of `storage.objects`; on 2026-12-11 it ran after the re-pause. The owner re-pauses at the hard clock time at the latest (rule below), `paused = true` is read back, and the ledger check of section 3 runs once without its one-hour filter. The result table lists every check as passed or as not run, with the reason.

### Backups and restores

- Hosted is on the Free plan with no backups and no point-in-time recovery (owner read FV-A1, 2026-11-21). Task 14 and the activation day re-read it.
- A plan upgrade, point-in-time recovery or a scheduled `db dump` of production creates a restore path that the deletion design does not yet contain. Before any of them is enabled, the restore rehearsal (V02, V02b, V02c of the coverage matrix) has run and a written containment step exists: the first SQL after a restore deletes all sessions and bans the selected UUIDs before any traffic reaches the restored project. Section 5 forbids the in-place restore of production.

### Preconditions outside the rollout (owner decisions, 2026-12-07)

- A written per-member repair procedure, with its test, is a precondition of any feature that can create a second member of a household (an invitation or a join). Until then the single-member rule stands: an account in a household with another member is refused (`extra_members`) and goes to the owner.

### Abort criteria for the hosted steps

- **Task 14 (stop, report, no push):** the ledger differs; the major version is below 17; a `flow_state` privilege is missing; the guard verdict is not `PASS`; a before-snapshot `acl|` line has a grantor other than the object's owner; the dry run lists anything else; the `Target:` line is wrong; the Auth version differs from the recorded one in a way that touches the FK set; the plan or backup read shows anything but "Free, no backups, no point-in-time recovery". pg_cron unavailable and HS256 signing are owner decisions, not aborts: the first blocks activation, the second blocks Task 16.
- **Task 15, 00007 fails:** its transaction rolled back. Stop. No retry, no `migration repair`.
- **Task 15, 00007 applied and 00008 fails:** paused, old grants. 00007 is frozen; 00008 may still be corrected in place. The read-back for 00007 and the dashboard deletion of N still run. Then stop.
- **`paused` reads anything but `true`:** the owner sends the re-pause statement named in the go at once. Then stop.
- **The cron job is missing:** not a rollback. Activation is blocked until the schedule block is re-run or the owner decides another disposition.
- **An authenticated operation in the 00008 allowlist (`SELECT`, `INSERT`, `UPDATE` or `DELETE` as granted at `00008:41-51`) fails with `42501`**, shown by a `verify-hosted` failure whose error reads `HTTP <status>: 42501 on <METHOD> <table>`, or by a tester report reproduced with the table and column:
  - with the owner's go, the owner applies `rollback-00008.sql`, whose SHA-256 is recomputed and equals the Task 14b hash, with `node node_modules\supabase\dist\supabase.js db query --remote=oiqteedkfwmcertgxqga --workdir <isolated> --file <absolute path> --output-format text` (no `--read-only`), answering the prompt in person;
  - the evidence is the `acl-snapshot.sql` read-back against the before-snapshot, not the notice;
  - if the CLI refuses the file or shows no prompt, stop; the dashboard editor is used only if the go pre-authorised it;
  - a corrected grant set ships as 00009.
- **Any other red `verify-hosted` check** is not a rollback trigger. Stop and report the check name and status.
- **The dashboard deletion of N fails:** deletion support is broken for everyone. Stop; the barrier stays paused. The owner records the error text as shown. The reviewed `contain-guard.sql` is applied only with the owner's go naming it, only before the function is deployed, and only if the text or the Postgres log names the guard function or a `PF_DELETION_*` message. No trigger is dropped or disabled. Hosted has no backups, so there is no restore path.
- **Task 16, the smoke answers outside its oracle** (below), or a request row exists outside the exemption: stop.
- **Task 17 (re-pause at once, then report):** any step answers outside its oracle; an intent has no outcome in the mailbox after the run; the function log shows code `internal` or `release_failed`; a request row exists for a user outside C, D and E; a `deleted` answer whose rows still exist, or rows gone without a `committed` message; the section 7 run on X fails; the hard clock time is reached; a session cannot establish the state of the window. After an abort re-pause, read the request rows of C and D; a `pending` row is fenced (section 2 step 2, by the owner, under its own go) before any repair, and its intent is resolved as in section 4. Before the switch of owner decision N4 (2026-12-08: in force from the merge of the guide-fix docs PR), a failed section 7 run on X left real requests on the interim runbook B4 path.
- **Exempt request rows (Tasks 16 and 17):** only rows in state `fenced` whose UUID the owner reads from the support log as a section 7 case. A `pending` row is never exempt.

### Paused smoke (`--paused-smoke S`) and the check-window re-pause rule

**Smoke (Task 16).** From `pantry-flow/`: `node scripts/check-hosted-deletion.cjs --paused-smoke S`. It signs in as S and calls only `/ticket`, never `/status` or `/request`, so it creates no request row. The oracle is four lines:

- `no-authorization`: 401;
- `anon-bearer` (the public key as bearer): 401;
- `tampered-token`: 401;
- `authenticated-ticket`: exactly 503 `maintenance`.

Then read back `paused = true` and 0 request rows outside the exemption above. A 401 or a 503 `try_later` on the authenticated ticket is read as in section 6 ("Reading a smoke 401 or 503"); a 401 with no function log line for the call means the gateway refused it before the function ran. Any 200 means the project is not paused: stop, read `paused`, and if it is not `true` the owner sends the re-pause statement named in the go.

**Re-pause rule (Task 17).**

- Before the window go is used, the owner confirms that the re-pause statement `UPDATE public.account_deletion_admission SET paused=true WHERE id=1;` is open and unsent in the dashboard SQL editor of this project. It is sent from there, after a look at the project name in the dashboard header; the CLI form named in the go is the fallback.
- The hard clock time is written into the record at the un-pause (by default the un-pause time plus 45 minutes). The CLI prints no time for a write; count the clock from a time known to be before it (on 2026-12-11 the run counted from three minutes before the read-back). At that time at the latest the owner re-pauses, whether or not every check is done, and `paused = true` is read back.
- A session that starts or resumes while the record has no "re-paused" line does one thing first: it reads `paused`. If it reads `false` and the hard clock time has passed, or the state of the window is unclear, it asks the owner to send the pre-staged statement and reads back `true` before anything else.

## 2. Pause and drain (before maintenance that touches ownership, membership or attribution)

1. `UPDATE public.account_deletion_admission SET paused = true`. This waits for in-flight admissions and calls; afterwards none can start.
2. Fence every `pending` row in `public.account_deletion_requests` (per user, `public.pf_deletion_operator_fence(<user id>)`, service role). Fences are allowed while paused.
3. Do the repair or maintenance.
4. Resume with `paused = false` **only if the system was already activated**. Before activation the barrier stays paused. The only exception is the I-c check window (overview §5): the owner lifts the pause for a named time on disposable accounts and re-pauses; that is not activation.

"No pending rows" alone is not proof, because the barrier also excludes not-yet-admitted requests.

**Ledger outage: pause at once** (step 1 above). While paused, a refusal counts no attempt. While the ledger is down and the barrier is open, each try is admitted, counted and then refused, so five tries lock the user out. A 503 `try_later` wave with 429s in the Resend log is a ledger outage: pause at once. A quota 429 does not clear by retrying. Do not change `PF_LEDGER_FROM` or `PF_LEDGER_TO` within 24 h of a deletion.

## 3. Daily ledger check (during the beta) and always before a restore

Owner decision OD-B5a (2026-12-04): **daily during the beta, and always before any restore**; revisit when deletions become frequent. The ledger is the set of messages the function sends through Resend to the owner mailbox (`intent`, `committed`, `not_committed`, `account_deleted`; spec §7). A deletion that commits and loses its outcome message leaves the intent **unresolved**; the function cannot finish that case itself, because the account no longer exists.

**Ledger mailbox.** The ledger mails go to a dedicated, labelled folder (for example "PantryFlow ledger") with a filter that never sends them to spam (owner decision, 2026-12-07; review B-3, B-4). The owner records these facts here; none is filled in yet:

- Provider: [OWNER TO FILL: not recorded]
- Two-factor authentication on the mailbox: [OWNER TO FILL: not recorded]
- Who has access: [OWNER TO FILL: not recorded]
- Spam and trash purge period: [OWNER TO FILL: not recorded]

The check:

1. Start from Resend's sent list, not from the mailbox. State the start time of the period in the owner's local time, and count the `intent-*` subjects in Resend's sent list from that time. Every `intent-*` subject of the period must show as delivered. A message that Resend shows as bounced, suppressed or failed is a ledger gap: treat its generation as unresolved (section 4) and record the gap.
2. Compare the sent list with the mailbox: count the `intent-*` subjects in the mailbox from the same start time and record both numbers. A message that Resend shows as delivered but the mailbox lacks (filter, spam, deletion) is a ledger gap as well.
3. List every `intent-<g>` message with no `outcome-<g>` for the same generation and no `account-deleted-<uuid>` for the user, older than one hour.
4. Reconcile each one (section 4).
5. Purge: delete the resolved intent and outcome pairs that are older than the retention rule of spec §7 (an intent and its outcome are kept for the longest backup or PITR retention plus 30 days after the outcome; with no backups that is 30 days). Unresolved intents are kept until resolved. The rule names only intents and outcomes: [OPEN owner decision: how long an `account-deleted` message is kept].
6. Note the check in the support log, tab 2 (date, result, UUIDs touched, gaps, purged pairs). A check that was skipped is recorded as skipped.

### Support log (owner decisions, 2026-12-07)

The support log has two parts with different lifetimes. Both live in the support mailbox's Google Workspace.

- **Case records.** Each case's mail thread carries one label (for example "PantryFlow deletion cases"). The structured part is one owner-only Google Sheet in the same Workspace, behind two-factor authentication. Tab 1 holds the case records: reference, receipt date, user UUID, code hash, sent and answered dates, the operator generation g of each section 7 attempt, outcome and closure date; never an address. A case's row and its labelled thread are deleted together 90 days after closure, at a monthly review. The 90 days are still subject to legal review.
- **Operational notes.** Tab 2 holds the notes on fenced rows and restore decisions (sections 4, 5 and 7) and the daily ledger check. They are not case records and follow the ledger rule above, not the 90 days.
- **Open owner check:** the Google Workspace data-processing terms for this use (review legal question 6) have not been checked: [OWNER OPEN ITEM].

## 4. Operator reconciliation of an unresolved intent (spec §7, V5-7)

For each unresolved intent (UUID, generation g):

1. Look the UUID up with `getUserById`.
2. Read its request row, if one still exists.
3. If the account is gone: send `account_deleted` for the UUID (`node scripts/send-ledger-message.cjs --kind account_deleted --user <uuid> --apply --env-file <send file, outside any git checkout>`). The generation outcome stays absent unless g's own `committed` evidence exists.
4. If the account exists and the row no longer carries g as `pending`: send `not_committed` for g (`node scripts/send-ledger-message.cjs --kind not_committed --user <uuid> --request <g> --apply --env-file <send file, outside any git checkout>`; it was replaced while the row existed, or g was chosen by the operator and its transaction never ran). Before sending it, check tab 1 of the support log for an open section 7 case of that UUID. If there is one (its operator g is recorded there, section 7 step 3), run the whole section 7 step 6 check for g first: the backend lookup and the role read with its criterion. If the lookup returns a backend, wait or end it as step 6 says and look again. Only with no backend and the criterion met, send, and note on the case that g is closed; the case continues with a new g.
5. If it exists with the same `pending` generation: fence it first (`public.pf_deletion_operator_fence(<user id>)`), then repeat steps 1 to 4.
6. Record the action in the support log: date, operator, UUID, `request_id`, evidence, decision.

Every send in this guide (here and in section 7) uses `node scripts/send-ledger-message.cjs` (flags `--kind`, `--user`, `--request`, `--op`, `--apply` and `--env-file`). Without `--apply` it prints the key and body only and reads no env file; with `--apply --env-file <send file, outside any git checkout>` it sends once. It is run by the owner only, never by an agent, with the send file (deploy-gate checklist, secrets item). It cannot check that the send file's from and to addresses equal the hosted secrets (the two files hold the same values and change together); a mismatch shows as a 409 within 24 hours, or as a second mail later. Later resolutions use distinct idempotency keys (`outcome-<request_id>-op-<n>`); pass `--op <n>`. No automatic completion is claimed for this case. A ticket that takes over an old pending generation sends `not_committed` for the replaced generation itself (`outcome-<previous>`); every other gap is operator work.

## 5. Restore selection

The procedure, the deleted and unresolved sets, the 24-hour rule, re-apply, default completion (OD-B8) and the access condition are defined in [spec §7, Restore procedure](../planning/2026-11-19-account-deletion-spec.md); the spec governs. Operator-specific steps only:

**The dashboard's in-place restore is forbidden on production** (owner decision, 2026-12-07; review B-1). Only a restore into a new project is allowed. An in-place restore would bring a deleted identity back with its sessions before any reconciliation, and nothing technical stops it from signing in.

1. Run the daily ledger check (section 3) immediately before the restore, so the ledger is as complete as possible.
2. Restore into an isolated project and note the recovery point T before looking at any ledger message.
3. Record each selection, each re-apply and each default completion (with the owner's per-UUID approval) in the support log: date, operator, UUID, `request_id`, evidence, decision.
4. Before any traffic reaches the restored project, run the written containment step: its first SQL deletes all sessions and bans the selected UUIDs. Status on 2026-12-07: the step is not yet written or rehearsed, so no restore is performed until it is (section 1, "Backups and restores").
5. Do not open access until every selected intent is resolved and verified.

**Loss rule (owner decision, 2026-12-07; review B-4).** If the ledger is incomplete for the window [T − 24 h, now] (a lost or purged mailbox, or a gap found by the comparison with Resend's sent list), use Resend's 30-day sent list for that window. For anything older than 30 days, access stays closed pending an owner decision.

The selection logic was demonstrated locally as a pure function (round 3, spec V02c). The operational restore rehearsal (V02, V02b, V02c) has **not** been run and is I-c.

## 6. Evidence hygiene and test teardown

- Keep ledger messages, logs and evidence free of tokens, passwords, emails and user lists. The function logs only `{request_id, code, ms}`; the ledger carries only the UUID, request id and kind.
- Fixtures with a request row cannot be removed with an ordinary Auth Admin delete. Use the deletion-aware teardown (`removeTestUsersDeletionAware`, `pantry-flow/tests/integration/deletion-teardown.ts`) under the shared run lock. It briefly unpauses admission inside its own transaction and restores the paused value before commit. After every local edge or Maestro run the barrier must read paused again (`SELECT paused FROM public.account_deletion_admission`).
- Reading a smoke 401 or 503 (only the function's own log carries `{request_id, code, ms}`): a 401 `unauthenticated` on every call can mean the token is rejected or that the gateway refused the secret key on `/auth/v1/user`. A 503 `try_later` with a `config_*` code in the function log is a missing or wrong-format `PF_SERVICE_SECRET_KEY`. A 503 `try_later` without `config_*` means missing grants or a refused key on PostgREST; tell them apart in the hosted API-gateway log (401 on `/rest/v1/rpc/...`) and the PostgREST log (403 or `42501`). If the gateway log shows the key refused with the `apikey`-only call, stop. The paused smoke calls `getUser` and three RPCs but never the Auth admin lookup (`/auth/v1/admin/users/...`), so it does not prove that the hosted project accepts the `sb_secret_` key without a Bearer copy there; `--window-mapping D` proves it first in the Task 17 window, before any deletion.
- Local Edge runs need the `PF_EDGE_*` settings of `pantry-flow/scripts/run-edge-local.cjs`; none of them is a hosted value. No hosted key, service key or token belongs in a repository file.

## 7. External deletion request

Owner decision 3 (2026-12-06). Owner decision N4 (2026-12-08): in force from the merge of the guide-fix docs PR, every real external deletion request runs this section, whether or not the user has a request row. Before that the interim runbook B4 path stood as written. The dashboard path of section 1 remains only for test fixtures and owner-approved test or legacy accounts. The procedure also works when the barrier is not paused; it restores whatever value it found. Before activation the barrier is paused; this section runs as it is, with no window and no lift. That the step-5 transaction opens and restores the barrier inside itself is a local pgTAP contract; it was not observed on hosted. It never removes a request row, never touches `pf_guard_account_deletion`, and does not change the attempt counter. Use the UUID only; no email address in SQL, ledger or log. Every ledger send below is run by the owner only (section 4).

### Identity challenge (spec §7)

Spec: [External deletion requests](../planning/2026-11-19-account-deletion-spec.md). The challenge comes first, before any step of "Execution".

- **C1. Intake.** The request arrives at the support address. The operator looks up the UUID once by the account's email, in the dashboard (Authentication, Users), never in SQL, and assigns a support reference. From then on only the reference and the UUID are used (the one exception is the check in section 7 step 7, entry A, which repeats the lookup as a check, not as a new identification). This lookup by email was not exercised on hosted (see "Not claimed").
- **C2. Code.** The owner generates a random 128-bit code (26 base32 characters) on the owner's own machine, never in an agent session.
- **C3. Record.** The support record holds: the reference, the UUID, `sha256("<reference>:<uuid>:<code>")` in hex, the issue time, the expiry (issue + 7 days) and the state (`open`, `used`, `expired`, `rejected`). It never holds the code or an address.
- **C4. Send.** The challenge goes to the account's registered address as read from the account, never to a reply-to header or the requester's sender address. Read the address in the dashboard, on the detail page of the UUID that the case record holds, so that the challenge is bound to the same UUID that steps 1 to 7 use. Signing in as the user is not part of the procedure.
- **C5. Verify.** The requester returns the exact code. The operator recomputes the hash with the record's reference and UUID and compares. A sender address or a subject line alone is never accepted.
- **C6. Single use.** A matching, unexpired, `open` code is set to `used` before the execution steps start. A mismatched, expired or already used code is rejected and recorded as such; a new challenge with a new code may be issued, and the old one is void. A code that was written to the support log or any other record by mistake is void too: never send it. Record a new hash and issue time for a new code in the same case, and note that the earlier challenge was voided before sending and where its code remains (for example the Sheet's version history).
- **C7. Then** the steps of "Execution". Before step 1, read the case reference and the state `used` off the open Sheet; a confirmation from memory does not count. The reply time is the period in the privacy notice (KAN-72).
- **C8. Retention.** The case record (the labelled mail thread and its row on tab 1 of the support log, section 3) is kept 90 days after the case is closed (interim runbook, "Support records (owner, 2026-11-26)"; subject to legal review, not applied yet). Operational notes (fenced-row and restore decisions) are not case records and follow the ledger rule of section 3.

### Deadlines and notices

- **Receipt.** The receipt date goes into the case record at intake (C1), before anything else.
- **Period.** The case is completed, or answered with a reasoned reply, within the period in the privacy notice, subject to legal review. No number is stated here: [OWNER OPEN ITEM: the period comes from the privacy notice once the legal review has answered].
- **No match.** If the lookup finds no account for the requester's address, the reply is neutral: it neither confirms nor denies that an account exists (wording subject to legal review).
- **Nothing deleted.** When an attempt ends without a deletion (the step 1 ineligible stop, or step 9 with the account still there), the reply goes as a reply in the challenge thread and is short and neutral: the deletion is not complete yet and will be completed, or answered with reasons, within the period. For an ineligible account the reply is reasoned and names what the user can do. Wording subject to legal review, like the no-match reply. The case stays open. No new challenge is issued while it is open and inside the period; the code stays `used`. Each attempt is noted on tab 1. A later attempt restarts at step 1 and never reuses an earlier g; step 3 chooses a new one. The owner may close the case as `refused` (see Closure).
- **Closure.** A case closes in one of four states: `completed` (the account is deleted and the notice is sent), `refused` (the owner decides that the account cannot be deleted, for example an ineligibility that will not be repaired within the period, and sends the reasoned final reply in the challenge thread), `no-match` (the neutral reply) or `expired` (a code that expires unanswered, C3, 7 days; the requester may ask again and gets a new challenge). These are case states; they are not the code states of C3. The closure date is the date of the final reply (for `expired`, the expiry date). It starts the retention clock of C8. A case still open at the end of the period goes to the owner.

### Execution

Before step 1, in the shell that runs every hosted command of this case: the CLI version must read `3.2.0` (`node node_modules\supabase\dist\supabase.js --version`), and no `SUPABASE_*` variable may be set. If either check fails, stop before step 1; nothing has changed. Fix the shell, then start at step 1; the case stays `used`.

Also before step 1, before step 5 and before every send: compare the user UUID in every file and command of this case (the step 5 file, the step 7 reads and every send included, entry B as well as entry A) with the UUID on the case's row on tab 1, and the g in the step 5 file and in every send with the g of step 3. On any mismatch stop, run and send nothing, and fix the file. After every hosted command of this section (the reads of steps 1, 2, 6 and 7 included, not only step 5), check that the `Target:` line names `oiqteedkfwmcertgxqga`. If it names another project, stop: give no verdict, do nothing more on that path, and go to the owner; this rule wins over any other route of a step for that command. A read that errors is repeated once; if it errors again, go to the owner (one limit for every read of steps 1, 2, 6 and 7).

"Go to the owner" below means: the owner writes a note on tab 2 (date, UUID, g if chosen, the step, what was seen), the case stays open, and step 9 applies its first bullet, "Stopped for the owner": the reply to the requester still goes out, and a stop never holds a case without a reply. The owner's answer on the stop is due within the reply period of the privacy notice. The daily check (section 3) and section 4 are the backstop for any intent left unresolved.

1. **Read the state.** The first three reads may run read-only. The eligibility read runs on the write path (step 5 form, SELECT only, answering the prompt in person), because only `service_role` and the owner may execute it. Read the account first. Note `paused` as P.

   ```sql
   SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;  -- 0: the account is already gone; read paused, then go to step 7
   SELECT paused FROM public.account_deletion_admission WHERE id=1;
   SELECT state,request_id,started_at,attempts,attempts_window_start
    FROM public.account_deletion_requests WHERE user_id='<user id>'::uuid;
   SELECT private.deletion_eligibility('<user id>'::uuid); -- NULL = eligible; a preview, not the gate
   ```

   With an account count of 0, read `paused` as P first (the account read alone does not note it), do not read the eligibility code (it answers `no_household` for a deleted user) and go to step 7 (entry A). Otherwise, a non-NULL eligibility code: stop here. Nothing was changed; the case goes to the support repair procedure and the owner. Note the attempt on tab 1 and send the "Nothing deleted" reply (Deadlines and notices); the case stays open, and a later attempt restarts at step 1 with a new g.
2. **Fence, always:** `SELECT public.pf_deletion_operator_fence('<user id>'::uuid);`. It creates the request row if the user has none. Run it on the write path (step 5 form, at the prompt). A returned UUID is a replaced `pending` generation: send `not_committed` for it (key `outcome-<returned id>`). The text output of the CLI shows `NULL` when no pending generation was replaced. The fence is needed for the ledger, not for locking, and it works while paused.
   - `PF_DELETION_ACCOUNT_GONE`: the account is already gone; go to step 7 (entry A).
   - SQLSTATE `55P03` (the fence's 5 s `lock_timeout`): repeat the fence once, then go to the owner. The CLI may print only the message text (for example "canceling statement due to lock timeout"); match on the text if no code shows. This was not observed.
   - Any other outcome (another error, the prompt answered No, a lost connection or lost output; a wrong `Target:` is the rule before step 1 instead): read the request row again on the write path (step 5 form, SELECT only) before step 3, and repeat step 2 once if the fence did not run; if it still did not run, go to the owner. A returned UUID that was lost with the output is resolved by the backstop (section 4 step 4).
3. **Choose the generation:** `SELECT gen_random_uuid();`. Note it as g, and record g on the case's row on tab 1 now, before the intent (section 4 uses it to tell an operator g). It is used for the intent and for the transaction.
4. **Send the intent** for g: `node scripts/send-ledger-message.cjs --kind intent --user <user id> --request <g> --apply --env-file <send file, outside any git checkout>` (key and subject `intent-<g>`, body `{"user_id":"<user id>","request_id":"<g>","kind":"intent"}`, lower-case UUIDs). Confirm that it arrived in the ledger mailbox. No intent, no deletion.
5. **Run the transaction.** Before it, look in the ledger mailbox and in Resend's sent list for any `outcome-<g>`. If one exists, do not run step 5 with this g: go back to step 1 with a new g (new reads, the step 2 fence, a new step 3 and a new intent; section 4 step 4 may have sent `not_committed` for g in the meantime). Right before the run, compare the UUID and the g in the step 5 file with the UUID on tab 1 and the g of step 3; on any difference do not run it, and fix the file. Run it as one file, never statement by statement: `supabase db query` opens one connection per invocation, so a gate between separate statements cannot hold a transaction open. The file is exactly one statement, a single `DO` block, which is one transaction on both paths. Locally the CLI refuses a file with more than one statement; with `--remote` it sends the file as one Management API query, the one-`DO` file passed through that endpoint once on hosted (2026-12-11); several statements were not tried there. The checks are inside the block and raise, and any `RAISE` rolls back everything the block did, including the barrier flip and the marker. Save the block with both placeholders filled in as the file; the owner runs it with `node node_modules\supabase\dist\supabase.js db query --remote=oiqteedkfwmcertgxqga --workdir <isolated> --file <absolute path> --output-format text` (no `--read-only`), answering the prompt in person; locally the same file runs through the local stack's psql. Use the owner's database role (the `private` functions are executable only by `service_role` and the owner) at the default READ COMMITTED (`deletion_require_read_committed` refuses any other level). Replace the two placeholders and nothing else. The first statement inside the block sets the backend's `application_name` to `pf-operator-<g>`, before the barrier `FOR UPDATE` read, so that step 6 can find the backend even while it waits on a lock. On hosted the write path runs as `postgres` (role read 2026-12-11). A step 5 that ends with exit code 0 needs no step 6; record "step 6 not needed". For this write path:
   - Run it from a shell where no `SUPABASE_*` variable is set (checked before step 1). `SUPABASE_YES` answers the prompt by itself (CLI 3.2.0; not observed).
   - Run it in the terminal itself, not piped or redirected, and never with `--yes`. The default text output prompts (CLI 3.2.0; not observed without the explicit flag); `--output-format json` cannot prompt and refuses on CLI 3.2.0 ("Nothing was changed").
   - This behavior is known for CLI 3.2.0 only. The version is checked before step 1 (`--version` must read `3.2.0`).
   - Before you answer the prompt, read the project name in it. On any other project answer No: nothing ran. Go to step 7 (entry B); with the account still there, send `not_committed` for g. After the command, check that the `Target:` line names `oiqteedkfwmcertgxqga`. If it names another project, give no verdict and go to the owner.
   - The write path always shows a prompt. If no prompt appears and the command ends, treat it as run, unless it printed "Nothing was changed" (next bullet): give no verdict, do not repeat it, and go to step 7 (entry B; step 6 first if the command did not end with exit code 0). A step 6 code in the output (for example `PF_DELETION_CALL_BUSY`) follows step 6, not this rule.
   - Nothing ran (the prompt answered No on the right project, or no prompt and "Nothing was changed"): the intent for g is still unresolved. Repeat step 5 with the same g in the same sitting, after the `outcome-<g>` check above; or else go to step 7 (entry B) and send `not_committed` for g in step 8.

   ```sql
   DO $$
   DECLARE
    v_user uuid := '<user id>'::uuid;
    v_request uuid := '<g>'::uuid;
    v_paused boolean;
   BEGIN
    -- Marker first, so step 6 finds this backend while it waits on any lock below.
    PERFORM pg_catalog.set_config('application_name', 'pf-operator-' || v_request::text, true);
    -- Admission is flipped only inside this transaction and restored before it commits.
    SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;
    UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
    UPDATE public.account_deletion_requests SET state='pending',request_id=v_request,
     started_at=pg_catalog.clock_timestamp(),ticket=NULL WHERE user_id=v_user;
    IF NOT FOUND THEN RAISE EXCEPTION 'operator deletion: no request row for user'; END IF;
    PERFORM private.delete_own_account(v_user,v_request);
    UPDATE public.account_deletion_admission SET paused=v_paused WHERE id=1;
    IF (SELECT paused FROM public.account_deletion_admission WHERE id=1) IS DISTINCT FROM v_paused THEN
     RAISE EXCEPTION 'operator deletion: barrier value differs from the value read at the start';
    END IF;
    IF EXISTS (SELECT 1 FROM auth.users WHERE id=v_user) THEN
     RAISE EXCEPTION 'operator deletion: user still exists after the delete';
    END IF;
   END $$;
   ```

   Any `RAISE` aborts the statement and rolls back the deletion, so a failed check cannot leave a committed deletion. Afterwards, as reads and not as a gate (step 7 repeats them), `SELECT paused FROM public.account_deletion_admission WHERE id=1;` equals the value read in step 1, and `SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;` is 0.

   The pgTAP helper `pg_temp.deletion_operator_sql` in `account_deletion.test.sql` holds the same block, and a node test keeps the two in step.
6. **If the transaction reports an error**, everything the statement did rolls back (this holds for an error the statement itself returned; a lost connection or a timeout is the last bullet below): the account, the request row (its earlier state and generation) and the barrier are unchanged. The `fenced` row stays, and dashboard deletion of that user is refused with `PF_DELETION_USE_FUNCTION` until the case is resolved (the dashboard shows only the generic "Failed to delete user: Database error deleting user", seen 2026-12-11; it names neither the guard nor any other cause). The CLI is expected to print the message text (not observed on hosted); the reason of `PF_DELETION_INELIGIBLE` is in the detail, which the text output may not show (not observed). The step 1 eligibility read gives the reason.
   - `PF_DELETION_INELIGIBLE` (the detail names the reason): do not retry. Go to step 7 (entry B) and send `not_committed` for g in step 8. Then the case goes to the support repair procedure and the owner. Step 9 sends the "Nothing deleted" reply, not the deletion notice.
   - `PF_DELETION_CALL_BUSY`: a call for this user was running at that moment. Wait a minute and repeat step 5 with the same g (after the `outcome-<g>` check), at most 3 repeats, a minute apart. If the third repeat fails too, go to step 7 (entry B), send `not_committed` for g in step 8, and go to the owner.
   - `PF_DELETION_STALE`, `PF_DELETION_USE_FUNCTION`, SQLSTATE `40P01` and `57014` returned by step 5 (these win over the "any other error" bullet below; for `57014` do the backend lookup below first): the statement rolled back. Go to step 7 (entry B) and send `not_committed` for g in step 8. A new attempt (step 1, a new g) is allowed at most 3 times, a minute apart, counting the `PF_DELETION_CALL_BUSY` repeats of the same sitting; after that, entry B with `not_committed` for g and the owner. No unbounded loop.
   - The block's own `operator deletion: barrier value differs from the value read at the start` and `operator deletion: user still exists after the delete`, and `PF_DELETION_UNSUPPORTED_ISOLATION`: system faults. Go to step 7 (entry B), send `not_committed` for g in step 8, and go to the owner. No new g and no later attempt without the owner; this wins over the later-attempt wording of step 9.
   - `operator deletion: no request row for user`: if an earlier run of step 5 with this g may have run (no prompt, lost connection, timeout), that run committed: go to step 7 (entry B) with this g. Otherwise re-read the account count of step 1. With 0, the account is gone: go to step 7 (entry A). With 1, the account is still there: go to step 7 (entry B) and send `not_committed` for g in step 8; compare the UUID in the step 5 file with the UUID on tab 1, and run step 2 again before any later attempt.
   - Any other error, a lost connection or an editor timeout: do not repeat, and give no verdict yet. The procedure sets no `lock_timeout`, so the barrier `FOR UPDATE` may wait behind in-flight `FOR SHARE` holders, and a backend that waits keeps running after the client dropped and can still commit the deletion. First look for it in a new session:

     ```sql
     SELECT pid, state, xact_start, wait_event_type FROM pg_stat_activity
      WHERE application_name = 'pf-operator-' || '<g>'::uuid::text;
     ```

     Run the lookup on the write path (step 5 form, SELECT only, text output, prompt in person), the same role as step 5. While a row is returned, wait, or end that backend with `SELECT pg_terminate_backend(<pid>);` (this needs the owner's role), and run the query again. Only when it returns no row, go to step 7 (entry B). A lookup or role read that fails (an error, the prompt answered No, a timeout) is repeated once; if it fails again, go to the owner. Never repeat step 5 for it.

     The lookup may also return no row, or a row with empty columns, when the role cannot fully see other backends; this was not observed. On hosted, the write path ran as `postgres` on 2026-12-11; that this role sees a waiting step-5 backend was not observed, because step 6 did not run on the passing run. So, right after the lookup and in a separate run on the same path, read the role:

     ```sql
     SELECT current_user,
      (SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user) AS super,
      pg_catalog.pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') AS read_all_stats;
     ```

     A "no row" from the lookup counts only when `current_user` here is `postgres` (the write-path role read on 2026-12-11; step 5 runs on the same path), or `super` or `read_all_stats` is true. Otherwise stop and go to the owner.
7. **Verify in a new session**, whatever the editor reported. There are two entries; use the one that matches how you got here.
   - **Entry A: from step 1, step 2, or the "no request row" branch of step 6** (the account was already gone; no transaction of ours deleted it). There is no g for this verdict: step 3 may not have run, and a g chosen later belongs to no outcome. Skip the `pf-operator-<g>` backend check. Before any send of entry A: compare the UUID in the step 7 file with the UUID on tab 1, and confirm in the dashboard that the detail page of that UUID and the C1 email lookup both show no account. A typo in the UUID reads 0 too, and is not a deletion. If the email lookup shows an account, stop: this is not entry A; send nothing, compare the UUIDs, and go to the owner (an account under another UUID is a new case with its own challenge).
   - **Entry B: from step 5 or any other branch of step 6**, including "no request row" after a step 5 that may have run. Only when no `pf-operator-<g>` backend exists (step 6). g is the one from step 3. Before any send of entry B, compare the UUID in the step 7 file with the UUID on tab 1 and the g with the g of step 3.

   ```sql
   SELECT paused FROM public.account_deletion_admission WHERE id=1;                              -- P
   SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;                                   -- 0 after a deletion
   SELECT count(*) FROM public.account_deletion_requests WHERE user_id='<user id>'::uuid;        -- 0 (left by the cascade)
   SELECT count(*) FROM public.profiles WHERE id='<user id>'::uuid;                              -- 0
   SELECT count(*) FROM public.pantry_households WHERE owner_id='<user id>'::uuid;               -- 0
   SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass
    AND tgname='pf_guard_account_deletion' AND tgenabled='O';                                    -- 1
   ```

   In entry A, P was already noted in step 1; read `paused` here and compare it with P. In either entry: if `paused` reads true where P was false, leave it and tell the owner. If it reads false where P was true, set it to true at once with the re-pause statement of section 1 (re-pause rule, first bullet: `UPDATE public.account_deletion_admission SET paused=true WHERE id=1;` from the dashboard SQL editor of this project; the CLI form on the write path is the fallback) and tell the owner. Never set it to false. If the account is gone but a request row or a profile remains, stop: send no message and go to the owner with the counts. The same stop applies when the household count is not 0 with the account gone. If the trigger count is not 1, stop too: send no message, run no dashboard deletion, and go to the owner.
8. **Send the outcome**, decided by step 7, not by the editor message. A message keyed by g exists only when g was chosen in step 3; never invent a g. Before every send, compare the UUID and the g in the command with the UUID on tab 1 and the g of step 3; on any difference send nothing and fix the command. After each send, confirm `verdict: accepted` and that the subject arrived in the ledger mailbox. If it is not there within three minutes, Resend's sent list decides: absent, bounced, suppressed or failed is a stop for the owner; sent or delivered but not in the mailbox is a ledger gap (section 3). Any output without an `attempt` line (Refused or Failed) sent nothing; fix the cause and run it again. After an `attempt` line, do not run the send again: a second run is a resend; go to the owner. That stop does not hold back the other message of the entry: send it in the same sitting, so `account_deleted` still follows a `committed` that was not accepted (for example a 409 because `outcome-<g>` exists with the other kind). When `not_committed` and `committed` both exist for g, the owner notes both keys on tab 2 and which one the step 7 reads show to be true; `account_deleted` decides restores.
   - **Entry A, account gone:** send only `account_deleted` for the UUID (key `account-deleted-<user id>`), as in section 4 step 3, after the UUID and dashboard checks of step 7 (entry A). No generation outcome (`committed` or `not_committed`) is sent. An intent for a g that was sent before is resolved by the `account_deleted` message (section 3 step 3); no generation outcome is sent.
   - **Entry B, account gone:** `committed` for g (key `outcome-<g>`) and `account_deleted` (key `account-deleted-<user id>`). Dated 2026-12-12: this reading holds only while the barrier is paused. With the barrier open, an in-app deletion under another generation after a rolled-back step 5 also reads as "account gone", so before activation entry B must tell such a deletion from g's own commit.
   - **Entry B, account still there:** `not_committed` for g (key `outcome-<g>`). The case stays open; a later attempt restarts at step 1 with a new g and a new intent.
9. **Record** in the support log (R-8): date, operator, UUID, `request_id` g (if step 3 ran), evidence (the step 7 reads), decision; the case record goes on tab 1, an operational note on tab 2. Then by ending, in this order (the first bullet that applies wins):
   - **Stopped for the owner** (any "go to the owner" of steps 1 to 8; this bullet comes first and wins over the two below): if step 7 read the account as gone and found no request row, profile or household left, the deletion notice of the next bullet still goes out once step 7 is complete (a ledger problem is internal; the owner resolves it afterwards on tab 2). In every other stopped case (the account still there, anything left behind with the account gone, or step 7 incomplete) the "Nothing deleted" reply goes out instead, and a later attempt starts only with the owner's answer. No case waits without a reply. The owner's answer on the stop is due within the reply period of the privacy notice.
   - **Step 7 read the account as gone** (no stop applies): set the case to `completed`. Send the completion notice as a reply in the challenge thread (the registered address stays in that mail thread only), worded as in the interim runbook B4 step 4, and name the ledger record among the records that remain: the ledger mails for the UUID and g in the ledger mailbox (section 3).
   - **The account is still there:** also record that the `fenced` row remains for that UUID. Send no deletion notice; the account was not deleted. Send the "Nothing deleted" reply (Deadlines and notices). The case stays open; a later attempt restarts at step 1, never reuses g, and uses a new g.

### Locked-out user (5 admissions in 24 hours used up)

- **Ledger outage:** pause at once; the rule and its reason are in section 2 ("Ledger outage: pause at once").
- The lock ends 24 hours after `attempts_window_start` (the first of the five admissions), not 24 hours after the last try.
- Tell the user: nothing was deleted; the account and its data are unchanged; in-app deletion works again at the time above; or we delete the account for them on request by email to the support address, after the identity challenge.
- If they choose the request by email: the identity challenge, then "Execution". The core does not use the admission limit.
- Do not reset `attempts` or `attempts_window_start` by hand, do not remove the request row, do not disable the guard. A counter reset is not an approved operator action.

## Not claimed

Activation is not done and stays on owner HOLD. Done on hosted and recorded in the [run record](../testing/2026-12-07-hosted-00007-00008.md): migrations 00007 and 00008, the pg_cron job, the secrets, the function deploy, the paused smoke, the check window, FV-B7 (Resend's 24-hour idempotency retention was not observed) and one run of section 7 on X, which passed with deviations.

Still not claimed: hosted Auth behavior beyond what the record shows; the hosted gateway (the toggle is labelled "Verify JWT with legacy secret", yet on 2026-12-08 the gateway accepted an ES256 user token, so the observed behavior differs from the label); invocation and pool limits (FV-B8); FV-B6 rate-limit keying; FV-B10 `details` on hosted; FV-B4 with another project's token; whether the Management API can start a timed-out step 5 statement late, after the step 6 lookup found no backend; the restore rehearsal; TalkBack and device behavior; and activation. These stay open under I-c.

Not exercised on hosted in section 7: entry A (account already gone); the branches of step 6 (step 5 passed, so step 6 did not run); `PF_DELETION_CALL_BUSY`; the fence's `55P03` repeat; `PF_DELETION_UNSUPPORTED_ISOLATION`; a fence that returns a UUID (a replaced `pending` generation) and the `not_committed` send for it; entry B with the account still there; `--op` resolutions; the no-match reply; the locked-out path; and the C1 lookup by email.

Ran but not observed from outside: the barrier flip inside the step-5 transaction (every read showed `paused = t`).
