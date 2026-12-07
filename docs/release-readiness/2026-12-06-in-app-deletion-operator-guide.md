# In-app account deletion: operator guide (KAN-58, KAN-59)

**Status: local draft, 2026-12-06.** Written after package I-b, from the local implementation (migrations 00007 and 00008, the `delete-account` Edge function, the app flow). **No live qualification is claimed:** nothing here was run on the hosted project, no hosted deployment exists, and self-service deletion is **not activated**. Every hosted step below belongs to I-c (KAN-59 (verify deletion isolation and retention disclosures)) and needs its own owner authorization. The contract is the [deletion specification](../planning/2026-11-19-account-deletion-spec.md) (§4.3 pause-and-drain, §7 ledger and restore); this guide only orders the operator steps and links to it. The support-driven path for requests made outside the app stays in the [interim runbook](2026-11-21-interim-reset-deletion-runbook.md) until the function is deployed (Task 16); spec §7 "External deletion requests" governs the in-protocol variant.

## 1. Deploy paused; deploy is not activation

- Migration 00007 seeds `public.account_deletion_admission` with `paused = true`. While paused, issue-ticket, admission and the delete answer `PF_DELETION_PAUSED` (503 `maintenance` from the function). Fences and `/status` still work, because they skip the barrier.
- The app entry in Settings appears only in a build made with `EXPO_PUBLIC_ACCOUNT_DELETION=1`. A release build without the flag shows no in-app deletion; the web link stays.
- Only the owner lifts the initial pause, after the activation gate in the [lifecycle overview](../planning/2026-11-19-account-lifecycle-overview.md) §5 (every I-c post-deploy check passed, owner approval). A maintenance resume never activates self-service deletion. The operator procedure of section 7 is not a lift: it sets `paused = false` only inside its own transaction and restores the previous value before the commit, so no other session ever reads the barrier unpaused (owner decision 3, 2026-12-06).
- Do not disable the `BEFORE DELETE` guard trigger and do not delete from `auth.users` for a user with a request row (dashboard, Admin API or SQL): the guard refuses with `PF_DELETION_USE_FUNCTION`. This dashboard path remains only for test fixtures and owner-approved test or legacy accounts; from the Edge deploy (Task 16) on, every real external deletion request runs section 7.

### Deploy-gate checklist (every item before the owner lifts the pause)

- [ ] The hosted Auth version and the hosted privileges on `auth.flow_state` are re-read (separately authorized read, spec §7 OD-B7 criteria).
- [ ] **pg_cron on hosted (OD-1, orphan purge).** Where pg_cron is available, applying migration 00007 itself enables the extension and schedules the job at deploy; this is not a separate step. On hosted, a pg_cron install failure is only a WARNING in migration 00007: the migration still applies and **no purge job exists**. After the migration, confirm that the extension is installed and that exactly one job named `pf_purge_orphan_flow_states` exists with schedule `0 * * * *` and command `SELECT private.purge_orphan_flow_states()` (the pgTAP test "orphan purge is scheduled exactly once hourly when pg_cron is installed" is the local contract). If the extension or the job is missing, **do not activate**: enable pg_cron and re-run the schedule block of 00007, or get an owner decision for another disposition.
- [ ] **Hosted PostgreSQL major version is 17 or higher.** Migration 00008 uses `has_table_privilege(..., 'MAINTAIN')`, which exists only from PostgreSQL 17; on an older major it aborts (safely). Check the version before applying.
- [ ] **The hosted project signs with asymmetric keys.** The function's adapter accepts only ES256, RS256 and EdDSA (`adapter.ts`); on a project still using the HS256 shared secret every call answers 401. Confirm the signing keys and the JWKS before the deploy.
- [ ] **The function's hosted secrets are set by name.** `PF_SERVICE_SECRET_KEY` (a dedicated `sb_secret_` key created for this function, so it can be revoked on its own; the function never reads `SUPABASE_SERVICE_ROLE_KEY`), `PF_PUBLIC_AUTH_ISSUER`, `PF_LEDGER_URL`, `PF_LEDGER_API_KEY`, `PF_LEDGER_FROM` and `PF_LEDGER_TO`; `SUPABASE_URL` is platform-provided. If `PF_SERVICE_SECRET_KEY` is missing or is not an `sb_secret_` key, the function answers every request 503 `try_later` and logs `config_missing` or `config_not_secret_key`. The service client sends the key in the `apikey` header only; the copy supabase-js adds as `Authorization: Bearer` is dropped in `adapter.ts`.
- [ ] **`deno check` of `adapter.ts` and `index.ts`.** They run only in the real Edge runtime and are excluded from the app typecheck; run `deno check` on both before deploying. `deno.json` is an unused import map (the versions are pinned inline in `adapter.ts`) and there is no `deno.lock`: decide on a lock file and keep the two version lists identical.
- [ ] **Every real external deletion request from the Edge deploy on** is executed only by the procedure in section 7 (owner decision 3, 2026-12-06; the pgTAP cases "operator deletion while paused ..." are the local contract). `/status` creates a request row even while paused; for that user dashboard and Admin API deletion are refused (`PF_DELETION_USE_FUNCTION`) and `private.delete_own_account` is behind the barrier. The guard never expires (spec N1), a row is removed only by the committed deletion, and users with a request row are deleted only through the function, so do not remove the row and do not disable the guard trigger.
- [ ] The Resend setup and FV-B7 (idempotency) are done and a test intent was accepted: no ledger acceptance, no deletion.
- [ ] The other I-c post-deploy checks of the overview §5 have passed on disposable fixtures.
- [ ] The daily ledger check (section 3) is set up and has a named person and place for the log.

## 2. Pause and drain (before maintenance that touches ownership, membership or attribution)

1. `UPDATE public.account_deletion_admission SET paused = true`. This waits for in-flight admissions and calls; afterwards none can start.
2. Fence every `pending` row in `public.account_deletion_requests` (per user, `public.pf_deletion_operator_fence(<user id>)`, service role). Fences are allowed while paused.
3. Do the repair or maintenance.
4. Resume with `paused = false` **only if the system was already activated**. Before activation the barrier stays paused.

"No pending rows" alone is not proof, because the barrier also excludes not-yet-admitted requests.

## 3. Daily ledger check (during the beta) and always before a restore

Owner decision OD-B5a (2026-12-04): **daily during the beta, and always before any restore**; revisit when deletions become frequent. The ledger is the set of messages the function sends through Resend to the owner mailbox (`intent`, `committed`, `not_committed`, `account_deleted`; spec §7). A deletion that commits and loses its outcome message leaves the intent **unresolved**; the function cannot finish that case itself, because the account no longer exists.

1. List every `intent-<g>` message with no `outcome-<g>` for the same generation and no `account-deleted-<uuid>` for the user, older than one hour.
2. Reconcile each one (section 4).
3. Note the check in the support log (date, result, UUIDs touched). A check that was skipped is recorded as skipped.

## 4. Operator reconciliation of an unresolved intent (spec §7, V5-7)

For each unresolved intent (UUID, generation g):

1. Look the UUID up with `getUserById`.
2. Read its request row, if one still exists.
3. If the account is gone: send `account_deleted` for the UUID (`node scripts/send-ledger-message.cjs --kind account_deleted --user <uuid> --apply --env-file <file outside the repository>`). The generation outcome stays absent unless g's own `committed` evidence exists.
4. If the account exists and the row no longer carries g as `pending`: send `not_committed` for g (`node scripts/send-ledger-message.cjs --kind not_committed --user <uuid> --request <g> --apply --env-file <file outside the repository>`; it was replaced while the row existed, or g was chosen by the operator and its transaction never ran).
5. If it exists with the same `pending` generation: fence it first (`public.pf_deletion_operator_fence(<user id>)`), then repeat steps 1 to 4.
6. Record the action in the support log: date, operator, UUID, `request_id`, evidence, decision.

Every send in this guide (here and in section 7) uses `node scripts/send-ledger-message.cjs` (flags `--kind`, `--user`, `--request`, `--op`, `--apply` and `--env-file`). Without `--apply` it prints the key and body only and reads no env file; with `--apply --env-file <file outside the repository>` it sends once. It is run by the owner only, never by an agent, with the Task 16 env file. It cannot check that the file's from and to addresses equal the hosted secrets; a mismatch shows as a 409 within 24 hours, or as a second mail later. Later resolutions use distinct idempotency keys (`outcome-<request_id>-op-<n>`); pass `--op <n>`. No automatic completion is claimed for this case. A ticket that takes over an old pending generation sends `not_committed` for the replaced generation itself (`outcome-<previous>`); every other gap is operator work.

## 5. Restore selection

The procedure, the deleted and unresolved sets, the 24-hour rule, re-apply, default completion (OD-B8) and the access condition are defined in [spec §7, Restore procedure](../planning/2026-11-19-account-deletion-spec.md); the spec governs. Operator-specific steps only:

1. Run the daily ledger check (section 3) immediately before the restore, so the ledger is as complete as possible.
2. Restore into an isolated project and note the recovery point T before looking at any ledger message.
3. Record each selection, each re-apply and each default completion (with the owner's per-UUID approval) in the support log: date, operator, UUID, `request_id`, evidence, decision.
4. Do not open access until every selected intent is resolved and verified.

The selection logic was demonstrated locally as a pure function (round 3, spec V02c). The operational restore rehearsal (V02, V02b, V02c) has **not** been run and is I-c.

## 6. Evidence hygiene and test teardown

- Keep ledger messages, logs and evidence free of tokens, passwords, emails and user lists. The function logs only `{request_id, code, ms}`; the ledger carries only the UUID, request id and kind.
- Fixtures with a request row cannot be removed with an ordinary Auth Admin delete. Use the deletion-aware teardown (`removeTestUsersDeletionAware`, `pantry-flow/tests/integration/deletion-teardown.ts`) under the shared run lock. It briefly unpauses admission inside its own transaction and restores the paused value before commit. After every local edge or Maestro run the barrier must read paused again (`SELECT paused FROM public.account_deletion_admission`).
- Reading a smoke 401 or 503 (only the function's own log carries `{request_id, code, ms}`): a 401 `unauthenticated` on every call can mean the token is rejected or that the gateway refused the secret key on `/auth/v1/user`. A 503 `try_later` with a `config_*` code in the function log is a missing or wrong-format `PF_SERVICE_SECRET_KEY`. A 503 `try_later` without `config_*` means missing grants or a refused key on PostgREST; tell them apart in the hosted API-gateway log (401 on `/rest/v1/rpc/...`) and the PostgREST log (403 or `42501`). If the gateway log shows the key refused with the `apikey`-only call, stop.
- Local Edge runs need the `PF_EDGE_*` settings of `pantry-flow/scripts/run-edge-local.cjs`; none of them is a hosted value. No hosted key, service key or token belongs in a repository file.

## 7. External deletion request

Owner decision 3 (2026-12-06). From the Edge deploy (Task 16) on, every real external deletion request runs this section, whether or not the user has a request row. Before Task 16 the interim runbook B4 path stays as written. The dashboard path of section 1 remains only for test fixtures and owner-approved test or legacy accounts. The procedure also works when the barrier is not paused; it restores whatever value it found. It never removes a request row, never touches `pf_guard_account_deletion`, and does not change the attempt counter. Use the UUID only; no email address in SQL, ledger or log. Every ledger send below is run by the owner only (section 4).

### Identity challenge (spec §7)

Spec: [External deletion requests](../planning/2026-11-19-account-deletion-spec.md). The challenge comes first, before any step of "Execution".

- **C1. Intake.** The request arrives at the support address. The operator looks up the UUID once by the account's email and assigns a support reference. From then on only the reference and the UUID are used.
- **C2. Code.** The owner generates a random 128-bit code (26 base32 characters) on the owner's own machine, never in an agent session.
- **C3. Record.** The support record holds: the reference, the UUID, `sha256("<reference>:<uuid>:<code>")` in hex, the issue time, the expiry (issue + 7 days) and the state (`open`, `used`, `expired`, `rejected`). It never holds the code or an address.
- **C4. Send.** The challenge goes to the account's registered address as read from the account, never to a reply-to header or the requester's sender address.
- **C5. Verify.** The requester returns the exact code. The operator recomputes the hash with the record's reference and UUID and compares. A sender address or a subject line alone is never accepted.
- **C6. Single use.** A matching, unexpired, `open` code is set to `used` before the execution steps start. A mismatched, expired or already used code is rejected and recorded as such; a new challenge with a new code may be issued, and the old one is void.
- **C7. Then** the steps of "Execution". The reply time is the period in the privacy notice (KAN-72).
- **C8. Retention.** The record is kept 90 days after the case is closed (interim runbook `:50`; subject to legal review, not applied yet).

### Execution

1. **Read the state** (read-only). Read the account first. Note `paused` as P.

   ```sql
   SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;  -- 0: the account is already gone, go to step 7
   SELECT paused FROM public.account_deletion_admission WHERE id=1;
   SELECT state,request_id,started_at,attempts,attempts_window_start
    FROM public.account_deletion_requests WHERE user_id='<user id>'::uuid;
   SELECT private.deletion_eligibility('<user id>'::uuid); -- NULL = eligible; a preview, not the gate
   ```

   With an account count of 0, do not read the eligibility code (it answers `no_household` for a deleted user) and go to step 7 (entry A). Otherwise, a non-NULL eligibility code: stop here. Nothing was changed; the case goes to the support repair procedure and the owner.
2. **Fence, always:** `SELECT public.pf_deletion_operator_fence('<user id>'::uuid);`. It creates the request row if the user has none. A returned UUID is a replaced `pending` generation: send `not_committed` for it (key `outcome-<returned id>`). The fence is needed for the ledger, not for locking, and it works while paused.
   - `PF_DELETION_ACCOUNT_GONE`: the account is already gone; go to step 7 (entry A).
   - SQLSTATE `55P03` (the fence's 5 s `lock_timeout`): repeat the fence once, then go to the owner.
3. **Choose the generation:** `SELECT gen_random_uuid();`. Note it as g. It is used for the intent and for the transaction.
4. **Send the intent** for g: `node scripts/send-ledger-message.cjs --kind intent --user <user id> --request <g> --apply --env-file <file outside the repository>` (key and subject `intent-<g>`, body `{"user_id":"<user id>","request_id":"<g>","kind":"intent"}`, lower-case UUIDs). Confirm that it arrived in the ledger mailbox. No intent, no deletion.
5. **Run the transaction.** Run it as one file, never statement by statement: `supabase db query` opens one connection per invocation, so a gate between separate statements cannot hold a transaction open. The checks are inside the block and raise, which aborts the transaction before the file's `COMMIT`. Save the block with both placeholders filled in as the file; the owner runs it with `node node_modules\supabase\dist\supabase.js db query --remote=oiqteedkfwmcertgxqga --workdir <isolated> --file <absolute path>` (no `--read-only`), answering the prompt in person; locally the same file runs through the local stack's psql. Use the owner's database role (the `private` functions are executable only by `service_role` and the owner) at the default READ COMMITTED (`deletion_require_read_committed` refuses any other level). Replace the two placeholders and nothing else. The `SET LOCAL` marks the backend so that step 6 can find it.

   ```sql
   BEGIN;
   SET LOCAL application_name = 'pf-operator-<g>';
   DO $$
   DECLARE
    v_user uuid := '<user id>'::uuid;
    v_request uuid := '<g>'::uuid;
    v_paused boolean;
   BEGIN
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
   COMMIT;
   ```

   Any `RAISE` aborts the transaction, so the `COMMIT` cannot commit a failed deletion. Afterwards, as reads and not as a gate (step 7 repeats them), `SELECT paused FROM public.account_deletion_admission WHERE id=1;` equals the value read in step 1, and `SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;` is 0.

   The pgTAP helper `pg_temp.deletion_operator_sql` in `account_deletion.test.sql` holds the same block, and a node test keeps the two in step.
6. **If the transaction reports an error**, everything rolls back: the account, the request row (its earlier state and generation) and the barrier are unchanged. The `fenced` row stays, and dashboard deletion of that user is refused with `PF_DELETION_USE_FUNCTION` until the case is resolved.
   - `PF_DELETION_INELIGIBLE` (the detail names the reason): do not retry. Support repair procedure and owner.
   - `PF_DELETION_CALL_BUSY`: a call for this user was running at that moment. Wait a minute and repeat step 5 with the same g.
   - `operator deletion: no request row for user`: the account is gone. Re-read the account count of step 1; with 0, go to step 7 (entry A).
   - Any other error, a lost connection or an editor timeout: do not repeat, and give no verdict yet. The procedure sets no `lock_timeout`, so the barrier `FOR UPDATE` may wait behind in-flight `FOR SHARE` holders, and a backend that waits keeps running after the client dropped and can still commit the deletion. First look for it in a new session:

     ```sql
     SELECT pid, state, xact_start, wait_event_type FROM pg_stat_activity
      WHERE application_name = 'pf-operator-<g>';
     ```

     While a row is returned, wait, or end that backend with `SELECT pg_terminate_backend(<pid>);` (this needs the owner's role), and run the query again. Only when it returns no row, go to step 7 (entry B).
7. **Verify in a new session**, whatever the editor reported. There are two entries; use the one that matches how you got here.
   - **Entry A: from step 1, step 2, or the "no request row" branch of step 6** (the account was already gone; no transaction of ours deleted it). There is no g for this verdict: step 3 may not have run, and a g chosen later belongs to no outcome. Skip the `pf-operator-<g>` backend check.
   - **Entry B: from step 5 or any other branch of step 6.** Only when no `pf-operator-<g>` backend exists (step 6). g is the one from step 3.

   ```sql
   SELECT paused FROM public.account_deletion_admission WHERE id=1;                              -- P
   SELECT count(*) FROM auth.users WHERE id='<user id>'::uuid;                                   -- 0 after a deletion
   SELECT count(*) FROM public.account_deletion_requests WHERE user_id='<user id>'::uuid;        -- 0 (left by the cascade)
   SELECT count(*) FROM public.profiles WHERE id='<user id>'::uuid;                              -- 0
   SELECT count(*) FROM public.pantry_households WHERE owner_id='<user id>'::uuid;               -- 0
   SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass
    AND tgname='pf_guard_account_deletion' AND tgenabled='O';                                    -- 1
   ```

   In entry A, P was not noted in step 1 if the account count there was 0; read `paused` here and note it. If `paused` is not P (entry B), set it to P at once and tell the owner. If the account is gone but a request row or a profile remains, stop: send no message and go to the owner with the counts.
8. **Send the outcome**, decided by step 7, not by the editor message. A message keyed by g exists only when g was chosen in step 3; never invent a g.
   - **Entry A, account gone:** send only `account_deleted` for the UUID (key `account-deleted-<user id>`), as in section 4 step 3. No generation outcome (`committed` or `not_committed`) is sent. An intent for a g that was sent before stays unresolved by design.
   - **Entry B, account gone:** `committed` for g (key `outcome-<g>`) and `account_deleted` (key `account-deleted-<user id>`).
   - **Entry B, account still there:** `not_committed` for g (key `outcome-<g>`). A later attempt uses a new g and a new intent.
9. **Record** in the support log (R-8): date, operator, UUID, `request_id` g (if step 3 ran), evidence (the step 7 reads), decision. If the account is still there, also record that the `fenced` row remains for that UUID. Then confirm to the account's address, as in the interim runbook B4 step 4.

### Locked-out user (5 admissions in 24 hours used up)

- **Ledger outage: pause at once** (section 2, step 1). While paused, a refusal counts no attempt. While the ledger is down and the barrier is open, each try is admitted, counted and then refused, so five tries lock the user out.
- The lock ends 24 hours after `attempts_window_start` (the first of the five admissions), not 24 hours after the last try.
- Tell the user: nothing was deleted; the account and its data are unchanged; in-app deletion works again at the time above; or we delete the account for them on request by email to the support address, after the identity challenge.
- If they choose the request by email: the identity challenge, then "Execution". The core does not use the admission limit.
- Do not reset `attempts` or `attempts_window_start` by hand, do not remove the request row, do not disable the guard. A counter reset is not an approved operator action.

## Not claimed

Hosted deployment, hosted Auth behavior, hosted pg_cron, Resend acceptance and idempotency (FV-B7), the hosted gateway, invocation and pool limits, the restore rehearsal, TalkBack and device behavior, and activation. These stay open under I-c.
