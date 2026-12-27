# Running the consolidated regression harness

## Integration and required checks

`main` is the integration branch. The historical branch
`pantryflow/slice-1.1-validated` remains at `e6dbcf8`. Pull requests into `main`
require the GitHub Actions `fast`, `database`, `changes` and `android` checks plus the genuine
`SonarCloud Code Analysis` check against an up-to-date
branch, with conversations resolved. Direct pushes, force pushes and branch
deletion are blocked by branch protection, including for administrators.
`changes` and `android` are required since 2026-12-22 (KAN-108). A job that its condition skips
counts as passed, so a docs-only pull request stays mergeable without an Android run, while an
app-code pull request cannot merge until Android passes on its newest head. `changes` is required
because a failed `changes` job would skip `android`, which would then count as passed. A red
required check has no bypass, administrators included: rerun the failed jobs once; if it stays red,
fix it on the branch. Only the owner changes the protection, and records the change in the Jira ticket or pull request that motivates it.
These checks are never weakened to pass: no `NOSONAR` or `# noqa`-style
markers, rule exclusions, `sonar-project` or quality-gate changes (Slice 2, KAN-27).
The `pr-description` check (the PR description has its mandatory fields, see
[risk tiers](../process/risk-tiers.md)) is not a required check, but `github.py merge` refuses any
red check. To fix it, edit the description, then rerun the failed job in the GitHub UI.
Android runs on its own for pull requests and pushes to `main` whose changes reach the app, and on
dispatch and weekly; docs-only and unit-test-only changes skip it (see "When the Android job runs").

The coverage matrix is a living specification: every behavior change, including
Slice 2 work, adds or updates its acceptance scenarios and regression tests in
the same pull request. SDK/native dependency upgrades stay on a separate branch
and require the entire harness, a fresh Android build and a physical-device
smoke test. Production follow-ups remain in `production-follow-ups.md`.

Current regression baseline: annotated tag `pantryflow/slice-2-baseline` (`ec0dbdd`, merge of PR #40), set by the owner on 2026-11-18 when Slice 2 was accepted. Its full Android run is 44225392722 on the tree-identical `505ab2b`; its quality assessment is [the 2026-11-18 QA baseline](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/quality/2026-11-18-quality-assessment-baseline.md). Compare Slice 3 regressions against this tag.

Repository: `Micha0371/PantryFlow`, renamed from `Micha0371/VSCode-Environment` on 2026-11-18. GitHub redirects the old URLs, so links in dated records keep working; never create a new repository under the old name, or the redirect stops. The SonarCloud project key stays `Micha0371_VSCode-Environment`.

Historical reference baseline: `e6dbcf8`. PF-TEST-001 was implemented on `pantryflow/pf-test-001`; use a new branch for subsequent tasks and never rewrite or retag the validated baseline. No application source, business rules, migrations or production configuration are changed for tests.

Read [the existing inventory](existing-inventory.md), [behavior matrix](coverage-matrix.md), and independent production tasks (MWSoftworks `PantryFlow/docs/testing/production-follow-ups.md`).

Hosted checks with confirmed disposable accounts, exact cleanup and read-only
catalog comparison are documented in [hosted verification](hosted-verification.md). Hosted commands on the pinned CLI 3, and the hosted Auth password
procedure and its completed KAN-82 record are in the [hosted CLI 3 guide](hosted-cli3.md).
Do not disable hosted email confirmation to run the legacy account-creation flag.

## Fast checks

From `pantry-flow`, with Node 24.16+, 26.1+ or newer (needed for `--test-randomize`):

```sh
npm ci
npm run test:fast
```

This runs test-independence checks, TypeScript, the Node/React/PGlite regressions,
Jest/RNTL component tests, and the local-target safety guard. `npm test` discovers
top-level `tests/*.test.cjs` files and runs them in randomized order with a
60-second per-test timeout; it fails when it finds no test file. On a machine
with little memory use `npm test -- --test-concurrency=2`. Jest uses the SDK 58
`jest-expo` preset and RNTL 14 with React 19. On Windows, use `npm.cmd` if
PowerShell blocks `npm.ps1`.

`test:fast` starts with `test:sonar`, which runs the subset of SonarCloud's JavaScript/TypeScript
reliability (BUG) rules that eslint-plugin-sonarjs ships, split by Sonar scope (main code or test code),
offline. The rule list and its source (SonarCloud API, retrieved 2026-12-13) are in
`scripts/sonar-rules.cjs`. Any finding fails the gate. The check runs untyped (app code: see below): a typed probe took about 25 s
and was not clean (missing `NodeJS` types in `.d.cts` files, `supabase/functions` outside the tsconfig),
against about 9 s untyped. Type-dependent rules (such as `no-alphabetical-sort` on TypeScript) do not fire
untyped, so SonarCloud can still report findings the local check misses.

App code (`app/`, `components/`, `hooks/`, `lib/`) is the exception since KAN-345: it is linted typed, from
`tsconfig.json`, for `@typescript-eslint/no-floating-promises`. A promise there must be awaited, returned, given
a rejection handler or marked `void`. Tests and scripts stay untyped. A lint probe for a file that does not
exist on disk must switch the typed lint off (`tests/lint-hooks.test.cjs`). Type-dependent Sonar rules on the
list also see the types of these files.

## Lint suppressions

`test:sonar` also runs `react-hooks/rules-of-hooks` and `react-hooks/exhaustive-deps` as errors (KAN-143).
The `exhaustive-deps` findings that existed then are counted per file in `pantry-flow/eslint-suppressions.json`,
which ESLint reads by default. No other rule is suppressed there.

- A file with more findings than its count, or with a finding and no entry, fails the lint (all of that file's
  findings are then listed).
- A count higher than the findings fails too (exit 2, "suppressions left"). After fixing a finding, run
  `npx eslint . --prune-suppressions` in `pantry-flow` and update the table below.
- The lint does not notice an entry for a deleted or renamed file (the prune command removes it), or one finding
  replaced by another in the same file. `tests/lint-hooks.test.cjs` checks that every listed file exists and that
  the table matches the JSON.
- Do not regenerate the file to get a new finding through.

The six `eslint-disable ... react-hooks/exhaustive-deps` comments in app code have no effect: `noInlineConfig` is
on for Sonar parity (KAN-284). The suppressions file is the record.

| File | Count | Why the dependency list is as it is | Who may change it |
| --- | --- | --- | --- |
| `app/(tabs)/shopping.tsx` | 1 | `submit` omits `setAddError`, which is stable (`useFormError` wraps it in `useCallback` with no dependencies). | a tier M change (KAN-279 is done and left it) |
| `app/auth/reset.tsx` | 3 | One effect runs after every render by design (its `lastOp` and `leaving` guards stop repeats); the link exchange is meant to run once per link (`attempted` ref); the cancel-error effect reacts to `cancelError` only and omits the stable `setError`. | tier H, no ticket |
| `components/NewPasswordField.tsx` | 1 | Announcements follow the typed `value` only; the omitted status, count and message are computed from it (the message also from the language, which must not trigger an announcement). | a tier M change |
| `components/ReauthDoneNotice.tsx` | 1 | Announces once on mount; a language change must not run it again, so `t` is omitted. | a tier M change |
| `hooks/household-list.ts` | 5 | Two cleanups bump the `generation` counter ref and need its latest value, not a copy. Three callbacks depend on `user?.id` instead of the `user` object (one also omits `scope`, which is built from the listed ids), so a new object for the same user does not reload the list. Two of them also omit `isCurrent`, which is recreated each render but reads only refs. | tier H (data layer); KAN-282 is done and left it |
| `hooks/useHousehold.ts` | 1 | The cleanup bumps the `generation` counter ref and needs its latest value. | tier H (data layer) |
| `hooks/useItemMutation.ts` | 1 | The cleanup bumps the `focus` counter ref and needs its latest value. | tier H (data layer) |
| `hooks/useShoppingPrompt.ts` | 1 | The cleanup bumps the `token` counter ref and needs its latest value. | tier H (data layer) |
| `lib/auth.tsx` | 3 | A cleanup bumps the `generation` counter ref; the mount-once subscription effect omits two callbacks that never change; `deletionVersion` is listed on purpose, so a change in the deletion service gives consumers a new context value. | tier H, no ticket |

## Coverage reports

Coverage is a report for reading. It is not a gate: there is no threshold, and a
coverage value never changes an exit code. From `pantry-flow`:

```sh
npm run test:coverage
```

On a machine with little memory use `npm run test:coverage -- --test-concurrency=2`.
The run takes about 3 to 5 minutes locally, more than twice the Node layer alone, which is
why it is not part of `test:fast` and never runs on a pull request.

Two layers are measured. The Node tests run through c8 (V8 coverage, mapped back to
the TypeScript source); the Jest component tests run with `--coverage` (istanbul).
The measured file globs are in `scripts/coverage-scope.cjs`. Not measured:
`test:safety`, the integration, database and local-stack runs, Maestro, native code
and SQL. Check these before treating a finding as untested.

Reports are written to `pantry-flow/coverage/`: `node/` and `jest/` (lcov and HTML)
and `missed-by-both.txt`, one line per file with the lines that neither layer runs.
In CI the `coverage` job runs on main, the weekly schedule and manual runs, and
uploads the folder as the artifact `coverage-report`, kept 14 days. Read
`missed-by-both.txt` first, then each layer's HTML.

Caveats:

- c8 (V8) and Jest (istanbul) count branches differently, so the two layers'
  percentages are not comparable.
- A Node test that reads a source file as text executes nothing, so it adds no
  coverage.
- The run fails on an empty or incomplete report (a self-check), or on a failed test.
- A percentage says which code ran, not how well the tests check it.
- SonarCloud automatic analysis cannot import coverage. CI-based analysis would be a
  separate decision.

## Disposable Supabase

Docker Desktop (Linux containers) must be running. Supabase CLI 3.2.0 is locked as a dev dependency (local Auth v2.198.0, the hosted version); no global CLI is required. On Windows, Docker's CLI directory must be on PATH for the CLI's credential helper. A per-user install may be under `%LOCALAPPDATA%/Programs/DockerDesktop/resources/bin`.

```sh
npm run db:start
npm run test:local
```

The dedicated `pantryflow-tests` stack uses PostgreSQL major 17 and ports 54320–54324. On an explicitly disposable stack, reset applies the migration sequence (historical migrations stay unchanged), then runs the pgTAP suites for business behavior, the running PostgreSQL major, write isolation, trigger privileges, deletion and the complete original/new grant boundaries, followed by HTTP/email integration tests. On a freshly migrated stack, account deletion (00007) starts paused. On hosted it has been active since 2026-12-15 ([operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md)). Never reset retained/manual local data to run these checks. No hosted project is linked or read from .env. The status API URL must equal `http://127.0.0.1:54321` before any test client is constructed. A local admin key is used only for local fixture lifecycle/setup; authorization and shopping behavior assertions use ordinary clients.

After a migration, run `npm run db:types` with the local stack started and reset, and commit `lib/database.types.ts` (KAN-346). `test:local` checks the file right after `db reset`, before pgTAP: it fails on drift (exit 1) and reports "could not check" (exit 2) when generation fails, which counts as a failed gate, not a pass. `npm run test:db-types` runs the same check against the running stack without a reset.

`tests/integration/deletion-session.integration.ts` is explicitly registered in `test:integration`. It runs the production temporary-session service against local Auth with independent generated accounts, real rotation/logout and unchanged main-session controls. It creates no deletion request rows, so exact-ID ordinary fixture cleanup remains valid. Destructive protocol tests must use transaction rollback or the approved fenced deletion path; never delete request rows or disable the guard for teardown. Service tests and SQL rehearsals do not qualify the Edge function, the app flow or hosted behavior: `deletion-edge.integration.ts` and `deletion-races.integration.ts` cover the function on the local stack, the `account-deletion` Maestro flow covers the app, and the hosted checks are recorded in the operator guide.

`npm run test:deletion-fence` is also registered in database CI. Two real PostgreSQL connections prove that internal reconciliation waits, succeeds after lock release and preserves its generation after timeout. On an unapplied local candidate it rehearses 00007 inside the waiter's rollback; on a migrated stack it uses the installed functions. Target guards, the shared lock, child deadlines, schema snapshots and exact fixture-absence checks apply in both modes. `npm run test:deletion-fence -- --mutant` deliberately weakens only that fence inside rollback and must fail; neither mode resets the database. This is a focused SQL concurrency regression, not the full Edge/pool D27 gate.

`npm run test:deletion-race-mutants -- --allow-reset` is registered in database CI after it. On the validated local stack it replaces one lock in one of `private.delete_own_account` or `private.deletion_barrier` at a time (four mutants), runs the one race test that must fail (D07a, D07c, D08 second household, D22b) and demands exactly that failure with its evidence, then restores the function from the 00007 text and proves the restore by definition hash, ACL and owner. It leaves admission paused; a run interrupted by Ctrl-C or killed with a mutant installed is restored with `npm run db:reset`.

The ledger sinks of the deletion tests (the e2e runner's `scripts/e2e-ledger-sink.cjs`, the manual `run-edge-local.cjs session` and the sink in `tests/integration/deletion-harness.ts`) listen on one address, never on all interfaces (KAN-219). `sinkBindHost()` in `scripts/run-edge-local.cjs` picks it: `127.0.0.1` on Windows and macOS (Docker Desktop forwards `host.docker.internal` to the host; verified on Windows, not exercised on macOS), and on Linux the IPv4 gateway of the `supabase_network_pantryflow-tests` bridge, read with the same `docker network inspect` as `sinkHost`. On Linux with no usable gateway (stack not running, or a wildcard, loopback or multicast address) it throws and nothing listens; there is no wildcard fallback. This address is separate from the host the container is told to post to: `PF_EDGE_SINK_HOST` still overrides only that advertised host and is never used as a bind address. On Linux the gateway is still required even when `PF_EDGE_SINK_HOST` is set: the bind address is always read from the network, so a missing gateway fails even with the override. The runner passes the bind address to the forked sink as `PANTRY_E2E_SINK_BIND`; `startLedgerSink(port, file, bindHost)` defaults to `127.0.0.1` and rejects a wildcard, IPv6 or host name, so Docker-free unit callers need nothing. The Linux gateway path is covered by injected-inspection unit tests and a TCP bind in the Docker VM.

A race holder's setup statements run under a 3 s `lock_timeout`: a blocked setup fails with 55P03, and the message names the blocking sessions (masked query), the elapsed time and whether psql had connected. After every race test a probe checks that no `pf_race_` session is left and that the admission row is free. D20.5/D20.6 accepts a double `try_later` refusal (asserting nothing was admitted) for up to 3 rounds, and `parkAtSink().reached` is bounded at 15 s.

Priority 1's [write-isolation protocol](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-24-rls-write-isolation.md) also runs in the database CI job through `npm run test:rls-mutations -- --allow-reset`. It temporarily weakens seven restrictions only on this validated disposable stack, demands matching foreign-state SQL failures, records HTTP INSERT detectors and distinguishes full-table HTTP gateway denials from RLS detectors, then restores intact policies. Sanitized logs, policy diffs and commands are retained with database diagnostics. The normal `db:reset`, `test:db`, `test:integration` and `test:local` entry points hold the same machine-wide lock as Android and the mutation runner; children inherit lock ownership. Do not bypass these wrappers with direct CLI/tsx commands while another local suite is running.

`environment.test.sql` checks the actual server, not only config.toml. KAN-30's
negative run used a separate ignored config with major 15 and isolated ports:
the same assertion rejected PostgreSQL 15.19, and that probe stack was removed.
The main config remained at major 17 throughout. A future hosted-major upgrade
must deliberately update the config and this one-assertion test together; the
Slice 1.1 file is not touched by that change (it was plan(21) then; migration 00006 raised it to plan(25)).

For an existing major-15 test stack, stop it from `pantry-flow` with
`npx --no-install supabase stop --no-backup` before `npm run db:start` and
`npm run test:local`. This discards only this project's disposable fixtures and
creates a fresh major-17 cluster; it is not an in-place upgrade of existing data.
Never use this procedure for a hosted or persistent database. Verify the actual
local major with `SHOW server_version` through the local database client. The
major version is aligned with hosted PostgreSQL 17.6; the pinned CLI determines
the local patch/image release, which can differ from the hosted patch.

The tests create two independent household accounts and a third signup account. The exact `pf.test.*@example.com` addresses are reserved to this stack. Setup removes stale reserved fixtures; finally blocks clean them after failures. pgTAP rolls back all rows. Do not run database and Android suites simultaneously against one stack. A hard-killed process may need `npm run e2e:cleanup` on restart. `npm run db:reset` destroys only this dedicated local database, never the hosted development database.

Shopping HTTP tests reuse those fixtures and separate authenticated clients for
concurrent add/rename/reopen conflicts. The final shared-member case uses the
local admin client only to move fixture membership and delete the fixture
author; member clients verify the resulting permissions and null attribution.
See [the shopping database contract](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/planning/slice-2-shopping-database.md).

## Android E2E

Requires Java 17+, Android SDK/NDK build tools, an x86_64 Android emulator (API 35 in CI), ADB and Maestro CLI 2.12.0. Windows uses the official Maestro ZIP and its `bin/maestro.bat`; set `MAESTRO` to that path and `JAVA_HOME` to the Android Studio JBR if Java is not on PATH. Linux CI uses the same pinned CLI release.

```sh
npm run e2e:prepare
npm run e2e:build
npm run test:e2e
```

The build copies current application sources into ignored `.verification/e2e-app`, generates native Android there, and produces a release-mode, debug-signed `com.pantryflow.test` APK. It never installs over production `com.householdkit.pantryflow` or Expo Go. Test-only cleartext transport targets the host's local proxy through emulator address `10.0.2.2:54329`; the proxy forwards only to local Supabase at port 54321. No service key enters the app bundle. This command targets an emulator, not the previously paired physical phone.

The runner takes the run lock, starts a local test proxy, resets the reserved fixture accounts (`prepare`), installs that APK and then, for each flow, resets the accounts again and builds exactly that flow's starting state (`seed:<flow>`), executes the flow in Maestro and checks real database outcomes (`verify:<flow>`). It then captures logcat and cleans accounts. See "Running one flow, seeds and the run lock" below. The flow covers login, cold restart, background/foreground, keyboard-open category selection, add/duplicate add/duplicate edit, distinct names, cancel/confirm delete, all stock states, account switching, protected deep links, real confirmation-required signup, REST load failure/retry and delayed-save navigation. A direct database assertion verifies exactly one Milk record with Dairy and Low; an empty second household verifies cache isolation. Hook tests retain immediate double-submit coverage. Since Slice 2 step 4, saving Milk as Out or Low offers a shopping add, which this flow answers with Not now.

The Slice 2 shopping flow (`.maestro/slice-2-shopping.yaml`) runs from its own seed (`seed:slice-2-shopping`: Alice owns one Milk row, Dairy, Low), not from what an earlier flow left behind. It covers:
- the low/out prompt answered with Android back, Not now and Add, and Add hitting an open duplicate (notice, then the screen closes);
- inline add tapped with the keyboard open, and the duplicate message;
- complete, reopen and complete again;
- rename tapped with the keyboard open, and remove with cancel and then confirm;
- an unsent draft kept across a tab switch;
- cold restart;
- a shopping load failure and retry (proxy hook `fail-shopping-reads`, cleared by `restore`);
- Bob's empty list.

`e2e-fixtures.ts verify:slice-2-shopping` then reads back with ordinary clients:
- Alice's two rows: Milk open and linked to her Milk pantry item, Rye bread completed with no link;
- her unchanged single Milk pantry row;
- Bob's empty shopping and pantry lists.

### Running one flow, seeds and the run lock

Every flow starts from its own seed and ends in its own verify, so each passes alone and none depends on order. The flows are `slice-1-1`, `slice-2-shopping`, `slice-3-status`, `slice-3-search`, `slice-3-entry`, `pantry-cart-toggle`, `slice-3-categories`, `shopping-tiles`, `confirmation` (one test of three Maestro files, because the PKCE link only opens in the app that registered), `recovery` (request and reset files), `account-deletion` (admission open for this flow only, re-paused afterwards), `account-deletion-paused` (server left paused), `change-password`, `large-font` and `font-scale-change` (two files, font scale changed between them). The registry is `scripts/e2e-flows.cjs`; this list follows its order.

- Run one flow: `npm run test:e2e -- --flow slice-3-search` (or `node scripts/run-e2e.cjs --flow slice-3-search`). The runner starts its own proxy on 54329, so do not start `e2e-proxy.cjs` yourself for this: a standalone proxy blocks the runner's. Without `--flow` every flow runs in the order above. An unknown flow, a repeated `--flow` or any extra argument is an error; `npm run test:e2e --flow x` (no `--`) passes only `x` to the script and is refused for that reason.
- Fixture commands: `tsx scripts/e2e-fixtures.ts seed:<flow>` resets the reserved accounts and builds that flow's starting state, `verify:<flow>` reads the outcome back with ordinary clients. `prepare` (env file, accounts), `cleanup` and the `confirmation-*` steps are the other commands.
- Run lock: one lock file per machine (`pantryflow-e2e-run.lock` in the OS temp folder; `PANTRY_E2E_LOCK_FILE` overrides it for tests), shared by every worktree because they share one local stack and the same four reserved accounts. `run-e2e.cjs` holds it for the whole run. While another run is live, every `e2e-fixtures.ts` command (prepare, seed, verify, cleanup and the confirmation steps) refuses before touching anything, so a stray `npm run e2e:cleanup` cannot delete a live run's accounts. The runner's own fixture calls pass through via `PANTRY_E2E_RUNNER_PID`. A lock whose process has died is taken over; if no run is active and the refusal persists, delete the file the message names. Ctrl+C is meant to release the lock (reviewed, not exercised on a device); a killed runner leaves a dead pid, which the next run replaces.

Maestro favors existing testIDs. Approved English messages are asserted for visible outcomes; native confirmation buttons use Android system IDs. In a two-button alert, React Native puts the last button on `android:id/button1` (Add, Remove) and the one before it on `button2` (Not now, Cancel); a one-button notice's OK is also `button1`. Alert titles are matched by text, since the AndroidX dialog's title id is `<package>:id/alert_title`, not `android:id/alertTitle`. The font/assets regression gate checks logcat for the prior ExpoAsset/AppDirectories failure. Screenshots preserve the native icon result for review; the gate alone does not prove pixel-correct glyph appearance.

Diagnostics: ignored `.verification/maestro/results.xml`, `debug/`, screenshots and `android-logcat.txt`. Do not upload .env, e2e-env.json, APK/build folders, or local Supabase status keys. Failed cleanup is a failed run. For multiple devices set `ANDROID_SERIAL`; set `ADB` or `MAESTRO` for executable paths if needed.

Keyboard state on a shared emulator (observed 2026-12-15, PR #296):
- After someone types on the emulator's soft keyboard, Gboard can switch from its toolbar to a word-suggestion strip. A text `tapOn` then matches a suggestion instead of the row (case-insensitive: `slice-3-search` typed "ri" and `tapOn: Rice` hit "rice", so the edit screen never opened). On a local emulator `npm run test:e2e` now prepares this itself (KAN-305, `scripts/e2e-emulator-state.cjs`):
  - It saves `secure stylus_handwriting_enabled`, sets it to 0, clears Gboard's data once per run (destructive: Gboard preferences and learned words are not restored; the clear must print `Success`), then returns Android to touch mode with HOME and a short swipe.
  - Without `ANDROID_SERIAL` exactly one adb device must be listed and ready; the resolved serial is pinned for all runner adb calls and Maestro. Every preflight adb call is bounded to 15 s.
  - The stylus setting is restored exactly (an unset value is deleted again) after the run, after a failed setup or flow, and on Ctrl-C; a restore failure fails the run but keeps the original failure.
  - CI and `PANTRY_TEST_TARGET=device` skip all of it without any preflight adb call; a connected non-emulator is left unchanged.
  - Manual fallback (running Maestro by hand): `adb shell pm clear com.google.android.inputmethod.latin`.
- Injected key events (`adb shell input text`, `input keyevent`) take Android out of touch mode; a tap restores it (the runner's preflight does this with a swipe). Outside touch mode, Android gives focus back to the first focusable view after a blur, so a field can regain focus and reopen the keyboard where touch input would not (KAN-209: no app defect).

## Exploratory usability scenarios A–K

Use the [portable usability suite](../../pantry-flow/scripts/usability/README.md) for independent scenario seeds, blind UI observations and separate database checks. It shares the local fixture lock with regression runs. AI observations and harness timings are exploratory evidence, not human usability measurements.

## Manual checks on a phone

- A manual check with a test build needs the local e2e proxy running: `node scripts/e2e-proxy.cjs` from `pantry-flow` (127.0.0.1:54329), plus `adb reverse tcp:54329 tcp:54329`. `npm run test:e2e` starts and stops it itself.
- Without the proxy the local test build cannot reach its backend. Sign-in distinguishes connection failures from rejected credentials (KAN-122 Fertig); it cannot succeed until the proxy is running.
- `adb shell input text` inside single quotes must not escape `!`.
- Fixture accounts are created server-side, so their account language is `en`.

## CI and release gate

`.github/workflows/pantryflow-tests.yml` runs fast and disposable-database jobs on PRs. The Android job builds an Android test APK and runs Maestro on an accelerated emulator; when it runs is described below. CI has read-only repository permissions, except the `scheduled-alert` job (issues only, see "When a scheduled run fails"), and needs no Supabase/GitHub secrets. Android diagnostics are retained for seven days. With the workflow integrated on `main`, scheduled and manual dispatch runs are active. Manual dispatch can select a follow-up branch for full Android validation before its PR is merged.

Only superseded PR runs are automatically cancelled. New pushes to `main` do not
cancel an active scheduled/manual full run. Startup output is captured separately
in `db-start.log`; only failed startups upload the redacted
`db-start.sanitized.log`, even if the tests never start. Successful startup logs
are not uploaded. A redaction failure cannot upload the raw startup file.
Bash pipe failure propagation keeps a failed Supabase startup red. Artifact access still follows
GitHub's authentication and repository permissions.

A harness change is accepted only after fast, database and Android jobs pass on its newest head. Do not label an unexecuted flow a passing regression. Baseline historical counts (32 local, 13 hosted, 22 device groups) remain historical evidence rather than current automation counts. SDK upgrade, actual email delivery and historical hosted-account cleanup stay separate tasks.

### When the Android job runs

- **On its own** (since 2026-11-27) for a pull request whose own changes reach the app, and for a push to `main` that brings such changes in. `pantry-flow/scripts/android-relevance.cjs` decides. A changed file counts when it is in an input area (the app folders and files, `supabase/`, `.maestro/`, the lockfile), or when the e2e and release entry points reach it by imports; the workflow file and the classifier itself count too. Other files under `scripts/` and `tests/` do not. Markdown files, the unit and component tests, `supabase/tests/` and `release-builds.json` do not count unless an import reaches them. Anything unknown, and any deleted file outside those, counts; if the scan itself fails, every changed non-Markdown file under `pantry-flow/` counts. A guard test ties the entry list to the scripts the workflow starts, and the diff runs with `--no-renames` so a moved file shows as a deletion.
- **Always** on manual dispatch, the weekly schedule and a push to `main` whose message contains `[full-e2e]`.
- **Beside the other jobs:** it no longer waits for fast and database.
- **Build cache:** Gradle's dependencies are cached. A pull request restores its own or `main`'s cache, so the first run after a lockfile change downloads them again. A native compile cache (ccache) was tried in #90 and #92 and removed in #93: across three runs, including one that restored `main`'s cache, it had 0 hits, and `e2e:build` stayed at 9 to 10 minutes.

**Rerun rule.** After a green Android run on commit G, a new head H needs another Android run only when the branch's own Android-relevant changes differ between G and H. Commits that a merge of `main` brings in don't count: the Android run on `main` after their own merge checks them. A file that both the branch and `main` changed does count. Check it with:

```
node scripts/android-relevance.cjs --since <G> --head <H> --base origin/main
```

It prints `Android run needed again: no`, or `yes` with the files. The automatic run on a pull request starts anyway on every push. Since `android` is a required check (2026-12-22), the run on the newest head must pass before the merge, whatever this prints; the rule still tells whether a red run on H can come from the branch's own changes.

### When database and isolated run

- **Skipped** (KAN-288) on a pull request whose every changed file is under `docs/` or is Markdown outside `pantry-flow/`.
- **Always run** on push, schedule and manual dispatch, and on any pull request that changes anything else. Only an explicit `false` from the `changes` job skips them; if that job fails, they run.
- **`fast` always runs.** It is short and some node tests read docs.

`pantry-flow/scripts/test-relevance.cjs` decides, and `pantry-flow/tests/test-relevance.test.cjs` guards the classifier, the workflow wiring and the rule that the database job reads no docs.

### When a scheduled run fails

- **Alert:** the `scheduled-alert` job (KAN-108) needs every other job. When one failed or was cancelled (a timeout can report cancelled) in the weekly scheduled run, it opens an issue "Scheduled CI run failed" labelled `ci-scheduled-failure`, or comments on the open one, and GitHub notifies the owner. Only a scheduled run (or a drill) alerts: a failed dispatch or push to `main` shows red in Actions and nothing else. A run cancelled by hand does not alert. It is the workflow's only job with a write permission (`issues: write`); it checks out nothing and uses no third-party action. `pantry-flow/tests/scheduled-alert.test.cjs` guards the wiring: a new job missing from its `needs` fails the test.
- **No scheduled run:** the alert cannot fire when the run never starts or is cancelled before any job starts, and then nothing is reported. Known causes: a pending scheduled run was replaced by a newer push run in the same concurrency group (KAN-337; the scheduled run now has its own `-schedule` group, so this no longer happens); a YAML error in the workflow file; GitHub disabling the schedule after 60 days without repository activity. `node scripts/check-scheduled-run.cjs` (from `pantry-flow/`, no token, read-only) catches the rest when a session runs it: exit 0 is fine (newest scheduled run created within 8 days and not cancelled); exit 1 means the workflow is not active, there is no scheduled run, the newest is older than 8 days or it was cancelled; exit 2 means it could not check (network or unexpected answer), which is not a pass.
- **Check at session start:** `python tools/github/github.py list --kind issue --label ci-scheduled-failure`, and `node scripts/check-scheduled-run.cjs` from `pantry-flow/`. If an issue is open, apply the flaky rule to the run linked in it before other work. Script exit 1: look at Actions and tell the owner. Exit 2: report "could not check", not passed.
- **Flaky rule:** rerun the failed jobs once. Green: comment "flaky" with both run links, add the label `flaky` and close the issue. Red, or the same job flaky twice within four weeks: a Jira ticket (owner go), and the issue stays open until a fix is merged and a dispatch or scheduled run is green.
- **Drill:** dispatch the workflow with `alert_drill` ticked (choose the branch under "Use workflow from"; the box exists only where the input does). The `alert-drill` job fails on purpose and the issue is titled "Alert drill: …"; close it straight after checking. The alert job reuses any open `ci-scheduled-failure` issue, so run a drill only when none is open; an "Alert drill" comment on a real issue is the drill's and does not close it. Run drills on `main` or a throwaway branch, never on the head of an open pull request: the red `alert-drill` check stays on that commit and `github.py merge` then refuses. Verified 2026-12-22: run 50988446494 opened issue #330; a dispatch without the box (run 50980358434) stayed green and opened nothing.

## Historical execution record — PF-TEST-001, 2026-11-08

The counts below describe that dated harness run, not today's suite. Subsequent
SDK/email work added confirmation coverage and raised the Node count to 50.
Full [run 42717033012](https://github.com/Micha0371/PantryFlow/actions/runs/42717033012)
passed fast, database, Windows and Android at `76c944d`. Consult the dated release
records and current CI for later changes; do not treat these historical counts
as a current coverage assertion.

- Fast: TypeScript and 35 Node checks passed; Jest/RNTL and local-target guard also passed.
- Disposable Supabase: unchanged migrations reset successfully; all 21 pgTAP assertions and all six HTTP behavior groups passed, including independent concurrent writes and foreign profile/household/membership mutations. Reserved accounts cleaned automatically.
- Android Maestro: full Windows/API 35 release-APK journey passed in 6m 6s, including direct database postconditions, native asset log gate and automatic cleanup. Screenshot review confirms plus/tab icons render. The full [CI run for harness commit 4f90b85](https://github.com/Micha0371/PantryFlow/actions/runs/42512140002) also passed all three jobs, including cleanup and diagnostic upload. No new validated tag was created.
- The first CI Android setup requested a removed legacy SDK tools package; explicit platform-tools fixes it. The first executable flow left a trailing email character because a centered tap placed the cursor mid-field. TestID-relative end-of-field taps plus an exact email assertion fixed the harness; application code was unchanged.
- Windows Gradle initially could not rename completed dependency-accessor caches. Copying the completed generated cache directories to their matching immutable names allowed the local build; no antivirus settings were changed. Linux CI did not require that local workaround.

Official references: [Expo unit testing](https://docs.expo.dev/develop/unit-testing/), [Supabase database testing](https://supabase.com/docs/guides/database/testing), [Maestro Android](https://docs.maestro.dev/get-started/supported-platform/android), [Maestro HTTP scripts](https://docs.maestro.dev/maestro-flows/javascript/make-http-requests).

The database-only follow-up `98a823b` adds foreign mutation assertions for profiles, households and memberships; all six integration groups and TypeScript pass locally. It changes neither the APK inputs nor Maestro flows. The branch CI repeats fast/database gates for this follow-up; see [branch workflow runs](https://github.com/Micha0371/PantryFlow/actions/workflows/pantryflow-tests.yml?query=branch%3Apantryflow%2Fpf-test-001). The passing Android evidence above remains applicable to the unchanged native journey.

Local fixture accounts and e2e-env.json were removed. The local test stack and emulator were stopped; cached SDK/tooling and ignored diagnostic evidence remain available. Historical hosted accounts remain the independent PF-CLEANUP-001 task.

## Physical-device SDK smoke test

Keep the same disposable local stack. After database/API tests finish, set `PANTRY_TEST_TARGET=device` and run `npm run e2e:prepare`; then set `PANTRY_TEST_ARCHITECTURES=arm64-v8a` and run `npm run e2e:build`. Use the ARM64 output `.verification/pantryflow-test-arm64-v8a.apk` with package `com.pantryflow.test`. Use `adb -s <device> reverse tcp:54329 tcp:54329` so the APK reaches only local Supabase through `http://127.0.0.1:54329`. Run the whole journey with `ANDROID_SERIAL=<device>`, `PANTRY_TEST_TARGET=device` and `PANTRY_TEST_APK=.verification/pantryflow-test-arm64-v8a.apk` set, then `npm run test:e2e`; the runner starts the proxy itself. For a single flow add `-- --flow <name>`; the runner starts its own proxy, so do not start one yourself. USB ADB is the most reliable transport for a full run; the same `adb reverse` rule works over the cable. Wi-Fi ADB works but drops when the phone sleeps, can stall Maestro's driver mid-run, and its port changes after a reconnect; keep the phone charging with Developer options "Stay awake" on, and set the ADB reverse rule again after a reconnect, because it does not survive one. Since a USB I/O error on 2026-11-13, USB ADB has not detected the owner's test phone, so the phone runs from KAN-34 on use Wi-Fi ADB; a plan that names USB falls back to Wi-Fi ADB, and each evidence section names the transport it used (KAN-84). An antivirus app on the phone may flag the sideloaded test APK. Record the warning before acting on it (DIST-01, KAN-116): a screenshot of the full warning, the antivirus app and its version, the detection name, the date and time, and the flagged package with its version and the SHA-256 of the installed APK. Keep the record in ignored `.verification` and name it in the run's evidence section. Don't treat the warning as a false positive, and don't turn off the antivirus app or its protection. Keeping the APK installed for the run is acceptable only for a test build from your own checkout, after the warning is recorded. A warning on an artifact meant for testers stops its distribution until DIST-01 has a disposition. Xiaomi/HyperOS phones also need "USB debugging (Security settings)" for Maestro input. With `PANTRY_TEST_TARGET=device` the runner passes `--no-reinstall-driver`, so Maestro's driver app is installed once instead of before every flow, each of which can raise an install prompt on the phone. If that one install is still refused with `INSTALL_FAILED_USER_RESTRICTED`, approve the prompt while watching the phone, or install Maestro's two driver APKs (`dev.mobile.maestro` and `dev.mobile.maestro.test`, packaged in its `maestro-client.jar`) once with `adb -s <device> install -r -t`. Because the driver is no longer refreshed, uninstall both driver packages after changing the Maestro version. The same target also skips installing the test app when the installed `com.pantryflow.test` base.apk has the same SHA-256 as the local APK (KAN-123, `scripts/e2e-install.cjs`; never by version, since test builds share one); the runner logs whether it skipped or installed, and any other build, a missing package or a failed check installs as before. A refused install of the test app ends the run with `INSTALL_FAILED_USER_RESTRICTED` and the remedy. The `PANTRY_TEST_APK` path must be a `.verification/pantryflow-test*.apk` build. If a build fails with "Unable to resolve ./node_modules/expo-router/entry", delete `.verification/e2e-app/node_modules` (a junction; remove it with `rmdir`, not a recursive delete) so the build recreates it with an upper-case drive letter. Do not expose the stack on the LAN or put admin credentials in the APK. Run `npm run e2e:cleanup` afterward and remove the ADB reverse rule. The emulator defaults remain unchanged. SDK upgrade smoke execution is tracked in [PF-SDK-001](../sdk-upgrade/PF-SDK-001.md).
