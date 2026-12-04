# Slice 3 Jira backlog — approved import history

> Historical planning snapshot. The import is complete; implementation status belongs in Jira. See [current documentation](../README.md). Decision sections below remain part of the approval history.

Date: 2026-11-17. **No Jira writes have been made. No application changes, hosted queries/migrations, DNS/SMTP changes, deployments, purchases or distribution occurred.**

The complete owner brief (section 8) requires: “Do not make Jira writes until I approve the dry-run report.” This report is the approval checkpoint, not approval to implement or launch.

## Current baseline and evidence

- Existing workspace branch: `pantryflow/profile-baseline-reconciliation` at `f7a198f`, clean before planning. It is not current main. Planning used a separate source snapshot of `origin/main` **2186d50414c6f7ea8a78c938f973efede3f7192e**, merge of PR #35.
- Approved Slice 1.1 tag: `pantryflow/slice-1.1-baseline` → **df57e2f**. Remote tags contain no validated Slice 2 baseline tag. Latest merged main is a candidate reference, not a newly approved/tagged baseline.
- Current-main [scheduled full CI 43871390297](https://github.com/Micha0371/VSCode-Environment/actions/runs/43871390297) passed, including Android. [Push CI 43357560354](https://github.com/Micha0371/VSCode-Environment/actions/runs/43357560354) passed. Sonar analysis on this head passed. Evidence was inspected through GitHub; suites were not rerun by this planning task.
- GitHub currently reports **zero open PRs**. Jira reports 37 visible issues, one complete page. KAN-7/11/15/19/23 and their core subtasks are Fertig. **KAN-6 remains Backlog**, so final Slice 2 acceptance is not inferred. T1 reuses KAN-6/KAN-23 evidence rather than creating replacement Slice 2 closure issues.
- Current migrations are 00001–00004; local/CI config expects PostgreSQL 17. Hosted adoption/reconciliation/00004 execution are documented, not newly verified here. Fresh hosted operations remain separately authorized and require drift/ledger checks.
- **Owner update during this audit:** KAN-34 is currently in CI and final review. Jira's inspected status was Backlog and current-main `components/Input.tsx` still has plain error Text; these reflect pending integration, not missing or abandoned implementation. KAN-39 cites field-error device evidence from `fc22508`. T1/T5 reuse KAN-34 and require its final checks/review/merge evidence before declaring it delivered. KAN-39 remains the separate screen-level announcement follow-up. The earlier zero-open-PR snapshot is time-specific and must be refreshed before backlog creation.

## Sources and precedence

Read current-main PRD (`docs/A_PantryFlow_PRD.md`), historical architecture/reuse documents B/C/F, Slice 2 D1–D6 implementation plan and step 3/4/5 plans, shopping database decision record, current auth/locale/settings/providers/data modules/components/app config/migrations, behavioral matrix, testing/hosted migration/baseline records, production follow-ups, tooling advisory register and the secured Jira README/implementation. Existing KAN-6/23/27/32/34/36/37/38/39 descriptions were inspected read-only.

The full owner brief of 2026-11-17 is the proposed Slice 3 planning scope. **No standalone approved Slice 3 specification was found.** Historical statements about greenfield implementation, shopping removal-on-check, sharing, premium, post-MVP password recovery or FlutterFlow must not override current implementation and later decisions. Detailed implementation choices remain approval gates.

## Architecture that the backlog reuses

| Current implementation | Consequence for Slice 3 |
| --- | --- |
| `lib/auth.tsx`, `lib/supabase.ts`, AuthGate; native PKCE/callback/intent recovery | Extend existing recovery/session paths; no parallel auth client or server. |
| `household-scope`, `household-list`, Pantry/Shopping providers, `useItemMutation.current()`, `useSingleOpen` | Reuse identity/focus guards and navigation locks; preserve existing business logic separation. |
| `00001` owner-household cascade; `00002` pantry creator SET NULL; `00004` shopping creator/link SET NULL | Approve deletion semantics from actual FKs before implementation; do not invent shared-household UI or ownership transfer. |
| `lib/i18n/index.tsx`, EN catalogue, empty DE stub; `profiles.language` en/de own-column grant | Extend locale content/preferences and resolve device/profile precedence; preserve language-independent domain values. |
| Existing Node/Jest, pgTAP/local Auth/PostgREST, Android Maestro, proxy and fixtures | Extend the current harness and matrix; no second test platform. |
| iOS bundle `com.pantryflow.app`; Android-only CI; test package `com.pantryflow.test` | Create separate iOS evidence and keep test/production identities and credentials isolated. |

## Proposed creation totals and supported fields

**40 new issues: 1 Epic, 10 Tasks, 29 Subtasks.** Every item has a deterministic PF-S3 identifier. Subtasks are independently verifiable activities, not one ticket per trivial edit. Complete payload drafts and dependencies are in [slice-3-backlog-drafts.json](https://github.com/Micha0371/PantryFlow/blob/74eb77e9560803a0cb9d2eb3ec9a576b29ab84d6/docs/planning/slice-3-backlog-drafts.json); duplicate descriptions have been retired in favor of Jira and the immutable original.

Target instance/project verified by the approved CLI: PantryFlow / KAN. Live metadata: Epic `10006` (level 1), Task `10008` (0), Subtask `10007` (-1). Tasks/Epic expose priority: High `2`, Medium `3`; Subtask creation does not expose priority, so none will be sent. Subtasks inherit the parent's release classification in text; this does not claim native priority inheritance. No fabricated custom fields, owners, dates or dependency types will be sent.

**Native issue links are unsupported by the secured CLI.** Proposed creation uses native parent fields for Epic → Task → Subtask and explicit dependency/reference text in descriptions, as in Slice 2. Approval of this plan accepts that limitation; it does not authorize bypassing/extending the CLI. Existing issues are not reparented, edited, reprioritized or closed.

## Task overview

| Alias | Task | Priority | Release classification |
| --- | --- | --- | --- |
| T1 | [Slice 3] Approve scope, baseline and carried-finding dispositions | High | Blocks Slice 3 implementation; planning/discovery may proceed |
| T2 | [Slice 3] Implement and qualify password recovery | High | Mandatory public-release authentication gate; platform-specific link evidence |
| T3 | [Slice 3] Define and implement secure account deletion and retention | High | Mandatory public-release data lifecycle gate; policy/design approval blocks implementation |
| T4 | [Slice 3] Complete English/German launch content and language preferences | High | Mandatory EN/DE public-release gate; filters/extra languages are not automatically included |
| T5 | [Slice 3] Qualify native accessibility using the existing remediation tickets | High | Public-release accessibility gate; separate Android TalkBack and iOS VoiceOver gates |
| T6 | [Slice 3] Qualify security, migrations and operational recovery | High | Mandatory public-release security/data/operations gate; hosted execution separately authorized |
| T7 | [Slice 3] Prepare and validate iOS builds and TestFlight readiness | High | Blocks iOS release only; Android may be assessed independently |
| T8 | [Slice 3] Decide and prepare HouseholdKit website and privacy-safe feedback | Medium | Independent proposed website/feedback stream; required public information gates public release |
| T9 | [Slice 3] Extend regression coverage and record Slice 3 GO/NO-GO | High | Mandatory Slice 3 acceptance gate; not public-release authorization |
| T10 | [Slice 3] Prepare platform beta distribution and enforce the public-release gate | High | Mandatory general public-release gate; Android and iOS decisions separate |

## Existing issues reused without replacement or modification

| Issues | Disposition in this plan |
| --- | --- |
| KAN-6; KAN-23/24/25/26 | Reuse Slice 2 closure, test and device evidence. Explicit final acceptance remains a development prerequisite. |
| KAN-27 | Reassess existing non-security tooling findings through that ticket. It is not automatically a release blocker. |
| KAN-32 | Reassess the latent PantryProvider write-before-load defect against current read/write code. Do not duplicate it or infer it was fixed by shopping handling. |
| KAN-34; KAN-39 | Reuse form and screen error announcement fixes. KAN-34 is actively in CI/final review per owner; require final review/check/merge evidence and separate TalkBack/VoiceOver qualification. |
| KAN-36 | Reuse Save-then-Delete/lost-alert follow-ups; classify reachability before deciding whether a fix blocks release. |
| KAN-37; KAN-38 | Reuse stale shopping-add feedback and repeated Pantry-add navigation fixes. Severity/gates are reassessed rather than silently changed. |
| KAN-33; KAN-35 (Fertig) | Already merged navigation/remove-flash fixes: regression references only. |
| KAN-5 | Existing single-writer Jira tooling debt remains unrelated; no duplicate concurrency ticket. |

PF-AUTH-001, PF-IOS-001, PF-I18N-001 and PF-DATA-001 are document identifiers, not existing Jira keys; T2/T7/T4/T6 provide their planned Jira ownership. Old audit counts are historical exposure records, not new measurements.

## Dependencies and recommended order

1. **T1 first:** approve/reconcile Slice 3 scope, final Slice 2 acceptance and exact baseline; triage existing findings. Discovery can proceed while approval is pending; application implementation cannot.
2. **T2/T3/T4/T6 in parallel where contracts permit:** reset and locale work share existing Auth/i18n paths; approve deletion/retention/security design before any destructive implementation. T6 reviews the resulting privileged boundaries.
3. **T5** reuses KAN-34/39 and verifies actual delivery; UI localization and accessibility should develop together. Existing KAN-32/36/37/38 fixes remain in those tickets with their own review/evidence.
4. **T7** can resolve Apple/build/device prerequisites early; final native iOS evidence follows integrated features. Unavailable iOS prerequisites do not falsely invalidate an independently approved Android-only beta.
5. **T8** starts with decisions, not implementation. Public content follows lifecycle/privacy decisions; website/feedback builds remain conditional on approval of detailed scope and architecture.
6. **T9** plans coverage from the start, runs final native/full-suite validation after mandatory work, and records Slice 3 GO/NO-GO.
7. **T10** prepares distribution early but records separate Android, iOS and public-release decisions only after evidence. Uploads, tester invitations and launch require new explicit execution authorization.

## Mandatory gates, decisions and exclusions

- Mandatory Slice 3: approved scope/readiness, approved free-app hardening, EN/DE delivery, security/privacy review, meaningful regression matrix and final slice acceptance. Account deletion design, first-launch/profile locale precedence and platform commitment must be decided before affected implementation.
- Mandatory general public release: password recovery, secure lifecycle/deletion, required public/privacy/support information and request routes, security/data/operations qualification, applicable accessibility/content requirements and an explicit publication decision. Store/legal requirements must be checked against current official sources during execution, not assumed from this planning brief.
- Android gate: fresh correct-environment artifact, full Android/Maestro and physical TalkBack/keyboard/font/navigation evidence plus approved distribution prerequisites.
- iOS gate: Apple/build/signing/iPhone prerequisites, actual native build/device behavior and VoiceOver/TestFlight readiness. Android evidence cannot close it. Paid accounts/build services need separate approval.
- Independent proposals: Astro + TypeScript + Cloudflare Pages and separate website repository; detailed feedback categories/channel; Settings Send feedback. Essential public information can block public release even if a particular website technology is not selected.
- Scope decisions still needed: whether deferred pantry filters/profile-name UI belong here, first-launch language behavior, profile/device preference conflict, deletion and backup retention, beta platform/audience/costs, website/feedback architecture, recovery targets and required external request mechanism.
- Deferred candidate opportunities only: quick-add/bulk entry/undo/export and extra languages. Excluded without further approval: premium/payments/gating, sharing/invitations, quantities/expiry/reminders, barcode/recipes/advanced analytics, other HouseholdKit apps, custom backend, generic framework and architectural rewrite. No silently approved offline queue, telemetry or redesign.

## Safe creation procedure after approval

Re-read Jira and reconcile PF-S3 IDs/operation identifier before writes. Use one writer, create Epic then Tasks then Subtasks, materialize only verified native parent keys, preview each payload through the existing CLI, inspect it, then invoke exact `--apply` once. Journal the attempt before the mutation and read back canonical key, content, type, parent, labels and supported priority. Stop on ambiguity or unexpected results; inspect Jira by operation/backlog ID before considering a manual retry. Never automatically retry writes. Final verification must compare the approved plan and all issue contents/hierarchy. No unrelated edits/notifications/bulk import or project changes are authorized.

## Detailed proposed descriptions and hierarchy

The imported issue descriptions are maintained in Jira. The [2026-11-17-slice-3-backlog-created](2026-11-17-slice-3-backlog-created.md) preserves the key map and operation outcome.
The [original approved payload and descriptions](https://github.com/Micha0371/PantryFlow/blob/74eb77e9560803a0cb9d2eb3ec9a576b29ab84d6/docs/planning/2026-11-17-slice-3-backlog-dry-run.md) remain available at the pre-cleanup commit; do not replay this completed import.

