# BR-01-R1 — Beta operational readiness decision package

Prepared **2026-12-07**, Europe/Berlin. **Documentation prepared; no current candidate selected or qualified for a new cohort.** No distribution, recruitment, hosted operation, account creation, deployment, activation, telemetry or release approval occurred.

## Baseline and authority

Refreshed `origin/main` on December 7 and inspected **`3fb0226405a95a24d083846418694796b1b438d8`**. This is the default integration branch used by the [release-build runbook](2026-11-27-android-release-build.md), not a newly selected release execution revision. Work is isolated on `docs/br-01-r1-beta-readiness`, branched from that SHA. The previously active research branch, `docs/market-research-consolidation` at `5e25a923cc644d9fac9a2955afa9d0f879cd641a`, is preserved separately and is not the release source.

[BR-01](https://github.com/Micha0371/PantryFlow/blob/7e6d8e53a1663ef85ed21875c71679575272adaf/docs/market-research/br-01-beta-research-readiness-2026-12-07.md) inspected `0feb0f950b970e58fafcfc8f6ec6fd4867ecbf43`, whose application tree equals original main `57df8b1089d4313b97a77432ef0bf1f39520780a`. The eight subsequent commits through refreshed main change five documentation/metrics files and no `pantry-flow/` file. New evidence is the [owner-run KAN-197 hosted session probe](../testing/2026-12-06-kan197-hosted-session-probe.md): its endpoint observations are recorded, but recovery sessions were inferred rather than exercised and the in-flight-update case stays open. It is not a new phone smoke/recovery acceptance.

Release authority remains the approved decisions, dated release records, [beta entry checklist](2026-11-21-beta-entry-checklist.md), [H3 recovery plan](../planning/2026-12-04-package-h3-plan.md), [production follow-ups](../testing/production-follow-ups.md) and [deletion operator guide](2026-12-06-in-app-deletion-operator-guide.md). At the inspected revision, `pantryflow/package-i-c-gates` was unmerged and was not treated as deployed or integrated evidence. Jira state was not refreshed and is not inferred from branch names.

**Merge reconciliation, December 7:** PR #199 subsequently integrated the local I-c work into main `7342339ba70893c04c7b3e84a3fb2e55c8ecc26b`, now merged into this documentation branch. The artifact/source comparison below remains the dated comparison to `3fb0226`, not a comparison to this newer source. Integration establishes neither deployment, activation nor a new qualified artifact. The current interim runbook transitions B3/B4 to operator-guide section 7 from its first passed hosted run; no such run is established here. Preserve that transition and its identity challenge rather than assuming it is active. The tester pack preserves main's clarified pause rule: a reset/deletion request unanswered within three days pauses the round; deletion follows identity verification, not a three-day completion promise. Added 2026-12-11: the switch now follows owner decision N4 (2026-12-08): in force from the merge of the guide-fix docs PR; see the runbook note above B4.

## R1 — Artifact reconciliation; selection still pending

The [build ledger](../../pantry-flow/release-builds.json) records codes 1–5: preliminary 0.1.0 (1), 0.1.0 (2), 0.1.1 (3), 0.1.2 (4), 0.1.3 (5). This is build history, not proof of present distribution. Only code 5 was found in the main checkout's `pantry-flow/.verification/release/*.aab` inventory. Other build worktrees, owner archives and installed phones were not exhaustively inventoried.

| Field | Latest available local AAB | Last recorded owner-installed update |
| --- | --- | --- |
| Record | [0.1.3 release](2026-12-05-release-0.1.3-5.md) | [0.1.2 release](2026-12-03-release-0.1.2-4.md) |
| File | `pantryflow-0.1.3-5-7e42161.aab` | `pantryflow-0.1.2-4-d2da845.aab` (recorded, not found in inspected release folder) |
| Package | `com.householdkit.pantryflow` | same |
| Name / code | **0.1.3 / 5** | **0.1.2 / 4** |
| Build source | `7e421614ab51b23dd3f17d1e5741e8c72d761717` | `d2da8458ecec20074e4a380fc183f68f591339f7` |
| Recorded SHA-256 | `e8f6de8362cc7b327c1bd0fe11b94ea6c3f2d8b41d71d833e93b464ad201579f` | `362f742fd725e5ec6663945daf6645fecc097b02ca21dcdcf36ab124779c08d7` |
| Local verification this task | Rehashed bytes: **match**, 68,720,965 bytes | Not rehashed; record only |
| SDK minimum / target | Recorded 24 / 36 | Recorded 24 / 36 |
| Play evidence | Owner reported upload December 5 02:45 CET and publication 02:47; **track, rollout and installation unspecified** | Owner reported internal-track upload/release December 3 04:10/04:13 CET |
| Installed behavior | No code-5 install/smoke result found in inspected records | Owner saw 0.1.2, no warning, startup to pantry; explicitly a short install check, not full smoke |

The [0.1.0 (2) device acceptance](2026-11-30-step-11-device-acceptance.md) and [distribution-trust record](2026-11-30-b11-release-candidate-record.md) remain historical evidence for that artifact, not qualification of codes 4/5. AAB hashing does not establish a Play-delivered APK's hash or signer: Play App Signing transforms delivery. Qualification must bind package/version/code, installer/channel, date/device and applicable signing evidence to the release record.

Reproduce source comparison: `git diff --name-only 7e421614ab51b23dd3f17d1e5741e8c72d761717 3fb0226405a95a24d083846418694796b1b438d8 -- pantry-flow`. There are **152 changed paths**, including **27 under app/lib/hooks/components**. Material differences include list foreground retry/refresh, cart/restock matching and Undo, restored-name editing, recovery rejection/session handling, bounded auth reads/stalled sign-out, and local feature-gated account deletion plus its database/Edge/test work. Manifest version remains 0.1.3 (5), which therefore does **not** identify current-main code as the built artifact. Package manifest/lock changes include test/script additions; do not infer a freshly rebuilt artifact from them.

`lib/crash-reporting.ts` and `lib/crash-scrub.ts` are byte-equivalent between AAB source and inspected main. The code-5 source has Forgot password; it has no `lib/feature-flags.ts` or in-app deletion flow from the later package. Current-main fixes and local deletion tests cannot qualify code 5. No newer AAB is recorded in the inspected ledger.

**Owner decision OD-1 — pending:** select existing code 5 for separately authorized qualification, or authorize a later source/build through the existing process. On December 7 the owner explicitly chose to **keep selection pending and compare code 5 with current main**. This package honors that choice; it selects neither. Obtain current Console evidence of actual code/track/rollout/opt-in route without tester lists or credentials. No Play connector was exposed; no Console session was inspected. There was no mailbox, phone or hosted access. Do not publish, activate or promote to resolve an evidence gap.

## R2 — Single tester-pack reconciliation

The [existing authoritative EN/DE pack](2026-11-29-beta-tester-pack-draft.md) is revised in place, conditionally bound to possible code-5 qualification. It covers version/installer checks, private confirmation, shopping without pantry, current limits, support-first recovery, deletion requests, voluntary observation, data boundaries and pause/escalation. It stays **not for distribution** until OD-1–OD-5 and required candidate checks are resolved. It must be rebound if another artifact is selected; do not maintain a second copy in this record.

No replacement recovery procedure has been established by candidate-specific hosted/phone evidence. The pack therefore preserves the approved [B3 destructive fallback](2026-11-21-interim-reset-deletion-runbook.md) by explicit reference and explanation, rather than retiring it because source now has Forgot password. Its old “no recovery screen” sentence is dated November 21; it is not a current code-5 UI description. Support verifies control via a reply to the address registered on the account, explains data loss and obtains explicit confirmation before applying the existing process. The single-member safeguard remains. No owner-set password, silent deletion or privileged cleanup is introduced. H3 remains the route to qualifying in-app recovery and replacing fallback instructions in both languages. Added 2026-12-11: from the switch (owner decision N4, 2026-12-08: in force from the merge of the guide-fix docs PR), a B3 or B4 deletion is verified by the identity challenge and run by operator guide section 7, not by a reply; see the runbook note above B4.

The previous temporary-name assurance is replaced with verified package/version/channel and stop-on-uncertainty guidance. A temporary name alone does not establish identity. The old blanket desktop-confirmation success statement is not repeated as a code-5 pass; the pack instructs phone confirmation and support for failures. Existing security-warning investigation and three-day obligations remain. In-app self-service deletion, sharing and durable offline synchronization are not advertised.

## R3 — Disclosure evidence, checked December 7

| Item | Established evidence | Unverified/current action |
| --- | --- | --- |
| EN privacy | Historical November 30 publication, [website ownership](b5-website/README.md) | `https://householdkit.app/pantryflow/privacy` failed retrieval through the web tool |
| DE privacy | Same historical publication | `https://householdkit.app/pantryflow/datenschutz` failed retrieval |
| EN deletion | Historical support-request page | `https://householdkit.app/pantryflow/delete-account` failed retrieval |
| DE deletion | Historical localized page | `https://householdkit.app/pantryflow/konto-loeschen` failed retrieval |
| Crash configuration, code 5 | Source at its build SHA: PII off, automatic sessions off, screenshot/view hierarchy/failed requests/logs and performance integrations excluded; scrubbing before send/breadcrumb | Native/SDK payload, current project plan/retention and live notice consistency not reverified |
| Crash artifact evidence | Code-5 release record reports EU DSN in actual bundle and mapping uploads | No new bundle extraction, crash trigger or Sentry account access; upload success is not current payload/retention verification |
| Data Safety | Source/data-flow and historical declaration preparation exist | Actual current package-level Console answers and active tracks unavailable; no declaration accepted or changed here |
| Developer account | [Approved decision](../planning/2026-11-19-slice-3-decision-record.md), November 24 entry: **personal**, with closed-test requirement recorded | Account creation date/current Console eligibility and any production access remain unverified. Corrects BR-01's overly broad “account type not inspected” limitation; do not erase the existing record |

Retrieval failures do **not** prove site outage or incorrect policy text. The separate `Micha0371/householdkit-site` repository owns page text; no live page or Console setting was edited. Before sending, owner must supply current read-only evidence of all four pages (correct language, accessible content, contact, services/transfers, retention/deletion route) and actual Console fields/tracks/account testing status. Keep evidence redacted and dated; no account email lists. Historic [B5 risk acceptance](2026-11-30-b5-website-legal-readiness.md) is for the small supervised beta, with legal review due before closed testing/wider release. This package neither grants a compliance verdict nor widens that acceptance.

Official current platform documentation was read on December 7:

- [Testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en): personal accounts created after November 13, 2023 need a closed test with at least 12 continuously opted-in testers for 14 days before applying for production access. This is not a five-person research criterion or automatic production approval.
- [Track setup](https://support.google.com/googleplay/android-developer/answer/9845334?hl=en): internal testing supports up to 100 testers; direct email is a valid feedback channel; open/closed tests also allow private Play feedback. Track availability does not authorize invitations or release changes.
- [Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en): apps exclusively on internal testing do not need that form; closed/open/production and relevant SDK processing require applicable declarations. Verify **all active tracks**, not only the intended candidate's track. This exemption does not waive privacy/support obligations or prove the current app qualifies.
- [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en) and [account-deletion guidance](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en): accessible privacy information and discoverable in-app/external deletion-request routes and associated-data/retention handling are required as applicable. A web link may support a request path; it is not proof of an operational end-to-end deletion service.

Preserve [retention boundaries and owner decisions](2026-11-26-deletion-retention-boundaries.md): app rows, Auth flow states, provider/email logs, support correspondence, device data and crash events are different classes. Do not promise complete erasure or blanket EU-only processing. The recorded Sentry event maximum is 90 days; **recheck on 2026-12-13 when the recorded trial ends, or sooner if the plan changes**. Support retention is 90 days after case closure under the documented supervised-beta risk acceptance and any legal hold; it is not the research-note schedule. No new provider retention period is invented here.

## R4 — Owner operational decisions (none approved by this draft)

The owner supplied **no study window or approved private storage** on December 7. Actual dates and access authorization therefore remain unavailable. Filling plausible dates would not resolve this gap. Manual observation plus voluntary feedback is the proposal; no dashboard, SDK, new form or research backend is needed.

| Decision | Concrete choice/entry required | Present state |
| --- | --- | --- |
| OD-1 Candidate | Existing code 5 versus separately authorized later build; then exact artifact/track/installed evidence and rehearsal authorization | **Keep selection pending**, owner December 7 |
| OD-2 Initial scope | Confirm whether to use the previously planned up-to-five-adult supervised beta for current technical tasks only, or explicitly approve a bounded optional everyday-use period and return interview. Record dates/time commitment; no daily-use requirement | Study scope/window pending. No new invitations authorized; twelve-person R-GEO and 6–8-person brand study remain separate |
| OD-3 Information and private records | Approve final EN/DE information version, named storage/readers, contact/key separation, access controls, withdrawal cutoff/method and actual deletion dates in the table below | **No approved location or dates supplied**; collection blocked |
| OD-4 Operations | Michael Würthner confirms monitored mailbox, study availability, three-day response/reset/deletion capacity, absence coverage or pause plan, deletion-request processing and final EN/DE pack review | Existing obligations persist; current capacity/round-trip evidence pending. No new notification/contact authorization |
| OD-5 Disclosures/platform | Current four live pages, Console Data Safety/active tracks/account testing evidence, candidate crash/retention consistency; retain existing legal/security gates | Unavailable evidence remains explicit; no live changes authorized |

Before collection complete these **actual calendar fields**, privately if identity-bearing; approval/evidence reference can be recorded here without personal data:

| Required arrangement | Proposed basis | Actual approved value |
| --- | --- | --- |
| Session window / final follow-up date | One bounded scope from OD-2 | **NOT SET** |
| Research owner and named authorized readers | Owner Michael Würthner proposed; no other reader presumed | **NOT APPROVED** |
| Private storage and access method | Existing suitable private owner storage; restricted access; no public links, Git or Jira | **NOT APPROVED / NOT SUPPLIED** |
| Contacts / scheduling / identity key | Separate from coded observations, including storage/access boundary and mapping needed for withdrawal | **NOT APPROVED** |
| Contact/key deletion date | R-GEO proposal: 30 days after final return visit; choose exact date and resolve whether withdrawal remains locatable | **NOT SET (YYYY-MM-DD required)** |
| Raw coded-note deletion date | R-GEO proposal: 90 days after final return visit; include optional images and working copies | **NOT SET (YYYY-MM-DD required)** |
| Withdrawal cutoff and lookup method | Support contact plus participant code while key exists; do not require new sensitive identity details | **NOT SET**; cannot promise lookup after key deletion/anonymization |
| Optional screenshot/follow-up agreement | Separate optional choices; no recording by default | Final wording/version **NOT APPROVED** |
| Support case retention/deletion date | Existing 90 days after each case closure, subject to documented legal hold/risk disposition | Record actual case closure/deletion date privately per case; **no participant cases created here** |

Reuse [R-GEO information and agreement drafts](../market-research/r-geo-001/participant-materials.md), [its gates](../market-research/r-geo-001/gates.csv) and [R-BRAND evaluation safeguards](../market-research/r-brand-001/evaluation.md), adapting only the selected scope. The tester pack is participant-facing; this record is the operator/decision companion. Do not collect nationality, health/diet, household contents, receipts or purchase history for initial measurement. Store only task/outcome/assistance, elapsed time when observed, optional ease/reason, prompted-versus-voluntary return and build/language under a code. Absence of reply is not proof of abandonment.

Research withdrawal, app-account deletion, support-case retention and Play membership removal are separate requests. Explain those differences and offer the existing contact route; do not condition account deletion on research participation. Handle a deletion request through the verified registered-address process and applicable single-member/guard safeguards; escalate an unsupported household/request-row case rather than improvising. Keep the identity-bearing support thread and minimal operational log apart from coded research observations. Do not copy raw requests, identifiers or screenshots into Git/Jira. Retain only genuinely non-identifying aggregates after raw-note deletion; pseudonyms alone are not anonymity.

## R5 — Conditional owner rehearsal, not executed

**Entry:** OD-1 selects and authorizes qualification of an exact artifact; OD-4/5 confirm account-support/disclosure readiness. Use only separately authorized disposable accounts/synthetic data. Installing, creating accounts, recovery emails and ordinary app writes can touch hosted services; this document is a protocol, not a go to run them. Every protected hosted step retains its own authorization under the existing guides. Code-5 instructions below are conditional; rebind before testing any later build. Do not replay old qualifications as new results.

Record rehearsal ID, date/operator, protocol/pack version, AAB source/hash, installed package/version/code/installer, actual track, device/OS/locale/font/display, network, exact start state, outcome (`not_run`, `pass`, `fail`, `assisted`, `blocked`, `not_available`), redacted evidence and residual issues. No row below has been executed by BR-01-R1.

| Step | Check and expected evidence | Scope/safety boundary |
| --- | --- | --- |
| 0 Bind/install | Confirm approved Play route and package **0.1.3 (5)** if code 5 selected; installed identity/signing evidence per B11; no unexplained warning. Reconcile delivered artifact to release record, not AAB-to-APK byte equality | Stop on version/channel/identity mismatch or warning; do not clear personal data, trust antivirus or sideload |
| U Unaided first-use observation | After approved information, read a neutral card: with empty pantry, add three synthetic shopping entries, check/reopen one, find its state after reopen. Record unassisted/assisted/failed and interruptions; owner walkthrough alone is not participant first-use evidence | Keep guided instructions/recovery/security cases out of this observation; no participant session now |
| T1 Auth/confirmation | Candidate sign-up/login/logout, 15-character password behavior and private phone confirmation; errors remain understandable | Owner controls credentials; no links/tokens/screens with identifiers in committed evidence |
| T2 Recovery | Use the existing H3 warm/cold-start, new-password login, invalid/replayed/older link, resend/restart and sign-up regression checklist on the exact candidate; bind host read-back and cleanup evidence separately | **Pending qualification**, not a promised flow. Per-query/hosted approvals remain. Do not execute H3 cleanup or support fallback without separate explicit destructive authorization |
| T3 Shopping without pantry | Empty pantry; add/edit/check/reopen/remove synthetic shopping entries and reopen app; no inventory prerequisite | Expected delivered basic workflow, not named lists, purchase history or prediction |
| T4 Stock/reconciliation | Add synthetic pantry items; In Stock/Low/Out, edit, delivered restock and purchase reconciliation; verify intended item once and resulting state after restart | Use candidate behavior, not later cart/Undo fixes assumed from current main. Preserve known data-integrity/retry checks |
| T5 Persistence/refresh | Verify completed/open/pantry states after pull refresh, background/foreground and relaunch; record actual delay/loading/error behavior | Current-main foreground-retry fixes are not assumed shipped in code 5 |
| T6 Connectivity | Start online verified fixture; disconnect; attempt one distinct synthetic add/edit/check/remove, record each response and uncertain outcome; reconnect/reread before explicit retry, then restart | Truthful rejection/recovery is acceptable; never claim an offline queue. Detect acknowledged loss/duplicates; stop for data loss |
| T7 Accessibility | EN and DE; small screen; font scale 1.0/2.0; keyboard focus/visibility; TalkBack names, roles, state and navigation on auth, shopping and stock controls | Guided technical screen, not certification or completed native accessibility gate |
| T8 Support/deletion request | Verify Settings/public notice links and monitored mailbox route; prepare a synthetic request/registered-address verification walkthrough and expected closing confirmation | No request sent here. Real mailbox round trip/account deletion needs its own go; document blocked steps rather than deleting an account. No pending deletion activation |
| T9 Security/integrity | Review existing candidate-bound RLS/household isolation/grant and lifecycle evidence; compare approved synthetic account state boundaries; log stale/uncertain writes, retry duplicates and sign-out failure behavior | No adversarial/destructive hosted test or SQL added. Missing candidate/host evidence stays pending; local tests alone do not qualify hosted controls |

Pause on data loss, isolation exposure, security warning/finding, repeated crashes or inability to meet account-support commitments. Record a redacted issue and owner disposition before resuming; do not silently repair and count the original task as passed. End-state/cleanup arrangements must be approved before creating a disposable fixture, but cleanup itself is not authorized by this protocol. The existing [deletion guide](2026-12-06-in-app-deletion-operator-guide.md) states that deploy is not activation: never lift its barrier, remove request rows, disable guards or use its local teardown against hosted as a shortcut.

## R6 — Gate reassessment, no approvals

| Gate | Documentation state | Operational/evidence state | Required decision |
| --- | --- | --- | --- |
| BR-G0 Research readiness | Corrected conditional EN/DE pack and manual-record proposal prepared | **Operational decision pending:** no selected candidate, dates, approved private storage/readers, withdrawal/deletion calendar, current disclosure evidence or confirmed capacity | OD-1–OD-5; final participant information/pack approval before collection/recruitment |
| BR-G1 Technical beta readiness | Artifact comparison and conditional rehearsal prepared | **Candidate qualification pending:** code-5 track/install/smoke/recovery/accessibility/support checks not established for new round. Sharing lifecycle/offline sync unavailable, not failed adoption | Select/authorize exact qualification separately; preserve BETA/H3/security/deletion gates; no new candidate approval here |
| BR-G2 Everyday usefulness evidence | Manual observations/voluntary feedback proposed | **Participant evidence unavailable:** no new users/results assumed; no recruitment or data collection occurred | Explicit scope/readiness/recruitment go after BR-G0/G1; record opportunities, assistance, missingness and limitations |
| BR-G3 Future concept-test readiness | Existing R-GEO/R-BRAND and BR-01 drafts remain references; no expansion | **Explicit owner approval required** for separate concept information/storage/scope; no implementation or brand rollout | Keep future concepts separate from delivered tasks; no country, Premium or brand decision made |

“Documentation prepared” is not operational approval or candidate acceptance. Existing public-release sharing scope is not waived by excluding unavailable sharing from this rehearsal. Future research is not a prerequisite added to current release preparation. Country choice, Premium investment and brand implementation remain HOLD.

## Validation and handoff

Documentation-only Tier L. Candidate SHA/byte verification and source comparisons were read-only. Relative Markdown links passed (zero broken targets). EN/DE identity/support/provider fields and six corresponding sections passed a text consistency check; semantic wording was self-reviewed. Candidate source/hash matches the ledger and rehashed AAB. Git whitespace passed; only this record, the existing pack and documentation navigation changed. No application tests, device rehearsal, hosted queries, mailbox/Console actions or CI were executed for this documentation change. Independent Sonnet diff review remains outstanding; the required model is unavailable in this session and Codex self-check is not that review.

Next owner actions, in order: decide OD-1 when ready; obtain redacted current Console/site/provider evidence and confirm support capacity; finalize OD-2/3 actual dates/access/information; authorize only the selected candidate's necessary qualification steps; review results and approve final pack/recruitment separately. All pending decisions above remain pending until supplied; this package is reviewable now and not an automatic release authorization.
