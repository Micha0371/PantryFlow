# PantryFlow — AI-simulated usability re-run after packages C–E (2026-12-01)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once** per run, so a difference between the two runs can be chance.
> - **Times:** they include model thinking and are not human task times.
>
> The findings are hypotheses about real users and need confirming with the beta testers (KAN-144 questions).

**Status:** report for owner review. Compared with the first pilot in [2026-12-01-usability-pilot.md](2026-12-01-usability-pilot.md), using the same method. No app code, hosted system, Google Play or Jira was changed by this run. The evidence (screenshots, action logs, prompts, the device tool, the seed script and the run log) is kept locally in the ignored folder `pantry-flow/.verification/usability-rerun-2026-12-01/`.

## 1. Environment and tested build

- **Source:** main at `8be441b` (packages A–E merged). The test build `com.pantryflow.test` (x86_64, release mode, debug-signed) was built from `1ca6d53`, which has the same tree as that merge.
- **Device, backend and method:** the same as the first pilot.
  - Emulator `pf_kan131_api35` (API 35, 1080×2400).
  - Local Supabase through the e2e proxy.
  - One fresh, blind Sonnet evaluator per scenario, given only a profile, a task, screenshots and a user-level element list.
  - The evaluator drove the device through the same `tools/ui.py`, with a fresh app state and seeded data before each scenario.
- **Scenarios A–E:** word for word the same as the first pilot (only the evidence path differs), with the same seeds: A empty, B pantry25, C lastweek, D pantry25, E empty.
- **New scenarios F, G and H** (no baseline; owner 2026-12-01):
  - **F, weekly loop.** Week 1: plan the trip from the pantry, tick everything off, mark it as at home again. Week 2: record Milk and Eggs used up and Bread running low, then prepare the next list. Seed `weekly`: pantry25 with Coffee Low and Ice cream Out; Yogurt and Flour already Low.
  - **G, bad connection.** Week 1 of F. The local proxy's faults switched on at the participant's 20th action and off at the 45th (21:21:13–21:23:26): pantry and shopping reads failed, and pantry status writes were delayed. The participant was only told the connection is "often patchy".
  - **H, German and large text.** F with the account language German (seed `weekly-de`) and font scale 1.3.

**Limits beyond the first pilot's:**
- The emulator lost its network twice during setup. It was fixed before each run (restart, or airplane mode off and on), so no scenario ran without a network.
- Scenario D was aborted once when the emulator process vanished right after setup, and was run again from a fresh reset.
- The evaluator in F looked at only 2 screenshots and otherwise worked from the element lists.
- In G the participant never pulled to refresh during the outage, so failed-read handling was not exercised.

## 2. Results compared (counts after sign-in)

| Scenario | Done (pilot → re-run) | Taps | Typed (chars / entries) | Screens looked at | Main observation in the re-run |
|---|---|---|---|---|---|
| **A** Quick shopping | yes → **yes** | 2 → 2 | 19/4 → 19/4 | 4 → 5 | Unchanged. The landing tab is still Pantry, and its empty state doesn't point to the shopping list |
| **B** Pantry + what to buy | partial → **yes** | 27 → 27 | 48/8 → 54/8 | 17 → 24 | Add Item stayed open for the 5 new items. "Add low and out items from your pantry" found Yogurt and Flour, which the pilot missed ("Added: 2 / Already on the list: 3") |
| **C** Repeat shopping | partial → **yes** | **21 → 10** | 0 → 0 | 13 → 7 | "Put all back on the list" rebuilt next week's list in one tap (the pilot needed 8 un-ticks) |
| **D** Unfamiliar user, German | yes → **yes** | 8 → 9 | 0 → 5/1 | 8 → 9 | The status chip was found and used directly. "Leer" for "used up" was still inferred |
| **E** Interrupted workflow | partial → **partial** | 10 → 14 | 36/4 → 36/4 | 14 → 15 | No silent draft loss: leaving Add Item asked "Discard this item?". There is still no way to keep a draft while checking the shopping list. After 60 s in the background the keyboard no longer covered the tab bar |
| **F** Weekly loop (new) | — → **yes** | 27 | 9/2 | 24 | The whole loop works: restock ("Added: 4"), tick off, "Marked as In Stock: 4", next list Bread/Eggs/Milk only. 0 items missed, 0 offered twice |
| **G** Bad connection (new) | — → **yes** | 12 | 0 | 23 | The outage hit "Mark bought items as In Stock": only a spinner for about 30 s with no text, then success. The participant couldn't tell slow from hung |
| **H** German, large text (new) | — → **yes** | 30 | 13/3 | 26 | The whole loop worked in German at 1.3. Truncated names ("Canned tomat…", "Obst & Gemüse · Sp…"). The sign-in screen is English before sign-in, which follows the phone's language |

## 3. Pilot findings: what changed

| Pilot finding | Delivered by | Re-run evidence |
|---|---|---|
| 1 Round trip per item | KAN-145 (package D) | B: the form stays open, "Added: Honey" then the next item |
| 2 Low/Out never surfaced | KAN-146, KAN-151 (D) | B: Yogurt and Flour found; F, G, H: restock listed all Low/Out items |
| 3 Reuse only by un-ticking | KAN-136 (C) | C: one tap |
| 4 Draft lost on Back | KAN-147 (D), KAN-157 (E) | E: the discard dialog appears; the loss is now a deliberate choice |
| 5 Status chip not recognisable | KAN-148 (D) | B, D, F, H used it, though the first tap after search sometimes only closed the keyboard (B). One evaluator (H) still called it "a bordered box that does not look like a button" |
| 6 Keyboard over the tab bar | KAN-149 (D) | E: after 60 s in the background the field was unfocused |
| 7 No "mark all bought" | — (owner: later) | C, F: still 1 tap per item; noted again |
| 8 Landing tab and empty state | KAN-97 (planned in F) | A: unchanged |

## 4. New or remaining friction

1. **A long write shows only a spinner** (G). On a slow connection "Mark bought items as In Stock" showed a spinner for about 30 s with no text. **Related:** KAN-161 (UX-32, writes on a hung session, package F). Candidate: a "still saving…" hint after a few seconds, which needs a new text.
2. **Results don't name the items** (B). "Added: 2 / Already on the list: 3" — which ones? Candidate: list the names in the result.
3. **"No category" silently means "Other"** (B, E). New items land in Other, and the form doesn't say that category and location are optional. **Related:** KAN-120, KAN-156.
4. **Category and location chips cut off** at the right edge (E) and names truncated at large text (H). **Related:** KAN-120.
5. **Completed entries stay after "Mark In Stock"** (F, H). Users clear them by hand for the next week, and three buttons under COMPLETED make it unclear which one "finishes the trip" (G). Candidate: clearer order or wording, or an optional "clear after marking".
6. **The Pantry tab keeps its scroll position** (G, and the "different list" impression in D after the language switch). Same data and order, but returning to the tab doesn't start at the top.
7. **Finding items to update** (F, H): search, then clear and refocus it for each item. **Related:** KAN-93 and KAN-154 (filters, package G).
8. **Smaller items:**
   - the Sign In button is disabled with no hint until both fields are filled (D);
   - sign-out has no confirmation (D);
   - "Done" next to "Add Item" could look like a second save (E);
   - every result dialog needs an extra DONE tap (F).

## 5. Recommendation

- **Packages C–E delivered on the pilot's main findings.** B and C went from partial to complete; C needed half the taps; F, G and H completed the whole weekly loop without missing or duplicated items. E is the only partial one, and its remaining gap (keeping a draft while switching tabs) was a deliberate scope choice.
- **For the 0.1.1 build:** nothing found here blocks it. No crash, no data loss, no error message in any scenario.
- **For package F,** in addition to KAN-97, KAN-120, KAN-156, KAN-160, KAN-161 and the E6 follow-up, the strongest candidates are:
  - items 1 (a "still saving" hint, with KAN-161);
  - 2 (name the items in result dialogs);
  - 3 ("no category = Other" hint).

  Each needs owner approval for new texts.
- **Real testers:** confirm finding 1 (the long spinner) and the weekly loop (F) with the beta testers before investing more.
