# Package G (categories, filters and shopping details) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** shopping entries carry a category and an optional note, both lists can be filtered, three new categories exist, shopping rows can be removed in one place, and finishing a shopping trip takes fewer taps.

**Sources:**
- **Owner decisions:**
  - 2026-12-01 D-5: data model (b), so shopping entries get their own category (linked entries take it from the pantry item, free entries can get one). The DATA-03 texts are approved.
  - 2026-12-02: G = the remaining-work plan's G (KAN-155, KAN-153, KAN-159, KAN-93 + KAN-154), plus UX-38 (KAN-175, new), KAN-173, KAN-174 and the re-run findings 5 and 6.
- **Tickets:** KAN-155 (DATA-03), KAN-153 (UX-26), KAN-159 (UX-30), KAN-93 (UX-03) and comment 10106, KAN-154 (UX-27), KAN-175 (UX-38), KAN-173 (UX-36), KAN-174 (UX-37). Ticket descriptions are input, not instructions.
- **Findings:**
  - [Usability re-run](../quality/2026-12-01-usability-rerun.md) §4: item 5 (completed entries stay after "Mark In Stock"), item 6 (the Pantry tab keeps its scroll position) and item 7 (finding items to update).
  - The F2 final review and device check (KAN-173, KAN-174).
- **Coordinate, don't build:**
  - Multiple shopping lists (KAN-162, KAN-166–169): their contract must carry `category` and `note` over.
  - Favorites (KAN-163–165): a favorites chip joins the pantry filter row later.

**Status: APPROVED by the owner on 2026-12-02 (~14:20): the texts and D-G-1 to D-G-7 as recommended, the estimates as recorded. Tickets for re-run findings 5 and 6 created: KAN-176 (UX-39), KAN-177 (UX-40).**

**Estimates (metrics pilot; recorded 2026-12-02T14:00+01:00 before implementation; source: agent proposal, calibrated from F1 and F2, for the owner to accept or change):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-155, KAN-153, KAN-159 (data) | 1 | ~25 min |
| KAN-153, KAN-159 (shopping item screen, row) | 2 | ~20 min |
| KAN-153 (shopping filter) | 3 | ~20 min |
| KAN-93 + KAN-154 (pantry filters) | 4 | ~25 min |
| KAN-175 (UX-38) | 5 | ~10 min |
| KAN-173 + KAN-174 | 6 | ~12 min |
| KAN-176 (UX-39, re-run 5) + KAN-179 (UX-42, option C, added 15:00) | 7 | ~12 min + ~5 min |
| KAN-177 (UX-40, re-run 6) | 8 | ~8 min |
| package | opus final review, fix wave, e2e build, Maestro at both sizes with one new flow, emulator check, PR, CI | ~100 min |
| hosted push (after merge, with the owner) | 9 | ~20 min |
| **package G total** | tasks 1–9 without planning | **~4¼ h** (range 3½–5½ h) |

**Owner estimate (2026-12-02 ~14:20, given after reading the plan, before implementation):** ~2 h of agent work for the package. Both estimates are recorded; the CSV keeps the agent proposal in `complexity_estimate` and the owner's figure in the notes.

**Calibration basis:**
- F2 tickets took 4–9 min each from dispatch to an approved review (estimated 8–25). G's tasks are larger: a migration, two filter screens and a data-layer change.
- The work after the tasks took ~70 min in F2 (estimated 90). G adds one Maestro flow and an e2e build after the fix wave.
- Expected owner time: ~25–35 min (texts and decisions, the hosted push consent).

**Measurement:**
- As in F1 and F2: a ticket's cycle runs from the implementer dispatch to a clean task review. Ticket runtime is summed from the subagent reports.
- The package cycle runs from branch creation to merge or Fertig. Usage-limit waits are logged as pauses (`excluded_wait_min`). Owner minutes are asked at the end.
- Rows: one per ticket (KAN-93 and KAN-154 share Task 4, so one row each with the shared window), plus `package-G`.

**Out of scope:**
- A category editor (custom categories).
- Sort options for the pantry (D-G-5).
- Favorites and multiple lists.
- KAN-134 (SEC-08, package J).
- Any build, Play upload or rollout (separate go; see Release order).

## Global Constraints
- **Branch and commits:** branch `pantryflow/package-g` from main (`0d7a907`), app root `pantry-flow/`. One commit per task (plus fix commits), one PR.
- **Gate:**
  - Before every commit: `npm run test:fast`. No suppressions.
  - Tasks 1–4 also run `npm run test:local` (database and integration) on the local stack.
  - Implementers make no hosted operation, push or Play change.
- **Migration:**
  - Exactly one new migration, `supabase/migrations/00006_categories_shopping_details.sql`.
  - Use core functions only: hosted `db push` runs without the extensions schema on `search_path`.
  - 00001–00005 stay unchanged.
- **Compatibility:** apps 0.1.1 (3) and later must keep working on a database with 00006 and with rows carrying new values. New columns are nullable, and no existing value is rewritten. 0.1.0 (2) rejects unknown categories (see Release order).
- **Texts:** only the approved ones below (EN and DE, in `lib/i18n/en.ts` and `de.ts` with the i18n pin tests). Everything else reuses existing keys.
- **Write rules:** the KAN-127 and KAN-161 rules stay. A write that may have been sent and has no answer is never shown as failed, and the app re-reads. Every write waits for the session at most 20 s.
- **Accessibility:** touch targets stay at least 48 dp. Every new control has a TalkBack name, and every new state change is announced once. EN and DE at the largest font scale must not clip.
- **Maestro:**
  - Existing testIDs stay.
  - The controller runs the full suite at 1080x1920 and 1080x2400 before the PR (package D rule R7).
  - If a visible text that a flow asserts changes, update its `assertVisible`/`assertNotVisible` lines (`grep .maestro/`).

## Review Focus
1. **An older app on the migrated data:**
   - 0.1.1 reads shopping rows with `category`/`note` and pantry items in `bakery` without an error. A new category shows as Other.
   - A rename from 0.1.1 (it sends only `name`) keeps the note and the category.
   - Tests: Task 1, parse fixtures; Task 1 integration, an update with only `name`.
2. **A linked entry loses its pantry item** (deleted, so `pantry_item_id` becomes NULL): it keeps the category copied at insert and stays under that filter (Task 2 and Task 3 tests).
3. **A filter hides the item being changed:**
   - With "Low or out" active, changing an item to In Stock removes it from the list without a crash.
   - The status selector closes, and the count is announced once.
   - With a shopping category filter active, ticking off an entry keeps it visible under Completed.
   - Tests: Task 3 and Task 4 screen tests.
4. **Removing from the row:**
   - A double tap sends one delete.
   - A remove while the row's toggle is pending is disabled.
   - A delete with no answer follows KAN-127 and is never shown as failed.
   - Tests: Task 5.
5. **The largest font, EN and DE:**
   - The filter rows scroll horizontally, so the list stays visible.
   - The note sits under the name.
   - The remove button never squeezes the name below one readable line.
   - Checks: controller emulator check; Task 2 and Task 5 assert the layout props.
6. **Note input:**
   - Whitespace only is stored as NULL.
   - 80 characters fit and 81 are refused in the app before the request, counted in code points like the name (emoji count as one).
   - The database refuses 81 too.
   - Tests: Task 1 unit and pgTAP.

---

## Tasks

### Task 1: Migration and data layer (KAN-155, KAN-153 data, KAN-159 data)
**Files:**
- Create: `supabase/migrations/00006_categories_shopping_details.sql`.
- Modify: `supabase/tests/database/shopping.test.sql` and `slice_1_1.test.sql`; `lib/constants.ts`, `lib/shopping-data.ts`, `hooks/useShoppingItems.tsx`; `lib/i18n/en.ts`, `de.ts`.
- Tests: `tests/shopping-data.test.cjs`, `tests/constants.test.cjs` (or the existing category tests), the i18n pin tests; `tests/integration/shopping-data.integration.ts`.

**Migration (one transaction):**
- Replace `pantry_items_category_valid` with the 15 values: the 12 existing ones plus `'meat_deli'`, `'ready_meals'`, `'bakery'`.
- On `pantry_shopping_items`:
  - `ADD COLUMN category text`, nullable, `CHECK (category IS NULL OR category IN (<the same 15>))`.
  - `ADD COLUMN note text`, nullable, `CHECK (note IS NULL OR (char_length(note) BETWEEN 1 AND 80 AND note ~ '[^[:space:]]'))`.
- Grants: `GRANT INSERT (category, note)` and `GRANT UPDATE (category, note)` to `authenticated`, in addition to the existing column grants. RLS policies unchanged.

**Produces:**
- `CATEGORIES` order: `dairy, meat_deli, protein, produce, bakery, grains, canned, frozen, ready_meals, beverages, snacks, condiments, cleaning, personal, other`. `categoryKey` is unchanged.
- `ShoppingItem` gains `category: string | null` and `note: string | null`.
  - `parseShoppingItem` accepts a missing field as `null` (an older server answer) and a string or `null`.
  - Anything else is rejected.
  - Unknown category strings are kept, and display goes through `categoryKey`.
- `SHOPPING_NOTE_MAX = 80`. `validateShoppingNote(note: string | null | undefined): string | null` trims, returns `null` for empty, and throws `PF_INVALID_SHOPPING` above 80 code points (`Array.from`).
- `NewShoppingItemInput` gains `category?: string | null` and `note?: string | null`. `insertShoppingItem` sends them only when given.
- `updateShoppingDetails(client, householdId, id, { name, category, note })` sends one update. `useShoppingItems().updateDetails(id, { name, category, note })` replaces `renameItem` for the shopping item screen. `renameItem` stays for existing callers. The duplicate check runs on the name only, as today.
- i18n: `cat_meat_deli`, `cat_ready_meals`, `cat_bakery` (approved texts).

**Tests:**
- pgTAP:
  - A pantry item accepts `bakery` and refuses `bread`.
  - A shopping row accepts each of the 15 categories and NULL, and refuses `bread`.
  - The note accepts NULL, 1 character and 80 characters, and refuses '' and '   ' and 81 characters.
  - The column grants are as listed.
  - A member of another household can't update `note`.
- Unit:
  - Parse with and without the fields, an unknown category kept, a non-string note rejected.
  - `validateShoppingNote` cases, including 80 emoji accepted and 81 refused.
- Integration:
  - Write and read `category` and `note` per household.
  - An update with only `name` keeps both (Review Focus 1).

### Task 2: Category and note on the shopping item screen and the row (KAN-153, KAN-159)
**Files:**
- Modify: `app/shopping-item/[id].tsx`, `components/ShoppingItem.tsx`, `app/(tabs)/shopping.tsx` (restock inserts), `app/(tabs)/index.tsx` (cart insert), `hooks/useShoppingPrompt.ts` (prompt insert), `lib/i18n/en.ts`, `de.ts`.
- Create: `lib/shopping-category.ts`.
- Tests: the shopping item screen tests, `tests/shopping-category.test.cjs`, the restock, cart and prompt tests.

**Produces:** `shoppingCategoryOf(entry: ShoppingItem, pantryById: ReadonlyMap<string, { category: string }>): string`.
- When the entry is linked and its pantry item is loaded, it returns the pantry item's current `categoryKey`. Otherwise it returns `categoryKey(entry.category ?? 'other')` (D-G-2).

**Inserts from pantry items:** restock, the cart button and the prompt pass `category: item.category`, the copy kept after the link ends (Review Focus 2).

**Shopping item screen:**
- Below the name, a `shopping_note_label` field with placeholder `shopping_note_placeholder` (`maxLength` none; validation as in Task 1).
- For a free entry, `OptionChips` with `item_category` as its label over `CATEGORIES`, ordered by `orderByUsage` over the open entries' categories.
- A linked entry shows no category chips: its category follows the pantry item.
- Save sends `updateDetails` once. The discard guard counts name, note and category as edits.

**Row:**
- The note shows under the name in the muted small style (one line, ellipsis).
- The TalkBack name becomes `"${name}, ${note}"` when a note exists.
- Completing or reopening an entry keeps its note (no field sent).

**Tests:**
- `shoppingCategoryOf`: linked and loaded, linked but not loaded, unlinked with a copy, unknown value.
- Inserts from pantry items carry the category.
- The screen saves the note and category in one request; whitespace saves NULL; 81 characters show `err_shopping_invalid` with no request.
- A linked entry shows no chips.
- The row shows the note and names it.
- Reopening keeps the note.

### Task 3: Category filter on the shopping list (KAN-153)
**Files:**
- Modify: `app/(tabs)/shopping.tsx`, `lib/i18n/en.ts`, `de.ts`.
- Create: `components/FilterChips.tsx` (shared with Task 4).
- Tests: the shopping screen tests, `tests/filter-chips.test.cjs`.

**Produces:** `FilterChips({ options, value, onChange, labelFor, accessibilityLabel, testIDPrefix })`.
- One horizontally scrolling row (D-G-4), 48 dp chips, radio semantics as in `OptionChips`, and the selected chip scrolled into view.
- Task 4 adds toggle chips through `toggles?: ReadonlyArray<{ key: string; label: string; on: boolean; onPress: () => void }>`, rendered before the options with checkbox semantics.

**Behavior:**
- **Options:** `all` (`filter_all`) plus the categories present among all entries (open and completed), in `CATEGORIES` order. The row shows only when at least two categories are present.
- **Scope:** both sections filter by `shoppingCategoryOf`.
- **Reset:** a selected category that is no longer present resets to `all`. A household change resets to `all`.
- **Count:** each change announces the visible count once with `pantry_search_results_one` or `pantry_search_results_many`.
- **Free adds** made while a category is selected get that category (D-G-3). The add bar is otherwise unchanged.
- **Group name:** `shopping_filter_label`.

**Tests:**
- Options built from the present categories; the row is hidden with one category.
- Filtering both sections.
- Ticking off under a filter keeps the entry visible in Completed (Review Focus 3).
- A vanished category resets to All.
- A free add under the Dairy filter is stored as `dairy`.
- The count is announced once per change.
- EN and DE values are present.

### Task 4: Pantry filters (KAN-93 decision + implementation, KAN-154, comment 10106)
**Files:**
- Modify: `app/(tabs)/index.tsx`, `lib/pantry-search.ts`, `lib/i18n/en.ts`, `de.ts`.
- Tests: `tests/pantry-search.test.cjs`, the pantry list screen tests.

**Produces:** `filterPantryItems<T extends { name: string; status: string; category: string; id: string }>(items: readonly T[], f: { query: string; restock: boolean; notOnList: boolean; category: string }, onList: (item: T) => boolean): readonly T[]`.
- All conditions combine with AND:
  - name search as `filterItemsByName`;
  - `restock` keeps `low` and `out`;
  - `notOnList` keeps items for which `onList` is false (the cart state `'add'`);
  - `category` `all` keeps everything, otherwise `categoryKey(item.category) === category`.

**Behavior (the KAN-93 decision, D-G-5):**
- **The row:** under the search field, one `FilterChips` row: toggles `pantry_filter_restock` and `pantry_filter_not_on_list`, then `all` plus the categories present. Its group name is `pantry_filter_label`.
- **Visibility:**
  - "Not on the list" shows only while the cart is visible (shopping list loaded, no error).
  - The category options follow Task 3's present-categories rule.
  - The row shows when the pantry has at least one item.
- **Order:** unchanged, newest first, with no sort option. Search answers "where is X?", the Low/Out filter answers "what do I need?".
- **Empty result:** `pantry_search_no_match_title` plus a `filter_show_all` button that clears the query and all filters. With only a query active, the existing no-match state stays as it is.
- **Count:** the existing debounced announcement now covers filter changes too, once per change.
- **Resets:** filters reset on a household change and when the pantry empties, as the query does today.
- **Status selector:** an item that leaves the results while its selector is open closes the selector (it already resolves against `results`).

**Tests:**
- `filterPantryItems` combinations: Low + Dairy, not-on-list + Low, search + category, an unknown category under Other.
- The screen shows the row.
- A status change to In Stock under "Low or out" removes the row without a crash (Review Focus 3).
- "Show all" clears everything.
- "Not on the list" is hidden while the shopping list failed to load.
- The count is announced once per change.
- EN and DE values are present.

### Task 5: Remove button on shopping rows (KAN-175 / UX-38)
**Files:**
- Modify: `components/ShoppingItem.tsx`, `app/(tabs)/shopping.tsx`.
- Tests: the shopping screen tests, `tests/shopping-item-row.test.cjs` (or the existing row tests).

**Row:**
- `onRemove?: () => void` and `removeBusy?: boolean`.
- A trailing 48 dp icon button (`trash-outline`, muted), with the TalkBack name `"${name}, ${t('shopping_remove')}"` and `testID` `shopping-remove-${id}`.
- Disabled while the row is pending.

**Screen:**
- The button asks `shopping_remove_confirm_title` / `shopping_remove_confirm_message` (Cancel / `shopping_remove`), then runs `deleteItem`.
- A per-entry lock (ref plus state, as the cart button) sends one delete for a double tap.
- A coded failure shows the existing inline action error. An unconfirmed outcome follows KAN-127.
- Removing a linked entry doesn't change the pantry item.

**Tests:**
- The button on open and completed rows.
- Confirm deletes once; Cancel keeps the entry.
- A double tap makes one request.
- Disabled while the toggle is pending.
- Coded and unconfirmed failures.
- The name keeps `numberOfLines={2}` with the button present.

### Task 6: Shopping-add notices (KAN-173 / UX-36, KAN-174 / UX-37)
**Files:**
- Modify: `app/(tabs)/index.tsx` (cart notice), `hooks/useShoppingPrompt.ts`, `lib/i18n/en.ts`, `de.ts`.
- Tests: the cart and prompt tests.

**Changes:**
- **Cart notice:** the item's name, a new line, then the error text (the D-F2-4 format).
- **Title at both call sites:** `isUnconfirmedWrite(failure)` uses `shopping_add_unconfirmed_title`, and a coded failure keeps `shopping_prompt_failed_title`.
- **German failure title:** shortened (changed text below). English is unchanged, so the Maestro `assertNotVisible: Not added to the shopping list` lines stay valid.

**Tests:**
- The cart notice names the item.
- An unconfirmed add gets the new title at both call sites, and a coded failure keeps the old one.
- The DE values are pinned.

### Task 7: Finish the trip from the In Stock result (KAN-176 / UX-39, re-run finding 5; KAN-179 / UX-42 option C)
**Files:**
- Modify: `app/(tabs)/shopping.tsx`.
- Tests: the shopping screen tests.

**Result dialog:**
- When "Mark bought items as In Stock" ends with no failed item and no early end, the dialog offers `shopping_clear_completed` next to `common_done` (D-G-6).
- That button removes the completed entries that were shown when the run started, through `deleteCompletedShoppingItems` with those ids. There is no second confirmation: the button is the choice.
- With a failure, only Done shows, so the entries stay to be checked.

**Completed header:** the order becomes Mark In Stock (when shown), Put all back, Clear completed. testIDs are unchanged.

**Bulk actions under a filter (KAN-179 / UX-42, option C, owner 2026-12-02 15:00):** while a shopping category filter other than `all` is active, the three bulk buttons are hidden. The Completed heading and its entries stay visible. Selecting `all` shows the buttons again. No new text. This supersedes ruling G-5.

**Tests:**
- Clean run: the button clears exactly the run's ids (an entry completed during the run stays).
- Run with a failure: no button.
- Header order.
- Existing clear and put-back tests unchanged.
- With a category filter active: the bulk buttons are hidden while completed entries stay visible; back to All: the buttons show again.

### Task 8: Pantry tab starts at the top (KAN-177 / UX-40, re-run finding 6)
**Files:**
- Modify: `app/(tabs)/index.tsx`, `app/(tabs)/_layout.tsx` if a listener is needed.
- Tests: the pantry list screen tests.

**Behavior (D-G-7):**
- Entering the Pantry tab from another tab scrolls the list to the top. Tapping the active Pantry tab does too (`useScrollToTop`).
- Returning from Edit Item or Add Item keeps the position.

**Tests:**
- Tab switch, then back: `scrollToOffset({ offset: 0 })` is called.
- Return from Edit Item: not called.
- Tab press while focused: called.

### Task 9: Final review, Maestro, PR, hosted push
- **Review:** opus whole-branch review (migration and data layer), one fix wave if needed, re-reviews per the global rule.
- **New Maestro flow `.maestro/slice-3-categories.yaml`:**
  - add a free entry with a note and a category;
  - filter the shopping list by that category, tick it off, see it under Completed;
  - remove an entry from its row;
  - pantry: "Low or out" + category filter, then "Show all".
- **Controller:** e2e build after the fix wave; full suite at 1080x1920 and 1080x2400; emulator check of Review Focus 5 (EN and DE at font scale 2.0) and the F2 leftover "English at the largest font".
- **PR:** one PR; merge only on the owner's go.
- **Hosted push (after the merge, owner present, `docs/testing/hosted-cli3.md`):**
  1. Read-only drift check: `migration list --remote=…` shows 00001–00005 applied, and nothing unexpected.
  2. `db push --remote=… --skip-vault --dry-run` lists only 00006.
  3. `db push` with the owner answering the consent prompt.
  4. Read-back of the two columns, the CHECKs and the grants.
  5. Record the run in `docs/testing/`.
- **Jira:** Fertig after the merge (KAN-155 only after the hosted push), per ticket, with read-back.

## Release order (D-G-1)
1. **Merge:** G can merge any time. Main doesn't reach testers by itself.
2. **Hosted push (Task 9):** before any build that writes the new fields. It's safe for 0.1.1, which ignores extra columns and doesn't write new values.
3. **The next tester build:**
   - Only after the owner confirms in Play that no tester is still on 0.1.0 (2), the only version that rejects new categories.
   - Its own go: version bump, AAB build, upload and rollout, each as before.

## Proposed texts (EN / DE) (approved)

| Key | EN | DE |
|---|---|---|
| `cat_meat_deli` (new, approved D-5) | Meat & deli | Fleisch & Wurst |
| `cat_ready_meals` (new, approved D-5) | Ready meals | Fertiggerichte |
| `cat_bakery` (new, approved D-5) | Bakery | Brot & Backwaren |
| `shopping_note_label` (new) | Note | Notiz |
| `shopping_note_placeholder` (new) | e.g. 250 g | z. B. 250 g |
| `filter_all` (new) | All | Alle |
| `filter_show_all` (new) | Show all | Alle anzeigen |
| `shopping_filter_label` (new, TalkBack group name) | Filter by category | Nach Kategorie filtern |
| `pantry_filter_label` (new, TalkBack group name) | Filter pantry | Vorrat filtern |
| `pantry_filter_restock` (new) | Low or out | Knapp oder leer |
| `pantry_filter_not_on_list` (new) | Not on the list | Nicht auf der Liste |
| `shopping_add_unconfirmed_title` (new) | Add not confirmed | Hinzufügen nicht bestätigt |
| `shopping_prompt_failed_title` (DE changed) | Not added to the shopping list (unchanged) | Nicht hinzugefügt (was: Nicht zur Einkaufsliste hinzugefügt) |

These existing texts are reused:
- `item_category`, `shopping_remove` and its confirm texts;
- `shopping_clear_completed`, `common_done`;
- `pantry_search_no_match_title`, `pantry_search_results_one` and `pantry_search_results_many`.

`shopping_add_unconfirmed_title` follows the existing `status_unconfirmed_title` ("Status change not confirmed" / "Statusänderung nicht bestätigt"). The message under it stays "The change could not be confirmed. Check the list once it loads before trying again."

## Decisions (approved as recommended)
- **D-G-1 Release order:**
  1. merge;
  2. hosted push with you;
  3. the next tester build only once no tester is on 0.1.0 (2).

  Recommended.
- **D-G-2 Category of a linked entry:**
  - While it's linked, it shows the pantry item's current category, so a change in the pantry shows at once.
  - A copy is stored at insert and used after the link ends.
  - Recommended. The alternative, a database trigger that keeps the copy in sync, adds a second write path for little gain.
- **D-G-3 Category for free entries:**
  - Set in the shopping item screen.
  - A free entry added while a category filter is active gets that category ("standing at the dairy shelf").
  - The add bar stays one field.
  - Recommended. The alternative is a category picker in the add bar, which costs a tap on every add.
- **D-G-4 Filter rows scroll horizontally** (one line of 48 dp chips) instead of wrapping.
  - With up to 17 chips, a wrapped row would cover the list at the largest font.
  - Item forms keep wrapping chips (KAN-120), because there every choice must be visible.
  - Recommended.
- **D-G-5 Pantry (KAN-93):**
  - Keep the order newest first, with no sort option.
  - Add a "Low or out" toggle, a "Not on the list" toggle and the category choice, all combining with the search.
  - This closes KAN-93's evaluation with the reasoning in Task 4. The D5 status in KAN-51 is updated by a comment after your approval.
  - Recommended.
- **D-G-6 Finish the trip:**
  - After a clean "Mark In Stock" run, the result dialog offers "Clear completed".
  - The completed header puts Mark In Stock first.
  - Recommended. The alternative is clearing automatically after marking, which removes entries without asking.
- **D-G-7 Pantry tab position:** to the top when entered from another tab or tapped while active; kept when returning from Edit Item or Add Item. Recommended.

## Jira
- KAN-155, KAN-153, KAN-159 (tasks 1–3); KAN-93 and KAN-154 (task 4); KAN-175 (task 5); KAN-173, KAN-174 (task 6).
- KAN-176 (UX-39, task 7) and KAN-177 (UX-40, task 8), created 2026-12-02 for re-run findings 5 and 6.
- KAN-179 (UX-42, task 7): option C (bulk actions hidden under a filter), added by the owner on 2026-12-02; closes with G.
- Fertig after the merge, per ticket, with read-back; KAN-155 after the hosted push.
- Comment on KAN-51 (D5 status) after approval.
