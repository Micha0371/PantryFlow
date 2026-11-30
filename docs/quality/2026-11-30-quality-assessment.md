# PantryFlow — Independent Product and Engineering Quality Assessment

> **Slice 3 assessment (independent).** An independent Opus agent assessed `main` `0e706d8` on 2026-11-30, with the same prompt as the two Slice 2 assessments of 2026-11-18 ([Claude Code](2026-11-18-quality-assessment-baseline.md), [Codex](2026-11-18-codex-quality-assessment.md)). The agent had a clean context and no part in the implementation. It worked read-only in a detached worktree. Committed unchanged apart from this note. The implementing session checked M-01, L-02 and L-04 against the source and confirmed them; its comparison with the 2026-11-18 reports is a separate document: [comparison](2026-11-30-quality-comparison-with-2026-11-18.md). M-01 and L-04 are fixed in #129; L-02 is fixed with this record.

**Assessed commit:** `main` `0e706d82d68533c7d74c0136cf1d9c8c5f3ac9bf` (merge of PR #128), tree `5e27b97`, in a clean detached worktree at `C:\pf13`. Working-tree status at start and end: clean apart from the ignored `tools/jira/config.local.json`.
**Date:** 2026-11-30. **Assessor:** independent, read-only. I did not build any of the assessed work.
**Functional slice:** Slice 3 (KAN-40: usability, refinement, hardening and beta readiness), not yet accepted. The latest accepted baseline is Slice 2 (tag `pantryflow/slice-2-baseline` → `ec0dbdd`, 2026-11-18).
**Milestone under assessment:** pre-beta. The supervised, invited Android beta gate (BETA-01, KAN-106, checklist B1–B13) is still **NO-GO** in the project's own records.

Evidence labels used throughout:
- **[RUN]:** I executed it myself at this commit.
- **[CI]:** GitHub Actions or API evidence that I retrieved myself.
- **[REC]:** previously recorded verification in repository documents. I did not re-execute it.
- **[SRC]:** static inspection of source.
- **[INF]:** reasoned inference, not demonstrated.
- **[NV]:** NOT VERIFIED.

---

## A. Executive summary

| Item | Result |
|---|---|
| **Overall score** | **85.0 / 100 — B** (11 of 12 categories graded, 96 % of the weight; performance NOT VERIFIED and excluded, then renormalized) |
| **Completeness** | 11/12 categories graded. All 7 AI subcategories graded. No local database, integration or Maestro runs: free RAM was about 2 GB, below the 3 GB threshold. Those layers rest on CI runs that I retrieved and inspected [CI], not on local execution. |
| **Confidence** | **Medium.** High for categories 2, 4, 5 and 7: source read in full, the fast suite run, and 18 mutation experiments. Low–medium for 1, 6 and 11: no device, no external users, no iOS. |
| **Development readiness** | **GO.** Main is protected. The required checks are green on the assessed tree. The fast gate passed locally. |
| **Supervised Android beta** | **NO-GO at this commit; CONDITIONAL GO once critical-path steps 8–12 are evidenced.** Those steps are: the release-candidate build, the B11 record on it, the hosted smoke test with sign-up confirmation and the B3 re-registration rehearsal, and crash-reporting verification on the RC. I found no code-level blocker. I recommend fixing finding M-01 before testers register. |
| **Android public production** | **NO-GO.** No password recovery (KAN-42) and no in-app or self-service deletion (KAN-43). No external usability validation (KAN-98/99). The owner gate requires Slice 4 sharing for 1.0. Play's closed test (12 testers, 14 days) has not been run. |
| **iOS production** | **NO-GO.** The app has never been built or run on iOS (KAN-47, KAN-68–70 Backlog). Its iOS bundle id (`com.pantryflow.app`) is inconsistent with Android's (`com.householdkit.pantryflow`). |

**Five strengths**
1. **The database is authoritative and well defended.** Normalized per-household uniqueness, column-level grants, immutable creator fields, a composite same-household FK, server-set timestamps and RLS on every table. Mutation-proven: 6 of 6 schema and privacy mutants were killed [RUN].
2. **Async state handling is careful.** Generation counters, scope guards, per-item locks, compare-and-set status writes, and "unconfirmed write" semantics that never report an unknown outcome as a failure or retry it into a duplicate.
3. **The regression suite is meaningful.** 751 Node tests, 19 Jest tests, 88 pgTAP assertions, 9 API integration suites and 8 Maestro flows. 16 of 18 mutants were killed [RUN]. The suite has randomized order, independence and empty-run guards, and an RLS-mutation detector runs in CI.
4. **Everyday flows got shorter since the Slice 2 baseline.** Inline status change takes 2 taps plus the prompt (was 4 taps). The pantry has search. Add Item saves on Return and keeps the form open for the next item. English and German are complete. Accessibility labels, live regions and TalkBack were checked on a phone [REC].
5. **Privacy-conscious operations.** Sentry is limited to errors, with client-side scrubbing that has tests, EU storage, no PII, and a separate verification build. Legal pages are live in EN/DE [RUN: HTTP 200]. The release manifest is inspected in CI, a signed-AAB pipeline exists, and a version-code ledger is kept.

**Five weaknesses**
1. **Account lifecycle gaps for real users.** There is no "forgot password". The interim path is support-assisted delete-and-re-register, which loses the pantry. Deletion is by e-mail only.
2. **Lists never refresh.** There is no pull-to-refresh and no re-read on focus or foreground (M-02). Changes from another device stay invisible until restart. This is a precondition gap for Slice 4 sharing.
3. **Shopping-list hygiene.** Completed items accumulate forever, with no "clear completed". Removing one takes 3 taps (M-03). Checking off an item never updates the pantry, by spec, so every shopping trip means double bookkeeping.
4. **A misleading registration error is pinned by a test.** A malformed e-mail at sign-up is reported as "This password can't be used" (M-01).
5. **Process overhead is disproportionate.** About 20,400 lines of Markdown across 469 doc files sit against about 5,200 lines of app code. There were 573 commits in 22 days, and 37 of the last 100 PRs carry a `docs:` prefix. Gate documents already drift (L-02).

**Release blockers**
- **Beta:** gate evidence is incomplete (H-03). This is procedural, not a code defect.
- **Production:** H-01 (password recovery), M-05 (self-service deletion), M-06 (usability validation), and the owner's Slice 4 sharing gate.
- **iOS:** H-02.
- **No Critical finding.** I demonstrated no authorization bypass, data exposure, credential disclosure or data-corruption defect.

---

## B. Weighted scorecard

| # | Category | Weight | Score | Grade | Confidence | Main justification |
|---|---|---:|---:|---|---|---|
| 1 | Usability and user experience | 15 % | 79 | C+ | Low–Med | Core loops are now short: status in 2 taps, check-off in 1, search, save-and-next. Against that: no password recovery, no refresh, completed items pile up, no sort or filter, no undo, double bookkeeping after shopping, a misleading registration error, and no external user evidence. |
| 2 | Functional correctness and spec compliance | 15 % | 87 | B+ | High | Every stated invariant is enforced in the database and traced to failing-capable tests. Deviations (D2 retention, sharing and premium deferral) are documented and approved. Defects: M-01, plus spec gaps on refresh and profile name. |
| 3 | Architecture and separation of concerns | 10 % | 87 | B+ | Med–High | Clear layering: pure `lib/*-data.ts`, a shared `household-list` read side, and a thin client over Supabase with the DB as authority. Write-guard boilerplate is duplicated across providers, and edit (whole row) and status (CAS) follow different concurrency contracts. |
| 4 | Code quality and maintainability | 10 % | 86 | B | High | Strict TS, 6 type escapes, largest file 272 lines, consistent error-code contracts. No linter, so react-hooks rules are unchecked. Dense ticket-ID comments. Legacy Emergent scaffolding remains in the repository. |
| 5 | Meaningfulness and effectiveness of tests | 10 % | 87 | B+ | High | 16 of 18 mutants killed with relevant, well-named failures. Weaknesses: one test pins incorrect behavior (M-01), two guards are untested (M02, M18), a regression can hang a file instead of failing (M14), Node screen tests rely on heavy hand-built module stubs, and some config tests are text greps. |
| 6 | Behavioral test coverage | 8 % | 86 | B | Medium | Five layers, appropriately distributed. Android E2E runs in CI when risk-relevant and weekly. Phone checks are recorded. No iOS, no automated accessibility beyond unit level, no real-network handover, and Android E2E is not a required check. |
| 7 | Security, privacy and data integrity | 10 % | 87 | B+ | Medium–High | RLS, grants and constraints are strong and mutation-proven. No secrets in the app. Sentry scrubbing is tested. Open: KAN-133 trigger EXECUTE, KAN-117 plain AsyncStorage session, manual deletion and recovery, accepted retention residuals, 24 moderate tooling advisories (build-time). |
| 8 | Engineering proportionality | 5 % | 78 | C+ | Medium | Application layers are proportionate. Process, documentation and gate machinery are not: docs outweigh code 4:1. At the same time some cheap, high-value features are missing (refresh, clear completed, lint). |
| 9 | Performance and resource efficiency | 4 % | NV | NOT VERIFIED | — | No measurement exists (KAN-111 Backlog). The static design is reasonable at household scale (see C.9). Not scored. |
| 10 | Robustness and error recovery | 5 % | 89 | B+ | Med–High | Timeouts, unconfirmed-write handling, stale-response guards, missing-record recovery and double-tap locks are each pinned by tests and phone checks [REC]. Residuals: hung token refresh and sign-out (M-04, L-12, [INF]), and no manual refresh. |
| 11 | Build, CI/CD and operational readiness | 4 % | 84 | B | Medium | Protected main with required fast, database and Sonar checks. Pinned actions, CodeQL, release-manifest inspection, signed-AAB script, ledger. Android E2E not required. No iOS pipeline, no RC yet, no backups on the Free plan, single-operator support. |
| 12 | Quality of AI-assisted development | 4 % | 85 | B | Medium | Strong scope discipline, guardrails and traceability. Weaker efficiency (12.7 = 72) and evidence drift in gate documents. Details in section D. |
| | **Weighted overall** | **96 % graded** | **85.0** | **B** | **Medium** | Σ(w·s) = 8159, divided by 96 = 84.99 |

**Recalculation note.** Performance (4 %) is excluded, not scored zero and not assumed good. If it were included at a static-inspection score of 80 (B−), the overall would be (8159 + 320) / 100 = 84.8 (B). The letter grade does not depend on this choice.

---

## C. Detailed assessment per category

### C.1 Usability and user experience — 79 (C+)

**Evidence basis.** Code inspection of all screens [SRC]; Maestro journeys and phone-session records [REC]. No external user evidence exists: KAN-98/99, the usability study, is in the Backlog. I did not run the app on a device.

**Interaction counts** (taps exclude typing; derived from source and the Maestro flows):

| # | Workflow | Taps | Path and notes |
|---|---|---|---|
| 1 | Register and begin | ≈ 7–8 plus an e-mail round trip | "Create one", focus 3 fields, Create Account, switch to mail, open mail, tap link. PKCE binds the link to the same device (`lib/email-confirmation.ts:19-27`). The PRD's 60-second target (Flow 1) is unmeasured and probably missed. The name field is mandatory, but the name is never shown or used afterwards (L-11). |
| 2 | Create an initial inventory | First item 2–4; each next item 1 (Return) plus optional chips | `app/add-item.tsx:129` saves on Return and keeps category and location for the next entry. 20 items take about 20–60 taps. There is no bulk or barcode entry (KAN-95 is a discovery item). |
| 3 | Mark an item running low | 2 | Status control, then "Low" (`app/(tabs)/index.tsx:170-196`). The baseline needed 3 or more. |
| 4 | Add the needed item to the shopping list | +1 via the prompt, so 3 for the whole sequence | Manual add: Shopping tab, field, Add or Return. The prompt also appears when the item is already on the list, and the user then gets a failure notice (L-03). |
| 5 | Complete an item while shopping | 1 | Circle tap; the item moves to "Completed". |
| 6 | Correct an accidental action | 1 / 2 / 3 / ∞ | Reopen a completed item: 1. Revert a status: 2. Remove an accidental shopping add: 3 (row, Remove, confirm). An accidental pantry delete cannot be undone (confirmation only), so the item must be re-created. |
| 7 | Edit or remove an existing item | Rename: 2 plus typing; delete: 3 | Row, Save; or row, Delete, confirm. |
| 8 | Recover from an unsuccessful operation | 1 | "Try again" on load errors. Unknown write outcomes re-read automatically and say "check the list". There is no manual refresh (M-02). |

**Strengths [SRC]**
- Calm three-tab structure as specified (PRD §7).
- Distinct, translated error messages that name the item. Duplicate prevention is explained in plain language.
- Destructive actions need confirmation. Locks stop double taps (KAN-33/38).
- Accessibility work goes beyond typical MVPs: role and state on the status pills, a live region on errors, field names, 48 dp targets, scrolling Settings for large text (PR #127). TalkBack was checked by the owner [REC].
- German is complete, with a parity test; language follows the phone at first start.

**Weaknesses**
- **No "forgot password".** `app/(auth)/login.tsx` has no recovery link. A beta user who forgets the password must ask support to delete the account and then re-register, losing the inventory (H-01).
- **No way to refresh lists (M-02).**
- **Completed shopping items accumulate without bulk clear (M-03).** A weekly shopper accumulates dozens of rows per month, each needing 3 taps to remove.
- **Sorting and category, location or status filters are absent** (UX-03, KAN-93, pending evaluation). On a 100-item pantry, finding the "low" items means scrolling or typing a name.
- **Double bookkeeping after shopping.** The PRD §10 deliberately keeps a check-off from changing the pantry. It is predictable, but every restock needs a second status edit per item. The pantry list does not show which items are already on the shopping list.
- **M-01:** an e-mail typo at sign-up is reported as a password problem.
- **Shopping-remove copy** says "for everyone in your household", but there is no sharing (L-04).
- **No signed-in identity in Settings.** The user cannot see which account is active.

**Recommendations, by value.** Pull-to-refresh plus a re-read on foreground. "Clear completed". Fix M-01. A "low/out" filter or sort. An "on list" indicator on pantry rows and suppressing the prompt when the item is already open on the list. Password recovery (KAN-42). Run the planned usability study before a broad beta.

**What prevents B−/B.** External usability evidence; recovery; refresh; shopping-list hygiene.

### C.2 Functional correctness and specification compliance — 87 (B+)

**Evidence.**
- [RUN]: fast suite green, and mutants M01, M03, M04 and M07–M09 killed.
- [CI]: the `database` job (pgTAP, API integration, RLS mutations) passed on PR #128's head `70d8531`, whose tree is identical to the assessed commit's.
- [SRC]: all migrations, data modules and providers.

**Invariant checks**

| Invariant | Enforcement | Verification | Verdict |
|---|---|---|---|
| Pantry names unique per household after normalization (Unicode edge trim + `lower`) | `00003`: `pantry_trim_item_name`, normalizing trigger, `CHECK`, unique index `(household_id, lower(trim(name)))` | `slice_1_1.test.sql`; `database.test.cjs` (incl. overlapping insert/rename); M07 (drop index) → 3 relevant failures [RUN] | **Holds** |
| Duplicate add and duplicate rename rejected; self-edit without identity change allowed | Same index; `assertUniqueItemName(..., excludeId)` client pre-check | pgTAP "self edit succeeds", "duplicate rename blocked"; M04 killed | **Holds** |
| Distinct households independent | Index keyed by household; RLS household predicates | pgTAP "different household may use same name"; `write_isolation.test.sql`; `npm run test:rls-mutations` in CI | **Holds** |
| Category, location and status don't affect uniqueness | Index key excludes them | pgTAP "other fields do not affect uniqueness" | **Holds** |
| Shopping-list rules D1–D4 | Partial unique index on open names; server completion trigger; composite FK `ON DELETE SET NULL (pantry_item_id)` | `shopping.test.sql` (43), SHOP-DB-03 concurrency through real PostgREST [CI] | **Holds** |
| No silent merge, rename or delete | 00003 aborts on legacy duplicates (`RAISE EXCEPTION 23505`) | `database.test.cjs` "00003 aborts on legacy duplicate names…" | **Holds** |
| Pantry–shopping sync per PRD §10 | Shopping writes never touch pantry rows; prompt only on a change to low or out | `pantry-shopping.integration.ts`, `shopping-prompt.test.cjs`; M14 killed | **Holds** |
| Status change never overwrites a concurrent rename | CAS `.eq('status', prev)` with one re-read retry (`lib/pantry-data.ts:66-107`) | `pantry-status.test.cjs`; M01 killed | **Holds, status path only.** The edit form writes the whole row (L-05). |

**Client and DB normalization parity.** The JS `trim()` whitespace set matches the SQL `btrim` set in `00003` code point for code point. `toLowerCase` and PostgreSQL `lower()` can differ on rare letters such as `İ` and the final sigma. The database stays authoritative, so the only possible effect is a later error message, never a duplicate [SRC/INF].

**Traceability matrix** (requirement → implementation → verification → status / classification):

| Requirement (source) | Implementation | Verification | Status |
|---|---|---|---|
| Flow 1 registration → household auto-created (PRD §8) | `register.tsx`, `lib/auth.tsx`, `auth/callback.tsx`; triggers `handle_new_user`/`handle_new_profile` | `email-confirmation.integration.ts`, Maestro `confirmation-*.yaml`, pgTAP | Implemented; 60 s target unmeasured; M-01 (implementation + spec defect) |
| Flow 2 quick add (≤ 3 taps) | `add-item.tsx` | `add-item-entry.test.cjs`, `slice-3-entry.yaml` | Implemented (meets target) |
| Flow 3 mark low → prompt (2–3 taps) | `(tabs)/index.tsx`, `StatusSelector`, `useShoppingPrompt` | `pantry-list-status`, `shopping-prompt`, `slice-3-status.yaml` | Implemented (3 taps) |
| Flow 5 check-off "removes from list" | `completeItem`; retained under D2 | `shopping.test.sql`, SHOP-DB-04 | **Intentional documented deviation** (Slice 2 D2) |
| Flow 6 / §11 sharing | — | — | Deferred to Slice 4 (Amendment 1); not penalized |
| §12 premium, 75-item limit | Not implemented; `is_premium` protected by a column grant | pgTAP "premium escalation blocked"; M09 killed | Superseded (Amendment 1); KAN-65 disposition open |
| Search (Amendment 1, UX-02) | `lib/pantry-search.ts`, `SearchField` | `pantry-search*.test.cjs`, `slice-3-search.yaml` | Implemented |
| Category and location filters, sorting (§2, Amendment 1) | — | — | Pending UX-03 (KAN-93); approved deferral |
| "Poll-on-refresh sufficient" (§3), pull-to-refresh (PRD checklist) | **No refresh mechanism** | — | **Specification gap**, untracked (M-02) |
| User profile: name and language (§2) | Language only; name stored, never shown or editable | `profile-language.integration.ts` | Partial; **spec ambiguity** (not clearly in approved Slice 3 scope) |
| EN + DE complete (Amendment 1, B7) | `lib/i18n/*`, `LanguageSync` | `i18n-catalogue`, `i18n-encoding`, LANG-PHONE-01, KAN-62 [REC] | Implemented, Android |
| Password policy ≥ 15 (KAN-81/82) | `password-policy.ts`, `config.toml`, hosted read-back [REC] | `password-policy.integration.ts` P01–P05 [CI]; M15 killed | Implemented for sign-up |
| Password recovery (KAN-42) | — | — | **Missing**, gated; interim runbook |
| Account deletion (KAN-43, S3 §6) | Web page plus manual runbook; populated-account hosted rehearsal PASS [REC] | — | **Missing in app**; interim path |
| Crash reporting, errors only (S3 §3) | `crash-reporting.ts`, `crash-scrub.ts` | `crash-reporting.test.cjs`; M10, M11 and M16 killed; phone verification [REC] | Implemented; RC verification pending |
| Hung requests (KAN-127, B13) | `auth-timeout.ts`, `write-outcome.ts` | `data-timeout.test.cjs`, DATA-TO-PHONE [REC]; M05, M06 killed | Implemented; refresh path not covered (M-04, [INF]) |
| Externally deleted records (KAN-115, B12) | `dropIfMissing`, `PANTRY_MISSING` | `pantry-state.test.cjs` CR-01 cases | Implemented |
| In-app privacy and deletion links (Play) | `LegalLinks.tsx`, `lib/legal-links.ts` | `legal-links.test.cjs`; pages HTTP 200 [RUN] | Implemented |

**Unapproved scope expansion:** none found. Crash reporting, legal links and version-code tooling each trace to recorded owner decisions.

**What prevents A−.** M-01; the refresh gap; recovery and deletion still interim; Slice 3 acceptance (KAN-49/76) not recorded.

### C.3 Architecture and separation of concerns — 87 (B+)

**Strengths [SRC]**
- **Pure rules in `lib/`.** Validation, parsing, error-key mapping, pagination, CAS and scrubbing live in `lib/pantry-data.ts`, `lib/shopping-data.ts`, `lib/pagination.ts` and `lib/write-outcome.ts`.
- **State in providers.** `hooks/usePantryItems.tsx`, `hooks/useShoppingItems.tsx`, and a shared read side in `hooks/household-list.ts`. A single household lookup is shared through `hooks/household-scope.tsx`. Providers are keyed by user id (`usePantryItems.tsx:156-159`), which structurally prevents cross-user state carry-over.
- **Screens orchestrate.** The D3 prompt orchestration moved out of the Edit screen into `useShoppingPrompt`, addressing a baseline criticism.
- **The database owns the invariants.** There is no custom backend, consistent with the PRD; the planned deletion Edge Function stays narrowly scoped.

**Weaknesses**
- **Duplicated write-guard scaffolding.** `beginMutation`, `rereadIfUnloaded`, `dropIfMissing`, `outcomeOf` and `beginItemMutation` appear in both providers (`usePantryItems.tsx:34-63`, `useShoppingItems.tsx:22-49`) with subtle differences. Only the pantry version re-reads while an unconfirmed status exists. Not a defect, but a change-risk.
- **Two concurrency contracts for one row.** The status path uses CAS; the edit form overwrites the whole row with last-writer-wins. This is documented as DI-2 in `RELEASE-ASSURANCE.md:60` (L-05).
- **Non-memoized context values.** Context values from `usePantryState` and `useShoppingState` are new objects on every render, so all consumers re-render on any provider change. Harmless at this scale.
- **The read side has no refresh entry point for screens** (M-02). `fetchItems` is exposed but only called internally.

**Not over-built.** There is no repository, service or DI layer, no global state library and no generic CRUD framework. The complexity in `household-list.ts` (generations, scope refs) answers demonstrated races (KAN-32, KAN-85, CR-01).

### C.4 Code quality and maintainability — 86 (B)

**Evidence.**
- `tsc --noEmit` clean [RUN]; `strict: true`.
- 6 type escapes across `app`/`components`/`hooks`/`lib` (`as unknown as` and similar). There is no `any` and no `@ts-ignore`.
- About 5,200 lines in 72 files; the largest is `app/edit-item/[id].tsx` at 272 lines.
- SonarCloud check green on the commit [CI].

**Strengths**
- Small cohesive modules.
- Explicit error-code contracts: `PF_WRITE_UNCONFIRMED`, `PF_PANTRY_MISSING`, `PF_PANTRY_STATUS_CONFLICT`.
- Translation keys are type-checked (`TranslationKey`).
- Comments explain *why*, for example `lib/auth-timeout.ts:1-10` and `lib/pantry-data.ts:63-65`.

**Weaknesses**
- **No linter.** No ESLint and no `eslint-plugin-react-hooks` in the repo or CI (L-09). The hooks deliberately use partial dependency arrays (`household-list.ts:53` uses `user?.id` while the closure uses `user`), and nothing mechanically checks them.
- **Ticket IDs in source comments** (38 occurrences). They help traceability but age poorly.
- **Very dense comment and process prose** in places (`lib/auth.tsx:79-81`).
- **Legacy clutter (L-10).** Unused Emergent `frontend/` and `backend/` (65 files), `test_result.md` containing instructions to other AI agents, `tests/__init__.py`, `memory/PRD.md` (KAN-112 Backlog).
- **Duplication between providers** (see C.3).

### C.5 Meaningfulness and effectiveness of tests — 87 (B+)

**Executed [RUN]** on Node v26.10.0, in `C:\pf13\pantry-flow`:
- `test:independence`: 124 files, 0 findings.
- `typecheck`: 0 errors.
- `test:legacy -- --test-concurrency=2`: 751 tests, 751 pass, 0 fail, 0 cancelled (seed 3908467120).
- `test:components`: 4 suites, 19 tests pass (seed −1522690328).
- `test:safety`: 1 test passes.

**Mutation experiments [RUN].** Each mutant was applied to a throwaway copy (`git archive` of HEAD) and the whole Node suite (`tests/*.test.cjs`) was run against it. The copy lacks `.github/`, so one config-text test failed in every run, including the baseline. It is subtracted below.

| ID | Mutation (file) | Relevant failures | Result |
|---|---|---|---|
| M01 | Drop the CAS `.eq('status', prev)` (`lib/pantry-data.ts`) | 2 | Killed |
| M02 | Remove the household filter `items.filter(it => it.household_id === householdId)` (`hooks/household-list.ts:63`) | 0 | **Survived** (L-01) |
| M03 | Accept a short page instead of throwing (`lib/pagination.ts`) | 3 | Killed |
| M04 | Remove the client duplicate pre-check on add (`hooks/usePantryItems.tsx`) | 1 | Killed |
| M05 | `isUncodedFailure` always false (`lib/write-outcome.ts`) | 12 | Killed |
| M06 | Do not rename a timeout abort to `AbortError` (`lib/auth-timeout.ts`) | 2 | Killed |
| M07 | Drop the per-household unique name index (`00003`) | 3 | Killed |
| M08 | Drop `created_by = auth.uid()` from the item insert policy (`00002`) | 1 | Killed |
| M09 | Grant `UPDATE (is_premium)` on profiles (`00002`) | 1 | Killed |
| M10 | Stop masking e-mails in crash text (`lib/crash-scrub.ts`) | 2 | Killed |
| M11 | Keep `event.user` in crash events (`lib/crash-scrub.ts`) | 1 | Killed |
| M12 | Ignore a `getSession()` error before the code exchange (KAN-124, `lib/email-confirmation.ts`) | 1 | Killed |
| M13 | Treat a zero-row shopping delete as success (`lib/shopping-data.ts`) | 1 | Killed |
| M14 | Offer the shopping prompt on any status (`hooks/useShoppingPrompt.ts`) | 1 assertion ("offers only for the four D3 transitions"), plus **`tests/edit-item-prompt.test.cjs` hung** for more than 4 min until I stopped it | Killed, but one file hangs instead of failing (no per-test timeout; KAN-107 TEST-01 Backlog) |
| M15 | Password minimum 15 → 8 (`lib/password-policy.ts`) | 10 | Killed |
| M16 | `sendDefaultPii: true` (`lib/crash-reporting.ts`) | 1 | Killed |
| M17 | Accept a superseded list read: drop `request === generation.current` on success (`hooks/household-list.ts:45`) | 9 | Killed |
| M18 | Ignore a returned `getSession()` error at session restore (`lib/auth.tsx:38`) | 0 | **Survived** (L-14) |

**Tally:** 16 of 18 killed. The failures name the behavior they protect, for example "a getSession() error stops the callback before any code exchange" and "creator spoofing, null attribution and cross-household insertion are rejected". That is the strongest signal of test quality here. The fixed defects I sampled have regression tests that fail when the fix is removed: KAN-124 (M12), CR-01 (M13), KAN-127 (M05, M06).

**Problems found**
- **A test preserves incorrect behavior.** `tests/auth-error.test.cjs:93` asserts that `validation_failed` with the message *"Unable to validate email address: invalid format"* maps to `err_password_unusable`, so the screen tells the user the password is the problem (M-01). The spec rule (password spec §2.6, line 218) was written for password-only reset and update flows. It was applied to sign-up, where the e-mail is validated too.
- **The session-restore error branch has no test** (M18). `tests/auth.test.cjs:29-40` covers only a *rejected* `getSession()`. It does not cover the documented supabase-js shape `{ data: { session: null }, error }`. Without the guard, a failed restore would silently show the sign-in screen instead of "Could not restore your session" with Try again. This is the AuthProvider sibling of the KAN-124 callback check.
- **The household-visibility guard has no test** (M02). The provider-contract test ("a user or household change clears state", `tests/list-provider-contract.cjs:9-29`) passes through the effect that empties `items`, not through the synchronous filter the comment describes. It is redundant defense-in-depth today because there is one household per user. It becomes relevant in Slice 4.
- **A regression can hang a test file instead of failing it** (M14). Node tests have no per-test timeout. Under M14, `tests/edit-item-prompt.test.cjs` waits indefinitely for a dialog answer. In CI this would surface only through the 15-minute job timeout, with no diagnostic. The Slice 2 baseline already reported a hanging mutant, and KAN-107 (TEST-01) is still in the Backlog (L-13).
- **Heavy hand-built module stubbing in Node screen tests** (`tests/screens.test.cjs:7-45`). React Native primitives are strings, and many collaborators are replaced. Tests call `renderItem` and props such as `onCtaPress` directly. They are tied to the import graph and prop names. Real rendering and gestures come from 19 Jest/RNTL tests and Maestro.
- **Some tests assert on configuration text.** For example, `tests/release-config.test.cjs:189-200` greps the workflow YAML. That is useful as a guard but is not behavior.
- **Behavior pinned on device.** The Maestro step "Add → 'already on your shopping list' notice" (`.maestro/slice-3-status.yaml` step 1) pins a debatable UX choice (L-03). It is spec-consistent, not a defect.

**What prevents A−.** Fix and re-pin M-01. Test the household filter or remove it (L-01). Test the session-restore error branch (L-14). Add a per-test timeout (L-13). Reduce stub coupling in screen tests: move a few to RNTL with a real provider and a fake Supabase.

### C.6 Behavioral test coverage — 86 (B)

| Layer | Volume | Runs where | Notes |
|---|---|---|---|
| Node unit, provider and screen | 751 tests in 77 `*.test.cjs` files | Required `fast` job; [RUN] locally | Providers, data modules, screens with stubs |
| Jest/RNTL | 19 tests in 4 suites | `fast` | Keyboard and category taps, row, shopping add, status selector |
| pgTAP | 88 assertions in 4 files | Required `database` job [CI] | RLS, grants, constraints, write isolation |
| API integration (real local Auth/PostgREST) | 9 suites, about 41 tests | Required `database` job [CI] | Concurrency, sign-up confirmation, password policy, write isolation |
| RLS mutation detector | 7 policy mutants | `database` job | Closes the "five permissive policy regressions survive" gap from the release-assurance review [REC] |
| Maestro (Android emulator, release-mode test APK) | 8 flows | `android` job: risk-based plus weekly; **not required** | Last passed on PR #127's head `640c7b5` [CI] |
| Physical phone (POCO X6, Android 16) | Recorded sessions | Manual [REC] | TalkBack, language, layout, timeouts, crash reporting, legal links |
| iOS | **None** | — | KAN-68/69 Backlog |

**Coverage by area**
- **Well covered:** auth, registration and confirmation, session restore (unit plus Maestro cold restart), pantry and shopping CRUD, duplicate prevention including concurrency, loading, empty and error states, retry, household isolation, direct API access, DB constraints, localization completeness.
- **Partial:** accessibility (unit contracts plus owner TalkBack; no automated a11y scan; no VoiceOver); restarts and background (LIFE-01; long-duration expiry deferred); network (proxy-injected faults; no real handover).
- **Untested:** the hung token-refresh path (M-04); multi-device staleness (M-02); populated hosted migration (KAN-67); iOS.

The layer distribution is sensible: invariants at the DB and API layers, races at the provider layer, journeys on a device. Code coverage is not measured, and correctly not used as a proxy.

### C.7 Security, privacy and data integrity — 87 (B+)

**Confirmed controls [SRC + RUN/CI]**
- RLS is enabled on every table.
- Writes to `pantry_households` and `pantry_household_members` have no policies, so a client cannot join, create or alter a household.
- Column grants: items `INSERT(household_id,name,status,category,location,created_by)` and `UPDATE(name,status,category,location)`; profiles `UPDATE(name,language)`. As a result `is_premium`, `id`, `created_at` and `updated_at` cannot be written by clients (M09 killed).
- Creator spoofing is blocked (M08 killed).
- A cross-household shopping link is impossible: composite FK `(household_id, pantry_item_id)`.
- Server-set timestamps.
- `search_path=''` on functions.
- No service-role material in the app. Bundle checks refuse `sb_secret_` keys (`tests/build-release.test.cjs`). Only fake fixture values occur in tests [RUN: `git grep`].
- PKCE confirmation bound to the device; fail-closed on `getSession()` errors (M12 killed).
- Password minimum of 15 enforced by local and hosted Auth [REC/CI].
- Android `allowBackup=false` plus a backup-exclusion plugin.
- The local harness refuses hosted targets (`test:safety` [RUN]).
- Sentry: errors only, `sendDefaultPii:false`, breadcrumbs allow-listed, e-mails, JWTs, keys, DB key values and URL queries scrubbed (`lib/crash-scrub.ts`; M10/M11 killed).
- Hosted drift check SEC-02 matched migrations 00001–00004 [REC].

**Open items (none demonstrated exploitable)**
- **L-08: trigger EXECUTE (KAN-133).** The `SECURITY DEFINER` trigger functions keep the default `EXECUTE` for `PUBLIC`. They return `trigger`, so PostgREST doesn't expose them and PostgreSQL refuses direct calls. Theoretical.
- **L-07: plain session storage (KAN-117).** The session is stored in plain AsyncStorage. It is excluded from backup, and on an unrooted Android device app storage is sandboxed. Theoretical.
- **Lifecycle.** No self-service deletion or recovery. Deletion is manual, with a rehearsed runbook [REC]. Flow-state rows and support e-mails are retained, accepted by the owner (B4).
- **Dependencies.** 24 moderate advisories (glob, minimatch), build and test tooling only, accepted by the owner (`docs/security/tooling-advisories.md` §Scheduled review 2026-12-01) [REC]. I did not re-run `npm audit`.
- **No backups on the Supabase Free plan** [REC]. Fine for deletion semantics, but there is no disaster recovery for user data.
- **Stale client state across households.** Prevented by keyed providers and scope guards. The extra synchronous filter is untested (L-01).

**No release-blocking security defect was found.** I could not run pgTAP or API suites locally; I rely on the required `database` job passing on the identical tree [CI].

### C.8 Engineering proportionality — 78 (C+)

- **Proportionate.** The application architecture fits the job: thin client, DB invariants, two providers, no framework. Dependencies are lean (one runtime addition per approved need: `expo-localization`, `@sentry/react-native`). The HouseholdKit future is not used to justify abstractions now.
- **Over-engineered process.**
  - About 20,400 lines of Markdown in 469 doc files, against about 5,200 lines of app code, 14,700 lines of tests and 3,600 lines of scripts.
  - 573 commits in 22 days.
  - Multiple gate frameworks: B1–B13, critical path steps 1–12, gate classes, release-assurance kits with frozen evidence directories excluded from Sonar.
  - Multi-round feasibility documents for features not yet built (password recovery and deletion specs at v0.7 with formal "OD-A11" dispositions).
  
  This raises cost and creates drift (L-02; a "pull to refresh" workaround is cited in planning text though no pull-to-refresh exists).
- **Under-engineered in cheap places.** No refresh, no clear-completed, no linter. These are small, high-value items, while effort went into documentation.

### C.9 Performance and resource efficiency — NOT VERIFIED

There are no measurements: no startup time, render profile, memory, battery or APK/AAB size for the release build (KAN-111 Backlog). Static observations [SRC]:
- Full household fetch with `count: 'exact'` in pages of 200 on each provider mount.
- Local filtering for search.
- `FlatList`/`SectionList`.
- No polling and no realtime, so network use is minimal.
- Completed shopping rows grow without bound and are always loaded (M-03).
- Non-memoized provider values.
- RLS `auth.uid()` evaluated per row (KAN-134).

All of this is likely fine at household scale. Not scored.

### C.10 Robustness and error recovery — 89 (B+)

**Strengths [SRC + RUN + REC]**
- Data requests end after 20 s and auth-form requests after 15 s. Timed-out reads become `AbortError`, so postgrest-js does not retry them four times (M06 killed; phone check showed reads end at about 20 s [REC]).
- Uncoded write failures become "unconfirmed": the cache is kept, a re-read is forced, and no duplicate is added silently. The database uniqueness constraints make a retry safe.
- Stale-read and household-change guards (M17 killed). Missing-record recovery (KAN-115). Focus-generation guards on navigation callbacks. Prompt invalidation on blur.

**Residuals**
- **M-04 [INF].** Token refresh is deliberately excluded from timeouts (`lib/auth-timeout.ts:8-10`), and PostgREST calls first await the session. With an expired access token and a connection that opens but never answers, reads may wait without bound, and so may the startup `getSession()` behind `AuthGate`. That would be an indefinite spinner. Not demonstrated.
- **L-12.** Sign-out is also excluded, so on a hung connection the Sign Out button can spin indefinitely.
- **M-02.** No user-triggered refresh: after a missed update, restart is the only remedy.
- **L-06.** Offset pagination with an exact count can fail spuriously, or briefly duplicate rows, under concurrent writes while paging inventories over 200 rows [INF].

### C.11 Build, CI/CD and operational readiness — 84 (B)

**Evidence [CI]**
- `main` is protected. Required checks: `fast`, `database`, `SonarCloud Code Analysis`.
- The push run for `0e706d8` (`46347838522`) was **pending** during the assessment (queued behind the run for `9421f36`).
- PR #128's head `70d8531` has the identical tree (`5e27b97`). Its PR run `46347022846` passed `fast`, `isolated`, `database`, `windows-tooling` and `changes`. `android` and `release-manifest` were skipped (docs-only change).
- The last Android E2E and release-manifest jobs passed on PR #127's head `640c7b5` (run `46343862926`).
- CodeQL (actions, JS/TS, Python) and SonarCloud passed on `0e706d8`.

**Strengths**
- `npm ci` from the lockfile; pinned action SHAs; Node 26 matches `engines`.
- Windows tooling job; isolated-test job.
- Release-manifest inspection catches permission drift (#114).
- `build-release.cjs` signs AABs and refuses a used version code (`release-builds.json` ledger).
- Sentry source maps and R8 mappings; hosted procedures documented.

**Gaps**
- Android E2E is not a required check.
- No iOS build at all.
- The final RC has not been built.
- Migrations are deployed by manual CLI push with documented procedures; there is no automated migration pipeline.
- No backups and no rollback for data (Free plan).
- Single-person support: e-mail with a 3-day response.
- No lint step.

Development readiness: good. Public-release operations: immature.

### C.12 Quality of AI-assisted development — 85 (B)

See section D.

---

## D. AI-assisted development scorecard

**Evidence.** 88 of the last 100 merged PRs (#29–#128) carry a Claude Code attribution in their bodies [CI: PR API]. 7 mention Codex. 12 carry no attribution: #31–#40, #72–#74; their authorship is NOT VERIFIED. There are also documented Codex reviews in `docs/reviews/2026-11-19/` and the 2026-11-18 Codex assessment. The release-assurance review and remediation PRs (#72–#74) are among the unattributed ones. PR #127 has 0 formal GitHub reviews. Owner decisions are recorded in the decision record and Jira comments [REC]. I did not infer authorship from style.

| # | Subcategory | Score | Grade | Basis | Evidence-backed vs uncertain |
|---|---|---:|---|---|---|
| 12.1 | Specification adherence and scope discipline | 90 | A− | Every feature traces to a ticket or decision. Exclusions are explicit in each ticket. No unapproved scope found. PRD amendments are recorded, not silently applied. | Evidence-backed (decision record, PR titles, code). |
| 12.2 | AI-generated code quality | 86 | B | See C.3/C.4. Careful and readable, with some duplication and dense commentary. | Evidence-backed that the code is AI-assisted (PR attribution). Per-line authorship uncertain. |
| 12.3 | AI-generated test quality | 87 | B+ | 16/18 mutants killed. Behavior-named tests and regression tests per fix. But a test pinned the M-01 misbehavior, and screen tests are stub-coupled. | Evidence-backed [RUN]. |
| 12.4 | Verification and evidence integrity | 85 | B | Exact-commit CI evidence culture. Mutant-backed claims (S13 remediation). Honest NO-GO statements. Against that: gate documents drift (L-02); earlier "VERIFIED" labels overstated, as found by the independent review (`RELEASE-ASSURANCE-INDEPENDENT-REVIEW-25499a6.md`), later corrected; a stale workaround reference. | Evidence-backed. |
| 12.5 | Human oversight and decision governance | 86 | B | The owner decides every gate, approval and hosted action (Amendments 1–4, critical-path approvals). External actions are refused without approval. But no formal code review on PRs, and merges follow green checks. Independent review is periodic, not enforced (KAN-113 GOV-01 Backlog). | Evidence-backed for decisions. Depth of the owner's code review is uncertain. |
| 12.6 | Security and operational guardrails | 90 | A− | The Jira CLI keeps credentials out of process output. The local harness refuses hosted targets. Bundle secret scans. Hosted operations need explicit approval. Rules exist against force-removal and secret printing. | Evidence-backed (code, tests, AGENTS.md). |
| 12.7 | Efficiency of AI-assisted engineering | 72 | C− | 573 commits and 100 PRs in about 3 weeks, 37 of them with a `docs:` prefix. Docs outweigh code 4:1. Repeated reassessment loops (B6 reviewed three times in two days). Multi-round specs for unbuilt features. Real value was delivered (Slice 3 features, beta infrastructure), but at high overhead. Tool allocation: Claude Code implements, Codex reviews. Emergent was used only for the initial scaffold, which is now dead code. ChatGPT: NOT VERIFIED. | Volume evidence-backed. Value-per-effort judgment is inherently uncertain. |
| | **Mean** | **85.1** | **B** | | |

**Is AI assistance positive?** Yes, net positive for correctness, safety and traceability, and negative for efficiency and proportionality.

---

## E. Findings register

Severity reflects user or security impact at the stated gate. "Blocks" lists dev / beta / production.

### Critical
None.

### High

| ID | Title | Evidence | Reproduction | Impact | Correction | Required regression test | Jira | Blocks |
|---|---|---|---|---|---|---|---|---|
| H-01 | No password recovery; the interim path loses data | `app/(auth)/login.tsx` has no recovery entry. Interim runbook `docs/release-readiness/2026-11-21-interim-reset-deletion-runbook.md` (delete and re-register) | Forget the password: no in-app path; support deletes the account | A forgotten password costs the whole inventory. Unacceptable for public users. | Implement KAN-42 per the reviewed spec (v0.7) | Recovery E2E incl. session revocation (spec R1–R11) | KAN-42, KAN-54–56 | Dev no / beta no (owner-accepted interim; B3 rehearsal still open) / **production yes** |
| H-02 | iOS never built or validated | `app.json` iOS bundle id differs from Android; no iOS CI or build; KAN-47/68–70 Backlog | — | iOS release impossible; VoiceOver behavior unknown (KAN-101) | Execute KAN-47 | iOS build plus Maestro or manual journey; VoiceOver checks | KAN-47, 68–70, 101 | **iOS production yes** |
| H-03 | Supervised-beta gate evidence incomplete at this commit | Checklist B2/B3/B4/B10/B11 open; critical-path steps 8–12 not done (`docs/release-readiness/2026-11-21-beta-entry-checklist.md:89-128`) | — | Testers would get an unqualified artifact | Build the RC; B11 record; hosted smoke with sign-up confirmation; B3 rehearsal; crash verification on the RC | Hosted smoke protocol recorded against the RC SHA-256 | KAN-106, KAN-77, KAN-116 | **Beta yes** |

### Medium

| ID | Title | Evidence | Reproduction | Impact | Correction | Required regression test | Jira | Blocks |
|---|---|---|---|---|---|---|---|---|
| M-01 | Invalid e-mail at sign-up is reported as a password error; a test pins it | `lib/auth-error.ts:38-40` maps every `validation_failed` to `err_password_unusable` unless the password exceeds 72 bytes. `app/(auth)/register.tsx:42-64` does no e-mail shape check (unlike `resendConfirmation`). `tests/auth-error.test.cjs:93` asserts the e-mail-format message → `err_password_unusable`. Introduced 2026-11-28 (`5f4ffe8`, `a6f1c17`). | [INF, not executed live: no local stack] Register with `max mustermann@web.de` (inner space) or `name@web,de` and a valid 15-character password. Auth's e-mail format check answers 400 `validation_failed` "Unable to validate email address: invalid format", exactly the response the project's own fixture models at line 93. The mapping then yields "This password can't be used. Check the requirements above." The mapping step is verified in source and by the pinned test. | First-run confusion; the user edits a valid password and abandons registration | Validate the e-mail shape client-side with `isEmailShape` before submit; map `validation_failed` to an e-mail message when the e-mail shape is invalid; amend password spec §2.6 for sign-up | Screen test: a malformed e-mail shows the e-mail message and sends nothing; mapping test replacing line 93 | None | Beta: recommended before invitations; production yes |
| M-02 | Lists never refresh: no pull-to-refresh, no re-read on focus or foreground | `hooks/household-list.ts:55-59` loads on mount and household change only; `fetchItems` has no external caller; no `onRefresh` anywhere (`grep`) | Change data on device B with the same account; device A shows old data until app restart | Stale inventory and shopping list; a status conflict message ("changed on another device") with no general remedy; a prerequisite gap for Slice 4 sharing | `RefreshControl` on both lists; re-read on `AppState` 'active' and tab focus with throttling | Provider test: foreground or refresh triggers one guarded read; Maestro pull-to-refresh | None (KAN-132 is related only) | Beta no (single-user) / production yes (with sharing) |
| M-03 | Completed shopping items accumulate; no clear-completed | D2 (`docs/planning/slice-2-implementation-plan.md:32`: "No bulk clear-completed"); removal = 3 taps (`app/shopping-item/[id].tsx:93-111`) | Shop weekly for a month | Growing clutter, admin effort, unbounded load size | "Clear completed" with confirmation, or auto-hide after N days (needs an owner decision) | DB/API test of the bulk delete scoped to the household; screen test | None | Production (UX) |
| M-04 | Hung token refresh is outside every timeout [INF, NOT VERIFIED] | `lib/auth-timeout.ts:8-10, 14-27` excludes `/token?grant_type=refresh_token`; PostgREST requests await the session first | Phone fault proxy: hold `/auth/v1/token` refresh after access-token expiry, then open the app | Possible indefinite spinner on cold start or resume on bad networks, the KAN-127 symptom via another path | Keep the request un-aborted but add a UI watchdog (a message plus retry after N s), or bound refresh with a reuse-interval-safe timeout | Fake-timer provider/AuthGate test; phone fault-proxy check | None (KAN-127 Fertig) | Beta: verify / production yes |
| M-05 | No self-service account deletion | Settings links to a web page; deletion is by e-mail per runbook | — | GDPR rights depend on a single operator; 3-day SLA | KAN-43 per spec | Spec D01–D05 negative tests | KAN-43, 57–59 | Production yes |
| M-06 | No external usability validation | KAN-98/99 Backlog | — | Usability grade rests on inspection only | Run UX-08A/B | — | KAN-98, KAN-99 | Broad beta / production |
| M-07 | Process and documentation overhead; gate-document drift | 20.4k doc lines vs 5.2k app; L-02 | — | Cost; contradictory status statements in gate documents | Collapse status into one generated table; CI guard for gate status lines | Doc guard script | KAN-113 (GOV-01) partly | No |

### Low

| ID | Title | Evidence | Correction / test | Jira | Blocks |
|---|---|---|---|---|---|
| L-01 | Household visibility filter untested | M02 survived; `hooks/household-list.ts:63` | Test a render between household change and effect, or remove the filter | — | No |
| L-02 | Beta checklist header is stale | `2026-11-21-beta-entry-checklist.md:3` says "Two lines are met (B1, B12)", but the table marks B1, B7, B8, B9, B12 and B13 met | Regenerate the header; CI consistency check | KAN-106 | No |
| L-03 | Shopping prompt is offered for an item already open on the list, then fails | `hooks/useShoppingPrompt.ts:66-85`; pinned in `.maestro/slice-3-status.yaml` step 1 | Skip the prompt (or say "already on list") when a linked or same-name open row exists | — | No |
| L-04 | Copy implies undelivered sharing | `lib/i18n/en.ts` `shopping_remove_confirm_message` "…for everyone in your household" | Neutral text until Slice 4 (Amendment 1, public text rule) | — | No |
| L-05 | The edit form overwrites the whole row (last writer wins) | `app/edit-item/[id].tsx:104`, `hooks/usePantryItems.tsx:89-90`; documented DI-2 | Send only changed fields, or CAS on `updated_at` | — | Slice 4 |
| L-06 | Offset pagination under concurrent writes (> 200 rows) | `lib/pagination.ts:20-30` [INF] | Keyset pagination or a retry on a count mismatch | — | No |
| L-07 | Session in unencrypted AsyncStorage | `lib/supabase.ts:22` | SecureStore-backed adapter (decision) | KAN-117 | No |
| L-08 | SECURITY DEFINER triggers executable by PUBLIC | `00001` defaults | `REVOKE EXECUTE` | KAN-133 | No |
| L-09 | No ESLint / react-hooks lint | No config; CI has no lint step | Add a lint job | — | No |
| L-10 | Legacy Emergent scaffolding and agent-instruction file in the repository | `frontend/`, `backend/`, `test_result.md`, `tests/__init__.py`, `memory/PRD.md` | Remove | KAN-112 | No |
| L-11 | Name collected but unused; account not shown in Settings | `register.tsx` requires a name; no UI reads it | Drop the field (data minimization) or show and edit it; show the e-mail in Settings | — | No |
| L-13 | Tests can hang instead of failing (no per-test timeout) | M14 hung `tests/edit-item-prompt.test.cjs` for more than 4 min | Default `--test-timeout` in `run-node-tests.cjs`; the CI job surfaces the stuck file | KAN-107 | No |
| L-14 | Session-restore error branch untested | M18 survived; `lib/auth.tsx:38`; `tests/auth.test.cjs:29-40` covers only a rejection | Add a test where `getSession` resolves `{ data: { session: null }, error }` and expect `err_restore_session` | — | No |
| L-12 | Sign-out can spin indefinitely on a hung connection | `lib/auth-timeout.ts` exclusion; `settings.tsx:79-90` | Watchdog message, or local sign-out fallback | — | No |

### Informational
- **I-01.** The push CI for `0e706d8` was pending during the assessment. PR #128's head has the identical tree and passed all required jobs.
- **I-02.** 24 moderate tooling advisories accepted by the owner (build-time only).
- **I-03.** Performance not measured (KAN-111).
- **I-04.** PRs merge without formal review approvals; independent reviews are periodic.
- **I-05.** No Supabase backups on the Free plan.

---

## F. Prioritized improvement plan

1. **Immediate correctness and security** (before beta invitations)
   - Fix M-01 and replace the pinning test.
   - Verify M-04 with the existing phone fault proxy, and add a watchdog if confirmed.
   - Complete the beta critical path (H-03).
   - Revoke trigger EXECUTE (KAN-133). It is cheap.
2. **High-value usability**
   - Pull-to-refresh plus a foreground re-read (M-02).
   - "Clear completed" (M-03).
   - A low/out filter or sort (KAN-93).
   - Suppress the redundant prompt and show an "on list" indicator (L-03).
   - Neutral sharing copy (L-04).
   - Show the signed-in account in Settings (L-11).
   - Then password recovery (KAN-42) and in-app deletion (KAN-43) before any public or broad beta.
   - Run the usability study (KAN-98/99).
3. **Test quality and coverage**
   - Pin the household filter (L-01) and the session-restore error branch (L-14).
   - Add a default per-test timeout (L-13, KAN-107).
   - Make Android E2E a required check on app-relevant PRs (KAN-108).
   - Move a handful of stub-heavy screen tests to RNTL with a fake Supabase.
   - Add an iOS smoke run when KAN-68 lands.
4. **Architecture and maintainability**
   - Extract the shared write-guard helpers used by both providers.
   - Align the edit form with the CAS contract before Slice 4 (L-05).
   - Add ESLint with react-hooks (L-09).
   - Remove legacy scaffolding (L-10).
5. **Deliberately deferred (correctly)**
   - Offline queue, realtime sync, premium, multi-household, barcode, expiry UI.
   - French and Italian.
6. **Where more engineering would be over-engineering**
   - More gate taxonomies, assurance kits or multi-round specs.
   - Code coverage metrics.
   - A generic CRUD/provider framework.
   - Realtime subscriptions for a single-user beta.
   - Additional reassessments of an unchanged lockfile.
   
   Reduce documentation to one living status page plus decision records.

---

## G. Comparison with previous baselines

Baselines, both at `ec0dbdd` (Slice 2, 2026-11-18): Claude Code **84.5 (B)** and Codex **85.7 (B, performance NOT VERIFIED)**. This assessment: **85.0 (B)**. I invented no historical grades. Per-category movement against the Claude baseline / Codex baseline:

**Improvements**
- **Usability:** 75 / 78 → 79.
  - Inline 2-tap status change.
  - Search.
  - Save-and-next.
  - German.
  - Accessibility names and live regions.
  - Large-text fixes.
- **Robustness:** 88 / 85 → 89.
  - KAN-127 timeouts and unconfirmed writes.
  - CR-01 missing-record dead end fixed (the Codex baseline's main robustness and correctness finding).
- **Security:** 88 / 81 → 87.
  - Password policy.
  - RLS write-isolation regressions plus the mutation detector in CI.
  - Crash reporting with scrubbing.
  - Hosted drift check.
- **Operations:** 78 / 84 → 84.
  - Signed AAB pipeline.
  - Manifest inspection.
  - Monitoring.
  - Live legal pages.
  - Version-code ledger.

**Regressions**
- **Proportionality:** 84 / 88 → 78. The documentation and process volume grew faster than the product.
- **New defect M-01** (2026-11-28).
- **New unverified risk M-04**, a by-product of the KAN-127 design.

**Unchanged weaknesses**
- No password recovery or in-app deletion.
- No external usability study.
- No iOS.
- No performance baseline.
- No sort or filters.
- No refresh.
- Completed-item accumulation.
- Legacy scaffolding.
- Duplicated provider write logic (noted by both baselines).

**New risks**
- A third-party processor (Sentry) in the data flow (mitigated).
- Legal pages published under the owner's risk acceptance instead of legal review.
- Gate-document drift.

---

## H. Final verdict

| Question | Answer |
|---|---|
| Technically well engineered? | **Yes, at B+ level.** The database invariants, async correctness and tests are notably strong for an MVP. |
| Easy enough for an ordinary household user? | **Mostly for daily loops, not yet for the full lifecycle.** Marking low, listing and checking off are quick. Recovery, refresh, list hygiene and the sign-up error message fall short. There are no external users to confirm it. |
| Solves its problem without unnecessary effort? | **Partly.** The core loop is efficient. Completed-item cleanup and post-shopping restocking add administration. |
| Correctly implements the approved specs? | **Yes, with one implementation and spec defect (M-01)** and documented, approved deviations. |
| Do tests detect meaningful regressions? | **Yes.** 16 of 18 mutants killed with relevant failures. One test protects wrong behavior. |
| Is the architecture proportionate? | **The application architecture, yes. The process around it, no.** |
| AI-assisted development positive or negative? | **Positive for quality and safety, negative for efficiency.** |
| Ready for the next functional slice (Slice 4)? | **CONDITIONAL GO.** First record Slice 3 acceptance (KAN-49/76), and add list refresh (M-02) and edit-form concurrency (L-05), since sharing makes both necessary. |
| Ready for the supervised external Android beta? | **NO-GO at `0e706d8`; CONDITIONAL GO** once steps 8–12 of the critical path are evidenced (H-03). Fix M-01 first (recommended). |
| Ready for Android public production? | **NO-GO** (H-01, M-05, M-06, Slice 4 sharing gate, Play closed test). |
| Ready for iOS production? | **NO-GO** (H-02). |
| Development | **GO.** |

---

## Appendix: commands executed and observed results

| Command (cwd) | Result |
|---|---|
| `git -C C:\pf13 rev-parse HEAD; status --short; log` | `0e706d8…`; clean (ignored Jira config only) |
| `npm run test:independence` (pantry-flow) | 124 files, 0 findings, exit 0 |
| `npm run typecheck` | exit 0 |
| `npm run test:legacy -- --test-concurrency=2` | 751/751 pass, 0 fail, 0 cancelled, exit 0 |
| `npm run test:components` | 19/19 pass in 4 suites, exit 0 |
| `npm run test:safety` | 1/1 pass, exit 0 |
| Mutation harness (18 mutants, throwaway `git archive` copy, `node --test --test-concurrency=2 tests/*.test.cjs`) | See C.5 |
| GitHub API: check-runs and actions runs for `0e706d8`, `70d8531`, `640c7b5`; branch protection; closed PRs; reviews of PR #127 | As cited in C.11 and D (about 14 unauthenticated calls) |
| `python tools/jira/jira.py list --status Backlog --limit 50`; `get KAN-77`, `get KAN-115` (read-only) | 50 Backlog issues listed; KAN-77 In Arbeit; KAN-115 Fertig. Page 2 of the list returned HTTP 400; the "In Arbeit" status filter returned no rows, so the Jira picture is partial. |
| `Invoke-WebRequest` householdkit.app root, privacy, datenschutz, delete-account, konto-loeschen | All HTTP 200 |
| `git grep` for secret patterns | Fake fixture values in tests only |
| Not run | `npx supabase start`, `test:local`, pgTAP, integration, Maestro, Android or iOS builds: under 3 GB free RAM and out of scope. No hosted access of any kind. |
