# Slice 3 — quality-assessment integration (Jira dry run)

> Historical planning snapshot. The import is complete; implementation status belongs in Jira. See [current documentation](../README.md). Decision sections below remain part of the approval history.

**Status: APPROVED by the product owner on 2026-11-18** ("approved, slice 2 accepted, please tag, kan 6 approved for closure … slice 2 tag is current baseline for regression testing"). Backlog approval does not authorize implementation, an external beta or a public release; those remain separate decisions.

**Owner decisions recorded with the approval:**
- **S3-Q1:** this plan is approved.
- **S3-Q2:** Slice 2 is accepted. The annotated tag `pantryflow/slice-2-baseline` → `ec0dbdd` was created and pushed, and it is the current baseline for regression testing.
- **S3-Q14:** KAN-6 was moved to Fertig.

These decisions changed the approved drafts in two ways:
- The KAN-40, KAN-41 and KAN-52 refinement texts now record the acceptance and the tag.
- One refinement was added to KAN-49, recording the regression baseline. That makes 18 refinements instead of 17.

The baseline table below shows the state before approval.

- **Operation ID:** `PF-S3-QA-INTEGRATION-20261118`
- **Drafts:** [2026-11-18-slice-3-qa-integration-drafts.json](https://github.com/Micha0371/PantryFlow/blob/74eb77e9560803a0cb9d2eb3ec9a576b29ab84d6/docs/planning/2026-11-18-slice-3-qa-integration-drafts.json), the exact payloads for section C.
- **Source assessment:** [2026-11-18 quality assessment baseline](../quality/2026-11-18-quality-assessment-baseline.md). Overall B (84.5); usability C (75); development GO, subject to Slice 2 acceptance; external beta CONDITIONAL GO; public production NO-GO.
- **Revised Slice 3 objective (owner brief, 2026-11-18):** PantryFlow — Slice 3: Usability, Product Refinement and Launch Readiness. The guiding principle is that PantryFlow must reduce household administration, not become another administrative obligation.

**Independence.** The assessment was written by the agent that implemented the Slice 2 follow-ups, and so was this plan. Every finding was therefore re-checked against the source before getting a disposition (section B, "Verified"). Recommendations stay recommendations: for example, F-05 says how many taps a status change takes, but it does not fix a design.

## Baseline (verified 2026-11-18)

| Item | State | How verified |
| --- | --- | --- |
| Repository | `origin/main` = `ec0dbdd` (merge of PR #40). That is the assessed commit, so main has not moved since the assessment. | `git fetch`, `git log` |
| Owner's main checkout | Branch `pantryflow/profile-baseline-reconciliation` at `f7a198f`, already merged into main. It holds three untracked Slice 3 planning files: the 2026-11-17 dry run, the creation record and the drafts JSON. Jira descriptions reference them, but they aren't on main (decision S3-Q12). | `git status`, `git merge-base` |
| Open PRs | None | GitHub API, unauthenticated |
| Tags | `pantryflow/slice-1.1-baseline` and `pantryflow/sdk58-validated` only. **No Slice 2 baseline tag.** | `git tag` |
| KAN-6 (Slice 2 epic) | Backlog, no comments | Jira CLI `get`, `comments` |
| KAN-51, KAN-52 | Backlog, no comments | Jira CLI |
| Slice 2 follow-ups | KAN-27, KAN-32 to KAN-39 and KAN-84 to KAN-86 are Fertig | Jira CLI, PRs #36–#40 |
| Slice 3 backlog | 44 issues, KAN-40 to KAN-83 (1 Epic, 11 Tasks, 32 Subtasks), all Backlog. The highest key is KAN-86. | Jira CLI `get` for KAN-40 to KAN-95 |
| KAN-40 title | The owner already renamed it to "[Slice 3] Usability, Product Refinement and Launch Readiness" on 2026-11-18. The description still says "hardening, not a feature-expansion slice". | Jira `updated` field |
| Stale text in existing issues | KAN-41, 45, 53, 63 and 64 say KAN-34 is "in CI" and that `Input.tsx` renders plain error text. Both are outdated. | Code on `ec0dbdd`, Jira |
| Hosted `00004` | Applied and verified on 2026-11-11 (`docs/testing/hosted-shopping-migration.md`). The assessment didn't re-verify it. | Repository record |
| Advisory register | Last assessed 2026-11-09 and says "zero high". `npm audit` on `ec0dbdd` showed a new high (picomatch). | `docs/security/tooling-advisories.md`, assessment log |
| CI | android runs only on dispatch, schedule or a `[full-e2e]` push. The required checks are fast, database and SonarCloud. | Workflow file, branch protection |
| Specs | PRD §2 lists sharing, the premium split and the 75-item limit as MVP; Flow 3 targets 2–3 taps. Slice 2 plan D3 (prompt) and D5 (filters, German and the language switcher deferred). There is no standalone Slice 3 spec. | Files on `ec0dbdd` |

**What the CLI can do.** The approved Jira CLI can:
- create issues: summary, type, parent, description, labels, plus priority for Tasks only;
- update an existing issue's summary, description and labels.

It cannot:
- set priority on Subtasks, because Jira's creation screen doesn't expose it, so it defaults to Medium;
- change parent or priority on existing issues;
- create native issue links.

The plan works within those limits:
- Subtask priority is carried in a `p1`, `p2` or `p3` label and stated in the description.
- Dependencies are descriptive references, as in the original Slice 3 import.

## A. Existing backlog assessment

- **Epic.** [KAN-40](https://michaelwuerthner.atlassian.net/browse/KAN-40) has the revised title. Its description needs the revised objective, the principle and the new workstreams (refinement).
- **Tasks and Subtasks.** KAN-41 to KAN-50 and KAN-80, with subtasks KAN-51 to KAN-79 and KAN-81 to KAN-83. They already cover most launch-readiness findings:
  - password recovery (KAN-42), deletion and retention (KAN-43), EN/DE (KAN-44);
  - accessibility qualification (KAN-45), security, migrations and recovery (KAN-46), iOS (KAN-47);
  - website and feedback (KAN-48), regression and GO/NO-GO (KAN-49), beta and public gate (KAN-50), password policy (KAN-80).
- **What they don't cover:** everyday usability (F-05, F-06, F-14), crash reporting (F-11), test and CI hygiene (F-08, F-12, F-15), legacy cleanup (F-18), performance evidence, process proportionality, and an explicit external-beta entry gate.
- **Slice 2 acceptance:**
  - not recorded: KAN-6 and KAN-52 are Backlog and no Slice 2 tag exists;
  - all Slice 2 follow-up work is merged and closed;
  - KAN-52 is the existing closure task, so it gets refreshed evidence rather than a duplicate.
- **Existing blockers:**
  - Public release: KAN-42, 43, 44, 45, 46, 50 and 80 (all marked mandatory public-release gates).
  - iOS: KAN-47.
  - Slice 3 acceptance: KAN-49.
  - Slice 3 implementation: KAN-41 (readiness).
  - External beta: no gate exists. This plan adds BETA-01 and its three security and operations prerequisites.

## B. Finding traceability matrix

"Verified" means the finding was re-checked on `ec0dbdd` in this planning pass.

| Finding | Current status (verified) | Existing Jira key | Proposed action | Priority | Release impact |
|---|---|---|---|---|---|
| F-01 Password recovery | Open. `lib/auth.tsx` has no recovery operation. | KAN-42, KAN-54–56; policy KAN-80–83 | **Covered; existing issue requires refinement** (KAN-42: enumeration and abuse protection, session handling, KAN-80 policy, interim beta path in BETA-01) | P1 | Public release; beta needs the interim path (BETA-01) |
| F-02 Account deletion and retention | Open. Settings has Sign out only. | KAN-43, KAN-57–59 | **Covered; refine** KAN-43: single-household contract that doesn't presume Slice 4 sharing, per-table attribution, interim beta request path | P1 | Public release; beta needs the interim path |
| F-03 iOS build and validation | Open; no iOS build. Also `announceError` is Android-only. | KAN-47, KAN-68–70 | **Covered**; **new Subtask** A11Y-02 (VoiceOver error announcements, PF-IOS-001) | P1 for iOS | iOS release only |
| F-04 Selection chips inaccessible | Confirmed: `OptionChips.tsx` Pressables have no role or state | KAN-45 / KAN-63 | **New Subtask** A11Y-01 under KAN-45 (KAN-63's own rule asks for a scoped follow-up for confirmed gaps). KAN-45, KAN-63 and KAN-64 are refined for stale context. | P1 | Public release, Slice 3 acceptance |
| F-05 Status change takes 3–4 taps | Confirmed: status changes only in the edit screen | — | **New Subtasks** UX-01A (design, owner approval) and UX-01B (implementation) under the new usability Task | P1 | Slice 3 acceptance |
| F-06 No search, sort or filter | Confirmed: no search or filter in `index.tsx` and `pantry-data.ts` | D5 (no Jira issue) | **New Subtasks** UX-02 (search, P1) and UX-03 (sort and filter evaluation, P2). **PO decision**: revise D5 (KAN-51 refinement). | P1 search / P2 sort | Slice 3 acceptance (search) |
| F-07 Stale advisory register | Confirmed: register dated 2026-11-09 says zero high; audit shows a picomatch high | KAN-66 (KAN-27 is unrelated: Sonar, Fertig) | **New Subtask** SEC-01 under KAN-46; KAN-66 refined so its advisory part moves to SEC-01 | P1 investigation | External beta |
| F-08 Android E2E not required | Confirmed: android `if:` limited to dispatch, schedule or `[full-e2e]` | — | **New Subtask** TEST-02 under the new engineering Task; branch-protection change separately approved | P2 | Recommended before Android production |
| F-09 German incomplete | Confirmed: `de.ts` is a stub | KAN-44, KAN-60–62 | **Covered**. New UX tasks list their strings for KAN-60; no change to KAN-44. | P1 | Public release |
| F-10 PRD-versus-slice scope | Confirmed: PRD §2 sharing, premium and 75 items; no slice schedules them | KAN-51 | **Requires product-owner decision**; **refine** KAN-51 with the proposed roadmap decision record (appendix 1) | P1 decision | Public release (decision) |
| F-11 No crash or error monitoring | Confirmed: no SDK in `package.json` | Not covered (KAN-66 is logging; KAN-73 is user feedback) | **New Subtask** OPS-01 under KAN-46 (vendor decision, then integration) | P1 | External beta |
| F-12 No test timeout | Confirmed: `node --test` without a timeout | — | **New Subtask** TEST-01 | P2 | Development quality |
| F-13 Pantry rows lack semantics | Confirmed: `PantryItem.tsx` Pressable has no role or label | KAN-63 | **New Subtask** A11Y-01, combined with F-04 | P1 (raised from Low: same fix, same gate) | Public release |
| F-14 Return doesn't save | Confirmed: `add-item.tsx` has only `autoFocus` | — | **New Subtask** UX-04 (Return-to-save plus a continuous-entry evaluation) | P1 workflow / P2 detail | Slice 3 acceptance |
| F-15 Gradle flake | One occurrence (run 44225392722 attempt 1); the re-run passed | — | **New Subtask** CI-01: investigate, and close as monitored without evidence | P3 | None |
| F-16 Prompt orchestration in the 307-line screen | Confirmed: 307 lines | — | **Folded into** UX-01A: extract only if the new status control reuses it (ARCH-01) | P3 | None |
| F-17 Hosted Slice 2 schema not verified | **Recorded as applied and verified 2026-11-11**; not re-verified since | KAN-29 (Fertig), KAN-46/67 | **Already addressed (recorded)**; **new Subtask** SEC-02 refreshes it read-only before beta | P1 before beta | External beta |
| F-18 Legacy Emergent scaffold | Confirmed: `frontend/`, `backend/`, root `tests/`, `test_reports/`, `test_result.md`; no workflow references | PF-LEGACY-001 (no Jira issue) | **New Subtask** ARCH-02 | P2 | None (Sonar accuracy) |
| F-19 DMARC `p=none` | Confirmed in `production-follow-ups.md` (PF-EMAIL-002) | KAN-66 | **Covered; refine** KAN-66 with a staged enforcement plan, no automatic change | P2 | Before public production |

No finding is dropped. No finding is fully deferred. F-15 and F-16 are conditional: each can end in "no change", with the reason recorded.

**Other items from the brief:**

| Item | Disposition |
|---|---|
| SEC-03 (PF-DATA-001) | KAN-67 refined |
| SEC-04 (PF-PREMIUM-001) | KAN-65 refined |
| SEC-05 | Is F-19 (KAN-66) |
| TEST-04 | KAN-74 refined |
| ARCH-03 | Exclusion text in the engineering Task |
| Performance (§11) | PERF-01 |
| Operational readiness (§12) | OPS-01, BETA-01, KAN-48/72/73/77/67 |
| §14 | New governance Task with GOV-01 and GOV-02 |
| §15 | QA-01 under KAN-49 |

## C. Proposed Jira changes

The imported issue descriptions are maintained in Jira. The [2026-11-18-slice-3-qa-integration-created](2026-11-18-slice-3-qa-integration-created.md) preserves the key map and operation outcome.
The [original approved payload and descriptions](https://github.com/Micha0371/PantryFlow/blob/74eb77e9560803a0cb9d2eb3ec9a576b29ab84d6/docs/planning/2026-11-18-slice-3-qa-integration-dry-run.md) remain available at the pre-cleanup commit; do not replay this completed import.

## D. Usability improvement backlog

All items sit under the new Task **PF-S3-T11, "[Slice 3] Simplify everyday household workflows"**.

| Item | Class | Interaction design | Expected effort reduction | Depends on | Required accessibility and regression tests |
|---|---|---|---|---|---|
| UX-01A design / UX-01B implementation | **Mandatory** (P1) | Explicit selection of all three statuses from the list. Candidates: a status badge that opens a three-option selector, a long-press menu, or a segmented control in an expanded row. No blind cycling. The owner picks a design before implementation. | Status change: 3 → ≤ 2 taps. Change plus add to list: 4 → ≤ 3. | KAN-41; D3 rules (`offersShoppingAdd`, shopping add operation, mutation guards); F-16 decision | Role, label, selected state and a result announcement; transition matrix, prompt suppression, failed add, double tap, scope-change tests; Maestro with database read-back; TalkBack |
| UX-02 search | **Mandatory** (P1) | Search field on the Pantry tab that filters the loaded household list locally; distinct no-match state with a clear action | Finding an item: scrolling → typing a few letters | KAN-51 D5 revision | Labelled field, announced result count; normal, empty, no-match, clear and post-mutation tests; Maestro step |
| UX-03 ordering and filter | Discovery (P2) | Evaluate alphabetical order, Low/Out first, or one status filter; one default; no filter panel | To be measured after UX-02 | UX-02 | — (decision only) |
| UX-04 faster creation | **Mandatory** for Return-to-save (P1); continuous entry only if measured easier | Return saves; a possible "stay on form after save" or "Save and add another" option | 20 items: about 40–80 taps → about 20–40, plus typing | KAN-41 | Valid, invalid and duplicate Return; double submit; failed save keeps values; Maestro add via Return |
| UX-05 bulk entry | Discovery (P2) | One item per line, with per-item added or rejected feedback; prototype allowed | To be determined; compared with UX-04 | UX-04 measurements | — (decision only) |
| UX-06 consistency review | Review is mandatory; fixes depend on severity | Pantry and Shopping forms, Save/Cancel/Remove, navigation, errors, retry, dialogs; undo is investigated only | Removes friction points found in the review | UX-01B and UX-02 designs | Test-first per confirmed fix |
| UX-07 first use and Settings | **Mandatory** (P1) | Clear empty-state action, understandable confirmation states with resend, short grouped Settings for recovery, language, deletion, support and feedback | Fewer dead ends on first use | KAN-42, 43, 44, 48 deliver the entries | Empty and confirmation screen tests; EN/DE first-use walkthrough; TalkBack on Settings |
| UX-08A prepare / UX-08B run usability study | Public-release gate (P1); can run during the closed beta | 5–8 ordinary household users, the 9 workflows from the brief, observed versus reported | Evidence, not a reduction | UX-01B, UX-02, UX-04 in a build; BETA-01 if run with beta testers | — (the study is the evidence) |

Accessibility is built into each item's acceptance rather than postponed. A11Y-01 (chips and rows) is independent of all of them and can go first.

## E. Dependency-ordered implementation plan

**Risk tiers** follow the proposed governance Task (PF-S3-T13): L (low), M (medium), H (high).

| Phase | Work | Tier | Blocking dependencies | Parallel with |
|---|---|---|---|---|
| 0. Decisions (no code) | KAN-52 Slice 2 acceptance and tag decision; KAN-51 roadmap and D5; UX-01A design; KAN-57 deletion design; KAN-81 password policy; OPS-01 vendor choice; KAN-71 website; GOV-01 tiers; KAN-68 iOS prerequisites inventory | — | Owner availability | Everything in phase 0 runs in parallel |
| 1. Quick, independent | TEST-01 timeouts; SEC-01 advisory reassessment; A11Y-01 chips and rows; UX-04 Return-to-save; ARCH-02 legacy cleanup; PERF-01 "before" measurement | L–M | KAN-41 readiness, for app changes | Each other |
| 2. Core usability | UX-02 search → UX-01B direct status (after UX-01A approval) → UX-06 review → UX-03 evaluation | M | Phase 0 decisions D5 and UX-01A | Phase 3 data work |
| 3. Account lifecycle and language | KAN-80/42 recovery and policy; KAN-43 deletion; then KAN-44 German, after the new UX strings settle; UX-07 places the Settings entries | H (auth, deletion), L–M (strings) | KAN-81, KAN-57 decisions | Phase 2 (different files); iOS prerequisites |
| 4. Beta preparation | OPS-01 integration; SEC-02 hosted re-verification; KAN-72 beta subset; KAN-77 Android beta artifact; BETA-01 checklist; TEST-02 E2E gate (design); CI-01 | M–H | OPS-01 vendor; hosted-read authorization | Phase 3 |
| 5. Closed beta and external evidence | Closed Android beta, once BETA-01 is signed; UX-08A then UX-08B; KAN-45/64 TalkBack audit including new controls; iOS: KAN-68 → A11Y-02 → KAN-69/70 | M | BETA-01 owner sign-off; Apple prerequisites | iOS runs on its own track |
| 6. Acceptance | KAN-74 matrix (TEST-04); KAN-67 populated migration and restore; KAN-65 premium review; KAN-66 redaction and DMARC plan; PERF-01 "after"; KAN-75 exact-head Android; QA-01 independent assessment; KAN-76 GO/NO-GO; KAN-78/79 platform decisions | M–H | All mandatory items | — |

**Independent workstreams:**
- iOS (KAN-47 + A11Y-02);
- website and public content (KAN-48);
- engineering hygiene (PF-S3-T12);
- governance (PF-S3-T13);
- usability (PF-S3-T11);
- account lifecycle (KAN-42/43/80).

The main serial chain is: decisions → UX-01A → UX-01B → German (KAN-44) → TalkBack audit → regression → GO/NO-GO.

## F. Decisions requiring approval

> **Update 2026-11-19:** S3-Q3, S3-Q4 (D5), S3-Q6 (OPS-01) and S3-Q7 are decided, with amendments, in the
> [Slice 3 decision record](2026-11-19-slice-3-decision-record.md), which also decides KAN-81 and KAN-57 (S3-Q8).
> The table below is the original proposal and is not edited.

| ID | Decision | Recommendation | Where it lands |
|---|---|---|---|
| S3-Q1 | Approve this dry run, then apply 28 creates and 18 refinements | **Approved 2026-11-18** | This operation |
| S3-Q2 | Accept Slice 2, and authorize a `pantryflow/slice-2-baseline` tag on `ec0dbdd` | **Accepted 2026-11-18; tag created and pushed** | KAN-52, KAN-6 |
| S3-Q3 | Roadmap: Slice 4 basic sharing; 1.0 as a free public app; premium later on validated demand; any item-count safety limit kept separate from monetization | Approve as proposed (appendix 1); amend the PRD only by an explicit note | KAN-51 |
| S3-Q4 | Revise D5: pantry search moves into Slice 3; sort and filter follow the UX-03 evaluation | Approve | KAN-51, UX-02, UX-03 |
| S3-Q5 | Direct status interaction design | Decide after UX-01A presents the options | UX-01A |
| S3-Q6 | Crash and error reporting service (privacy, EU residency, cost, maintenance) | Decide from OPS-01's comparison; crash and errors only, no analytics | OPS-01 |
| S3-Q7 | Beta platform, audience and timing: closed Android beta before Slice 3 GO and before German? | Closed Android beta after BETA-01, without waiting for German or Slice 3 GO | BETA-01, KAN-50 |
| S3-Q8 | Existing open decisions: password policy and rollout; deletion and retention boundary; first-launch and language precedence; website stack, repository and feedback channel | Unchanged | KAN-81, KAN-57, KAN-61, KAN-71 |
| S3-Q9 | Make Android E2E a required check for app-code PRs (branch protection) | Decide after TEST-02's design and cost estimate | TEST-02 |
| S3-Q10 | Remove the legacy scaffold (git history keeps it) or move it to an archive branch | Remove | ARCH-02 |
| S3-Q11 | Adopt risk-tiered governance | Approve after GOV-01 | GOV-01 |
| S3-Q12 | Commit the three untracked 2026-11-17 Slice 3 planning files from the main checkout. Jira descriptions cite them, but they exist only locally. | Commit them unchanged in this PR | Repository |
| S3-Q13 | Native Jira dependency links: the CLI can't create them | Keep descriptive references; add native "blocks" links by hand only if you want them on the board | Jira |
| S3-Q14 | Close KAN-6 | **Approved and done 2026-11-18** | KAN-6 |
| S3-Q15 | Usability-study recruitment and consent (UX-08) | Decide when UX-08A is ready | UX-08A |

## G. Issue counts

| Measure | Count |
|---|---|
| Existing Slice 3 issues reused (KAN-40 to KAN-83) | 44: 18 refined, 26 unchanged |
| Existing issues requiring changes (description append and one label) | 18: KAN-40, 41, 42, 43, 45, 46, 49, 50, 51, 52, 53, 63, 64, 65, 66, 67, 72, 74 |
| New Tasks | 3: PF-S3-T11 usability, PF-S3-T12 engineering, PF-S3-T13 governance |
| New Subtasks | 25: UX-01A, UX-01B, UX-02 to UX-07, UX-08A, UX-08B (10); A11Y-01 (KAN-45); A11Y-02 (KAN-47); SEC-01, SEC-02, OPS-01 (KAN-46); QA-01 (KAN-49); BETA-01 (KAN-50); TEST-01, TEST-02, CI-01, TEST-03, PERF-01, ARCH-02 (T12); GOV-01, GOV-02 (T13) |
| New native dependency links | 0. Not supported by the CLI; dependencies are written into descriptions (S3-Q13). |
| Deferred findings | 0 fully deferred. F-15 and F-16 are conditional and may close with no change. F-17 is already addressed and gets a refresh. |
| Issues deleted, reparented or re-prioritized | 0. KAN-6 was transitioned to Fertig separately, on the owner's explicit approval. |

**Deferred functionality** (unchanged exclusions, or decisions still outstanding):
- household sharing (proposed for Slice 4);
- premium, payments and item limits;
- offline queue;
- barcode, recipes and expiry;
- bulk-entry implementation (after UX-05);
- undo implementation (after UX-06);
- export;
- extra languages;
- a custom backend, generic HouseholdKit framework, repository or service layer, or global state library.

## Apply procedure (after approval)

1. Re-read every target issue and confirm it hasn't changed since this dry run: compare `updated` timestamps with the baseline. If one has changed, stop and reconcile before writing.
2. Check the project for the new backlog-ID labels (for example `pf-s3-t11`). Skip any create whose label already exists, and reconcile partial writes before any retry.
3. Create the 3 Tasks first, then the 25 Subtasks. For each: write the input to `tools/jira/*.local.json`, preview, apply with the exact `--apply` flag, then read it back (parent, type, labels, priority, description).
4. Resolve the `{PF-S3-…}` placeholders to the created keys. Apply the 18 refinements: the new description is the existing description verbatim plus the appended block; the labels are the existing labels plus `qa-2026-11-18`. Preview, apply, read back.
5. Run a final paginated read-back of the whole Slice 3 hierarchy, and write a creation record next to this file.
6. One writer, sequential. No automatic retries. Credentials are never printed.

## Appendix 1 — Draft product decision record for F-10 (proposed, not approved)

**Context.** PRD v1.1 §2 defines these as MVP scope:
- a shared household: invite one other user, 2 members free;
- a free/premium split: 75 items free.

The implemented slices are:
- Slice 1.1: pantry;
- Slice 2: shopping list, with D1–D6.

The planned Slice 3 also schedules neither sharing nor premium. The database already has `households`, `household_members` with `UNIQUE(user_id)`, and an unused `profiles.is_premium`.

**Proposed decision:**
1. **Slice 3:** usability, product refinement, hardening and beta readiness (KAN-40).
2. **Slice 4:** basic household sharing (invite, membership, permissions per PRD §11). Account deletion in Slice 3 is specified for single-member households and names what Slice 4 must revisit.
3. **PantryFlow 1.0:** a free public application without premium gating.
4. **Premium:** a separate future milestone, started only on validated user demand. It requires the PF-PREMIUM-001 audit and a pricing decision first.
5. **Limits:** any inventory safety limit (for example against abuse or performance) is an operational limit with its own rationale. It is not the PRD's 75-item monetization limit.

**Consequences:**
- The PRD stays authoritative and unchanged until the owner approves an explicit amendment note.
- 1.0 marketing and store text must not promise sharing.
- KAN-65 records the `is_premium` disposition.

**Status:** awaiting owner decision (S3-Q3).
