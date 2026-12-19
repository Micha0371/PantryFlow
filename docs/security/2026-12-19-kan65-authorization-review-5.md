# KAN-65: authorization review 5 (lifecycle, deletion and premium exposure), 2026-12-19

[KAN-65](https://michaelwuerthner.atlassian.net/browse/KAN-65) (Review and test authorization, lifecycle and unused premium exposure), under KAN-46 (Qualify security, migrations and operational recovery). This is the repeat review that [review 4](https://michaelwuerthner.atlassian.net/browse/KAN-65) (comment 10128, external reviewer, main 5481728, 2026-12-04) asked for after the deletion implementation (KAN-58/59). Since review 4, main has added migrations 00005 to 00008, and in-app deletion was activated on hosted on 2026-12-15.

- **Reviewed commit:** main `86e4eb4`, plus the tests of branch `feat/kan65-authz-review`. The merge commit is recorded in the KAN-65 close-out comment.
- **Scope:** every operation a client (the `anon` key, or an ordinary signed-in user) can reach: PostgREST over the schemas in `pantry-flow/supabase/config.toml` `[api] schemas` (`public`, `graphql_public`), Auth (GoTrue), and the `delete-account` Edge Function.
- **Out of scope:** the mobile session storage (KAN-117, deferred to the public gate), the hosted-only state (see "Not claimed"), and the dependency and logging review (KAN-66).
- **Method:** the migrations and the Edge Function code were read on `86e4eb4`, and the effective grants were read from the local PostgreSQL 17 catalog (read-only, 2026-12-19 01:3x). New tests on this branch pin each claim: the pgTAP guard `exposed_surface.test.sql` and the integration file `lifecycle-isolation.integration.ts`.

## Result

No High, Medium or Low authorization defect was found. One guard gap was closed on this branch (F1). The premium flag stays as it is, pending the owner's decision (section "Premium exposure").

## Client-reachable surface

| Surface | What a client can do | Evidence (tests) |
| --- | --- | --- |
| The five app tables (00001-00006, grants made explicit by 00008) | `authenticated`: SELECT on all five tables; INSERT and UPDATE only on the allowlisted columns; DELETE on pantry and shopping rows. All of it is limited to the caller's household by RLS. `anon`: nothing. | `original_grants.test.sql` (full matrix, real operations, foreign sentinels), `write_isolation.test.sql`, `write-isolation.integration.ts` (HTTP) |
| Creator and timestamp restrictions | `created_by` must equal the caller on insert. `created_at`, `updated_at`, `completed_at`, `household_id` (on update) and `id` are not client-writable; the triggers set the timestamps. | `original_grants.test.sql` ("client cannot rewrite ... attribution / ownership"), `write_isolation.test.sql` |
| Pantry and shopping unique rules | A unique index on the normalized name per household, and on the open shopping name per household. They hold under concurrent direct-API writes. | `slice_1_1.test.sql`, `shopping.test.sql`, `behavior.integration.ts` (concurrent inserts and renames), `cart.integration.ts` |
| Preferences (`profiles.name`, `profiles.language`) | UPDATE on the caller's own row only. | `write_isolation.test.sql`, `write-isolation.integration.ts`, **L2** (foreign language PATCH over HTTP) |
| Deletion tables and functions (00007) | Nothing. Every `private.*` helper and every `public.pf_deletion_*` / `pf_delete_own_account` wrapper is executable by `service_role` only. The request and admission tables are closed to `anon` and `authenticated` for every privilege. | `account_deletion.test.sql` (matrix, exact inventory, role denials), **L1** (the same refusals over HTTP: `anon` gets 401 and `authenticated` gets 403, both with code 42501; the allowed `rpc/pantry_trim_item_name` is the positive control) |
| `delete-account` Edge Function | A signed-in user can delete only their own account. The user id comes only from the verified token (`auth.ts` `subjectOf`, matched against the Auth user lookup), and the request body carries only `ticket`. The gateway JWT check stays on (KAN-224). | `deletion-edge-auth.test.cjs`, `deletion-edge.integration.ts`, **L6** (a body naming another user as `user_id` or `p_user` gets 400 `unexpected_field`, and nothing is created), **L7** (a real deletion leaves the other household byte-equal) |
| Sign-up | Auth creates the user. `handle_new_user()` copies only `name` from the metadata, so `is_premium` stays at its default. | `trigger_functions.test.sql`, **L3** (metadata `is_premium: true` gives false) |
| Recovery and change password | Auth only. No app SQL is involved, and the resulting sessions are ordinary `authenticated` JWTs. A password change requires the current password (KAN-181). | `password-recovery.integration.ts`, `password-change*.test.cjs`, [hosted probe 2026-12-18](../testing/2026-12-18-kan181-hosted-change-probe.md), **L4/L5** (both sessions reach 0 foreign rows and change nothing) |
| RPC and GraphQL | Clients can execute only `public.pantry_trim_item_name(text)` (pure, `authenticated`) and `graphql_public.graphql(...)` (the GraphQL entry point, which uses the same grants and RLS). No SECURITY DEFINER function in an exposed schema is client-executable. | **`exposed_surface.test.sql`** |

## Findings

- **F1 (guard gap, fixed on this branch).**
  - **Cause:** in `public` and `graphql_public`, the default privileges of `postgres` and `supabase_admin` give `anon` and `authenticated` all table privileges on new tables, EXECUTE on new functions and USAGE/SELECT/UPDATE on new sequences. The earlier tests checked only the objects they named.
  - **Risk:** a future migration that forgot its REVOKE would have exposed a new object, and every test would still have passed. This was not a current defect: the local catalog showed no such grant.
  - **Fix:** `exposed_surface.test.sql` compares the whole effective client surface (relations, columns, sequences, functions and procedures, schema USAGE/CREATE) with an exact allowlist, in both directions. A negative control in the same rollback shows that it reports a new table, function, sequence, column grant, schema and SECURITY DEFINER function. `tests/exposed-surface.test.cjs` keeps the guard's schema list equal to `config.toml`.
- **F2 (accepted, unchanged):** `pantry_trim_item_name(text)` is callable by `authenticated` through `/rpc`. It is a pure, immutable string function. Item writes need it (the invoker trigger, the CHECK constraint and the index expression; see 00008).
- **F3 (accepted, unchanged):** the owner can read their own `is_premium` value (table SELECT on their own profile row). See the next section.

## Premium exposure (PF-PREMIUM-001)

- **Where it stands:** `profiles.is_premium` (00001, default false) is not used by the app. No app code reads or writes it; only `scripts/verify-hosted.cjs` reads it, to prove that a write is refused.
- **What clients can do:** they cannot write it by UPDATE, by upsert or through sign-up metadata. They can read only their own row.
- **No change:** this review changed no value and reset no flag.
- **Options for the owner:**

| Option | Effect | Cost |
| --- | --- | --- |
| **(a) Keep the protected column (recommended; review 4's recommendation)** | Nothing changes. Escalation is refused and pinned by tests. | None. The column remains as dormant schema. |
| (b) Isolate it: revoke SELECT on the column from `authenticated` | Clients can no longer read their own flag. | It breaks `select('*')` on `profiles` and `scripts/verify-hosted.cjs:197`, and it needs a migration and a hosted push, each with its own go. |
| (c) Remove it | It drops the column. | It needs a separately approved migration, after an owner-authorized hosted census of the existing values (counts only). A non-false value is then a data decision, never a silent reset. |

- **Hosted census not run:** the hosted values were not read (the owner decided on 2026-12-19 that no hosted reads would be made in this package).

## Not claimed

- **Hosted:** this review reads and tests only the local stack.
  - The hosted project holds objects that are not in the migrations: `public.rls_auto_enable()` and the `ensure_rls` event trigger. Client EXECUTE on that function was revoked on 2026-12-14 (KAN-275; [hosted baseline adoption](../testing/hosted-baseline-adoption.md)).
  - Hosted default privileges and extensions (for example `pg_graphql`) can also differ from local.
  - A hosted run of the exposed-surface query is the open hosted validation for KAN-65 (owner item; owner decision 2026-12-19).
- **Session storage on the device** (KAN-117) and **`(select auth.uid())` policy performance** (KAN-134) are separate tickets. KAN-134 rewrites every policy; the tests of this branch pin the policy behaviour before it.
