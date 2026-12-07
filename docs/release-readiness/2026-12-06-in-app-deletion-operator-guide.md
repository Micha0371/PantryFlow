# In-app account deletion: operator guide (KAN-58, KAN-59)

**Status: local draft, 2026-12-06.** Written after package I-b, from the local implementation (migrations 00007 and 00008, the `delete-account` Edge function, the app flow). **No live qualification is claimed:** nothing here was run on the hosted project, no hosted deployment exists, and self-service deletion is **not activated**. Every hosted step below belongs to I-c (KAN-59 (verify deletion isolation and retention disclosures)) and needs its own owner authorization. The contract is the [deletion specification](../planning/2026-11-19-account-deletion-spec.md) (§4.3 pause-and-drain, §7 ledger and restore); this guide only orders the operator steps and links to it. The support-driven path for requests made outside the app stays in the [interim runbook](2026-11-21-interim-reset-deletion-runbook.md) until activation; spec §7 "External deletion requests" governs the in-protocol variant.

## 1. Deploy paused; deploy is not activation

- Migration 00007 seeds `public.account_deletion_admission` with `paused = true`. While paused, issue-ticket, admission and the delete answer `PF_DELETION_PAUSED` (503 `maintenance` from the function). Fences and `/status` still work, because they skip the barrier.
- The app entry in Settings appears only in a build made with `EXPO_PUBLIC_ACCOUNT_DELETION=1`. A release build without the flag shows no in-app deletion; the web link stays.
- Only the owner lifts the initial pause, after the activation gate in the [lifecycle overview](../planning/2026-11-19-account-lifecycle-overview.md) §5 (every I-c post-deploy check passed, owner approval). A maintenance resume never activates self-service deletion.
- Do not disable the `BEFORE DELETE` guard trigger and do not delete from `auth.users` for a user with a request row (dashboard, Admin API or SQL): the guard refuses with `PF_DELETION_USE_FUNCTION`. A user without a request row deletes as before.

### Deploy-gate checklist (every item before the owner lifts the pause)

- [ ] The hosted Auth version and the hosted privileges on `auth.flow_state` are re-read (separately authorized read, spec §7 OD-B7 criteria).
- [ ] **pg_cron on hosted (OD-1, orphan purge).** Where pg_cron is available, applying migration 00007 itself enables the extension and schedules the job at deploy; this is not a separate step. On hosted, a pg_cron install failure is only a WARNING in migration 00007: the migration still applies and **no purge job exists**. After the migration, confirm that the extension is installed and that exactly one job named `pf_purge_orphan_flow_states` exists with schedule `0 * * * *` and command `SELECT private.purge_orphan_flow_states()` (the pgTAP test "orphan purge is scheduled exactly once hourly when pg_cron is installed" is the local contract). If the extension or the job is missing, **do not activate**: enable pg_cron and re-run the schedule block of 00007, or get an owner decision for another disposition.
- [ ] **Hosted PostgreSQL major version is 17 or higher.** Migration 00008 uses `has_table_privilege(..., 'MAINTAIN')`, which exists only from PostgreSQL 17; on an older major it aborts (safely). Check the version before applying.
- [ ] **The hosted project signs with asymmetric keys.** The function's adapter accepts only ES256, RS256 and EdDSA (`adapter.ts`); on a project still using the HS256 shared secret every call answers 401. Confirm the signing keys and the JWKS before the deploy.
- [ ] **The function's hosted secrets are set by name.** `PF_SERVICE_SECRET_KEY` (a dedicated `sb_secret_` key created for this function, so it can be revoked on its own; the function never reads `SUPABASE_SERVICE_ROLE_KEY`), `PF_PUBLIC_AUTH_ISSUER`, `PF_LEDGER_URL`, `PF_LEDGER_API_KEY`, `PF_LEDGER_FROM` and `PF_LEDGER_TO`; `SUPABASE_URL` is platform-provided. If `PF_SERVICE_SECRET_KEY` is missing or is not an `sb_secret_` key, the function answers every request 503 `try_later` and logs `config_missing` or `config_not_secret_key`. The service client sends the key in the `apikey` header only; the copy supabase-js adds as `Authorization: Bearer` is dropped in `adapter.ts`.
- [ ] **`deno check` of `adapter.ts` and `index.ts`.** They run only in the real Edge runtime and are excluded from the app typecheck; run `deno check` on both before deploying. `deno.json` is an unused import map (the versions are pinned inline in `adapter.ts`) and there is no `deno.lock`: decide on a lock file and keep the two version lists identical.
- [ ] **An external deletion request for a user who has a request row while paused.** `/status` creates a request row even while paused; for that user dashboard and Admin API deletion are refused (`PF_DELETION_USE_FUNCTION`) and `private.delete_own_account` is behind the barrier. There is no approved procedure for this case: it needs an owner decision before activation. The guard never expires (spec N1), a row is removed only by the committed deletion, and users with a request row are deleted only through the function, so do not remove the row and do not disable the guard trigger.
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
3. If the account is gone: send `account_deleted` for the UUID. The generation outcome stays absent unless g's own `committed` evidence exists.
4. If the account exists and the row no longer carries g as `pending`: send `not_committed` for g (it was replaced while the row existed).
5. If it exists with the same `pending` generation: fence it first (`public.pf_deletion_operator_fence(<user id>)`), then repeat steps 1 to 4.
6. Record the action in the support log: date, operator, UUID, `request_id`, evidence, decision.

Later resolutions use distinct idempotency keys (`outcome-<request_id>-op-<n>`). No automatic completion is claimed for this case. A ticket that takes over an old pending generation sends `not_committed` for the replaced generation itself (`outcome-<previous>`); every other gap is operator work.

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

## Not claimed

Hosted deployment, hosted Auth behavior, hosted pg_cron, Resend acceptance and idempotency (FV-B7), the hosted gateway, invocation and pool limits, the restore rehearsal, TalkBack and device behavior, and activation. These stay open under I-c.
