# Slice 3 — remaining work reorganized (v1.2, 2026-12-01)

**Status:** v1 proposal reviewed by the owner on 2026-12-01; decisions in section 8. This document authorizes no hosted change, Play upload, distribution, purchase or macOS CI dispatch.

**Sources, read 2026-12-01 16:30 CET:**
- Jira: every KAN issue read one by one (KAN-1 to KAN-160; 153 exist).
- `docs/planning/2026-11-19-slice-3-decision-record.md`, including Amendments 1–4.
- `docs/planning/2026-11-20-slice-3-prioritization.md` (tiers p0–p3, D1–D4, scope register v1).
- `docs/quality/2026-11-30-quality-assessment.md`: the findings register.
- `docs/quality/2026-12-01-usability-pilot.md`.
- The package D ledger (deferred minors).
- main at 76713f2: packages A–D merged (#137, #139, #141, #142), metrics pilot (#143).

## 1. Reconciled inventory

| State | Count | Keys |
|---|---|---|
| Fertig (Slice 3) | 56 | 41, 44, 51–53, 60–62, 71, 72, 77, 80–83, 90–92, 94, 96, 100, 102–104, 106, 107, 109, 110, 112, 114–116, 119, 121, 122, 124–127, 129, 131–133, 135, 136, 138–140, 145–152 |
| Open containers (epic and parent tasks; close when their children close) | 13 | KAN-40, 42, 43, 45, 46, 47, 48, 49, 50, 87, 88, 89, 128 |
| Open leaf issues | 45 | sections 2 and 3 |
| Outside Slice 3 | 1 | KAN-5 (Jira CLI concurrent writes) |

**Delivered in practice, but not complete against their criteria:**
- **KAN-108, TEST-02 (Android E2E as a risk-based gate): largely delivered.** The always-running `changes` job decides internally via `scripts/android-relevance.cjs`, which is the ticket's suggested enforcement: on #143 (docs only) android was skipped, on #142 it ran. Two criteria are still unchecked: whether android is a **required** check (branch protection, owner approval), and whether a nightly or weekly failure is visible. Close after those two, or rescope to them (S).
- **KAN-113, GOV-01 (risk tiers, PR evidence format):** the practice exists: SDD with per-task review, Opus only for app code, the CLAUDE.md model and gate rules, and PR bodies with gate evidence. The ticket's definition of done is a repository document plus your decision, and **that document does not exist**. Rescope it to "write the practiced tiers down in one page" (S); don't close it.

**Duplicates or overlaps:**
- **KAN-95, UX-05 (bulk entry discovery, `deferred`):** partly addressed by KAN-145 (form stays open). Its question, one-item-per-line bulk entry for the **initial** pantry setup, is still open, so it is not a duplicate. Keep it deferred and re-evaluate after the journey re-run (scenario B measures setup effort).
- **KAN-154, UX-27 (pantry category filter)** and **KAN-93, UX-03 (ordering and status filtering):** one design. Keep both, but link them and plan them in one package.
- **Quality findings:** M-01 (e-mail error shown as a password error) and L-04 (copy implying sharing) are fixed in the code (`lib/auth-error.ts:28-41`; the text is gone from the catalogue). L-11 is fixed via KAN-139. No action needed.

**Blocked (waiting on an owner decision, a purchase or approval):**
- KAN-130: brand placement, EN/DE copy and launcher name.
- KAN-68, 70, 101: Apple Developer Program and the macOS CI budget (D1).
- KAN-58: approval of the KAN-57 design.
- KAN-99: KAN-98 plus an external tester authorization.
- KAN-155 → KAN-153: the DATA-03 texts.

**Not ticketed, from package D (proposed as one follow-up ticket, section 6):**
- When only the pantry list fails to refresh, the Shopping tab hides restock and mark-in-stock without a message.
- The Edit Item in-flight exemption (R8), pending your decision.
- "Mark all bought" (pilot finding 7; you said "later").
- About 25 deferred minors: test naming, the `shopping.tsx` size (two run handlers in one hook), a per-render sort, and `loadedScopeRef` A→B→A.

## 2. Classification of the open leaf issues

Impact H/M/L · Effort S/M/L (? = uncertain) · Evidence O(bserved) / R(eviewed) / H(ypothesized) · Gate: B+ = next beta update, S3 = Slice 3 acceptance, CT = Play closed test, PUB = public Android release, iOS, — = none.

| Key | Title (short) | Status, parent | Stream | Imp | Eff | Ev | Gate | Depends on / decision | Package |
|---|---|---|---|---|---|---|---|---|---|
| KAN-137 | UX-14 hung token refresh or sign-out → message and Retry | Backlog, 87 | auth/UX | M | S–M | R (M-04 inferred) | B+ | — | **E** |
| KAN-63 | Audit accessibility contracts | Backlog, 45 | a11y | M | M | R | S3, PUB | the A–D controls need a TalkBack pass | **E** (Android part) |
| KAN-144 | UX-17 quick-entry discovery (tester questions) | Backlog, 87 | UX | H | S | O (pilot) | — | the beta testers' answers | **E** (ask) |
| KAN-120 | UX-06B form spacing polish | Backlog, 87 | UI | M | S | O | — | — | F |
| KAN-97 | UX-07 first use and Settings | Backlog, 87 | UX | M | S–M | O (pilot 8) | S3 | Settings done (KAN-139, 152); rest: empty state and landing tab | F |
| KAN-156 | UX-28 chips by usage count | Backlog, 87 | UX | M | S | H | — | — | F |
| KAN-93 | UX-03 ordering and status filter | Backlog, 87 | UX | M | M | R | S3 (p1) | with 154 | G |
| KAN-154 | UX-27 pantry category filter | Backlog, 87 | UX | M | S | H | — | with 93 | G |
| KAN-155 | DATA-03 three new categories | Backlog, 87 | UX/data | M | M | O (owner) | — | text approval; tolerant parsing ships first; migration + hosted push | G |
| KAN-153 | UX-26 shopping category filter | Backlog, 87 | UX/data | H | M | O (owner) | — | data model (b); after 155 or together | G |
| KAN-54/55/56 | Password recovery (routing, screens, real delivery) | Backlog, 42 | auth | H | L | R | S3, PUB | spec v0.6+ (A1); hosted Auth config + mail; owner approvals | H |
| KAN-57/58/59 | Account deletion (design approval, implement, verify) | Backlog, 43 | auth/privacy | H | L | R | S3, PUB (store) | spec (A2): Edge Function + DB function; hosted deploy approval | I |
| KAN-73 | Settings feedback with diagnostic consent | Backlog, 48 | UX/privacy | L–M | M | H | PUB (public info) | consent design | L |
| KAN-65 | Authorization, lifecycle, `is_premium` review | Backlog, 46 | security | M | M | R | PUB | after 54–59 (new lifecycle paths) | J |
| KAN-66 | Dependencies, logging, sender risks | Backlog, 46 | security/ops | M | S–M | R | PUB | — | J |
| KAN-67 | Populated migrations, backup and recovery rehearsal | Backlog, 46 | ops | H | M | R | PUB | hosted approval | J |
| KAN-117 | SEC-06 session-storage threat model (L-07) | Backlog, 46 | security | M | S–M | R | PUB | decision on SecureStore | J |
| KAN-134 | SEC-08 `(select auth.uid())` in RLS | Backlog, 46 | security/perf | L | S | O (advisor) | PUB | migration + hosted push | J |
| KAN-141 | DATA-01 edit form last writer wins | Backlog, 88 | data | L (single user) | S–M | R | Slice 4 | — | defer to Slice 4 |
| KAN-142 | DATA-02 pagination under concurrent writes | Backlog, 88 | data | L | M | H | — | — | defer |
| KAN-143 | CI-01 ESLint + react-hooks | Backlog, 88 | engineering | M | S–M? | R | — | may surface many findings | J |
| KAN-123 | TEST-05 skip a needless reinstall | Backlog, 88 | testing | L | S | O | — | — | J |
| KAN-108 | TEST-02 Android E2E risk-based gate | Backlog, 88 | testing | L | S | O (largely in CI) | — | required-check status; nightly visibility | J (finish) |
| KAN-111 | PERF-01 device performance baseline | Backlog, 88 | perf | M | M | H | S3 | physical device | K |
| KAN-113 | GOV-01 risk tiers | Backlog, 89 | process | L | S | — | — | practice exists, document missing | J (rescope) |
| KAN-95 | UX-05 bulk entry discovery (initial setup) | Backlog, 87 | UX | M | M | O (pilot B) | — | re-evaluate after the journey re-run | defer |
| KAN-74 | Living behavioral matrix + fixtures | Backlog, 49 | testing | M | S | O | S3 | matrix maintained per package | K |
| KAN-75 | Exact-head Android regression + physical device | Backlog, 49 | release | H | M | — | S3 | after the last S3 code change | K |
| KAN-118 | NATIVE-01 native lifecycle gaps | Backlog, 49 | testing | M | M | R | S3 | — | K |
| KAN-64 | Physical TalkBack (and VoiceOver) acceptance | Backlog, 45 | a11y | H | M | — | S3 (TalkBack), iOS (VoiceOver) | after 63; owner on the phone | K |
| KAN-98/99 | External usability study, prepare and run | Backlog, 87 | UX | H | M–L | — | PUB (labelled) | tester authorization; **decision D-3** | K |
| KAN-105 | ASSESS-01 independent assessment | Backlog, 49 | quality | M | M | — | S3 | last before KAN-76 | K |
| KAN-76 | Final Slice 3 acceptance record | Backlog, 49 | release | — | S | — | S3 | everything in K | K |
| KAN-130 | In-app logos, wordmarks, brand texts | Backlog, 128 | branding | M | M | O | PUB | owner approvals (blocked) | L |
| KAN-78 | Public privacy, support, deletion and ops readiness | Backlog, 50 | release | H | M | — | PUB | I, J; Slice 4 sharing for 1.0 | L |
| KAN-79 | Separate Android, iOS and public decisions | Backlog, 50 | release | — | S | — | PUB | everything | L |
| KAN-68/69/70 | iOS prerequisites, regression, TestFlight | Backlog, 47 | iOS | H (for iOS) | L | R (H-02) | iOS | D1 layers; Apple program; macOS CI approval | M6 |
| KAN-101 | A11Y-02 VoiceOver error announcements | Backlog, 47 | a11y/iOS | M | S–M | R | iOS | after 68 | M6 |
| KAN-5 | Jira CLI concurrent writes | Backlog | tooling | L | S | O | — | outside Slice 3 | defer |

## 3. Milestones and packages (proposal; gates before impact/effort)

| Milestone | Package | Content (exact keys) | Gate | Effort |
|---|---|---|---|---|
| **M1 Beta stabilization** | **E: Beta update 0.1.1** | Version bump and AAB (your go); phone pass from the #142 body; **KAN-137**; Android part of **KAN-63** (TalkBack on the A–D controls); the new D follow-up ticket's message fix; ask the testers the **KAN-144** questions | B+ | ~1 package + phone time |
| **M2 Everyday usability** | **F: Quick UX wins** | **KAN-97** (empty state, landing tab), **KAN-120**, **KAN-156** | — / S3 (97) | S–M |
| | **G: Categories and filters** | Tolerant category parsing (shipped in E or F first), then **KAN-155**, **KAN-153**, **KAN-93** + **KAN-154** | — / S3 (93) | M–L, one migration |
| | (after F/G) | Re-run of journeys A–E + F/G/H (own go; no ticket) | — | ~½ day |
| **M3 Account lifecycle** | **H: Password recovery** | **KAN-54 → 55 → 56** (spec v0.6+, A1) | S3, PUB | L, hosted approvals |
| | **I: Account deletion** | **KAN-57** (approve) → **58** → **59** (A2) | S3, PUB (store) | L, hosted deploy |
| **M4 Security and engineering** | **J: Hardening** | **KAN-134**, **KAN-66**, **KAN-117**, **KAN-143**, **KAN-123**; then **KAN-65** and **KAN-67** after H and I | PUB | M |
| **M5 Android qualification and Slice 3 acceptance** | **K: Acceptance evidence** | **KAN-74**, **KAN-111**, **KAN-118**, **KAN-64** (TalkBack), **KAN-98/99** (per D-3), **KAN-75**, **KAN-105** → **KAN-76** | S3 | M–L |
| | **L: Public readiness** | **KAN-130**, **KAN-73**, **KAN-78**, Play closed test (12 testers × 14 days), **KAN-79** | CT, PUB (+ Slice 4 sharing for 1.0) | M + calendar time |
| **M6 iOS (independent)** | (own track) | **KAN-68 → 69 → 70**, **KAN-101**, the VoiceOver part of KAN-64 | iOS | L + purchase |
| — | finish / defer | finish **KAN-108** (two criteria) and rescope **KAN-113** (one page), both in J; keep **KAN-95** deferred; defer **KAN-141**, **KAN-142** to Slice 4, **KAN-5** to tooling | — | — |

**High-value quick wins** (high or medium impact, small effort): KAN-137, KAN-97 (empty state), KAN-156, KAN-120, the KAN-144 questions to the testers (asking costs minutes), KAN-134 (small, but it needs a hosted push).

## 4. Critical path

```
Slice 3 acceptance (KAN-76)
  ├─ M3 H: KAN-54 → 55 → 56            (longest: hosted Auth + mail, owner approvals)
  ├─ M3 I: KAN-57 → 58 → 59            (hosted function deploy; parallel to H after design approval)
  ├─ M2: KAN-93 (p1) and KAN-97 (S3 label)
  ├─ M5 K: KAN-63 → KAN-64 (TalkBack) ─┐
  │        KAN-98 → KAN-99 (per D-3)   ├─→ KAN-75 (exact head, after the last S3 code change)
  │        KAN-111, KAN-118, KAN-74   ─┘        → KAN-105 → KAN-76
  └─ (iOS not required: D1 option c, outside the gate)

Android public release (1.0)
  KAN-76 + Slice 4 basic sharing (decision record §7)
  + M4 J (KAN-65 after H/I, KAN-67, KAN-117, KAN-134)
  + Play closed test 12 testers × 14 days (personal account, Amendment 3)
  + KAN-78 → KAN-79
```

The calendar-critical items are not code:
- the hosted and auth approvals for H and I;
- the 14-day closed test, which can start as soon as an artifact exists and so could overlap with Slice 4;
- the Slice 4 work required for 1.0.

## 5. Decision requests

- **D-1 Beta update:** build 0.1.1 (code 3) with packages A–D now, as package E, or only after F?
- **D-2 PR #142 notes:**
  - accept the R8 Edit Item exemption (a rare silent loss when a save fails after Back), or fix it in E;
  - accept the "pantry refresh failed" case without a message, or fix it in E (recommended: fix both in E, S).
- **D-3 External usability study (KAN-98/99):** still required for Slice 3 acceptance, or only for the public release? It's labelled public-release-gate, but the register lists "the usability study" as mandatory. Could the AI journey re-run plus the beta testers' feedback (KAN-144) cover Slice 3, with the real study before PUB?
- **D-4 Account lifecycle order:** recovery (H) before deletion (I), or in parallel? Both need hosted approvals. Is the 3-day e-mail deletion path acceptable until PUB?
- **D-5 Categories:** confirm data model (b), shopping entries get their own category (KAN-153), and approve the DATA-03 texts. *(Decided: section 8.)*
- **D-6 Rescope and deferrals:** KAN-108 down to its two open criteria; KAN-113 to "write the practiced tiers down"; keep KAN-95 deferred; defer KAN-141 and KAN-142 to Slice 4. Is making android a required check acceptable (branch protection)?
- **D-7 Play closed test:** when to start the 12-tester × 14-day run? It needs 12 testers (5 today).
- **D-8 iOS:** go or no-go for the Apple Developer Program ($99/year) and an approved macOS CI budget (D1 option c), or keep M6 parked.
- **D-9 Branding (KAN-130):** placement, EN/DE copy and launcher name, so L isn't blocked.

## 6. Recommended Jira changes (dry run — nothing applied)

| # | Operation | Issue | Content |
|---|---|---|---|
| 1 | comment | KAN-97 | "Settings structure delivered by KAN-139 (B) and KAN-152 (D). Remaining scope: first-use empty state and landing tab (pilot finding 8)." |
| 2 | comment | KAN-93 | "Design together with KAN-154 (category filter) so status and category filters share one control." |
| 3 | comment | KAN-154 | "Planned with KAN-93 (package G)." |
| 4 | create (subtask under KAN-87, p2, post-beta) | new UX-29 | "Package D follow-ups: message when restock/mark are hidden because the pantry failed to refresh; the R8 Edit Item decision; the deferred minors list (link to the ledger copy)" |
| 5 | comment (D-6) | KAN-108 | "Delivered: the always-running `changes` job with `android-relevance.cjs` (#142 ran android, #143 skipped it). Open: required-check status and nightly-failure visibility." |
| 6 | comment (D-6) | KAN-113, KAN-95 | KAN-113: rescope to one page on the practiced tiers. KAN-95: partly addressed by KAN-145; re-evaluate after the journey re-run. |
| 7 | label `slice-4` + comment (D-6) | KAN-141, KAN-142 | deferral note |

Optional (not recommended now, a bulk write): milestone labels `m1`–`m6` on the 45 leaf issues, so the board shows the milestones. The packages can be planned from this document without it.

## 7. Summary (versioned)

**v1, 2026-12-01:** Slice 3 has 56 issues done and 45 open leaf issues; 2 of those (KAN-108, KAN-113) are largely delivered in practice and only need finishing.
- **M1–M2 (quick):** usefulness and stabilization, packages E–G, small and medium effort.
- **M3:** the critical path to Slice 3 acceptance, packages H and I, large and gated by hosted approvals.
- **M4–M5:** hardening (J), acceptance evidence (K) and public readiness (L).
- **M6:** iOS stays an independent track.
- **Recommended next step:** package E, the beta update with the D follow-ups and KAN-137, plus asking the testers the KAN-144 questions. Then F in parallel with the H design approval.

## 8. Owner decisions (2026-12-01)

| Request | Decision |
|---|---|
| D-1 Beta update | **Yes:** package E, ending with the 0.1.1 (code 3) build. The upload to Play and the rollout to testers stay separate approvals. Package E plan approved by the owner on 2026-12-01, including its text. |
| D-2 PR #142 notes | **Yes:** fix both in package E (the message when restock and mark are hidden because the pantry failed to refresh; the Edit Item in-flight exemption, R8). |
| D-3 External usability study | **Required for Slice 3 acceptance** (KAN-98/99 move from "public release" to the S3 gate). |
| D-4 Account lifecycle | **In parallel:** H (password recovery) and I (account deletion). |
| D-5 Categories | **Data model (b):** shopping entries get their own category (linked entries take it from the pantry item, free entries can get one). **DATA-03 texts approved:** Meat & deli / Fleisch & Wurst, Ready meals / Fertiggerichte, Bakery / Brot & Backwaren. Protein and Grains stay. |
| D-6 Rescope and deferrals | **Approved:** KAN-108 down to its two open criteria; KAN-113 to a one-page write-up of the practiced tiers; KAN-95 stays deferred; KAN-141 and KAN-142 deferred to Slice 4. Branch protection (android as a required check) is not changed without a separate approval. |
| D-7 Play closed test | Open: explained to the owner, decision pending. |
| D-8 iOS | **Go:** Apple Developer Program and a macOS CI budget (D1 option c). The owner enrolls (purchase); every macOS CI dispatch still needs a per-dispatch approval (global rule). |
| D-9 Branding | Open: explained to the owner, decision pending. |

