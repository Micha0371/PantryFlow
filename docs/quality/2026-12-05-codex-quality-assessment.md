# PantryFlow — Product and Engineering Quality Assessment

**Date:** 2026-12-05, Europe/Berlin. **Assessor:** Codex. **Repository:** `Micha0371/PantryFlow`. **Assessed main:** `7e421614ab51b23dd3f17d1e5741e8c72d761717`, merge of PR #179. This is the fourth assessment using the owner's supplied comprehensive assessment prompt, following the two November 18 reports and November 30 report.

## Assessment baseline and evidence boundaries

The owner's original checkout was clean on `docs/r-geo-001-market-research` at `0e4dbe1146ec4d84adf49aeb06ce6fb1d93bb63d`; it is not the assessed branch. After fetching main, assessment used a clean isolated checkout on `review/quality-2026-12-05`, initially at `7e42161`. Only this report is committed. No application, test, migration, Jira, hosted configuration or infrastructure fixes were made. The standard prompt says not to commit; the owner's explicit instruction to commit the report is the sole exception. Ignored local evidence and child-process-only experiments do not alter assessed source files.

**Scope:** Slice 3 refinement/hardening, not accepted as a completed slice. Latest accepted baseline remains annotated tag `pantryflow/slice-2-baseline`, `ec0dbddc2b4e6ca08f19605cde6e2e7892b7aba1`. The amended [PRD](../A_PantryFlow_PRD.md#amendment-1--2026-11-19-owner-approved), [Slice 3 decisions](../planning/2026-11-19-slice-3-decision-record.md), [shopping contract](../planning/slice-2-shopping-database.md), [recovery specification](../planning/2026-11-19-password-recovery-session-spec.md), [deletion design](../planning/2026-11-19-account-deletion-spec.md), approved feature plans and [coverage matrix](../testing/coverage-matrix.md) define requirements. Sharing belongs to Slice 4 and the owner's 1.0 gate; premium and other roadmap features are not missing Slice 3 functionality.

**Independence disclosure:** this is a fresh evidence-based assessment, not a new blind-agent context. This Codex session implemented separate usability-harness PR #180 and updated its runbook. That work is not merged into assessed main and receives no implementation credit here. The `c4e7964` restored-name-selection branch and `0da4a62` release-record branch are also outside the assessed tree. Earlier session/build observations are labelled recorded, not personally rerun during this assessment. Exact model-build identity and comparative agent efficiency are NOT VERIFIED.

Evidence labels: **RUN** personally executed here; **CI** remotely inspected execution/check metadata; **SRC** static source/spec inspection; **REC** earlier recorded evidence; **INF** inference; **NV** not verified. Reading existing screenshots is visual inspection of recorded artifacts, not a new device test. This review samples implementation and tests across all categories; it is not a proof over every line or interleaving.

## A. Executive summary

| Item | Result |
| --- | --- |
| Overall | **85.3 / 100 — B** |
| Completeness | **11/12 categories graded; 96% of nominal weight.** Performance is NOT VERIFIED and excluded. All seven AI-process subcategories assessed with evidence limits. |
| Confidence | **Medium overall.** Strong local fast-test and sampled mutation evidence; current CI/database evidence; no new native/device, hosted lifecycle, human usability or performance qualification. |
| Development | **GO** for continued Slice 3 work. **CONDITIONAL GO** for Slice 4 implementation: preserve current invariants and resolve sharing concurrency/authorization design first. This is not Slice 3 acceptance. |
| Supervised invited Android beta | **CONDITIONAL GO**, subject to current-artifact qualification, operational interim lifecycle support, and reviewed disposition of newly surfaced dependency risks. Existing beta sign-off is historical, not blanket approval of later artifacts. |
| Android public release | **NO-GO.** Deletion implementation/qualification, lifecycle/device/operational acceptance, human validation and the owner's basic-sharing gate remain open. Dependency escalation must be resolved. |
| iOS public release | **NO-GO / NOT VERIFIED.** Intentionally deferred; no native iOS evidence. Its absence is not penalized as an Android milestone defect. |

**Five strengths**

1. Household integrity is enforced in the database: normalized unique indexes, immutable attribution/identity columns, member RLS, and composite same-household shopping links. Local catalog checks confirmed all five application tables have RLS and ordinary clients cannot update premium entitlement.
2. Tests have demonstrated sensitivity. Three targeted production mutations caused relevant failures, and the fast suite passed 1,471 Node tests, 147 component tests and the local-target guard. Their count alone is not the grade's basis.
3. Everyday utility is materially better than November: inline/batched entry, search and filters, refresh, completed-list actions and explicit pantry restocking reduce repeated bookkeeping.
4. Recovery is implemented with PKCE, a persistent unresolved-operation marker, fail-closed data gates and meaningful real-SDK tests. Confirmation and recovery purposes are distinguished rather than trusting a route name.
5. Release tooling separates test/production identities and inspects manifests/backup rules. Main has strict fast/database/Sonar protection; native CI passed on an application-equivalent ancestor.

**Five weaknesses**

1. The dependency register's 24-moderate disposition is no longer current: the fresh audit reports 28 affected package entries, including one critical and one high entry. Windows build tooling requires immediate exposure review; a production-app exploit is not demonstrated.
2. Account deletion is approved design, not implemented functionality. Hosted/device recovery and operational acceptance are open; Play publication does not close them.
3. A rejected fast-entry name can concatenate with the next intended item. Main still saves `BreadJam` in the reproduced sequence; an unmerged correction is not a main-branch fix.
4. Auth finalization retains an unbounded refresh path. Test quality has concrete residuals: timing sensitivity, failure-path spy cleanup and database tests assuming otherwise empty tables.
5. Ordinary-household value remains unvalidated by people. AI scenarios/screenshots are useful exploratory evidence, but do not establish adoption, human completion times or performance.

**Blockers:** no new demonstrated public authorization bypass, material data exposure or serious cross-household corruption was established. Q26-01 nevertheless triggers security escalation before further distribution; existing public lifecycle/scope gates independently prevent public-launch GO. Advisory severity is not interchangeable with demonstrated application severity.

## B. Weighted scorecard

| Category | Weight | Score | Grade | Confidence | Main justification |
| --- | ---: | ---: | --- | --- | --- |
| 1. Usability and UX | 15% | 84 | B | Medium-low | Shorter recurring workflows and readable large-font UI; entry defect and no external-user validation. |
| 2. Functional correctness/specification compliance | 15% | 88 | B+ | Medium-high | Strong core invariants and integration contracts; recovery/deletion acceptance incomplete and entry defect remains. |
| 3. Architecture/separation | 10% | 87 | B+ | Medium-high | Appropriate direct-to-Supabase layers and scoped providers; dense shopping/credential orchestration. |
| 4. Code quality/maintainability | 10% | 84 | B | Medium-high | Typed domain helpers and consistent outcomes; larger screens, duplicated entry machinery and no Hooks lint. |
| 5. Test meaningfulness/effectiveness | 10% | 85 | B | High for sampled probes | Actual fix-removal detectors, real SDK coverage; reproduced timing blind spot and test hygiene limitations. |
| 6. Behavioral test coverage | 8% | 88 | B+ | Medium | Broad SQL/API/component/native coverage; populated-state, physical accessibility and lifecycle gaps. |
| 7. Security/privacy/data integrity | 10% | 82 | B- | Medium | Strong local authorization/privacy controls; fresh dependency risks, excess grants and lifecycle/storage residuals. |
| 8. Engineering proportionality | 5% | 84 | B | Medium | Better documentation ownership and useful shared helpers; growing orchestration/test/process cost. |
| 9. Performance/resource efficiency | 4% | NOT VERIFIED | NOT VERIFIED | Insufficient measurements | Source-level efficiency review available; representative native measurements absent. |
| 10. Robustness/error recovery | 5% | 85 | B | Medium-high | Scope/generation guards, unknown-write reconciliation and refresh; unresolved auth hang and failed-entry ergonomics. |
| 11. Build/CI/operations | 4% | 85 | B | Medium | Successful checks and equivalent-tree native run; Android not required, artifact/restore operations incompletely qualified. |
| 12. AI-assisted development | 4% | 86 | B | Medium | Corrective work and useful guardrails; independence enforcement, status drift and efficiency limits. |

Calculation: **sum(weight × score) = 8,193; graded weight = 96; 8,193 / 96 = 85.34375 → 85.3, B.** The 4% performance weight is mechanically excluded, not assigned a speculative score. All 11 graded categories contain assessable evidence; unverified portions lower confidence rather than being silently counted as demonstrated. Public-release readiness is separate.

### Verification ledger

Application commands below used the assessed checkout at `7e42161`, on Windows with Node **26.10.0** and npm **11.18.0**. Initial sandbox denials for Docker/system-memory reads were resolved through the permitted escalation; no failed access attempt is represented as verification.

| Class | Exact command/source and observed result | Limit |
| --- | --- | --- |
| RUN | `git fetch origin main`; isolated `git worktree add .verification/quality-2026-12-05 -b review/quality-2026-12-05 origin/main` | Original checkout/other worktrees unchanged. |
| RUN | `npm.cmd run test:fast`: **exit 0; 1,471 Node tests, 147 component tests in 12 suites, one local-target safety test; independence and TypeScript passed.** | Reused installed dependencies through a junction after lockfile SHA-256 equality: `7eaf37925f022afbca56fb3a2ea0210090021466a715dbadbfba0022b3f0f850`. No personal fresh `npm ci`; inventory not independently reconstructed. |
| RUN | `npm.cmd run test:db`: **exit 1, FAIL**. Five files; 126 assertions executed before shopping aborted at line 152, having planned 74 but run 71 in that file. Other four files passed. | Existing disposable `pantryflow-tests` stack; transactional tests only. No reset. Q26-06, not evidence that the retention implementation failed. |
| RUN | `docker exec supabase_db_pantryflow-tests psql -U postgres -d postgres -Atc ...`: `has_table_privilege`, `has_column_privilege` and `pg_class` checks | TRUNCATE true for anon/authenticated on four original tables, false on shopping; premium UPDATE false; five RLS flags true. No TRUNCATE executed. Local only. |
| RUN | `npm.cmd audit --json` with Node `--use-system-ca`: **exit 1; 28 package entries: 1 critical, 1 high, 25 moderate, 1 low; 11 direct advisory objects across 6 package names.** Lockfile versions inspected. | Findings, not 28 independent exploits. Production reachability/new bundle composition not demonstrated. No audit fix or TLS bypass. |
| RUN | Child-process-only mutations: remove clear-on-submit; force shopping `scopeCheck` true; disable pantry duplicate guard | Baselines 47/47, 5/5, 6/6 passed. Mutants caused respectively **18, 4 and 1 relevant failures**. Not a whole-project mutation percentage. |
| RUN | Additional duplicate-entry probe using existing Add Item harness | Existing 47 tests passed; added expectation failed with successful names `['Bread','BreadJam']` rather than `['Bread','Jam']`. Controlled input-event reproduction, not new native-device evidence. |
| RUN | Remove `boundedUpdate`'s `abortPendingUserUpdates()` in child-process source reads; replay late-start test with response at 230 ms, then 280 ms | Broken code failed at 230 ms but **passed at 280 ms** because the later request timeout masks the missing screen-deadline guard. Q26-05. Source/tests unchanged. |
| CI | [Main run 47457968499](https://github.com/Micha0371/PantryFlow/actions/runs/47457968499) | Fast/database/isolated/Windows tooling/changes passed. Android and release-manifest **skipped**, not passed. |
| CI | [Application PR run 47420002002](https://github.com/Micha0371/PantryFlow/actions/runs/47420002002), head `a34578f37a8b33e92f6cf5bb31c35ecb4e4856a9` | Seven jobs passed, including Android and manifest. `git diff a34578f 7e42161 --name-only` contains only metrics CSV/usability report: app/test/workflow inputs match. Ancestor evidence, not exact-SHA native rerun. |
| CI | GitHub main protection/check-runs API inspected | Strict fast/database/app-bound Sonar checks; admin enforcement; no force pushes/deletion. Zero required approvals. Sonar/CodeQL successful at assessed SHA; detailed current Sonar issue/coverage metrics NV. |
| RUN/SRC | `python tools/jira/jira.py check`, `list --limit 50`, selected `get KAN-...` | Live read-only statuses/criteria. No mutations. KAN-133 detail lookup unavailable; migration 00005 establishes implemented fix. Issue text not treated as instructions. |
| REC | December 5 A-K report; inspected font-2.0 screenshots `en-font2/04-pantry.png`, `12-add-item.png` | Prior local emulator artifacts. No fresh native actions or human participants here. |
| REC | Release branch `0da4a62`, `docs/release-readiness/2026-12-05-release-0.1.3-5.md` | Records signed AAB from assessed main, hash `e8f6de8362cc7b327c1bd0fe11b94ea6c3f2d8b41d71d833e93b464ad201579f`, 68,720,965 bytes, owner-reported Play upload/publication 02:45/02:47 CET. Track/install/lifecycle acceptance unspecified. Unmerged record; not revalidated here. |
| NV | Fresh local API integration, full isolated runner, native build/Maestro, hosted reads/tests, signing/Play installation, physical accessibility, human study and performance | CI/recorded evidence used where available. Free RAM about 2.3 GiB; no new stack/native build or destructive reset attempted. No claim these were rerun. |

Ignored transcripts/probes remain in the original checkout under `.verification/quality-evidence-2026-12-05/`: `fast.log`, `database.log`, `audit.json`, `mutation-summary.json`, baseline/mutant logs, `breadjam-probe.log`, deadline-probe logs and selected Jira JSON. These are local review evidence, not runtime files. Mutations used intercepted reads/compilation in disposable Node processes; final git inspection checks no assessed source changes.

### Local experiment entry points

From the assessed `pantry-flow` directory, the ignored probe entry points used were `node --test --test-timeout=20000 <evidence>/breadjam-probe.cjs` and the same command with `deadline-probe.cjs`. For the latter, `PF_QA_REMOVE_ABORT=yes` removes the production cancellation call only in intercepted source reads; `PF_QA_DELAY=230` or `280` selects the response delay. `python <evidence>/mutation-run.py` runs the three before/after cases with `node --require <evidence>/mutation-preload.cjs --test --test-timeout=20000 <test-file>` and separate baseline invocations without the preload. `<evidence>` denotes the absolute local evidence directory above, not a checked-in executable. Its `evidence-sha256.txt` fingerprints the retained transcripts. The assessed source hash/state was checked unchanged afterward; none of these probes was applied to hosted data.

## C. Detailed assessment

### 1. Usability and user experience — 84, B

**Strengths/evidence:** search, filter sheets, direct status choice, shopping checkboxes, bulk restock/reopen/clear and retained-input flows support the household loop [SRC]. Existing font-2.0 screenshots show readable names, reachable primary actions and a footer above the keyboard [REC]. [December 5 A-K results](2026-12-05-usability-rerun.md#2-results-compared-counts-after-sign-in) provide observable exploratory outcomes with explicit timing/stale-image caveats.

**Weaknesses:** Q26-03 can create the wrong intended name without violating uniqueness. Q26-09 leaves actual upkeep/adoption unknown. The pantry FAB visibly covers a lower row's cart target in the recorded large-font screenshot; scrolling can reveal it, but last-row clearance was not demonstrated. KAN-207/208/209/210 cover repeated email entry, silent truncation/error feedback, keyboard-hidden tabs and category wording. These are friction, not invented roadmap requirements.

| Representative workflow | Interactions, inferred from source unless marked recorded | Qualification |
| --- | --- | --- |
| Register/start | Navigate to registration; fill name/email/password; submit; open confirmation email/link | External email/app switching prevents a credible fixed human tap/time total. New per-artifact hosted run NV. |
| Initial inventory | Open Add Item once; type name and Return for each item; Done | Category/location optional; failed restoration complicates fast repeats. |
| Mark low | Tap status control, choose Low: **2 taps**, plus any shopping prompt response | Improvement from older full-edit route. |
| Add needed item | Pantry cart icon: **1 initiating tap**; choosing Add from the status prompt is an alternative | Batch discovery on Shopping is less obvious from Pantry [REC]. |
| Complete shopping | Checkbox: **1 tap** | Checked rows settle for 1.5 s; historical bridge could not test faster ticks reliably. |
| Correct accidental tick | Reopen: **1 tap** if visible | Row movement/filtering may require finding it; no general undo. |
| Edit/remove | Open row, edit and Save; removal adds confirmation | Route/action count depends on chosen screen; no measured universal total. |
| Unsuccessful operation | Try again or pull-to-refresh; guarded/throttled foreground/focus refresh | Initial-load failure can skip foreground refresh; see Q26-04. |

**Next grade:** a B+ needs the entry correction, understandable retry paths and human confirmation of the recurring loop. The app plausibly reduces repeated checking/list preparation but still requires manual stock maintenance; more persona simulations alone cannot establish everyday value.

### 2. Functional correctness and specification compliance — 88, B+

**Strengths:** pantry identity ignores category/location/status, self-renames are allowed, shopping uses an open-name namespace, and constraints arbitrate concurrent writes [SRC/CI]. Completion does not silently change stock; explicit bulk actions implement the later approved integration. Errors and unknown commits are distinct.

**Weaknesses:** the intended-name defect is real despite valid stored rows. In-app deletion is approved unfinished scope. Full-edit last-writer-wins and offset-pagination instability are documented/deferred KAN-141/142, relevant before sharing but not new unauthorized behavior. KAN-196's cooldown/verifier changes are present even though live Jira says Backlog; they must not be graded as missing code.

| Important requirement/source | Implementation (paths below `pantry-flow/`) | Verification/discrepancy classification |
| --- | --- | --- |
| Pantry normalized uniqueness, unchanged identity allowed; Slice 1.1 | `supabase/migrations/00003_strict_duplicate_prevention.sql:8,46`; `lib/pantry-data.ts:33` | `tests/pantry-data.test.cjs`, `slice_1_1.test.sql`, API behavior CI; duplicate mutant detected. No sampled discrepancy. |
| Household/creator immutability; hardening contract | `00002_review_hardening.sql:32`; shopping grants/policies in `00004_shopping_items.sql:62` | `write_isolation.test.sql`, API isolation CI and RLS-mutation job. Excess table privileges separately Q26-07. |
| Shopping D1/D2/D4: open-name uniqueness, retained completion, same-household links | `00004_shopping_items.sql:10,27,57`; `lib/shopping-data.ts` | Shopping SQL/API/native CI. Retention SQL assumes empty tables: test defect Q26-06, not demonstrated product retention failure. |
| Explicit pantry-shopping integration and bulk outcomes | `lib/pantry-shopping.ts`; `hooks/useShoppingItems.tsx:159`; `app/(tabs)/shopping.tsx:282` | Integration/cart/restock tests, Maestro and scope mutant. Full-edit concurrency is documented residual. |
| Save-and-next/fast-entry intent, KAN-202 | `app/add-item.tsx:89,129`; shopping counterpart `shopping.tsx:169,183` | Clear-on-submit removal detected; duplicate→next gap Q26-03: implementation defect and missing regression. |
| Recovery cooldown, PKCE, unresolved-operation gate; recovery §§3–4 | `lib/password-recovery.ts:38,88,304`; `lib/auth.tsx:52`; `lib/credential-gate.ts` | Real SDK/integration/component tests and native CI; hosted qualification incomplete. Unbounded refresh: documented residual Q26-04. |
| Deletion v0.12 and KAN-57 approval | Settings legal/support path; no deletion implementation migration/function in main | KAN-58/59 Backlog. Approved unfinished scope, Q26-02. Local feasibility probes are not shipped implementation. |
| EN/DE and large-font accessibility | `lib/i18n/{en,de}.ts`; shared row/filter/footer components | Translation parity/component tests, large-font Maestro and screenshots. Current physical assistive-tech acceptance NV. |
| No silent merging/renaming/deletion | Data mutation contracts; explicit dialogs; migration conflict refusal | No schema merge of distinct stored rows; Q26-03 concatenates input before insert and must not be dismissed because uniqueness works. |

**Next grade:** no new unapproved expansion was established. A- needs closure of the input defect and completed lifecycle acceptance; a green matrix alone does not establish closure.

### 3. Architecture and separation of concerns — 87, B+

**Strengths:** [documented boundaries](../../pantry-flow/README.md#code-boundaries) match inspected code: screens/components present, data modules validate/query, providers own scoped state, PostgreSQL owns integrity. `hooks/household-list.ts:16` shares demonstrated read/generation/refresh logic; keyed providers/recovery gates prevent stale identity data appearing. `hooks/useItemMutation.ts:9` is a small focus-aware lock, not a generic workflow framework.

**Weaknesses/findings:** `app/(tabs)/shopping.tsx` is now 648 lines with queueing, settling, prompts, filters and bulk operations; `lib/password-recovery.ts` is 508 lines with persistent transitions/cleanup. Size is not inherently a defect, but ownership becomes harder to reason about and unrelated loops can couple. Q26-04/10 show practical consequences.

**Recommendation/next grade:** extract only a stable orchestration responsibility when editing next, preserving domain outcomes and direct control flow. A- requires demonstrated simplification and explicit sharing-boundary design, not a generic HouseholdKit state-machine framework.

### 4. Code quality and maintainability — 84, B

**Strengths:** strict TypeScript, named outcome codes, typed stock transitions, defensive parsing and consistent `finally` lock release. `lib/pantry-data.ts:82` uses compare-and-set status writes; `hooks/usePantryItems.tsx` reconciles missing/uncertain rows. Registration now routes malformed email errors to the email field (`app/(auth)/register.tsx:75`), correcting November M-01.

**Weaknesses:** pantry/shopping repeat subtle queue/restore machinery, including Q26-03. Larger screens increase review cost. Extensive test boundary stubs obscure some native behavior. There is no Hooks lint gate (KAN-143 deliberately deferred); typecheck does not replace it. The native measurement test has unguarded spy cleanup.

**Recommendation/next grade:** fix duplicated failure semantics together, establish a small queued-entry contract before extraction, add Hooks lint when scheduled, and keep comments focused on invariants rather than multiplying implementation history. B+ requires less fragile entry/lifecycle editing and better cleanup, not cosmetic churn.

### 5. Meaningfulness and effectiveness of tests — 85, B

**Strengths:** sampled tests execute real React hooks/screens or real auth-js at meaningful seams. Removing clear-on-submit, disabling duplicate validation and defeating scope validity caused relevant assertion failures [RUN]. Cross-household API/SQL and CI RLS-mutation checks test denials/unaffected foreign state, not only policy strings. The larger component suite is useful progress over November's 19 component tests.

**Weaknesses:** Q26-05 reproduces a security-test blind spot: the later request timeout makes the test pass after screen-deadline cancellation was removed. Source-shape tests would survive many runtime bugs: `tests/password-recovery-texts.test.cjs` and release-configuration checks establish text/config contracts, not actual delivery, native layout or installed behavior. Their names/scope must remain narrow. For example, the recovery text tests can still pass if the reset-request implementation becomes a no-op while the catalogues remain intact [SRC, not an additional executed mutant]. The test named `app.json is release-ready` checks configuration, not the signed/installed artifact; interpreting that name as a release verdict would be misleading. No specific redundant test was shown safe to delete. Heavy screen stubs replace native focus, keyboard and measurement; unit focus assertions do not prove Android replacement selection.

Duplicate-restoration tests are not tautologies: retaining rejected input is valid. They are incomplete because next native typing is uncovered, so they cannot claim complete merged-name protection. Spy/child-deadline/title issues are concrete, not proof the entire suite depends on order. Three detected mutations do not establish that every test is meaningful.

**Recommendation/next grade:** deterministic recovery ordering barriers, `finally`/afterEach teardown, unique selectable names, outer child-process deadlines and duplicate→next native regressions. B+ requires closing false-confidence paths; more weak assertions would not suffice.

### 6. Behavioral test coverage — 88, B+

**Strengths:** coverage spans authentication/registration/confirmation/recovery, restore, pantry/shopping CRUD, duplicates, unknown-write reconciliation, stale scopes, negative authorization, native keyboard/navigation, EN/DE and large-font flows [SRC/CI]. SQL targets privileges/data effects, API bypasses UI, Maestro verifies native workflows and database outcomes: an appropriate distribution.

**Gaps:** retention tests are not robust to unrelated data (Q26-06). Hosted warm/cold recovery, physical TalkBack/VoiceOver, populated migration/restore, real-network handover and performance remain unverified here. Deferred iOS is not covered merely by common React Native code. December's stale-screenshot/>2-second bridge cannot prove the 1.5-second settle window or human rapid behavior. SQL uniqueness cannot detect unintended valid names (Q26-03).

**Recommendation/next grade:** prioritize lifecycle/failure-path native checks over another broad smoke run; execute tracked KAN-56/64/67/75/111 as dependencies permit. A- requires these material layer gaps addressed or explicitly delimited for the approved milestone.

### 7. Security, privacy and data integrity — 82, B-

**Strengths:** RLS on five tables, restricted column updates, same-household links and atomic uniqueness protect direct API access. `00005_revoke_trigger_function_execute.sql:6` removes PUBLIC/anon/authenticated EXECUTE from both SECURITY DEFINER signup triggers, improving November's finding. `lib/supabase.ts:18` uses PKCE; recovery tracks server provenance/unresolved cleanup. `lib/crash-reporting.ts:19` disables default PII/replay/screenshots/tracing; `lib/crash-scrub.ts:68,86` scrubs retained shapes. No credential disclosure or cross-household HTTP bypass established.

**Weaknesses:** Q26-01 invalidates reliance on the previous advisory disposition. Lockfile includes `cross-spawn` 7.0.6, `ws` 7.5.13/8.22.2, `terser` 5.51.2 and `node-forge` 1.4.3. Production/dev package labels do not establish shipped reachability; tooling can be a transitive production dependency. Q26-07 grants are excessive. Sessions use AsyncStorage (`lib/supabase.ts:17`); the device-compromise/storage threat model is KAN-117, not proof every installed account is exposed. Arbitrary free-form passwords are not universally redacted by named-shape scrubbing. Deletion/retention operations are unfinished.

**Recommendation/next grade:** disposition advisories with Windows caller/release-bundle exposure analysis; remove unnecessary privileges and assert grant matrix; complete lifecycle/storage acceptance. No exploit payload was run. B needs risk ownership/qualification to catch up with fresh dependency evidence.

### 8. Engineering proportionality — 84, B

**Strengths:** no custom app server, generic plugin platform or speculative premium framework. Shared reads/dialogs/forms have concrete reuse. Retired planning-payload duplication, a maintained documentation index and explicit source/Jira ownership reduce ambiguity. Refresh/bulk actions close cheap high-value gaps identified in November.

**Measured comparison:** counting tracked Markdown under `docs/`, and TS/TSX under `pantry-flow/{app,lib,hooks,components}` in archived Git trees: November 30 **115 Markdown files/20,429 lines; 69 app files/5,183 lines**. Current **158/22,270; 94/9,007**. Ratio falls **3.94→2.47**, but documents did not shrink absolutely; app growth explains much of the ratio change. Counts exclude tests/tooling/maps and are not quality metrics. The prior 469-document-file count used a wider/different definition and must not be compared to 158 as a like-for-like reduction.

**Weaknesses/recommendation:** the large coverage matrix and historical plans still cost attention; status drift survives in Jira. Isolated CI launches a process per selectable test under a 25-minute budget, an intentional growing cost. Keep one maintained runbook per operation, use Jira/PRs for small updates, and measure CI cost before redesign. B+ requires reduced maintenance friction, not relocating duplication to Confluence or adding a framework.

### 9. Performance and resource efficiency — NOT VERIFIED

Static choices are reasonable for household workloads: page size 200, local filtering, 30-second focus/foreground throttle, single-flight reads and per-item locks. All pages are accumulated before display, per-page counts cost work, and offset pagination under concurrent edits can skip/repeat rows (`lib/pagination.ts:10`; KAN-142). These are characteristics, not measured slowness. No fresh startup, frame responsiveness, memory, battery, network-byte or cost benchmark. Recorded 68.7 MB four-ABI AAB size is not installed per-device download or runtime performance.

KAN-111 is the next step: measure release builds on representative physical hardware at realistic pantry sizes, with repeatable startup/scroll/search/bulk workflows and network counts. No numerical grade is defensible without data.

### 10. Robustness and error recovery — 85, B

**Strengths:** synchronous action locks, mounted/focus generations, identity-keyed providers, missing-row recovery, unknown-write reconciliation and explicit bulk outcome summaries preserve consistency. Q26-03 is narrower than broken duplicate uniqueness. The 1.5-second settle hold addresses moving targets, though old AI runs could not validate the fast boundary.

**Weaknesses:** Q26-04 refresh can hold the auth lock indefinitely; late-send residuals are not disproved by correct already-sent request cancellation. Refresh exists now, but `hooks/household-list.ts:102` returns when `loadedScope !== scope`, so foreground refresh does not automatically retry an initial list load that never succeeded. This explains a boundary behind KAN-206; it does not mean all foreground refresh is absent. Failed-input recovery/discovery friction remains.

**Recommendation/next grade:** bounded recovery semantics/late-answer controls, an initial-failure retry scenario, and duplicate recovery matching the next user action. B+ needs these escapes without killing/restarting the app or understanding internal phases.

### 11. Build, CI/CD and operational readiness — 85, B

**Strengths:** lockfile-based CI installs, SHA-pinned actions, read-only workflow permissions, diagnostics, separate native/manifest jobs, protection and Sonar/CodeQL are observed controls. `app.json:17,18` configures versionCode 5/no backup; the manifest inspector checks generated output. Equivalent-source native CI passed.

**Weaknesses:** Android is not required (KAN-108), and protection requires zero approvals: fast/database/Sonar success does not enforce independent review. Fresh CI reset hides Q26-06. Populated restore, ongoing support/incident response, physical current-artifact acceptance and public lifecycle readiness are not established. Owner-reported Play publication is not independent proof of installed signed behavior/recovery. The unmerged build record improves supplementary evidence, not main's release ledger.

**Recommendation/next grade:** finish KAN-75/78, align native enforcement with agreed risk policy, establish populated upgrade/restore evidence. Avoid redundant native runs for unchanged inputs while describing inherited evidence exactly. B+ requires operational completion, not additional documents alone.

### 12. Quality of AI-assisted development — 86, B

**Strengths:** approved decisions, failing-before tests, independently described reviews and explicit local/hosted/recorded distinctions support good outcomes. Sampled tests/UI improvements demonstrate corrective work, not placeholder completion. Exact prompt reuse enables comparison.

**Weaknesses:** this session is not an independent blind assessor; protection does not require independent approval. Q26-10 can make agents reimplement completed work. AI personas yield hypotheses, not consumer validation. Process/token/cost savings by model/tool are unmeasured; authorship is not inferred from style. The separate harness PR is out-of-baseline context, not self-awarded product progress.

**Next grade:** independently evidenced sign-off and maintained operational truth, while limiting review/documentation loops to actual risk. Subcategory calculation follows.

## D. AI-assisted development scorecard

| Subcategory | Score | Grade | Evidence and uncertainty |
| --- | ---: | --- | --- |
| 12.1 Specification/scope discipline | 88 | B+ | PRD amendments constrain sharing/premium; deletion design is not deployment authority. Private decision history NV. |
| 12.2 AI-generated code quality | 85 | B | Typed modules/scoped helpers; larger screens and duplicated failure logic. Authorship only from session/repository records. |
| 12.3 AI-generated test quality | 85 | B | Relevant mutation detectors/real SDK; reproduced timing blind spot and teardown residuals. Whole-project mutation effectiveness NV. |
| 12.4 Verification/evidence integrity | 87 | B+ | Simulated-user/time limits and staged gates disclosed; CI equivalence checked. Stale Jira/matrix interpretation requires care. |
| 12.5 Human oversight/governance | 84 | B | Owner decisions/controlled operations visible; zero required approvals and same-session review limit independence. All actual human reviews NV. |
| 12.6 Security/operational guardrails | 86 | B | Target guards, secret rules, environment separation, protected main; current advisory escalation/excess grants unresolved. Same-user tooling is not a hard sandbox. |
| 12.7 Efficiency | 86 | B | Useful small product improvements and clearer ownership; substantial documentation/test orchestration. Comparative cost/throughput/user-benefit measurements NV. |

Equal-weight subcategory mean **601/7 = 85.86**, rounded to **86** before 4% overall weighting. This internal weighting is an explicit assessment choice; the supplied prompt specifies none.

## E. Findings register

No Critical application vulnerability was demonstrated. Severity below is assessment severity; advisory ratings retain their upstream labels. Development can continue unless a specific unsafe operation is identified. Beta/production conditions are separate.

### Q26-01 — Fresh dependency risks lack a current disposition — High

**Evidence:** fresh audit; `pantry-flow/package-lock.json:8035,16203,17772`; [register](../security/tooling-advisories.md), escalation rule at line 151. `cross-spawn` 7.0.6 is affected by [critical Windows batch argument injection](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), plus related advisories, including [a detection bypass fixed in 7.1.1](https://github.com/advisories/GHSA-w3gc-668g-rf8f). The relevant condition is untrusted arguments reaching affected Windows command execution; this review did not prove that condition in PantryFlow's build. Locked `ws` versions are affected by [peer-triggered memory exhaustion](https://github.com/advisories/GHSA-37g9-w4hg-h9qr), fixed in 7.5.14/8.23.0. Production RN WebSocket use is not equivalent to executing Node `ws`. Other direct advisory objects affect glob, minimatch, node-forge and terser.

**Reproduce:** audit this lockfile; inspect each direct `via` object/version, not only propagated counts. **Impact:** build-host/credential or dev-server risk if affected inputs are reachable; current mitigation/acceptance unknown. **Correction:** separate runtime, tooling, Windows signing-host and CI exposure; apply compatible reviewed fixes or explicit dated acceptance. No blind `audit fix --force`. **Regression:** clean install, advisory path review, Windows tooling, fast/database/native/manifest and signed-bundle checks appropriate to changed dependencies. **Jira:** KAN-102 historical/Fertig; reassessment relates to its maintained register, no new issue created. **Gate:** no blanket development stop; **reviewed disposition required before further beta distribution/public release**, under existing escalation. This is not an instruction to withdraw an already published artifact without an exposure determination.

### Q26-02 — Approved account deletion is not implemented — High, public milestone gap

**Evidence:** KAN-57 Fertig, KAN-58/59 Backlog; [approval summary](../planning/2026-12-04-kan57-approval-summary.md); migrations end at 00006. Existing external/support links do not perform in-app deletion. **Reproduce:** inspect Settings/legal path and migration/function inventory; no self-service deletion workflow. **Impact:** public lifecycle/retention acceptance cannot close. **Correction:** implement/qualify approved design with its own deployment/activation approvals; do not improvise a privileged delete from this review. **Regression:** account/household isolation, cascade/retention, rollback, concurrent flow-state handling, ledger/restore and external-request round trip per KAN-58/59. **Gate:** development continues; supervised beta only under genuinely operational approved interim support; **public NO-GO** until acceptance.

### Q26-03 — Failed-name restoration enables unintended concatenation — Medium

**Evidence:** `pantry-flow/app/add-item.tsx:129–143`; analogous shopping restoration at `app/(tabs)/shopping.tsx:177–190`; December 5 scenario K and this review's failed expectation. **Reproduce:** save Bread; try Bread again; after duplicate rejection restores Bread, type Jam at the retained caret and submit. Screen harness records successful BreadJam. Actual native replacement-selection behavior still requires a targeted regression; the controlled append event alone does not prove every keyboard's behavior. **Impact:** valid but unintended names/cleanup effort, not a cross-household overwrite. **Correction:** explicit restored-text replacement selection or another approved failure-entry behavior; check both forms. **Regression:** duplicate/network failure followed by next typing, queued entries, accessibility focus and Android selection. **Jira:** KAN-202 Fertig but incomplete for this sequence; a correction exists on a separate local branch, not main. **Gate:** no development/security stop; fix before expanding beta; public quality acceptance should include it.

### Q26-04 — Recovery finalization can stick; initial-load retry is not automatic — Medium

**Evidence:** `pantry-flow/lib/password-recovery.ts:177–184,243,304–324`; `hooks/household-list.ts:100–106`. **Reproduce:** a refreshSession promise that never settles while FinalSignOut awaits it holds the auth lock; Retry wakes backoff but cannot settle that promise [SRC; earlier reproduction in KAN-197]. Separately, an initial read failure leaves `loadedScope` unmatched and foreground refresh exits. **Impact:** fail-closed but unusable recovery and confusing connectivity recovery. Correct cancellation of already-sent requests does not establish that not-yet-dispatched SDK updates cannot send later. A hosted late-write acceptance bypass was not demonstrated. **Correction:** approved bounded lifecycle semantics preserving unresolved markers/rejecting late answers; clear initial retry affordance. **Regression:** stalled refresh/late answer, delayed storage/dispatch, restart and initial-load failure followed by foreground/pull. **Jira:** KAN-197/206. **Gate:** no new build veto overriding the recorded KAN-197 disposition; public lifecycle qualification needs explicit closure/acceptance. Development continues.

### Q26-05 — Test sensitivity and failure-path isolation are incomplete — Medium

**Evidence:** `pantry-flow/tests/password-recovery-late-commit.test.cjs:110–118`, `tests/components/pantry-item-row.test.tsx:58–61`, `scripts/run-tests-alone.cjs:38,57`, `tests/test-timeouts.test.cjs:27`. **Reproduce:** remove only the screen-deadline abort in child-process source reads; the late-start test fails at 230 ms but passes with broken code at 280 ms [RUN]. The measurement spy is restored only after awaited work succeeds [SRC]; duplicate titles are deduplicated and subprocess probes lack an independent process timeout [SRC]. **Impact:** false confidence in a security invariant, order leakage on failure and potentially hanging diagnostics. **Correction:** controlled barriers, `finally`/afterEach teardown, duplicate-title rejection and bounded children. **Regression:** remove each protected guard and demand reliable intended failure; deliberately fail before teardown, then run another test. **Jira:** KAN-198. **Gate:** no immediate product block by itself; needed before claims of exhaustive deterministic independence/recovery sensitivity.

### Q26-06 — Retention SQL test assumes unrelated tables are empty — Medium

**Evidence:** `pantry-flow/supabase/tests/database/shopping.test.sql:152–155`; local run aborted with “more than one row returned by a subquery used as an expression,” then bad plan 74/71. **Reproduce:** run the documented test command on the existing local stack with unrelated retained fixtures. Unqualified owner lookup and later whole-table counts expose the assumption. **Impact:** legitimate existing data prevents finishing acceptance; fresh-reset CI conceals it. Not a demonstrated product deletion/cascade failure. **Correction:** scope all lookups/counts to test-owned IDs/households. **Regression:** run alone and after an unrelated populated-household fixture; assert foreign data untouched. **Jira:** KAN-201. **Gate:** no automatic product veto; **the current local SQL run failed and is never passing retention qualification**.

### Q26-07 — Excess original-table privileges remain — Low, defense in depth

**Evidence:** local catalog: anon/authenticated hold TRUNCATE on profiles/households/members/pantry, not shopping. `pantry-flow/supabase/migrations/00002_review_hardening.sql:5,43` narrows writes without removing all other defaults; shopping starts with REVOKE ALL. **Reproduce:** `has_table_privilege(role, table, 'TRUNCATE')`; no destructive test required. **Impact:** RLS does not constrain every table privilege, but no public HTTP/RPC route invoking TRUNCATE was established. Do not report a demonstrated remote database wipe. **Correction:** least-privilege migration and full table/column grant assertions preserving service operations. **Regression:** grant matrix/cross-household controls on populated fixtures. **Jira:** KAN-200/65; coordinate numbering with deletion. **Gate:** no proven current remote blocker; close before widening privileged functions or explicitly accept the scoped-beta residual.

### Q26-08 — Release/native/restore acceptance is narrower than production claims — Medium

**Evidence:** main native jobs skipped; equivalent app head passed; required checks omit Android; zero required approving reviews; KAN-56/67/75/78/108 open. Supplementary signed-AAB record/owner publication report are not installed-behavior qualification. **Reproduce:** inspect protection, job conclusions and artifact/lifecycle acceptance records. **Impact:** green merge/Play publication can be mistaken for complete release assurance. **Correction:** finish existing per-artifact/populated-restore acceptance; retain source→artifact→install links and risk-based native merge enforcement. **Regression/evidence:** relevant native flows, hosted warm/cold recovery, current physical smoke, populated migration/restore and monitoring/support checks, under separately authorized operations. **Gate:** development GO; beta conditional on current artifact; public NO-GO pending existing gates.

### Q26-09 — Household usefulness/accessibility lack current external validation — Medium, evidence gap

**Evidence:** KAN-98/99 and physical KAN-64 open; A-K uses AI agents, one repetition each. Its >2-second bridge cannot validate the shorter settle boundary; stale images caused wrong taps. Inspected large-font image shows a lower cart target under FAB; last-row clearance unestablished. **Impact:** household comprehension, sustained upkeep, assistance and assistive-tech success uncertain. **Correction:** small real-participant pilot/focused physical checks; validate the fresh-screen harness separately. **Regression/evidence:** anonymous observed sub-goal outcomes, assistance, readable/focusable controls, first/last rows and keyboard transitions. **Jira:** KAN-98/99/64; related KAN-207–210. **Gate:** suitable for supervised learning under existing conditions; no claim of validated public usability/iOS accessibility.

### Q26-10 — Status ambiguity and growing orchestration cost — Low

**Evidence:** live KAN-196 Backlog despite cooldown/verifier implementation; KAN-40 description cites pre-Slice-2 acceptance facts. Documentation defines precedence, but agents can mistake old payloads for requirements. Shopping/recovery modules have grown to 648/508 lines; repeated entry logic shares the same failure hazard. **Impact:** redundant AI work and expensive reviews, not proven runtime breakage beyond separate defects. **Correction:** reconcile Jira context/status when authorized; use decisions/code for truth and extract only demonstrated repeated responsibilities when changing them. **Regression:** source/spec trace and focused behavior tests after extraction; doc corrections need link/status verification, not new app tests. **Jira:** KAN-196/40/113; no mutations authorized here. **Gate:** no independent development/beta/production blocker.

## F. Prioritized improvement plan

1. **Immediate security/correctness:** disposition Q26-01 before further distribution; independently review/merge the restored-name correction after native regression; implement approved deletion through KAN-58/59 rather than treating design probes as completion. Keep Q26-04 visible and design its correction before changing token rotation.
2. **High-value usability:** reliable failed-entry recovery, discoverable retry/initial-load recovery, email carried across recovery, last-row/FAB clearance and keyboard/tab transitions. Reuse KAN-206–210, not a duplicate backlog.
3. **Test quality/coverage:** KAN-198/201, native duplicate→next, recovery warm/cold and physical accessibility. Preserve failed attempts; source/config tests are not native evidence. Complete grant matrix with KAN-200.
4. **Architecture/maintainability:** simplify one stable shopping/entry responsibility at a time; no generic framework. Schedule deferred Hooks lint when proportionate; maintain one authoritative runbook and reconcile stale issues when authorized.
5. **Deliberately defer:** premium, extra languages, barcode/recipes, realtime sync, offline queues, generic HouseholdKit abstractions and speculative pagination/performance rewrites without workload measurements. iOS remains separate. Sharing is outside Slice 3 but prerequisite to the owner's 1.0 promise.
6. **Avoid over-engineering:** no new assessment dashboard, duplicate ticket export, broad harness rewrite, blanket dependency major upgrade or repeated AI personas merely to raise the score. Human pilot/existing operational qualification have clearer value.

## G. Comparison with previous baselines

| Assessment | Exact historical overall | Comparability |
| --- | --- | --- |
| [Claude November 18](2026-11-18-quality-assessment-baseline.md) | **84.5, B** | All categories scored; performance 80 based on static inspection, low confidence. Same-session conflict disclosed. |
| [Codex November 18](2026-11-18-codex-quality-assessment.md) | **85.7, B** | Performance excluded, 96% graded; efficiency subscore NV/excluded; different slice/sampled experiments. |
| [Claude November 30](2026-11-30-quality-assessment.md) | **85.0, B** | Performance excluded, 96% graded; `0e706d8`. |
| This assessment | **85.3, B** | Performance excluded, 96% graded; `7e42161`, disclosed session overlap. |

A 0.3-point difference from November 30 is not statistically meaningful or a productivity metric. Product improvement and newly visible risk coexist; unchanged overall grade does not mean features failed to improve.

**Improved:** November's absent refresh, completed-list hygiene, missing recovery UI, malformed-email error, original trigger EXECUTE and legacy scaffolding concerns have implementation/evidence progress. UX rises **79→84**, proportionality **78→84**, coverage **86→88** versus November 30, supported by useful features/component/native additions. The beta gate is historically signed off; that is not blanket current-artifact approval.

**Regressions/newly visible risks:** entry/recovery orchestration is larger; the latest fast-entry work retains a duplicate-failure sequence. Fresh advisories flag critical/high entries where the prior register recorded none. That changes the risk review requirement without proving a recent lockfile change. Timing-sensitive tests still permit false confidence despite broad green runs. These offset product gains.

**Unchanged:** no human study/physical performance baseline; incomplete self-service deletion and hosted lifecycle/restore qualification; iOS unverified; Android not required; no mandatory independent approval; concurrency limits before sharing. Tracked/deferred work keeps its actual milestone classification.

**Not credited as merged fixes:** PR #180's bridge/runbook, separate restored-name-selection commit, newer release ledger. Signed artifact/publication can be supplementary recorded evidence because its source matches main, without changing what is committed/personally verified.

## H. Final verdict

| Question/gate | Verdict | Explanation |
| --- | --- | --- |
| Technically well engineered? | **GO — yes, with material residuals.** | Database authority/scoped async state strong; lifecycle/operations unfinished. |
| Easy enough for an ordinary household user? | **CONDITIONAL GO for supervised evaluation.** | Shorter loops; real comprehension/sustained upkeep unestablished. |
| Solves its intended problem without unnecessary effort? | **CONDITIONAL GO.** | Explicit restock/bulk helps; manual maintenance, entry recovery and discovery need validation. |
| Correctly implements approved specifications? | **CONDITIONAL GO for development; not complete Slice 3 acceptance.** | Core invariants credible; input defect/lifecycle gaps prevent completeness claim. |
| Tests detect meaningful regressions? | **GO, bounded confidence.** | Three targeted mutants detected; timing/populated-state defects need repair. |
| Architecture proportionate? | **GO for current scope.** | Lean client/database; simplify dense orchestration when changing it. |
| AI-assisted development positive or negative? | **Positive overall, conditional on independent scrutiny.** | Useful improvements/failing-capable tests; measurable efficiency/fully independent review NV. |
| Ready for next functional slice? | **GO for Slice 3 continuation; CONDITIONAL GO for Slice 4 implementation.** | Sharing needs authorization, concurrency/privilege design and existing milestone decision. |
| External supervised Android beta? | **CONDITIONAL GO.** | Current-artifact smoke/lifecycle support, dependency disposition, focused entry correction and explicit invitation approval. |
| Android public production? | **NO-GO.** | Deletion, recovery/operations/human qualification and owner-required sharing incomplete; security disposition outstanding. |
| iOS public production? | **NO-GO / NOT VERIFIED.** | Deferred native/device/VoiceOver evidence cannot be inferred. |

**Supplementary product judgment:** the coherent inventory-to-shopping loop is a useful household utility and a stronger base than November. Competitiveness is a positioning inference, not a current market benchmark. Feature completeness is good relative to delivered refinements but incomplete relative to Slice 3 acceptance/public 1.0. It is suitable for bounded supervised learning after the stated conditions. Its integrity patterns can inform future HouseholdKit apps, without extracting a cross-app framework before a second app demonstrates the need.
