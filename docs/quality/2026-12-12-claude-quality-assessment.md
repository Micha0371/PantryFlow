# PantryFlow — Product and Engineering Quality Assessment (2026-12-12)

**Assessor:** Claude Opus 5.5 in Claude Code. **Repository:** `Micha0371/PantryFlow`. **Assessed branch:** `pantryflow/package-i-c-records` at `b74cd0cf9006ed03f40f4f933400d75a531b2c75`, the most recently updated branch. Its app tree (`pantry-flow/`) is identical to `main` at `423f2b00f77b6156b3b7c235a3cea2f46951490d` (merge of PR #215). Its only difference from `main` is two test records under `docs/testing/` (Task 18 phone check, V03 external request). This is the fifth run of the owner's assessment prompt, after the two 2026-11-18 reports, the 2026-11-30 report and the 2026-12-05 Codex report (`main` `7e42161`, 85.3, B).

## Baseline and evidence boundaries

- **Checkouts:** the owner's main checkout is on another session's branch, `feat/confluence-cli` (`260cc61`), and was not touched. The assessment used a clean detached temporary worktree at `b74cd0c`. Mutation probes ran in a second disposable worktree at the same commit; every mutant was restored with `git checkout`, and `git status` was empty afterwards. Installed dependencies were reused through a junction. The two lockfiles differ only in the package's own `version` field (0.1.3 vs 0.1.4), and no dependency changed.
- **Scope:** Slice 3 refinement and hardening, not an accepted slice. The latest accepted baseline is tag `pantryflow/slice-2-baseline`. Requirements: the amended PRD, the Slice 3 decision record, the shopping contract, the recovery spec, the account-deletion spec (v0.12, KAN-57), the operator guide and the coverage matrix. Sharing is Slice 4 and part of the owner's 1.0 gate; premium is roadmap. Neither is graded as missing.
- **Change since the last assessment:** 35 first-parent merges (`7e42161..423f2b0`), 184 files and +18,035/−695 lines under `pantry-flow/`. The main content: in-app account deletion (migrations 00007/00008, the `delete-account` Edge function, the client service and screens; packages I-b and I-c), KAN-197/198/200/201/202/206/208 fixes, the GitHub CLI, risk tiers and market-research docs.
- **Independence disclosure:** this is **not** an independent assessor. The same Claude Code session ran V03 earlier today and wrote the V03 record that is on the assessed branch. Claude sessions implemented much of I-b/I-c. Those records get no extra credit here, and the V03 result is cited as recorded evidence.
- **Evidence labels:** **RUN** personally executed here; **CI** check metadata read through `tools/github`; **SRC** static inspection; **REC** earlier recorded evidence; **INF** inference; **NV** not verified.

### Verification ledger

All commands ran on Windows, Node 26.10.0, from `pantry-flow/` of the assessment worktree unless noted. Evidence is in the ignored folder `.verification/quality-evidence-2026-12-12/` of the owner's checkout.

| Class | Command and observed result | Limit |
|---|---|---|
| RUN | `npm run test:fast` (18:52-18:54Z): **exit 0**. Independence check and typecheck passed. Node **1,992 pass / 0 fail / 0 cancelled** (seed 3160753941). Jest **16 suites, 217 tests** (seed −871000220). Safety **5/0/0** (seed 1522639123). | No fresh `npm ci`; dependencies shown identical by lockfile diff. |
| RUN | `npm run test:db` (18:54Z) on the shared local stack, **populated** with reserved fixtures: **9 files, 1,626 assertions, Result: PASS**, exit 0. | Local stack only; no reset. |
| RUN | Local catalog reads via `docker exec … psql` (`grants.txt`, `grants-explicit.txt`): TRUNCATE/TRIGGER/REFERENCES held by anon/authenticated on **0 of 7** public tables. RLS on all **7** public tables. `profiles.is_premium` UPDATE denied to authenticated. **No** SECURITY DEFINER function in `public`/`private` executable by anon or authenticated **locally**. Migrations 00001–00008. | Local only. On hosted, the hosted-only `public.rls_auto_enable()` (SECURITY DEFINER, EXECUTE for PUBLIC/anon/authenticated) remains: REC `docs/testing/2026-12-07-hosted-00007-00008.md:310` (Q27-10). |
| RUN | `npm audit --json` (`--use-system-ca`): exit 1, **24 moderate, 0 high, 0 critical**. Direct advisory objects are only `glob` and `minimatch` (tooling paths; fix only via `@sentry/react-native` 8.20.0). | Lockfile graph only; the Deno Edge graph is not covered (Q27-01). |
| RUN | Six mutants in the disposable worktree (`mutation-summary.txt`). Baselines: `restored-name` 5/5, `deletion-session` 29/29, edge auth+handler 27/27, late-commit 9/9 (×3). **All six mutants were detected:** M1 restored-name protection removed → 2 fail. M2 wrong-password reason collapsed (PR #215) → 1 fail. M3 "deleted" despite pending cleanup → 5 fail. M4 Edge auth accepts anonymous users → 1 fail. M5 Edge auth ignores `session_id` → 1 fail. (Counts are failed test functions: M4 and M5 each broke named cases inside the table-driven claims test of `tests/deletion-edge-auth.test.cjs`, which lists anonymous, missing and nil `session_id`, wrong `aud` and more as separate assertions.) M6 send window left open after `boundedUpdate` (KAN-197) → **2 fail in 3 of 3 runs**. | Targeted sample, not a mutation score. A first M6 attempt failed to apply (CRLF anchor); those three runs were unmutated, were discarded and are not counted. |
| CI | `github.py checks 423f2b0`: **11/11 passed**: fast, database, isolated, windows-tooling, changes, **android**, release-manifest, SonarCloud, CodeQL (actions, python, js-ts). PR #215 head `8d6586c`: 12/12. | `b74cd0c` itself has no checks (docs-only branch, no PR). Branch-protection settings were not re-read (no allowed tool reads them): **NV**; the 2026-12-05 reading is REC. |
| RUN | `jira.py list` (read-only, 269 issues; 6 pages). Statuses used below. | No Jira mutation. Issue text treated as data. |
| REC | Task 18 phone record (`b7f176b`) on the owner's POCO X6: the agent drove the phone over adb and judged P2–P6; the owner judged TalkBack (P1, P5) and the P2 text. P1–P6 PASS, with P2 first failing on its text, fixed in PR #215 and re-checked; fonts 1.0/1.3/2.0 in English and 1.3/2.0 in German (German 1.0 not checked); single Maestro run 17 pass / 0 fail on `423f2b0`. V03 record (`b74cd0c`): 5/5 external-request outcomes, second user unchanged. Hosted Task 15–17 records (00007/00008 pushed, function deployed paused, section 7 run on X). | Recorded by the developing sessions with the owner; not rerun here. |
| NV | Native build, Maestro, hosted reads, physical accessibility beyond the deletion screens, human participants, performance measurement, branch-protection settings. | Not attempted. |

## A. Executive summary

| Item | Result |
|---|---|
| Overall | **86.1 / 100 — B** |
| Completeness | **11/12 categories graded, 96% of nominal weight.** Performance is NOT VERIFIED and excluded. All seven AI-process subcategories graded. |
| Confidence | **Medium.** Strong fresh gate, database, grant, audit and mutation evidence; exact-head CI including Android. Usability, accessibility and robustness rest on one owner's device run and no external users. The assessor is not independent. |
| Development | **GO.** Continue I-c (Tasks 19b–21) as planned. |
| Next functional slice (Slice 4, sharing) | **CONDITIONAL GO**: after I-c closes (activation decision, close-out) and with a design for KAN-141/142 concurrency and sharing authorization. |
| Supervised invited Android beta | **CONDITIONAL GO**: renew the tooling-advisory acceptance (Q27-02), keep the in-app deletion entry off in release builds until activation, and run real external requests under guide section 7. |
| Android public release | **NO-GO**: deletion not activated (owner HOLD), no hosted backups/PITR (Q27-03), lifecycle/device/operational tickets open (KAN-56/67/75/78), no external usability validation, and the owner's sharing gate for 1.0. |
| iOS public release | **NO-GO / NOT VERIFIED**: deferred; no native iOS evidence. Not penalized as an Android defect. |

**Five strengths**

1. **Every finding of the last assessment that was a defect is fixed at the source and re-verified here:** restored-name concatenation (M1 detected), the stalled-refresh lock and initial-load retry (KAN-197/206), the timing-blind late-commit test (M6 now deterministic 3/3), the populated-table SQL test (passes on a populated stack), and excess grants (none left).
2. **Account deletion is implemented with defence in depth:** SQL core, admission barrier, fence, one-transaction operator block, and strict Edge JWT checks. Unit, pgTAP, Edge-runtime, Maestro and phone evidence all exist, and the mutants on its auth and state logic were detected.
3. **Security posture improved measurably:** critical/high advisories are gone (24 moderate tooling-only remain), TRUNCATE/TRIGGER/REFERENCES are revoked, and locally no definer function is client-executable (on hosted, the hosted-only `rls_auto_enable()` exception remains, Q27-10).
4. **Exact-head CI is green, including Android (11/11),** and the local fast gate runs ~2,200 tests in random order in under two minutes.
5. **Evidence discipline:** ledgers with timestamps, refute reviews that caught real errors (for example a wrong P2 oracle in Task 18), deviations stated in records, and per-action owner gates for push, merge and Jira.

**Five weaknesses**

1. In-app deletion is built but **not active**. Public account lifecycle stays incomplete until Tasks 19b–21 and the owner's activation decision.
2. **No hosted backups or PITR** (Free plan, spec R-4). That is a data-loss and restore gap for any public release.
3. **The Edge function's Deno dependency graph** is deployed with unpinned transitive packages and an advisory disposition still marked "open for I-c" (Q27-01).
4. **Usability is still unvalidated by real households.** An accessibility defect seen on the phone is open: a system font-size change restarts the app and loses state (KAN-270).
5. **Process cost is high for the product's size:** a 2,629-line package plan, a 307-line operator guide pinned by roughly 45 text tests, and repeated review/refute rounds. Documentation grew to 175 files and 25,593 lines.

**Release blockers:** no demonstrated authorization bypass, data exposure, credential disclosure or corruption. Public release is blocked by existing gates (activation, backups, lifecycle and operational qualification, the sharing gate), not by a newly demonstrated vulnerability.

## B. Weighted scorecard

| Category | Weight | Score | Grade | Confidence | Main justification |
|---|---:|---:|---|---|---|
| 1. Usability and UX | 15% | 85 | B | Medium-low | Entry and retry defects fixed; deletion flow device-checked with TalkBack and large fonts. No human study; font-change restart; KAN-207/209/210 open. |
| 2. Functional correctness / spec compliance | 15% | 89 | B+ | Medium-high | Core invariants intact; deletion implemented to spec with D01–D27 mapping; V03 and P1–P6 recorded. Not activated; KAN-141/142 deferred. |
| 3. Architecture / separation | 10% | 87 | B+ | Medium-high | Clean Edge split (auth/handler/ledger/protocol with injected deps) and DB-owned integrity. Shopping and recovery modules keep growing. |
| 4. Code quality / maintainability | 10% | 84 | B | Medium-high | Typed outcomes, small pure helpers. Dense multi-statement lines in deletion code, 680-line shopping screen, no Hooks lint. |
| 5. Test meaningfulness / effectiveness | 10% | 87 | B+ | High for sampled probes | 6/6 mutants detected, including the formerly escaping timing class, deterministically. Prose pins cost upkeep; fault proxy gap (KAN-271). |
| 6. Behavioral test coverage | 8% | 88 | B+ | Medium | SQL/API/Edge/component/Maestro/phone layers for deletion. Physical accessibility outside deletion, hosted lifecycle and performance absent. |
| 7. Security / privacy / data integrity | 10% | 85 | B | Medium | Grants, advisories and definer exposure fixed and verified. Deno graph unpinned, no backups/PITR, KAN-224/117 and `rls_auto_enable()` open. |
| 8. Engineering proportionality | 5% | 81 | B− | Medium | No framework creep in app code, but governance and documentation overhead for deletion is heavy relative to a household app. |
| 9. Performance / resource efficiency | 4% | NOT VERIFIED | NOT VERIFIED | — | No measurements (KAN-111 Backlog). |
| 10. Robustness / error recovery | 5% | 87 | B+ | Medium | Stall and retry fixes; Unknown-state recovery verified on device (P4a/P4b/P6). Font-change restart loses state. |
| 11. Build / CI / operations | 4% | 85 | B | Medium | Exact-head 11/11 including Android. Android not required (KAN-108), no backups, release AAB for deletion not yet built, activation on HOLD. |
| 12. AI-assisted development | 4% | 86 | B | Medium | Strong gates and evidence integrity; efficiency and independence limits (section D). |

**Calculation:** 15×85 + 15×89 + 10×87 + 10×84 + 10×87 + 8×88 + 10×85 + 5×81 + 5×87 + 4×85 + 4×86 = **8,268**; graded weight **96**; 8,268 / 96 = **86.13 → 86.1, B**. The 4% performance weight is excluded, not guessed. Including it at any plausible score from 80 to 90 moves the overall by at most ±0.3.

## C. Detailed assessment

### 1. Usability and user experience — 85, B

**Evidence:** `app/add-item.tsx:66-71,91-101,191-196` and `app/(tabs)/shopping.tsx:73-78,471` select a restored failed name so the next keystroke replaces it [SRC; M1 RUN]. `hooks/household-list.ts:128-139` retries a failed first load when the app returns to the foreground (KAN-206) [SRC]. The deletion flow was checked on a phone: three disclosures, password, destructive button and Cancel readable at font 1.0/1.3/2.0 in English and 1.3/2.0 in German; with TalkBack on at 1.3 and 2.0, the owner judged every element announced (P1). Wrong-password and check-failed texts are distinct after PR #215 [REC Task 18].

| Workflow | Interactions | Basis |
|---|---|---|
| Register and start | form + email confirmation link | SRC; external email step, no fixed count |
| Initial inventory | Add Item once, name + Return per item, Done | SRC |
| Mark low | 2 taps (status, Low) + optional shopping prompt | SRC |
| Add needed item | 1 tap (cart icon) | SRC |
| Complete while shopping | 1 tap (checkbox) | SRC |
| Correct an accidental tick | 1 tap (Reopen) if visible | SRC |
| Edit / remove | open, edit, Save; removal adds a confirmation | SRC |
| Recover from failure | Try again / pull; foreground now retries a failed first load | SRC |
| **Delete account (new)** | Settings → Delete account → password → Delete → Go to sign in: **4 taps + password**; deleted screen after 2.9 s | REC device (P3) |

**Weaknesses:** KAN-270 (seen on the phone 2026-12-12; Task 18 record, "Findings and follow-ups"): changing the system font size recreates the activity (`fontScale` missing from `configChanges`). The app restarts on Pantry, and an open form or deletion flow is lost. This matters precisely for users who adjust text size. KAN-207 (email not carried to reset), KAN-209 (search keyboard hides tab bar) and KAN-210 ("Produce" wording) remain Backlog. KAN-269: a refused-start notice stays while the user edits. No external participant has used the app (KAN-98/99 Backlog). The owner's device run is a developer-adjacent check, not household validation.

**Next grade:** B+ needs the font-change fix, the reset-email carry-over and a small real-participant pilot.

### 2. Functional correctness and specification compliance — 89, B+

| Requirement | Implementation (`pantry-flow/`) | Verification | Classification |
|---|---|---|---|
| Normalized pantry uniqueness; unchanged identity allowed | `00003_strict_duplicate_prevention.sql`; `lib/pantry-data.ts` | `slice_1_1.test.sql` (in 1,626 PASS), node tests | No discrepancy |
| Household isolation; immutable creator/household | `00002`, `00004`; RLS on 7 tables | `write_isolation.test.sql`; catalog read [RUN] | No discrepancy |
| Category/location/status do not affect identity | `00003` index expression | pgTAP | No discrepancy |
| Shopping open-name uniqueness, same-household links | `00004` | `shopping.test.sql` on populated stack [RUN] | Q26-06 fixed |
| No silent merging/renaming | restored-name selection | M1 detected [RUN]; Android CI | Q26-03 fixed |
| Deletion: authenticated, fresh password, one admission, ledger, cascade | `00007_account_deletion.sql` (344 lines); `supabase/functions/delete-account/*`; `lib/account-deletion.ts`, `lib/deletion-session.ts` | pgTAP deletion files PASS; Edge unit tests; M3–M5 detected; Maestro open+paused; phone P1–P6 [REC] | Implemented; **not activated** (intentional, HOLD) |
| Deletion paused barrier | admission row + operator block | pgTAP; P5 and V03 under `--paused` [REC] | No discrepancy |
| External request with identity challenge (spec §7) | operator guide section 7 | text pins (fast PASS); V03 5/5 [REC]; hosted run on X [REC] | Local and one hosted run only |
| Wrong vs unchecked password texts | `lib/deletion-session.ts:195`; `lib/account-deletion.ts` | M2 detected [RUN]; P2 re-check [REC] | Fixed via owner decision (PR #215) |
| Concurrent full edits; stable pagination | — | — | Deferred KAN-141/142 (documented) |

**Weaknesses:** deletion is not yet available to release users (build flag `EXPO_PUBLIC_ACCOUNT_DELETION`, `lib/feature-flags.ts:2-12`; Task 19b pending), so spec acceptance (KAN-59, In Arbeit) is open. No unapproved scope expansion was found. **Next grade:** A− needs activation under the owner's decision and the close-out evidence (Tasks 20–21).

### 3. Architecture and separation of concerns — 87, B+

**Strengths:** the Edge function is split into `auth.ts` (claims, fresh-password check), `handler.ts`, `ledger.ts` and `protocol.ts` with injected dependencies, so security checks are unit-testable without a runtime (M4/M5 detected). The database owns integrity: admission, fence and eligibility are SQL, and the operator path is one `DO` transaction. Feature-flagged UI entry keeps release builds safe while paused.

**Weaknesses:** `app/(tabs)/shopping.tsx` grew 648 → 680 lines and `lib/password-recovery.ts` 508 → 514. The deletion protocol has many interacting states (ticket, fence, admission, generation, call slots, ledger outcomes). That is justified for an irreversible operation, but it raises the cost of every future change. **Next grade:** extract one stable shopping responsibility when it is next changed, and document the deletion state machine in one diagram instead of prose across documents.

### 4. Code quality and maintainability — 84, B

**Strengths:** `lib/restored-name.ts` is a small pure helper with a clear contract; `deletion-session.ts` uses typed result constants (`PENDING`, `REJECTED`, `WRONG_PASSWORD`). Strict TypeScript passes.

**Weaknesses:** dense lines with several statements, such as `lib/deletion-session.ts:202,207,211,216` (`uiActive = false; cleanupWanted = true; scheduleCleanup(); return …`), hide control flow in security-relevant code. There is no React Hooks lint (KAN-143 Deferred). **Next grade:** one statement per line in deletion and recovery code, and Hooks lint when scheduled.

### 5. Meaningfulness and effectiveness of tests — 87, B+

**Evidence:** six of six targeted mutants were detected (ledger above). The 2026-12-05 escape, where a broken deadline guard passed at 280 ms, has a deterministic successor: removing the send-window close fails 2 tests in 3 of 3 runs. The measurement spy is now restored in `finally` (`tests/components/pantry-item-row.test.tsx:69-70`). Database tests pass on a populated stack.

**Weaknesses:** roughly 45 tests pin operator-guide prose (coverage matrix row "External request"). They catch text drift but not behavior, and they make every guide edit expensive. The phone fault proxy cannot fault one route (KAN-271), so P4a–P6 needed an uncommitted tool variant. **Next grade:** replace part of the prose pins with structural checks, and land KAN-271.

### 6. Behavioral test coverage — 88, B+

Coverage spans auth, registration, confirmation, recovery, pantry/shopping CRUD, duplicates, unknown writes, isolation, grants, and now deletion across pgTAP (deletion, repeatable-read and serializable files), Edge unit and real-HTTP integration, Maestro (open and paused), the phone and V03 [RUN/REC]. **Gaps:** physical TalkBack/VoiceOver acceptance beyond the deletion screens (KAN-64), hosted warm/cold recovery (KAN-56), populated migration/restore (KAN-67), performance (KAN-111), and iOS. The external-request path's real mail steps were exercised once on hosted (X, 2026-12-11) [REC].

### 7. Security, privacy and data integrity — 85, B

**Strengths [RUN]:** no TRUNCATE/TRIGGER/REFERENCES for client roles (00008), RLS on all 7 tables, premium not client-updatable, no client-executable definer functions locally, audit free of high/critical. The Edge auth checks issuer, role, `aud`, expiry, `is_anonymous`, `sub` and `session_id` (`supabase/functions/delete-account/auth.ts:34-43`). Two of these were shown by mutants to be tested; each claim is a named row in one table-driven test.

**Weaknesses:** Q27-01 (Deno graph), Q27-02 (acceptance expires today), Q27-03 (no backups/PITR), Q27-10 (hosted-only `rls_auto_enable()` executable by client roles; a documented KAN-29 exception, decision open). KAN-224 (gateway JWT toggle, decide before activation), the `public.rls_auto_enable()` revoke-or-keep decision, and KAN-117 (session storage threat model) are open. **Next grade:** close Q27-01/02 and the two pre-activation decisions.

### 8. Engineering proportionality — 81, B−

App code stays direct (no custom server, no generic framework). But the I-c package plan is 2,629 lines (the untracked ledger file `.superpowers/sdd/2026-12-06-ic-plan/plan.md`). The operator guide's section 7 needed several fix PRs (#204, #206, #207) and a readability follow-up (KAN-222). Effort records show 10 rework rounds for package I-b (`docs/metrics/ticket-effort.csv`). Docs grew from 158 files / 22,270 lines to 175 / 25,593 (`docs/*.md`), while app code grew from 94 to 104 files. Irreversible deletion and data-protection duties justify more rigor than CRUD, but not all of this volume. **Next grade:** finish I-c, then consolidate deletion knowledge into the guide plus one state diagram, and retire plan prose that duplicates it.

### 9. Performance — NOT VERIFIED

No measurements. Source choices (page size 200, single-flight reads, 30 s throttle) are reasonable for household scale. KAN-111 remains the step.

### 10. Robustness and error recovery — 87, B+

KAN-197 bounds the stalled refresh with a send window and session-stall deadline (`lib/auth-timeout.ts:12-46`, `lib/password-recovery.ts:284-297`); M6 shows the window is tested. KAN-206 retries failed first loads. Deletion Unknown → Check again, clock-driven sign-in and Sign Out outcomes were verified on the phone [REC]. **Weakness:** KAN-270 loses in-flight state on a font change.

### 11. Build, CI/CD and operational readiness — 85, B

Exact-head CI 11/11 including Android and release-manifest [CI]. Deno 2.1.4 `deno check --no-lock` of the Edge entry points runs in CI (`.github/workflows/pantryflow-tests.yml:44-48`) [SRC]. **Weaknesses:** Android E2E is not a required check (KAN-108). No hosted backups (Q27-03). The release AAB with the deletion entry is not built (Task 19b, owner hold). Activation is on HOLD. Branch-protection settings NV here.

### 12. Quality of AI-assisted development — 86, B (see D)

## D. AI-assisted development scorecard

| Subcategory | Score | Grade | Evidence and uncertainty |
|---|---:|---|---|
| 12.1 Specification adherence / scope | 89 | B+ | Owner decisions recorded and respected (dry-run sends, activation HOLD, AAB hold); no unapproved features found. |
| 12.2 AI-generated code quality | 85 | B | Typed, testable Edge split; dense multi-statement lines; large screens. |
| 12.3 AI-generated test quality | 87 | B+ | 6/6 mutants detected; prose-pin volume. |
| 12.4 Verification / evidence integrity | 89 | B+ | Timestamped ledgers; refute passes found real errors; records state deviations (including this session's own date-parse and probe-anchor mistakes). |
| 12.5 Human oversight / governance | 88 | B+ | Per-action go for push, merge and Jira; merges pinned to the reviewed SHA. Independent review is still not enforced by protection (REC); this assessor is not independent. |
| 12.6 Security / operational guardrails | 88 | B+ | Credential-holding CLIs; a guard hook blocked a hanging `python -` call during this assessment; secrets never printed. |
| 12.7 Efficiency | 78 | C+ | 70 effort rows, mean rework 2.06 over the 67 rows with a count (max 16); I-b had 10 rework rounds. Review and documentation loops are heavy for the product size. Token/cost data NV. |

Equal-weight mean 604 / 7 = **86.3 → 86**. Process conclusions rest on the repository, ledgers and metrics CSV. Model and tool attribution beyond those records is NV.

## E. Findings register

**Status of the 2026-12-05 findings:**

| ID | Status now | Evidence |
|---|---|---|
| Q26-01 dependency risks | **Resolved** (high/critical gone); residual Q27-02 | audit RUN |
| Q26-02 deletion not implemented | **Implemented, not activated** → Q27-05 | SRC/REC |
| Q26-03 BreadJam concatenation | **Fixed** (#183, KAN-202) | M1 RUN |
| Q26-04 stall / initial-load retry | **Fixed** (KAN-197, KAN-206) | SRC, M6 RUN |
| Q26-05 timing-blind test, spy cleanup | **Fixed** (KAN-198) | M6 3/3 RUN, SRC |
| Q26-06 empty-table SQL test | **Fixed** (KAN-201) | test:db PASS populated RUN |
| Q26-07 excess grants | **Fixed** (00008, KAN-200) | catalog RUN |
| Q26-08 release/native acceptance | **Partly improved**: exact-head Android CI green; KAN-75/78/108 open | CI |
| Q26-09 no external validation | **Unchanged** → Q27-08 | Jira |
| Q26-10 status drift | **Improved** (KAN-196 now Fertig); size growth continues | Jira, SRC |

**New findings:**

| ID | Title | Severity | Evidence | Impact | Correction / regression | Jira | Blocks |
|---|---|---|---|---|---|---|---|
| Q27-01 | Edge function's Deno graph: transitive packages unpinned, advisory disposition still "open for I-c" after hosted deploy | Medium | `docs/security/tooling-advisories.md:21`; no `deno.lock`; deployed paused (Task 16 REC) | Unaudited server dependencies resolve at boot; risk grows on activation | Advisory lookup for supabase-js 2.119.0 / jose 6.2.16 and transitives; decide on a lock; record. Regression: pins test plus Deno check | none found (I-c item) | Activation; not beta |
| Q27-02 | Proposed tooling-advisory acceptance (glob/minimatch) ends 2026-12-12 | Low | register line 3, line 16 | Acceptance lapses without review | Re-review and renew or remediate | KAN-211 lineage | Further beta distribution until renewed |
| Q27-03 | Hosted project has no backups or PITR | Medium | spec `2026-11-19-account-deletion-spec.md:626` (R-4, Free plan); re-read "Still true" on 2026-12-07 (`docs/testing/2026-12-07-hosted-00007-00008.md:148`) | Data loss without restore path; restore ledger untestable on hosted | Plan decision (paid plan or export routine) plus restore rehearsal | KAN-67 | Public release |
| Q27-04 | Font-size change restarts the app, losing state | Medium | KAN-270; seen on the phone 2026-12-12 (Task 18 record) | Accessibility users lose open forms and flows | Add `fontScale` handling; regression: Maestro or device check with a scale change mid-form | KAN-270 | Public quality; not beta |
| Q27-05 | Deletion built but not activated | High (public milestone) | KAN-59 In Arbeit; owner HOLD; Tasks 19b–21 | Public lifecycle incomplete | Follow the plan with its gates; KAN-224 and `rls_auto_enable()` decisions first | KAN-59, KAN-224 | Public release |
| Q27-06 | Phone fault proxy cannot fault one function route | Low | KAN-271; Task 18 needed an uncommitted proxy variant for P4a–P6 | Device fault checks of deletion depend on a scratch tool | Add a route option to `scripts/phone-fault-proxy.cjs` | KAN-271 | None |
| Q27-07 | Governance and documentation overhead | Low | 2,629-line plan; ~45 prose pins; I-b rework 10 | Slower change, review fatigue | Consolidate after I-c; prefer structural pins | KAN-222 | None |
| Q27-08 | No external usability or physical accessibility validation (carried Q26-09) | Medium (evidence gap) | KAN-64/98/99 Backlog | Household value unproven | Small real-participant pilot | KAN-98/99/64 | Public claims |
| Q27-09 | Android E2E not required; protection settings NV | Low | KAN-108 Backlog; REC 2026-12-05 | Green merge without native run possible | Make Android required for app changes | KAN-108 | None |
| Q27-10 | Hosted-only `public.rls_auto_enable()` is SECURITY DEFINER and executable by PUBLIC/anon/authenticated | Low | `docs/testing/2026-12-07-hosted-00007-00008.md:310,627`; `docs/testing/hosted-baseline-adoption.md:47-48` (the `ensure_rls` event-trigger function; enables RLS on new tables) | No exploit shown; a definer routine reachable by client roles on hosted, outside the local test surface | Owner decision: revoke client EXECUTE or keep with a recorded reason | KAN-29 lineage | Activation decision list; not beta |

## F. Prioritized improvement plan

1. **Security / correctness now:** Q27-02 renewal (today); Q27-01 disposition before activation; KAN-224 and `rls_auto_enable()` decisions before activation.
2. **High-value usability:** KAN-270 font restart; KAN-207 email carry-over; KAN-209 tab bar; a small external pilot (KAN-98/99).
3. **Tests:** KAN-271 proxy option (Q27-06); Android required check (KAN-108).
4. **Maintainability:** split dense deletion lines; extract one shopping responsibility when it is next changed; one deletion state diagram.
5. **Defer:** performance tuning without KAN-111 data, iOS, premium, realtime/offline, generic HouseholdKit abstractions.
6. **Over-engineering to avoid:** more prose pins, further plan expansion for I-c, repeated AI persona runs as a stand-in for real users.

## G. Comparison with previous baselines

| Assessment | Overall | Comparability |
|---|---|---|
| Claude 2026-11-18 | 84.5, B | performance scored statically |
| Codex 2026-11-18 | 85.7, B | performance excluded |
| Claude 2026-11-30 | 85.0, B | performance excluded |
| Codex 2026-12-05 (`7e42161`) | 85.3, B | performance excluded |
| **This (`b74cd0c` / app `423f2b0`)** | **86.1, B** | performance excluded; assessor not independent |

**Improved:** every defect finding from 2026-12-05 is fixed and re-verified by a run or a mutant. Security +3 (grants, advisories). Tests +2 (deterministic sensitivity). Robustness +2. Deletion went from design to implementation. **Regressed / newly visible:** proportionality −3 (governance volume), the Deno graph gap after deploy, a font-change restart found on a device, and an expiring advisory acceptance. **Unchanged:** no human study, no performance baseline, iOS NV, Android not required, no backups. A 0.8-point rise is within assessor variance and is not a productivity metric.

## H. Final verdict

| Question / gate | Verdict |
|---|---|
| Technically well engineered? | **Yes, GO**: database-enforced integrity, strict deletion auth, sensitive tests. |
| Easy enough for an ordinary household user? | **CONDITIONAL GO**: short core loops; real users not yet observed; font-change restart. |
| Solves its problem without unnecessary effort? | **CONDITIONAL GO**: the explicit pantry→shopping loop works; manual stock upkeep remains by design. |
| Correctly implements approved specifications? | **CONDITIONAL GO**: core and deletion as specified; deletion acceptance open until activation. |
| Tests detect meaningful regressions? | **GO**: 6/6 targeted mutants detected, the timing class deterministically. |
| Architecture proportionate? | **GO for app code; CONDITIONAL for process**: governance overhead should shrink after I-c. |
| AI-assisted development positive? | **Positive**: fixes landed with evidence; efficiency and independence are the limits. |
| Ready for the next functional slice? | **CONDITIONAL GO**: after I-c close-out and a KAN-141/142 design. |
| External supervised Android beta? | **CONDITIONAL GO**: Q27-02 renewed, deletion entry off in release, section 7 for requests. |
| Android public production? | **NO-GO**: activation, backups, lifecycle/operations, external validation, sharing gate. |
| iOS public production? | **NO-GO / NOT VERIFIED**. |

**Supplementary:** the everyday value of the inventory-to-shopping loop is plausible and has become more robust since December 5; competitiveness and household adoption remain unmeasured. Feature completeness is good for the Slice 3 refinement scope, and incomplete only where the plan says so (activation). The integrity patterns (DB-owned uniqueness, scoped providers, ledgered irreversible operations) are a sound base for future HouseholdKit apps, without extracting a shared framework now.
