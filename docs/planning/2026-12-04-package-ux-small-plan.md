# Small UX package (shopping filters, discard guard, fast entry, mid-shop restock, Back on dialogs) Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Status: APPROVED by the owner on 2026-12-04 (~19:1x): all recommendations D-1 to D-13 and both new texts as proposed; execution subagent-driven.** Branch `pantryflow/package-ux-small`, worktree `C:/pf27`, from main `3e163d9` (PR #176 merged). No open PRs at 2026-12-04 19:00.

**Goal:** before the 0.1.3 AAB, the shopping list filters like the pantry, no edit is dropped without a question, quickly typed items never merge, the restock button no longer appears mid-shop, ticked rows hold still, and Android Back closes every dialog.

**Architecture:** screen-level changes in `app/(tabs)/shopping.tsx`, `app/add-item.tsx` and `app/shopping-item/[id].tsx`. One planner rule in `lib/pantry-shopping.ts` and one loop fix in `hooks/useShoppingItems.tsx`. The pantry's `FilterSheet` and its row pieces are shared by both tabs. No migration, no new dependency, no hosted change.

**Tech stack:** React Native 0.88 / Expo 58, `node:test` + React test renderer (`tests/*.test.cjs`), integration tests against local Supabase (`tests/integration/*.integration.ts`), Maestro on the API 35 emulator.

**Sources (all read 2026-12-04 evening, at the source):**
- **Tickets** (all Backlog subtasks of KAN-87): KAN-195 (UX-54), KAN-178 (UX-41; owner comment 10116), KAN-199 (SHOP-BULK-01), KAN-202 (UX-55), KAN-203 (UX-56), KAN-204 (UX-57); optional KAN-205 (UX-58). Not in this package: KAN-206–210 (UX-59–63, same report; text approvals later).
- **Evidence:** `docs/quality/2026-12-04-usability-rerun.md` (findings 1–4).
- **Owner order 2026-12-04:** this package comes before the 0.1.3 AAB ("I don't want an AAB where filters on the pantry work differently than on the shopping list"). The AAB still needs its own go.

---

## 1. Decisions for the owner

Each line has a recommendation. Approving the plan as a whole means "all recommendations".

| # | Ticket | Question | Recommendation | Alternative |
|---|---|---|---|---|
| D-1 | KAN-195 | A one-tap quick chip beside Filters, like the pantry's "Low or out"? | **No.** The shopping list has one filter (category), so there is nothing to pull out of the sheet. The row holds the Filters button and, when set, the active category chip | A chip per most-used category (brings back the row the change removes) |
| D-2 | KAN-195 | Shared component? | **Yes.** `FilterSheet` gets a `testIDPrefix` and a `title`; the Filters button and the active-filter chip move from the pantry screen into `components/FilterControls.tsx`, used by both tabs. Both tabs then look and act the same by construction. The old `FilterChips` row has no other user and is deleted with its test | Copy the pantry code into the shopping screen |
| D-3 | KAN-195 | Sheet title | **New text** "Filter shopping list" / "Einkaufsliste filtern", parallel to "Filter pantry" / "Vorrat filtern" (§2) | Reuse "Filter by category" / "Nach Kategorie filtern" (no new text, but it repeats the sheet's "Category" heading) |
| D-4 | KAN-195 | "Clear all" in a sheet with only one filter | **Keep**, so both sheets have the same two buttons. It sets All | Hide it on shopping |
| D-5 | KAN-195 | When is the Filters button shown? | **As today's chip row:** only when the list has at least two categories. Behaviour stays the same: free adds under a filter get its category (D-G-3), and the bulk buttons hide while a category is set (KAN-179) | — |
| D-6 | KAN-203 | When may "Add low and out items" put a ticked entry back? | **Your rule:** only if the pantry item changed **after** the entry was ticked (`pantry.updated_at` later than `entry.completed_at`; both are server times). Details in §3 | Hide the button while open entries remain; or reserve its space |
| D-7 | KAN-203 | Rows moving under quick ticks | **A ticked row stays in place, shown ticked, until 1.5 s after the last tick, then all move to Completed together** (§3) | Leave the rows as they are and ask the human testers first (the report rates the cause in C as unclear) |
| D-8 | KAN-202 | Enter while the previous save is still running | **The field clears at once. A second Enter is held and sent when the first save succeeds** (one save at a time, same in both forms). If the first save fails, nothing more is sent and the error names the item | Ignore the second Enter (the text stays, the user presses Enter again); or send both saves in parallel (shopping only, so the two forms would differ) |
| D-9 | KAN-178 | Back while a save is running | **Asks, as Edit Item does** (`busy` counts as dirty). The save's own close and Remove never ask. The ticket's "a running save does not trigger the question" is read as "the save's own exit" | Never ask during a save (the save's answer may then be lost unseen) |
| D-10 | KAN-204 | Scope | **All 8 alerts that ignore Back today:** 5 on the shopping list, Remove on the shopping item, Delete on Edit Item, and the shared "Discard this item?" question (Back = Keep editing). Plus a guard test that fails on any new alert without `cancelable: true` | Shopping list only |
| D-11 | KAN-205 | Include the optional filters-combine text? | **Yes** (one text, ~10 min). It shows when two or more pantry filters are active and nothing matches. The search text is not counted, as the empty state already shows it | Leave it for the text batch with KAN-206/207 |
| D-12 | review | Final review model | **Opus.** KAN-199 changes the data layer (`hooks/useShoppingItems.tsx`), so the branch is not UI-only. Global rule: data-layer branches get an Opus final review | Sonnet for the branch plus a separate Opus pass on the KAN-199 diff only |
| D-13 | Jira | KAN-178 still carries the label `post-beta` | **Remove it** (preview, then apply with your go). It is now in the pre-AAB package | Keep it |

## 2. Texts (EN/DE)

**New keys** (need approval):

| Key | Used by | EN | DE |
|---|---|---|---|
| `shopping_filter_title` | D-3, sheet title on shopping | Filter shopping list | Einkaufsliste filtern |
| `pantry_filter_no_match_all` | D-11, pantry empty result with ≥2 filters | No items match all selected filters | Keine Artikel passen zu allen gewählten Filtern |

**Removed key:** `shopping_filter_label` ("Filter by category" / "Nach Kategorie filtern"). It only labels the chip row that goes away.

**Reused unchanged:** `filter_open`, `filter_open_a11y`, `filter_remove_a11y`, `filter_clear_all`, `filter_all`, `item_category`, `cat_*`, `common_done`, `common_cancel`, `item_discard_title`, `item_discard_message`, `item_discard_confirm`, `item_keep_editing`, all shopping result and confirmation texts.

**Wording note, no change proposed:** the shopping item screen will ask "Discard this item?" for an edit, as Edit Item already does. If that reads like deleting the item, it is one shared text change for both screens later.

## 3. KAN-203 in detail

**Today:** `planRestock` treats a completed entry of a Low/Out pantry item as "put back". During a shop, ticking Milk (Low) therefore makes the button appear at once, offering Milk back. The button then pushes the list down one row (G screen-021).

**Rule (D-6):** in the bulk plan (`planRestock`, which feeds the button and its dialog), a completed entry is put back only if its pantry item changed after the tick: `pantry.updated_at > entry.completed_at`.
- Both values are set by the database (`now()` in the triggers of migrations 00002 and 00004), so phone clocks play no part.
- If the rule says no, the item is left out of the plan entirely: not added, not reactivated, not listed as "Already on the list". It is bought and waiting for "Mark bought items as In Stock".

**What still works:**
- **Week 2:** after a tick, "Mark bought items as In Stock" (a pantry write after the tick) and later Low or Out in the pantry make the button offer the entry again.
- **Forgot to mark In Stock:** "Put all back on the list" and the cart on the pantry row put the entry back as today. The cart is an explicit request, so `planSingleRestock` (cart and status prompt) keeps today's rule.
- **Pantry status changes during the shop:** they count as changes, so the button offers the entry. That is intended: the user said the item is low again.

**Known over-approximation:** `updated_at` also moves on a rename or a category or location edit. Such an edit after the tick lets the button offer the entry, which is today's behaviour. A status-only timestamp would need a migration, and migration numbering is held for I-b (00007). Not proposed.

**Rows (D-7):** the screen keeps a set of entries it is "settling".
- An entry joins the set when the user ticks it in the open section. It stays in its open position, already shown ticked (check icon, struck-through name).
- 1.5 s after the last tick has settled, with none still pending, the set empties and those rows move to Completed together.
- The set also empties at once when a bulk action starts, the category filter changes, or the tab loses focus.
- A failed tick leaves the row open and unticked, as today. Unticking a completed row moves it up at once, as today.

## Global constraints

- **Texts:** only the two new keys in §2, after approval, EN and DE together, with i18n pins. No other new text.
- **No migration**, no hosted change, no new dependency, no change to `filterPantryItems`.
- **Gate:** `npm run test:fast` exit 0 before every commit and push. If low RAM crashes it, rerun with `--test-concurrency=2`. Check the pass and cancelled counts, not only the exit code. Stage explicit paths only.
- **Implementers** never run the emulator or Maestro. The controller runs **one** full local Maestro regression at the end at 1080x1920.
- **One PR, one Android run.** Before any rerun, check the coupling with `android-relevance --since`.
- **Models:** implementers and task reviews on `sonnet`; `haiku` for scoped fix re-reviews; final review per D-12.
- **Pantry testIDs stay** (`pantry-filter-*`); new shopping IDs use the prefix `shopping-filter`.
- **Touch targets** at least 48 dp; no `maxFontSizeMultiplier`.
- **No AAB build.** The package stops at a merged PR; the AAB needs its own go.

## Review Focus

1. **Timestamps with different fraction lengths:** PostgREST returns `…:00.5+00:00` next to `…:00.123456+00:00`, sometimes no fraction at all. `serverTimeAfter` must order them by microsecond and must not rely on `Date.parse` precision (Hermes may truncate to milliseconds). Pinned in Task 5.
2. **Double tap on Add with an empty field during a save** (KAN-202): it must not show "Name is required." and must not queue an empty save. Pinned in Task 4.
3. **Leaving the shopping tab while rows are settling:** they must not stay in the open section on return, and the timer must not fire after unmount. Pinned in Task 5.
4. **Back on the shopping item screen while the discard question is open:** with D-10 Back closes the question as Keep editing. A second Back must ask again, not leave silently. Pinned in Task 2.
5. **A household change during "Put all back on the list"** (KAN-199): no write may start for an entry after the scope ended, and the screen must show no result for the old household. Pinned in Task 3.

---

## Estimates (metrics pilot; recorded 2026-12-04T19:02+01:00 before any work; agent runtime, usage-limit waits excluded; calibrated on H2-followup task times of 5–18 min)

| Task | Scope | Estimate |
|---|---|---|
| 1 | KAN-204 Back on dialogs + guard test | ~10 min |
| 2 | KAN-178 discard guard | ~10 min |
| 3 | KAN-199 bulk reopen | ~10 min |
| 4 | KAN-202 fast entry, both forms | ~20 min |
| 5 | KAN-203 planner rule, settling rows, tests, Maestro change | ~30 min |
| 6 | KAN-195 shared filter controls, shopping sheet, Maestro change, font 2.0 | ~30 min |
| 7 | KAN-205 (if D-11) | ~10 min |
| package | final review, fix wave, APK build, one Maestro regression run, PR, CI | ~80 min |
| **total** | | **~3 h 20** (range 2½–4½ h) |

**Measurement:** times come from `date`, git and file mtimes, never typed by hand. Subagent runtimes come from their notifications. After the merge: one CSV row per ticket and one for `package-ux-small` in `docs/metrics/ticket-effort.csv`, with the owner's minutes.

## Tasks

Tasks run in this order; 1, 4, 5 and 6 all touch `shopping.tsx`, so they are sequential.

### Task 1: Back closes every dialog (KAN-204)

**Files:**
- Modify: `pantry-flow/app/(tabs)/shopping.tsx` (`confirmClear`, `runRestock` result, `askRestock`, `runMark` result, `askMark`)
- Modify: `pantry-flow/app/shopping-item/[id].tsx` (`onRemove`)
- Modify: `pantry-flow/app/edit-item/[id].tsx` (`onDelete`)
- Modify: `pantry-flow/hooks/useDiscardGuard.ts`
- Create: `pantry-flow/tests/alert-cancelable.test.cjs`
- Test: `pantry-flow/tests/shopping-screen.test.cjs`, `tests/edit-item-discard.test.cjs`

**Interfaces:** none new. Each listed `Alert.alert` gets `{ cancelable: true }`; a confirmation's `onDismiss` does what its Cancel does, and a result dialog's `onDismiss` does what Done does.

- [ ] **Step 1: Write the failing tests**
  - `alert-cancelable.test.cjs`: `every Alert.alert call in app/, components/, hooks/ passes cancelable: true`. It scans the source of each `Alert.alert(` call to its closing parenthesis and lists the file and line of any call without `cancelable: true`.
  - `shopping-screen.test.cjs`: `clear, restock and mark dialogs are cancelable and dismissing them writes nothing`. Capture the `Alert.alert` options, assert `cancelable === true`, call `onDismiss`, and assert no provider write.
  - `edit-item-discard.test.cjs`: `Back on the discard question keeps editing; a later Back asks again`. `onDismiss`, then a second `beforeRemove` shows the alert again.
- [ ] **Step 2: Run them:** `node --test tests/alert-cancelable.test.cjs tests/shopping-screen.test.cjs tests/edit-item-discard.test.cjs` → FAIL (8 calls listed).
- [ ] **Step 3: Add `cancelable: true`** at the 8 sites; `useDiscardGuard` keeps its `onDismiss: stay`.
- [ ] **Step 4: Run them again** → PASS; then `npm run test:fast` exit 0.
- [ ] **Step 5: Commit** `fix(dialogs): Android Back closes every confirmation and result (KAN-204)`.

### Task 2: Discard guard on the shopping item screen (KAN-178)

**Files:**
- Modify: `pantry-flow/app/shopping-item/[id].tsx`
- Test: `pantry-flow/tests/shopping-edit.test.cjs`

**Interfaces:** consumes `useDiscardGuard(dirty: boolean): () => boolean` (unchanged).

- [ ] **Step 1: Write the failing tests** in `shopping-edit.test.cjs`:
  - `Back with a changed name, note or category asks Discard this item?` (one case per field);
  - `a clean form leaves without asking`;
  - `Keep editing, then a new edit, asks again` (KAN-170 rule);
  - `Discard leaves once`;
  - `Back during a pending save asks` (D-9);
  - `a successful save closes without asking`;
  - `Remove closes without asking`.
- [ ] **Step 2: Run:** `node --test tests/shopping-edit.test.cjs` → FAIL.
- [ ] **Step 3: Implement**, mirroring `app/edit-item/[id].tsx:84-87,130-134,151`:
  - `dirty = !!item && hydrated && !removing.current && (busy || name !== item.name || note !== (item.note ?? '') || category !== item.category)`;
  - `leaveWithoutAsking = useDiscardGuard(dirty)`;
  - the save's success calls `if (!leaveWithoutAsking()) router.back()`;
  - Remove's success calls `leaveWithoutAsking(); router.back()`.
- [ ] **Step 4: Run** → PASS; `npm run test:fast` exit 0.
- [ ] **Step 5: Commit** `fix(shopping): ask before discarding edits on the shopping item screen (KAN-178)`.

### Task 3: Bulk reopen stops after a scope change; an unclear outcome wins (KAN-199)

**Files:**
- Modify: `pantry-flow/hooks/useShoppingItems.tsx` (`reopenCompleted`; move the `epoch`/`scopeCheck` block above it)
- Test: `pantry-flow/tests/shopping-state.test.cjs`

**Interfaces:** `reopenCompleted(): Promise<void>` unchanged.

- [ ] **Step 1: Write the failing tests:**
  - `reopenCompleted starts no write after the scope ends`. Hold the first `setShoppingItemChecked`, change the household (or unmount the provider), release it, and assert exactly one write call.
  - `a rejection then a lost response throws the unconfirmed-write error`. The first entry gets a coded rejection, the second an uncoded failure; the thrown key is `err_change_unconfirmed`.
- [ ] **Step 2: Run:** `node --test tests/shopping-state.test.cjs` → FAIL.
- [ ] **Step 3: Implement:**
  - capture `const current = scopeCheck()` at the start and `break` before any write once `!current()`;
  - keep the first failure, but if any entry's failure was uncoded, throw `unconfirmedWrite(thatError)`.
- [ ] **Step 4: Run** → PASS; `npm run test:fast` exit 0.
- [ ] **Step 5: Record the other bulk paths** in the commit body:
  - `clearCompleted` is one request, so it has no loop;
  - `runRestock` and `runMark` write through `addItem`/`reopenItem`/`setItemStatus`, whose `beginMutation` checks `isCurrent(scope)` before every write.
  - No change there.
- [ ] **Step 6: Commit** `fix(shopping): bulk reopen stops after an account change; unclear outcome wins (KAN-199)`.

### Task 4: Fast entry never merges names (KAN-202)

**Files:**
- Modify: `pantry-flow/app/(tabs)/shopping.tsx` (`submit`)
- Modify: `pantry-flow/app/add-item.tsx` (`onSave`, `dirty`)
- Test: `pantry-flow/tests/shopping-screen.test.cjs`, `pantry-flow/tests/add-item-entry.test.cjs`

**Interfaces:** none new. Both forms follow one rule (D-8):
- **Submit** clears the field at once and remembers `submitted`.
- **Enter during a save** sets `queued`; it never starts a second save.
- **On success,** if `queued` and the field holds non-blank text, submit that text.
- **On failure,** `queued` is dropped. If the field is empty, `submitted` goes back into it and the error is the plain message. Otherwise the error is `${trimmed}: ${message}` (today's pattern).
- **A blank submit while a save runs** does nothing: no error, no queue.

- [ ] **Step 1: Write the failing tests** (both files, same names):
  - `submit clears the field before the save answers`;
  - `typing and Enter during a pending save sends the second name after the first succeeds, never "breadeggs"`;
  - `a failed save with an empty field puts the name back`;
  - `a failed save after the user typed on keeps the new text and names the failed item`;
  - `a blank Enter during a pending save shows no error and sends nothing`;
  - add-item only: `Back during a pending save still asks` (`dirty` includes `busy`, since the name has left the field).
- [ ] **Step 2: Run:** `node --test tests/shopping-screen.test.cjs tests/add-item-entry.test.cjs` → FAIL.
- [ ] **Step 3: Implement** the rule in both forms. Shopping keeps the D-G-3 category taken at submit time; Add Item keeps the category and location taken at submit time and its "Added: …" line.
- [ ] **Step 4: Run** → PASS; `npm run test:fast` exit 0.
- [ ] **Step 5: Commit** `fix(entry): clear the name on submit so fast entry never merges names (KAN-202)`.

### Task 5: No mid-shop restock offer; ticked rows hold still (KAN-203)

**Files:**
- Modify: `pantry-flow/lib/pantry-shopping.ts`
- Modify: `pantry-flow/lib/shopping-data.ts` (`splitShoppingItems`)
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`
- Modify: `pantry-flow/.maestro/slice-2-shopping.yaml` (restock block, today at lines ~372-410)
- Test: `pantry-flow/tests/pantry-shopping.test.cjs`, `tests/shopping-data.test.cjs`, `tests/shopping-screen.test.cjs`, `tests/integration/restock.integration.ts`

**Interfaces:**
- Produces `serverTimeAfter(a: string, b: string): boolean`, true if `a` is strictly later; it compares to the microsecond. Exported from `lib/pantry-shopping.ts`.
- Produces `waitsForInStock(item: PantryItem, entry: ShoppingItem): boolean`: `entry.is_checked && entry.completed_at !== null && !serverTimeAfter(item.updated_at, entry.completed_at)`.
- `planRestock` drops an item whose plan is `reactivate` and `waitsForInStock`. `planSingleRestock` is unchanged.
- `splitShoppingItems(items, settling?: ReadonlySet<string>)`: a checked entry whose id is in `settling` is listed in `open`, in its list position.
- Screen constant `SETTLE_MS = 1500`.

- [ ] **Step 1: Write the failing unit tests:**
  - `serverTimeAfter orders different fraction lengths and missing fractions by microsecond`: `('…:00.5+00:00','…:00.45+00:00')` → true; `('…:00+00:00','…:00.000001+00:00')` → false; equal → false.
  - `planRestock leaves out a completed entry whose pantry item has not changed since the tick` (pantry `updated_at` 01-01, `completed_at` 01-02 → add, reactivate and skip are all empty).
  - `planRestock reactivates it once the pantry item changed after the tick` (pantry `updated_at` 01-03).
  - `planSingleRestock still reactivates without a later change` (cart path).
  - `splitShoppingItems keeps a settling checked entry in open at its position`.
  - In every existing `pantry-shopping.test.cjs` case where `planRestock` or `bulkActionPlans` expects a reactivation (today at least lines 24, 45, 53, 67; check 196 and 209), set the pantry `updated_at` after `completed_at`, so each still tests what its name says. The fixture default (`updated_at` 01-01, `completed_at` 01-02) would otherwise turn them into "waits for In Stock".
- [ ] **Step 2: Write the failing screen tests** with mocked timers:
  - `a ticked row stays in Open, ticked, until 1.5 s after the last tick`;
  - `a second tick within 1.5 s restarts the wait; both move together`;
  - `a bulk action, a filter change and a blur move settling rows at once`;
  - `a failed tick leaves the row open and unticked`;
  - `unmount clears the timer`;
  - `ticking a Low item shows no Add low and out button`.
- [ ] **Step 3: Write the failing integration test** in `restock.integration.ts`: `a ticked entry is offered again only after a pantry status write`, using real server timestamps. Change `restock adds a low item…` to write Eggs' status after the tick.
- [ ] **Step 4: Run:** `node --test tests/pantry-shopping.test.cjs tests/shopping-data.test.cjs tests/shopping-screen.test.cjs` → FAIL. Run the integration test with the local stack → FAIL.
- [ ] **Step 5: Implement** `serverTimeAfter` by parsing date-time and fraction separately, the fraction padded to 6 digits; `waitsForInStock`; the `planRestock` filter; the `splitShoppingItems` parameter; and the screen's settling set and timer.
- [ ] **Step 6: Run** → PASS; `npm run test:fast` exit 0; the integration file green.
- [ ] **Step 7: Rewrite the Maestro restock block** so it asserts, in order:
  1. tick Milk (Low) → `shopping-add-from-pantry` not visible once Milk is under Completed;
  2. Mark In Stock as today;
  3. Pantry: set Milk to Low and decline "Add to shopping list?";
  4. Shopping: the button offers Milk → "Back on the list: 1\nMilk".
  - The KAN-151 cart steps that follow keep their meaning; reorder them so Milk is completed before the cart tap.
  - In every flow, a tick followed by an immediate `assertVisible … below: shopping-section-completed` becomes `extendedWaitUntil` (the row now moves after 1.5 s). Find them with `grep -n -A6 "shopping-toggle" .maestro/*.yaml`.
  - The controller runs the flows (Task 8), not the implementer.
- [ ] **Step 8: Commit** `fix(shopping): no restock offer for just-bought items; ticked rows settle before moving (KAN-203)`.

### Task 6: Shopping filters behind a Filters button, like the pantry (KAN-195)

**Files:**
- Create: `pantry-flow/components/FilterControls.tsx`
- Modify: `pantry-flow/components/FilterSheet.tsx`
- Modify: `pantry-flow/app/(tabs)/index.tsx` (uses `FilterControls`; no behaviour change)
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`
- Delete: `pantry-flow/components/FilterChips.tsx`, `pantry-flow/tests/filter-chips.test.cjs`
- Modify: `pantry-flow/lib/i18n/en.ts`, `de.ts` (add `shopping_filter_title`, remove `shopping_filter_label`)
- Modify: `pantry-flow/.maestro/slice-3-categories.yaml` (step 2), `.maestro/large-font.yaml`
- Test: `pantry-flow/tests/filter-sheet.test.cjs`, `tests/shopping-screen.test.cjs`, `tests/pantry-search-screen.test.cjs`, `tests/i18n.test.cjs`

**Interfaces:**
- `FilterSheet` props gain `title: string` and `testIDPrefix?: string` (default `'pantry-filter'`). `showNotOnList` false hides the list section, as today.
- `FilterButton({ count, onPress, testIDPrefix, ref })` renders the options icon, `filter_open`, and the count badge (a11y `filter_open_a11y`).
- `ActiveFilterChip({ label, onRemove, testID })` renders a selected chip with a close icon (a11y `filter_remove_a11y`).
- Shopping testIDs: `shopping-filter-open`, `shopping-filter-open-count`, `shopping-filter-active-category`, `shopping-filter-sheet`, `shopping-filter-<key>`, `shopping-filter-done`, `shopping-filter-clear-all`.

- [ ] **Step 1: Write the failing tests:**
  - `shopping shows Filters only with two or more categories`;
  - `picking a category keeps the sheet open, Done closes it, the chip shows the category and its × sets All`;
  - `Back (onRequestClose) and the scrim close the sheet`;
  - `the count badge shows 1 while a category is set`;
  - `bulk buttons hide while a category is set` (KAN-179 kept);
  - `a free add under a category gets that category` (D-G-3 kept);
  - `the sheet closes when the list falls below two categories`;
  - `pantry filter row renders the same testIDs as before` (regression);
  - i18n pins for `shopping_filter_title` (EN "Filter shopping list", DE "Einkaufsliste filtern") and for the absence of `shopping_filter_label`.
- [ ] **Step 2: Run** the four test files → FAIL.
- [ ] **Step 3: Implement.**
  - Extract `FilterButton` and `ActiveFilterChip` from `index.tsx:278-307`, with the chip styles from `index.tsx:432-440`, into `FilterControls.tsx`.
  - Parametrize `FilterSheet`.
  - On shopping, replace the `FilterChips` block (`shopping.tsx:435-444`) with a row holding the button and the active chip, plus the sheet (`categories = presentCategories` when `showFilter`, `showNotOnList = false`; Clear all sets All).
  - The count announcement effect stays.
- [ ] **Step 4: Run** → PASS; `npm run test:fast` exit 0.
- [ ] **Step 5: Update the Maestro flows:**
  - `slice-3-categories.yaml` step 2: open `shopping-filter-open`, tap `shopping-filter-bakery`, tap `shopping-filter-done`, assert `shopping-filter-active-category`; "All" becomes a tap on the chip's ×.
  - `large-font.yaml`: seed two shopping entries in two categories, then assert at font 2.0 that `shopping-filter-open` is visible, the sheet opens, and `shopping-filter-done` is visible.
- [ ] **Step 6: Commit** `feat(shopping): Filters button and sheet like the pantry (KAN-195)`.

### Task 7 (if D-11): Say that pantry filters combine (KAN-205)

**Files:**
- Modify: `pantry-flow/app/(tabs)/index.tsx` (no-match block, `:321-330`)
- Modify: `pantry-flow/lib/i18n/en.ts`, `de.ts`
- Test: `pantry-flow/tests/pantry-search-screen.test.cjs`, `tests/i18n.test.cjs`

- [ ] **Step 1: Write the failing tests:**
  - `two active filters and no match show No items match all selected filters`;
  - `one filter and no match keep No matching items`;
  - `search text does not count as a filter`;
  - i18n pins (EN/DE per §2).
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** `activeFilterCount = (restock ? 1 : 0) + (notOnListActive ? 1 : 0) + (activeCategory !== 'all' ? 1 : 0)`. The title is `pantry_filter_no_match_all` when the count is 2 or more; the query line and "Show all" stay.
- [ ] **Step 4: Run** → PASS; `npm run test:fast` exit 0.
- [ ] **Step 5: Commit** `feat(pantry): say that filters combine when nothing matches (KAN-205)`.

### Task 8: Package close (controller)

- [ ] Final whole-branch review per D-12; fix wave; scoped `haiku` re-review of the fix diff.
- [ ] Build the test APK. Run **one** full local Maestro regression at 1080x1920 with animations off; record flow count and result.
- [ ] `npm run test:fast` exit 0 on the final head; push once; open **one** PR to `main` (body: tickets with subjects, decisions D-1…D-13, test counts, Maestro result, un-run gates marked skipped).
- [ ] Jira (each with preview, then `--apply` only with your go):
  - D-13 label change;
  - one completion comment per ticket after the PR is green;
  - Fertig per ticket only with your go after the merge.
- [ ] After the merge: CSV rows; remove worktree `C:/pf27` (plain `git worktree remove`, no `--force`).

## Out of scope

- **Later, with text approval:** KAN-206 (load error retry), KAN-207 (email carried), KAN-208 (120-character cut; "Name is required." after an extra tap once the save has finished), KAN-209 (keyboard over the tab bar), KAN-210 ("Produce" label).
- **After the AAB:** retake store screenshot 04 (shopping, EN and DE), from the AAB build.
- **No AAB build, upload or rollout.** Each needs its own go.
