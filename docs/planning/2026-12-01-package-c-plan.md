# Package C (everyday use: refresh and clear completed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Owner decisions 2026-12-01 after the usability pilot (revised the same day)** (`docs/quality/2026-12-01-usability-pilot.md`):
- **KAN-136 has three actions:**
  - put one back (as today, by un-ticking);
  - put all back on the list;
  - clear completed, only by a deliberate action with confirmation.
- **KAN-136 rules:** ticked entries never reappear automatically; reactivation creates no duplicates; removal is never the default when finishing a trip.
- **Version 1 reactivates the existing entries:** it isn't a shopping history or a template function. The record says so explicitly.
- **Not in this package:** ranks 1 and 2 and the draft protection (KAN-146, KAN-145, KAN-147) go into a **separate small UX package after C**. Product autocomplete is deferred.

**Goal:**
- the Pantry and Shopping lists refresh on pull, on tab focus and on return to the app (KAN-135);
- the shopping list gets a "Clear completed" button with a confirmation (KAN-136, owner decision 2026-12-01: button, not auto-hide).

**Architecture:**
- **Branch:** `pantryflow/package-c` from main after package B is merged, one commit per task, one PR.
- **Refresh:** lives in the shared read side, `hooks/household-list.ts`, so both providers get it once.
- **Clear completed:** one household-scoped bulk delete in `lib/shopping-data.ts`, wired through the Shopping provider's existing write-guard pattern.
- **No AAB build:** the build, the version bump and the upload each need the owner's explicit go.

**Tech Stack:** Expo SDK 58 / React Native 0.88, expo-router (`useFocusEffect`), React Native `AppState` and `RefreshControl`, supabase-js (PostgREST), Node `node:test` provider and screen tests (`tests/helpers.cjs` `load()`), local-stack integration tests (`tests/integration/*.integration.ts`, CI `database` job), Maestro (CI Android job).

**Spec:**
- **KAN-135 (UX-12, M-02):** "RefreshControl on both lists; a throttled re-read on AppState 'active' and on tab focus, guarded against overlapping reads. Required regression test: provider test: foreground and refresh each trigger exactly one guarded read, and a second trigger during a read does not start another. Maestro: pull-to-refresh shows a change made outside the app."
- **KAN-136 (UX-13, M-03):** "a 'Clear completed' action with confirmation … scoped to the household. Required regression test: database/API test that the bulk delete removes only completed rows of the caller's household (RLS); screen test for the confirmation and the result."

## Global Constraints

- **Working directory:** `C:/pf9`, branch `pantryflow/package-c`; app root `pantry-flow/`.
- **Gate before every commit:** `npm run test:fast` in `pantry-flow/`, exit 0, non-zero counts.
- **Test independence:** each test has its own fixture.
- **No suppressions or skipped tests.**
- **No hosted operation, Jira write, push or AAB/APK build.** Starting the local Supabase stack for `npm run test:integration` is allowed; stop it afterwards.
- **Throttle:** the focus and foreground triggers skip the read if the last *successful* read for the current scope finished less than **30 s** ago. Pull-to-refresh always reads (the user asked), unless a read is already running.
- **Writes:** every refresh trigger is skipped while a read is running (single flight) or while a write is pending (`pendingItems` not empty). Writes keep their own reconcile path.
- **A pull or a refresh never blanks the list:** while it runs, the rows stay visible and `RefreshControl` shows `refreshing`. It doesn't set the full-screen `loading`.
- **A failed refresh keeps the rows** and shows the existing load message (`err_load_items` for Pantry, `err_load_shopping` for Shopping) as an `InlineError` above the list. The full-screen error with Try again stays only for a first load with no rows.
- **Texts for KAN-136** (EN / DE). **Approved by the owner on 2026-12-01:**
  - `shopping_clear_completed`: "Clear completed" / "Erledigte löschen"
  - `shopping_clear_completed_title`: "Clear completed items?" / "Erledigte Einträge löschen?"
  - `shopping_clear_completed_message`: "This removes all completed items from your shopping list." / "Alle erledigten Einträge werden von deiner Einkaufsliste entfernt."
  - `shopping_clear_completed_confirm`: "Clear" / "Löschen"
  - `err_shopping_clear_completed`: "Completed items could not be removed. Try again." / "Erledigte Einträge konnten nicht entfernt werden. Versuch es erneut."
  - The cancel button uses the existing `common_cancel`.
- **Texts for KAN-136 "put all back"** (EN / DE). **Approved by the owner on 2026-12-01:**
  - `shopping_reopen_completed`: "Put all back on the list" / "Alle wieder auf die Liste"
  - `err_shopping_reopen_completed`: "Some items could not be put back. Check your shopping list." / "Einige Einträge konnten nicht zurückgelegt werden. Prüfe deine Einkaufsliste."
  - The texts for "add from pantry" (KAN-146) are approved too, but belong to the separate UX package.
- **Accessibility:** the button is at least 48 dp high with `accessibilityRole="button"`. `RefreshControl` keeps its native accessibility. Nothing important is announced only through the refresh.
- **testIDs:** `pantry-list` and `shopping-list` (on the lists, if not present), `shopping-clear-completed`.
- **Coverage matrix:** one row per new test ID; check cell counts.

## Review Focus

1. **A refresh landing while the user edits or changes a status.** Expected: no lost or reverted change. Writes block the refresh trigger, and an older read never overwrites a newer write. Task 1 tests it.
2. **Switching tabs back and forth quickly.** Expected: no burst of reads (the 30 s throttle), and the list stays usable. Task 1 tests it.
3. **Offline pull-to-refresh.** Expected: the rows stay, a short error shows, and nothing crashes. It ends after the data timeout (KAN-127, 20 s). Task 1 tests it.
4. **"Clear completed" with an unclear outcome** (timeout or lost answer). Expected: no completed item is shown as deleted unless it was, and the list re-reads, as the existing write-outcome rules do (KAN-127). Task 2 tests it.
5. **Another household's completed items.** Expected: never touched. The RLS integration test in Task 2 covers it.

---

### Task 1: Refresh on pull, tab focus and return to the app (KAN-135)

**Files:**
- Modify: `pantry-flow/hooks/household-list.ts`. Add `refresh(reason: 'pull' | 'focus' | 'foreground'): Promise<void>` to the returned `view`, and a `refreshing: boolean` state.
  - It applies the throttle, single-flight and pending-write rules from Global Constraints.
  - It uses the same generation and scope guards as `fetchItems`.
  - It doesn't set `loading`.
  - On failure it keeps the items and sets `refreshError`; the next success clears it.
  - An `AppState` `'active'` listener in the hook calls `refresh('foreground')`, and is removed on unmount.
- Modify: `pantry-flow/app/(tabs)/index.tsx` and `app/(tabs)/shopping.tsx`:
  - `refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refresh('pull')} />}` on the FlatList and the SectionList;
  - `useFocusEffect` calls `refresh('focus')`. The Pantry screen already has a `useFocusEffect` at line 53; extend it, don't add a second one;
  - an `InlineError` for `refreshError`.
- Tests: the provider and contract tests (`tests/list-provider-contract.cjs`, `tests/pantry-state.test.cjs`, `tests/shopping-state.test.cjs`), screen tests for the RefreshControl wiring, and a Maestro step (below).

**Interfaces:** Produces `view.refresh(reason)`, `view.refreshing`, `view.refreshError`, which Task 2's screen uses unchanged.

- [ ] **Step 1: Failing provider tests,** run against both providers through the shared contract where possible:
  - `refresh('pull')` starts exactly one read; a second `refresh` during that read starts none;
  - `refresh('focus')` and `refresh('foreground')` within 30 s of a successful read start none, and after 30 s start one (use an injected clock or the fixture's time control; no real sleeps);
  - no refresh starts while a write is pending;
  - a failed refresh keeps the previous items and sets `refreshError`, while `loading` stays false;
  - an AppState `'active'` event triggers `refresh('foreground')`, and unmount removes the listener;
  - a refresh result that started under another household is dropped (scope guard).
- [ ] **Step 2: Run:** FAIL.
- [ ] **Step 3: Implement** the hook changes and the two screens.
- [ ] **Step 4: Screen tests:** each list passes a `RefreshControl` whose `onRefresh` calls `refresh('pull')`, and `refreshError` renders the InlineError with the right key.
- [ ] **Step 5: Maestro,** in one existing flow (choose the one with the least setup, e.g. `slice-2-shopping.yaml` or `slice-1-1.yaml`):
  - change a row outside the app with a `runScript` helper modelled on `.maestro/helpers/*.js` (they talk to the local stack the e2e fixtures use);
  - pull to refresh (`swipe` down on `pantry-list` or `shopping-list`);
  - assert that the change is visible.
  - If the helpers can't write rows, stop and report (NEEDS_CONTEXT).
- [ ] **Step 6: Gate**, matrix row `UX-12`. Commit `feat: refresh lists on pull, tab focus and return to the app (KAN-135)`.

### Task 2: Clear completed and put all back on the list (KAN-136)

**Texts:** approved by the owner on 2026-12-01 (Global Constraints).

**Files:**
- Modify: `pantry-flow/lib/shopping-data.ts`. Add `deleteCompletedShoppingItems(client: SupabaseClient, householdId: string): Promise<string[]>`, which returns the deleted ids:
  - `client.from(TABLE).delete().eq('household_id', householdId).eq('is_checked', true).select('id')`;
  - it throws on error, as `deleteShoppingItem` does.
- Modify: `pantry-flow/hooks/useShoppingItems.tsx`. Add `clearCompleted(): Promise<void>`:
  - it follows `deleteItem`'s guard pattern: mark the completed ids pending, apply the result (`prev.filter(it => !deleted.includes(it.id))`), and re-read on an unclear outcome (`isUncodedFailure`);
  - it throws `outcomeOf(error)`.
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`:
  - in the Completed section header, when there are completed items, a "Clear completed" button (`shopping-clear-completed`, secondary or danger style, at least 48 dp);
  - pressing it asks with `Alert` (title, message, `common_cancel`, confirm). On confirm it calls `clearCompleted()`. On failure it shows `err_shopping_clear_completed`, or the unconfirmed-write message for an unclear outcome, matching the single-item delete;
  - while it runs, the button is disabled.
- **Put all back on the list** (owner decision: both actions), in the same Completed section header next to "Clear completed":
  - a button `shopping_reopen_completed` (`shopping-reopen-completed`) with no confirmation, because the action is reversible;
  - it reopens completed entries through the existing `reopenItem`, one after another;
  - it **skips** an entry when an open entry with the same normalized name (`normalizedName`, as in `assertUniqueOpenName`) or the same pantry link already exists. It reopens at most one completed entry per normalized name, because the database's unique open-name index would refuse a second;
  - on any failure it shows `err_shopping_reopen_completed`, and an unclear outcome re-reads as `reopenItem` already does;
  - pure helper `reopenCandidates(items: ShoppingItem[]): ShoppingItem[]` in `lib/shopping-data.ts`.
- Modify: `lib/i18n/en.ts`, `de.ts`, with the approved texts.
- Document (owner decision): in the coverage-matrix row `UX-13` and in a short note in `docs/planning/slice-2-implementation-plan.md` next to decision D2 (which excluded a bulk clear), state that version 1 **reactivates the existing entries** and is **not** a shopping history or a template function; ticked entries never reappear automatically; clearing is never the default when a trip ends.
- Tests:
  - unit: `reopenCandidates` skips names already open (case and spaces), skips duplicates among completed entries (keeps one), and skips pantry links already open;
  - screen: the "Put all back" button reopens the candidates, and a failure shows the error;
  - unit: `deleteCompletedShoppingItems` filters by household and `is_checked`, and returns the ids;
  - provider: optimistic removal, an unclear outcome re-reads, a failure keeps the rows;
  - screen: the button shows only with completed items; cancel deletes nothing; confirm calls `clearCompleted`; a failure shows the error;
  - **integration** (`tests/integration/shopping-data.integration.ts`, local stack): with two households, A's completed rows are deleted, while A's open rows and all of B's rows (completed and open) stay. Under RLS, as A's ordinary client.

- [ ] **Step 1: Failing unit, provider, screen and integration tests** as listed. Run them; FAIL. Integration: start the local stack (`npm run db:start` in `pantry-flow/`), run `npm run test:integration`, stop it afterwards (`npx supabase stop`). If the stack doesn't start, say so; the CI `database` job runs it.
- [ ] **Step 2: Implement** the data function, the provider action, the screen and the strings.
- [ ] **Step 3: Run:** PASS. Gate. Matrix row `UX-13`. Commit `feat: clear completed shopping items with confirmation (KAN-136)`.

### Task 3: Show the support address in Settings (owner, 2026-12-01)

**Why:** if the mail app can't open, the user currently sees only `err_open_link` and has no way to reach support (Opus final review of package B, Minor 6). Owner decision: show the address.

**Files:**
- Modify: `pantry-flow/app/(tabs)/settings.tsx`. In the Help section, directly under the "Contact support" link row, add a `Text` with the address `contact@mwsoftworks.com`:
  - always visible;
  - `selectable`, so it can be copied;
  - `testID="settings-support-address"`;
  - in the app's secondary text style;
  - no new i18n key (the address is the same in both languages).
- Keep the `err_open_link` error behaviour unchanged.
- Read the address from one constant used by both the mailto URL and the text (e.g. `SUPPORT_EMAIL` in the Settings file or a small `lib/support.ts`), so they can't drift.
- Tests: the Settings screen test that the address text renders, is selectable, and equals the address in the mailto URL.

- [ ] **Step 1: Failing screen test.** Run: FAIL.
- [ ] **Step 2: Implement.** Run: PASS. Gate. Matrix: extend the `SETTINGS-HELP-01` row. Commit `feat: show the support address in Settings`.

### Task 4: Final whole-branch review and PR

- [ ] **Final review** of `origin/main..pantryflow/package-c` on **Opus** (owner rule: app code).
- [ ] **One PR** (the Android job runs because of the Maestro change). The body lists the phone pass to do after a build: pull-to-refresh on both tabs in EN and DE; return from the background after 30 s; clear completed with confirmation; offline pull.
- [ ] **Stop:** the merge, the build and the Jira closures (KAN-135, KAN-136) each need the owner's go.
