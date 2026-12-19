# KAN-65: authorization review 5 (lifecycle, deletion and premium exposure), 2026-12-19

[KAN-65](https://michaelwuerthner.atlassian.net/browse/KAN-65) (Review and test authorization, lifecycle and unused premium exposure), under KAN-46 (Qualify security, migrations and operational recovery). This is the repeat review that [review 4](https://michaelwuerthner.atlassian.net/browse/KAN-65?focusedCommentId=10128) (comment 10128, external reviewer, main 5481728, 2026-12-04) asked for after the deletion implementation (KAN-58/59). Since review 4, main has added migrations 00007 (account deletion) and 00008 (explicit original-table grants), and in-app deletion was activated on hosted on 2026-12-15.

- **Reviewed commit:** main `86e4eb4`, plus the tests of branch `feat/kan65-authz-review`. The merge commit is recorded in the KAN-65 close-out comment.
- **Scope:** every operation a client (the `anon` key, or an ordinary signed-in user) can reach on the **local stack**:
  - PostgREST over the schemas in `pantry-flow/supabase/config.toml` `[api] schemas` (`public`, `graphql_public`);
  - Auth (GoTrue);
  - the `delete-account` Edge Function;
  - the keys shipped in the app.
- **Out of scope:**
  - the mobile session storage (KAN-117, deferred to the public gate);
  - hosted, Realtime and Storage (see "Not claimed");
  - the dependency and logging review (KAN-66).
- **Method:**
  - The migrations and the Edge Function code were read on `86e4eb4`.
  - The effective grants were read from the local PostgreSQL 17 catalog (read-only, on 2026-12-19, finished before 01:32 local, when the plan recorded its estimate).
  - An independent read-only refute pass (opus) repeated the catalog read and probed the local API as `anon`.
  - New tests on this branch pin the claims: the pgTAP guard `exposed_surface.test.sql` and the integration file `lifecycle-isolation.integration.ts` (L1-L5), plus L6 and L7 in `deletion-edge.integration.ts`.

## Result

On the local stack, no authorization defect was found (F1, a Low guard gap, was closed on this branch). Hosted is not validated: that is the open owner item (see "Not claimed"). The premium flag stays as it is, pending the owner's decision (section "Premium exposure").

## Client-reachable surface

Every row holds on the local stack and is pinned by the tests in its last column, or by the code read named there.

| Surface | What a client can do | Evidence (tests) |
| --- | --- | --- |
| The five app tables (00001-00006, grants made explicit by 00008) | `authenticated`: SELECT on all five tables; INSERT and UPDATE only on the allowlisted columns; DELETE on pantry and shopping rows. All of it is limited to the caller's household by RLS, which is enabled on every table in `public`. `anon`: no privilege. | `original_grants.test.sql` (full matrix, real operations, foreign sentinels), `write_isolation.test.sql`, `write-isolation.integration.ts` (HTTP) |
| Creator and timestamp restrictions | `created_by` must equal the caller on insert. `created_at`, `updated_at`, `completed_at`, `household_id` (on update) and `id` are not client-writable; the triggers set the timestamps. | `behavior.integration.ts` ("profile privileges and immutable creator/household/timestamps", and the shopping forged-author and timestamp cases), `shopping.test.sql` ("update time server managed"), `original_grants.test.sql` (column matrix; attribution and ownership rewrite refused) |
| Pantry and shopping unique rules | A unique index on the normalized name per household, and on the open shopping name per household. They hold under concurrent direct-API writes. | `slice_1_1.test.sql`, `shopping.test.sql`, `behavior.integration.ts` (concurrent inserts, renames and reopens), `cart.integration.ts` |
| Preferences (`profiles.name`, `profiles.language`) | UPDATE on the caller's own row only. | `write_isolation.test.sql`, `write-isolation.integration.ts`, **L2** (a foreign language PATCH over HTTP matches 0 rows) |
| Deletion tables and functions (00007) | No privilege. Every `private.*` helper and every `public.pf_deletion_*` / `pf_delete_own_account` wrapper is executable by `service_role` only. The request and admission tables are closed to `anon` and `authenticated` for every privilege. | `account_deletion.test.sql` (matrix, exact inventory, role denials), **L1** (the same refusals over HTTP: `anon` gets 401 and `authenticated` gets 403, both with code 42501; the allowed `rpc/pantry_trim_item_name` is the positive control) |
| `delete-account` Edge Function | A signed-in user can delete only their own account. The user id comes only from the verified token (`auth.ts` `subjectOf`, matched against the Auth user lookup). `/request` accepts only `ticket` in the body, and the ticket is bound to the caller's own request row. The gateway JWT check stays on (KAN-224). | `deletion-edge-auth.test.cjs`, `deletion-edge.integration.ts`, **L6** (a body naming another user as `user_id` or `p_user` gets 400 `unexpected_field`, and nothing is created), **L7** (a real deletion leaves the other household byte-equal) |
| No admin secret in the client | The app reads only the project URL and the publishable (anon) key (`lib/supabase-config.ts`). The release build refuses a secret or `service_role` key as the anon key, and it scans the bundle and source maps for one. The Edge Function holds its service key on the server side only. | `build-release.test.cjs`; code read: `lib/supabase-config.ts`, `supabase/functions/delete-account/index.ts` (line 11 reads `PF_SERVICE_SECRET_KEY` from the environment) |
| Sign-up | Auth creates the user. `handle_new_user()` copies only `name` from the metadata, so `is_premium` stays at its default. | `trigger_functions.test.sql`, **L3** (metadata `is_premium: true` gives false) |
| Recovery and change password | Auth only. No app SQL is involved, and the resulting sessions are ordinary `authenticated` JWTs. A password change requires the current password (KAN-181). | `password-recovery.integration.ts`, `password-change*.test.cjs`, [hosted probe 2026-12-18](../testing/2026-12-18-kan181-hosted-change-probe.md). **L4** tests the recovery session right after the code exchange, before the new password is set. **L5** tests a new password sign-in after a change made with `auth.updateUser`. Both read 0 foreign rows, and their foreign updates and deletes match nothing. |
| RPC and GraphQL | Clients can execute only `public.pantry_trim_item_name(text)` (pure, `authenticated`) and `graphql_public.graphql(...)` (also held by PUBLIC, the Supabase default). On the local stack `graphql_public.graphql` is the Supabase placeholder: pg_graphql is not installed, and `/graphql/v1` answers "pg_graphql extension is not enabled". Where pg_graphql is enabled it serves the same tables under the same grants and RLS; that was not tested here. No SECURITY DEFINER function in an exposed schema is client-executable. | **`exposed_surface.test.sql`** |

## Findings

| ID | Severity | Status |
| --- | --- | --- |
| F1 | Low (a guard gap, not a current defect) | Fixed on this branch |
| F2 | None (informational) | Accepted, unchanged |
| F3 | None (informational) | Accepted, unchanged; the owner decides the premium disposition |

- **F1 (guard gap).**
  - **Cause:** in `public`, the default privileges of `postgres` and `supabase_admin` give `anon` and `authenticated` all table privileges on new tables, EXECUTE on new functions and USAGE/SELECT/UPDATE on new sequences. In `graphql_public`, those of `supabase_admin` do the same. The earlier tests checked only the objects they named or matched by name pattern.
  - **Risk:** a future migration that forgot its REVOKE would have exposed a new object, and every test would still have passed. The local catalog showed no such grant.
  - **Fix:** `exposed_surface.test.sql` compares the whole effective client surface with an exact allowlist, in both directions: relations, columns, sequences, functions and procedures, and schema USAGE/CREATE. A negative control in the same rollback shows that it reports a new table, function, sequence, column grant, schema and SECURITY DEFINER function. `tests/exposed-surface.test.cjs` keeps the guard's schema list equal to `config.toml`.
  - **Limits:** the guard covers grants only. RLS enablement, policies and view `security_invoker` are pinned by the behavioural tests (the foreign sentinels in `original_grants` and `write_isolation`), not by this guard. Objects in non-exposed schemas (realtime, storage, supabase_functions) are checked only at schema-USAGE level, because PostgREST cannot reach them.
- **F2:** `pantry_trim_item_name(text)` is callable by `authenticated` through `/rpc`. It is a pure, immutable string function. Item writes need it (the invoker trigger, the CHECK constraint and the index expression; see 00008).
- **F3:** the owner can read their own `is_premium` value (table SELECT on their own profile row). See the next section.

## Premium exposure (PF-PREMIUM-001)

- **Where it stands:** `profiles.is_premium` (00001, default false) is not used by the app. No app code reads or writes it. Only `scripts/verify-hosted.cjs` touches it: it reads the profile with `select=*` (`:138`) and attempts a flip (`:197`) to prove that the write is refused.
- **What clients can do:** they cannot write it by UPDATE, by INSERT (so not by upsert either; `original_grants.test.sql` "client cannot create profile") or through sign-up metadata. They can read only their own row.
- **No change:** this review changed no value and reset no flag.
- **Options for the owner:**

| Option | Effect | Cost |
| --- | --- | --- |
| **(a) Keep the protected column (recommended; review 4's recommendation)** | Nothing changes. Escalation is refused and pinned by tests. | None. The column remains as dormant schema. |
| (b) Isolate it: revoke SELECT on the column from `authenticated` | Clients can no longer read their own flag. | It breaks `select('*')` on `profiles` (as used by `scripts/verify-hosted.cjs`), and it needs a migration and a hosted push, each with its own go. |
| (c) Remove it | It drops the column. | It needs a separately approved migration, after an owner-authorized hosted census of the existing values (counts only). A non-false value is then a data decision, never a silent reset. |

- **Hosted census not run:** the hosted values were not read (owner decision 2026-12-19: no hosted reads in this package).

## Not claimed

- **Hosted:** this review reads and tests only the local stack.
  - The hosted project holds objects that are not in the migrations: `public.rls_auto_enable()` and the `ensure_rls` event trigger. Client EXECUTE on that function was revoked on 2026-12-14 (KAN-275; [hosted baseline adoption](../testing/hosted-baseline-adoption.md)).
  - Hosted default privileges, extensions (for example `pg_graphql`) and the API schema list (a dashboard setting that the guard cannot see) can differ from local.
  - A hosted run of the exposed-surface query, plus a check of the API schema list, is the open hosted validation for KAN-65 (owner item; owner decision 2026-12-19).
- **Realtime and Storage:** neither runs in the local stack, and neither was reviewed or tested.
  - Realtime is on by default. The local catalog read of the refute pass (2026-12-19) showed `realtime.messages` granting `anon` and `authenticated` INSERT and SELECT, gated by RLS only (no policies locally; a Supabase platform default, not a migration of this repository).
  - The hosted Realtime publication and policies, and the Storage buckets and policies, belong to the open hosted validation.
- **Schema metadata:** PostgREST error hints can name functions and their parameter names to `anon`, even where `anon` may not execute them. This is accepted platform behaviour; "no privilege" in the table above refers to privileges, not to metadata.
- **Separate tickets:** session storage on the device (KAN-117) and `(select auth.uid())` policy performance (KAN-134). KAN-134 rewrites every policy; the tests of this branch pin the policy behaviour before it.
