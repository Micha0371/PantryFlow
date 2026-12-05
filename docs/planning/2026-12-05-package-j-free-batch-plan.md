# Package J free batch (KAN-206, KAN-208, KAN-213) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers/subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: APPROVED (owner, 2026-12-05 evening): all recommendations D-1 to D-9, including the `refresh_error_hint` text. KAN-213 (UX-64, pantry cart toggle with inline Undo) was added to this package by the owner; its decisions D-1(b), D-2(a), D-3(a) and the D-4 texts are recorded on [KAN-213](https://michaelwuerthner.atlassian.net/browse/KAN-213?focusedCommentId=10136).**

**Scope change (owner, 2026-12-05):** KAN-198 and KAN-201 left this package. Package I-b (`pantryflow/package-i-b`, [I-b plan](2026-12-05-package-i-b-plan.md) tasks 1 and 2) already implements both, so this plan keeps only KAN-206 and KAN-208. KAN-213 was added later the same day (tasks 3 to 5). Decisions D-9 to D-14 and tasks 1 to 6 of the first draft were removed with them.

**Branch:** `pantryflow/package-j-free-batch`, cut from `origin/main` `9d3158c` on 2026-12-05 and rebased onto `21862ed` (worktree `C:/pfj`). This plan is its first commit. One PR back to `main`; never push `main` directly. Do not push this branch until the owner asks.

**Goal:** close two independent Backlog tickets in one small, reviewable batch: make a failed list load recover when the app returns to the foreground and say how to retry (KAN-206), make the 120-character limit visible while an empty add after a successful one does nothing (KAN-208), and let the pantry cart remove an open entry again, with a short inline Undo (KAN-213).

**Architecture:** KAN-206 changes the shared read hook `hooks/household-list.ts` (both pantry and shopping use it), adds one i18n key and a visible hint on both tabs. KAN-208 changes the two add forms and the reusable `Input` hint. No migration, no hosted change, no new dependency.

**Tech stack:** React Native 0.88 / Expo 58, `node:test` + React test renderer (`tests/*.test.cjs`), Jest + React Native Testing Library (`tests/components/*.test.tsx`), pgTAP against local Supabase, GitHub Actions.

**Sources (all read at the source on 2026-12-05, at `origin/main` `9d3158c`):**
- **Tickets:** KAN-206 (UX-59, subtask of KAN-87), KAN-208 (UX-61, subtask of KAN-87). Both are Backlog with no comments; descriptions re-fetched with `python tools/jira/jira.py get` and `comments`.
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
| D-9 | package | Final whole-branch review model | **Opus.** The branch changes `hooks/household-list.ts` (the shared data layer), so the global data-layer rule applies | Sonnet (not enough for a data-layer branch) |

## 2. Texts (EN/DE)

**New key (needs approval):**

| Key | Used by | EN | DE |
|---|---|---|---|
| `refresh_error_hint` | D-1/D-2, under the inline `refreshError` on the pantry and shopping lists | Pull down to try again. | Zum Aktualisieren nach unten ziehen. |

**KAN-208 under D-6 adds no text:** the counter is digits and a slash (`100/120`, `120/120`). If D-6 chooses the hint-text alternative instead, add `name_length_hint` with the approved wording and a matching i18n pin.

**Reused unchanged:** `err_load_items`, `err_load_shopping`, `common_retry`, `err_item_name_length`, `err_shopping_invalid`, `err_required_name`, `item_name`, `shopping_add_label`, `shopping_add_placeholder`, `item_add_button`, `shopping_add_button`.

## 3. KAN-206 in detail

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

## 4. KAN-208 in detail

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
- **Texts:** `refresh_error_hint` (approved), plus the KAN-213 texts approved on the ticket (EN/DE): "<name> removed from the shopping list" / "<name> von der Einkaufsliste entfernt"; "Undo" / "Rückgängig"; announcement "<name> removed from the shopping list. Undo available." / "<name> von der Einkaufsliste entfernt. Rückgängig möglich."; active cart label "<name>, on the shopping list, tap to remove" / "<name>, auf der Einkaufsliste, zum Entfernen tippen". EN and DE together, with i18n pins. No other new text.
- **No migration**, no hosted change, no new dependency, no change to the database schema or RLS policies.
- **Gate:** `npm run test:fast` exit 0 before every commit and push. Check the pass and cancelled counts, not only the exit code. Report un-run gates as **skipped**, never passed.
- **Single writer:** do not run two local Supabase or integration commands at once; the shared run lock in `scripts/e2e-lock.cjs` still applies. No hosted target and no `--remote`.
- **One PR, one branch.** Commit per task; stage explicit paths only; review the full diff before each commit. No AAB build. Workers never run the emulator or Maestro; the controller runs **one** local Maestro regression at the end of the package (owner rule), including the new KAN-213 flow.
- **Models (Claude execution, global rule):** implementers and task reviewers on `sonnet`; the final whole-branch review on `opus` (D-9: shared data-layer hook). The earlier OpenCode model line no longer applies.
- **Test isolation:** every new test must pass alone and under `--randomize`; do not rely on file order, shared module state or a prior test's side effects.

## Review Focus

0. **KAN-213: removal is shown only after the server confirms it.** An ambiguous delete re-reads the list first. Undo never claims success on a failure, and a concurrent re-add (23505) is announced as "Already on the list", never as a duplicate.

1. **KAN-206 does not start duplicate reads:** a foreground event during an in-flight read or a pending write must do nothing; a successful recent read must still be throttled. Only the failed-load and `refreshError` states bypass the guards.
2. **KAN-208 keeps the overlong error:** the empty submit becomes a no-op, but a 121-character name must still show `err_item_name_length`, and the KAN-84 double-save announcement must still be covered. The counter must use the same unit as `maxLength`.
3. **No accidental external writes:** no Jira/GitHub call, no hosted Supabase target, no migration and no new dependency. Check the diff for unrelated lockfile or config changes.

---

## Estimates (metrics pilot; recorded 2026-12-05T18:05+01:00 before any work; agent runtime, usage-limit waits excluded; calibrated on the 2026-12-04 package task times)

| Task | Scope | Estimate |
|---|---|---|
| 1 | KAN-206: foreground retry, hint, tests, i18n | ~40 min |
| 2 | KAN-208: counter and empty submit in both forms | ~35 min |
| 3 | KAN-213: cart planner, remove path, label, i18n | ~40 min |
| 4 | KAN-213: Undo row, timer and accessibility policy | ~50 min |
| 5 | KAN-213: integration case and Maestro flow | ~35 min |
| package | final review, fix wave, gates, one Maestro run, PR | ~60 min |
| **total** | | **~4 h** (range 3–5 h; KAN-213 added 2026-12-05 evening, re-estimated before its work) |

**Measurement:** times come from `date`, git and file mtimes, never typed by hand. Subagent runtimes come from their notifications. After the merge: one CSV row per ticket and one for `package-j-free-batch` in `docs/metrics/ticket-effort.csv`, with the owner's minutes.

## Tasks

Tasks run in this order. KAN-206 and KAN-208 touch different screens and are independent; commit after each task.

### Task 1: Retry a failed load on foreground and say how to retry (KAN-206)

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

### Task 2: Show the 120-character limit and ignore an empty add (KAN-208)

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

### Task 3: The cart removes an open entry (KAN-213, part 1)

**Files:**
- Modify: `pantry-flow/lib/pantry-shopping.ts` (new planner), `pantry-flow/app/(tabs)/index.tsx` (cart press), `pantry-flow/components/PantryItem.tsx` (active label), `pantry-flow/lib/i18n/en.ts`, `pantry-flow/lib/i18n/de.ts`
- Test: `pantry-flow/tests/pantry-shopping.test.cjs`, the pantry screen tests that cover the cart, the i18n pins

**Interfaces:**
- `planCartToggle(item: PantryItem, shopping: ShoppingItem[]): { kind: 'remove'; entry: ShoppingItem } | SingleRestock`. An open entry for the item gives `remove`: the linked entry first, then the normalized-name match (D-1 b). Otherwise it returns exactly `planSingleRestock(item, shopping)`, so a completed-only entry is still reopened (D-2 a). `planRestock` (bulk) is unchanged.
- The pantry screen keeps the per-row busy guard. `remove` calls the shopping hook's `deleteItem(entry.id)` and shows the inactive cart only after the server confirmed. An ambiguous outcome re-reads the list before saying anything. A failure keeps the cart active and shows the existing named notice (KAN-173 style).
- On success the screen hands `{ itemId, name, pantryItemId, category, note }` to Task 4's Undo row.

- [ ] **Step 1: Failing tests.** Planner: linked open entry gives remove; name-only open entry gives remove (D-1 b); completed-only gives reactivate (D-2 a); none gives add; bulk `planRestock` results unchanged. Screen: remove deletes exactly that entry and never writes pantry status; a failure keeps the active cart and shows the notice; an ambiguous result refreshes; a second tap while busy does nothing; the active label is the new text.
- [ ] **Step 2: Run them** and see them fail for the expected reason.
- [ ] **Step 3: Implement** the planner, the press handler and the label, plus the EN/DE keys with pins.
- [ ] **Step 4: Pass the tests, then `npm run test:fast` exit 0, then commit** `feat(pantry): the cart removes an open shopping entry (KAN-213)`.

### Task 4: Inline Undo row (KAN-213, part 2)

**Files:**
- Create: `pantry-flow/components/CartUndoRow.tsx`
- Modify: `pantry-flow/app/(tabs)/index.tsx`, `pantry-flow/lib/i18n/en.ts`, `pantry-flow/lib/i18n/de.ts`
- Test: a component test under `pantry-flow/tests/components/`, plus the pantry screen tests

**Interfaces:**
- One Undo row at a time, rendered directly beneath the pantry row it belongs to. It shows "<name> removed from the shopping list" and an **Undo** button at least 48 dp high, and announces "<name> removed from the shopping list. Undo available."
- Undo calls the shopping hook's `addItem({ name, pantryItemId, category, note })` with the captured values (D-3 a). On success the row collapses and the cart is active again. On 23505 it announces "Already on the list" and collapses. On any other failure it shows the named error notice, never claims restoration, and the row stays so the user can retry.
- Dismissal: after the timeout, after any other cart tap or list action, and on unmount, household switch or scope change (existing scope guards drop late answers). Timeout = max(8000 ms, `AccessibilityInfo.getRecommendedTimeoutMillis(8000)`). **No auto-dismiss while a screen reader is enabled**: subscribe to `screenReaderChanged`.
- Motion: a gentle expand and collapse (`LayoutAnimation`), skipped when `AccessibilityInfo.isReduceMotionEnabled()` is true. Undo-row state is memory-only.

- [ ] **Step 1: Failing tests.** The row appears only after a confirmed removal, under the right row. The timer dismisses it and is cleaned up on unmount. It does not auto-dismiss with a screen reader on. Undo success re-adds with the captured fields. 23505 gives "Already on the list". A failure gives the notice with the row kept. A household switch drops it. The labels and the 48 dp size hold.
- [ ] **Step 2: Run them** and see them fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Pass the tests, then `npm run test:fast` exit 0, then commit** `feat(pantry): inline Undo after removing from the shopping list (KAN-213)`.

### Task 5: Integration and native flow (KAN-213, part 3)

**Files:**
- Modify: the existing shopping integration test under `pantry-flow/tests/integration/` (explicitly listed in `test:integration`)
- Create: `pantry-flow/.maestro/pantry-cart-toggle.yaml`, registered in the existing Maestro runner list

- [ ] **Integration (real local stack, under the shared run lock):**
  - delete then re-insert as a member works under RLS;
  - another household cannot delete or re-insert;
  - a concurrent re-add followed by Undo's insert gives 23505, with exactly one open entry;
  - pantry status is unchanged throughout.
- [ ] **Maestro (edit only; the controller runs it):**
  1. Seed one pantry item.
  2. Tap the cart (added), then tap it again (removed).
  3. The Undo row is visible; tap Undo.
  4. The Shopping tab shows the entry, and the pantry status is unchanged.
  5. Screenshots in EN. A DE run and a font 2.0 run follow if the runner supports the existing language/font switches; otherwise the controller covers them in the final run.
- [ ] **Gate, then commit** `test(pantry): cart toggle integration and Maestro flow (KAN-213)`.

### Task 6: Package close (controller)

- [ ] Final whole-branch review on `opus` per D-9; fix wave; scoped `sonnet` re-review of the fix diff.
- [ ] Run the final gates on the final head: `npm run test:fast`, `npm run test:independence`, `npm run test:isolated`, `npm run test:integration` (shared stack, run lock), and **one** local Maestro regression including `pantry-cart-toggle`. Record the counts; mark any un-run gate as skipped.
- [ ] Push once with the explicit branch name: `git push -u origin pantryflow/package-j-free-batch`. Open **one** PR to `main` (body: tickets with subjects, decisions D-1…D-9 and KAN-213's D-1 to D-4, test counts, the Maestro run result, un-run gates marked skipped).
- [ ] Jira, only with a separate per-ticket go: preview, then `--apply` one completion comment per ticket after the PR is green. No transitions, labels or worklogs in this package.
- [ ] After the merge: CSV rows; remove any worktree with plain `git worktree remove` (no `--force`).

## Out of scope

- **KAN-207 (email carried), KAN-209 (keyboard over the tab bar), KAN-210 ("Produce" label):** later text/UX batch; no code here.
- **Connectivity listener / NetInfo:** optional in KAN-206, declined in D-3.
- **New text for KAN-208:** only if D-6 chooses the hint-text alternative; otherwise the counter is digits.
- **Migrations, RLS policy changes, hosted Supabase, AAB builds, store uploads:** none in this package. Maestro: one controller run at the end only.
- **KAN-213 exact row restoration (same id):** declined (D-3 a); no soft delete and no restore RPC.
- **Multiple shopping lists:** out of scope (KAN-162/166-169, Deferred). The cart acts on the single current list.
- **Jira transitions, labels, comments, worklogs:** none without an explicit per-ticket go.
