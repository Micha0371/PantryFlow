# Package D (UX package after the usability pilot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove the everyday friction the usability pilot observed, in one small package after package C:
- add low and out pantry items to the shopping list in one step (KAN-146);
- mark bought, linked items as In Stock in the pantry with one deliberate action (KAN-150);
- put a single pantry item on the shopping list from its row, without changing its status (KAN-151);
- enter several pantry items in a row (KAN-145);
- never lose an Add Item draft without asking (KAN-147);
- make the status chip recognisable as a control (P2);
- show the list as refreshing while it re-reads after an unconfirmed change (P3, KAN-132);
- don't bring the keyboard back over the tab bar after returning to the app (P2);
- separate the Settings groups clearly as cards (KAN-152).

**Package target (owner 2026-12-01):** a user can plan an ordinary shopping trip from existing pantry data, complete the trip, and update the pantry afterwards without repetitive manual work.

**Excluded (owner 2026-12-01):** product autocomplete, multi-select pantry items, "add entire pantry", quantities and automatic stock calculation, shopping templates, "mark all bought" (later), a per-row "In Stock" action on completed entries (later, if the button for all proves insufficient; owner 2026-12-01), shopping history (separate from KAN-136). Tasks 6–8 (KAN-148, KAN-149, KAN-132) stay in the package (owner: keep all existing package D tickets).

**After package D (owner recommendation, needs its own go):** stop adding features and re-run the five simulated user journeys of `docs/quality/2026-12-01-usability-pilot.md` with the same scenarios and measures, on a local test build of the merged main, for a before/after comparison. A–E run **unchanged**; two new journeys are added and reported **separately** (no baseline; owner 2026-12-01):
- **F, the full weekly loop:** week 1 plan the trip from the pantry (add all Low/Out plus the cart button), shop and tick off, mark bought items In Stock; week 2 the next restock offers only what is really missing. Measures: taps for the whole loop, items missed, items offered twice.
- **G, shopping with a bad connection:** the same trip with the local proxy's read faults and delayed writes switched on mid-trip. Measures: whether the user understands a partial failure or an unconfirmed change, double ticks, lost entries.
- **H, large text and German:** journey F's weekly loop with the app in German and font scale about 1.3 (`settings put system font_scale 1.3`, reset afterwards). Measures: whether the new controls (add all, cart button, mark In Stock) fit without being cut off and stay distinguishable from the status chip; taps compared with F.
- Same method and limits as the 2026-12-01 pilot (one blind Sonnet evaluator per journey, local stack only, no build, no hosted changes); TalkBack stays a phone pass with the owner (KAN-63/KAN-64).

**Architecture:**
- **Branch:** `pantryflow/package-d` from main **after package C is merged**. Task 1 reuses C's reactivation rules (KAN-136).
- **Process:** one commit per task, one PR.
- **No AAB build:** the build, the version bump and the upload each need the owner's explicit go.
- **Out of scope:** product autocomplete (deferred, KAN-144 comment of 2026-12-01).

**Spec:** Jira KAN-146 (UX-19), KAN-145 (UX-18), KAN-147 (UX-20), all revised 2026-12-01; KAN-150 (UX-23, owner text, created 2026-12-01); KAN-151 (UX-24, owner GO 2026-12-01); `docs/quality/2026-12-01-usability-pilot.md` findings 1, 2, 4, 5 and 6; the owner decisions of 2026-12-01.

## Global Constraints

- **Working directory:** `C:/pf9`, branch `pantryflow/package-d`; app root `pantry-flow/`.
- **Gate before every commit:** `npm run test:fast`. Each test has its own fixture. No suppressions. No hosted operation, Jira write, push or AAB/APK build.
- **Approved texts** (2026-12-01), EN / DE verbatim:
  - `shopping_add_from_pantry`: "Add low and out items from your pantry" / "Knappe und fehlende Artikel hinzufügen" (DE changed by the owner 2026-12-01, was "Knappe und leere Vorräte hinzufügen")
  - `shopping_add_from_pantry_title`: "Add these items to your shopping list?" / "Diese Artikel auf die Einkaufsliste setzen?"
  - `err_shopping_add_from_pantry`: "Some items could not be added. Check your shopping list." / "Einige Artikel konnten nicht hinzugefügt werden. Prüfe deine Einkaufsliste."
  - reused `shopping_prompt_add`, `common_cancel`, `common_done`, `item_added_prefix`.
- **Texts for Tasks 1, 2, 3 and 5** (EN / DE), **approved by the owner on 2026-12-01:**
  - **Task 1, result summary** (one line per outcome with a number; the catalogue has no placeholders):
    - `shopping_restock_result_title`: "Shopping list updated" / "Einkaufsliste aktualisiert"
    - `shopping_restock_added`: "Added" / "Hinzugefügt"
    - `shopping_restock_reactivated`: "Back on the list" / "Wieder auf der Liste"
    - `shopping_restock_skipped`: "Already on the list" / "Schon auf der Liste"
    - Rendered as, e.g., "Added: 2", "Back on the list: 1", "Already on the list: 1". A line with 0 is left out.
  - **Task 2, mark bought items as In Stock** (KAN-150; the DE status word is "Vorrätig", as in `status_in_stock`):
    - `shopping_mark_in_stock`: "Mark bought items as In Stock" / "Gekaufte Artikel als vorrätig markieren"
    - `shopping_mark_in_stock_title`: "Mark as In Stock?" / "Als vorrätig markieren?" (the message is the names, joined by ", ")
    - `shopping_mark_in_stock_confirm`: "Mark" / "Markieren"
    - `shopping_mark_in_stock_result_title`: "Pantry updated" / "Vorrat aktualisiert"
    - `shopping_mark_in_stock_done`: "Marked as In Stock" / "Als vorrätig markiert"
    - `shopping_mark_in_stock_already`: "Already In Stock" / "Schon vorrätig"
    - `shopping_mark_in_stock_missing`: "No longer in the pantry" / "Nicht mehr im Vorrat"
    - `err_shopping_mark_in_stock`: "Some items could not be updated. Check your pantry." / "Einige Artikel konnten nicht aktualisiert werden. Prüf deinen Vorrat."
    - Reused: `common_cancel`. Result lines as in Task 1 ("Marked as In Stock: 2"); a line with 0 is left out.
  - **Task 3, cart button (KAN-151), approved 2026-12-01:**
    - `pantry_add_to_shopping`: "Add to shopping list" / "Auf die Einkaufsliste" (TalkBack label after the item name)
    - `pantry_on_shopping_list`: "On the shopping list" / "Auf der Einkaufsliste" (TalkBack label when an open entry exists)
    - `pantry_added_to_shopping`: "Added to the shopping list" / "Zur Einkaufsliste hinzugefügt" (announcement)
    - Reused: `shopping_restock_reactivated`, `shopping_restock_skipped`, `shopping_prompt_failed_title`.
  - **Task 5, discard confirmation:**
    - `item_discard_title`: "Discard this item?" / "Diesen Artikel verwerfen?"
    - `item_discard_message`: "What you entered will be lost." / "Deine Eingabe geht verloren."
    - `item_discard_confirm`: "Discard" / "Verwerfen"
    - `item_keep_editing`: "Keep editing" / "Weiter bearbeiten"
- **Owner decision for Task 2** (2026-12-01): **one button for all** above the completed section, with a confirmation listing the names and a result in the Task 1 style (not a prompt per tick, not an action per entry). No automatic status change. Re-confirmed 2026-12-01 after the "on its completed row" recommendation: one persistent button for all, no per-row action.
- **Owner decisions for Task 4** (2026-12-01, recommendations adopted):
  - **Category and location after a save:** **keep the last choice** (entering several items is usually a batch of similar things).
  - **Single-item users:** the form stays open, and "Done" closes it; the one extra tap is accepted.
- **Coverage matrix:** one row per new test ID; check cell counts.

## Review Focus

1. **Restock with stale lists** (pantry or shopping not loaded, or failed). Expected: the button is hidden; nothing is added from an unknown state.
2. **Restock when a completed entry and an open entry share a name.** Expected: skip (open wins), never a duplicate; at most one reactivation per name (the database index).
3. **Back with an empty form, or right after a successful save.** Expected: no discard dialog, as there is nothing to lose. The dialog appears only for unsaved input.
4. **Hardware Back versus the "Cancel" button versus the header back arrow.** Expected: all three protect a draft the same way.
5. **Returning to the app with partly typed shopping text.** Expected: the text is kept (as today) and the keyboard stays closed until the user taps the field.
6. **Mark In Stock when the pantry item was deleted, or changed elsewhere, after the confirmation** (KAN-150). Expected: no new pantry row, no error dialog for these; they are counted in the result ("No longer in the pantry" / "Already In Stock"). A second tap can't change anything, as the button is gone.
7. **Cart tapped twice fast, or on two phones of the same household at once** (KAN-151). Expected: one open entry, never two; the second answer reads "Already on the list", not an error.
8. **Completed-section actions on a short screen** (CI's 1080×1920 with the keyboard open, found on #141): package C's two buttons already push a just-ticked entry below the fold; Task 2 adds a third. Expected: the actions don't grow to three stacked rows (keep them in one compact row or wrap them sensibly), and the flows still find completed entries at 1920 (run the Maestro flows locally with `wm size 1080x1920` before the PR).

---

### Task 1: Add all low and out pantry items to the shopping list (KAN-146)

**Files:**
- Modify: `pantry-flow/lib/pantry-shopping.ts`. Add `planRestock(pantry: PantryItem[], shopping: ShoppingItem[]): { add: PantryItem[]; reactivate: ShoppingItem[]; skip: PantryItem[] }`:
  - **Input:** pantry items with status `low` or `out`, in pantry order.
  - **skip:** an **open** shopping entry with the same pantry link, or the same normalized name (`hasOpenShoppingEntry`).
  - **reactivate:** otherwise, a **completed** entry with the same link (preferred) or the same normalized name. Use at most one completed entry per normalized name, and never one already chosen.
  - **add:** otherwise.
  - Reuse C's reactivation helper or rules (`reopenCandidates` / `normalizedName`) instead of a second implementation.
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`:
  - **Visibility:** when both lists are loaded (no loading, no error) and `add + reactivate` is not empty, show the button `shopping_add_from_pantry` (`shopping-add-from-pantry`, at least 48 dp) above the list, including in the empty state.
  - **Tap:** an `Alert` titled `shopping_add_from_pantry_title`. The message is the names of `add + reactivate`, joined by ", ". Buttons: `common_cancel` / `shopping_prompt_add`.
  - **Confirm:** one after another, `addItem({ name, pantryItemId })` for `add` and `reopenItem(id)` for `reactivate`. The button is disabled meanwhile.
  - **Result:** an `Alert` `shopping_restock_result_title` with the non-zero count lines (added, reactivated and skipped counted separately).
  - **Partial failure is never reported as a success** (owner 2026-12-01): if any write failed or could not be confirmed, the Alert title is `err_shopping_add_from_pantry` instead, and its message still lists the non-zero lines of what did succeed. An unconfirmed write (the provider's "could not be confirmed" path) counts as failed for the summary; the list re-reads as today. A duplicate answer from the unique open-name index (another device added it meanwhile) counts as skipped, not failed.
- Modify: `lib/i18n/en.ts`, `de.ts`, with the Task 1 texts.
- Tests:
  - unit `planRestock`, covering all three outcomes, the link before name preference, one reactivation per name, In Stock ignored, and order kept;
  - screen: visibility (including stale lists), cancel does nothing, confirm calls `addItem` / `reopenItem` exactly once each, the result lines, partial failure (error title plus the succeeded lines), and an unconfirmed write counted as failed;
  - integration (local stack; owner 2026-12-01): concurrent additions (a second client adds the same name between plan and write: one open row, counted as skipped), an existing **unlinked** open entry with a matching name (skipped, no second row), a completed entry whose pantry link is gone (matched by name, no crash), household isolation (another household's rows are never read or changed).

- [ ] **Step 1: Failing tests.** Run: FAIL.
- [ ] **Step 2: Implement.** Run: PASS. Gate. Matrix row `UX-19`. Commit `feat: add low and out pantry items to the shopping list in one step (KAN-146)`.

### Task 2: Mark bought, linked shopping items as In Stock in the pantry (KAN-150 / UX-23)

**Why:** ticking off changes only the shopping row; a linked pantry item stays Low or Out, so Task 1 offers it again on the next trip.

**Files:**
- Modify: `pantry-flow/lib/pantry-shopping.ts`. Add `planMarkInStock(pantry: PantryItem[], shopping: ShoppingItem[]): { mark: PantryItem[] }`:
  - **Input:** **completed** shopping entries with a `pantry_item_id`; unlinked entries are ignored (they never create pantry rows).
  - **mark:** the linked pantry items whose status is `low` or `out`, each **once** (two completed entries linked to the same pantry item give one), in pantry order. Linked items already `in_stock`, or no longer in the loaded pantry list, are left out.
- Modify: `pantry-flow/app/(tabs)/shopping.tsx`:
  - **Visibility:** when both lists are loaded (no loading, no error) and `mark` is not empty, show `shopping_mark_in_stock` (`shopping-mark-in-stock`, at least 48 dp) with the completed-section actions from package C.
  - **Tap:** an `Alert` `shopping_mark_in_stock_title`; message: the names of `mark`, joined by ", "; buttons `common_cancel` / `shopping_mark_in_stock_confirm`.
  - **Confirm:** one after another, set each item's status to `in_stock` through the pantry provider's **existing status write** (the same path as the status chip, with its conflict, not-found and error handling; no new database function, no direct client write). The button is disabled meanwhile.
  - **Result:** an `Alert` `shopping_mark_in_stock_result_title` with the non-zero lines `shopping_mark_in_stock_done` / `_already` (the write found it already in stock, or a conflict showed it changed to in stock) / `_missing` (not found or deleted). Any other failure or an unconfirmed write: title `err_shopping_mark_in_stock` instead, with the succeeded lines as the message (as in Task 1).
  - **Stays available:** the button remains as long as any completed, linked entry still points to a Low/Out pantry item, so the user can finish the whole trip first and reconcile later (owner 2026-12-01). Not a snackbar, not a dialog right after ticking off. Without the action, no pantry status changes.
  - The shopping entries are not changed (they stay completed).
- Modify: `lib/i18n/en.ts`, `de.ts`, with the Task 2 texts.
- Tests:
  - unit `planMarkInStock`: completed + linked + low/out marks; open entries ignored; unlinked ignored; in-stock ignored; missing pantry item ignored; one per pantry item; pantry order;
  - screen: visibility (including stale lists and after a successful mark, when the button is gone), cancel writes nothing, confirm calls the status write exactly once per item, the result lines (done, already, missing), and a failure shows the error;
  - integration (local stack): the status write sets only the caller's household's row (RLS); another household's linked id is not changed;
  - Maestro: extend `slice-2-shopping` (or the Task 1 flow): restock from pantry, tick off, mark as In Stock, check the pantry status, and that the button is gone.

- [ ] **Step 1: Failing tests.** Run: FAIL.
- [ ] **Step 2: Implement.** Run: PASS. Gate. Matrix row `UX-23`. Commit `feat: mark bought shopping items as In Stock in the pantry (KAN-150)`.

### Task 3: Cart button on each pantry row (KAN-151 / UX-24; owner GO 2026-12-01)

**Scope (owner):** this button plus Task 1's "add all". No multi-selection, no "add entire pantry".

**Files:**
- Modify: `pantry-flow/lib/pantry-shopping.ts`. Add `planSingleRestock(item: PantryItem, shopping: ShoppingItem[]): { kind: 'add' } | { kind: 'reactivate'; entry: ShoppingItem } | { kind: 'skip' }`:
  - the **same rule as `planRestock`** for one item, for **any status** (In Stock too): skip when open (link or normalized name), reactivate one completed entry (link preferred, then name), otherwise add;
  - `planRestock` uses it per item, so there is one implementation of the rule.
- Modify: `pantry-flow/components/PantryItem.tsx` (and the pantry list screen that passes props):
  - a cart button at the row's trailing edge (`pantry-item-cart-${id}`, at least 48 × 48 dp). `cart-outline` when the item has no open entry; filled `cart` in the primary colour when it has one;
  - **visually distinct from the status control** (Task 6): an icon-only button, with no chip border or background and no status colour;
  - TalkBack: `accessibilityRole="button"`, label `${item.name}, ${t('pantry_add_to_shopping')}`, or `${item.name}, ${t('pantry_on_shopping_list')}` when an open entry exists; it is announced separately from the status control.
  - **hidden** while either list is loading or failed (nothing is planned from an unknown state).
- **Tap:** `planSingleRestock`, then `addItem({ name, pantryItemId })` or `reopenItem(id)`. **The pantry status is never written.** The button is disabled while its own request runs (a repeated tap creates nothing). The unique open-name index stays the final duplicate guard; a duplicate answer counts as "already on the list".
  - **Feedback:** `announce()` of `pantry_added_to_shopping`, `shopping_restock_reactivated` or `shopping_restock_skipped`; the icon switches to the filled state. On failure: `notice(t('shopping_prompt_failed_title'), <the shoppingErrorKey message>)`.
- Modify: `lib/i18n/en.ts`, `de.ts`, with the Task 3 texts.
- Tests:
  - unit `planSingleRestock`: open by link, open by name, completed by link before name, add; In Stock is planned like Low/Out; `planRestock` still passes its Task 1 tests;
  - component/screen: label and state per case; tap adds / reactivates / skips exactly once; a second tap while pending does nothing; the status is never written; hidden on stale lists; failure notice;
  - integration (local stack): adding or reactivating for another household's pantry or shopping id fails (RLS); a concurrent second insert of the same open name is refused by the index, and the app reports "already on the list";
  - Maestro: one tap on a pantry row's cart, then the entry is on the shopping list with its link (verify step), and the row shows the on-list state.

- [ ] **Step 1: Failing tests.** Run: FAIL.
- [ ] **Step 2: Implement.** Run: PASS. Gate. Matrix row `UX-24`. Commit `feat: add a single pantry item to the shopping list from its row (KAN-151)`.

### Task 4: "Add Item" keeps the form open; "Done" closes it (KAN-145)

**Files:**
- Modify: `pantry-flow/app/add-item.tsx`:
  - the primary button calls `onSave('next')`, the same path as the keyboard Next;
  - after a successful save: clear the name, clear the error and validation state (`setError(null)`), show "Added: …", announce, and refocus the name field;
  - category and location keep the last choice (owner decision);
  - the secondary button (`common_cancel` before the first save, `common_done` after it) closes the form;
  - remove the unused `'close'` mode only if nothing else uses it.
- Modify the Maestro flows that expect the form to close after `add-item-save`: `.maestro/slice-1-1.yaml` (5 places) and `.maestro/slice-3-entry.yaml` (1). Tap Done to return; keep the assertions.
- Tests (Add Item screen tests):
  - "Add Item" saves, stays, clears the name and the error, shows "Added: …" and keeps focus;
  - category and location keep the last choice after a save;
  - "Done" closes, and "Cancel" before a save closes without saving.

- [ ] **Step 1: Failing tests.** Run: FAIL.
- [ ] **Step 2: Implement**, then adjust the Maestro flows. Run: PASS. Gate. Matrix row `UX-18`. Commit `feat: Add Item keeps the form open for the next item; Done closes it (KAN-145)`.

### Task 5: Protect the Add Item draft (KAN-147)

**Files:**
- Modify: `pantry-flow/app/add-item.tsx`, and `app/edit-item/[id].tsx` if the same loss exists there (check it, with a test):
  - a draft is "dirty" when the name field is not empty, or when category or location differ from their starting values **since the last successful save**;
  - when dirty, leaving by hardware Back, the header back or "Cancel" asks with an `Alert` (`item_discard_title`, `item_discard_message`). Its buttons are `item_keep_editing` (cancel style) and `item_discard_confirm` (destructive);
  - use expo-router/React Navigation's `beforeRemove` listener (`usePreventRemove` if available in this version), so all exits are covered in one place;
  - not dirty: leave without asking.
- Modify: `lib/i18n/en.ts`, `de.ts`, with the Task 5 texts.
- Tests (screen):
  - with a typed name, Back asks; "Keep editing" stays with the input intact; "Discard" leaves;
  - empty form: no dialog;
  - right after a successful save (Task 4): no dialog;
  - changed category only: asks;
  - Edit Item behaves the same, if it has the same loss.

- [ ] **Step 1: Failing tests.** Run: FAIL.
- [ ] **Step 2: Implement.** Run: PASS. Gate. Matrix row `UX-20`. Commit `feat: ask before discarding an unsaved item (KAN-147)`.

### Task 6: Status chip recognisable as a control (P2, pilot finding 5, KAN-148 / UX-21)

**Files:** `pantry-flow/components/PantryItem.tsx`, and `StatusBadge.tsx` if needed:
- the chevron is larger (20 dp) and uses the text colour, not `textMuted`;
- the status control gets a visible border or background that differs from the read-only badge style, with contrast of at least 3:1 against the card;
- it keeps a minimum touch target of 48 dp;
- no new texts. `accessibilityHint` (`status_change_hint`) is unchanged.
- Tests: the PantryItem test asserts the chevron size and colour and the control's style differing from a plain badge.

- [ ] Failing test, then implement, PASS, gate. Matrix row `UX-21`. Commit `feat: make the pantry status chip look tappable`.

### Task 7: No keyboard over the tab bar after returning to the app (P2, pilot finding 6, KAN-149 / UX-22)

**Files:** `pantry-flow/app/(tabs)/shopping.tsx`:
- when the app goes to the background (`AppState` change to `background`), dismiss the keyboard and blur the add field. The typed text stays;
- consecutive adds while the app stays in the foreground keep the focus, as today.
- Tests: a screen test where AppState `background` blurs the field and keeps its text, and an add keeps the focus.

- [ ] Failing test, then implement, PASS, gate. Matrix row `UX-22`. Commit `fix: keep the keyboard closed when returning to the shopping list`.

### Task 8: Show the list as refreshing while it re-reads after an unconfirmed change (P3, KAN-132 / UX-11; owner 2026-12-01)

**Why:** after a change whose answer was lost (the "could not be confirmed" message), the app re-reads the list. While it does, the list shows the old rows with no sign of loading, for up to the 20 s data timeout (KAN-127 phone session 2.4b).

**Files:** `pantry-flow/hooks/household-list.ts`, and the providers' re-read paths (`rereadIfUnloaded` / reconcile in `hooks/usePantryItems*` and `hooks/useShoppingItems.tsx`):
- the re-read after an unconfirmed write sets the same `refreshing` state that package C introduced for pull-to-refresh (KAN-135), so both lists show the `RefreshControl` indicator while it runs;
- the rows stay visible;
- on failure, the existing load-error behaviour (C) applies;
- no new texts.

**Tests:** a provider test that an unconfirmed write's re-read sets `refreshing` true until it settles, and a screen test that the RefreshControl shows `refreshing` during it.

- [ ] Failing tests, then implement, PASS, gate. Matrix row `UX-11`. Commit `feat: show the list as refreshing while it re-reads after an unconfirmed change (KAN-132)`.

### Task 9: Clearer separation of the Settings groups (KAN-152 / UX-25; owner 2026-12-01: cards)

**Files:** `pantry-flow/components/SettingsSection.tsx` (and `app/(tabs)/settings.tsx` only if the layout needs it):
- each group (Account, Language, Help) sits in its own card: `colors.surface` background, 1 px `colors.border` border, the same corner radius and padding as the pantry and shopping rows, on the screen's `colors.bg`;
- the group heading sits **above** its card in the shopping list's section-header style (`sectionHeader` in `app/(tabs)/shopping.tsx`: uppercase, small, muted), keeping `accessibilityRole="header"`;
- Sign out stays below the cards; the screen still scrolls to it at large text;
- no new texts; existing testIDs unchanged; touch targets stay at least 48 dp.
- Tests: the SettingsSection test asserts the card style (surface, border) and the heading's header role and style; the Settings screen tests keep passing.

- [ ] Failing test, then implement, PASS, gate. Matrix row `UX-25`. Commit `feat: separate the Settings groups as cards (KAN-152)`.

### Task 10: Final whole-branch review and PR

- [ ] **Final review** on **Opus** (app code).
- [ ] **One PR** (the Android job runs, because the Maestro flows change).
- [ ] **PR body:** the phone pass to do after a build:
  - restock with all three outcomes in EN and DE;
  - mark bought items as In Stock, then check the pantry statuses and that the next restock doesn't offer them;
  - the cart button on an In Stock, a Low and an already-listed item (status unchanged, no duplicate);
  - entering 3 items in a row;
  - Back with a draft;
  - the status chip at large text;
  - the Settings cards in EN and DE at large text;
  - returning from the background on Shopping;
  - TalkBack on the new controls and dialogs (the restock button and result, the mark-in-stock button and result, the cart button and its announcement, the discard dialog, the status chip), as input for KAN-63 and KAN-64.
- [ ] **Stop.** The merge, the build and the Jira closures (KAN-145, KAN-146, KAN-147, KAN-148, KAN-149, KAN-150, KAN-151, KAN-152, KAN-132) each need the owner's go.
