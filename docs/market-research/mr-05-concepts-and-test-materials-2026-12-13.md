# MR-05A/B: concepts, hypotheses and concept-test materials

Dated **2026-12-13**, from `origin/main` `287a1e5`. Tickets KAN-250 (MR-05A) and KAN-251 (MR-05B), under KAN-232 (MR-05). This is desk work. No participant was contacted, no test has run, and nothing here is approved for use with participants. The page builds on three earlier documents: the draft [Beta C concept cards](br-01-beta-research-readiness-2026-12-07.md#beta-c-concept-cards), the dated [MR-02B gradings](mr-02b-problem-grading-2026-12-13.md) and the [MR-02C open questions](mr-02c-low-maintenance-behaviour-2026-12-13.md#open-questions). Current capability is taken from the [MR-08 addendum at `287a1e5`](mr-08-engineering-feasibility-2026-12-07.md#mr-p6-addendum--2026-12-13).

**Strength and impact are the MR-02B ratings of a convenience sample of store reviews and forum threads. They never estimate how many people have a problem. A concept is a possible future idea. It is not delivered functionality, a roadmap item or a feature decision.**

Owner decisions applied (2026-12-13): the expiry and waste theme stays outside this package (no concept, no card; see [section 5](#5-limits-and-what-this-page-does-not-do)), and the CE dispositions of MR-07A stay unchanged.

## 1. How the concepts were chosen

The ten themes of KAN-232 give concepts C-01 to C-10. Two Beta C cards cover themes outside that list (household memory, financial awareness); they become C-11 and C-12, so that no existing card is dropped silently.

For each concept the page separates three things, as KAN-250 asks:

- **The problem.** The UP cluster it addresses, with that cluster's MR-02B strength and impact. No problem is validated: MR-02B grades desk evidence, and no participant has confirmed any of them.
- **The idea.** What the concept would do. This is an implementation idea, not a need.
- **What exists today.** What the app at `287a1e5` already does, with the MR-08 class of the missing part (F0 supported, F2 moderate extension, F3 substantial change).

**Test priority** says which concepts go into the first concept-test round. It is not a product priority and not a ranking of problems in the population.

- **T1: in the first round.** The first round shows at most five cards, so that sessions stay short. T1 takes the concepts aimed at the problems the owner's brief names (shopping without a complete inventory, reuse, a light routine: C-01 to C-03), the suggestion that MR-08 analyses (C-04), and the correction and labelling that MR-08 section 4 requires of any suggestion (C-05). The main cluster of each is rated moderate or limited. The C-10 questions are also T1; they need no card.
- **T2: in a second round, after the first round has reported.** The main cluster is rated moderate or limited, but the concept refines a T1 concept (C-06, how suggestions appear) or has little evidence of its own (C-07: two supporting records about several lists). C-09 is an exception: its cluster is weak, but it costs no card, because it is one probe inside the C-04 card, so it is asked in the first round.
- **T3: not in the first round.** The main cluster is rated weak (C-08), or the concept depends on scope that has not been decided (C-11 sharing, C-12 prices).

## 2. Concept overview

"Problem" is the main UP cluster with its MR-02B strength and impact. "Also" lists further clusters (strength in brackets). The CE column gives the related candidate and its MR-07A disposition.

| ID | Theme (KAN-232) | Concept (neutral name) | Problem: strength, impact | Also | Beta C card | CE (MR-07A) | Today at `287a1e5` | Priority |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C-01 | Shopping without complete inventory | Shopping first, a few staples optional | UP-01: moderate, high | UP-03 (limited) | Integrated assistance (part) | CE-02 keep | Shopping without pantry works (F0); a "probably at home" signal from partial stock is F2 | T1 |
| C-02 | Shopping-history reuse | Repeat a past list or a staple set | UP-02: moderate, medium | UP-11 (limited) | Recurring routines (part) | CE-04 keep (CE-08 merged into it) | Completed entries can be reopened in bulk until they are cleared (F0); a history that survives clearing is F2 | T1 |
| C-03 | Low-maintenance routines | A short check of a few items before shopping | UP-01: moderate, high | UP-14 (limited) | Recurring routines (part) | CE-02 keep; CE-18 needs evidence | Manual In Stock / Low / Out (F0); no reminder or notification exists; observation age is F2 | T1 |
| C-04 | Smart replenishment suggestions | "Possibly due again", with its reason shown | UP-03: limited, medium | UP-14 (limited), UP-13 (limited) | Intelligent replenishment | CE-03 needs evidence (CE-01 merged into it) | Not present; needs purchase history and product identity (F2) | T1 |
| C-05 | Trust, correction and control | See what changed, undo it, tell "you marked" from "estimated" | UP-06: limited, medium | UP-14 (limited) | Intelligent replenishment (dismiss and correct) | CE-07 keep (CE-16 merged into it); CE-18 needs evidence | Limited Undo after a cart removal (F0); durable correction and unknown or stale states are F2 | T1 |
| C-06 | Optional intelligent automation | Help that stays out of the way and can be switched off | UP-13: limited, medium | UP-11 (limited) | Integrated assistance | CE-19 needs evidence | One deterministic offer: setting an item to Low or Out offers to add it to the list (F0); no other suggestions | T2 |
| C-07 | Multiple named lists | Separate lists by store or occasion | UP-02: moderate, medium (cluster rating; only 2 of its records concern several lists) | UP-05 (weak) | none | CE-04 keep | One household list (F0); named lists are F2 and deferred as KAN-162 | T2 |
| C-08 | Store preferences | A suggested store or store order, with override | UP-05: weak, low | UP-02 (moderate) | Retailer preferences | CE-06 needs evidence | Not present (F2) | T3 |
| C-09 | Assistance without extra user data | Help that learns only from what is already entered | UP-15: weak, low | UP-13 (limited) | none | CE-11 needs evidence; CE-15 keep | No learning exists; data minimisation is a design principle | T2, as a probe inside C-04 |
| C-10 | Motivation and pleasant everyday interaction | Why people keep using a list or stop (questions, no card) | UP-01: moderate, high | UP-04 (weak) | none | none | Not a capability | T1, as interview questions |
| C-11 | none (Beta C card) | What a household shares, keeps personal or forgets | UP-04: weak, medium | none | Household memory | CE-05 keep | Invitations and membership management are not delivered; Slice 4 | T3 |
| C-12 | none (Beta C card) | A partial total when some prices are missing | UP-10: weak, low | none | Financial awareness | CE-17 needs evidence (CE-13 merged into it) | No price fields (F2); the historical PRD excludes price tracking | T3 |

Reading the table: the T1 concepts rest on the two moderate clusters (UP-01, UP-02) and on the limited clusters about duplicate buying, undo and uncertain stock. UP-01 and UP-02 are also the problems the owner's brief names ("shopping assistance without complete inventory"). C-04 is the concept that MR-08 analyses in depth. A good test result would still not show that the technical work is justified, and technical feasibility is not demand.

**Scope note.** [Amendment 5 of the Slice 3 decision record](../planning/2026-11-19-slice-3-decision-record.md#amendment-5--2026-12-01-shopping-and-pantry-exclusions-package-d) (owner, 2026-12-01) keeps product autocomplete, quantities and automatic stock calculation, shopping templates and shopping history out of the shopping and pantry flows. C-02 (staple sets, past lists) and C-04 (suggestions from purchase history) touch these exclusions. Testing them as future ideas does not reopen that decision. Only the owner can change it, and any change goes through the normal decision process.

## 3. Concepts and hypotheses (MR-05A)

Each hypothesis is stated so that a session can support or contradict it. The criteria in [section 4.1](#41-evaluation-criteria-fixed-before-any-test) are fixed by this page.

### C-01 Shopping first, a few staples optional

- **Problem.** UP-01: keeping an inventory current costs effort (moderate, high; 12 supporting records, 2 counter-records). UP-03 adds duplicate buying when stock is stale (limited, medium).
- **Idea.** The list works on its own. A person may mark a few staples as "usually at home". When one of them is added to the list, the app shows "you marked this as at home on [date]" instead of a stock count.
- **Counterevidence.** UE-013 and UE-073 describe complete routines that people kept up. UE-080 found set-up tedious but the app effective afterwards. Some people want full records.
- **H-01.** People who keep no stock records, or only partial ones, find shopping help useful without being asked to record their full stock.
- **Open questions used.** MR-02C UP-01 (which partial routine lasts), UP-03 (does a partial "we probably have this" signal change the decision).

### C-02 Repeat a past list or a staple set

- **Problem.** UP-02: list entry, editing and reuse take effort (moderate, medium; 14 supporting records). UE-041 wants a saved preset list, UE-033 finds quantities stale after reuse, and UE-088 describes moving about 150 items by hand after an app shut down.
- **Idea.** Start a new list from the last trip or from a named staple set, then edit it.
- **Counterevidence.** UE-030: a couple has reused one shared database of purchased items for many years, so reuse works where it exists. The supporting mechanisms are mixed, not one defect.
- **Scope.** Shopping templates and shopping history are excluded from the shopping flow (Amendment 5, 2026-12-01). Reopening completed entries (KAN-136) is delivered and is not history: the entries go when they are cleared.
- **H-02.** People who repeat many items between trips would start from a past list or staple set rather than type the list again.
- **Open questions used.** MR-02C UP-02 (which reuse pattern dominates).

### C-03 A short check of a few items before shopping

- **Problem.** UP-01 (moderate, high). Reported behaviour includes freezer-only lists, resyncs every one to three months (UE-082) and forgotten updates (UE-083). UP-14 (limited) covers uncertain stock.
- **Idea.** Before a trip, the app shows the few items the person chose to watch, each with the date of its last check. One tap confirms or changes each one. Nothing else is asked.
- **Counterevidence.** UE-081 doubts that a whole family would keep scanning items in and out. Intent stated in a session does not predict a routine; MR-02C notes that people who give up rarely say so in reviews.
- **H-03.** People can name a small set of items they would check, and a moment when they would check them, without describing it as extra work.
- **Open questions used.** MR-02C UP-01 (BR-01: seconds per trip, when they stop), the cross-cutting BR-01 questions on checking at home before shopping.

### C-04 "Possibly due again", with its reason shown

- **Problem.** UP-03 (limited, medium): stale stock leads to duplicate buying (8 supporting records, no counter-record, no DE record). UP-14 (limited) covers how estimates are communicated. UP-13 (limited) warns that assistance can interrupt the task.
- **Idea.** After enough confirmed purchases, the app suggests an item as "possibly due", with its reason ("bought about every 7 days; last time 8 days ago"). The suggestion never changes the stock state. The person can add it, dismiss it for now, say "I still have it", or stop suggestions for that item.
- **Counterevidence.** UE-019 doubts that per-use deductions keep an inventory real. UE-015, UE-045 and UE-072 like suggestions, but UE-001, UE-009 and UE-047 report suggestions or AI prompts that got in the way. UE-075 found a low-stock indicator useful.
- **Scope.** The concept needs a purchase history, which Amendment 5 (2026-12-01) excludes from the shopping flow. It is tested as a future idea only.
- **H-04.** A suggestion that shows its reason is understood as a guess, not as knowledge of the stock, and people can say when it would be wrong and what they would do then.
- **Open questions used.** MR-02C UP-03, UP-13 (when a suggestion helps or gets in the way), UP-14 (is "probably low" useful or noise).

### C-05 See what changed, undo it, tell "you marked" from "estimated"

- **Problem.** UP-06 (limited, medium): accidental actions are hard to notice or undo (UE-002, UE-031, UE-041, UE-047; two of these were resolved or configurable). UP-14 (limited): uncertain stock.
- **Idea.** Every change made by a tap, by the person or by a suggestion, can be undone from a short "recent changes" view. Stock states show who set them and when ("you marked Low on Tuesday"), apart from any estimate.
- **Counterevidence.** UE-035 (coded to UP-04, not to UP-06) likes seeing crossed-off items; MR-02C notes that this softens the problem. No discussion in the corpus raises accidental deletion.
- **H-05.** People tell a state they set themselves from an estimate on the same screen, and they find the way to reverse a change they did not intend.
- **Open questions used.** MR-02C UP-06 (BR-01: mistaken deletes and recovery), UP-14 (do testers correct a state the app shows).

### C-06 Help that stays out of the way and can be switched off

- **Problem.** UP-13 (limited, medium): assistance can interrupt the task (UE-001, UE-009, UE-047, UE-049; three counter-records like suggestions). UP-11 (limited): broad feature sets help some people and burden others (8 supporting, 9 counter-records).
- **Idea.** Any suggestion appears below the list, never over the text field. One switch turns all suggestions off; the app works the same without them.
- **Counterevidence.** Many records value features and suggestions (UE-010, UE-020, UE-022, UE-045, UE-072). The problem is interruption, not assistance as such.
- **H-06.** People accept suggestions that never cover what they type and that they can turn off, and say they would keep them on for a named situation.
- **Open questions used.** MR-02C UP-13, UP-11 (features never opened, features looked for and not found).

### C-07 Separate lists by store or occasion

- **Problem.** UP-02 (moderate, medium). Its records about several lists are UE-050 (wants better multi-list handling) and UE-041 (wants a preset loaded into store lists); UE-030 (one list per store, kept for years) counts against UP-02. Two records coded to other clusters praise several lists: UE-045 (multiple named lists) and UE-029 (a family syncing multiple lists). The records are few and mostly praise. UP-05 (weak) covers store order.
- **Idea.** A person can keep more than one list, for example one per store or one for a weekly shop and one for a party.
- **Counterevidence.** UP-05 has only two supporting records (both requests). Several lists may matter only to people who shop in more than one store.
- **H-07.** People who shop in more than one store, or for distinct occasions, already keep separate lists and would use separate lists in the app.
- **Open questions used.** MR-02C UP-05 (one store or several; reorder by aisle).

### C-08 A suggested store or store order, with override

- **Problem.** UP-05 (weak, low): store order may not match the shopping route (two requests: UE-025, UE-028; UE-015 and UE-021 praise existing sorting).
- **Idea.** For an item, the app remembers the store where it was last bought and can sort the list in a store's order; the person can always override.
- **Counterevidence.** MR-02B calls route order a refinement in this sample, not a primary problem.
- **H-08.** Store order or store suggestions matter to people who shop in several stores and who already sort their lists by aisle.
- **Open questions used.** MR-02C UP-05.

### C-09 Help that learns only from what is already entered

- **Problem.** UP-15 (weak, low): one record (UE-015) praises restrained prompts. UP-13 (limited) adds the cost of intrusive help.
- **Idea.** Any suggestion is computed only from items the household has already added and checked off. No receipts, location, contacts or extra accounts are asked for.
- **Counterevidence.** Providers advertise receipt and barcode capture, and some reviewers value it (UE-078 finds receipt scanning easy). Others report that capture shifts work rather than removing it (UP-09, limited).
- **H-09.** People prefer a suggestion based only on what they already enter over one that needs extra data, even if the extra data might make it more accurate.
- **Open questions used.** MR-02C UP-09 (would testers accept a capture that needs review), UP-15 (BR-01: hesitation at sign-in or a permission prompt).

### C-10 Why people keep using a list or stop

- **Problem.** UP-01 (moderate, high). The reasons to stop that [MR-02C](mr-02c-low-maintenance-behaviour-2026-12-13.md#motivation-to-keep-using-an-app) lists are set-up effort and forgetting (UE-080, UE-083, UE-086) and scan hassle (UE-085), all coded to UP-01, plus not finding basic functions (UE-046, UP-02), payment trouble (UE-059, UP-08) and an app shutdown (UE-088, UP-02). Reasons to stay include sharing that works (24 records praise sync or shared lists, UP-04 counterevidence) and self-reported savings.
- **No card.** KAN-232 asks to explore motivation without assuming that gamification, streaks or competitive mechanics fit. The corpus has no record that asks for them. C-10 is therefore a block of current-behaviour questions, and no mechanic is shown.
- **H-10 (exploratory).** No support or contradiction threshold. The session records reasons to keep and to stop in fixed categories (section 4.1), so that later rounds can test them.
- **Open questions used.** MR-02C cross-cutting MR-05 question on what makes a household stop, UP-04 (who updates and who only reads).

### C-11 What a household shares, keeps personal or forgets

- **Problem.** UP-04 (weak, medium): three supporting records, 24 counter-records praising working sync. The open question is whole-household upkeep, not sync.
- **Idea.** As in the Beta C card: what should be shared, personal, editable or forgotten when someone leaves.
- **Why T3.** Household sharing is not delivered. It is planned for Slice 4 and is part of the approved 1.0 scope, so this card belongs with the Slice 4 planning, not with a first round on today's single-person app. The UP-04 question "who updates stock and who only reads it" stays in the C-10 block.
- **H-11 (deferred).** People in shared households give different answers for household items and for personal preferences, and expect personal preferences to leave with the person.

### C-12 A partial total when some prices are missing

- **Problem.** UP-10 (weak, low): two adjacent records. UE-029 asks for the last price paid; UE-084 is a thread where one reply keeps a receipt price book as a workaround. No record asks for advice on incomplete prices.
- **Counterevidence.** UE-021 values running price totals in an existing app and recommends its subscription.
- **Idea.** As in the Beta C card: a subtotal of the known prices, with the number of items that have no price.
- **Why T3.** The historical PRD excludes price tracking, and financial research stays exploratory. Premium is on hold (G8); the card must never be used to test willingness to pay.
- **H-12 (deferred).** People read a partial subtotal as covering only the priced items and do not draw conclusions it cannot support.

## 4. Concept-test materials (MR-05B)

These materials are drafts. They are English only. A reviewed German version is needed before any German session, as for the [BR-01 materials](br-01-beta-research-readiness-2026-12-07.md#6-draft-tester-materials--not-for-distribution). They may be used only after the participant information, storage and withdrawal arrangements are approved (BR-G0, and BR-G3 for concept tests) and the owner gives a recruitment go. No result exists until a session has run.

### 4.1 Evaluation criteria, fixed before any test

These criteria are fixed by the commit that adds this page. If they change after the first session, the change needs a new dated version of this page, and results are reported separately for each version. Criteria are never adjusted to fit results.

**Unit and scale.** The unit is one participant. Thresholds are written for a cohort of five, the size BR-01 proposes. For a cohort of n other than five, each "k of 5" becomes k × n / 5: a lower bound ("at least k") is rounded up, and an upper bound ("at most k", "fewer than k") is rounded down, so scaling never loosens a test. The report says that scaling was applied. Results are reported as counts of participants. They are not percentages, not significance tests and not estimates for the population.

**What counts as evidence.** Three kinds, recorded separately:
- (a) an unprompted report about the participant's own last shopping occasions, given in the current-behaviour part before any card is shown;
- (b) a reaction to a card that names a concrete situation ("I would have used this last week when…");
- (c) a rejection with a reason.

Liking a card without a concrete situation counts as inconclusive. This guards against politeness. Kind (a) counts only if it came before any card was shown.

**Outcomes.** Each hypothesis is reported as supported, contradicted, inconclusive or not tested. If a cohort meets both the supported and the contradicted test, the outcome is inconclusive, and the report shows both counts.

**Harm signal.** Asked by core question 6 on every card. If at least 2 of 5 participants say a concept would make them trust the app less or stop using it, that concept is marked REVISE, whatever its support. Each harm signal is reported with its reason.

| Hypothesis | Supported if | Contradicted if |
| --- | --- | --- |
| H-01 (C-01) | At least 3 of 5 keep no or partial stock records (kind a) and name a situation where the staples marker would have helped (kind b) | At least 3 of 5 either keep full records already or say they would not keep even a few items marked |
| H-02 (C-02) | At least 3 of 5 report repeating items between trips (kind a) and choose to start from a past list in the card scenario (kind b) | At least 3 of 5 build each list fresh (from recipes or memory) and see no use for reuse (kind c) |
| H-03 (C-03) | At least 3 of 5 name which few items they would watch and when they would check them, without calling it extra work | At least 3 of 5 say they would not do any check, or call it extra work |
| H-04 (C-04) | At least 3 of 5 explain correctly what the suggestion is based on, at least 3 of 5 say when it would be wrong and what they would do, and fewer than 2 call it intrusive | At least 3 of 5 read it as the app knowing their stock, or reject suggestions in principle |
| H-05 (C-05) | At least 4 of 5 tell the "you marked" state from the estimate on the card, and at least 3 of 5 point to where they would reverse an unintended change | At least 3 of 5 read the estimate as a state they set |
| H-06 (C-06) | At least 3 of 5 would keep suggestions on for a named situation, and at least 4 of 5 expect to be able to turn them off | At least 3 of 5 would turn them off at once or say they get in the way |
| H-07 (C-07) | At least 2 of 5 keep separate lists today (kind a) and choose separate lists in the two-store scenario | At most 1 of 5 keeps separate lists and at least 3 of 5 prefer one list |
| H-08 (C-08) | At least 2 of 5 shop in several stores and sort their lists by store or aisle today (kind a), and name a use for the store order | At most 1 of 5 sorts by store or aisle, and none names a use |
| H-09 (C-09) | At least 3 of 5 prefer the suggestion that uses only what they already enter over one that needs receipts or other extra data | At least 3 of 5 prefer the option that needs extra data, or say the data source does not matter to them |
| H-10 (C-10) | Exploratory, no threshold. Reasons are coded as forgetting, effort, an error, a better alternative, no need, other or prefer not to say; reasons to keep as sharing, savings, habit, ease, other | n/a |
| H-11 (C-11) | Deferred; criteria to be fixed with the Slice 4 plan | n/a |
| H-12 (C-12) | At least 4 of 5 explain that the subtotal leaves out the unpriced items | At least 2 of 5 read it as the full cost (also a harm signal) |

The thresholds are a judgement made before testing. They decide what counts as support in a small cohort; they do not make five sessions representative. H-07 and H-08 use a lower bar (2 of 5) because they concern a subgroup, people who shop in more than one store; their support is the weakest of the set. A supported hypothesis means "worth a further test", not "validated".

### 4.2 Session outline

1. **Before the session.** Approved participant information and consent (not yet approved). Synthetic examples only. No real receipts, spending or personal preferences.
2. **Current behaviour (before any card).** Ask about the last shopping occasions first, as the [BR-01 end-of-beta interview](br-01-beta-research-readiness-2026-12-07.md#end-of-beta-interview) does: how the list was made, what was checked at home, what was forgotten or bought twice, which tools or paper were used, who else took part. Then the C-10 block (4.4). Do not mention any concept in this part.
3. **Cards.** Show the five T1 cards in the rotated order of 4.5; T2 cards wait for a second round. Read the card text only; do not explain it further. Ask the same core questions for every card, then the card's own probe.
4. **Close.** "Which of these, if any, would you have used last week, and why?" No ranking of all cards, no price, no Premium question.

The session length is the owner's decision. Expiry or waste is not prompted (owner decision 2026-12-13). If a participant raises it unprompted, the moderator records that as an observation and does not follow it up with a card.

### 4.3 Neutrality rules

- Every card carries the line **Possible future idea — not available functionality or a delivery commitment**.
- Card names describe what happens, not how clever it is: no "smart", "intelligent" or "AI". The Beta C names are changed for this reason (section 6).
- Show the problem situation first, then the idea. Never ask "would you like…" before the core questions.
- The same core questions for every card. The moderator reads the card text and does not add examples.
- No prices, plans or Premium. Payment questions belong to MR-06 and need their own owner decision.
- Observations are recorded apart from the moderator's interpretation, as in the [BR-01 research-observation template](br-01-beta-research-readiness-2026-12-07.md#research-observation-template).

**Core questions (every card):**
1. What do you think this does? (comprehension)
2. Think of your last shopping occasions. Would this have changed anything? If so, what; if not, why not? (concrete situation)
3. When would this be wrong, or get in the way? (counterevidence)
4. What would you do then? (control)
5. What would the app need to know for this to work? How do you feel about that? (data)
6. Would this change how much you trust the app, or whether you keep using it? How? (harm signal)

### 4.4 Cards and question block

The scenarios use synthetic items. The names in quotes are examples to translate, not real products.

**Card C-01: Shopping first, a few staples optional.**
> You keep a shopping list on your phone. You do not keep a list of what is at home. You can mark a few items as "usually at home", for example rice and coffee. When you add coffee to the list, the app shows: "You marked coffee as at home on 2 December." You decide whether to keep it on the list.

Probe: Which items, if any, would you mark? How old may the date be before you stop trusting it?

**Card C-02: Repeat a past list or a staple set.**
> On Saturday you shop for the week. The app offers "Start from last Saturday's list" and "Start from my weekly basics". Either one fills the list, and you remove or add items before you go.

Probe: How different is this week's list from last week's, usually?

**Card C-03: A short check of a few items before shopping.**
> Before you go shopping, the app shows five items you chose to watch, each with the date you last checked it: "Milk — checked Monday". One tap says "still have it" or "need it". Nothing else is asked.

Probe: Which items would you watch, and when would you check them?

**Card C-04: "Possibly due again", with its reason shown.**
> Below your list, the app shows: "Pasta — possibly due. You bought it about every 7 days; last time 8 days ago." You can add it, dismiss it for now, say "I still have it", or stop suggestions for pasta. The suggestion does not change anything you marked about your stock.

Probe: What would make this suggestion trustworthy, and what would make you ignore it?
C-09 probe, asked here: The app could also use your receipts for this. Would you prefer that, or a suggestion based only on what you already tick off? Why?

**Card C-05: See what changed, undo it, tell "you marked" from "estimated".**
> The stock screen shows "Rice — you marked Low on Tuesday" and, separately, "Flour — estimated: possibly low". A "Recent changes" button lists the last changes, such as "You removed bread from the list, 10:42", each with "Undo".

Probe: Which of the two rice and flour lines would you rely on, and why?

**Card C-06: Help that stays out of the way and can be switched off (T2).**
> Suggestions appear only below your list, never over what you are typing. In Settings, one switch turns all suggestions off; everything else works the same.

Probe: Is there a moment when you would want the suggestions on, and one when you would want them off?

**Card C-07: Separate lists by store or occasion (T2).**
> You shop at a supermarket and at a market. You keep one list for each: "Supermarket" and "Market". You can move an item from one list to the other.

Probe: How do you handle shopping in more than one place today?

**Card C-08: A suggested store or store order (T3).**
> When you add "olive oil", the app suggests "Market" because you bought it there last time. In the supermarket, the list can be sorted in the order you walk through that store. You can change both.

**Card C-11: What a household shares (T3).** As the Beta C card, after Slice 4 planning: what should be shared, personal, editable or forgotten when someone leaves?

**Card C-12: A partial total (T3).**
> Your list has 12 items. Prices are known for 8 of them. The app shows: "Known prices: £23.40 for 8 of 12 items; 4 items have no price."

The amount is synthetic. Use the currency of the session's country (£ in the UK, € in Germany) and keep the number the same in every session.

Probe: What does this number tell you, and what does it not tell you?

**C-10 question block (current behaviour, no card):**
1. Think of a list or stock app, or a paper habit, that you stopped using. What made you stop?
2. What makes you keep using the list method you use now?
3. In your household, who updates the list or the stock, and who only reads it?
4. Is there a moment in your shopping routine that you enjoy, or one you dread?

### 4.5 Card order

Rotate the T1 cards so that no card is always first, using participant codes P1 to P5:

| Code | Order |
| --- | --- |
| P1 | C-01, C-02, C-03, C-04, C-05 |
| P2 | C-02, C-03, C-04, C-05, C-01 |
| P3 | C-03, C-04, C-05, C-01, C-02 |
| P4 | C-04, C-05, C-01, C-02, C-03 |
| P5 | C-05, C-01, C-02, C-03, C-04 |

A second round with the T2 cards (C-06, C-07) gets its own rotation, fixed before that round. A sixth participant starts again at P1's order, and the report states that the rotation repeated.

### 4.6 Recording template (per participant and card)

```text
Participant code / card / position in order:
Language and material version (this page's commit):
Comprehension: correct / partial / wrong (observed answer to Q1)
Concrete situation named: yes / no; situation type, without real products
When wrong or in the way (Q3):
Control action named (Q4):
Data acceptable (Q5): yes / no / conditional; condition
Harm signal (Q6: would trust the app less or stop using it): yes / no; which of the two; reason
Card probe answer:
Moderator interpretation, separate from the observation:
```

### 4.7 Where the MR-02C open questions are asked

| Open question (MR-02C) | Asked in |
| --- | --- |
| UP-01: which partial routine lasts | Current behaviour; card C-01 probe; card C-03 |
| UP-02: which reuse pattern dominates | Current behaviour; card C-02 probe |
| UP-03: does a partial "we probably have this" signal change the decision | Card C-01; card C-04 |
| UP-04: who updates stock and who only reads it | C-10 question 3 |
| UP-05: one store or several; reorder by aisle | Card C-07 probe; card C-08 (T3) |
| UP-08: which paid boundary is acceptable | Not asked: Premium is on hold (G8); MR-06 |
| UP-09: capture that needs review before saving | Card C-04, C-09 probe |
| UP-10: price help if prices must be entered | Card C-12 (T3) |
| UP-11: features never opened, features not found | Card C-06; BR-01 beta questions |
| UP-13: when a suggestion helps or gets in the way | Card C-04; card C-06 |
| UP-14: is "probably low" useful or noise | Card C-04; card C-05 probe |
| Cross-cutting: what makes a household stop | C-10 questions 1 and 2 |
| Cross-cutting: is expiry tracking part of the job | Not prompted (owner decision 2026-12-13); recorded only if raised unprompted |

The BR-01 questions (seconds per trip, corrections per list, mistaken deletes, offline use, large fonts and TalkBack, and the others) need the installed app and stay with the BR-01 beta, not with the concept test.

## 5. Limits, and what this page does not do

- No concept test has run. Every hypothesis is untested, and every UP strength comes from a desk corpus with the limits listed in [MR-02B](mr-02b-problem-grading-2026-12-13.md#limits).
- Cards measure what people say about a described idea, not what they would do with a working feature. A supported hypothesis justifies a further test, not a feature.
- This page does not approve BR-G3, the participant materials or any recruitment. It does not authorise a feature, change a release gate, rank the roadmap or touch Premium (G8).
- CE dispositions stay as MR-07A set them (owner decision 2026-12-13). The CE column shows the relationship only.
- The expiry and waste theme has no concept and no card (owner decision 2026-12-13). The [MR-02B section](mr-02b-problem-grading-2026-12-13.md#a-theme-without-a-cluster-expiry-and-waste) keeps the ten records, and a later package decides whether to add a cluster.
- Results go to MR-05C (KAN-252, participant studies in MR-P7). Recommendations (PROCEED, REVISE, HOLD, REJECT) go to MR-05D (KAN-253, MR-P9), and the owner decides.

## 6. Changes from the Beta C cards

The [Beta C cards](br-01-beta-research-readiness-2026-12-07.md#beta-c-concept-cards) stay unchanged in BR-01 as the dated draft. For concept tests, the cards on this page apply.

| Beta C card | This page | Change |
| --- | --- | --- |
| Intelligent replenishment | C-04 "Possibly due again", with its reason shown; correction moved into C-05 | Neutral name; synthetic scenario with the reason shown; separate dismiss, "still have it" and stop actions |
| Recurring routines | C-02 (list reuse) and C-03 (short check) | Split into two ideas, because reuse and checking answer different MR-02C questions |
| Retailer preferences | C-08 | Store order added (UP-05); T3 because UP-05 is weak |
| Household memory | C-11 | Kept; T3 until the Slice 4 plan |
| Financial awareness | C-12 | Kept; T3; never used to test willingness to pay |
| Integrated assistance | C-06 (help that stays out of the way) and C-01 (shopping first) | Split; the switch-off and no-interruption rules come from UP-13 |
| none | C-05, C-07, C-09, C-10 | New, from the KAN-232 themes |

All cards now share the six core questions, and every hypothesis has criteria fixed before testing (section 4.1).
