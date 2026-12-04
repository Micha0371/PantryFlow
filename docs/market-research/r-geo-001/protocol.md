# Moderator protocol — draft v0.1

## Recruitment

Adults (18+) resident in Germany (DE01–DE06) or the UK (UK01–UK06), using Android 7+ with Google Play and able to participate in German or English. Recruit one person per household. Aim in each country for three people using a shared shopping or inventory app at least weekly and three using paper, notes or memory; include at least two people who coordinate shopping with another adult. Record recruitment source and relationship to the owner to expose convenience-sample bias. Do not collect nationality, exact address, income or sensitive dietary information.

Screen: country of residence; 18+ yes/no; Android version and Play availability; preferred language; current planning method and frequency; sole/shared shopping responsibility; previous PantryFlow use; availability for a 45–60 minute session and a 10-minute return visit. Previous testers may rehearse but do not fill the 12 first-use slots. Track exclusions without identity in the study report. Participation is voluntary and unpaid; no purchase is required.

## Build and environment preflight

- Record date, moderator, protocol revision, app version/code, device model, Android version, locale and distribution channel. Confirm 0.1.2 (4) in app/Android information and reconcile it to the release record; version alone does not prove artifact hash.
- On a moderator device, verify install/update, first launch, registration, email confirmation opened on the phone, login, pantry add/edit, shopping and purchase reconciliation, language change, restart and persistence. Record actual results; do not copy the historical owner install check as a pass.
- Check readable large text, keyboard/form controls and TalkBack on the changed F1/F2/G controls. Record network errors separately from usability problems.
- Use a unique research account/household per participant; never reuse moderator or real household data. Participants control their passwords and confirmation links; do not log them. Personal authentication email is still personal data even when pantry contents are synthetic.
- Verify a clean pantry/shopping list before T1 and no other household's data. Do not run destructive e2e resets against hosted Supabase or use the emulator-only `com.pantryflow.test` build for participants.
- Verify support and deletion routes, participant materials and approved storage before invitations. Stop for cross-household exposure, data loss, security warnings or repeated crashes; preserve redacted diagnostics and notify the study owner through the agreed channel.

## Fixture procedure

`fixtures.csv` is a manual entry card, not an import or database seed. It contains internal enum keys; the app displays translated labels. No backend privileges or service keys are needed. Use English names for UK sessions and German names for DE sessions. Keep the fixture version unchanged across participants. Use app controls only; never clear a personal account to make room for a session.

T1 starts empty. T2 creates all five fixture pantry items; allow five minutes for observed work, then have the moderator complete any missing baseline items and record assistance. Shopping starts empty. After T3 it contains Milk and Rice once each. T4 purchases both linked entries, reconciles both pantry items to In Stock, and finishes the trip using the app. If a task fails, restore the next starting state through the UI and record the repair; downstream success does not erase the earlier failure. At T6 expect all five pantry items In Stock and no active Milk/Rice shopping entries. Verify the starting and ending state visually and record discrepancies.

## Script and six tasks

Opening: “We are testing the app, not you. Please say what you expect and what you notice. Use only the pretend groceries. You can skip anything or stop. I will let you try before helping.” Confirm agreement before starting; no audio/video recording by default.

| Task | Participant prompt | Observable completion | Limit |
|---|---|---|---|
| T1 onboarding | Install/open the app, make your account and reach your pantry in your preferred language. | Email confirmed on phone; correct language; empty pantry reached. | 10 min |
| T2 inventory | Put the five groceries on this card into the pantry with their listed storage place, category and stock state. Find Milk/Milch and change it from In Stock to Low. | Five distinct items match card; Milk is Low. | 5 min |
| T3 shopping | You are going shopping. Put the items that need replenishing on your shopping list, and check you have not listed anything twice. | Milk and Rice are each active once; no other active items. | 4 min |
| T4 reconciliation | You bought Milk and Rice. Record the purchases, update your pantry and finish this shopping trip. | Both pantry states In Stock, purchased entries no longer active; state survives restart. | 5 min |
| T5 coordination concept | Another adult at home also buys groceries. What would you expect to share, how would you invite them, and what should happen if you both change the same item? | Capture expectations, trust concerns and current workaround. Explain invitations are unavailable after the unaided response. | 5 min |
| T6 return | After 48–72 hours, reopen PantryFlow and tell us what you have and what still needs buying. Find Rice and explain its state. | Correct household and five pantry items restored; Rice In Stock and no active Milk/Rice entry; participant can interpret state. | 4 min |

Start the timer after reading the prompt. After 60 seconds without progress ask “What are you looking for?”; label a hint as assistance. At the limit stop, record failure and offer a rescue. Observe confirmation delays and app/network failures separately. After each practical task ask ease from 1 (very difficult) to 7 (very easy) and “What made that easy or difficult?” No score for T5. At the end ask the most useful moment, biggest obstacle and what the participant would use tomorrow. Do not imply that planned features exist.

## Premium interview — after product tasks

Explain: “There is no Premium purchase in this test. These are possible future ideas, with no commitment to deliver.” Ask what, if anything, deserves payment; which problem it solves; what they would use instead; whether they prefer free, one-off or subscription; the maximum monthly/yearly amount in their own currency; and why. Allow zero and uncertainty. Record EUR and GBP separately, without treating stated prices as revenue forecasts. Do not present an invented price or benefit bundle as an existing offer. Ask a separate permission question for future follow-up; declining does not affect participation.

## Recording and interpretation

Use `results.csv`: one row per participant/task; T5 outcome is `concept_only`. Allowed practical outcomes: `unassisted`, `assisted`, `failed`, `not_run`. Log elapsed seconds, ease, issue ID and redacted evidence reference. Keep an issue ledger with severity, reproduction, affected tasks/build and resolution. A failed/missing return visit is not a pass; include it in the denominator and report attrition. Store return-visit dates privately, not in Git.

Proposed acceptance criteria, to freeze before the first participant: at least 10/12 unassisted completions for each of T1, T2, T3, T4 and T6; report each country separately (target 5/6 per practical task), without claiming significance. Median ease at least 5/7 per practical task; all missing ratings reported. Zero unresolved critical security, household isolation or data-loss issues. Report all failures and assistance, even when aggregate criteria pass. These are operational thresholds, not statistically validated market gates.

Passing permits a decision about another validation cycle. It does not choose a country or authorize Premium monetization. Household collaboration needs an implemented flow and separate behavioral test. Country selection also needs the missing evidence register and credible demand/distribution/cost evidence; Premium needs a defined offer and a separate behavioral willingness-to-pay study.
