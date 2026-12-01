# Package E (beta update 0.1.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a stable beta update 0.1.1 (code 3) containing packages A–D plus the fixes the beta testers would otherwise hit: a hung sign-in refresh or sign-out, the two PR #142 notes, and future-proof category handling.

**Owner decisions:** D-1 (package E ends with the 0.1.1 build), D-2 (fix both #142 notes), 2026-12-01, `docs/planning/2026-12-01-slice-3-remaining-work.md` §8.

**Approved by the owner on 2026-12-01**, including the text below and the two Jira subtasks (created: KAN-157 UX-29, KAN-158 DATA-04).

**Estimates (metrics pilot; recorded 2026-12-01 ~17:10 CET, before implementation; source: agent proposal, accepted by the owner):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-137 (UX-14) | 1 | ~45 min |
| KAN-158 (DATA-04) | 2 | ~40 min |
| KAN-157 (UX-29) | 3 + 4 | ~50 min |
| package | final review, fixes, PR, CI wait | ~45 min |
| **package E total** | tasks 1–5 without planning, build and phone pass | **~3 h** |

**Measurement (owner, 2026-12-01: per ticket and per package):**
- **Ticket cycle:** from the implementer dispatch to a clean task review. Timestamps go in the ledger at dispatch, report, review verdict and each fix round.
- **Ticket runtime:** the summed subagent runtime (implementer, task review, fix rounds).
- **Package cycle:** from branch creation to merge. It includes the final review, the fix wave and the CI wait.
- **The 0.1.1 build and its record:** measured separately.
- **Owner minutes:** asked at the end, as a total and roughly per ticket.
- **Rows:** one CSV row per ticket, plus a `package-E` row.
- **Usage-limit waits don't count (owner, 2026-12-01).** Waits for a model usage limit to reset are logged in the ledger as pauses with start and end. They are subtracted from the ticket and package cycle times and reported in a new CSV column `excluded_wait_min`. The README rule is added in the same docs PR as package E's rows; package D's row gets 0.

**Out of scope:** Play upload and rollout to testers (separate approval); new categories themselves (KAN-155, package G).

## Global Constraints
- Branch `pantryflow/package-e` from main; app root `pantry-flow/`; one commit per task, one PR.
- Gate before every commit: `npm run test:fast`; no suppressions; no hosted operation, push or Play change by implementers.
- Texts: only the approved ones below; everything else reuses existing keys.

## Tasks

### Task 1: End a hung sign-in refresh or sign-out (KAN-137 / UX-14)
- The wait for a session before a data request (token refresh at cold start or on resume) falls under the existing data timeout (20 s). When it runs out, the list shows the existing load error (`err_load_items` / `err_load_shopping`) with `common_retry`. Retry tries again, refresh included.
- Sign-out gets the same 20 s watchdog: it ends with the existing `err_signout` and the button becomes usable again. No local-only sign-out fallback; that would leave the server session valid and needs its own decision.
- No new texts. Tests: a hung refresh ends in the load error after the timeout; Retry re-reads; a hung sign-out shows `err_signout` and re-enables the button. Matrix row UX-14.

### Task 2: Tolerate unknown categories and locations (KAN-158 / DATA-04; prerequisite of KAN-155)
- Parsing a pantry item with a category or location the app doesn't know (written by a newer app version) neither fails nor drops the item. It is shown as "Other".
- **Data safety:** editing such an item keeps the stored value unless the user picks a category. The app never overwrites an unknown value with "other" behind the user's back.
- No new texts. Tests: unit (parse an unknown value), screen (the list shows it under Other; an edit without a category change keeps the value).

### Task 3: Shopping tab when the pantry failed to refresh (KAN-157 / UX-29, PR #142 note 4)
- Pull-to-refresh and focus on the Shopping tab also re-read the pantry list, so restock and mark-in-stock come back without a visit to the Pantry tab.
- While the pantry read has failed, a short line explains why they're missing (new text, below).
- Tests: the line shows and the buttons are hidden while the pantry refresh has failed; a pull re-reads both lists; the buttons come back after a good read.

### Task 4: Edit Item while a save is still running (KAN-157 / UX-29, PR #142 note 2, R8)
- Like Add Item: a save still in flight counts as unsaved input, so Back asks with the existing discard dialog. Keep editing waits for the save; Discard leaves.
- The Maestro step in `slice-1-1.yaml` that presses Back during a delayed edit save is adjusted: it answers Keep editing, waits for the save, then leaves. The assertion that the saved value appears stays.
- No new texts. Tests: Back during a pending edit save asks; after the save succeeds, leaving doesn't ask.

### Task 5: Final review, PR, merge (owner: merge when green), then the 0.1.1 build
- Opus whole-branch review, then one PR. Merge when green, if the owner says so for this PR.
- Then, from main: version 0.1.1, `versionCode` 3. Build the release AAB, run the 16 KB check, update the `release-builds.json` ledger, and write a release record (like the 0.1.0 (2) RC record) in a small docs PR.
- **No upload:** the Play upload and the tester rollout need the owner's separate approval.

### Owner tasks around package E (not agent work)
- **Phone pass with the 0.1.1 build:** the PR #142 list (restock, mark In Stock, cart, 3 items in a row, Back with a draft, status chip and Settings cards at large text, return from background), plus TalkBack on the new controls and dialogs. That TalkBack check is the Android part of KAN-63.
- **KAN-144:** send the quick-entry questions to the five testers. The agent drafts the e-mail in EN/DE.

## Approved text (EN / DE, 2026-12-01)
- `shopping_pantry_unavailable`: "Your pantry couldn't be loaded, so adding from it is unavailable. Pull down to try again." / "Dein Vorrat konnte nicht geladen werden, deshalb ist Hinzufügen daraus gerade nicht möglich. Zum erneuten Versuch nach unten ziehen."

## Jira
- KAN-137 (task 1), KAN-158 (task 2), KAN-157 (tasks 3 and 4). Fertig after the merge, as for package D (the owner's standing instruction: move done tickets to Fertig after a package is finished).
