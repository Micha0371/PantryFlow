# PantryFlow — AI-simulated usability re-run before the 0.1.3 build (2026-12-04)

> **Exploratory, AI-assisted investigation, not a representative usability study.**
> - **Evaluators:** AI agents (Claude Sonnet), not people. They know common app conventions but have no real-world motivation.
> - **Runs:** each scenario ran **once**, so a difference from earlier runs can be chance.
> - **Times:** they include model thinking and are not human task times.
>
> The findings are hypotheses about real users and need confirming with human testers.

**Status:** report for owner review, ranked by the owner's focus for this round: the app should be **easy, meaningful, fast and intuitive**.

**Earlier runs:** this compares with the [first pilot](2026-12-01-usability-pilot.md) and the [re-run after packages C–E](2026-12-01-usability-rerun.md), using the same method.

**What this run changed:** nothing in the app code, the hosted system, Google Play or Jira.

**Local evidence:** screenshots, action logs, prompts, the device tool, the seed and mail scripts, the Maestro log and the run log are in the ignored folder `pantry-flow/.verification/usability-rerun-2026-12-04/`.

## 1. Environment and tested build

- **Build:** main at `5e62fdb` (H3 merged). The test build `com.pantryflow.test` 0.1.3 (x86_64, release mode, debug-signed) was built from it.
  - Main has since moved to `495b5a9` (#175). That merge changed documentation only, so the tested app code is today's main.
- **Maestro baseline first:** the full local suite on this APK passed, at the CI size 1080×1920 with animations off: **14 flow runs (12 distinct flows), all passed**.
- **Device and method:** the same as on 1 December.
  - Emulator `pf_kan131_api35` (API 35, 1080×2400, animations on) against local Supabase through the e2e proxy.
  - One fresh, blind Sonnet evaluator per scenario, with a fresh app state and seeded data before each.
- **Scenarios A–H:** word for word the same prompts, seeds, font scales and budgets as on 1 December; only the evidence path differs.
  - G switched the proxy's faults on at the participant's 21st action and off at the 45th (16:06:21–16:08:13).
- **New scenarios** (no baseline):
  - **I, forgot password.** Ines is signed out and has forgotten her password. She resets it through the email link, checks her pantry, then signs out and in again.
    - The device tool got a `mail` / `mail open` command that acts as the phone's email app. It shows the newest mail with links masked and "taps" its link.
    - Seed `pantry25`.
  - **J, filters at the largest text size.** Jutta, font scale 2.0, works with a 12-entry shopping list across six categories (new seed mode `filters`).
    - In the pantry: show only Low/Out items, then only fruit and vegetables, then everything again.
    - On the shopping list: show only dairy, tick it all as bought, then check the whole list.
  - **K, careless user** (owner request; reported separately in §5, no counts). A hurried user tries to break the app: double and triple taps, typing before the screen is ready, duplicates, empty and very long names, Back during saves and dialogs, and leaving the app mid-change.
    - The device log was cleared first and searched for crashes afterwards.

**Harness limits and fixes in this run:**
- **Stale element lists (tool fix).** `uiautomator dump` fails while the screen keeps changing (a countdown, a spinner). The device tool then showed the **previous** screen's element list without saying so.
  - The tool now deletes the old dump, retries, and tells the evaluator when no list is available. The fix went in during a dry run before scenario A, so all of today's runs used it. F, I and I2 hit the "no list" case.
  - Earlier runs (1 December) may have shown stale lists while a spinner was on screen, for example in G's 30-second save.
  - Separate from this: an evaluator can still tap an element number from its previous `screen` after the screen has changed. This happened once in I, run 1.
- **Scenario I, run 1 is invalid for the link step.** The local test stack expires email links after 60 s (`otp_expiry = 60`, set for the expiry tests); hosted allows 3600 s.
  - The harness followed (verified) links 1 and 2 69 s and 70 s after the participant's request tap. The third try reused link 2. All three showed "This link has expired or was already used". Link 4, followed 8 s after its request, worked.
  - **I2** reran the scenario with a watcher that follows each link within about a second of its arrival. The server's 5-minute limit on the reset request still applied, as in production.
  - The counts in §2 are I2's. Observations from run 1 that don't depend on the link are kept.
- **J was paused for about 50 minutes** after its 33rd action, when the account's usage limit was reached. The same evaluator resumed on the untouched device.
- **Claims checked at the source.** Two evaluator claims did not hold:
  - F's "no add-all button before the first trip": F never opened the list before adding. The button shows whenever Low/Out items are missing from the list (`bulkActionPlans`).
  - K's "Remove and tab taps did nothing" (four taps within 0.9 s): the "Remove item?" confirmation, which closes on an outside tap, probably opened and was closed by the next taps. Either way nothing was removed.

## 2. Results compared (counts after sign-in)

| Scenario | Done (1 Dec re-run → today) | Taps | Typed (chars / entries) | Screens | Main observation today |
|---|---|---|---|---|---|
| **A** Quick shopping | yes → **yes** | 2 → 4 | 19/4 → 23/5 | 5 → 7 | The empty pantry now points to the list ("Go to shopping list", KAN-97). Fast entry merged two items into **"breadeggs"**, which then had to be removed and re-added |
| **B** Pantry + what to buy | yes → **yes** | 27 → 30 | 54/8 → 61/9 | 24 → 26 | The restock result names the items (KAN-172). Fast entry merged **"KetchupLentils"**, and fixing it took 15 single deletes |
| **C** Repeat shopping | yes → **yes** | 10 → 12 | 0 → 0 | 7 → 10 | "Put all back on the list" still rebuilds next week's list in one tap. Rows moved under quick taps: 3 taps ticked 2 items |
| **D** Unfamiliar user, German | yes → **yes** | 9 → 8 | 5/1 → 0/0 | 9 → 8 | Settings (sign out, language, privacy, delete account) found at once. The status badge is still found only through its arrow |
| **E** Interrupted workflow | partial → **partial** | 14 → 11 | 36/4 → 36/4 | 15 → 14 | Unchanged, by design: a half-filled Add Item can only be left through "Discard this item?". Background interruptions (30 s, 60 s) kept everything |
| **F** Weekly loop | yes → **yes** | 27 → 26 | 9/2 → 4/1 | 24 → 23 | Now done through the Pantry's "Low or out" chip and the cart icons. The In Stock result offers CLEAR COMPLETED, which finishes the trip (KAN-176) |
| **G** Bad connection | yes → **yes** | 12 → 16 | 0 → 3/1 | 23 → 21 | "Still saving…" now shows during the slow write (KAN-171; 1 Dec: only a spinner). "Could not load items." stayed on screen after the connection was back |
| **H** German, font 1.3 | yes → **yes** | 30 → 31 | 13/3 → 13/3 | 26 → 28 | The whole loop works in German. The sign-in screen follows the phone's language |
| **I** Forgot password (new, I2) | — → **yes** | 15 | 150/7 | 16 | First link worked. About 2 minutes from the first tap to the signed-in pantry. The email had to be typed 3 times (reset, sign-in, sign-in again) |
| **J** Filters, font 2.0 (new) | — → **yes** | 13 | 0 | 19 | All five sub-goals done. Two active filters gave "No matching items" without saying why |

I's typing is the email three times, the new password three times and one search. Sign-in is part of I's task, so its counts start at the first command.

## 3. Findings, ranked by user impact (easy, fast, intuitive)

Every finding below was checked in the source or a screenshot. "Candidate" means the change needs an owner decision, and new texts need owner approval.

1. **Fast entry merges two items into one** (A, B, K: three of the four runs that typed quickly). The user types "bread", Enter, "eggs", Enter and gets one item, "breadeggs" (A: 0.6 s between Enter and the next letter).
   - **Cause:** both the shopping list's Add field and the pantry's Add Item form clear the field only **after the server confirms** the save, and only when it still holds exactly the submitted text (`shopping.tsx` submit, `add-item.tsx` comment at the name field). Anything typed meanwhile is appended.
   - **Why it matters:** this protects typing, but on a mobile connection the save takes longer than locally, so the merge becomes more likely for real users. Fixing a merged name costs one delete per letter (B: 15).
   - **Caveat:** the evaluators' typing is machine-fast (A: five letters in 0.2 s). A person types more slowly, so the merge needs a save that is slower than the person's gap between Enter and the next letter. That is plausible on mobile data and needs confirming with human testers.
   - **Candidate:** clear the field as soon as the user submits, and put the text back only if the save fails. The shopping list already names the item in its error when the field has changed. No new text needed.
2. **The "Add low and out items from your pantry" button appears in the middle of shopping** (F, G, H; verified in G screen-021).
   - **Cause:** ticking a Low/Out item makes it a "reactivate" candidate, because the pantry still says Low/Out until "Mark bought items as In Stock" runs. So the button appears after the first tick (`planRestock`).
   - **Effects:**
     - It offers to put back items the user has just bought.
     - Where it appears, it pushes the whole list down by one row (G).
   - **Related: rows move while ticking** (C, F, G, H, J). Each ticked row moves to COMPLETED and the rows below slide up, so the next row's position changes after every tick. Quick taps on the same spot then ticked fewer items than intended: C ticked 2 with 3 taps, and K ticked 1 with 3 taps.
     - In C the button was already on screen before the first tick and the first row stayed in place, so C's lost tap is not explained by the button. The cause is unclear: a row still moving, or a missed tap.
   - **Candidates:**
     - while the list still has open entries, don't offer reactivation of just-ticked entries, or keep the button's space reserved so the list doesn't jump;
     - consider whether a ticked row should stay in place briefly, for example until the next tick or a short delay, before it moves to COMPLETED.
3. **Back does not close most dialogs** (K, verified). Android users expect Back to dismiss a dialog.
   - **Cause:** on the shopping list, only "Remove item?" sets `cancelable: true`. "Clear completed items?", "Add from pantry", "Mark as In Stock?" and the result dialogs ignore Back, which can look like a hung app.
   - **Candidate:** make all of them cancelable, with Back meaning Cancel or Done. No new text.
4. **It is not clear that pantry filters combine** (J). With "Low or out" still on, choosing Produce showed "No matching items".
   - The active filters were visible as chips above the message ("Low or out", "Produce ×"), next to "Show all" (J screen-021).
   - Nothing said that both must match, so the participant had to work out that the first filter caused the empty result.
   - **Candidate:** under combined filters, an empty result says so, for example "No items match all selected filters". Needs a new text.
5. **A load error stays after the connection is back** (G). "Could not load items." stayed over a list that was showing.
   - The pantry reloads when its tab opens or on a pull. The participant stayed on the tab after the outage, and the message doesn't say that pulling retries.
   - **Candidate:** append "Pull down to try again." and retry when the app returns to the foreground. Needs a new text.
6. **The email has to be typed again and again** (I, both runs). It is typed on the reset screen and then again on the sign-in screen after "Your password was changed…", although "Set a new password" shows the address. In run 1, "Forgot password?" from the expired-link screen started empty each time.
   - **Candidate:** carry the address from sign-in to the reset screen and back.
7. **The search keyboard hides the tab bar** (I, both runs). A tap meant for Settings typed "." into the pantry search ("Coffee." → "No matching items"). This is standard Android behaviour with the keyboard up, but it cost a confusing detour. Low.
8. **Smaller items:**
   - **K, form details:**
     - names are cut at 120 characters without a message (the input's `maxLength`);
     - after a successful add, an extra tap on Add Item shows a red "Name is required." under the now-empty field.
   - **Labels:**
     - "Produce" had to be inferred as "fruit and vegetables" (J, English only; German says "Obst & Gemüse");
     - the status badge is found through its small arrow (B, D).
   - **Sign out:** Sign Out has no confirmation (D, I).
   - **Shopping list (C, F, G, H, J):**
     - there is no "mark all as bought" (owner: later);
     - after the In Stock result, choosing DONE instead of CLEAR COMPLETED leaves the ticked items in next week's list.

**Improvements confirmed since 1 December:**
- the empty-pantry shortcut to the list (KAN-97);
- result dialogs that name the items (KAN-172);
- "Still saving…" during slow writes (KAN-171);
- finishing the trip from the In Stock result (KAN-176);
- the Pantry's "Low or out" chip and Filters sheet, used without hesitation in F, G, H and J (KAN-191);
- the recovery flow's texts ("Open it on this phone within 5 minutes", "✓ Minimum length reached", "Your password was changed. Please sign in with your new password."), which led I2 through without a wrong step.

## 4. Scenario E: expected or not

E is "partial" in all three runs for the same reason: a half-filled Add Item form has no tab bar, and leaving it asks "Discard this item?". The gap is only a deliberate jump to another tab in the middle of an entry; real interruptions (a call, another app) keep the text.

**Recommendation:**
- Keep it for 0.1.3.
- Ask the human testers whether they ever want to check the list while adding.
- If they do, the cheapest change is to remember the unsaved name for the session and fill it back in when Add Item is reopened.

## 5. Scenario K: careless user

- **Result:** no crash or ANR (device log: 0 crash lines), and no lost or duplicated data in 106 actions.
- **Handled well:**
  - triple taps on Sign In, "+", Add Item, cart icons and "Clear completed" each acted once;
  - duplicate names were refused in the pantry and on the list (the list ignores case);
  - names of spaces only were refused;
  - "Soap" survived leaving the app right after Add.
- **Problems found:**
  - finding 1 ("MilkEggs");
  - finding 2 (rows moving under quick ticks);
  - finding 3 (Back ignored by "Clear completed items?");
  - the two form details in finding 8.

## 6. Recommendation

- **For the 0.1.3 AAB:** nothing here blocks it.
  - Every scenario except E completed, and E is a known design choice.
  - There was no crash and no lost data. The only wrong data were the merged names of finding 1. That is app behaviour worth fixing, but it comes from typing during a save and is easy to see and correct.
  - The new recovery flow worked on the first attempt in I2.
- **Small package before the human testers** (with KAN-195 (shopping filters) and KAN-199 (bulk reopen)): findings **1** (merge), **2** (mid-shop button and moving rows) and **3** (Back on dialogs). They hit the "fast and intuitive" goal most directly; 1 and 3 need no new text.
- **Later, with text approval:** findings 4, 5 and 6.
- **For the human testers, reuse these scenarios as task cards:**
  - **F** (the weekly loop);
  - **I** (forgot password, with their real email app and the hosted 1-hour link);
  - **A** (first use);
  - a short **K**-style "use it quickly" round.
- **Questions to ask the testers:**
  - Do you type several items in a row?
  - Did the list ever move under your finger while ticking?
  - Did you want to check the list while adding a pantry item (E)?
