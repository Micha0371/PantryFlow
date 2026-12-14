# PantryFlow — AI-simulated usability runs for the MR-P5 candidate (2026-12-14)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet 5.5), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once**, so a difference from earlier runs can be chance.
> - **Times:** they include model thinking and are not human task times.
>
> The findings are hypotheses about real users and need confirming with human testers. They fill no study results file.

**Status:** report for owner review. MR-P5 (participant readiness, KAN-266 and KAN-245) asked for the candidate's behaviour to be re-qualified for the studies. The owner decided on 2026-12-14 to fix the tool's log capture first and then run three scenarios that map to the study tasks.

**Earlier runs:** this follows the [re-run of 2026-12-05](2026-12-05-usability-rerun.md). It is the first use of the maintained tool from #180 (`pantry-flow/scripts/usability/`) on a candidate build, so its numbers are not directly comparable with the earlier ad hoc kit.

**What this run changed:** nothing in the app code, the hosted system or Google Play. The pull request with this report also fixes the tool (KAN-292). The Jira ticket KAN-292 was created with the owner's go.

**Local evidence:** each run's directory (`.verification/usability/<run>/`: `participant.md`, `actions.jsonl`, screenshots, `device-logcat.txt`, `observer.md`, `result.json`) is on the owner's machine. Scenario D's evidence sits with Task 19b's records instead, with its hand-captured log as `device-logcat-agent-capture.txt`. None of it is committed.

## 1. Environment and tested build

- **Build:** the local test APK `com.pantryflow.test` 0.1.4 built from `dffbce3` for I-c Task 19b, sha256 `ae9c3452e4a686dc4bba7bde22c0aff9167e54c2efb35cc678e8af8fb822e7ca`. The tool recorded the same hash for every run. `dffbce3` is the commit planned for the release AAB 0.1.4 (6). That AAB has not been built yet, so these runs qualify the commit's behaviour, not a Play artifact.
- **Maestro baseline:** not rerun. The full local suite passed on the same APK on 2026-12-14 (13 flows, 19 passed, 0 failed, as recorded in Task 19b's run log). `android-relevance` from `dffbce3` to `4abd93b`: false.
- **Device and method:** emulator `pf_kan131_api35` at CI size (1080×1920, 420 dpi), local Supabase through the tool's proxy. One fresh, blind Sonnet participant per scenario (observer label `claude-sonnet-5-5-default-blind`), started with only the generated `participant.md` and the runbook's handoff text.
- **Tool:** the branch of this pull request (KAN-292 fix) at `4abd93b` plus the fix. Before the fix, scenario D (run `d-19b-dffbce3-1`, Task 19b) ended "incomplete" with "Diagnostic capture failed": its logcat was about 1.35 MB and the tool read device output with Node's 1 MiB default buffer. After the fix all three runs wrote their logcat (1.9 to 2.9 MB) and ended "completed".

## 2. Results

| Scenario (study task) | Done | Commands / budget | Taps | Screens | Data checks | Crash in logcat |
|---|---|---|---|---|---|---|
| **D** Unfamiliar user, German, privacy (Task 19b, before the fix) | yes | 32 / 60 | 12 | 14 | 5 / 5 | none (checked by hand; tool capture failed) |
| **B** Pantry update and what to buy (inventory, Low/Out, shopping list) | yes | 82 / 90 | 33 | 36 | 6 / 6 | none |
| **G** Weekly loop on a bad connection (complete while shopping, update pantry, recover) | yes | 63 / 110 | 23 | 29 | 5 / 5 | none |
| **E** Interrupted workflow (interruption and return) | partial (facilitator's task judgement; tool status completed) | 51 / 70 | 17 | 20 | 5 / 5 | none |

Counts are the tool's, from the first command. "Crash in logcat" is the tool's check plus a facilitator search for `FATAL EXCEPTION` and `ANR in`.

## 3. Observations, verified at the source

Every participant claim below was checked against the run's screenshots or the code at `4abd93b`. Claims that did not hold are listed as such.

- **B: pantry update and shopping list worked as asked.** Five items added in Add Item, which stays open with "Added: …" between entries. Coffee and Rice set to Low, Ice cream to Out. Each change offered "Add to shopping list?" and the participant added all three. "Add low and out items from your pantry" then added Flour and Yogurt (screen-082).
- **B: categories are below the keyboard in Add Item.** At 1080×1920 and font 1.0, with the name field focused, only the line "Category and location are optional." is visible above the buttons (screen-014). All five items kept the default "Other · Pantry". Confirmed.
- **G: under a bad connection the "Mark bought items as In Stock" action never appeared.** The participant ticked all four items, then set each pantry item to In Stock by hand, because "ticking items off in Shopping did not change the pantry". The bulk action exists (KAN-150). `bulkActionPlans` hides every bulk action while the pantry or list data is stale (`lib/pantry-shopping.ts`), and the pantry was showing "Your pantry couldn't be loaded, so adding from it is unavailable" while the faults were on (screen-040), which is consistent with the button being hidden then. After the participant's manual changes nothing was left to mark, so the button stayed hidden (screen-063). The participant's claim that there is no such action is wrong. The observation that the shortcut disappears on a bad connection is right, and by design.
- **G: one pantry error outlived the fault window.** Faults ran from the 20th to the 45th command. At command 60, after a pull on the empty "Low or out" view, the Pantry still showed "Could not load items." (screen-061, about 6 s after the pull). The Shopping errors had cleared by command 63. A pull bypasses the refresh throttle (`hooks/household-list.ts`), so the pull either did not register on the empty view or the read still failed. One screenshot could not decide which; the manual check below settled it.
- **E: the interrupted Add Item can only be left by discarding.** Back from a half-filled Add Item shows "Discard this item?" / "What you entered will be lost." (screen-019). The participant discarded, checked Shopping and re-entered Pasta sauce. Text typed into the shopping field survived 30 s and 60 s in the background. This is the same result, by design, as on 2026-12-04 and 2026-12-05.
- **Sign-in at CI size.** With the keyboard open, the Sign In button is hidden below the keyboard (B screen-007). Once the keyboard closes it is enabled (B screen-009). B and G reported the button as "disabled"; it was hidden, not disabled. D (Task 19b) saw the same layout. E reported the button as disabled while a field was empty; its screen-001 is consistent with that.
- **Wrong claim, B:** "the Add to shopping list? dialog does not say which action it follows." It names the item (screen-048: "Add to shopping list?" / "Coffee").
- **Protocol deviation, E:** after screen-017 the participant chose taps from the element lists without opening the screenshots. Its results are still valid for the data checks. Its screen descriptions after that point rest on element text.

## 4. Manual check of the leftover pantry error (owner request, 2026-12-14)

Run `g-check-1`, an informed facilitator smoke test (not blind, aborted on purpose), same APK and fault schedule as G:

- During the faults Pantry showed "Could not load items." and Shopping both load errors.
- After the faults ended, the Pantry error stayed for more than 100 s through three bridge `pull` commands: on the search no-match view, on the non-empty list, and on the list with the keyboard closed.
- One direct swipe inside the list (adb, outside the bridge, from y 850 to 1550) cleared it at once (screen-076).

Causes, from the code at `4abd93b`:

1. **Harness:** the bridge `pull` runs from 25% to 75% of the screen height. At 1920 px it starts at y 480, which on Pantry is the search field, outside the `FlatList` that owns the `RefreshControl`. So the bridge's pull does not refresh the Pantry list. This explains G's screen-061 and makes earlier "pull did not help" observations on Pantry unreliable. Candidate for a harness change (start the pull inside the list area).
2. **App:** the "No matching items" views (`pantry-filter-no-match`, `pantry-search-no-match`) are plain views without a `RefreshControl`, while the error above them says "Pull down to try again." A person on such a view cannot pull to retry; returning to the tab re-reads, because a refresh error bypasses the throttle (`hooks/household-list.ts`). A small defect candidate next to KAN-206 (Fertig), for the owner's triage.

## 5. Recommendations (not tickets)

1. **Triage the two causes above** (owner's call): a harness pull that starts inside the list, and pull-to-refresh or a retry button on the no-match views.
2. **Say why the bulk actions are gone while data is stale.** On a bad connection a user who ticks items does not learn that "Mark bought items as In Stock" will come back once the list loads. A hint is a product idea for the owner, not a defect.
3. **Category and location in Add Item at small heights.** A real-user study (KAN-98/99) should watch whether people scroll to them. No ticket from one AI run.

## 6. Harness notes

- **KAN-292 fix verified on the device:** logcat of 2.9 MB (B), 2.8 MB (G) and 1.9 MB (E) captured, no "Diagnostic capture failed".
- **One rejected command per run** (screen changed between observation and tap), as designed.
- **The tool is in use:** the owner's condition from 2026-12-05 ("the next re-run uses it, one scenario first; if not used, propose removing it") is met by D (first use) and this subset. No removal is proposed.
