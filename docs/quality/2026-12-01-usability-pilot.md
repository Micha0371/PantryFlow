# PantryFlow — AI-simulated usability pilot (2026-12-01)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once**.
> - **Times:** they include model thinking and are not human task times.
>
> The findings are hypotheses about real users and need confirming with the beta testers.

**Status:** reviewed by the owner on 2026-12-01. Decisions:
- **KAN-136:** three actions:
  - put one completed entry back on the list (as today, by un-ticking);
  - put all completed entries back on the list;
  - remove completed entries, only by a deliberate user action.
- **KAN-136 rules:** ticked entries never reappear automatically; reactivation creates no duplicates; removal is never the default when finishing a trip.
- **Version 1 reactivates the existing entries** instead of creating new records. This is a pragmatic step, **not** a shopping history or a template function.
- **Ranks 1 and 2, plus protecting the Add Item draft (finding 4),** go into a **separate small UX package after package C** (planning approved). The status chip and the keyboard after returning (findings 5 and 6) are P2 in that package. No app code, hosted system, Google Play or Jira was changed by the pilot. The evidence (screenshots, action logs, prompts, the device tool and the seed script) is kept locally in the ignored folder `pantry-flow/.verification/usability-pilot-2026-12-01/`; the paths below refer to it.

## 1. Environment and tested build

- **Source:** release-candidate commit `faba2a7` (0.1.0, code 2), in a clean detached worktree `C:/pf18` with no source changes.
- **Build:** the test build `com.pantryflow.test` (x86_64, release mode, debug-signed) from `npm run e2e:build`. It uses the same app sources, texts and assets as the RC; only the package name, the backend URL and the cleartext allowance differ.
- **Device:** Android emulator `pf_kan131_api35` (API 35, 1080×2400, 2 GB), WHPX acceleration.
- **Backend:** local Supabase (CLI 3.2.0) through the e2e proxy, with the reserved disposable accounts.
- **Baseline:** `npm run test:e2e` passed **10/10 Maestro flows** in 19.2 min (`03-baseline-e2e.log`).
- **Method:**
  - one fresh, blind evaluator agent per scenario (Claude Sonnet), given only a profile, a task, screenshots and a user-level element list (visible text, accessibility label, role, state; no testIDs);
  - it drove the device through `tools/ui.py` (ADB taps and text). Every action is logged with a timestamp in `evidence/<X>/actions.jsonl`;
  - the app state was reset and the data seeded before each scenario (`usability-seed.ts`).

**Limits:**
- **Not real people:** the evaluators know common app conventions but have no real-world motivation.
- **One run per scenario.**
- **Times include model thinking:** they are not human task times.
- **Input:** text was ASCII only; taps were by coordinates.
- **Seeded data:** scenario B started with 25 seeded items and added 5 (not 30 typed).
- **Interruption:** scenario D was paused once by a usage limit and resumed.

## 2. Scenario results

Counts are after sign-in. Sign-in took 8 commands in every scenario (2 fields, typing, Sign In).

| Scenario | Done | Taps | Typed (chars / entries) | Keys | Screens looked at | Main observation |
|---|---|---|---|---|---|---|
| **A** Quick shopping (4 items) | **Yes** | 2 | 19 / 4 | Enter ×4 | 3 | The shopping field with Enter is fast (about 1 action per item). The landing tab is Pantry, and its empty state doesn't point to the shopping list |
| **B** Pantry (25 seeded + 5 new, statuses, what to buy) | **Partial** (self-reported "yes") | 27 | 48 / 8 | none | 16 | Every new item: "+", name, "Add Item" (closes the form). The keyboard "Next" (save and stay) was never used. Yogurt and Flour were already Low but were never surfaced, so they're missing from the list |
| **C** Repeat shopping (tick 8, then next week) | **Partial** | 21 | 0 | none | 12 | 8 taps to tick off; no "all bought". Next week's list was only possible by un-ticking each of the 8 entries (8 taps), which loses this week's record |
| **D** Unfamiliar user (sign in, German, Flour used up, find privacy and deletion, sign out) | **Yes** (5/5) | 8 | 0 | none | 7 | The status chip isn't recognisable as tappable. "Used up" was mapped to "Leer" by inference |
| **E** Interrupted workflow | **Partial** | 10 | 36 / 4 | Back ×3, Del ×1 | 13 | Back from Add Item **discarded the draft without a warning**. The shopping field's partly typed text survived 30 s in the background. After returning, the keyboard reopened over the tab bar and a tap hit the comma key |

## 3. Observed friction (actually happened)

1. **Adding several pantry items is a round trip per item** (B). The form closes after "Add Item"; save-and-stay exists only behind the keyboard's "Next" key, which nobody found. On Android, that arrow usually means "next field".
2. **"What do I need to buy?" has no answer screen** (B). Items already Low or Out stay buried in the pantry list: 2 of 5 needed items were missed. The prompt only works when the status changes now.
3. **Reusing last week's list means one tap per item** (C), and the only source is the completed entries. Package C's planned KAN-136 "Clear completed" would delete exactly those.
4. **An unsaved Add Item draft is lost on Back** (E), with no confirmation and no draft.
5. **The status chip doesn't look tappable** (B, D); its chevron disappears after a change. Both evaluators found the status change only by trying.
6. **After returning to the app, the shopping input regains focus** (E). The keyboard covers the tab bar, which caused a mis-tap.
7. **There is no "mark all bought"** (C), and the list reorders after each tick, so targets move under the finger.
8. **The landing tab is Pantry** (A). The empty state says "Add your first item" without saying where shopping lists live; the evaluator guessed the Shopping tab.

## 4. Functional defects

- **No crash, no error message, no data corruption** in any scenario.
- **E-1, draft loss:** leaving Add Item with Back throws the typed input away without asking. This is a usability defect with a data-loss character for the user, not a code fault.
- Everything else is a missing function or a design friction, not a defect.

## 5. Mapping to existing Jira and product ideas (no new tickets created)

| Finding | Existing ticket | Note |
|---|---|---|
| 1 Round trip per item (save-and-stay hidden) | **KAN-144** (UX-17 quick entry) | Owner ideas: an extra "Next" button; a hint after 3 items |
| 2 No "what to buy" view; Low and Out not collected | **KAN-93** (UX-03 filter), **KAN-144** | Owner idea: "add all Low/Out to the shopping list" |
| 3 Reuse last week's list | **KAN-144**; conflicts with **KAN-136** | KAN-136's "Clear completed" removes the reuse source |
| 4 Draft lost on Back | none | Candidate for a new ticket (owner decides) |
| 5 Status chip affordance | **KAN-97** (UX-07 first use) | Chevron or "Change" cue always visible |
| 6 Keyboard refocus after return | none | Related to KAN-135 (return to app) |
| 7 Mark all bought | none | Neighbour of KAN-136 |
| 8 Landing tab and empty state | **KAN-97** | |
| Category chips cut off; uncategorised items show "Other" (B, E) | **KAN-120** (form polish) | Hypothetical; didn't block |

## 6. Suggested changes, ranked by user impact and effort

| Rank | Change | Impact | Effort | Evidence |
|---|---|---|---|---|
| 1 | **"Add all Low/Out" on the Shopping tab** (skip entries already open, as KAN-138 does; show what was added) | High: fixes the missed items and makes the pantry worth keeping | M | B |
| 2 | **Add Item keeps the form open after saving; "Done" closes it.** Alternatives: a visible "Next" button, or a hint after 3 items | High for entry | S–M: reset the name and the validation state after saving; decide what happens to category and location; check that single-item users aren't surprised | B |
| 3 | **Rethink KAN-136 before package C:** completed entries get "Put back on list" (one or all) next to, or instead of, "Clear completed" | High for weekly use | M | C |
| 4 | Keep the Add Item draft, or confirm before discarding it | Medium | S–M | E |
| 5 | Status chip always shows that it is tappable | Medium | S | B, D |
| 6 | Don't refocus the shopping input after returning to the app | Low–medium | S | E |
| 7 | "Mark all bought" | Low–medium | S | C |

## 7. Recommendation

- **Smallest meaningful improvement:** rank 2. Add Item stays open after saving, and the existing secondary button ("Done") closes it. It removes most of the round-trip cost of entering several items with no new screen and probably no new text. It doesn't fix the bigger gaps (rank 1 and rank 3).
- **The improvement that moves PantryFlow towards the promise:** "my list in seconds" is ranks 1 and 3 together. Fill the shopping list from the pantry (Low/Out) and from the last purchases. That is also what KAN-144 should decide.
- **Finding 3 is decided:** KAN-136 keeps reuse (put back, one or all) next to a deliberate removal.
- **Correction of an earlier assumption:** typing new shopping items was already quick (scenario A: 4 items with about one action each). Autocomplete is probably less urgent than **reusing information the app already has**: pantry status (rank 1) and last purchases (KAN-136 "put all back").
- **Real testers:** confirm these AI observations with the five beta testers (KAN-144's questions) before building rank 1 or rank 3.
