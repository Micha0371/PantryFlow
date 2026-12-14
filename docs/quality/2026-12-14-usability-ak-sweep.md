# PantryFlow — AI-simulated A–K usability sweep on origin/main 1f4407a (2026-12-14)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet 5.5), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once**, so a difference from earlier runs can be chance.
> - **Times:** they include model thinking and are not human task times.
> - **Gate:** AI runs do not count as gate G2 (owner, MR-P5 A4).
>
> The findings are hypotheses about real users and need confirming with human testers. They fill no study results file.

**Status:** report for owner review. The owner asked on 2026-12-14 for a full A–K sweep on the current candidate, because only B, D, E and G had run on `dffbce3` (D for Task 19b, B, G and E for MR-P5). This sweep gives broad regression evidence before I-c Task 20.

**Earlier runs:** [2026-12-04](2026-12-04-usability-rerun.md), [2026-12-05](2026-12-05-usability-rerun.md) (ad hoc kit) and the [MR-P5 runs](2026-12-14-usability-rerun.md) (B, G, E on `dffbce3` with the maintained tool). Only the MR-P5 runs used the same tool, so the comparisons with 4/5 December are about behaviour, not numbers.

**What this sweep changed:** nothing in the app, the tool, the hosted system or Google Play. The proposal in §5 was created afterwards as KAN-297 (TEST-18), with the owner's go.

**Local evidence:** `.verification/usability/<run>/` for runs `a-ak-1` … `k-ak-1` (participant.md, observer.md, actions.jsonl, screenshots, device-logcat.txt, result.json) on the owner's machine. None of it is committed.

## 1. Environment and tested build

- **Commit:** origin/main `1f4407a` (owner's choice 2026-12-14). Its app code differs from `dffbce3`, the source of the 0.1.4 (6) AAB, by KAN-294 (Pantry no-match views pullable). The tool includes KAN-293 (bridge `pull` starts inside the list).
- **Build:** local test APK `com.pantryflow.test` 0.1.4 (6), built with `npm run e2e:build`, sha256 `8c7040cae002176612e81b2d707035f397db6075ddfaaa7ebf8216dbb3a9a140`. The tool recorded the same hash for all 11 runs.
- **Device:** emulator `pf_kan131_api35`, cold boot, 1080×1920, 420 dpi, animations off, 3-button navigation. Local Supabase through the tool's proxy.
- **Participants:** one fresh, blind Sonnet agent per scenario, observer label `claude-sonnet-5-5-default-blind`, started with only the generated `participant.md`, the command prefix and the runbook's handoff text. From B on the prompt added "open every screenshot image you take, not only its element list"; from I on, "one bridge command per tool call" (A skipped the images, H chained commands). K was also asked to record each burst's duration.
- **Maestro baseline:** not rerun (no app change in this package).

## 2. Results

| Scenario | Done (facilitator) | Commands / budget | Rejected | Taps | Screens | Data checks | Crash in logcat |
|---|---|---|---|---|---|---|---|
| **A** First use, shopping list | yes | 26 / 60 | 0 | 5 | 9 | 4 / 4 | none |
| **B** Pantry upkeep | yes | 74 / 90 | 1 | 28 | 32 | 6 / 6 | none |
| **C** Returning shopper | yes | 34 / 70 | 0 | 13 | 16 | 4 / 4 | none |
| **D** Unfamiliar user, German | yes | 34 / 60 | 1 | 12 | 14 | 5 / 5 | none |
| **E** Interrupted parent | partial (by design) | 51 / 70 | 0 | 18 | 22 | 5 / 5 | none |
| **F** Weekly shop | yes | 72 / 130 | 1 | 31 | 33 | 6 / 6 | none |
| **G** Weekly shop, network faults | yes | 67 / 110 | 3 | 23 | 30 | 5 / 5 | none |
| **H** German UI, font 1.3 | yes | 88 / 130 | 1 | 32 | 40 | 7 / 7 | none |
| **I** Password recovery | yes | 49 / 70 | 2 | 15 | 18 | 5 / 5 | none |
| **J** Filters, font 2.0 | yes | 60 / 90 | 1 | 20 | 28 | 5 / 5 | none |
| **K** Rapid-tap stress | yes (most probes) | 89 / 100 | 1 | 46 | 33 | 3 / 3 | none |

All 11 runs ended `status: completed`, `protocolValid: true`, `dataChecksPassed: true`, `crashObserved: false`, with an observer report. Counts are the tool's. "Crash in logcat" is the tool's matcher; it does not prove the absence of crashes.

**Protocol notes.** By their own reports, A opened only its first screenshot and worked from element lists; E (5 screens) and I (2 screens) did so in part. Their data checks stand; their screen descriptions after that point rest on element text. H sent several commands per tool call; `actions.jsonl` shows no command gap under 0.5 s, so they ran one at a time. F once typed after a rejected tap without a new screen; the text went into the still-focused search field.

## 3. Observations, verified at the source

Every claim below was checked against the run's screenshots, `actions.jsonl` or the code at `1f4407a`, except where it is marked as the participant's own account. Claims that did not hold are listed as such.

**Tool fix confirmed on the device**

- **G: a pull that starts inside the list clears the Pantry error (KAN-293, usability bridge pull start point).** Faults ran from the 20th to the 45th command. The two Shopping pulls (steps 29 and 33) fell inside that window, so their errors stayed, as expected. The first Pantry pull after the window (step 46, on the non-empty "Low or out" list, started inside it at y 677) cleared "Could not load items." within 5 s (screen-048, taken after `wait 5`). In MR-P5 the error outlived 100 s and three bridge pulls, which that report traced to the bridge pull starting on the search field. So this confirms the tool fix, not an app change. KAN-294 (no-match views pullable) was not exercised: no pull ran on a no-match view.

**Works as intended**

- **F/H: "Mark bought items as In Stock" works in a normal weekly loop**, in English (F screen-034/036: "Pantry updated / Marked as In Stock: 4 …") and in German at font 1.3 (H screen-048/050). G restocked by hand because it ticked the items during the faults, when bulk actions are hidden while data is stale (by design, as in MR-P5).

**Unchanged, known**

- **Sign In is hidden by the keyboard at 1080×1920** (A screen-007, also B, C, D, E, I, K). The participants closed the keyboard with Enter or Back. Enter on the password field never submitted. Same as MR-P5 ("hidden, not disabled").
- **E: leaving a half-filled Add Item means "Discard this item?"** (by design, as on 4/5 December and in MR-P5). The shopping field kept "Coffee fil" through `background 30`, and Coffee filters survived `background 60`.
- **H/B: no bulk "add low items" seen from the Pantry.** H added all four Low/Out items with the Pantry cart icons before opening Einkauf, so the Shopping tab's "Add low and out items from your pantry" never appeared (H screen-027). The button is visible on the Shopping tab in K screen-043. This is KAN-214 (bulk add found only on the Shopping tab, Backlog).
- **H: the sign-in screen is English before sign-in** (screen-001); the German preference belongs to the account. Known since 1 December ("follows the phone's language").
- **I: the email has to be typed again after the reset** (KAN-207, carry the email between sign-in and reset, Backlog). Sign Out has no confirmation (KAN-217, Sign Out confirmation, Backlog). A tap meant for a tab hit the keyboard's "." key with the search keyboard open (I screen-032/034; KAN-209, keyboard hides the tab bar, Backlog).
- **J: "Produce" had to be inferred for "fruit and vegetables"** (KAN-210, English label "Produce", Backlog). "Low or out" plus a category gives "No items match all selected filters" (screen-031), the text added by KAN-205 (filters-combine message, Fertig); J understood it and turned "Low or out" off.
- **K: keyboard after returning from the background.** After `background 5` the keyboard reopened over the tab bar with focus in the shopping field (screen-048). The participant's tap meant for the Pantry tab hit the "," key (screen-050), and it then tapped Add itself, so a "," item was added. Related to KAN-209.

**Stress (K)**

- Bursts, as recorded by the tool (the participant saw no output): Sign In 3 taps in 461 ms; a pantry cart icon 3 in 352 ms and 2 in 244 ms; Shopping Add 4 in 406 ms; a checkbox 3 in 298 ms; CLEAR 3 in 340 ms; Add Item 4 in 395 ms; DISCARD 3 in 390 ms. The participant asked for 30–100 ms intervals, but the bursts took about 100–155 ms per tap (elapsed time divided by taps), so this is a fast-repeat test, not a sub-100 ms one.
- **Long name** (shopping list; the card asks for about 200 characters, 215 were typed): accepted and shown on two lines ending in "…" (screen-043). Whether the stored name stopped at the 120-character limit (KAN-208, names cut at 120 characters without a message, Fertig) is not visible there and was not checked.
- Each produced one result: one Bananas entry, one shopping add, one "banana" pantry item. Duplicates were refused in both lists, also case-insensitively ("bananas"). A spaces-only name kept Add disabled. Back on "Clear completed items?" closed it with no change. Back on the Pantry list left the app, and the relaunch kept the session.
- The participant's "Pasta stayed on the list after 2 taps, so taps are debounced" is a hypothesis: only the final state was seen.
- **Open question for the owner, not a finding:** a punctuation-only name ("," above) is accepted as a shopping item.

**Claims that did not hold**

- **D:** "categories stayed in English after switching to German". Categories and locations are German ("Getreide · Speisekammer", "Obst & Gemüse", screen-019); only the item names, which are user data, are English. The search field reads "Artikel suchen", not "Vorrat durchsuchen".
- **K:** "screen-048 did not show the keyboard". It does.
- **J and H:** "swipe down does not scroll back up" as an app problem. Most likely the tool; see §4.

## 4. Harness finding (inferred): `swipe down` starts above the list at large font sizes

`ui.cjs` `swipe` uses fixed screen fractions: `down` moves from 30% to 70% of the height (y 576 to 1344 at 1920 px). KAN-293 moved only `pull` into the scroll container. `swipe` does not log its start point, so the cause below is inferred from the code and the screenshots; the TEST-18 device check would confirm it.

- **J (font 2.0):** the Pantry chip row ("Low or out", Filters) spans about y 470–600 (screen-017), so every `swipe down` (steps 16, 18, 24) most likely started on the chips, and the list did not move. `swipe up` starts at y 1344, inside the list, and worked.
- **H (font 1.3):** the Einkauf Filter chip sits at about y 540 (screen-027); H reported the same and used `pull` instead.

Effect: J could not scroll back and worried that a fifth Low item was skipped; its data checks passed. Earlier "cannot scroll back up" reports at large fonts may be unreliable for the same reason.

## 5. Ticket proposals

1. **KAN-297 (TEST-18): usability bridge `swipe` starts inside the scroll container** (created as KAN-297 on 2026-12-14 with the owner's go). Subtask under KAN-88, labels `pantryflow slice-3 engineering testing p3 usability-ak-sweep-2026-12-14`. Like KAN-293: `swipe up/down` start and end inside the vertical scroll container found in the UI dump (same ranking as `pull`) and fall back to the fixed path only without one; the action log records the start. Fixtures from real dumps (Pantry with chips at font 2.0, Einkauf at 1.3), a negative control for the fallback, a device check that `swipe down` scrolls J's filtered Pantry back up, and a runbook line.
2. **No new app tickets.** Every app observation is already ticketed (KAN-207, 209, 210, 214, 217) or by design. The punctuation-only name is a question for the owner.

## 6. Harness notes

- **The tool held up across 11 runs:** no infrastructure error, all cleanups completed, the APK hash was stable, the fault cycle (G) and the mail watcher (I) passed `protocolValid`.
- **Freshness checks worked as designed:** 11 rejected commands over the sweep; two "Could not capture a stable screen" right after "Send reset link" in I, recovered after `wait 3`.
- **Burst output:** `rapid-tap` prints no duration or tap count to the participant, although `actions.jsonl` records both (`elapsedMs`). The runbook asks K to record them. Small candidate for the TEST-18 change or the runbook.
