# Hosted read-only catalog read for the deletion design — 2026-12-04

**What this is:** the hosted read of package I-a, task 3 ([plan](https://github.com/Micha0371/PantryFlow/blob/c76c17efbcbfbb228c54d79fbe0d86ec83e68ba9/docs/planning/2026-12-04-package-i-a-plan.md)), for deletion spec v0.11.5:
- FV-B3 (the auth-schema foreign keys);
- FV-B1, B9 and B10 by privileges;
- the hosted timeouts for FV-B8;
- an aggregate for OD-B7.

**Authorization:** the owner approved the exact text of both query files on 2026-12-04 ("go for both").

**Hosted results only.** Whether the trigger, the function and the RPC boundary actually **run** on hosted is not shown by a catalog read. Those checks moved to I-c as post-deploy checks (owner decision 4, 2026-12-04).

## Run

| Item | Value |
|---|---|
| Queries | [`evidence/2026-12-04-hosted-deletion-read.sql`](evidence/2026-12-04-hosted-deletion-read.sql), [`evidence/2026-12-04-hosted-flow-state-age.sql`](evidence/2026-12-04-hosted-flow-state-age.sql), unchanged from the approved text |
| Command | `node node_modules/supabase/dist/supabase.js db query --remote=oiqteedkfwmcertgxqga --read-only --workdir C:/pffv4/hosted --file <absolute path> --output-format json`, from `pantry-flow/` |
| CLI | 3.2.0 |
| Workdir | `C:/pffv4/hosted`, created empty (no `config.toml`, no `.env`); no `SUPABASE_*` variable set |
| Time | 2026-12-04 06:25:29 to 06:25:32 +01:00 |
| Target lines | `Target: project oiqteedkfwmcertgxqga` and `Target: project PantryFlow_Emergent (oiqteedkfwmcertgxqga) · production`; exit code 0 for both |
| Secrets | none printed or recorded; stderr held only the target line and the CLI update notice |

Before the hosted run, both files were run once against the local test stack (`Target: local stack`) to check the syntax. The local values are given below for comparison.

## Results

### FV-B3: foreign keys (hosted)

Every FK that references `auth.users`, `auth.sessions` or `auth.mfa_factors`:

| Referenced table | Table (constraint) | ON DELETE |
|---|---|---|
| `auth.users` | `auth.identities` (`identities_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.sessions` (`sessions_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.mfa_factors` (`mfa_factors_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.mfa_recovery_code_sets` (`mfa_recovery_code_sets_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.one_time_tokens` (`one_time_tokens_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.oauth_authorizations` (`oauth_authorizations_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.oauth_consents` (`oauth_consents_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.webauthn_challenges` (`webauthn_challenges_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.webauthn_credentials` (`webauthn_credentials_user_id_fkey`) | CASCADE |
| `auth.users` | `auth.scim_users` (`scim_users_user_id_fkey`) | **SET NULL** |
| `auth.users` | `public.profiles` (`profiles_id_fkey`) | CASCADE |
| `auth.users` | `public.pantry_households` (`pantry_households_owner_id_fkey`) | CASCADE |
| `auth.users` | `public.pantry_household_members` (`pantry_household_members_user_id_fkey`) | CASCADE |
| `auth.users` | `public.pantry_items` (`pantry_items_created_by_fkey`) | SET NULL |
| `auth.users` | `public.pantry_shopping_items` (`pantry_shopping_items_created_by_fkey`) | SET NULL |
| `auth.sessions` | `auth.refresh_tokens` (`refresh_tokens_session_id_fkey`) | CASCADE |
| `auth.sessions` | `auth.mfa_amr_claims` (`mfa_amr_claims_session_id_fkey`) | CASCADE |
| `auth.mfa_factors` | `auth.mfa_challenges` (`mfa_challenges_auth_factor_id_fkey`) | CASCADE |
| `auth.mfa_factors` | `auth.mfa_recovery_code_sets` (`mfa_recovery_code_sets_mfa_factor_id_fkey`) | CASCADE |

- **`auth.flow_state`:** no FK at all (0 constraints).
- **Auth schema migration:** `max(version)` = `20261116120000` on hosted, against `20261030120000` on the local test stack (CLI 3.2.0).

**Evaluation:**
- The FK set and every `ON DELETE` action are **identical** on hosted and local. The spec's cascade claims (§1, §6) hold on hosted:
  - sessions, identities, factors and one-time tokens cascade from the user;
  - refresh tokens and AMR claims cascade through sessions;
  - the app tables match migrations 00001, 00002 and 00004.
- **Not in the spec yet:** the OAuth, WebAuthn and SCIM tables (newer Auth features; the app uses none of them). `scim_users` is SET NULL, not CASCADE. It holds no PantryFlow data (no SCIM is configured), but §6 should list it.
- **Hosted Auth's schema is newer than local's.** That doesn't change the FK set. It does mean the hosted Auth version may have moved since FV-A1 (v2.198.0 on 2026-11-21). Re-read the version before the I-c deploy.

### FV-B1 and FV-B9: privileges (hosted)

| Item | Hosted | Local |
|---|---|---|
| Owner of `auth.users` | `supabase_auth_admin` | same |
| `postgres` TRIGGER on `auth.users` | true | same |
| `postgres` DELETE / SELECT on `auth.users` | true / true | same |
| `postgres` USAGE on schema `auth`; CREATE on the database | true; true | same |
| `postgres` rolsuper / rolbypassrls / member of `supabase_auth_admin` | false / true / false | same |
| Existing non-internal triggers on `auth.users` | `on_auth_user_created` → `handle_new_user()` only | same |
| Schema `private` | **absent** | absent |
| Existing `account_deletion%` relations / `pf_delet%` functions | 0 / 0 | 0 / 0 |

**Evaluation:**
- **FV-B1 (permission part):** `postgres` holds TRIGGER on `auth.users`, so it may create the `BEFORE DELETE` guard trigger.
  - `postgres` is neither owner nor a member of the owner role. That is consistent with spec §2's statement that `postgres` cannot disable the trigger once created.
  - **Whether** the trigger fires for Auth's deletes on hosted is an I-c post-deploy check.
- **FV-B9 (permission part):** `postgres` holds DELETE on `auth.users`, so a `postgres`-owned `SECURITY DEFINER` function can delete from it. Whether it runs, and whether `set_config` reaches the trigger, is an I-c post-deploy check.
- **Schema `private` doesn't exist on hosted.** Migration 00007 (KAN-58) must create it, with `USAGE` only for `service_role` (spec §2 item 4).

### FV-B10 and FV-B8: settings (hosted)

| Role | Setting | Hosted | Local |
|---|---|---|---|
| `authenticator` | statement_timeout / lock_timeout | 8s / 8s | same |
| `authenticated` | statement_timeout | 8s | same |
| `anon` | statement_timeout | 3s | same |
| `service_role`, `postgres` | (none of the read keys) | — | — |
| database level | (none of the read keys) | — | — |

`pgrst.db_schemas` isn't set as a role setting on hosted. The exposed schemas are configured outside the database (API settings), so this read can't show them. The FV-B10 hosted RPC check in I-c covers it: `private` must answer PGRST106.

**Evaluation:** the hosted `authenticator` timeouts equal the local values the spec assumes (§4.2 "Timeouts"). The 5 s fence `lock_timeout` stays below the 8 s statement timeout on hosted too, for a single waiter; under contention round 4b (local) saw fences end at up to 8 s, so the spec treats any fence error as 'fence not completed' (spec v0.12 §4.2). The service role's RPCs run under `authenticator`'s settings, as locally. Re-check this in I-c through a real RPC.

**Default privileges in `public` (hosted, identical to local):**
- tables, sequences and functions created by `postgres` or `supabase_admin` grant full rights to `anon` and `authenticated`;
- for example, tables get `anon=arwdDxtm/postgres`.

This confirms spec §2 item 4: the explicit `REVOKE … FROM PUBLIC, anon, authenticated` on both tables and every wrapper is required on hosted.

### OD-B7: `auth.flow_state` age (hosted, aggregate)

| Rows | Older than 24 h | Oldest row |
|---|---|---|
| 9 | **9** | **24 days 19 hours** |

**Evaluation:**
- Auth v2.198.0 deletes flow states older than 24 hours only when `DB.CleanupEnabled` is set (spec R-2b). All 9 rows are older than 24 hours, and the oldest is about 25 days old: **overdue rows were observed, so the 24-hour cleanup is not confirmed.** Disabled cleanup is one possible explanation; failing cleanup or changed provider behaviour are others (the hosted Auth version was not re-read since FV-A1 on 2026-11-21).
- **Correction (Codex review of v0.12, V12-3):** the query file's comment "If the oldest row is much older than 24 h, the cleanup is not enabled" overstates what an age aggregate can show. The file stays unchanged because it is the text the owner approved; this record carries the corrected reading.
- The owner's 2026-11-26 decision on OD-B7 required the hosted cleanup to be confirmed (or observed under KAN-77) before the leftover rows count as acceptable. **That condition is not met: the cleanup is not confirmed**, and OD-B7 needs a new owner decision (approval summary).
- The read shows ages only. It doesn't show which rows belong to deleted users.

### FV-A1 gap: access-token lifetime

The owner read the dashboard on 2026-12-04: access-token expiry **3600 seconds**. This closes the FV-A1 gap ("not captured" in the [2026-11-21 record](2026-11-21-hosted-auth-read-fv-a1.md)) and matches OD-A8 (keep 3600 s).

## Still open for I-c (post-deploy, hosted)
- **FV-B1:** the trigger fires for Auth's deletes and refuses a guarded user.
- **FV-B9:** the function deletes; `set_config` reaches the trigger; the cascades run.
- **FV-B10:** the `P0001` code, message and `details` arrive through hosted PostgREST; `anon` and `authenticated` get 42501; `private` answers PGRST106.
- **FV-B8:** the fence and statement timeouts inside a hosted Edge invocation.

Not post-deploy: **the Auth version re-read** belongs to the pre-deploy gate (overview §5, v0.12.1).
