# Package J free batch (KAN-198, KAN-201, KAN-206, KAN-208) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers/subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: DRAFT — the owner decisions D-1 to D-15 are open (2026-12-05 18:05). No Jira or GitHub write has been made.**

**Branch:** `pantryflow/package-j-free-batch`, cut from `origin/main` `9d3158c` on 2026-12-05. This plan is its first commit. One PR back to `main`; never push `main` directly. Do not push this branch until the owner asks.

**Goal:** close four independent Backlog tickets in one small, reviewable batch: make four test-quality guards deterministic (KAN-198), make the database suite survive a populated database (KAN-201), make a failed list load recover when the app returns to the foreground and say how to retry (KAN-206), and make the 120-character limit visible while an empty add after a successful one does nothing (KAN-208).

**Architecture:** KAN-198 changes test code and two test runners only. KAN-201 changes pgTAP SQL, adds a seed fixture, one local-database command and one CI step. KAN-206 changes the shared read hook `hooks/household-list.ts` (both pantry and shopping use it), adds one i18n key and a visible hint on both tabs. KAN-208 changes the two add forms and the reusable `Input` hint. No migration, no hosted change, no new dependency.

**Tech stack:** React Native 0.88 / Expo 58, `node:test` + React test renderer (`tests/*.test.cjs`), Jest + React Native Testing Library (`tests/components/*.test.tsx`), pgTAP against local Supabase, GitHub Actions.

**Sources (all read at the source on 2026-12-05, at `origin/main` `9d3158c`):**
- **Tickets:** KAN-198 (TEST-QUAL-01, subtask of KAN-49), KAN-201 (DB-TEST-01, subtask of KAN-46), KAN-206 (UX-59, subtask of KAN-87), KAN-208 (UX-61, subtask of KAN-87). All four are Backlog with no comments; descriptions re-fetched with `python tools/jira/jira.py get` and `comments`.
- **KAN-198 evidence:** `tests/password-recovery-late-commit.test.cjs`, `tests/components/pantry-item-row.test.tsx`, `scripts/run-tests-alone.cjs`, `tests/run-tests-alone.test.cjs`, `tests/test-timeouts.test.cjs`, `scripts/test-timeouts.cjs`.
- **KAN-201 evidence:** all five files under `supabase/tests/database/`, `supabase/migrations/00001_first_slice.sql` (triggers create profile, household and membership), `scripts/run-local-db.cjs`, `.github/workflows/pantryflow-tests.yml`.
- **KAN-206 evidence:** `hooks/household-list.ts`, `app/(tabs)/index.tsx`, `app/(tabs)/shopping.tsx`, `tests/list-provider-contract.cjs`, `lib/i18n/en.ts`, `lib/i18n/de.ts`.
- **KAN-208 evidence:** `app/add-item.tsx`, `app/(tabs)/shopping.tsx`, `components/Input.tsx`, `tests/add-item-entry.test.cjs`, `tests/shopping-screen.test.cjs`, `tests/screens.test.cjs`, `lib/pantry-data.ts`, `lib/shopping-data.ts`.
- **Style reference:** `docs/planning/2026-12-04-package-ux-small-plan.md`.

---

## 1. Decisions for the owner

Each row has a recommendation. Approving the plan as a whole means "all recommendations". D-6, D-7 and D-8 can be changed without touching the others.

| # | Ticket | Question | Recommendation | Alternative |
|---|---|---|---|---|
| D-1 | KAN-206 | New hint text for a failed refresh | **EN "Pull down to try again." / DE "Zum Aktualisieren nach unten ziehen."** (key `refresh_error_hint`) | "Pull to refresh." / "Zum Aktualisieren ziehen." (shorter, less explicit) |
| D-2 | KAN-206 | Where the hint appears | **Only under the inline refresh error** on the pantry and shopping lists. The full-screen load error already has a working **Try again** button and is not pullable, so the hint would describe an action that does not work there | Also under the full-screen error |
| D-3 | KAN-206 | Retry when the app returns to the foreground | **Yes, on both lists through `useHouseholdList`.** No connectivity listener and no NetInfo dependency | Add `@react-native-community/netinfo` (new dependency, not needed for the ticket) |
| D-4 | KAN-206 | A foreground event after a full load failed | **Call `retry()` (the full read), not `refresh()`.** `refresh()` deliberately refuses while `loadedScope !== scope`, which is exactly the failed-load state | Make `refresh()` fall back to a full read (mixes two read modes; `retry` already exists) |
| D-5 | KAN-206 | A failed refresh inside the 30-second throttle | **Bypass the throttle while `refreshError` is set.** The next foreground tries again; a successful read clears the error and restarts the window | Wait up to 30 seconds; the stale error survives the return |
| D-6 | KAN-208 | Visible length feedback | **A counter `n/120`, shown from 100 characters, using `name.length`; no new text.** 120 is the native `maxLength`, which counts UTF-16 code units, so the counter uses the same unit | Always show the counter; or a new hint text "Maximum 120 characters." / "Höchstens 120 Zeichen." (needs approval) |
| D-7 | KAN-208 | An extra tap after a successful add | **Disable Add while the trimmed name is empty and make an empty Enter/Add a no-op.** Update the KAN-84 announcement test to use a 121-character name, which still exercises a repeated validation error | Keep "Name is required." for an explicit empty submit and only suppress it for a short window (more state, still a red error on an empty field) |
| D-8 | KAN-208 | The shopping add bar | **Same rule as D-7:** disable while empty, empty submit is a no-op, counter from 100 | Pantry only (the ticket reports the extra tap on Add Item, but the shopping bar has the same empty submit and the same silent 120 cut) |
| D-9 | KAN-201 | How to run the suite against a populated database | **Seed `supabase/fixtures/populated.sql` with `supabase db query --file`, then run `supabase test db` as `npm run test:db:populated`; CI runs it after `test:local`.** The fixture stays outside `supabase/tests`, which `supabase test db` mounts and runs as pgTAP files | Reuse the rows left by the integration suite (not deterministic, and the rows differ per run) |
| D-10 | KAN-201 | Scope of the audit | **All five files under `supabase/tests/database/`.** Keep the deliberately bare writes in `write_isolation.test.sql` and document why they stay bare | Only `shopping.test.sql` (the ticket asks for every database test file) |
| D-11 | KAN-198 | TQ-3 deterministic late-commit test | **Use ordering barriers, not a 230 ms sleep:** set the request deadline to 60 s, let `boundedUpdate` give up after 1.5 s, release the answer only after `updateRecoveredPassword` resolved, and assert that the wait-end abort ended the request | A controlled fake clock (Node's mock timers do not cleanly cover auth-js promise internals) |
| D-12 | KAN-198 | TQ-4 spy cleanup | **`try/finally` at the measurement test plus `restoreMocks: true` in `jest.config.cjs`**, and audit the other component tests | `try/finally` only (a future spy can leak) |
| D-13 | KAN-198 | TQ-5 duplicate titles | **Reject a file with duplicate top-level titles before selecting any test; prove it with a same-title dependent pair; expose `runDirectory` so the fixture runs through the real runner** | Rename the tests (does not guard the runner against the next duplicate) |
| D-14 | KAN-198 | TQ-6 child-process deadline | **`spawnSync(..., { timeout: 10_000 })` plus assertions that there is no spawn error and no signal**, so a process kill is distinguishable from the child's own test timeout | Rely on the child's timeout (the mutation hangs the suite) |
| D-15 | package | Final whole-branch review model | **Opus.** The branch changes `hooks/household-list.ts` (the shared data layer) and the database test suite, so the global data-layer rule applies | Sonnet (not enough for a data-layer branch) |

## 2. Texts (EN/DE)

**New key (needs approval):**

| Key | Used by | EN | DE |
|---|---|---|---|
| `refresh_error_hint` | D-1/D-2, under the inline `refreshError` on the pantry and shopping lists | Pull down to try again. | Zum Aktualisieren nach unten ziehen. |

**KAN-208 under D-6 adds no text:** the counter is digits and a slash (`100/120`, `120/120`). If D-6 chooses the hint-text alternative instead, add `name_length_hint` with the approved wording and a matching i18n pin.

**Reused unchanged:** `err_load_items`, `err_load_shopping`, `common_retry`, `err_item_name_length`, `err_shopping_invalid`, `err_required_name`, `item_name`, `shopping_add_label`, `shopping_add_placeholder`, `item_add_button`, `shopping_add_button`.

## 3. KAN-201 in detail

**Today:** `shopping.test.sql` reads `name='Alice noted'` and `name='Milk'` and counts the whole `pantry_shopping_items` table after `RESET ROLE` at `:146` (as the database owner, so RLS does not scope the rows). On a database that already contains unrelated rows, the first failure is expected at assertion 71 (`Alice noted`, `:147`, a two-row subquery), then the `Milk` assertion 72 (`:152`), the `3` count assertion 73 (`:153`) and the post-delete `0` count assertion 74 (`:155`). Whether the run stops at 71 or reports all four depends on pg_prove's error handling; record the exact output. CI passes only because `test:local` resets the database first.

**Audit (fill in the exact edits; the acceptance requires every file):**

| File | Unscoped reads/counts/writes today | Change |
|---|---|---|
| `supabase/tests/database/shopping.test.sql` | `:147` `Alice noted` read; `:148` delete; `:152` `Milk` read; `:153`/`:155` global counts (all after `RESET ROLE`, so RLS is bypassed) | Scope the post-`RESET ROLE` reads, delete and counts at `:147-155` to the fixture ids in the `shopping_homes`/`shopping_keys` temp tables (they survive the deletes). Keep `:25`, `:126`, `:137` and the bare `UPDATE`/`DELETE` at `:138-143`: those run as `authenticated`, so RLS scopes them and they are the subject of the test, not unscoped reads |
| `supabase/tests/database/slice_1_1.test.sql` | `:20` `LIMIT 1`; `:25`, `:28`, `:31-35`, `:38` bare updates; `:43-46` counts under Bob | **Hardening, not a populated-DB failure:** every statement runs under `authenticated`, so RLS scopes it. Scope the reads and updates to `fixture` and the counts to the fixture household anyway (acceptance requires it); the foreign delete/update at `:51-56` already uses `fixture` |
| `supabase/tests/database/trigger_functions.test.sql` | `:15` count by fixed profile id | Already scoped; no change. Record this in the PR audit |
| `supabase/tests/database/write_isolation.test.sql` | Bare `UPDATE`/`DELETE` under RLS; reads by fixture id/`created_by` | Intentionally bare; no change. Add a one-line comment that the bare writes are the subject of the test, not an unscoped read |
| `supabase/tests/database/environment.test.sql` | None | No change |

**Populated check (D-9):**
- Create `supabase/fixtures/populated.sql` **outside `supabase/tests`**: `supabase test db` mounts the whole `supabase/tests` directory and runs every file in it as a pgTAP file, so a fixture there would be executed as a test. It starts with `BEGIN`, deletes its own previous user by email prefix, inserts one unrelated `auth.users` row (the triggers create the profile, household and membership), then inserts:
  - one unrelated pantry item (`Una related pantry item`);
  - one unrelated shopping item named `Milk` (exposes `shopping.test.sql:152` returning more than one row and `:153` counting the extra row);
  - one unrelated shopping item named `Alice noted` (exposes `:147` returning more than one row);
  - one unrelated shopping item named `Cat unrelated` (counts toward `:153`/`:155`; `:126` runs as `authenticated` and does not delete it).
  It ends with `COMMIT`. Use fixed ids in the `00000000-0000-0000-0000-0000000000d1` range and the `pgtap.populated.%@example.com` prefix; do not use `gen_random_uuid()` because the delete must be idempotent.
- Add `runSqlFile(file, env)` to `scripts/run-local-db.cjs`: `supabase db query --file <absolute path>`. Add `'test-populated'` to the allowed commands; it runs the seed, then `runDatabase('test', env)` (which runs `supabase test db` without reset). A failure in the seed stops before the tests.
- Add `"test:db:populated": "node scripts/run-local-db.cjs test-populated"` to `package.json`.
- CI in `.github/workflows/pantryflow-tests.yml`, after `npm run test:local` and before `test:rls-mutations`: `npm run test:db:populated 2>&1 | tee -a database-tests.log`. The stack is already up; the step must not reset.
- **Mutation check before the SQL fixes:** run `npm run test:db:populated` on the unmodified test SQL and record the failing assertions (expected: first failure at `shopping.test.sql` assertion 71, the two-row `Alice noted` subquery; then 72-74, the `Milk` read and the two global counts). After the fixes it must pass. Record both in the PR.
- Local gate: `npm run db:start`, then `npm run test:db:populated`. If the local stack cannot start, report the gate as **skipped**, never passed.

## 4. KAN-198 in detail

### TQ-3 — deterministic late-commit test

**Today:** `tests/password-recovery-late-commit.test.cjs:110-120` delays the SDK's fourth storage read by 150 ms and releases the answer at 230 ms. With the screen-deadline abort removed, another 50 ms made the broken code pass. The test depends on a wall-clock margin and on a storage-read count.

**Change:** in `harness()`:
- add `putStarted = deferred()` and `aborted = 0`, `abortedAfterMs = null`; in the PUT branch of `network`, call `putStarted.resolve()` before waiting, and in the abort listener increment `aborted` and record `Date.now() - putStartedAt`;
- keep `answer` as today.

Rewrite the test:
```js
test('a PUT /user still pending when boundedUpdate gives up is aborted and not saved', async () => {
  const h = harness({ updateMs: 60_000 });
  const run = h.service.updateRecoveredPassword('Fake-Password-For-Tests-1!', { backoffMs: [1], updateTimeoutMs: 1_000 });
  await h.putStarted.promise;                 // the request is in flight before the wait ends (1.5 s)
  const result = await run;                   // the wait ends; boundedUpdate calls abortPendingUserUpdates()
  h.answer.resolve();                         // the answer arrives after the wait, far before the 60 s request deadline
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(result, 'signed_out_unknown');
  assert.equal(h.aborted, 1, 'the wait-end abort ended the request');
  assert.ok(h.abortedAfterMs < 10_000, 'the request deadline (60 s) did not fire');
  assert.equal((await h.client.auth.getSession()).data.session, null);
});
```
The request deadline is 60 s while the wait is 1.5 s, so only `abortPendingUserUpdates()` can explain the result. Remove that call and the released 200 saves the session again.

**Mutation check:** delete `abortPendingUserUpdates()` from `boundedUpdate`'s `finally`; the new test must fail. Restore it and the test passes. Record the failure text in the PR.

### TQ-4 — restore the measurement spy

**Today:** `tests/components/pantry-item-row.test.tsx:58-61` creates `jest.spyOn(proto, 'measureInWindow')` and calls `mockRestore()` only after the awaited fire event and the assertions. An injected failure leaves the View prototype mocked for a later test.

**Change:**
- Wrap the test body in `try { ... } finally { spy.mockRestore(); }`, keeping the existing assertions inside the `try`.
- Add `restoreMocks: true` next to `clearMocks: true` in `jest.config.cjs` as the systematic backstop (it restores every spy before the next test).
- Audit the other component tests for the same rule: `tests/components/auth-header-privacy.test.tsx:36-38`, `forgot-password.test.tsx:35`, and `shopping-still-saving.test.tsx:39,77` already restore in `afterEach`; record that in the commit body. Manually disposed renderers in the CJS tests already use `try/finally`; no other change found.

**Mutation check:** inject a throw after the spy is installed, remove the `finally`, and run the file with `--randomize`; the following test must fail on the still-mocked prototype. Restore the `finally` and rerun. Record the result in the PR.

### TQ-5 — reject duplicate top-level titles

**Today:** `scripts/run-tests-alone.cjs:24-39` collects top-level names into a `Set`, so two same-title tests collapse to one entry; `:76` selects by title, which runs both tests together and reports a false green. `tests/run-tests-alone.test.cjs:28-31` pins the dedupe.

**Change:**
- `topLevelNames` returns every top-level name in order (remove `new Set`).
- Add `duplicateNames(names)`: return each name that occurs more than once, using a `Set` for the first occurrence.
- Add `runDirectory(dir = path.join(__dirname, '..', 'tests'))` that does what `main` does today, returns `{ failures, runs, files }`, and accepts an absolute file path for each child run. Use `path.join(dir, file)` for `runNode`, not `tests/<file>`, and filter the file-only JUnit entry by the file name and the absolute path.
- In `runDirectory`, before the per-name loop: if `duplicateNames(names).length > 0`, push `<file> :: duplicate top-level test titles: <names>` and `continue`; do not run any title from that file.
- Keep `main()` behavior and output unchanged; it calls `runDirectory()` and prints `test:isolated ran <runs> top-level tests alone across <files> files`.

**Tests:**
- Update the dedupe test to expect both names.
- Add `duplicateNames` unit cases (none, one pair, three occurrences).
- Add a fixture under `os.tmpdir()` with a deliberately dependent pair: both tests are named `shared title`; the first sets module state, the second asserts it. The file passes as a whole, so the old dedupe + pattern would report green. `runDirectory(tempDir)` must return `runs === 0` and one failure matching `duplicate top-level test titles: shared title`. Clean up with `t.after`.

**Mutation check:** remove the duplicate rejection; the fixture test must fail (it reports one run and no failure). Restore it.

### TQ-6 — bound the child process and distinguish a kill

**Today:** `tests/test-timeouts.test.cjs:27` spawns the hanging probe without a `timeout`. Remove the child's `--test-timeout=500` and the probe hangs the suite.

**Change:** pass `timeout: 10_000` to `spawnSync`, then assert:
```js
assert.equal(run.error, undefined, `the probe was killed after 10 s: ${run.error?.code ?? ''}`);
assert.equal(run.signal, null, 'the child ended on its own, not by a signal');
assert.notEqual(run.status, 0);
assert.match(run.stdout, /hangs forever/);
assert.match(run.stdout, /timed out|cancelled/i);
assert.ok(Date.now() - started < 10_000);
```
The child's own test timeout exits with a non-zero status and no signal; a kill sets `run.error`/`run.signal`, so the two outcomes are distinguishable.

**Mutation check:** remove `--test-timeout=500` from the probe; the test must fail within ~10 s with the "probe was killed" message, not hang. Restore it.

## 5. KAN-206 in detail

**Today:** `hooks/household-list.ts:100-106` refuses `refresh()` while `loadedScope !== scope` (the failed-full-load state), and the 30 s throttle at `:104` also skips a foreground retry after a failed refresh. The AppState listener at `:118-123` always calls `refresh('foreground')`. The inline error at `app/(tabs)/index.tsx:256` and `app/(tabs)/shopping.tsx:502` says only "Could not load …".

**Change in `hooks/household-list.ts`:**
- Replace the existing `refreshRef` block and its `AppState` effect (`:116-123`) with the `foreground` ref below; do not keep both, or the listener would fire twice:
  ```ts
  const foreground = useRef<() => void>(() => {});
  foreground.current = () => {
    if (readsRunning.current > 0 || pendingItems.current.size > 0) return;
    if (loadedScopeRef.current !== scope) void retry();
    else void refresh('foreground');
  };
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') foreground.current();
    });
    return () => subscription.remove();
  }, []);
  ```
  `loadedScopeRef` is already set on an accepted full read (`:62`); `retry` is defined at `:131` as `refreshHousehold` for a household error or no household, otherwise `fetchItems`. Place the ref assignment after `retry`.
- In `refresh` (`:100-106`), bypass the throttle when `refreshError` is set:
  ```ts
  if (!refreshError && reason !== 'pull' && last && last.scope === scope && Date.now() - last.at < REFRESH_THROTTLE_MS) return;
  ```
  Add `refreshError` to the `useCallback` dependencies. `readRefreshing` already clears `refreshError` on success (`:85`).
- No connectivity listener and no new dependency (D-3).

**Hint (D-1/D-2):** add `refresh_error_hint` to `lib/i18n/en.ts` and `de.ts` next to the load errors. On the pantry, after the existing `InlineError` at `index.tsx:256`, render a small muted `Text` with `testID="pantry-refresh-hint"` when `refreshError` is set. On shopping, do the same after `shopping.tsx:502` with `testID="shopping-refresh-hint"`. Do not add it to the full-screen error at `index.tsx:234-241` or the shopping error/retry state; those already have `common_retry` and are not pullable.

**Tests:**
- In `tests/list-provider-contract.cjs` (runs for both providers):
  - `a foreground event after a failed full read starts a full read, not a throttled refresh`: reject `reads[0]`, assert `error === loadError`, emit `active`, assert `reads.length === 2`, resolve, assert `error === null` and items present.
  - `a foreground event after a failed refresh retries inside the throttle window`: load, fail a pull (sets `refreshError`), tick 1 s on the fake Date, emit `active`, assert a new read starts; resolve and assert `refreshError === null`.
- In `tests/pantry-search-screen.test.cjs`: with `store.refreshError = 'err_load_items'`, assert `pantry-refresh-hint` shows `refresh_error_hint`; set it back to `null` and assert the hint is gone.
- In `tests/shopping-screen.test.cjs`: the same with `shopping-refresh-hint`.
- In `tests/i18n.test.cjs`: pin the EN and DE `refresh_error_hint` strings and assert the key exists in both catalogues.
- Existing tests at `list-provider-contract.cjs:34-137` already pin the throttle, newest-read-wins and error clearing; keep them green.

## 6. KAN-208 in detail

**Today:** both name inputs have `maxLength={120}` and no visible feedback. `app/add-item.tsx:99-102` shows `err_required_name` on an empty save; the Add button at `:225` is disabled only for loading/household/load error. `app/(tabs)/shopping.tsx:473` disables Add only without a household, and `submit` at `:155` sends a blank name to the provider, which rejects it. After a successful add the field clears and a second tap shows a red error on an empty field.

**Counter (D-6):**
- Show `Math.min(name.length, MAX)` / `MAX` when the value is at least 100 characters. Use `name.length` (UTF-16 code units) because `maxLength` counts the same; do not use `Array.from(...).length` for the counter.
- `components/Input.tsx`: add an optional `hintTestID?: string` and put it on the hint `Text` (`:48`). Existing callers are unchanged.
- `app/add-item.tsx`: pass `hint={name.length >= 100 ? `${Math.min(name.length, ITEM_NAME_MAX)}/${ITEM_NAME_MAX}` : undefined}` and `hintTestID="add-item-name-count"`.
- `app/(tabs)/shopping.tsx`: the same with `SHOPPING_NAME_MAX` and `hintTestID="shopping-add-count"`.
- Keep `maxLength` as the enforcement; the overlong validation remains as defense for programmatic input. Do not clamp in `onChangeText`, so the existing 121-character validation test stays meaningful; the counter is capped at 120 for display.

**Empty submit (D-7/D-8):**
- `app/add-item.tsx`: `disabled={loading || !householdId || !!loadError || name.trim() === ''}`. At the top of `onSave`, after the `saving.current` block, replace the empty-name error with `setSavedName(null); return;`. Keep the overlong check. `err_required_name` stays in the catalogue for Edit Item.
- `app/(tabs)/shopping.tsx`: `disabled={!householdId || name.trim() === ''}`. In `submit`, after `if (!householdId) return;`, add `if (!submitted.trim()) return;`. A held (queued) name is always non-empty, so the queue is unchanged.

**Tests:**
- `tests/add-item-entry.test.cjs`:
  - Replace the empty-name half of `Return with an empty or overlong name…` with `an empty name adds nothing, shows no error and leaves the button disabled`; keep the overlong half and its `err_item_name_length`.
  - Add `after a successful add the button is disabled and a second tap adds nothing and shows no error`.
  - Add `the counter appears at 100 and shows 120/120 at the limit` (type 99, 100, 120; assert the hint text/testID).
- `tests/shopping-screen.test.cjs`:
  - `Add is disabled while the field is empty` (initial state).
  - `after a successful add the button is disabled and an extra tap sends nothing and shows no error`.
  - `the counter appears at 100 and shows 120/120 at the limit`; the existing `maxLength` pin at `:370` stays.
- `tests/screens.test.cjs:405-415` (the KAN-84 loop over `app/add-item.tsx` and `app/edit-item/[id].tsx`): replace the typed `'   '` with `'x'.repeat(121)` and the expected error with `en.err_item_name_length`; the second save must still announce the same error. This keeps the repeated-error coverage without the removed empty-submit error.
- Add `hintTestID` coverage in `components/Input` if a direct test exists; otherwise the two screen tests suffice.

## Global constraints

- **No Jira or GitHub mutation** without an explicit per-ticket go. This plan, its commit and the branch are local only. Jira transitions, labels, comments and worklogs stay out of scope until the owner approves each.
- **Texts:** only `refresh_error_hint` (after approval), EN and DE together, with an i18n pin. No other new text under D-6.
- **No migration**, no hosted change, no new dependency, no change to the database schema or RLS policies.
- **Gate:** `npm run test:fast` exit 0 before every commit and push. KAN-198 also runs `npm run test:independence` and `npm run test:isolated`; KAN-201 runs `npm run test:db` and `npm run test:db:populated` with the local stack up. Check the pass and cancelled counts, not only the exit code. Report un-run gates as **skipped**, never passed.
- **Single writer:** do not run two local Supabase or integration commands at once; the shared run lock in `scripts/e2e-lock.cjs` still applies. No hosted target and no `--remote`.
- **One PR, one branch.** Commit per task; stage explicit paths only; review the full diff before each commit. No emulator, Maestro or AAB build in this package.
- **Models:** implementers `deepseek-v4.1-flash-free` (max) for the code/test tasks; `flint-40b-free` for docs-only work (including this plan and the PR body); `big-pickle` as the general agentic fallback. Task reviews on `sonnet`; final whole-branch review on `opus` per D-15.
- **Test isolation:** every new test must pass alone and under `--randomize`; do not rely on file order, shared module state or a prior test's side effects.

## Review Focus

1. **TQ-3 still fails when the guard is removed:** with the request deadline at 60 s and the answer released after `updateRecoveredPassword` resolves, only `abortPendingUserUpdates()` can keep the session gone. If the test passes with that call deleted, it is still a timing test in disguise.
2. **TQ-5 does not report a false green for the fixture pair:** the two same-title tests pass as a file and fail when selected alone. The runner must reject the file before `--test-name-pattern` runs both together.
3. **The populated check fails on the old SQL:** the seed's unrelated `Milk`, `Alice noted` and `Cat unrelated` rows must make `test:db:populated` fail before the scoping fixes and pass after them. A check that passes on both is not a guard.
4. **KAN-206 does not start duplicate reads:** a foreground event during an in-flight read or a pending write must do nothing; a successful recent read must still be throttled. Only the failed-load and `refreshError` states bypass the guards.
5. **KAN-208 keeps the overlong error:** the empty submit becomes a no-op, but a 121-character name must still show `err_item_name_length`, and the KAN-84 double-save announcement must still be covered. The counter must use the same unit as `maxLength`.
6. **No accidental external writes:** no Jira/GitHub call, no hosted Supabase target, no migration and no new dependency. Check the diff for unrelated lockfile or config changes.

---

## Estimates (metrics pilot; recorded 2026-12-05T18:05+01:00 before any work; agent runtime, usage-limit waits excluded; calibrated on the 2026-12-04 package task times)

| Task | Scope | Estimate |
|---|---|---|
| 1 | KAN-198 TQ-3: deterministic late-commit test | ~20 min |
| 2 | KAN-198 TQ-4: spy cleanup and audit | ~10 min |
| 3 | KAN-198 TQ-5: duplicate-title rejection and fixture | ~20 min |
| 4 | KAN-198 TQ-6: child-process deadline | ~10 min |
| 5 | KAN-201: scope five database test files | ~40 min |
| 6 | KAN-201: populated seed, runner command, CI step | ~25 min |
| 7 | KAN-206: foreground retry, hint, tests, i18n | ~40 min |
| 8 | KAN-208: counter and empty submit in both forms | ~35 min |
| package | final review, fix wave, gates, PR | ~45 min |
| **total** | | **~4 h 05** (range 3–5 h) |

**Measurement:** times come from `date`, git and file mtimes, never typed by hand. Subagent runtimes come from their notifications. After the merge: one CSV row per ticket and one for `package-j-free-batch` in `docs/metrics/ticket-effort.csv`, with the owner's minutes.

## Tasks

Tasks run in this order. KAN-198 tasks 1-4 are independent test/tooling changes; KAN-201 tasks 5-6 are sequential (the scoping fix first, then the populated check); KAN-206 and KAN-208 touch different screens, but both run after the test-tooling changes so the new guards cover them. Commit after each task.

### Task 1: Make the late-commit test order-deterministic (KAN-198 TQ-3)

**Files:**
- Modify: `pantry-flow/tests/password-recovery-late-commit.test.cjs`
- Read: `pantry-flow/lib/password-recovery.ts` (`boundedUpdate`, `UPDATE_ABORT_GRACE_MS`)

**Interfaces:** `harness()` gains `putStarted` (a `deferred()`), `aborted` (count) and `abortedAfterMs`; no production change.

- [ ] **Step 1: Write the failing test.** Rewrite the test at `:110-120` as in §4. Keep the other tests unchanged. Start the harness with `updateMs: 60_000`; call `updateRecoveredPassword(..., { backoffMs: [1], updateTimeoutMs: 1_000 })`.
- [ ] **Step 2: Run it:** `node --test tests/password-recovery-late-commit.test.cjs` → the new test should fail against the current test shape only after the mutation; confirm the unmodified production code passes it (the abort is present).
- [ ] **Step 3: Add the harness signals.** `putStarted.resolve()` before the answer wait; abort listener increments `aborted` and sets `abortedAfterMs`.
- [ ] **Step 4: Run again** → PASS.
- [ ] **Step 5: Mutation check.** Comment out `abortPendingUserUpdates()` in `lib/password-recovery.ts`; run the test → FAIL (the session returns after `answer.resolve()`). Restore the call; run → PASS. Record both outputs in the PR.
- [ ] **Step 6: Commit** `test(recovery): make the late-commit test order-deterministic (KAN-198)`.

### Task 2: Restore the measurement spy (KAN-198 TQ-4)

**Files:**
- Modify: `pantry-flow/tests/components/pantry-item-row.test.tsx`
- Modify: `pantry-flow/jest.config.cjs`
- Audit: `pantry-flow/tests/components/*.test.tsx`

**Interfaces:** none.

- [ ] **Step 1: Write the failing guard.** Wrap the body of `pressing status measures itself and reports the frame with its ref` in `try/finally` and restore the spy in `finally`. Add `restoreMocks: true` to `jest.config.cjs`.
- [ ] **Step 2: Run:** `npm run test:components -- pantry-item-row` → PASS on the fixed file.
- [ ] **Step 3: Mutation check.** Inject `throw new Error('injected')` after the spy is installed, remove the `finally`, and run the file with `--randomize`; a later test that measures the same prototype must fail. Restore the `finally`; run → PASS. Record the failure in the PR.
- [ ] **Step 4: Audit the other component tests.** Confirm `auth-header-privacy.test.tsx`, `forgot-password.test.tsx` and `shopping-still-saving.test.tsx` restore their spies in `afterEach`; record the list in the commit body. No other manual spy was found.
- [ ] **Step 5: Commit** `test(components): restore the measurement spy after the test (KAN-198)`.

### Task 3: Reject duplicate top-level test titles (KAN-198 TQ-5)

**Files:**
- Modify: `pantry-flow/scripts/run-tests-alone.cjs`
- Modify: `pantry-flow/tests/run-tests-alone.test.cjs`

**Interfaces:**
- `topLevelNames(xml): string[]` returns every top-level name, including repeats.
- `duplicateNames(names: string[]): string[]` returns each repeated name once.
- `runDirectory(dir?: string): { failures: string[]; runs: number; files: number }`; `main()` calls it with the project `tests` directory.

- [ ] **Step 1: Write the failing tests.** Update the dedupe test to expect both names; add `duplicateNames` cases; add the temp-directory dependent pair as in §4. The fixture file must pass as a whole and fail when either title is selected alone.
- [ ] **Step 2: Run:** `node --test tests/run-tests-alone.test.cjs` → FAIL on the duplicate fixture (the current runner returns one run and no failure).
- [ ] **Step 3: Implement** `topLevelNames` without the `Set`, `duplicateNames`, `runDirectory` with absolute paths, and the duplicate rejection before the per-name loop. Keep the file-only JUnit filter working for both the project path and the temp path.
- [ ] **Step 4: Run** → PASS; then `npm run test:isolated` → PASS (the full suite must still report every existing test alone).
- [ ] **Step 5: Mutation check.** Remove the duplicate rejection; the fixture test must fail. Restore it.
- [ ] **Step 6: Commit** `test(tooling): reject duplicate top-level test titles (KAN-198)`.

### Task 4: Bound the timeout probe (KAN-198 TQ-6)

**Files:**
- Modify: `pantry-flow/tests/test-timeouts.test.cjs`

**Interfaces:** none.

- [ ] **Step 1: Write the failing assertion.** Add `timeout: 10_000` to the `spawnSync` options and the no-error/no-signal assertions from §4. Before the production change, the test still passes because the child times out itself.
- [ ] **Step 2: Mutation check.** Remove `--test-timeout=500` from the child args; run `node --test tests/test-timeouts.test.cjs` → the probe is killed at 10 s and the test fails with "the probe was killed", not a hang. Restore the args; run → PASS.
- [ ] **Step 3: Commit** `test(tooling): bound the timeout probe and tell a kill from a timeout (KAN-198)`.

### Task 5: Scope database-test reads and counts to fixture households (KAN-201)

**Files:**
- Modify: `pantry-flow/supabase/tests/database/shopping.test.sql`
- Modify: `pantry-flow/supabase/tests/database/slice_1_1.test.sql`
- Review (no change expected): `trigger_functions.test.sql`, `write_isolation.test.sql`, `environment.test.sql`

**Interfaces:** none; the pgTAP plans stay unchanged (74 and 25 assertions).

- [ ] **Step 1: Write the failing populated check first** (Task 6's seed and command can be added before this fix, or use a one-off `supabase db query --file` with the seed). Run `npm run test:db:populated` against the current SQL → FAIL at the post-`RESET ROLE` assertions, first at `shopping.test.sql` assertion 71 (the two-row `Alice noted` subquery), then 72-74. Record the exact failure.
- [ ] **Step 2: Scope `shopping.test.sql`.** Add the `shopping_homes`/`shopping_keys` filter to `:147`, `:148`, `:152`, `:153` and `:155` as in §3. Keep `:25`, `:126`, `:137` and the bare RLS writes at `:138-143`: they run as `authenticated`, and the bare writes are the subject of the test. Add the one-line comment there.
- [ ] **Step 3: Scope `slice_1_1.test.sql` as hardening.** Add the `fixture` filter to `:20`, `:25`, `:28`, `:31-35`, `:38`, and to the counts at `:43-46` (`household_id`, `id`/`owner_id`, `user_id` as appropriate). These statements are RLS-scoped today, so this does not change the populated-DB result; it is required by the acceptance. Keep the foreign-write assertions at `:51-56`.
- [ ] **Step 4: Audit the other three files.** Record in the commit body: `trigger_functions.test.sql` counts by the created profile id; `write_isolation.test.sql` reads by fixture ids and uses bare writes deliberately; `environment.test.sql` has no data. Add the one-line comment to `write_isolation.test.sql` if it is not already clear.
- [ ] **Step 5: Run** `npm run test:db` → PASS; then `npm run test:db:populated` → PASS. If the local stack cannot start, mark both as skipped and do not claim the ticket green.
- [ ] **Step 6: Commit** `test(db): scope database-test reads and counts to fixture households (KAN-201)`.

### Task 6: Run the database suite against a populated database (KAN-201)

**Files:**
- Create: `pantry-flow/supabase/fixtures/populated.sql`
- Modify: `pantry-flow/scripts/run-local-db.cjs`
- Modify: `pantry-flow/package.json`
- Modify: `.github/workflows/pantryflow-tests.yml`

**Interfaces:**
- `npm run test:db:populated` = seed `supabase/fixtures/populated.sql`, then `supabase test db`, no reset.
- `run-local-db.cjs` accepts `test-populated` and uses `supabase db query --file <absolute path>`.

- [ ] **Step 1: Write the seed** as in §3. It is not a pgTAP file and must stay outside `supabase/tests` (the CLI mounts that directory and runs every file in it). Include `BEGIN`/`COMMIT`, the idempotent delete by email prefix, and the unrelated pantry/shopping rows named `Una related pantry item`, `Milk`, `Alice noted` and `Cat unrelated`.
- [ ] **Step 2: Add the command.** `runSqlFile`, the `test-populated` branch, and the package script. Do not change the existing `reset`, `test`, `integration` or `local` behavior.
- [ ] **Step 3: Run it** with the stack up: `npm run test:db:populated` → PASS after Task 5; on the pre-Task-5 SQL it must fail at assertion 71.
- [ ] **Step 4: Add the CI step** after `npm run test:local` in the database job, before `test:rls-mutations`, with `2>&1 | tee -a database-tests.log`. Do not add it to the Android job.
- [ ] **Step 5: Local full gate:** `npm run test:local` → PASS, then `npm run test:db:populated` → PASS. Check the pgTAP assertion counts and the cancelled count, not only the exit code.
- [ ] **Step 6: Commit** `test(db): run the database suite against pre-seeded rows (KAN-201)`.

### Task 7: Retry a failed load on foreground and say how to retry (KAN-206)

**Files:**
- Modify: `pantry-flow/hooks/household-list.ts`
- Modify: `pantry-flow/app/(tabs)/index.tsx`
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`
- Modify: `pantry-flow/lib/i18n/en.ts`, `pantry-flow/lib/i18n/de.ts`
- Test: `pantry-flow/tests/list-provider-contract.cjs`, `tests/pantry-search-screen.test.cjs`, `tests/shopping-screen.test.cjs`, `tests/i18n.test.cjs`

**Interfaces:** no new exported function; the hook's returned `refresh`, `retry`, `refreshError` and `refreshing` keep their types.

- [ ] **Step 1: Write the failing tests** from §5: the two `list-provider-contract.cjs` cases, the two screen hint cases and the i18n pin.
- [ ] **Step 2: Run them:** `node --test tests/list-provider-contract.cjs tests/pantry-search-screen.test.cjs tests/shopping-screen.test.cjs tests/i18n.test.cjs` → the two contract tests fail (no retry after a failed full read; no retry inside the throttle), and the hint tests fail (no key/testID).
- [ ] **Step 3: Implement** the foreground ref, the failed-scope retry, the `refreshError` throttle bypass, the hint text and the two hint `Text` elements.
- [ ] **Step 4: Run them again** → PASS; then `npm run test:fast` exit 0.
- [ ] **Step 5: Check the guards.** A foreground event while a read or write is pending starts nothing; a successful recent read still skips; a failed refresh followed by a foreground starts exactly one read; a success clears `refreshError`. These are the Review Focus 4 cases.
- [ ] **Step 6: Commit** `fix(lists): retry a failed load on foreground and say how to retry (KAN-206)`.

### Task 8: Show the 120-character limit and ignore an empty add (KAN-208)

**Files:**
- Modify: `pantry-flow/components/Input.tsx`
- Modify: `pantry-flow/app/add-item.tsx`
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`
- Test: `pantry-flow/tests/add-item-entry.test.cjs`, `tests/shopping-screen.test.cjs`, `tests/screens.test.cjs`

**Interfaces:**
- `Input` gains optional `hintTestID?: string`; the existing `hint` prop is unchanged.
- Add Item and shopping use the counter from 100 characters and disable Add while the trimmed name is empty.

- [ ] **Step 1: Write the failing tests** from §6: empty submit is a no-op and the button is disabled; an extra tap after a successful add shows no error; the counter appears at 100 and shows `120/120`; the KAN-84 loop uses a 121-character name.
- [ ] **Step 2: Run them:** `node --test tests/add-item-entry.test.cjs tests/shopping-screen.test.cjs tests/screens.test.cjs` → FAIL on the empty-submit, disabled-button and counter cases.
- [ ] **Step 3: Implement** `hintTestID`, the two counters, the two disabled conditions and the two empty-submit guards. Keep `maxLength` and the overlong validation; do not clamp `onChangeText`.
- [ ] **Step 4: Run them again** → PASS; then `npm run test:fast` exit 0.
- [ ] **Step 5: Check the KAN-84 path.** A 121-character name still shows `err_item_name_length` and the second save still announces it; an empty save shows nothing. This is Review Focus 5.
- [ ] **Step 6: Commit** `fix(entry): show the 120-character limit and ignore an empty add (KAN-208)`.

### Task 9: Package close (controller)

- [ ] Final whole-branch review on `opus` per D-15; fix wave; scoped `sonnet` re-review of the fix diff.
- [ ] Run the final gates on the final head: `npm run test:fast`, `npm run test:independence`, `npm run test:isolated`, `npm run test:local`, `npm run test:db:populated`. Record the counts; mark any un-run gate as skipped.
- [ ] Push once with the explicit branch name: `git push -u origin pantryflow/package-j-free-batch`. Open **one** PR to `main` (body: tickets with subjects, decisions D-1…D-15, test counts, mutation results for TQ-3…TQ-6, populated-check before/after result, un-run gates marked skipped).
- [ ] Jira, only with a separate per-ticket go: preview, then `--apply` one completion comment per ticket after the PR is green. No transitions, labels or worklogs in this package.
- [ ] After the merge: CSV rows; remove any worktree with plain `git worktree remove` (no `--force`).

## Out of scope

- **KAN-207 (email carried), KAN-209 (keyboard over the tab bar), KAN-210 ("Produce" label):** later text/UX batch; no code here.
- **Connectivity listener / NetInfo:** optional in KAN-206, declined in D-3.
- **New text for KAN-208:** only if D-6 chooses the hint-text alternative; otherwise the counter is digits.
- **Migrations, RLS policy changes, hosted Supabase, Maestro/emulator runs, AAB builds, store uploads:** none in this package.
- **Jira transitions, labels, comments, worklogs:** none without an explicit per-ticket go.
