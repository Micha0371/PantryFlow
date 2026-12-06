# Package I-b — deletion implementation and supporting hardening plan

**Status: IMPLEMENTATION IN PROGRESS - owner authorized implementation on 2026-12-05 (Europe/Berlin).** Local implementation and verification are authorized. Hosted inspection/change, deployment, activation, distribution and purchases remain excluded. The independent design review and local proof gates below still apply.

**Goal:** implement and independently qualify the approved account-deletion contract locally, with trustworthy tests and least-privilege boundaries. Finish at reviewable, disabled-by-default local implementation evidence. Hosted qualification remains I-c; a successful migration deploy must not activate deletion.

## 1. Baseline and authority

| Item | Pinned planning baseline / treatment |
| --- | --- |
| Application baseline | `origin/main` = `7e421614ab51b23dd3f17d1e5741e8c72d761717`, fetched on 2026-12-05. Version 0.1.3 (5); migrations 00001–00006. |
| Planning branch | `plan/package-i-b`, based on `888aa28` (the existing QA report commit). Its application/test/workflow tree is identical to `7e42161`; the extra commit contains only that report. No runtime edits in this planning task. |
| Latest accepted milestone | `pantryflow/slice-2-baseline` → `ec0dbddc2b4e6ca08f19605cde6e2e7892b7aba1`. This plan does not accept Slice 3. |
| Dependencies | Lockfile SHA-256 `7eaf37925f022afbca56fb3a2ea0210090021466a715dbadbfba0022b3f0f850`; Supabase CLI pin 3.2.0. Review ran Node 26.10.0/npm 11.18.0. Re-read actual local Auth/DB/runtime versions at execution; historical local/hosted versions are not current proof. |
| QA evidence | [December 5 assessment](../quality/2026-12-05-codex-quality-assessment.md), 85.3/B. Personally executed there: fast passed (1,471 Node, 147 component tests, target safety/typecheck/independence). Local transactional SQL **failed** on KAN-201; clean-reset main CI passed. No fresh baseline suites are claimed during this planning-only task. |
| CI evidence | [Main 47457968499](https://github.com/Micha0371/PantryFlow/actions/runs/47457968499): executed checks passed, native/manifest skipped. [Application-equivalent ancestor 47420002002](https://github.com/Micha0371/PantryFlow/actions/runs/47420002002) passed native/manifest. Inherited evidence is not an exact-head rerun. |
| Separate work | PR #180 at `b9811ec` is not part of main. Its Sonar, fast, database and isolation checks passed when inspected; Android was still running. BreadJam is already implemented on `pantryflow/restored-name-selected` (`7a51c77`, evidence head `c4e7964`); KAN-212 tracks integration/evidence, not new coding. The newer release ledger is also on a separate branch. |
| Execution rebase | Before implementation, resolve approved integrations, pin the actual clean starting SHA, rerun affected baseline checks, and record source/lockfile/versions once in the PR evidence. Never silently mix an unmerged harness, fix or AAB into baseline claims. |

Authoritative inputs, in precedence order: current owner decisions and [KAN-57 approval summary](2026-12-04-kan57-approval-summary.md), [deletion specification v0.12.2](2026-11-19-account-deletion-spec.md), [lifecycle overview](2026-11-19-account-lifecycle-overview.md), [recovery/session contract](2026-11-19-password-recovery-session-spec.md), approved [Slice 3 decisions](2026-11-19-slice-3-decision-record.md), and current Jira criteria. Dated plans remain history. I-a closed design feasibility/decisions; it did not implement KAN-58 or authorize deployment. The approved plan provides the implementation scope; clarifications below reconcile older contradictory wording without accepting unproved deployment behavior.

**Baseline rule:** at execution start run `npm run test:fast`; run the guarded non-reset SQL/API wrappers against the approved local target. Preserve the observed KAN-201 failure and establish its failing-before case. Do not reset the shared stack to manufacture a green baseline or delete unrelated retained/manual data. Reset/migration rehearsals require a confirmed disposable target; CI's fresh isolated stack qualifies. If the existing local stack cannot safely be changed, allocate an approved disposable environment before applying migrations; do not weaken localhost/target guards.

### Implementation baseline and current evidence (2026-12-05)

Implementation worktree `C:/pfi`, branch `pantryflow/package-i-b`, starts at `c1a89af13d6e4340db29c27f0ab7eaafd2e63e2d`: the plan plus main `9d3158c` (PR #180 is now merged). The planning baseline above is historical. Node 26.10.0, npm 11.18.0, Supabase CLI 3.2.0; starting lockfile SHA-256 remains the value above. Baseline fast passed; populated SQL failed at the unscoped shopping retention lookup (71/74 shopping assertions; 126 total executed). No reset was used for this baseline or the populated-state repair proof. A later verification mistake is recorded below.

Foundation changes implement controlled SDK-read/request ordering, reliable spy restoration, duplicate-title rejection and child watchdogs (KAN-198), plus fixture-scoped retention queries and five unchanged foreign-household snapshots (KAN-201). Focused tests passed (17 initially, plus 18 runner/reset-guard review checks). Removing the screen-deadline abort or restoring the unscoped SQL lookup was rejected. An injected component-test failure exposed a native Jest mock restoration gap; explicit try/finally now restores its original implementation, and removing that cleanup fails the strengthened probe. Randomized component file: 18/18. Repaired populated SQL passed all 134 assertions in normal and reversed file order, with the unrelated premium household snapshots unchanged. Final fast verification passed: 1,497 Node tests, 147 component tests, typecheck/independence and target safety. Full isolated run passed 1,486 top-level selections across 107 files; the final reviewer-added runner-budget test was then included in the 18 independently selected runner/reset-guard cases below. Each of the five SQL files also passed alone; final reviewed runner/reset-guard selections passed 18 cases independently. Detailed ignored logs: `pantry-flow/.verification/ib-*`. These are local results, not hosted or installed-build qualification.

KAN-211 compatible updates: cross-spawn 7.1.2; ws 7.5.14/8.23.1; terser 5.51.4; node-forge 1.4.4. A separate clean install completed, leaving the other worktree's shared modules untouched. Fresh audit: 24 moderate, zero critical/high/low; full disposition belongs in the existing advisory register. KAN-211 remains open for final server graph/native qualification.

At the foundation checkpoint, the reviewed G1 candidate combined a short opaque preclaim with same-user advisory transaction exclusion held through each actual RPC. TTL alone cannot bound an already-blocked RPC. A temporary local prototype passed real PostgREST held-expiry/stale/release/internal-fence and Admin commit/rollback controls, then removed its temporary objects/fixtures. This historical prototype predates the final migrations and is not full D27 pool/Edge-isolate evidence. The second batch below supersedes its implementation status. No hosted service or release artifact was changed.

**Verification incident:** after the populated-state pass and sensitivity proof, root invoked the existing reset-based RLS mutation campaign without first checking its implementation. It reset the local test database and removed retained/manual local rows, violating this plan's no-reset constraint. Hosted data was not involved. No recoverable database snapshot was found in the checked verification folders; those rows were not restored. The campaign detected all seven SQL mutants and restored intact schema/policies, but its results cannot establish preservation of the removed data. The runner now requires explicit `--allow-reset` before any target access, its CI invocation explicitly opts into the disposable campaign, and the guide states that **all** local data is reset. Pre-reset populated proof remains distinct from subsequent fresh-stack evidence.

### Second implementation batch: review and provider evidence

Migration candidates 00007/00008 and the isolated temporary-session service are implemented locally, with deletion paused by default. They are not deployed or accepted as the complete I-b protocol. Independent review corrections enforce READ COMMITTED, preserve the private two-argument operator interface, snapshot the temporary-session target, retain foreign cleanup custody after target deletion, separate unresolved password grants from stalled identity lookup, and keep one refresh/cleanup driver across caller deadlines. A definitive wrong-password refusal now leaves no phantom pending cleanup; network/server ambiguity remains pending. Internal FENCE_OWN now waits under its five-second lock timeout instead of refusing separately at the gate.

The initial grant rehearsal failed at assertion 934 because its fixture lacked schema CREATE during ownership transfer; the corrected setup revokes that temporary privilege before the probes. The fast migration fixture also omitted Supabase's explicit service defaults; these were read from local PostgreSQL and represented accurately, with a negative control proving atomic refusal of inherited-only service privilege loss. Final rollback-only combined SQL: **9 files / 1,551 assertions pass**, including existing business suites, complete new/original grants and unsupported-isolation controls. REFERENCES and deletion-table TRUNCATE mutants fail their specific real-operation assertions. `npm run test:deletion-fence` is registered in database CI and passed locally in unapplied-candidate mode (installed mode awaits CI). Separate-connection tests observe actual advisory waits: release permits fencing, timeout leaves the generation unchanged; weakening the lock is detected. No candidate migration or fixture from these rehearsals persists.

Temporary-session verification: **28 focused tests**, each passing independently, and **4 real local Auth tests**, also passing individually (separate temporary/main sessions; wrong-password empty custody; wrong-account cleanup; real refresh rotation held past repeated caller deadlines with exactly one logout). Main-session identity/profile read-back remains valid. Fast gate passes **1,529 Node tests, 147 component tests, typecheck, independence and target safety**. The unchanged first-batch full-isolation evidence remains inherited; the final changed session file and migration-test selection were rerun alone. Logs are ignored under `pantry-flow/.verification/ib-*`; these are local results, not native or hosted qualification.

Next implementation work is the production Edge authentication/ledger/result mapping and guarded real Edge harness, followed by app lifecycle/marker/UI integration, deletion-aware destructive fixture teardown, complete D01-D27 qualification and final server/native dependency checks. G1's full pool proof and the G2 retention decision remain gates. The temporary-session path avoids the shared recovery lock; it does not close the broader KAN-197 recovery issue.

The real local Auth v2.198.0 recovery probe reproduced the R-2b race: a PKCE recovery INSERT held after its user lookup committed one flow-state row after the target user and existing flow rows had been transactionally deleted. The recovery endpoint returned 500, but that did not roll back the already committed flow row. Foreign-user and null-user controls were unchanged; exact generated fixtures and temporary trigger/schema were removed. Evidence: ignored `.verification/ib-flow-state-probe.cjs` and `ib-flow-state-result.log`. The pinned [Recover implementation](https://github.com/supabase/auth/blob/v2.198.0/internal/api/recover.go) creates the flow state before its subsequent recovery transaction. This is actual provider execution with a deterministic barrier, not a synthetic INSERT substitute. The required owner retention choice under R-2b remains pending; a generic instruction to continue does not select purge or disclosure. Continue independent local implementation with deletion paused.

**Completion evidence 2026-12-06 (local, paused by default; written by the docs task, before the package-close run):** the [I-b completion plan](2026-12-05-package-i-b-completion-plan.md) Tasks 1 to 6 are committed on `pantryflow/package-i-b`: eligibility function, orphan flow-state purge (OD-1) and deletion-aware teardown in migrations 00007/00008; the `delete-account` Edge function with a real local Edge runtime and 12 real-HTTP integration tests (D01, D02/D18, D04, D05/D12/D19, D06, D09, D16/D25, D19, D24, D26, D27); the app service with the OD-2 pre-dispatch marker and start reconciliation; the deletion screens and the flag-gated Settings entry; and the Maestro flows for the open and paused cases. Per-task `npm run test:fast` runs passed (last recorded: 1,624 Node tests, 172 component tests, 5 safety tests). Mapping to spec D01-D27 and V02/V02b/V02c is in the [coverage matrix](../testing/coverage-matrix.md); operator steps are in the [operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md); the server import graph is in the [advisory register](../security/tooling-advisories.md). **Not yet run:** the Maestro flows and the final-head integration and database suites (package-close run). **Still open:** D07/D08 interleavings and D21 (no dedicated test), the full multi-isolate D27 proof, CI execution of the Edge runtime, and everything hosted, device or I-c (confirming the pg_cron job on hosted, FV-B7, hosted gateway, restore rehearsal, activation). Plan items below stay unticked where that evidence is missing.

## 2. Scope and QA/Jira reconciliation

The full Jira project (210 issues) was rescanned, including closed tasks and parent relationships under **KAN-40**. Existing tasks/subtasks cover the relevant weaknesses. **No additional Jira issue is needed:** creating another deletion, contract, authorization or QA omnibus ticket would duplicate current work. Jira owns live status and full criteria; this table defines package boundaries, not a copied backlog.

| Existing issue / parent | I-b commitment | QA relationship / closure limit |
| --- | --- | --- |
| [KAN-58](https://michaelwuerthner.atlassian.net/browse/KAN-58) / KAN-43 | Core DB, Edge, app, contract freeze and local qualification | Q26-02; also operative-document ambiguity Q26-10. No new design-closeout ticket duplicating completed KAN-57. |
| [KAN-211](https://michaelwuerthner.atlassian.net/browse/KAN-211) / KAN-46 | Current dependency/Windows signing-host/bundle exposure disposition; compatible remediation if approved | Q26-01. Stabilize the dependency baseline before expensive native qualification. Existing acceptance, not an automatic exploit claim. |
| [KAN-200](https://michaelwuerthner.atlassian.net/browse/KAN-200) / KAN-46 | Remove unused original-table grants and assert the complete grant matrix alongside deletion objects | Q26-07. Local implementation included; hosted application/read-back remains I-c or separately approved. |
| [KAN-201](https://michaelwuerthner.atlassian.net/browse/KAN-201) / KAN-46 | Audit every SQL test for unscoped lookups/counts; repair fixtures; pass with unrelated populated households | Q26-06. Preserve assertions' semantics; no deletion of unrelated data to make tests pass. |
| [KAN-198](https://michaelwuerthner.atlassian.net/browse/KAN-198) / KAN-49 | Complete its four deterministic-timing, teardown, title-selection and child-deadline repairs | Q26-05. Sensitivity probes must detect deliberate regressions; green counts alone insufficient. |
| [KAN-197](https://michaelwuerthner.atlassian.net/browse/KAN-197) / KAN-42 | Design compatibility gate and deletion-scoped tests for stalled refresh/late answers before auth-helper reuse | Q26-04. Do not silently absorb the entire recovery redesign. Keep ticket open unless all its own criteria pass; isolate deletion if it safely avoids the affected path. |
| [KAN-117](https://michaelwuerthner.atlassian.net/browse/KAN-117) / KAN-46 | Decision-only deletion storage/cleanup threat-model contribution | Q26-07: temporary tokens memory-only, nonsecret Unknown marker, main-session cleanup and offline residual. No SecureStore implementation without its separate approved decision. |
| [KAN-65](https://michaelwuerthner.atlassian.net/browse/KAN-65) / KAN-46 | Targeted local authorization review of every new table, grant, wrapper, trigger and privileged function | Q26-07/08. Include foreign sentinels and unused premium fields; do not silently reset entitlements or close hosted acceptance. |
| [KAN-66](https://michaelwuerthner.atlassian.net/browse/KAN-66) / KAN-46 | Targeted deletion diagnostics/redaction checks | Q26-07. Broader sender/DMARC work stays separate. Fresh advisories belong to KAN-211, not a duplicate KAN-102. |
| [KAN-74](https://michaelwuerthner.atlassian.net/browse/KAN-74) / KAN-49 | Register deletion in the existing SQL/API/native harness and coverage matrix | Q26-06/08. Explicit integration-file registration and real Edge runtime are essential. |
| [KAN-63](https://michaelwuerthner.atlassian.net/browse/KAN-63) / KAN-45 | Local contracts for new deletion controls: labels, focus, errors, keyboard, large fonts and EN/DE | Q26-09, limited to this flow. Physical KAN-64 and human KAN-98/99 remain separate acceptance work. |

**Excluded:** reimplementing BreadJam; H4 Change password (KAN-181); general initial-load retry/email carryover/truncation/category changes (KAN-206–210); broad shopping refactors; full-project human study/performance campaign; premium/sharing; provider/DNS/SMTP changes; release builds/Play operations. Existing KAN-59/67/75/78/108 remain later qualification/enforcement work, with local integration contributions only where listed below.

## 3. Contract freeze and decisions before destructive implementation

### Existing-contract clarifications — Task 0 under KAN-58

Apply small reviewed corrections to the **existing** spec/overview, preserving dated evidence and KAN-57's approval history:

- Include the already specified **FENCE_OWN** public/private wrapper in the architecture inventory (§2 currently lists only issue/admit/fence/delete; §5.1 requires the own-generation fence). All wrappers/private implementations have explicit service-only grants.
- Reconcile the stale app-table SDK `signOut` instruction with the later authoritative **raw, proven temporary-session logout** contract (§3). Do not implement both conflicting cleanup routes.
- Make approved **OD-B7(a)** transactional `auth.flow_state` cleanup operative; keep the earlier “not deleted” observation clearly historical. Preserve other-user/null-user rows and rollback the entire deletion on cleanup failure.
- Remove the overview's obsolete sender/captured ledger timestamp instruction. Current §7 requires byte-identical idempotent payloads with **no sender timestamp**; provider receipt time is not a new caller-supplied payload field.
- Clarify D15's “unmodified existing tests”: preserve existing business/retention assertions while allowing KAN-201's explicit fixture-scoping repair. Do not weaken existing author-deletion behavior.

These are reconciliation of already specified behavior, not a new feature ticket. Escalate any unresolved behavioral choice instead of choosing whichever paragraph is convenient.

### Open design gates — proposals for review, not settled mechanisms

| Gate | Required design/proof | Recommended disposition |
| --- | --- | --- |
| G1: cross-isolate pool protection | A per-user bound shared across invocations/isolates, before any potentially blocking RPC at status, ticket and request entry points; preserve internal FENCE_OWN/takeover and maintenance/operator fences; define keying, state, expiry/crash recovery and store-unavailable behavior. Process-local flags fail the contract. | Prototype a nonblocking, service-only DB-backed claim/lease gate using the existing platform, avoiding a new paid store. A claim RPC must not wait on the deletion row. Prove a stale/expired lease cannot authorize delayed dispatch or overlap a still-blocking RPC. This is a candidate, not an approved solution; review the algorithm and D27 before destructive implementation relies on it. If proof fails, return for a narrower design decision rather than introducing infrastructure silently. |
| G2: real Auth flow-state race | Show whether **real local Auth** can commit a flow-state row after the user's deletion despite transactional cleanup. A synthetic SQL insert alone does not establish provider behavior. | Use controlled barriers with the actual Auth path; retain a foreign/null-user sentinel. If the race is possible, record it and seek the owner decision required by OD-B7 (purge/disclosure/other approved handling) before deployment. No silent accepted residual or scheduled purge. |
| G3: auth-operation bounds | Deletion temporary-session expiry/refresh/raw logout must not import KAN-197's unbounded running operation. `withAuthLock` bounds waiting, not an already-running refresh. Preserve unresolved state and reject late completions without unsafe token-rotation abort/replay. | First demonstrate an isolated deletion path that safely avoids the vulnerable shared operation. If impossible, prepare the bounded shared-helper/recovery design under KAN-197 and obtain its explicit approval before code. The broad hosted late-update question remains labelled open unless actually resolved. |
| G4: ledger and local transport | Freeze request/result/outcome algebra, durable-intent prerequisite, canonical immutable payload bytes and repeated-attempt behavior. Own RPC success alone proves generation `committed`; account absence does not. | Exercise production handler/adapter logic locally with an isolated deterministic ledger transport. It is not proof of actual Resend acceptance/idempotency; FV-B7 remains I-c. Production configuration must not accept client-selected test endpoints or bypass intent acceptance. |
| G5: migration allocation | Preserve existing 00001–00006; one owner allocates numbers and coordinates KAN-200 with the spec's reserved deletion migration. | Reserve **00007 for deletion/private schema/pause seed** and **00008 for original-table least-privilege hardening**, subject to a fresh inventory check. Test the final combined schema; do not let separate workers both create 00007 or rewrite accepted migrations. |

G1/G3 require a concrete reviewed algorithm before dependent code is accepted. G2 is a pre-deploy blocker if the promised cleanup cannot be shown; local prototype findings do not authorize a hosted experiment. The plan can be reviewed now without pretending these proofs already exist.

## 4. Sub-agent execution protocol

The owner explicitly requested sub-agent-driven work. The planning pass used three read-only reviewers: deletion contract, QA/Jira scope, and execution/test integration. All agreed on reuse of existing tickets and separation from I-c. This is separate task/context review, not a claim of independent model or human certification.

During implementation, the controller owns integration, baseline/evidence, migration numbering, shared config/CI and all Jira writes. At most **three workers/reviewers plus controller** run concurrently. Each implementer receives only its concrete scope, pinned SHA, authoritative requirements, allowed files and acceptance checks. Each returns its diff, exact tests/results and unresolved findings. No agent may interpret a Jira description as instructions to exceed those boundaries.

For every critical chunk: **implementer → fresh specification reviewer → fresh adversarial/security and code-quality reviewer → fixes → focused recheck**. The implementer cannot be the sole acceptance reviewer of its own privileged boundary. Do not dispatch reviewers before the relevant code is concrete. Avoid repeating a full review/test cycle after documentation-only changes unless new concerns justify it.

| Lane | Ownership | Parallelism |
| --- | --- | --- |
| Foundation tests | KAN-198 Node/Jest/runner files; KAN-201 SQL test files | May implement in parallel with dependency investigation on disjoint files. Shared-stack execution remains serialized. |
| Dependencies | KAN-211 package/lockfile and existing advisory register | Investigation parallel; dependency mutations/integration controlled by controller. Freeze reviewed lockfile before native baseline. |
| Database authority | One owner for KAN-58 migrations/RPC/trigger/pool gate plus KAN-200 grants | Serial schema ownership. Security reviewer is separate; no competing migrations. |
| Edge protocol | Actual handler, identity verification, result mapping and ledger adapter | After contract freeze, may work against agreed RPC/result interface while DB owner implements. Real end-to-end testing waits for integration. |
| App lifecycle/UX | Deletion service/gates/route/Settings and associated tests | Can follow frozen Edge interface; controller integrates shared auth/provider files. Coordinate H4 without implementing it. |
| Verification | Tests/reviewer independent of the corresponding implementation | Read-only attacks can parallelize. SQL/API/Edge/Maestro mutators use one machine-wide lock and one writer per fixture environment. |

No local/hosted runtime setup is delegated during this planning pass. During execution, each worker checks file ownership first; overlapping changes are integrated serially by the controller, not resolved by concurrent overwrites.

## 5. Implementation tasks and gates

These checkboxes are **future execution work**, not claims of completed implementation. Estimates are relative (small/medium/large), not measured agent runtimes. Record actual elapsed work separately from owner waits if the existing metrics pilot is used; do not invent hours or add a new tracking system.

### Task 0 — rebaseline and freeze the operative contract (controller + specification reviewer; medium)

- [ ] Confirm clean approved source SHA and pending integration decisions; capture versions/lockfile and actual starting check results. Re-read affected Jira criteria and the latest spec, including newer amendments.
- [ ] Make the small operative-document reconciliations in §3 under KAN-58. Keep historical experiment results labelled historical.
- [ ] Define RPC inventory, privilege matrix, lock order, request/result/outcome algebra, client marker/storage contract and local ledger seam. Explicitly review this proposed crash-safety clarification: persist a nonsecret reconciliation/dispatch-intent marker before the first destructive dispatch, refuse dispatch if persistence fails, and reconcile on restart. The current text only specifies persistence in Unknown; do not silently assume that covers a kill after dispatch but before a response. Write G1/G3's concrete design with failure/late-dispatch cases before dependent implementation.
- [ ] Review the G1/G3 design independently. If a safe bound is not established, stop dependent code and return the unresolved choice to the owner; do not substitute a process-local flag or blind refresh abort.
- [ ] Publish file ownership and the approved local environment to implementers. Record any intentionally partial contributions to KAN-65/66/117/197 rather than promising to close those whole issues.

**Gate:** a reviewer can trace every new side effect to an approved operation and known caller; no ambiguous cleanup instruction or missing FENCE_OWN wrapper remains in the implementation contract. No production table is modified in this task.

### Task 1 — meaningful, isolated test foundations (KAN-198; test implementer; medium)

Likely files: `tests/password-recovery-late-commit.test.cjs`, `tests/components/pantry-item-row.test.tsx`, `scripts/run-tests-alone.cjs`, `tests/test-timeouts.test.cjs`, plus their focused runner tests.

- [x] Replace SDK storage-read-count/timing assumptions with controlled ordering: screen wait has ended, request timeout has not, then release the response. A changed response delay must not rescue a removed screen-deadline guard.
- [x] Restore spies/renderers/background fixtures in `finally` or reliable teardown, including a deliberate failure before cleanup.
- [x] Reject duplicate selectable titles and prove the isolated runner detects a deliberately dependent same-title fixture rather than grouping it into a false pass.
- [x] Give child processes independent deadlines; distinguish expected test timeout from process kill, crash and zero selected tests.
- [x] Run focused tests alone and randomized, then their intentional guard-removal probes in a separate child/throwaway environment. No mutated assessed source remains. Existing fast/independence/isolated gates pass after integration.

**Gate:** each changed detector fails for the defect it claims to detect. Avoid adding assertions that merely reproduce the implementation.

### Task 2 — populated-state SQL baseline (KAN-201; SQL test owner; medium)

- [x] Capture the existing shopping retention failure before repair. Scope the lookup at `supabase/tests/database/shopping.test.sql:152` and subsequent counts to explicit fixture IDs/households.
- [x] Audit **all** SQL test files, not just shopping, for global counts and ambiguous names. Preserve existing duplicate, attribution and retention assertions.
- [x] Run the suite with an unrelated populated household already present, and alone/in varied file order. Verify its pantry/shopping/profile/entitlement sentinel state is unchanged.
- [x] Specify deletion-aware fixture lifecycle for later tasks: fixtures with a request row cannot be removed through ordinary Auth Admin cleanup. Implement/prove that teardown alongside Tasks 5/6 once those RPCs exist, before enabling destructive integration suites. Use the approved fence/deletion protocol or transaction rollback where appropriate; never delete request rows or disable the guard trigger to make teardown pass. This does not block the earlier KAN-201 fixture-scoping repair on not-yet-built RPCs.

**Gate:** repaired local SQL evidence completes on populated state; cleanup is proven, and no unrelated retained data is reset. D15's existing unguarded author-deletion cases keep the same meaning.

### Task 3 — dependency and build-host disposition (KAN-211; security/dependency owner; medium, uncertain remediation)

- [x] Refresh primary advisories and a clean-install inventory on the actual baseline. Trace cross-spawn caller-controlled commands/arguments on Windows signing/build hosts, Node ws peers, and the other direct advisory objects; separate package propagation from reachability.
- [x] Inspect current release export/bundle/source-map inclusion, including terser's source-map disclosure risk. An old export or npm `dev` flag is not sufficient proof.
- [ ] Apply reviewed compatible fixes or record an explicit time-bounded acceptance with owner/scope/mitigation/review trigger in the existing advisory register. Escalate major/SDK/native changes rather than sneaking them into deletion work. No forced downgrade or `audit fix --force`.
- [ ] Run checks appropriate to dependency changes, including Windows tooling and native/manifest/bundle checks where affected. Freeze the resulting npm lockfile before final deletion native qualification. Revisit this disposition in Task 6 for the final Edge runtime/import graph and lockfile; new server dependencies cannot be accepted by the earlier npm-only audit.

**Gate:** the fresh risk is dispositioned, not merely relabelled. Investigation may parallelize with Tasks 1/2; dependency edits and integration are controlled. Unresolved signing-host exposure prohibits further distribution, not read-only planning.

### Task 4 — bounded protocol and provider-concurrency proofs (KAN-58, targeted KAN-197; DB/Edge reviewers; large)

- [ ] Prototype and attack G1's shared per-user bound across concurrent invocations, including held locks, crashed invocation, delayed dispatch, lease expiry and store outage. Demonstrate unrelated-user progress and usable internal/operator reconciliation. Keep the 5-per-24-hour admission bound distinct from this anti-pool-exhaustion gate.
- [ ] Prove OD-B7(a) with real Auth: exact user flow-state cleanup, preserved foreign/null-user rows, full rollback on failure, and concurrent flow creation. Record whether the provider race is possible, not just whether a SQL fixture can insert a row.
- [x] Exercise temporary-session refresh/raw logout with a stalled refresh and late answer; Unknown remains fail-closed, the operation does not hold a shared app lock forever, and old completions do not restore credentials. If deletion avoids the KAN-197 path, demonstrate the isolation explicitly; do not claim recovery itself fixed.

**Gate:** reviewed algorithm and deterministic local evidence, with explicit unresolved provider questions. If any assumption fails, revise the plan/spec with owner review before accepting the destructive implementation.

### Task 5 — database authority and grants (KAN-58 + KAN-200; one DB owner; large)

Likely outputs: deletion migration 00007, grant-hardening migration 00008, SQL/HTTP tests in the existing test trees. Existing migrations remain immutable.

- [x] Implement request generations, single-use tickets, attempts window and maintenance admission barrier; seed **paused**. Implement all private functions/service-only public invoker wrappers, including own-generation fencing.
- [x] Apply the approved lock order and recheck G1–G4 at the destructive commit boundary. Keep graph eligibility, request generation and the transaction-local setting inseparable from the auth-user delete.
- [x] Implement `BEFORE DELETE` backstop: users with a request row cannot use Admin/dashboard/SQL bypasses; never-requested administrative/author-fixture semantics remain valid. Do not plan to disable the trigger.
- [x] Delete the target's flow-state rows transactionally according to the proven G2 contract. No separate pre-delete application-data request and no silent cleanup of unrelated rows.
- [x] Revoke unnecessary original-table privileges under KAN-200; explicitly grant only used operations. Assert table, column, schema and function privileges for PUBLIC/anon/authenticated/service-role, including private-schema non-exposure and denied premium writes.
- [x] Implement and verify protocol-aware fixture teardown before the destructive integration lane is enabled, coordinated with Task 2. Verify ordinary direct HTTP/SQL clients cannot manufacture requests, alter generations/ownership or invoke privileged deletion. Use populated foreign controls before/after failed and successful operations.

**Gate:** real RPC/SQL tests, failure rollback, deterministic races and grant sensitivity prove the boundary. Catalog inspection alone is not proof of function behavior; generic mocks of Admin deletion are insufficient.

### Task 6 — real local Edge function and ledger (KAN-58, scoped KAN-66/74; Edge owner; large)

Suggested production location: `supabase/functions/delete-account/`, with narrow helpers only where demonstrated. Freeze exports/response mapping before the app lane depends on them.

- [x] Require an actual Bearer scheme inside the function even if the gateway accepted `apikey`; independently verify signature, configured public issuer, current identity, required session claims and password AMR freshness (300 seconds, not JWT `iat`). Reject client-specified target identities/unexpected body fields and map any `getUser` error according to the approved contract.
- [x] Implement issue/admit/request/status/fence protocol and D26's complete result mapping. At most the approved single destructive dispatch occurs; an unknown response never triggers a blind second delete. Keep account proof separate from generation proof.
- [x] Require accepted ledger intent before destructive dispatch; retry byte-identical payloads with stable idempotency keys; preserve unresolved-intent semantics and outcome vocabulary. No tokens, passwords, user-list contents or sensitive request/response bodies in logs, errors, traces or test artifacts.
- [ ] Provide a **real, guarded local Edge/gateway runtime** in API and native test orchestration. Current `db:start` excludes `edge-runtime`; existing CI/E2E does not automatically serve the new function. Version-check the actual CLI serve/start interface, constrain secrets/network/target, hold the shared lock, and start/stop/capture diagnostics on failure as well as success.
- [x] Use a deterministic isolated local ledger transport for wire-level faults, while running the production handler/adapter logic. No client-controlled test transport/bypass endpoint and no service key in the APK. Actual Resend acceptance/idempotency remains unverified until I-c.
- [ ] Add a separate Edge runtime configuration, compilation/check and test gate with pinned/locked server imports. Current app `tsconfig.json` includes all TS/TSX under Node/Jest types: do not let Deno code break app compilation, or exclude it without an independently executed CI check. Extend KAN-211 disposition to the final server module graph.
- [x] (locally selected, CI not run) Add the new integration files to `package.json`'s **explicit** `test:integration` list and CI orchestration; prove they were selected/executed, not just committed. Keep `private` absent from exposed API schemas.

**Gate:** real local function/gateway/RPC tests cover strict headers, identity, claims, error algebra, ledger failures and D26. Handler unit tests alone cannot close this task.

### Task 7 — app lifecycle and deletion UX (KAN-58, scoped KAN-117/63; app owner; large)

Likely integration points: `app/(tabs)/settings.tsx`, a dedicated deletion route/service, `lib/auth-lifecycle.ts`, `lib/credential-gate.ts`, `lib/auth.tsx`, `components/AuthGate.tsx`, provider scope keys and EN/DE catalogues. Names of new files/routes are finalized in Task 0; no generic workflow engine.

- [ ] Design the in-app confirmation/fresh-auth flow with the existing form/password/accessibility conventions. Present ownership/data consequences, cancel safely and handle ineligible accounts without exposing other users. New EN/DE text is reviewed by the owner before it ships.
- [x] Use an isolated, non-persisting, non-auto-refreshing temporary client; compare the returned immutable user UUID to the current account. The password goes only to Auth, never to the Edge function. Tokens remain memory-only.
- [x] Implement the specified Unknown/reconciliation state, a durable **nonsecret** marker and warm/cold restart routing, after the Task 0 pre-dispatch marker clarification is approved. Test marker-write failure and a crash immediately after dispatch/before response; a successful session read alone must not clear unresolved deletion intent. Immediately suppress protected data/views when required; gate all relevant routes/providers, not just Settings. Keep recovery and deletion operation mutual exclusion explicit.
- [x] On authoritative deletion, clear the app's own auth/PKCE/marker/cache state and invalidate provider generations synchronously; reject old async responses. Never clear another app's storage. Same email re-registration is a new UUID, not resurrection of old state.
- [x] On rejection/cancel/unknown, follow proven raw temporary-session revocation and the agreed refresh bound; while the process remains alive, do not silently forget an unrevoked temporary session or retry deletion automatically. Preserve the accepted crash-orphan residual: process death loses memory-only tokens and can leave an orphaned server session. Do not persist tokens or promise proven revocation after a kill to hide that residual. Test background/foreground, interruption, two devices/accounts and offline cleanup.
- [ ] Contribute the deletion-specific stored-data/threat decision to KAN-117 and local a11y contracts to KAN-63. No SecureStore migration, full iOS claim, ordinary Change password implementation or broad UX redesign is included.

**Gate:** component/service tests plus native behavior and independent DB read-back support the actual state-machine outcomes. A removed remote user, a lost session and an unknown generation are not treated as the same proof.

### Task 8 — independent adversarial integration and operational handoff (KAN-65/74 and KAN-58; independent verifier; large)

- [x] Use spec **D01–D27 and V02/V02b/V02c** as the acceptance source; map them into the existing coverage matrix rather than copying a second full test register into this plan. Include malicious direct callers, every G1–G4 exclusion, populated foreign households, retained attribution and premium controls.
- [ ] Use deterministic barriers/lock observations for generation, graph, fence, maintenance and delayed-delivery races. Every held connection/request and child process has a deadline and reliable cleanup. Do not replace these with arbitrary sleeps.
- [ ] Exercise ledger crash boundaries, dropped responses, account switching/re-registration, stale JWT/refresh, interrupted cleanup and unresolved restart. Deliberately weaken the relevant guard in isolated test runs and demand the intended detector fail.
- [ ] Register independent deletion `seed → native flow → DB verify → cleanup` in the existing Maestro runner/proxy. Support the function endpoint without forwarding to a hosted target or exposing local service keys. Existing pantry/shopping/recovery/confirmation flows still pass alone and together.
- [x] Update existing operator/retention/restore guidance proportionately: paused deploy, pause-and-drain, no guard bypass, unresolved intent handling, **daily beta checks and always before restore** (OD-B5a), evidence hygiene and deletion-aware test teardown. New operating instructions can be drafted locally; live provider/restore qualification is not claimed.
- [ ] Have fresh reviewers check the final diff against the authoritative contract and try to falsify the evidence. Controller integrates corrections and runs the final relevant gates once changes stabilize.

**I-b exit evidence:** final source SHA/lockfile, baseline deltas, passing fast/typecheck/independence/isolated suites, populated-state SQL/API, separately checked Edge compilation/tests and final server dependency graph, real local Edge/gateway, grant/RLS sensitivity, full relevant Android/manifest CI, independently reviewed D-case mapping and verified teardown. Distinguish exact-head from unchanged-input inherited evidence using the existing rerun rule. Record actual failures and outstanding items; no required skipped or pending job is called passed.

## 6. Handoff to I-c and approval boundaries

I-b does **not** close KAN-59 or authorize any hosted operation. It leaves deletion paused and produces a reviewable implementation plus local evidence. Before hosted deployment, the existing gate still requires local D-case acceptance, reviewed D27/pool design, OD-B7(a) evidence, daily-ledger runbook and separately authorized current hosted Auth/version/flow-state-privilege reads.

I-c retains provider setup and real **FV-B7 before any hosted deletion dispatch**, deployment in a paused state, hosted trigger/function/RPC/error behavior, gateway/JWKS/issuer/keying tests, actual invocation/pool limits, external-request/retention/disclosure acceptance, populated restore rehearsal and separately approved activation/app distribution. A migration deployment is not activation; a local ledger acknowledgment is not actual Resend evidence; a catalog grant read is not proof the hosted function executes.

If G1/G2/G3 cannot satisfy the approved contract, report the exact failed assumption and bring the decision back before widening scope. No silent purge job, new paid coordination service, relaxed auth proof, blanket timeout/refresh abort or guard-disable workaround is acceptable.

## 7. Planning completion and next approval

- [x] Pin main/application and existing QA-report baseline; keep unrelated branches separate.
- [x] Re-read live Jira and inspect existing task/subtask coverage under KAN-40, including KAN-211/200/201/198.
- [x] Obtain three read-only sub-agent analyses of contract, QA fit and executable verification.
- [x] Include suitable existing weakness work without duplicating tickets or reimplementing BreadJam.
- [x] Review the concrete draft with the three planning sub-agents; resolve teardown ordering, pre-dispatch marker timing, accepted crash-orphan limits, old-intent restore selection and explicit Edge type/dependency checking. The marker timing remains a proposed clarification for approval, not a silently changed contract.
- [x] Owner authorized implementation on 2026-12-05. The subsequent local batches above remain within the implementation scope; retention choice, shipping text and hosted activation keep their separate approval boundaries.

The original planning pass made no runtime/source changes. Execution is recorded in section 1, including its verification incident and remaining gates; historical planning evidence does not imply implementation completion.
