# Pantry Flow

Mobile household inventory with Expo, React Native, TypeScript, and Supabase.
The app includes email/password auth, an in-app password change, pantry CRUD with search and direct stock
status changes, a shopping list, and English and German with language selection.
Pantry rows can add items to shopping regardless of stock status. Shopping also
supports adding all Low/Out pantry items, reopening completed entries, clearing
completed entries, and marking purchased linked pantry items In Stock. Restocking
reuses a matching completed entry where possible and skips items already listed.
The Shopping tab shows its entries as List (the default) or Tiles; the choice is
remembered per account on the device.
Settings includes account details, Change password (it asks for the current
password), language selection with save/retry feedback,
privacy and account-deletion request links, support email, and the app version.
Password recovery is implemented, including native reset routing, password update
and interruption recovery. Hosted/device qualification on Android passed with
the Play build 0.1.4 (6) (KAN-56 Fertig, see
[the KAN-56 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-16-kan-56-hosted-recovery.md)); follow-ups KAN-196/197
are done. In-app account deletion is implemented and was activated on
hosted on 2026-12-15 (the owner lifted the barrier's initial pause; KAN-59). The
Settings entry appears in a release build only when it is made with
`--deletion-entry=on` (the test/e2e build always shows it). A deletion requested
outside the app is a support request run by section 7 of the
[deletion operator guide](../docs/release-readiness/2026-12-06-in-app-deletion-operator-guide.md).
Household invitations are not implemented; premium is deferred. No separate API
server is used.

The configured version, Android version code and package identity live in
[`app.json`](app.json). The [documentation index](../docs/README.md) records the
release position and links to the latest artifact/install evidence. A configured
version is not evidence that an artifact was built, installed or qualified.

## Local setup

Use Node.js 24.16+ on the 24.x line, 26.1+ or newer (the range in
`package.json` `engines`; the randomized test scripts need `--test-randomize`), npm, and a native simulator or development client compatible
with Expo SDK 58. SDK 58 requires a fresh native build. iOS requires 16.4+.
The upgrade status and validation gates are recorded in
[PF-SDK-001](../docs/sdk-upgrade/PF-SDK-001.md).

From `pantry-flow/`:

```sh
npm ci
cp .env.example .env
```

On Windows PowerShell, use `Copy-Item .env.example .env`. If PowerShell blocks
`npm.ps1`, use `npm.cmd` for the npm commands below. The intended hosted project is **pantryflow_emergent**, reference
`oiqteedkfwmcertgxqga`, URL `https://oiqteedkfwmcertgxqga.supabase.co`. The name is
user-supplied; management access is needed to independently verify the dashboard
display name.

Set `EXPO_PUBLIC_SUPABASE_ANON_KEY` to the project's **publishable key** or legacy
public anon key. The variable retains its original name for compatibility; both
key formats are supported. Never put a secret/service-role key in the app. `.env`
is ignored by Git. Restart Metro after changing environment variables.

## Database setup and upgrades

For a new project, apply the migrations in order in its Supabase SQL Editor:

1. `supabase/migrations/00001_first_slice.sql` — new projects only.
2. `supabase/migrations/00002_review_hardening.sql` — new and existing projects.
3. `supabase/migrations/00003_strict_duplicate_prevention.sql` — Slice 1.1.
4. `supabase/migrations/00004_shopping_items.sql` — Slice 2 shopping list.
5. `supabase/migrations/00005_revoke_trigger_function_execute.sql` — revoke
   client EXECUTE privileges on the two sign-up trigger functions.
6. `supabase/migrations/00006_categories_shopping_details.sql` — expanded pantry
   categories and nullable shopping category/note fields.

The [November 21 drift check](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-21-sec02-hosted-drift-check.md)
records hosted migrations 00001–00004. The [coverage matrix, SEC-07](../docs/testing/coverage-matrix.md)
records the owner-applied hosted migration 00005 and privilege read-back on
December 1, 2026. The [00006 execution record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-03-hosted-00006.md)
records its separate hosted application and verification on December 3. These are
dated records, not a fresh hosted verification.
Do not apply migrations to it through the SQL Editor: every later hosted
migration needs its own drift check, review and owner authorization, as described in
[the hosted migration record](../docs/testing/hosted-shopping-migration.md).

Migrations `00007_account_deletion.sql` and `00008_original_table_grants.sql`,
the `delete-account` Edge function and the in-app deletion screens (KAN-58)
implement account deletion. The migration seeds deletion paused; on hosted the owner
lifted the pause on 2026-12-15. The
[hosted record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-07-hosted-00007-00008.md) dates the
hosted application of 00007 and 00008 (2026-12-08); the operator guide records the
paused deployment, the activation and its checks. Neither is
an instruction to deploy or activate. See the
[implementation gates](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/planning/2026-12-05-package-i-b-plan.md).

For any other existing installation, apply only missing migrations. Do not rerun the
first migration over existing tables. Local tests do not apply migrations to the
hosted project; a publishable key cannot run schema migrations.

Migration 2 is transactional. If existing records have invalid names, languages,
categories, or locations, it fails without partially applying its changes.
Correct those records explicitly, then rerun the migration. It does not silently
delete or normalize household data. Before using `is_premium` for entitlement
checks, audit existing values: the original policy allowed self-assignment.

Migration 3 enforces case-insensitive item-name uniqueness within a household.
Leading/trailing whitespace is trimmed before storage; category, location, and
status do not affect uniqueness. Internal spaces are preserved: `Milk Fridge`
and `Milk  Fridge` remain distinct. Add/edit prevalidation gives immediate
feedback, and PostgreSQL rejects racing writes with error `23505`, displayed
through the existing translation mechanism. Editing the same item is allowed.
Identical names in different households are allowed.

If existing normalized names collide, migration 3 aborts without modifying any
items. It also requires explicit cleanup of any legacy surrounding whitespace.
Review and resolve those records intentionally before retrying; no migration
silently renames, merges, overwrites, or deletes them.

The hardened schema:

- Allows users to update only their profile name and language.
- Requires an item's creator to match the authenticated caller on insert.
- Prevents clients from changing item identity, household, creator, or timestamps.
- Validates item names (1–120 characters, not whitespace-only), category, location,
  and stock status. Profile names are limited to 100 characters; locales are EN/DE.
- Maintains item modification times in PostgreSQL.
- Preserves surviving household items when their author is deleted, clearing the
  author reference instead of blocking account deletion.

## Run and verify

```sh
npm start
npm run typecheck
npm test
```

For repeatable hosted checks, `scripts/verify-hosted.cjs --run` uses two disposable
confirmed accounts from the ignored `.env.verification.local` file:

```env
PANTRY_TEST_A_EMAIL=your_disposable_account_a
PANTRY_TEST_A_PASSWORD=its_password
PANTRY_TEST_B_EMAIL=your_disposable_account_b
PANTRY_TEST_B_PASSWORD=its_password
```

Hosted checks write disposable test data; run them only within an authorized
hosted verification task. Run `node scripts/verify-hosted.cjs --preflight` first. The script is pinned
to project `oiqteedkfwmcertgxqga`; it refuses other targets. `--run` creates only
run-specific inventory, restores test profile fields, deletes exact test item IDs,
and signs out its own sessions. Results go into ignored `.verification/`.
`--create-test-accounts --run` may create disposable accounts only when the project
already has email auto-confirm enabled; it never changes auth settings. Those
accounts remain available for device tests and require dashboard deletion when
no longer needed. Their generated passwords are never printed or committed.

Email confirmation should be enabled for the confirmation release gate. Add exact
redirect URLs `pantryflow://auth/callback` and `pantryflowtest://auth/callback` in
Supabase Auth URL Configuration. Open the newest email link on the same installed
app/device that registered or requested the resend: S256 PKCE binds the link to
its persisted verifier. Opening on another device can confirm the email without
authenticating the original app; normal password sign-in remains available.

The login screen offers confirmation-email resend after restart and a separate
Forgot password flow. Recovery uses `pantryflow://auth/reset` (production) or
`pantryflowtest://auth/reset` (local test app). Hosted reset delivery and the redirect
allowlist were qualified on Android in KAN-56; the callback entry alone would not have established them. Invalid or expired callbacks
show translated recovery without granting access. The hosted delivery and Android
acceptance record is [the KAN-56 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-16-kan-56-hosted-recovery.md).
Local `npm run test:integration` verifies real confirmation, expiry, resend, replay
and session restoration through disposable Auth/Mailpit. `npm run test:e2e` includes
the native confirmation journeys after the original Slice 1.1 flow. Auth startup
and sign-out failures retain their visible recovery states.

Smoke test on a device against a disposable account:

1. Register, confirm email if enabled, and sign in.
2. Add three items; returning from the modal should immediately update the list.
3. Edit a name/status and delete an item; verify the list and persisted data.
4. Simulate a failed initial request; verify an error and working retry control.
5. Leave a modal while a request is pending; completion must not pop another screen.
6. Sign out and sign in as another account; no previous inventory should appear.
7. Open an add/edit deep link while signed out; it should redirect to login.

## Code boundaries

- `app/` and `components/`: forms, navigation, presentation, translated feedback.
- `lib/auth.tsx`: session lifecycle and authentication outcomes.
- `lib/password-recovery.ts` and `lib/password-change.ts`: email reset and in-app
  password change; an unclear outcome is never reported as success and starts a sign-out
  everywhere that must be proven.
- `lib/auth-timeout.ts`: 15-second auth-form and 20-second data-request timeouts,
  plus bounded waits for sessions and sign-out without aborting token refresh.
- `hooks/useHousehold.ts`: household lookup/retry, invoked by the shared provider.
- `hooks/usePantryItems.tsx`: shared pantry state and CRUD; scoped by user identity.
- `hooks/household-scope.tsx`: single shared household lookup for providers.
- `hooks/household-list.ts`: shared read side (household-scoped list, stale-read guards) for PantryProvider and ShoppingProvider.
- `lib/pagination.ts`: shared complete-read pagination.
- `lib/pantry-data.ts`: validation, response parsing, and paged inventory reads.
- `lib/database.types.ts`: database types generated from the local schema; do not edit it
  by hand, run `npm run db:types` after a migration.
- `lib/shopping-data.ts`: shopping validation, parsing, error mapping and Supabase operations.
- `hooks/useShoppingItems.tsx`: ShoppingProvider shared state; mounted at the root inside the household scope; used by the Shopping tab, its edit modal and the pantry edit screen's low/out prompt.
- `lib/pantry-shopping.ts`: pantry-to-shopping prompt rules, single/bulk restock
  planning, and plans/outcomes for marking purchased items In Stock.
- `hooks/useShoppingPrompt.ts`: shopping prompts after stock changes.
- `hooks/useShoppingView.ts` and `lib/shopping-view.ts`: the List or Tiles choice, kept
  per account in AsyncStorage and removed by the account-deletion cleanup.
- `lib/profile-language.ts` and `components/LanguageSync.tsx`: account language
  persistence, pending choices, and synchronization with the UI locale.
- `lib/crash-reporting.ts` and `lib/crash-scrub.ts`: optional Sentry initialization
  and event/breadcrumb scrubbing; reporting is disabled when no DSN is configured.
- `components/ScreenErrorBoundary.tsx`: error screen with a retry when a part of the
  app fails to render; the error is reported when crash reporting is on.
- `lib/legal-links.ts`: English/German privacy and account-deletion request URLs.
- `hooks/useItemMutation.ts`: mutual exclusion and abandoned-screen protection.
- `supabase/migrations/`: authoritative database permissions and integrity rules.

All pantry screens consume one provider. Reads are versioned so stale responses
cannot undo mutations or cross identity changes. Reads use deterministic ordering
and pages of 200; a server cap below that size causes an explicit error rather
than silently showing a truncated inventory. This remains an online app without
realtime or offline synchronization.
Both lists support pull-to-refresh and refresh on screen focus or app foreground;
focus/foreground refresh skips reads completed within the last 30 seconds. A
failed refresh retains existing rows and shows a retryable error. A write with
an unknown outcome is reconciled by re-reading rather than reported as success; a
later write does not cancel that re-read.
Unknown category/location values from newer clients display as Other, and an unknown
status displays as Unknown, without rewriting the stored value.
Pending edits/deletes also lock the affected item across screens; leaving a modal
does not allow a second screen to race another change against that same item.

## Test scope and remaining platform work

Tests execute production TypeScript through the TypeScript compiler, real React
hooks/context through the React test renderer, and migrations in PGlite's
PostgreSQL engine. Native UI and network boundaries are mocked. For SQL tests,
only the unavailable `uuid-ossp` extension is replaced with PostgreSQL's built-in
UUID generator; migration permissions, constraints, and triggers run unchanged.

These checks do not replace device tests or inspection of the hosted project's
actual grants, auth settings, migration state, and existing data.

The app runs on Expo SDK 58 (PF-SDK-001, merged in PR #2 and tagged
`pantryflow/sdk58-validated`), validated on Android emulator and a physical
Android device; iOS compilation is not yet verified. The locked tree retains
tooling advisories, some of them rated high; the current assessment is the
advisory register (MWSoftworks `PantryFlow/docs/security/tooling-advisories.md`). Do not use
`npm audit fix --force` to clear them.

## Behavioral regression harness

See [test commands and execution record](../docs/testing/README.md), [coverage matrix](../docs/testing/coverage-matrix.md), and [baseline inventory](../docs/testing/existing-inventory.md). Run `npm run test:fast` for the consolidated fast gate. Docker-backed tests use only the dedicated local Supabase stack; they do not run against the configured hosted app project.
