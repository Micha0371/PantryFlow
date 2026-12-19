# KAN-57 approval summary — account deletion design v0.12.2 (2026-12-04)

For the owner. Closing KAN-57 (account-deletion design) approves the items below and nothing else. Details: [deletion spec v0.12](2026-11-19-account-deletion-spec.md), [overview v0.12](2026-11-19-account-lifecycle-overview.md). Every status says where it was shown: **local** (disposable stack), **hosted catalog** (read-only SQL), **owner dashboard read** (read by the owner in the Supabase dashboard), **documentation claim** (provider docs, not tested) or **I-c** (a check on hosted after deploy).

## What closing KAN-57 approves
- The design in spec v0.12 as the basis for KAN-58 (database migration and Edge Function).
- Nothing is authorized to run: this is a written contract plus evidence.

## What it does not approve
- Implementation (KAN-58), the migration, any hosted change, deploy (KAN-59), publication or the public texts (KAN-72).
- Any release build. The Codex review of v0.12 is done; its fixes are in v0.12.1 (see the end).

## Decisions taken
- **OD-B1, option B:** the app signs in again, the function verifies the fresh token (conditions folded into spec §3).
- **OD-B2:** guard active only for self-service requests.
- **OD-B3, accepted today:** 5 deletion requests per user per 24 h and a **5-minute** in-flight window. **The spec said 2 minutes; v0.12 changes it to 5** (§5.1, §5.3, D09); **you confirmed 5 minutes on 2026-12-04.** Local test: 4 min 50 s is refused as in progress, 5 min 10 s is superseded, the 6th request in 24 h is refused.
- **OD-B4 (2026-11-26):** 90 days after case closure for **support records** (the support thread and the minimal log), then deletion; subject to legal review and any legal hold. It sets no period for the Auth audit log (R-2), which is provider-retained (FV-A1: not in the database, 24 h on Free, documentation claim).
- **OD-B6:** maintenance pause with drain. **OD-B8:** restore blocked per unresolved ledger intent. **OD-B9, option X:** deletion runs in one service-only database function, not the Auth Admin API.

## Owner decisions taken 2026-12-04 (were open)
Both taken as recommended: **OD-B7 option (a), conditional on its tests**, and **OD-B5a daily during the beta, always before a restore.**

1. **OD-B7, reopened, then decided (a).** Your 2026-11-26 decision needed hosted cleanup of `auth.flow_state` to be confirmed. The hosted read shows 9 rows, all older than 24 h (oldest about 24 days 19 h), so the 24-hour cleanup is **not confirmed** (disabled cleanup is one explanation; failing cleanup or changed provider behaviour are others; the hosted Auth version was not re-read since 2026-11-21). The condition of your decision is therefore not met. Such rows hold a user id and sign-in flow data; after a deletion, rows left behind would keep the deleted user's id. The read cannot show whether any of the 9 belongs to a deleted user. Options:
   - **(a)** the deletion function deletes the user's rows after the confirmed delete, in the same transaction. It must be shown to: have the privileges (read before deploy on hosted), touch only that user's rows, roll back the whole deletion if it fails, and handle a sign-in flow row Auth might write for the user while the deletion runs (no FK stops that; KAN-58 tests whether it can happen);
   - **(b)** a periodic purge of rows older than N days (needs N, a scheduler and failure handling);
   - **(c)** accept and disclose (needs your explicit acceptance and a privacy-notice text).
   - **Recommendation: (a), conditional on those tests.** It needs no schedule. It changes your "no additional privileged deletion" decision of 2026-11-26.
2. **OD-B5a, decided as recommended:** how often the operator checks for deletions whose ledger outcome is missing (the `ledger_failed` case; spec §7 lists intents without an outcome older than one hour). **Recommendation: daily during the beta**, and always before any restore; unresolved intents block a restore anyway. Revisit when deletions become frequent.

## New design items for KAN-58 (from the evidence)
- **Pool protection (open, recommendation only):** ten blocked calls reached the local PostgREST pool's apparent ceiling of 10, and an unrelated user's call waited 3.8 s once; "5 to 8 s" is round 4b's estimate, not a measurement, and the lock holder was a direct pg session (whether an API-only user can hold the lock long enough is not shown). The spec has always said the status request shares the request rate limit, but the only specified counter sits in admission, so fence and status calls are not counted. KAN-58 must bound them per user, across all running copies of the function (a flag inside one copy is not enough), without blocking the fences that reconciliation needs. Its review and test D27 must pass before deploy.
- **The function refuses a missing or non-Bearer `Authorization` itself.** Locally a request with only an `apikey` header got past the gateway. This is a new requirement: the local probe refused that request only because the empty token failed verification, and did not check the scheme (KAN-58 test D01).
- **Any `getUser` error is a 401.** supabase-js reports a gone session differently from a gone user; never branch on the status alone.
- **`iss` is compared with a configured public project URL,** not the function's internal `SUPABASE_URL`.
- **A fence that does not complete** (`55P03`, `57014` or any other error) gives 503 `unknown` and no new proof of what the request did; a proof from before it (the request was definitively rejected) still counts; under contention fences end between about 5 and 8 s (up to the 8 s statement timeout), an invocation lasts 18 to 24 s.
- **`PF_DELETION_ACCOUNT_GONE`:** ENSURE_ROW matches schema, table and constraint name. Local: confirmed. Message-language independence is by construction, **not demonstrated** (no non-English catalog in the image).

## Residual risks (stated plainly)
- A fresh token stolen within its 300 s window, while its session is alive, can trigger deletion; this is equivalent to a just-stolen password.
- **Rate-limit advantage of mechanism B is a provider assumption.** Locally no limiter runs as the CLI configures the stack, and with a configured header a client that controls the header can evade it. The demonstrated bound is 5 requests per 24 h per user.
- Until KAN-58 bounds fence and status calls per user, one user could tie up the connection pool with blocked calls.
- `auth.flow_state` rows of deleted users remain until OD-B7 (a) is implemented (KAN-58). If KAN-58 shows Auth can still write a row for U during the deletion, that residual comes back to you (purge or disclosure).
- Hosted behaviour (trigger, function run, gateway, keying, pool, invocation limits) is not shown yet; documentation claims (Edge limits 150 s Free / 400 s paid) are untested.
- Offline devices keep local data until they reconnect; backups, Resend retention and legal periods remain unverified or under legal review (spec §7).

## Deploy is not activation
- **Before deploy:** KAN-58's local tests pass (including D26 and D27), OD-B7 (a) is implemented and tested, the pool protection is reviewed, the hosted Auth version is re-read, and the daily OD-B5a check is in the operator runbook.
- **Deploy** leaves deletion **paused** (the migration seeds the pause), so nobody can delete yet.
- **After deploy:** the checks below run on test accounts, with the pause lifted only for that window.
- **Activation:** only after every check passes and you approve; the app build with the in-app flow ships after that.

## I-c post-deploy checks (hosted, after KAN-58 and KAN-59, each under its own go)
- FV-B1, B9, B10 runs: trigger fires, function deletes, `set_config` reaches the trigger, `P0001` through hosted PostgREST, `anon` and `authenticated` get 42501, `private` answers PGRST106.
- FV-B4 at the hosted gateway (including an `apikey`-only request), hosted JWKS and `iss`, a real `is_anonymous` token if enabled.
- FV-B7 Resend idempotency first (no Resend setup before this): no deletion runs without an accepted ledger intent. FV-B6 hosted keying.
- FV-B8 hosted invocation limits and pool behaviour. D26 with the real function.
- Schema `private` is absent on hosted; migration 00007 creates it. (The Auth version re-read moved to before deploy: hosted Auth schema migration `20261116120000` is newer than local `20261030120000`.)

## Evidence
- [Round 4a, local](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4a.md); [round 4b, local, documentation claims labelled](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md).
- [Hosted catalog read](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md); [FV-A1 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-21-hosted-auth-read-fv-a1.md) (access-token lifetime 3600 s read by the owner on 2026-12-04, matching OD-A8).
- Plan: [package I-a](https://github.com/Micha0371/PantryFlow/blob/c76c17efbcbfbb228c54d79fbe0d86ec83e68ba9/docs/planning/2026-12-04-package-i-a-plan.md).

## Pending
- **Codex review of v0.12:** done, verdict "close with fixes"; the fixes are in v0.12.1 ([review record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/reviews/2026-12-04/README.md)). Codex asked that OD-B7 and OD-B5a be decided before KAN-57 counts as fully settled; both were decided on 2026-12-04.
- KAN-57 moves to Done only after you approve this summary.
