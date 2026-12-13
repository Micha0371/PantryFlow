# BR-01 — Beta research readiness assessment

**Version (MR-GOV, 2026-12-13):** assessment of 2026-12-07 at `0feb0f9`, with the operator companion [BR-01-R1](../release-readiness/2026-12-07-beta-operational-readiness.md) (2026-12-07) and the dated [MR-P2 addendum](#mr-p2-addendum--2026-12-13) (2026-12-13). Feeds: research gates BR-G0 to BR-G3; KAN-266 (BR-01B consent and data handling), KAN-267 (BR-01C candidate build), KAN-268 (BR-01E findings); KAN-98/99 (UX-08A/B, Slice 3 acceptance per D-3); and the shared decisions of R-GEO gates G3 to G5.

Assessment date: **2026-12-07**, Europe/Berlin. Inspected branch: `docs/market-research-consolidation`; revision: `0feb0f950b970e58fafcfc8f6ec6fd4867ecbf43`. Originally delivered in chat; persisted at the owner's subsequent request. No production feature, telemetry, tester contact, account creation, Jira change, paid service or beta/release authorization accompanies this report.

## Verdict and evidence limits

Substantial preparation exists, but readiness for a new participant cohort is not established. Technical preparation can continue now. Behavioural findings remain blocked by no participants/completed studies. Reuse the tester pack, support email and research protocols with manual observation and voluntary feedback; no analytics SDK, dashboard or feedback implementation is needed.

The owner's current baseline is no product users and beta preparation under construction. Historical invitations/sign-off are not evidence of participation. No tests, hosted operations, Console inspection or live mailbox check were executed. Official platform pages were read on December 7; public policy-page retrieval failed, which does not establish that the site is down. No legal-compliance finding is made.

## 1. Existing preparation and reconciliation

| Area | Evidence and assessment |
| --- | --- |
| Strategy | Original supervised invited-Android sign-off applies to 0.1.0 (2); not every later artifact or a new cohort. [Checklist](../release-readiness/2026-11-21-beta-entry-checklist.md). |
| Onboarding/test instructions | Owner-confirmed EN/DE pack covers Play install, confirmation, tasks, feedback/support and pause rules. Reconcile against selected build and current recovery route before sending. [Pack](../release-readiness/2026-11-29-beta-tester-pack-draft.md). |
| Available artifact | Recorded local `pantryflow-0.1.3-5-7e42161.aab` exists, 68,720,965 bytes. Read-only SHA-256 check matched `e8f6de8362cc7b327c1bd0fe11b94ea6c3f2d8b41d71d833e93b464ad201579f`. This verifies the file against the record, not installation/behaviour. Recorded min SDK 24, target 36. [Release record](../release-readiness/2026-12-05-release-0.1.3-5.md). |
| Source versus artifact | AAB source is `7e421614ab51b23dd3f17d1e5741e8c72d761717`. Git comparison to assessed HEAD found 152 differing files under `pantry-flow/`, including 27 in app/lib/hooks/components. Current-source behaviour cannot automatically qualify that artifact. Reproduce: `git diff --name-only 7e421614ab51b23dd3f17d1e5741e8c72d761717 0feb0f950b970e58fafcfc8f6ec6fd4867ecbf43 -- pantry-flow`. |
| Distribution/install | Internal testing is documented strategy. Owner's 0.1.3 publication report gives no actual track/install result. Latest recorded owner install is 0.1.2 (4), a short check, not full smoke. [0.1.3](../release-readiness/2026-12-05-release-0.1.3-5.md), [0.1.2](../release-readiness/2026-12-03-release-0.1.2-4.md). |
| Feedback/support | Existing `contact@mwsoftworks.com`, subject `PantryFlow beta`; current Settings source has mail link/selectable address. Richer feedback tool is deferred. Three-day response is an existing promise requiring capacity confirmation. [Settings](<../../pantry-flow/app/(tabs)/settings.tsx>), [pack](../release-readiness/2026-11-29-beta-tester-pack-draft.md). |
| Crash/measurement | Sentry error configuration excludes session tracking, replay, screenshots and tracing; scrubbing exists. It does not measure onboarding/engagement/abandonment. Candidate payload/disclosure consistency remains necessary. [Configuration](../../pantry-flow/lib/crash-reporting.ts), [scrubber](../../pantry-flow/lib/crash-scrub.ts). |
| Accounts | Recovery qualification remains a documented follow-up. Self-service deletion exists locally but is not documented deployed/activated; support path matters. [Follow-ups](../testing/production-follow-ups.md), [operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md), [interim runbook](../release-readiness/2026-11-21-interim-reset-deletion-runbook.md). |
| Usability preparation | R-GEO includes fixtures/tasks, information drafts and recording rules; results have zero rows beyond header. Comparative benchmark results are `[]`. No user findings assumed. [Kit](r-geo-001/README.md), [results](r-geo-001/results.csv), [benchmark](benchmark-protocol.md), [benchmark results](benchmark-results.json). |
| Brand | Separate formative concept protocol exists; browser sketches are not implemented features or validated preferences. [R-BRAND](r-brand-001/evaluation.md). |
| Privacy/store documentation | Policy/deletion pages are owned by separate website repository. Historical publication/disclosure analysis exists; current live wording/Console declarations unverified. [Ownership](../release-readiness/b5-website/README.md), [dated analysis](../release-readiness/2026-11-30-b5-website-legal-readiness.md). |

Two discrepancies require reconciliation, not rewriting history. The tester pack says unsent while the checklist later records invitations; neither proves use or completed tests. The older pack's forgotten-password delete/re-register instructions predate recovery changes. Describe the qualified candidate's operational route, not a combination of old/new procedures. The older website analysis also contains pre-publication observations alongside later publication updates; use its dates and ownership pointer, not every paragraph as current truth.

Attempted public URLs: `https://householdkit.app/pantryflow/privacy`, `/pantryflow/datenschutz`, `/pantryflow/delete-account`. All failed through the available web tool. This is an access limitation; live wording/availability still needs verification before distribution.

## 2. Three validation stages and minimal protocol

These are research categories, not necessarily different Play tracks.

| Stage | Minimal activity | Evidence/boundary |
| --- | --- | --- |
| Beta A — Technical validation | Owner rehearsal with disposable data; supervised participant checks only after readiness approval. | Install, authentication, list/pantry operations, persistence, errors, accessibility and device behaviour. Sharing unavailable; offline tests assess truthful failure/recovery, not assumed synchronization. |
| Beta B — Everyday usefulness | Small cohort for about two weeks, one return check and exit interview. | Effort, repeat workflows, optional inventory, workarounds, useful moments, stopping reasons. No daily-use obligation; prompted versus voluntary return distinguished. |
| Beta C — Future capability research | Separate problem-first interviews and labelled concept cards. | Need, uncertainty and control; no feature promise, payment experiment or implementation approval. |

Solo-developer sequence: finish one owner rehearsal on selected artifact; after approval observe first two participants individually; address serious findings; continue small cohort with one short weekly triage; conduct future-concept discussion separately after current-behaviour questions. Concept-only preparation need not wait for everyday results. Research adds no new prerequisite for unrelated release work.

Use the existing [R-GEO moderator method](r-geo-001/protocol.md): synthetic fixtures, private participant codes, task outcome/assistance, redacted evidence, explicit rescue and attrition. A smaller BR cohort is a separately approved study scope, not completion of the twelve-person geographic protocol. Freeze build/channel, protocol version, task card, language and collection plan before sessions. On any update record the new version and assess whether tasks need retest; do not pool unlike builds without explanation.

## 3. Missing-capability and blocker register

| ID | Gap | Blocks |
| --- | --- | --- |
| BR-B01 | Candidate artifact, track and installed version not jointly confirmed. | Current technical-beta verdict. |
| BR-B02 | Historical recovery/distribution assumptions in pack. | Sending it unchanged. |
| BR-B03 | Live policy/deletion wording and Console declarations unverified. | Current disclosure-consistency claim. |
| BR-B04 | Research storage/access/withdrawal/deletion dates remain draft. | Participant-note collection. |
| BR-B05 | Support capacity/three-day commitment need reconfirmation. | Reliable participant-support promise. |
| BR-B06 | No confirmed participants/completed human results. | Behavioural evidence, not technical preparation. |
| BR-B07 | Invitations/sharing not delivered. | Sharing-adoption/shared-task measurement. |
| BR-B08 | No durable offline shopping synchronization. | Promising later synchronization; failure/recovery testing remains possible. |
| BR-B09 | Candidate recovery, account-support and accessibility need qualification. | Relevant technical/release acceptance. |
| BR-B10 | Previous five-person beta, twelve-person R-GEO and proposed initial cohort need scope decision. | Assuming earlier approval covers expanded research. |

Capability boundaries are supported by [app architecture](../../pantry-flow/README.md), [household lookup](../../pantry-flow/hooks/useHousehold.ts), [release follow-ups](../testing/production-follow-ups.md), [H3](../planning/2026-12-04-package-h3-plan.md) and [participant draft](r-geo-001/participant-materials.md). No new form/tool/telemetry is required to resolve these readiness gaps.

## 4. Minimum feedback and measurement inventory

Use existing support email as the single participant-facing channel. Optional subject suffix: `PantryFlow beta — problem / confusing / effort / idea / positive / stopped`. Participants need not classify correctly; owner triages privately.

| Type | Meaning and handling |
| --- | --- |
| Technical defect | Delivered behaviour fails/is unsafe/unreliable. Reproduce with synthetic data; record build/severity/outcome. |
| Research observation | Confusion, effort, workaround, benefit or abandonment. Keep observation separate from interpretation. |
| Feature request | Desired capability. Record underlying problem; not implementation authorization. |

Identifiable mail stays in approved private storage. A minimal participant-coded research register is separate; reference rather than duplicate mail. No raw email/screenshots/participant data in Git or Jira. Any later Jira write needs separate authorization. No automatic synchronization or notifications proposed.

Reuse existing pause rules: data loss, cross-household exposure, security findings, repeated crashes and unmet account-support commitments. Ordinary confusion/requests do not automatically halt the cohort. [Pack](../release-readiness/2026-11-29-beta-tester-pack-draft.md).

Existing measurements are technical crash/error reporting and operator/test artifacts. They are not behavioural analytics. There is no need to derive engagement from crashes, inspect household contents for research or add passive event capture.

## 5. Privacy-conscious measurement proposal

Manual observation and voluntary feedback suffice initially. **No metric below requires external behavioural analytics.** Manual research is still personal-data processing; email passes through the existing mail provider. Participant codes are pseudonyms, not an anonymity guarantee.

All rows use proposed research retention profile **R**: raw coded notes deleted 90 days after final follow-up; contact/scheduling records 30 days after it, reusing the existing R-GEO proposal. **Not approved:** owner must set actual dates, location, authorized readers, withdrawal cutoff/method and handling of optional screenshots before collection. App accounts, support correspondence, Play membership and crash records have separate purposes/rules. Retain aggregate findings only after checking small-cohort combinations/quotes cannot identify participants. [Existing draft](r-geo-001/participant-materials.md).

| Metric/purpose | Required data and mechanism | Individual need | Privacy/disclosure/retention; manual sufficiency |
| --- | --- | --- | --- |
| First successful shopping use: reach value without inventory setup | Observe three synthetic entries plus check/reopen; outcome/assistance. | Code links onboarding/task; no account ID. | No real products. Research observation must be explained; R. Manual sufficient. There is no named-list creation entity to assume. |
| Onboarding completion: find install/auth barriers | Stage, language, assistance, broad failure reason; user controls credentials privately. | Code for attempts/return; no tokens/links. | Historical account disclosure does not itself cover observation notes; R. Manual sufficient. |
| Task time: identify excessive effort | Stopwatch seconds, outcome, help/interruption flag; separate network/email wait. | Per-task data; aggregate median/range later. | Timing explained in information sheet; R. Manual sufficient. |
| Repeat shopping: return when useful | Voluntary opportunity/attempt/completion counts in study window; prompted flag. | Temporary code for follow-up. | No products, purchase dates/history. New research purpose not inferred from crash disclosure; R. Self-report sufficient initially. |
| Sharing adoption: coordination once delivered | Unavailable now. Later household eligibility/invitation/shared-task outcomes. | Household code, no member emails in notes. | `not_available`, not zero adoption; separate readiness/disclosure approval; R if approved. No collection now. |
| Optional inventory use: chosen maintenance effort | Voluntary yes/no, broad effort band/reason; assigned versus chosen distinguished. | Code for interpretation. | No inventory contents/sensitive details required; R. Voluntary feedback sufficient. |
| Abandonment: why work stops | Stage and optional reason: confusing/effort/technical/no need/other/prefer not to say. | Code distinguishes attempts. | Missing reply is not abandonment; withdrawal separate; R. Observation/feedback sufficient. |
| Satisfaction/frustration: explain benefits/problems | Optional ease 1–7 and short comment after task/exit. | Code during analysis; remove identifiers. | Avoid sensitive context/identifiable quotes; R. Voluntary responses sufficient. |

Existing policy publication records discuss operational account/support/crash processing, not an approved behavioural-research plan. Current live coverage is unverified. Research purposes/methods, optionality, recipients/access, retention and withdrawal must be made clear before collection. If future in-app measurement is proposed, separately review necessity, payloads, SDK/provider flows, policy/store declarations and authorization; this plan authorizes none.

## 6. Draft tester materials — not for distribution

Incorporate into existing EN/DE pack after reconciliation, rather than maintaining a competing pack. English drafts below require reviewed German adaptation before German sessions. Final dates, candidate and information arrangements must be supplied before sending.

### Neutral invitation

> We are preparing a small Android study of PantryFlow's current shopping-list and pantry functions. We want to understand what is useful, confusing or too much work. You do not need to maintain a digital inventory.
>
> Participation would involve an initial session, optional use during an agreed study period and a short follow-up. Participation is voluntary and unpaid. You may skip questions or stop. No purchase is required.
>
> We will explain the current app limitations, data handling and support arrangements before you decide. Future ideas may be discussed separately and are not promised features.

Add approved dates/time commitment. Do not request Google account email until information has been provided and the person chooses participation. Nothing has been sent.

### First-use instructions

> Install only through the study's approved Google Play link. If a security warning appears, stop and contact support; do not bypass it.
>
> Check the app version against your final study instructions. Read the participant information and privacy notice before creating an account.
>
> Keep your password and confirmation links private. Open the confirmation email on the phone with PantryFlow installed.
>
> During the observed session use the supplied pretend groceries. We will first let you try without instructions. You can ask for help or stop.
>
> For problems/account requests use contact@mwsoftworks.com. Do not send passwords, confirmation links, receipts or real shopping-list screenshots.

Describe the verified candidate recovery/deletion route in final pack. No promise of automatic in-app deletion or default destructive password recovery without current approved basis.

### Standard technical scenarios

Reuse existing fixture cards/regression/runbook steps; record each as pass/fail/assisted/not run/not available as applicable. Never promote a source-code capability to an installed-build pass.

| Scenario | Evidence required |
| --- | --- |
| Install/update | Package/version/code, approved Play route, device/OS and warning outcome. |
| Account/confirmation | Reach usable screen, phone confirmation, no credential capture. |
| Authentication/recovery | Login/logout and candidate-qualified recovery; owner rehearses security-sensitive/destructive cases with disposable accounts under required approvals. |
| Shopping without pantry | Add/edit/duplicate/check/reopen/remove synthetic entries. |
| Inventory | Add/edit/delete, select all three states, verify persistence. Assigned technical task is not voluntary adoption. |
| Reconciliation | Linked entries update through delivered controls; restart confirms expected state. |
| Refresh/integrity | Foreground/restart persistence; controlled clients preserve household boundaries. No participant password sharing. |
| Offline/reconnection | Understandable errors/uncertain writes; no silent loss or duplicate recovery. Do not require nonexistent offline sync. |
| Crash/errors | Owner verifies diagnostics separately; participants report ordinary failures, not forced crashes. |
| Accessibility | EN/DE, large text, keyboard, action labels/TalkBack on candidate. |
| Compatibility | Actual devices recorded; untested combinations remain untested. |
| Sharing | Not available in current functional scope; interview current coordination workarounds. |
| Support/deletion | Approved disposable rehearsal of operational request/confirmation route; separate from non-destructive usability. |

Keep detailed technical instructions separate from the initial unaided usability task. Reuse [R-GEO](r-geo-001/protocol.md), [H3](../planning/2026-12-04-package-h3-plan.md), [testing guide](../testing/README.md) and [deletion guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md); do not duplicate privileged procedures here.

### Short everyday-use questionnaire

1. Since our last check, did you have an occasion to prepare shopping?
2. Did you use PantryFlow? What made you choose it or another method?
3. What felt easy, and what took too much effort?
4. Did you choose pantry tracking? Why or why not?
5. Did anything unexpected happen? Describe the interaction without naming real products.
6. What was useful enough that you would want to keep it?
7. Did you stop a task? What led to that decision?
8. Was our reminder the reason you returned?

All optional. No shopping occasion is valid, not failure. Do not demand daily use.

### End-of-beta interview

First ask about the last shopping-preparation occasion; tools used before/alongside/instead; repeated work/uncertainty/help; anything easier; reasons to continue/stop; and how others coordinated outside the app. Only then show future ideas. Do not begin with a leading intelligent-assistance question.

### Defect-report template

```text
App version:
Phone model / Android version:
What I was trying to do:
Steps, using pretend items if possible:
Expected result:
Actual result:
Once or repeated:
Could I continue?:
Optional redacted screenshot:
```

### Research-observation template

```text
Participant code / stage / task:
Build and language:
Observed action or volunteered report:
Outcome: unassisted / assisted / failed / not run
Effort or difficulty:
Workaround or alternative:
Positive aspect:
Reason for stopping, if volunteered:
Moderator interpretation, separate from observation:
Follow-up question:
```

### Beta C concept cards

Every card says **Possible future idea — not available functionality or a delivery commitment**. Use synthetic examples, no actual receipts/spending/sensitive preferences.

| Concept | Neutral prompt after current-behaviour questions |
| --- | --- |
| Intelligent replenishment | Synthetic possibly-due-again suggestion: what evidence makes it useful/wrong, how dismiss/correct? |
| Recurring routines | Manual list reuse versus optional reminder: when is reminder unnecessary? |
| Retailer preferences | Optional suggested store with override: what changes between trips? |
| Household memory | What should be shared/personal/editable/forgotten when someone leaves? |
| Financial awareness | Partial subtotal with missing prices: what does it mean, what conclusions are unjustified? |
| Integrated assistance | Simple shopping need first, then optional pantry/retailer/financial help: which additions earn complexity? |

Keep brand evaluation under [R-BRAND](r-brand-001/evaluation.md). Concepts do not authorize a feature, payment experiment or branding rollout.

## 7. Participant profile and platform distinction

Propose five adults from five households, still requiring current authorization: two single-person households, two couples and one other shared household; overlapping mix of list and paper/notes/memory users; at least three without digital inventory; varied technical familiarity; EN/DE where feasible; Android manufacturers/screens varied; enlarged-text use and a regular TalkBack user where feasible. Ask settings, not diagnoses. Record convenience/relationship bias and unfilled coverage. One participant living with others is not a functional sharing test. No one is assumed recruited.

The five-person proposal does not replace twelve-person DE/UK R-GEO. Initial small cohorts discover problems, not national demand/market preference. Store opt-in counts are not statistical sample justification.

Official documentation checked **2026-12-07**:

- For personal developer accounts created after November 13, 2023, closed testing requires at least 12 testers continuously opted in for 14 days before applying for production access. PantryFlow account type/date/eligibility was not inspected; do not assume applicability or automatic approval. [Requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en).
- Internal testing supports up to 100 testers; direct feedback email is suitable, and open/closed tracks can provide private Play feedback. [Testing guidance](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en).
- Internal-only apps have a Data safety form exemption; closed/open/production require the relevant declaration, including SDK handling. This is not a blanket privacy-policy exemption. [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en).
- Policy requires accessible privacy information and account-deletion request routes inside/outside the app, with relevant retention disclosed. This report does not determine compliance of the current app/Console. [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en).

## 8. Proposed research gates — no approvals

| Gate | Evidence to satisfy | Assessment |
| --- | --- | --- |
| BR-G0 Research readiness | Scope/candidate; reconciled EN/DE information; approved private access/storage/retention/withdrawal; support capacity; reviewed measurement. | Pending; drafts and decisions incomplete. |
| BR-G1 Technical beta readiness | Installed candidate; current smoke/auth/account-support; scoped devices/accessibility; no unresolved critical security/isolation/data-loss findings; limitations disclosed. | Not established for selected current cohort/artifact. Historical evidence is not automatic pass. Sharing excluded only from current scoped test, not declared delivered. |
| BR-G2 Everyday usefulness evidence | Actual opportunity-based observations/follow-up, assistance/missingness/stopping/benefits retained. | Blocked by no participants/results; preparation can proceed. |
| BR-G3 Future concept-test readiness | Neutral problem-first guide/cards; suitable information arrangements; concepts separated from delivered tasks. | Draft prepared, not approved; no implementation/monetization decision. |

With five participants report counts/patterns, not population percentages/significance/adoption estimates. Missing return is not pass or automatic abandonment. Stage completion is an owner decision, not an automatic research/release gate. Existing [release follow-ups](../testing/production-follow-ups.md) and approved release scope remain independent; do not silently waive basic sharing for public 1.0 or introduce future concepts as release prerequisites.

## 9. Priority decisions and handoff

1. Select exact artifact/track: qualify existing AAB or separately authorize a later artifact.
2. Reconcile pack recovery/deletion/support/install/limits against it; review revised German.
3. Verify current live policy/deletion pages and Console declarations/account requirements.
4. Approve one small scope and its data arrangements: location/readers, actual deletion/withdrawal dates, support capacity, information and optional screenshots.
5. Authorize/run owner rehearsal before participant sessions, retaining build-specific evidence. No rehearsal was executed here.
6. Keep measurements manual; reconsider telemetry only for a necessary question manual methods cannot reasonably answer, with separate review/authorization.

Inspected files include the linked beta checklist/pack, release 0.1.2/0.1.3 records, H3 plan, R-GEO protocol/fixtures/information/gates/results, R-BRAND evaluation, benchmark protocol/results, website ownership/readiness and privacy draft, support/deletion runbooks, release follow-ups, Settings/legal-link source and crash configuration/scrubber. AAB bytes were hashed; no signing credential or environment file was opened. Official Play sources above were read. No Console, mailbox or hosted access was performed; no current CI/device/behavioural pass is claimed.

This persisted draft changes research documentation/navigation only. Structural/relative-reference checks are performed at persistence. Required independent Tier L Sonnet diff review remains outstanding; self-review is not that review. No tester contact, account creation, telemetry, paid service, Jira change or beta/release approval occurred.

## MR-P2 addendum — 2026-12-13

Reconciled **2026-12-13**, Europe/Berlin, for KAN-265 (BR-01A), against `origin/main` **`31360a5014503b42ae64b4d997551430cafb10e3`**, Jira (read on 2026-12-13) and the four public notice pages. The assessment above is preserved as written at `0feb0f9`. This addendum adds a dated reading and replaces nothing. No tester contact, recruitment, build, install, Console, mailbox or hosted access, or gate approval accompanies it. The only Jira write was moving KAN-265 to "Zu erledigen" at the package start (owner go).

### A1. What changed since `0feb0f9`

1. **BR-01-R1 operational record (2026-12-07).** The [beta operational readiness record](../release-readiness/2026-12-07-beta-operational-readiness.md) (commit `8ceb988`) is now the operator companion to this assessment. It compares artifacts (R1), revises the tester pack in place (R2), dates the disclosure evidence (R3), lists owner decisions **OD-1 to OD-5** (R4), defines a conditional owner rehearsal that has not been run (R5) and reassesses BR-G0 to BR-G3 (R6). It corrects one limitation of this assessment: the developer account type is recorded as **personal** in the [decision record](../planning/2026-11-19-slice-3-decision-record.md) (November 24 entry); account creation date and closed-test eligibility remain unverified. This addendum does not repeat R1 to R6.
2. **Tester pack.** The [EN/DE pack](../release-readiness/2026-11-29-beta-tester-pack-draft.md) is a conditional draft bound to a possible qualification of 0.1.3 (5), **not for distribution**. A sentence dated 2026-12-11 names operator guide section 7, with its identity challenge, as the deletion authority from the switch of owner decision N4. The switch is in force from the merge of the guide-fix docs PR; read here as PR #204 (`pantryflow/ic-n4-guide-fix`, merged 2026-12-11 as `e8cc775`), by its branch name.
3. **The 0.1.3 build and later source.** The [build ledger](../../pantry-flow/release-builds.json) still records version codes 1 to 5 only; no code-5 install or smoke result is recorded. OD-1 (candidate selection) remains pending as the owner chose on 2026-12-07. New since then: [app.json](../../pantry-flow/app.json) configures **0.1.4 (6)** since `45b4b83` (2026-12-12). That is a configured version, not a built artifact; no code-6 AAB is in the ledger. The code-5 source differs from the inspected head in **190 paths** under `pantry-flow/`, **28** of them under app/lib/hooks/components. Reproduce: `git diff --name-only 7e421614ab51b23dd3f17d1e5741e8c72d761717 31360a5014503b42ae64b4d997551430cafb10e3 -- pantry-flow`. The difference includes the in-app deletion screens, the release-build choice `--deletion-entry=on|off` (`45b4b83`) and the KAN-270 font-size fix (`1d58f91`). Code-5 qualification can use none of them.
4. **Account deletion.** KAN-58 is Fertig (2026-12-06); KAN-59 is In Arbeit. Migrations 00007 and 00008 were applied to hosted on 2026-12-08 ([hosted record](../testing/2026-12-07-hosted-00007-00008.md)). The function is deployed and the barrier stays **paused**: deletion is not activated ([operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md), hosted status 2026-12-11). Section 7 ran once on a disposable account and passed with deviations. Code 5 has no in-app deletion flow. The app README drift on this point is corrected in this package; GAP-21 stays open for its pre-session check (BR-B01, BR-B03, BR-B09).
5. **Recovery.** KAN-196 and KAN-197 are Fertig (2026-12-06). KAN-56 (real recovery delivery and deep links) is Backlog and KAN-42 In Arbeit. Recovery on a candidate build is still not qualified.
6. **KAN-50 (beta distribution).** In Arbeit; last updated 2026-11-27; its latest comment is the 2026-11-19 gate decision. No change in Jira since this assessment.
7. **KAN-98 (UX-08A).** No separate KAN-98 study plan exists in the repository at the inspected head (searched for `KAN-98` and `UX-08A`). KAN-98 and KAN-99 are Backlog. Owner decision **D-3** (2026-12-01, [remaining-work plan](../planning/2026-12-01-slice-3-remaining-work.md) section 8) made KAN-98/99 required for **Slice 3 acceptance**. It predates this assessment, which does not mention it. KAN-98 still carries the `public-release-gate` label; that difference is recorded here, not changed. The [2026-12-12 quality assessment](../quality/2026-12-12-claude-quality-assessment.md) carries the same evidence gap as Q27-08. D-3 is existing Slice 3 acceptance work, not a gate added by research: section 2's statement that research adds no prerequisite to release work still holds for BR-01 itself.
8. **Public notice pages.** All four pages that failed on 2026-12-07 were read on 2026-12-13 through the web-fetch tool (HTTP 200; the tool may serve cached pages). The EN and DE privacy pages show "Version of 2 December 2026" / "Stand: 2. Dezember 2026"; the deletion pages show no date. All four describe account deletion as an email request from the registered address. The privacy pages add that the account is deleted after confirmation by reply (EN) or by email (DE), and the English one handles a forgotten password by the same deletion. That is the route delivered today. By the project rule, the website changes only after a new feature, such as the in-app deletion flow, is available through the Play Store (owner, 2026-12-13; the [decision record](../planning/2026-11-19-slice-3-decision-record.md) already limits website text to delivered functionality, KAN-72/KAN-78). The pages' lag behind the deployed-but-paused deletion flow is therefore expected, not a gap; their update belongs to the release that ships the flow. One point needs the owner's check, and it is not a compliance finding: the deletion pages say sign-in flow records are not deleted automatically and their retention is not decided; the privacy pages list sign-in records without that statement. The reading is a bounded paraphrase of a tool read, not an archive. Console declarations remain unverified.
9. **Crash-event retention.** The [retention boundaries](../release-readiness/2026-11-26-deletion-retention-boundaries.md) set a recheck of the Sentry 90-day limit for **2026-12-13**, when the recorded trial ends. No recheck record exists at the inspected head; the recheck is due.

### A2. Blocker register, status 2026-12-13

| ID | Status | Reading |
| --- | --- | --- |
| BR-B01 | Holds | No candidate selected (OD-1). Code 5 has no recorded install or smoke result; 0.1.4 (6) is configured, not built. |
| BR-B02 | Partly addressed | R2 revised the pack in place as a conditional code-5 draft; it still must not be sent, and must be rebound if another artifact is chosen. |
| BR-B03 | Changed | The four pages are readable again and describe the delivered email route (A1.8). The sign-in record retention difference, Console declarations and the Sentry recheck (A1.9) remain open. |
| BR-B04 | Holds | No storage, readers or deletion dates approved (OD-3). |
| BR-B05 | Holds | Support capacity unconfirmed (OD-4). |
| BR-B06 | Holds | No participants and no results; `r-geo-001/results.csv` and `benchmark-results.json` are empty. |
| BR-B07 | Holds | Sharing is not delivered. |
| BR-B08 | Holds | No durable offline synchronization. |
| BR-B09 | Holds | Recovery (KAN-56) and physical accessibility (KAN-64) are not qualified on a candidate. The account-support route changed: deletions run through section 7; in-app deletion is not active. |
| BR-B10 | Holds | Scope undecided (OD-2). D-3 adds a 5 to 8 person study (KAN-98/99) at Slice 3 acceptance to the five-person beta, the twelve-person R-GEO and the brand study. |

### A3. What blocks BR-G0 and BR-G1

- **BR-G0 (research readiness):** the decisions in A4 (OD-1 to OD-5), and with them BR-B02 to BR-B05 and BR-B10.
- **BR-G1 (technical beta readiness):** a selected candidate (OD-1, BR-B01). For a later build, the owner also decides whether the deletion entry is built on or off, while activation stays on hold. The R5 rehearsal on the installed candidate (track, install, smoke, recovery, accessibility, support route) has not run (BR-B09). The open disclosure points of BR-B03 also apply.

Neither gate is assessed as passed. BR-G2 and BR-G3 are unchanged from R6.

### A4. Owner decisions for BR-G0, collected for MR-P5

BR-G0 needs the same decisions as R-GEO gates G3 to G5 ([gates.csv](r-geo-001/gates.csv)). They are listed once here, for MR-P5 (KAN-266 BR-01B, KAN-245 MR-03B). This list decides nothing.

| # | Decision | Source | BR-G0 item | R-GEO gate |
| --- | --- | --- | --- | --- |
| 1 | Candidate: qualify code 5, or authorize a later build (and its deletion-entry choice) through the release process | OD-1 | Scope/candidate | R-GEO G1 and G5 (install eligibility); also BR-G1 |
| 2 | Study scope and window: five-person supervised technical round, an optional everyday-use period, the twelve-person R-GEO and the KAN-98/99 study (one cohort or separate), with dates and time commitment | OD-2, D-3 | Scope/candidate | G3 (expanded scope review), G5 (quotas) |
| 3 | Final EN/DE participant information, version and wording | OD-3 | Reconciled EN/DE information | G3 |
| 4 | Private storage, named readers, contact/key separation, withdrawal cutoff and method, actual deletion dates, optional screenshots | OD-3 | Approved private access/storage/retention/withdrawal | G4 |
| 5 | Support capacity: monitored mailbox, three-day response, absence or pause plan | OD-4 | Support capacity | G5 (support route) |
| 6 | Disclosure evidence: the sign-in record retention difference between the notice pages (A1.8), Console Data Safety, active tracks and account testing status, Sentry retention after the trial (A1.9) | OD-5 | Reviewed measurement/disclosure | G3 (privacy review) |
| 7 | Recruitment approach and quotas, and approval of the EN/DE pack | R-GEO G5, KAN-98, OD-4 (pack review) | Reconciled EN/DE information (final pack) | G5 |

The recruitment go itself is an entry condition of MR-P7, not part of BR-G0.

### A5. Limits of this addendum

Jira states, the build ledger and repository records were read; nothing was built, installed or run on a device. Pages were read once through a tool and are not archived. No count here estimates prevalence. The sonnet review of this addendum is recorded in its pull request.

### A6. Follow-up, 2026-12-13 (after PR #229)

The text of A1 to A5 stays as written. The owner settled three of its open points on 2026-12-13:

- **A1.8 corrected.** The privacy pages do not contradict the deletion pages: they say sign-in records "stay for a time" after a deletion and link to the deletion page for details. The real point was that the deletion pages said these records are not deleted automatically, which has not held on hosted since 2026-12-08. A read-only hosted query on 2026-12-13 found 0 orphan flow-state rows ([retention boundaries, amendment 2026-12-13](../release-readiness/2026-11-26-deletion-retention-boundaries.md#amendment-2026-12-13-mr-p2-follow-up-crash-event-recheck-and-the-hosted-orphan-purge)). The deletion pages were updated in the website repository (site PR #8, merged as `d9a73ce`) and were checked live on 2026-12-13: HTTP 200 in both languages, the new wording, no cookie, the security headers present. This is a server-side behaviour already in effect, not an app feature, so the website rule of A1.8 does not hold it back. The website difference listed in BR-B03 and in A4 row 6 is closed with that live check; A6 supersedes those two rows on this point, and A2 and A4 stay as dated.
- **A1.9 done.** The crash-event recheck shows the Developer plan with 30-day retention since the trial ended on 2026-12-13. The published "up to 90 days" stays (owner decision). The recheck item in BR-B03 and in A4 row 6 is closed. Console declarations remain open.
- **A1.7 labels.** KAN-98 and KAN-99 now carry `slice3-acceptance` instead of `public-release-gate`, per D-3 (Jira comments 10212 and 10213).

The decisions of A4 stay with MR-P5 (owner, 2026-12-13).
