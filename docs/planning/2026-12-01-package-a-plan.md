# Package A (low effort, high benefit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close five small Jira items without touching the frozen release candidate: KAN-107, KAN-125, KAN-126, KAN-140, KAN-133 and KAN-112.

**Architecture:** One branch `pantryflow/package-a` from main `2bbeda4`, one commit per task, one PR. Only one task touches app code: a database migration (KAN-133). Everything else is tests, test runners and deleting unused root folders. No app screen or bundle code changes, so no AAB build follows (owner rule: no AAB build without an explicit go).

**Tech Stack:** Node 26 `node:test` (`tests/*.test.cjs`, loaded through `tests/helpers.cjs` `load(file, stubs)`), `tsx --test` (integration and safety suites), Jest (components), Supabase CLI 3.2.0 with pgTAP (`supabase/tests/database/*.test.sql`), PGlite (`tests/database.test.cjs`).

**Spec:** the Jira descriptions of KAN-107, KAN-125, KAN-126, KAN-140, KAN-133 and KAN-112 (read 2026-12-01). Relevant excerpts are quoted in each task. The package choice is recorded in this session (owner, 2026-12-01: "all of A").

## Global Constraints

- **Working directory:** `C:/pf9` (own `node_modules`), branch `pantryflow/package-a`; app root `pantry-flow/`.
- **Gate before every commit:** `npm run test:fast` in `pantry-flow/`, exit 0, with non-zero counts. Low RAM: add `-- --test-concurrency=2` to the Node runner if it crashes.
- **Test independence:** `test:independence` forbids reassigning file-level state in tests. Give each test its own fixture.
- **No suppressions:** no NOSONAR, no `eslint-disable`, no skipped tests.
- **No hosted operation:** no hosted query, migration push or Jira write by implementers. The hosted push of KAN-133 is a separate owner-approved step after merge.
- **No AAB or APK build.**
- **Commits:** end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or the implementer's own model line).
- **Coverage matrix:** `docs/testing/coverage-matrix.md`. Each new test row has one ID, one test reference, one note. Check the row's cell count after editing; a scripted insert once fused two rows.

## Review Focus

1. **A timeout so short it fails legitimately slow suites on CI** (PGlite database builds, the integration suite against the local stack). Expected: the limits sit well above the measured slowest test. Task 1 measures first and records the numbers.
2. **The revoked EXECUTE also blocking sign-up** (the trigger still has to create profile and household). Expected: sign-up works unchanged. Task 4 pins it in pgTAP and in the PGlite test.
3. **Removing a root folder something still reads** (CI workflow, Sonar config, docs link, `tools/`). Expected: nothing refers to them afterwards. Task 5 greps and lists any hit.
4. **A new test that passes against the mutant it should catch.** Expected: each new test is shown failing against its mutant before the task is done (Tasks 2 and 3 name the mutants).
5. **Concurrent callbacks with different codes sharing one exchange result.** Expected: each code gets its own exchange and outcome (Task 2).

---

### Task 1: Per-test timeouts for the Node test runners (KAN-107)

**Spec excerpt:** "a per-test timeout for the Node suites (node --test --test-timeout) and suitable separate limits for the integration suite. A deliberately broken asynchronous test fails within the limit with the test name in the output. Legitimately slow integration tests keep a sufficient, separate limit; existing suites stay deterministic."

**Files:**
- Modify: `pantry-flow/scripts/run-node-tests.cjs`: export `nodeTestArgs(files: string[], extra: string[]): string[]`, used by `main()`.
- Modify: `pantry-flow/scripts/run-local-db.cjs:47`: integration args gain the integration limit.
- Modify: `pantry-flow/package.json`: the `test:safety` script gains the Node limit.
- Check: `pantry-flow/scripts/run-tests-alone.cjs` (`test:isolated`). If it spawns `node --test`, apply the same Node limit through `nodeTestArgs`.
- Create: `pantry-flow/scripts/test-timeouts.cjs`, exporting `NODE_TEST_TIMEOUT_MS` and `INTEGRATION_TEST_TIMEOUT_MS`.
- Test: `pantry-flow/tests/test-timeouts.test.cjs`.

**Interfaces:**
- Produces: `NODE_TEST_TIMEOUT_MS: number`, `INTEGRATION_TEST_TIMEOUT_MS: number`, `nodeTestArgs(files, extra)`.

- [ ] **Step 1: Measure.** Run `node --test --test-reporter=spec tests/*.test.cjs`, or read the durations the existing runner prints, and note the slowest test's duration. Do the same for `tests/integration/local-stack.test.ts` (test:safety). The integration suite needs the local stack; if it isn't running, take its slowest duration from the latest CI `database` job log (owner's to read) or leave the integration value at 120000 and say so. Record the numbers in the commit message.
- [ ] **Step 2: Choose the limits:** `NODE_TEST_TIMEOUT_MS` = max(60000, 4 × the slowest Node test, rounded up to 10 s). `INTEGRATION_TEST_TIMEOUT_MS` = 120000 unless the measured slowest integration test exceeds 30 s; then 4 × it.
- [ ] **Step 3: Write the failing tests** in `tests/test-timeouts.test.cjs`:
  - `nodeTestArgs(['tests/a.test.cjs'], ['--test-concurrency=2'])` deep-equals `['--test', '--test-randomize', `--test-timeout=${NODE_TEST_TIMEOUT_MS}`, '--test-concurrency=2', 'tests/a.test.cjs']`.
  - `'a hanging test fails within the limit and names itself'`: spawn `process.execPath` with `['--test', '--test-timeout=500', <tmp file>]`. The tmp file is written under `os.tmpdir()` in a fresh `fs.mkdtempSync` dir and holds `test('hangs forever', () => new Promise(() => {}))`. Assert exit status ≠ 0, stdout matches `/hangs forever/` and `/timed out|cancelled/i`, and wall time < 10 s. Remove the tmp dir in `t.after`.
  - `NODE_TEST_TIMEOUT_MS >= 60000` and `INTEGRATION_TEST_TIMEOUT_MS >= NODE_TEST_TIMEOUT_MS`.
- [ ] **Step 4: Run** `node --test tests/test-timeouts.test.cjs`. Expected: FAIL (module `scripts/test-timeouts.cjs` missing).
- [ ] **Step 5: Implement** the constants, `nodeTestArgs`, and the three call sites (`run-node-tests.cjs`, `run-local-db.cjs` integration args, `package.json` `test:safety`).
- [ ] **Step 6: Run** `node --test tests/test-timeouts.test.cjs`, then `npm run test:fast`. Expected: PASS, with counts as before plus the new tests.
- [ ] **Step 7: Coverage matrix row** `TEST-TIMEOUT-01` (KAN-107), then commit `test: per-test timeouts for the Node and integration runners (KAN-107)`.

### Task 2: Confirmation callback coalescing tests (KAN-125, KAN-126)

**Spec excerpts:**
- **KAN-125:** "a mutant that makes the coalescing return whichever request is active, whatever its code, survives the suite."
- **KAN-126:** "the source comment says completed codes are not cached, but no test checks it; a mutant that never removes finished requests survives."
- **Both:** test-coverage gaps; `lib/email-confirmation.ts` already contains the protection. **No production change** unless a test reveals a real defect; then stop and report.

**Files:**
- Test: `pantry-flow/tests/email-confirmation.test.cjs`. The fixture needs per-code exchange control: change `exchangeCodeForSession` so each code gets its own `deferred()` (e.g. a `Map<string, Deferred>`, exposed as `f.exchangeFor(code)`). Keep the existing tests' behaviour.

**Interfaces:**
- Consumes: `confirmEmail(params)` from `lib/email-confirmation.ts` (unchanged).

- [ ] **Step 1: Write the tests:**
  - `'concurrent callbacks with different codes each exchange their own code'` (KAN-125): start `confirmEmail({ code: 'code-a' })` and `confirmEmail({ code: 'code-b' })` before either resolves. Assert `calls.exchange` deep-equals `['code-a', 'code-b']`. Reject code-a's exchange with `{ data: { session: null }, error: new Error('expired') }` and resolve code-b's with a session. Assert a rejects and b resolves.
  - `'a finished callback is not reused: the same code exchanges again after it settled'` (KAN-126): confirm `'code-x'` and let it reject (an error result). A second `confirmEmail({ code: 'code-x' })` triggers a second exchange: `calls.exchange` deep-equals `['code-x', 'code-x']`. Repeat with a resolved first exchange: sign the fixture out between the two calls, otherwise "Already signed in" stops the second call before the exchange.
- [ ] **Step 2: Run** `node --test tests/email-confirmation.test.cjs`. Expected: PASS (the protection exists).
- [ ] **Step 3: Mutant check:** in a scratch copy, never in the commit, make each change, run the file, and record the failing test names:
  - **M-A (KAN-125):** in `confirmEmail`, replace `exchanges.get(code)` with `exchanges.values().next().value`. Expected: the KAN-125 test fails.
  - **M-B (KAN-126):** remove `exchanges.delete(code)` (keep the `.catch`). Expected: the KAN-126 test fails.
  - Restore the original and confirm `git diff --stat` shows only the test file.
- [ ] **Step 4: Gate:** `npm run test:fast` passes.
- [ ] **Step 5: Coverage matrix rows** `AUTH-TEST-02` (KAN-125) and `AUTH-TEST-03` (KAN-126), each naming its mutant. Commit `test: confirmation callbacks stay independent per code and are not cached after settling (KAN-125, KAN-126)`.

### Task 3: Household visibility filter and session-restore error branch (KAN-140)

**Spec excerpts:**
- **L-01:** "removing the household visibility filter in hooks/household-list.ts:63". Add a test that renders between a household change and its effect and expects no rows of the previous household, or remove the filter with reasoning.
- **L-14:** "the session-restore error branch in lib/auth.tsx:38, where getSession resolves { data: { session: null }, error } (tests/auth.test.cjs covers only a rejected promise)".

**Files:**
- Test (L-01): the existing provider tests that drive `useHouseholdList`. Find the harness in `tests/pantry-state.test.cjs` / `tests/list-provider-contract.cjs` / `tests/household-scope.test.cjs`, and add the test where a household change can be rendered before the effect re-runs. Keep the filter (`visibleItems` in `hooks/household-list.ts:63`).
- Test (L-14): `pantry-flow/tests/auth.test.cjs`.

- [ ] **Step 1: Write the L-01 test** `'a household change hides the previous household's rows before the reload effect runs'`: load household H1 with one item `{ id: 'i1', household_id: 'H1' }`. Switch the scope to H2 so that a render happens before the effect's `setItems([])`, e.g. render synchronously after the scope change with a load that hasn't resolved. Assert the context's `items` are `[]` and `getItem('i1')` is `null` on that render. If the harness can't produce such a render, stop and report: the filter may be unnecessary, and the owner decides.
- [ ] **Step 2: Write the L-14 test** `'a session-restore that resolves with an error settles like a rejection'`: the fixture's restoration resolves `{ data: { session: null }, error: new Error('storage unavailable') }`. Assert `loading === false`, `error === 'err_restore_session'`, the session is null, and `retrySession` recovers as in the existing rejected-promise test.
- [ ] **Step 3: Run** both files. Expected: PASS.
- [ ] **Step 4: Mutant check** (scratch copy):
  - **M02:** `visibleItems = items` in `hooks/household-list.ts`. Expected: the L-01 test fails.
  - **M18:** remove `if (err) throw err;` in `lib/auth.tsx` `retrySession`. Expected: the L-14 test fails.
  - Record both, restore, `git diff --stat` = tests only.
- [ ] **Step 5: Gate**, then coverage matrix row `TEST-06` (KAN-140) naming M02 and M18. Commit `test: household visibility filter and session-restore error result (KAN-140)`.

### Task 4: Revoke EXECUTE on the trigger functions (KAN-133)

**Spec excerpt:** "public.handle_new_user() and public.handle_new_profile() (migration 00001) are SECURITY DEFINER trigger functions with EXECUTE granted to PUBLIC, anon and authenticated … Exposure today: none found." **Fix:** revoke EXECUTE from PUBLIC, anon and authenticated, as `00004_shopping_items.sql:50` already does for `prepare_shopping_item()`.

**Files:**
- Create: `pantry-flow/supabase/migrations/00005_revoke_trigger_function_execute.sql`.
- Create: `pantry-flow/supabase/tests/database/trigger_functions.test.sql` (pgTAP).
- Modify: `pantry-flow/tests/database.test.cjs`: add the `'00005'` entry to `migrations` (all five files) and a PGlite test.
- Check: `pantry-flow/tests/migration-push-search-path.test.cjs` picks up `00005` automatically (files ≥ `00004`). The migration must apply under the hosted push search path: qualify every name (`public.handle_new_user()`).

- [ ] **Step 1: Write the failing PGlite test** in `tests/database.test.cjs`, `'00005 revokes EXECUTE on the sign-up trigger functions and sign-up still creates profile and household'`: on `freshDatabase({ through: '00005' })`:
  - for each of `anon`, `authenticated` and `PUBLIC` (via a role with only PUBLIC rights, or `aclexplode` on `pg_proc.proacl`) and each function, `has_function_privilege(role, 'public.handle_new_user()', 'EXECUTE')` is false (likewise `handle_new_profile()`);
  - inserting a user into `auth.users` as the owner still creates one profile, one household and one membership, using the existing helpers in that file.
- [ ] **Step 2: Run** `node --test tests/database.test.cjs`. Expected: FAIL (`00005` unknown or privileges still granted).
- [ ] **Step 3: Write the migration:** `REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;` and the same for `public.handle_new_profile()`. Add a header comment naming KAN-133/SEC-07 and the Security Advisor warnings. No other change.
- [ ] **Step 4: Write the pgTAP file** with `plan(6)`: `ok(NOT has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE'), …)`, the same for `authenticated`, and both again for `handle_new_profile()`. Add one `lives_ok` creating a user in `auth.users`, then an `is(…count…, 1)` on `public.profiles` for that id. Wrap in `BEGIN; … ROLLBACK;` like `environment.test.sql`.
- [ ] **Step 5: Run** `node --test tests/database.test.cjs tests/migration-push-search-path.test.cjs`: PASS. If Docker is running, also run `npm run test:db`; otherwise CI's `database` job runs the pgTAP file, so say it was not run locally.
- [ ] **Step 6: Gate**, coverage matrix row `SEC-07` (KAN-133). Commit `fix(db): revoke EXECUTE on the sign-up trigger functions from PUBLIC, anon and authenticated (KAN-133)`.

**After merge (not part of this task, owner-gated):** hosted `db push` per `docs/testing/hosted-cli3.md` with interactive consent, then a read-only read-back of `has_function_privilege` on hosted.

### Task 5: Remove the obsolete Emergent scaffolding (KAN-112)

**Spec excerpt:** "verify the folders are not used by the Expo app, CI workflows, documentation, deployment, development tooling or any retained experiment; then remove them in one separately reviewable change (git history keeps them) and update references such as PF-LEGACY-001."

**Scope:** root `frontend/`, `backend/`, `tests/`, `test_reports/`, `test_result.md` (71 tracked files with `memory/`; check the count without it). **Out of scope:** `memory/` (`PRD.md`, `.gitkeep`), which the ticket doesn't name; list it in the PR as a question for the owner. Docs that mention the folders historically (planning and quality records) stay unchanged.

- [ ] **Step 1: Check references** with `git grep -n -e 'frontend/' -e 'backend/' -e 'test_reports' -e 'test_result' -e '"tests/' -- ':!frontend' ':!backend' ':!tests' ':!test_reports' ':!docs/planning' ':!docs/quality' ':!docs/reviews'`, plus `.github/`, `sonar-project.properties` (if present), `README.md`, `AGENTS.md` and `tools/`. Record every hit. A hit outside historical docs stops the task until it's explained.
- [ ] **Step 2:** `git rm -r frontend backend tests test_reports test_result.md`.
- [ ] **Step 3: Verify:** `git status` shows only deletions, and `npm run test:fast` in `pantry-flow/` passes (the app doesn't depend on them). Check that the root `README.md` doesn't link them.
- [ ] **Step 4: Record:** one line in `docs/quality/2026-11-18-quality-assessment-baseline.md`'s F-18 row, or a follow-up note at the end of the file: "Removed 2026-12-01 (KAN-112, PR #…)". Keep the original row text.
- [ ] **Step 5: Commit** `chore: remove the obsolete Emergent frontend, backend and test scaffolding (KAN-112)`.

### Task 6: Final whole-branch review and PR

- [ ] **Step 1: Final review** of `origin/main..pantryflow/package-a` (opus reviewer). Then open one PR. Its body lists:
  - the Android expectation: it runs once, for the migration and runner changes;
  - the gate figures;
  - the mutants and which test killed each;
  - the owner-gated follow-ups: the hosted push of `00005`; Jira comments and Done for KAN-107, KAN-125, KAN-126, KAN-140, KAN-133 (after the hosted push) and KAN-112; KAN-72 closure;
  - the `memory/` question.
- [ ] **Step 2:** stop. The merge, the hosted push and the Jira writes each need the owner's go.
