# PantryFlow — AI-simulated usability re-run after the small UX package (2026-12-05)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once**, so a difference from earlier runs can be chance.
> - **Times:** they include model thinking and are not human task times.
>
> The findings are hypotheses about real users and need confirming with human testers.

**Status:** report for owner review. The owner asked for "another user scenario emulation run with all A to K scenarios" after the small UX package (PR #177).

**Earlier runs:** this compares with the [re-run of 2026-12-04](2026-12-04-usability-rerun.md), using the same method.

**What this run changed:** nothing in the app code, the hosted system, Google Play or Jira.

**Local evidence:** screenshots, action logs, prompts, the device tool, the run log and a screenshot tour (English, German, font 2.0) are on the owner's machine in `Documents/PantryFlow-screenshot-tour-2026-12-05/`. They are not committed.

## 1. Environment and tested build

- **Build:** main at `0679be4` (#177 merged). The installed test build `com.pantryflow.test` 0.1.3 (x86_64, release mode, debug-signed) was built from `a934479` for the package's Maestro run. There is no app-code difference between `a934479` and `0679be4`: the later commits change only a Maestro flow and documentation.
- **Maestro baseline:** not rerun. The package run on the same APK passed the full local suite (14 flow runs, 12 distinct flows) on 2026-12-04.
- **Device and method:** the same as on 1 and 4 December.
  - Emulator `pf_kan131_api35` (API 35, 1080×2400, animations on) against local Supabase through the e2e proxy.
  - One fresh, blind Sonnet evaluator per scenario, with a fresh app state and seeded data before each.
- **Scenarios A–K:** the same prompts, seeds, font scales and budgets as on 4 December; only the evidence path differs.
  - **I** ran with the mail watcher from the start (4 December: run I2), so the first link was followed within about a second of its arrival.
  - **G** switched the proxy's faults on at the participant's 20th action and off at the 45th (23:45:37–23:47:19).
  - **K:** the device log was cleared first and searched for crashes afterwards.
- **One change in delivery:** each evaluator read its prompt from a file instead of receiving it inline. The text is the same.

**Harness limits:**
- **The 1.5 s settle wait was not exercised.** The device tool needs at least about 2 s per command, so successive ticks were never closer than 2.2 s (C: 2.2–3.2 s). The hold that KAN-203 added protects ticks made within 1.5 s; this run shows only that rows still move between slower ticks.
- **Screenshots inside the hold show the old layout.** `screen` captures the image right after the previous tap, often inside the 1.5 s hold. F's screen-021 shows Coffee ticked but still in place. The evaluator then tapped Ice cream's old position about 8 s later and ticked Flour, which had moved up. H made the same kind of mistake once. A person sees the row move, so this is mostly a tool artifact.

## 2. Results compared (counts after sign-in)

| Scenario | Done (4 Dec → today) | Taps | Typed (chars / entries) | Screens | Main observation today |
|---|---|---|---|---|---|
| **A** Quick shopping | yes → **yes** | 4 → 2 | 23/5 → 19/4 | 7 → 4 | Milk, Bread, Eggs and Butter typed back to back with Enter: **no merge** (4 Dec: "breadeggs") |
| **B** Pantry + what to buy | yes → **yes** | 30 → 25 | 61/9 → 44/7 | 26 → 22 | Five items in Add Item without a merge (4 Dec: "KetchupLentils"). Restock through the status question and two cart icons |
| **C** Repeat shopping | yes → **yes** | 12 → 10 | 0 → 0 | 10 → 9 | 8 taps ticked 8 items (4 Dec: 3 taps ticked 2). "Put all back on the list" rebuilt the list in one tap |
| **D** Unfamiliar user, German | yes → **yes** | 8 → 9 | 0 → 0 | 8 → 9 | Unchanged. Settings found at once; the status badge found through its arrow |
| **E** Interrupted workflow | partial → **partial** | 11 → 11 | 36/4 → 36/4 | 14 → 13 | Unchanged, by design (see 4 December, §4) |
| **F** Weekly loop | yes → **yes** | 26 → 30 | 4/1 → 13/3 | 23 → 19 | No "Add low and out items" button appeared mid-shop after ticking (screen-021; 4 Dec it did). One wrong tick from a stale screenshot (harness) |
| **G** Bad connection | yes → **yes** | 16 → 17 | 3/1 → 0 | 21 → 19 | Unchanged: "Still saving…" for more than 14 s, the result dialog only after a pull, and "Could not load the shopping list." stayed after recovery |
| **H** German, font 1.3 | yes → **yes** | 31 → 33 | 13/3 → 13/3 | 28 → 28 | The loop works in German. Two own stale-screen taps. The category line is cut ("Obst & Gemüse · Sp…") |
| **I** Forgot password | yes → **yes** | 15 → 15 | 150/7 → 150/7 | 16 → 17 | First link worked. The email still has to be typed again after the change |
| **J** Filters, font 2.0 | yes → **yes** | 13 → 16 | 0 → 0 | 19 → 19 | Shopping categories through the new Filters sheet (Dairy) without hesitation. Two filters now say "No items match all selected filters" |

I's counts start at the first command, because sign-in is part of its task. A, B and C changed mostly because nothing had to be repaired.

## 3. What the package changed, as seen on the device

- **KAN-202, fast entry:** no merge in A or B, in either form. The one merge of this run (K, "BreadJam") has a different cause; see finding 1.
- **KAN-203, rows and the restock button:** the restock button no longer appears in the middle of a trip (F screen-021). Rows still move after the hold, which the harness could not tap faster than.
- **KAN-195, shopping Filters:** J chose Dairy in the Filters sheet, ticked the four entries and cleared the filter. The button appears only when the list has at least two categories (`shopping.tsx` line 125), so A–E never showed it. Their seeded entries carry no category.
- **KAN-205, combined filters:** J got "No items match all selected filters" with "Low or out" plus Produce, and found the cause.
- **KAN-204, Back on dialogs:** K pressed Back with "Clear completed items?" open; it closed without clearing. Nothing hung.
- **KAN-178, discard guard on the shopping item:** not reached by any evaluator.

## 4. Findings, ranked by user impact

Every finding below was checked in the source, the database or a screenshot. "Candidate" means the change needs an owner decision.

1. **A failed Add Item save can still merge with the next name** (K, new, verified in the database).
   - K typed "Bread", Enter, "Jam", Enter, "Salt", Enter, 0.2–0.6 s apart. "Bread" already existed, and the local save failed in under 0.5 s.
   - KAN-202's failure rule then puts the failed name back into the empty field, so that nothing typed is lost (`add-item.tsx`, failure branch). "Jam" was typed onto it, and the next Enter saved **"BreadJam"** (23:56:54). "Salt" also existed, so it came back with the error.
   - **Why it matters:** on mobile data a save fails more slowly, so the next name usually starts in an empty field and the existing rule applies. A duplicate name is the likeliest failure, and it is common (a user adds "Milk", which is already there).
   - **Candidate:** when the failed name returns, select it, so the next keystroke replaces it while the error explains why. Alternatively, don't restore a name that failed as a duplicate. No new text.
2. **A load error stays after the connection is back** (G, unchanged since 4 December). "Could not load the shopping list." stayed after the outage, and the In Stock result dialog appeared only after the participant pulled to refresh.
   - **Candidate** (4 December, finding 5): say that pulling retries, and retry when the app returns to the foreground. Needs a new text.
3. **The bulk "Add low and out items" is found only on the Shopping tab** (B, F). Both evaluators worked from the Pantry, added the Low items one cart icon at a time and reported "no add-all". The button exists on the Shopping tab (K and J saw it).
   - **Candidate:** a short line under the Pantry's "Low or out" result pointing to it, or the same action there. Needs a new text or a design decision.
4. **At font 2.0 the "+" button covers the cart icon of the row at the bottom edge** (J screen-009, verified). Scrolling moves the row out from under it. Whether the last row in the list can be scrolled clear of it was not checked.
   - **Candidate:** bottom padding under the list equal to the button's height, if it is not there already.
5. **Smaller items, unchanged:**
   - names longer than 120 characters are cut without a message (K);
   - the email is not carried into sign-in after a password change (I);
   - the search keyboard hides the tab bar, so a tap for Settings typed "." (I);
   - the category line is cut at font 1.3 (H);
   - Sign Out has no confirmation (D, I);
   - there is no "mark all as bought" (C, J; owner: later).

## 5. Scenario K: careless user

- **No crash and no ANR** in the device log; no data was lost or duplicated, except "BreadJam" (finding 1) and "Eggs." (a stray "." from a mis-tap on the keyboard).
- **Handled well:** triple taps on Sign In, Add and "Add low and out items" created nothing twice; Back on an open dialog; duplicate and blank names on the shopping list; leaving the app for 5 s; quick tab switches.
- **Not checked:** K's "DISCARD left the form open with 'TT'". The evaluator itself suspects its own keyboard swipes; no defect is claimed.

## 6. Recommendation

- **Before the 0.1.3 AAB:** finding 1 is the only new item. **Owner 2026-12-05: fix it before the AAB**, in its own small PR with tests and one Maestro run.
- **Later:** findings 2–5 as tickets, with the new texts for owner approval.
