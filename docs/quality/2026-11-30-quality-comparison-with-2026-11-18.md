# PantryFlow quality assessments compared: 18 November vs 30 November 2026

> Historical comparison of the November 30 assessment with November 18. Scores and finding states below are as assessed, not a current backlog. L-02 was fixed in the [beta checklist](../release-readiness/2026-11-21-beta-entry-checklist.md) with its status consistency test. Use [current documentation](../README.md) and Jira for subsequent delivery.

**Written by:** the implementing Claude Code session, not by the assessor ([report](2026-11-30-quality-assessment.md)). The grades come from the three reports; the status of earlier findings is my reading of the repository on 2026-11-30, with sources. Where I didn't re-check something, it says so.

**The three assessments:**

| | 18 Nov, Claude Code | 18 Nov, Codex | 30 Nov, independent Opus agent |
|---|---|---|---|
| Commit | `ec0dbdd` (end of Slice 2) | `ec0dbdd` | `0e706d8` (Slice 3 hardening, before the beta release candidate) |
| Prompt | same | same | same |
| Suites run by the assessor | Node, components, DB/pgTAP, integration; 7 mutants | Several suites re-executed (see its verification ledger) | Node 751/751, components 19/19, safety, typecheck; 18 mutants. **No** local DB, pgTAP, integration or Maestro run (not enough memory); relied on CI for those |
| Overall | **84.5, B** | **85.7, B** | **85.0, B** |
| Performance | 80, low confidence | NOT VERIFIED | NOT VERIFIED |

**Comparability:** three different assessors, and the 30 November run executed fewer database-level suites itself. The scope also moved from "Slice 2 done" to "beta readiness". So small score differences (±2) say more about the assessor than about the project.

## Scores by category

| # | Category (weight) | 18 Nov Claude | 18 Nov Codex | 30 Nov | Change vs 18 Nov average |
|---|---|---|---|---|---|
| 1 | Usability (15%) | 75 C | 78 C+ | 79 C+ | +2.5 |
| 2 | Functional correctness (15%) | 88 B+ | 89 B+ | 87 B+ | −1.5 |
| 3 | Architecture (10%) | 86 B | 89 B+ | 87 B+ | −0.5 |
| 4 | Code quality (10%) | 87 B+ | 86 B | 86 B | −0.5 |
| 5 | Test meaningfulness (10%) | 88 B+ | 91 A− | 87 B+ | −2.5 |
| 6 | Behavioral coverage (8%) | 84 B | 87 B+ | 86 B | +0.5 |
| 7 | Security, privacy, integrity (10%) | 88 B+ | 81 B− | 87 B+ | +2.5 |
| 8 | Engineering proportionality (5%) | 84 B | 88 B+ | **78 C+** | **−8** |
| 9 | Performance (4%) | 80 (low) | NV | NV | — |
| 10 | Robustness (5%) | 88 B+ | 85 B | 89 B+ | +2.5 |
| 11 | Build, CI/CD, operations (4%) | 78 C+ | 84 B | 84 B | +3 |
| 12 | AI-assisted development (4%) | 88 B+ | 88 B+ | 85 B | −3 |
| | **Overall** | **84.5 B** | **85.7 B** | **85.0 B** | flat |

### What moved, and why (from the 30 November report's evidence)

**Up:**
- **Usability (+2.5):**
  - German throughout, plus language settings (KAN-44/61/62);
  - pantry search;
  - status changeable from the list row;
  - accessible chips and rows (KAN-100);
  - the Settings privacy links.

  Held down by: no external user validation, the sign-up email error (M-01), lists that don't refresh (M-02), and completed shopping items piling up (M-03).
- **Security (+2.5, mostly against Codex's 81):**
  - the advisory register is maintained (B6), where on 18 November a high advisory was missing;
  - Sentry with scrubbing verified on the events;
  - deletion and retention boundaries documented and rehearsed on hosted;
  - the 15-character password policy enforced by Auth;
  - a CI check of the release manifest.
- **CI and operations (+3):** a signed release builder with artifact inspection, the version-code ledger, the `release-manifest` CI job, crash monitoring, and Android runs that start automatically.
- **Robustness (+2.5):** the request timeout work (KAN-127), the household-load error path (#91), and the abort-retry fix (#101).

**Down:**
- **Engineering proportionality (−8):** the biggest change. The assessor weighs process and documentation overhead: about 20,400 lines of docs against about 5,200 lines of app code, with status statements that have drifted (for example the beta checklist's header, L-02). 18 November had far fewer documents.
- **AI-assisted development (−3):**
  - the same overhead;
  - the drift in the gate documents;
  - a defect introduced during the password work (M-01), with a test that locks the wrong message in;
  - PRs merged without formal review approvals (I-04).
- **Test meaningfulness (−2.5, mostly against Codex's 91):**
  - two mutants survived: the household filter and the session-restore error;
  - one mutant hung instead of failing, because there's no per-test timeout (unchanged since 18 November);
  - the test pinning M-01.

## What happened to the 18 November findings

Status as of `0e706d8`. "Fixed" means the cause is gone in the code or process, with a source. "Partly" means something improved but the finding as stated still stands.

### Claude Code, 18 November

| ID | Finding | 30 November status | Source |
|---|---|---|---|
| F-01 | No password recovery (High) | **Open.** Still the new report's H-01 | KAN-42 Backlog; interim runbook |
| F-02 | No account deletion or retention (High) | **Partly.** Retention boundaries documented (B4); hosted deletion rehearsed; deletion page and in-app link. No self-service deletion (M-05) | B4 record, #121–#124, #122 |
| F-03 | No iOS build (High for iOS) | **Open.** H-02 | KAN-47 |
| F-04 | Chips not exposed to screen readers | **Fixed.** Chips are a radio group with a checked state | KAN-100; checked on the phone 2026-11-30 (`RadioButton` nodes) |
| F-05 | Status change takes 4 taps | **Fixed.** A status button on each pantry row | Pantry row `pantry-item-status-*` (phone dump 2026-11-30) |
| F-06 | No search in the pantry list | **Fixed.** A search field | `pantry-search` (phone dump); `tests/pantry-search*.test.cjs` |
| F-07 | Stale advisory register | **Fixed.** Reassessments on 11-29 and 11-30, monthly review | `docs/security/tooling-advisories.md` |
| F-08 | Android E2E not a required check | **Partly.** It starts automatically on Android-relevant changes (#90), but it's still not required (confirmed by the new report) | Branch protection via API |
| F-09 | German content missing | **Fixed** | KAN-44/61/62 Fertig |
| F-10 | PRD vs slice-plan scope inconsistency | Addressed by the Slice 3 decision record (S3-Q3: public text describes only what's delivered). Not re-checked in detail | `docs/planning/2026-11-19-slice-3-decision-record.md` |
| F-11 | No crash monitoring | **Fixed.** Sentry, EU storage, scrubbing verified | KAN-104 (#109, #110) |
| F-12 | No per-test timeout | **Open.** Reproduced by the new assessor (L-13) | KAN-107 |
| F-13 | Pantry rows without a role or label | **Fixed.** Rows are buttons with a name, category and location label | Phone dump 2026-11-30 |
| F-14 | Add Item: Return doesn't save | Not re-checked | — |
| F-15 | CI flake (Gradle download) | Not re-checked; no recent recurrence seen in this session's runs | — |
| F-16 | Prompt logic in a 307-line screen | **Fixed.** Moved to `hooks/useShoppingPrompt.ts` | Source |
| F-17 | Hosted Slice 2 schema not verified | **Fixed.** Hosted baseline adopted and checked | KAN-29; SEC-02 records |
| F-18 | Legacy `frontend/`/`backend/` scaffold | **Open.** L-10 | KAN-112 |
| F-19 | DMARC `p=none` | **Open** (unchanged by design so far) | Sender record 2026-11-10 |

### Codex, 18 November

| ID | Finding | 30 November status |
|---|---|---|
| QA-01 | Externally deleted row: no automatic recovery | Not in the new register. Tests for the missing-item state exist (`missing-state-layout`, `edit-item-remove`). Probably addressed; not re-checked in detail |
| QA-02 | High advisory missing from the register | **Fixed** (as F-07) |
| QA-03 | No recovery, deletion or stronger password policy | **Partly:** the 15-character policy is enforced (KAN-82/83 Fertig). Recovery (H-01) and self-service deletion (M-05) are still open |
| QA-04 | Initial inventory and findability effort unvalidated | **Open:** no external users yet (M-06). Search now exists |
| QA-05 | iOS and VoiceOver | **Open** (H-02) |
| QA-06 | German content | **Fixed** |
| QA-07 | Selection semantics | **Fixed** (as F-04) |
| QA-08 | Release operations and data lifecycle not demonstrated | **Partly:** release builder, preliminary signed AAB, deletion rehearsal, monitoring, B5 published. The release candidate and the hosted smoke test are still pending (H-03) |
| QA-09 | Review and baseline evidence scattered or unenforced | **Open**, and the new report sharpens it: doc overhead and drift (M-07, L-02), no formal PR approvals (I-04) |
| QA-10 | Performance and ordinary-user validation | **Open** (I-03, M-06) |
| QA-11 | Suspicious-APK alert without disposition | **Closed for the test app:** DIST-01 items 1, 2 and 4, with your decision to trust only the test app. The release app is checked at install (step 11) |

## New since 18 November

These are findings the 30 November report raises that didn't exist or weren't seen on 18 November:
- **M-01:** a malformed email at sign-up shows a password error, and a test pins it. It came from the password-message work (28 November). I confirmed the mapping and the pinned test in the source; live Auth behaviour wasn't tested.
- **M-04 / L-12:** a hung token refresh or sign-out is outside every timeout. This is inferred from the code, not demonstrated.
- **L-03:** the shopping prompt is offered for an item already on the list.
- **L-04:** "…for everyone in your household" implies sharing that doesn't exist yet (confirmed in `en.ts`).
- **L-02:** the beta checklist header is stale (confirmed). The B2 row also wasn't updated after B5 went live.
- **L-01, L-14:** surviving mutants (the household filter, the session-restore error).
- **M-02, M-03:** no list refresh and no "clear completed". These existed before; this time they're named as everyday-use problems.

## Bottom line

**Overall the grade stays where it was: B (84.5 / 85.7 → 85.0).**

**Better:**
- the product: German, search, one-tap status, accessibility, privacy and deletion paths;
- operations: monitoring, release tooling, dependency governance, the published privacy pages;
- most of the 18 November findings are fixed or partly fixed.

**Worse:**
- engineering proportionality, because documentation and process have grown much faster than the app;
- one new user-facing defect (M-01), introduced together with a test that hides it.

**Unchanged and still the biggest product gaps:** password recovery, self-service deletion, iOS, and no external usability validation.
