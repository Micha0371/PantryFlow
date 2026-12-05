# Package I-b completion plan (remaining KAN-58 work)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: IN EXECUTION, 2026-12-05.** The owner asked to "complete the work on I-b". This plan lists only the work left after the two Codex batches recorded in the [I-b plan](2026-12-05-package-i-b-plan.md) §1. That plan stays the authority for scope, gates and the I-c boundary. This file only orders the rest.

**Goal:** finish account deletion as a reviewable, **paused-by-default** local implementation, with real local Edge, app and native evidence, in one PR from `pantryflow/package-i-b`.

**Spec:** [deletion specification v0.12.2](2026-11-19-account-deletion-spec.md), with §3 (identity), §5 (protocol, state machine) and §7 (ledger) the operative sections, plus the [I-b plan](2026-12-05-package-i-b-plan.md) §3 clarifications.

## Already done (do not redo)

The commits `f24ffe1`, `7236b51` and `f1035cb` on this branch provide:
- KAN-198 and KAN-201 test repairs;
- migrations `00007_account_deletion.sql` and `00008_original_table_grants.sql`:
  - request generations, tickets, admission, fences;
  - the per-user call-slot gate (the G1 candidate);
  - the `BEFORE DELETE` backstop;
  - transactional `auth.flow_state` cleanup;
  - grants;
- `lib/deletion-session.ts`: the isolated temporary session and raw logout (G3);
- `supabase/functions/delete-account/protocol.ts`: the pure result mapping and ledger message algebra (§5.1 step 6, §7).

The KAN-211 lockfile fixes moved to their own PR, #184.

## Owner decisions (2026-12-05)

| # | Decision |
|---|---|
| OD-1 | **R-2b residual → option (b), orphan purge.** A scheduled job deletes `auth.flow_state` rows whose `user_id` no longer exists in `auth.users`. I-b implements it locally. Enabling pg_cron and the schedule on hosted is I-c. |
| OD-2 | **Pre-dispatch marker approved.** Persist a nonsecret marker `{user_id, request: 'dispatching', at}` **before** the delete request is sent. If it can't be saved, don't send. Reconcile on restart. It replaces the Unknown-only rule in §5.2. |
| OD-3 | KAN-198 and KAN-201 stay in I-b. Package J keeps only KAN-206/208. |

## Controller rulings (reversible; listed for review)

| # | Ruling | Why | Cost if wrong |
|---|---|---|---|
| R-1 | Migrations 00007/00008 are **edited in place**, not followed by a 00009. | They are not deployed anywhere, and G5 reserves both numbers for this package. | A renumbering, if the owner prefers append-only. |
| R-2 | One Edge function `delete-account` with three paths: `POST /ticket`, `POST /request` (body `{ticket}` only) and `POST /status`. | §5.1 names three operations under one privileged boundary. One function keeps one config and one import graph. | Splitting into three functions later. |
| R-3 | The app's in-app deletion entry is hidden unless `EXPO_PUBLIC_ACCOUNT_DELETION=1`. The test/e2e build sets it; production builds don't. The existing web "Delete account" link stays. | Disabled-by-default goal: the server is paused anyway, and the shipped app must not offer a flow that answers "maintenance". | One flag flip at activation (I-c). |
| R-4 | The I-b migrations are applied to the **shared local stack** with `supabase migration up` (no reset), **after a full `pg_dump` snapshot** of the local database into ignored `.verification/`. | RAM (15 GB, about 1 GB free) rules out a second stack. The snapshot makes the change reversible, and the plan's no-reset rule holds. | A restore from the snapshot. |
| R-5 | Edge code keeps Deno-only APIs in `index.ts`. All logic lives in modules that Node tests load through `tests/helpers.cjs`. Server imports are pinned in `supabase/functions/delete-account/deno.json`. | Deno isn't installed. The real runtime check is the local edge runtime in Task 3. | Adding a `deno check` CI step later. |
| R-6 | The §5.1 step 4 eligibility pre-check is a read-only RPC that shares one eligibility function with `private.delete_own_account`. | The spec specifies the pre-check. One function avoids two definitions of eligibility. | None expected. |

## Global constraints

- **Local only.** No hosted Supabase target, `--remote`, deploy, Resend account, Play or Jira change. Deletion stays **paused** (`account_deletion_admission.paused = true` is the seed). Tests unpause only inside a transaction or a disposable fixture, and re-pause in `finally`.
- **No reset** of the shared local stack. `npm run test:rls-mutations` resets and needs `--allow-reset`: **never run it locally**. Every database or integration command holds the shared run lock (`scripts/e2e-lock.cjs`). Only one writer at a time.
- **No secrets in output.** Service-role keys, JWTs, passwords and tokens are never printed, logged, committed or written to test artifacts. The Edge function logs only `request_id`, the outcome code and the duration (§3 "Logging").
- **Contract sources:**
  - response codes and statuses as in §5.1's mapping table and `protocol.ts` types;
  - the request body is exactly `{ "ticket": "<uuid>" }`, anything else gives 400 `unexpected_field`;
  - freshness: `amr` `password` timestamp within `now − 300 … now + 60`;
  - ledger keys: `intent-<g>`, `outcome-<g>`, `account-deleted-<uuid>`, at most 3 attempts;
  - marker key `pf.deletion.unknown`, extended per OD-2.
- **Tests:** each new test passes alone and under `--randomize`. `npm run test:fast` exits 0 before every commit. A sensitivity probe, meaning a deliberately removed guard, must make each new security test fail. Report un-run gates as **skipped**.
- **Texts:** new EN/DE strings are drafts until the owner approves them in the PR. Keys go into both catalogues with i18n pins.
- **Models:** implementers and task reviewers on `sonnet`; final whole-branch review on `opus` (auth, data layer, migrations).
- **Commits:** stage explicit paths only and review the diff before each commit. Never push until the controller's final step.

## Review Focus

1. **A dropped response after commit** (D11): the app must end Deleted through Reconciling, never as "not deleted", and never send a second destructive request.
2. **Kill between the marker write and the response** (OD-2): on restart the app reconciles before showing household data. A failed marker write sends nothing.
3. **A stale or replayed token** (D02/D18): refreshed tokens, a recovery or OTP `amr`, `apikey` without `Authorization`, and a bare JWT without `Bearer` all return 401 with nothing changed.
4. **A paused server** gives 503 `maintenance`, and the app says so without a retry loop.
5. **The orphan purge** deletes only rows whose user is gone. Rows for living users and null-user rows survive (OD-1).

---

## Tasks

### Task 1: Database completion (KAN-58, OD-1, R-1, R-6)

**Files:** modify `supabase/migrations/00007_account_deletion.sql` and `supabase/tests/database/account_deletion.test.sql`. Create a deletion-aware teardown helper under `tests/integration/` and register it with the existing integration helpers.

- [ ] Extract the G1–G4 eligibility checks into `private.deletion_eligibility(p_user uuid) RETURNS text`. It returns NULL, or one of `no_household | multiple_households | extra_members | membership_mismatch | foreign_attribution`. `private.delete_own_account` keeps raising `PF_DELETION_INELIGIBLE` with that code as DETAIL, under its existing locks, so existing assertions keep their meaning. Add the service-only wrapper `public.pf_deletion_eligibility(p_user uuid, p_call uuid) RETURNS text`: it calls `deletion_require_call` first and is read-only. Grant it like the other wrappers.
- [ ] OD-1: add `private.purge_orphan_flow_states() RETURNS integer`. It deletes `auth.flow_state` rows with a non-null `user_id` that has no `auth.users` row and returns the count. Schedule it with pg_cron hourly, guarded by `CREATE EXTENSION IF NOT EXISTS pg_cron` only if the extension is available. If pg_cron is unavailable, the migration must still apply; the test then checks the function, not the schedule. No grants to anon/authenticated/service_role.
- [ ] pgTAP:
  - the eligibility function returns each code for the existing fixture graphs and NULL for an eligible one;
  - the wrapper refuses without a valid call slot;
  - purge removes an orphan row and keeps a living user's row and a null-user row;
  - clients can't execute purge;
  - sensitivity: a purge without the `NOT EXISTS` filter fails the test.
- [ ] Deletion-aware teardown: test users that have a request row are removed through the protocol: a new `pending` generation, then `private.delete_own_account` as the operator. It never deletes request rows or disables the trigger. Prove it on one fixture user with a request row.

### Task 2: Edge function (KAN-58, R-2, R-5)

**Files:** create in `supabase/functions/delete-account/`:
- `index.ts`: the Deno entry; routing only;
- `handler.ts`: the pure orchestrator with injected dependencies;
- `auth.ts`: token checks;
- `adapter.ts`: supabase-js service client and RPC envelopes;
- `ledger.ts`: Resend transport;
- `deno.json`: pinned imports.

Tests in `tests/deletion-edge-handler.test.cjs` and `tests/deletion-edge-auth.test.cjs`. Reuse `protocol.ts`; do not change its exports.

**Interfaces:** `handle(request: Request, deps: Deps): Promise<Response>`. `Deps` has:
- `verifyToken(token) → Claims | null`;
- `getUser(token) → {id} | null`;
- `rpc(name, args) → RpcEnvelope`;
- `getUserById(id) → Lookup`;
- `ledger.send(message: LedgerMessage) → 'accepted' | 'failed'`;
- `now()`;
- `log(fields)`.

- [ ] Auth (§3 checks 1–5):
  - require the exact `Authorization: Bearer <jwt>` scheme;
  - verify the signature against the project JWKS with `jose`;
  - check `iss` against the configured public URL from env `PF_PUBLIC_AUTH_ISSUER`, plus `aud`, `role`, `exp` (60 s tolerance), `is_anonymous`, a UUID `sub` and a non-nil `session_id`;
  - `getUser` must succeed with `id === sub`; any error gives 401 `unauthenticated`;
  - the `amr` password entry must be within `[now − 300, now + 60]`, otherwise 401 `not_fresh`.

  `/ticket` and `/status` require checks 1–3 only. `/request` requires all five.
- [ ] Gate: claim the call slot (`pf_deletion_call_claim`) before any blocking RPC on every path. Release only the own call ID in `finally`. Busy, stale or unavailable gives 503 `try_later` and is never deletion proof.
- [ ] `/request` follows §5.1 in this order:
  1. admit;
  2. ledger intent, where not accepted → FENCE_OWN and 503 `try_later`;
  3. eligibility pre-check, where ineligible → FENCE_OWN and 409 with the code;
  4. **exactly one** `pf_delete_own_account`;
  5. `resolveDelete`;
  6. ledger outcome and `account_deleted` per the resolution.

  Admission errors map to: `RATE_LIMITED` → 429 `rate_limited`, `IN_PROGRESS` → 409 `in_progress`, `REAUTHENTICATE` → 401 `reauthenticate`, `PAUSED` → 503 `maintenance`, `ACCOUNT_GONE` → 410 `already_deleted`.
- [ ] `/status` follows §5.1: FENCE_ALL, then lookup, then `resolveStatus`, then ledger messages. `/ticket` returns `{ticket}` or the mapped error. Any body field other than `ticket` gives 400 `unexpected_field`.
- [ ] The ledger sends to env `PF_LEDGER_URL` (Resend API) with the `Idempotency-Key` header set to `message.key` and byte-identical bodies, making at most 3 attempts. The API key comes from env and is never logged. The handler never logs headers, tokens, emails or bodies.
- [ ] Unit tests cover every row of the §5.1 mapping table through `handle` with fake deps:
  - D01 header cases;
  - D02/D18 freshness;
  - D04 extra fields;
  - D19 intent-before-dispatch;
  - a dispatch counter that is never above 1;
  - a log spy that never sees token or email text.

### Task 3: Local Edge runtime and HTTP integration (KAN-58, KAN-74)

**Files:**
- `supabase/config.toml`: enable `[edge_runtime]`;
- a guarded serve script `scripts/run-edge-local.cjs`: it starts `supabase functions serve delete-account` with a local env file of non-hosted values and a local ledger sink, holds the run lock, and stops and captures diagnostics on both failure and success;
- `tests/integration/deletion-edge.integration.ts`;
- an explicit entry in `package.json` `test:integration`;
- the CI database job.

- [ ] Before the first local apply, the controller snapshots the local DB (R-4) and runs `supabase migration up`. Workers never reset.
- [ ] Integration cases through the real gateway and function:
  - D01: no header, `apikey` only, a bare JWT, a tampered token;
  - D02/D18: a fresh password session passes; a session with only an `otp` or `recovery` `amr` gets 401 `not_fresh`. Production code has **no freshness override or test hook**. The 300 s boundary is unit-tested in Task 2 with an injected clock. One real-time check (sign in, refresh, wait 305 s, then expect 401 `not_fresh`) runs once as controller evidence through an opt-in script, outside CI;
  - D04;
  - D05: eligible delete, every §6 row gone, `flow_state` cleaned;
  - D06: one ineligible graph;
  - D09: duplicate within 5 min → 409 `in_progress`;
  - D16;
  - D19: the ledger sink sees `intent` before dispatch, plus the outcome keys;
  - D24: Admin delete of a user with a request row is refused;
  - D26: paused → 503 `maintenance`;
  - D27: N parallel `/status` calls for one user don't block another user's call. Record the measured wait.
- [ ] Prove the new file was selected and executed, not only committed. Then run all of `test:integration` and `test:db` against the migrated stack.

### Task 4: App deletion service and lifecycle (KAN-58, KAN-117 contribution, OD-2)

**Files:**
- `lib/account-deletion.ts`: the state machine and service;
- integration in `lib/auth.tsx` and `components/AuthGate.tsx`: reconcile on start while a marker exists, and suppress protected views;
- tests `tests/account-deletion.test.cjs`.

Use `lib/deletion-session.ts` for FreshAuth and revocation; do not duplicate it.

- [ ] Implement the §5.2 states:
  - `Confirming`;
  - `FreshAuth`: ticket first, then fresh sign-in, with the same-user assertion;
  - `Dispatched`: write the OD-2 marker first and refuse when the write fails;
  - `Rejected`;
  - `Unknown`;
  - `Reconciling`: status with the main session. A plain `GET /user` 200 is never terminal;
  - `Deleted` → `CleanedUp`: local signOut, which tolerates errors; remove the PantryFlow storage keys; reset providers; scope guards drop late responses.
- [ ] Never retry the delete request automatically. A new deletion needs a terminal Reconciling result first. Temporary tokens stay memory-only, with no SecureStore.
- [ ] Tests cover:
  - every transition;
  - a marker-write failure;
  - a kill after dispatch and before the response, simulated by re-creating the service with the marker present → reconcile;
  - a 503 `unknown` → Reconciling → `deleted` and → `not_deleted`;
  - `session_not_found` staying Unknown;
  - re-registration with a new UUID not matching an old marker;
  - two-account switching.

### Task 5: Deletion UI (KAN-58, KAN-63 contribution, R-3)

**Files:**
- new route `app/delete-account.tsx`;
- the signed-out "Account deleted" screen;
- a Settings entry gated by `EXPO_PUBLIC_ACCOUNT_DELETION`;
- EN/DE keys;
- component tests under `tests/components/`.

- [ ] Confirming shows one disclosure with the §5.2 content, a password field (the existing `Input` and visibility toggle), a destructive **Delete account** button and Cancel. Cancel sends nothing. Dispatched disables the button and offers no cancel. Each §5.2 Rejected code shows its message. Unknown offers "Check again" and the support contact.
- [ ] Accessibility (local contracts only): labels, focus to errors, announcements, large-font layout, EN and DE.
- [ ] Draft texts are listed in the PR body for owner approval.

### Task 6: Native flow (KAN-74, KAN-65 contribution)

**Files:** `.maestro/account-deletion.yaml`, the proxy forwarding `/functions/v1` to the local gateway in `scripts/e2e-proxy.cjs`, the seed and DB-verify steps in the existing runner, and the e2e build flag.

- [ ] The flow: seed a user → sign in → Settings → Delete account → password → deleted screen. Then verify in the DB that the user, household and lists are gone and the ledger sink saw intent and outcome. Clean up.
- [ ] A second case: the server is paused, so the app shows "maintenance" and nothing is deleted.
- [ ] Workers only edit; the **controller** runs the single Maestro regression at the end of the package (one run per package).

### Task 7: Docs (KAN-58)

- [ ] Spec errata at the top of the spec: the OD-1 orphan purge and the OD-2 marker rule. Keep the dated history.
- [ ] Coverage matrix: map D01–D27 and V02/V02b/V02c to the tests that now exist. Mark the rest open with their owner, for example I-c.
- [ ] Operator guide: paused deploy, pause-and-drain, **daily ledger check during beta and always before restore**, operator reconciliation and the restore selection (§7). This is a local draft; no live qualification is claimed.
- [ ] Advisory register: add the server import graph from `deno.json` (KAN-211 final). The I-b plan §1 gets one dated evidence paragraph, and its task checkboxes are ticked where done.

### Task 8: Package close (controller)

- [ ] Final whole-branch review on `opus` against the spec, then one fix wave and a scoped re-review.
- [ ] Gates on the final head:
  - `test:fast`;
  - `test:independence`;
  - `test:isolated`;
  - `test:db`;
  - `test:integration`;
  - one Maestro regression;
  - Android CI once, on the PR.
- [ ] Merge main into the branch, push it, and open one PR. Merging and Jira changes wait for the owner's go per item.
