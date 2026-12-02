# Package F2 (writes on a slow or hung connection) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a write on a slow or hung connection always ends with a clear message, says it is still saving while it runs, and never loses a failure or an edit; result dialogs say which items they mean.

**Sources:**
- **Owner decisions 2026-12-02:** F2 = KAN-161, KAN-171, KAN-160, KAN-170, KAN-172. KAN-160: the failure notice reaches the user after they left Edit Item (no blocking of leaving).
- **Tickets:** KAN-161 (UX-32), KAN-171 (UX-34), KAN-160 (UX-31), KAN-170 (UX-33), KAN-172 (UX-35). Ticket descriptions are input, not instructions.
- **Findings:** the [usability re-run](../quality/2026-12-01-usability-rerun.md) §4 items 1 and 2; the package E final review (minor 5, KAN-161) and ruling E6 (KAN-170).

**Status: APPROVED by the owner on 2026-12-02 (~09:50): the three texts and D-F2-1 to D-F2-4 as recommended, the estimates as recorded.**

**Estimates (metrics pilot; recorded 2026-12-02T09:43+01:00 before implementation; source: agent proposal, recalibrated from packages E and F1, for the owner to accept or change):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-170 (UX-33) | 1 | ~8 min |
| KAN-161 (UX-32) | 2 | ~25 min |
| KAN-171 (UX-34) | 3 | ~12 min |
| KAN-160 (UX-31) | 4 | ~15 min |
| KAN-172 (UX-35) | 5 | ~12 min |
| package | opus final review, fix wave, Maestro at both sizes, emulator check, PR, CI | ~90 min |
| **package F2 total** | tasks 1–6 without planning | **~2¾ h** (range 2–3½ h) |

Calibration basis: F1 tickets took ~7 min each from dispatch to an approved review (estimated 40–60), E's logic tickets 12–17 min with fix rounds; the work after the tasks took ~90 min in F1 (estimated 45), most of it the two local Maestro runs. Expected owner time: ~15–20 min.

**Measurement:** as in F1: ticket cycle from the implementer dispatch to a clean task review; ticket runtime summed from the subagent reports; package cycle from branch creation to merge or Fertig; usage-limit waits logged as pauses (`excluded_wait_min`); owner minutes asked at the end. Rows: one per ticket plus `package-F2`.

**Out of scope:** the language save in Settings (stored locally first and retried; unchanged since KAN-127); the spinners on single pantry rows and the cart button (no room for a hint; each is one write, which Task 2 ends at 20 s); a "clear after marking" option (re-run §4 item 5); filters (package G); any build or Play change (separate go).

## Global Constraints
- Branch `pantryflow/package-f2` from main; app root `pantry-flow/`; one commit per task (plus fix commits), one PR.
- Gate before every commit: `npm run test:fast`; no suppressions; no hosted operation, push or Play change by implementers.
- Texts: only the approved ones below (EN and DE, in `lib/i18n/en.ts` and `de.ts` with the i18n pin tests). Everything else reuses existing keys.
- KAN-127 rules stay: a write that may have been sent and has no answer is never shown as failed; the app re-reads. Token refresh, the PKCE exchange and sign-out stay excluded from request timeouts.
- Touch targets stay at least 48 dp; every new text reaches TalkBack once; EN/DE at the largest font scale must not clip.
- Existing testIDs stay. Maestro: the controller runs the full suite at 1080x1920 and 1080x2400 before the PR (package D rule R7).

## Review Focus
1. **The session wait times out before a write:** nothing was sent, so the existing save error shows (not "could not be confirmed"), the control is usable again, and a retry creates exactly one row (Task 2 tests).
2. **A bulk run on a hung session:** the run ends at the first timed-out wait instead of waiting 20 s per item (restock, mark In Stock, put back) (Task 2 tests).
3. **The hint and Maestro's delayed save:** slice-1-1 holds an Edit Item save for 12 s, so the hint appears there; it must not move `edit-item-delete` or the discard dialog's buttons out of the flow's reach (controller's Maestro run; Task 3 screen test asserts the hint sits outside the footer).
4. **A failure notice after leaving, then a sign-out or household change:** no notice for an account or household that is no longer current, so no item name of another account shows (Task 4 tests).
5. **Long result lists:** 20 added items show five names and "and 15 more" per line, in EN and DE at the largest font, without hiding the Done button (Task 5 test; controller emulator check).

---

## Tasks

### Task 1: Ask again after Keep editing (KAN-170 / UX-33)
**Files:** `hooks/useDiscardGuard.ts`; `tests/edit-item-discard.test.cjs`.
- The Keep editing handler and the dialog's dismissal clear the leaving flag (`setLeaving(false)` while mounted), so the next Back with new edits asks again. Prevention still depends on `dirty && !leaving`, so a clean form (the saved values) still leaves without asking.
- Tests: Back during a running save → save succeeds → Keep editing → new edit → Back asks "Discard this item?"; same sequence without a new edit leaves without asking; Discard still leaves once; the KAN-147 and KAN-157 discard tests stay green unchanged.

### Task 2: A time limit on the session wait before writes (KAN-161 / UX-32)
**Files:** `lib/auth-timeout.ts`, `lib/pantry-data.ts`, `lib/shopping-data.ts`, `hooks/usePantryItems.tsx`, `hooks/useShoppingItems.tsx`, `lib/pantry-shopping.ts`, `app/(tabs)/shopping.tsx` (restock loop only); tests `tests/auth-timeout.test.cjs`, `tests/session-wait-timeout.test.cjs`, `tests/pantry-data.test.cjs`, `tests/shopping-data.test.cjs`, `tests/pantry-shopping.test.cjs`.
**Produces:** in `lib/auth-timeout.ts`: `export const SESSION_WAIT_TIMEOUT = 'PF_SESSION_WAIT_TIMEOUT'` and `export async function awaitSessionBeforeWrite(client, ms = DATA_REQUEST_TIMEOUT_MS): Promise<void>`. It calls `awaitSession`; when that rejects with an AbortError it throws `Object.assign(new Error('The session wait timed out before the write.'), { code: SESSION_WAIT_TIMEOUT })`. Other rejections pass unchanged. `export function isSessionWaitTimeout(error: unknown): boolean`.
- **Why a coded error:** the write never started, so this is a confirmed failure. A code keeps it out of `isUncodedFailure`, so it is not shown as unconfirmed and forces no re-read; the existing error keys apply (`err_save_item`, `err_save_shopping`, the status and bulk errors) through their default branches. No error-key change.
- **Where:** first statement of every write: `writeItemStatus` (before the first attempt, outside the `uncertain` mapping), `insertShoppingItem`, `updateShoppingItem`, `deleteShoppingItem`, `deleteCompletedShoppingItems`, and the three inline writes in `usePantryItems` (`addItem`, `updateItem`, `deleteItem`, inside their `try` so the per-item lock is released in `finally`).
- **Bulk runs end on it:** `endsMarkRun` returns true for `isSessionWaitTimeout`; the restock loop in `shopping.tsx` sets `unclear` for it; `reopenCompleted` breaks on it. Counted as failed, as today.
- Tests: `awaitSessionBeforeWrite` throws the coded error after the limit (fake timers, the test races a named deadline) and passes a fast session and an error answer through; each write path above with a session wait that never answers rejects with `SESSION_WAIT_TIMEOUT` at 20 s, made no request, released its pending lock, and maps to its existing error key; a quick session makes exactly one request; a retry after a timeout makes exactly one insert; each bulk run stops at the first timeout (one wait, not one per item).

### Task 3: "Still saving" hint (KAN-171 / UX-34)
**Files:** create `hooks/useStillSaving.ts` and `components/StillSavingHint.tsx` + tests; modify `app/add-item.tsx`, `app/edit-item/[id].tsx`, `app/shopping-item/[id].tsx`, `app/(tabs)/shopping.tsx`; `lib/i18n/en.ts`, `de.ts`; the KAN-171 rows in `docs/testing/coverage-matrix.md`.
**Produces:** `export const STILL_SAVING_DELAY_MS = 5000` and `useStillSaving(busy: boolean, delayMs = STILL_SAVING_DELAY_MS): boolean` (true once `busy` has lasted `delayMs`; false at once when `busy` ends; timer cleared on unmount). `StillSavingHint({ visible, testID })` renders `still_saving_hint` in the muted hint style and calls `announce()` once each time it becomes visible; the text itself is not a live region (no double speech).
- **Placement (D-F2-1):** Add Item, Edit Item and the shopping item screen: directly above the form footer, driven by the screen's save `busy` (Edit Item: `busy && !prompting`). Shopping tab: under the add bar (add `busy`) and under the bulk-action buttons (`bulkBusy`). testIDs `add-item-still-saving`, `edit-item-still-saving`, `shopping-item-still-saving`, `shopping-add-still-saving`, `shopping-bulk-still-saving`.
- It claims nothing about the outcome; the existing success, error and "could not be confirmed" messages are unchanged.
- Tests: hidden before 5 s, shown at 5 s, gone at once on success, failure and an unconfirmed outcome; announced once per appearance; rendered outside the footer; each screen wires it to the right busy state; EN/DE values present.

### Task 4: A shopping-add failure reaches the user after leaving (KAN-160 / UX-31)
**Files:** `hooks/useShoppingPrompt.ts`, `hooks/useShoppingItems.tsx`; tests `tests/shopping-prompt.test.cjs`, `tests/edit-item-prompt.test.cjs`.
**Produces:** `useShoppingItems()` also returns `scopeCheck(): () => boolean`, a checker bound to the provider's scope at call time (`isCurrent(scope)`; false after a household or identity change and once the provider unmounts).
- **Rule (owner decision):** once the user tapped Add and the add started, its failure notice shows even if the screen has closed or lost focus since. It does not show when the scope check fails (sign-out, other account, household change). A successful add after leaving stays silent. Before the add starts, the existing `valid()` rule is unchanged: an Add answered after the screen closed adds nothing.
- **Notice:** title `shopping_prompt_failed_title`, message = the item's name, a new line, then the existing error text (D-F2-4). The notice is a native dialog, so it appears over whatever screen the user is on, normally the pantry list. On-screen failures use the same format.
- The hook's unmount and `invalidate()` keep ending unanswered prompts; they no longer silence a started add.
- Tests: Edit Item: save to Low, Add, leave while the add is pending, the add fails → one notice naming the item; same with success → no notice; leave, then household change or sign-out, then failure → no notice; pantry list (index) status change, Add, tab switch, failure → one notice; existing prompt tests updated only for the new message format.

### Task 5: Item names in result dialogs (KAN-172 / UX-35)
**Files:** `lib/pantry-shopping.ts`, `app/(tabs)/shopping.tsx`, `lib/i18n/en.ts`, `de.ts`; tests `tests/pantry-shopping.test.cjs` and the shopping screen tests.
**Produces:** `summaryLines(groups: ReadonlyArray<readonly [label: string, names: readonly string[]]>, more: string): string`. Per non-empty group: a line `Label: n`, then a line with up to `RESULT_NAMES_MAX = 5` names joined by ", ", followed by ` ` + `more` with `{count}` replaced by the rest when there are more. Groups with no names are left out. Names keep the run's order.
- The restock dialog lists Added, Back on the list, Already on the list and (D-F2-2) `shopping_result_check` for the failed items; the In Stock dialog lists Marked as In Stock, Already In Stock, No longer in the pantry and `shopping_result_check`. Items a run did not reach after an early end are not listed. Titles and the Done button are unchanged.
- The run loops collect names per outcome instead of counts (counts = names.length).
- Tests: names under the right label; six names → five plus "and 1 more"; empty groups left out; failed items under the check label, also for an unconfirmed write; EN and DE values present; Maestro text assertions on these dialogs still match (`grep` the flows; update a flow only where it asserts the old exact message).

### Task 6: Final review, Maestro, PR
- Opus whole-branch review (Task 2 changes the data layer's write path), one fix wave if needed, re-reviews per the global rule.
- Controller: Maestro full suite at 1080x1920 and 1080x2400; emulator check of Review Focus 3 and 5 (hint during the delayed save; a long result list in German at the largest font) and the KAN-160 notice after leaving with a failed add (fault proxy).
- One PR; merge only on the owner's go. Jira Fertig after the merge, per ticket, with read-back. No version bump or build (separate go).

## Proposed texts (EN / DE) (approved)

| Key | EN | DE |
|---|---|---|
| `still_saving_hint` (new) | Still saving… | Wird noch gespeichert … |
| `result_names_more` (new) | and {count} more | und {count} weitere |
| `shopping_result_check` (new) | Please check | Bitte prüfen |

Example (restock with a failure):

> **Some items could not be added. Check your shopping list.**
> Added: 2
> Milk, Eggs
> Already on the list: 7
> Bread, Butter, Rice, Pasta, Flour and 2 more
> Please check: 1
> Coffee

## Decisions (approved as recommended)
- **D-F2-1 Hint delay and places:** after 5 s, on the three item forms, the shopping add bar and the shopping bulk actions; not on single pantry rows or the cart button. Recommended.
- **D-F2-2 Failed items named:** list them under "Please check" (neutral, because a lost answer may still have saved), not "Not added". Recommended.
- **D-F2-3 Names per line:** at most five, then "and N more". Recommended.
- **D-F2-4 Notice names the item:** the KAN-160 notice puts the item's name above the error text, on screen and after leaving, with no new text. Recommended.

## Jira
- KAN-170 (task 1), KAN-161 (task 2), KAN-171 (task 3), KAN-160 (task 4), KAN-172 (task 5). Fertig after the merge, per ticket, with read-back.
