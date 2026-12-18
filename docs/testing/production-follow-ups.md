# Production follow-ups

Checked against code and dated release evidence on **2026-12-04**; every ticket status re-checked against live Jira on **2026-12-15** (KAN-301). Owner: repository maintainer Micha0371. Jira owns acceptance criteria and work status; this index preserves the PF aliases used by earlier records. Internal PF labels are not Jira keys.

The invited Android beta has its own [completed entry checklist](../release-readiness/2026-11-21-beta-entry-checklist.md). Its sign-off does not close public-launch or iOS gates. [Release position and documentation map](../README.md).

| Follow-up | Jira and boundary |
| --- | --- |
| PF-AUTH-001 — Recovery qualification | [KAN-56](https://michaelwuerthner.atlassian.net/browse/KAN-56): implementation is delivered (KAN-54/55); hosted delivery and physical warm/cold-start acceptance passed on Android with the Play build 0.1.4 (6) (KAN-56 Fertig, [record](2026-12-16-kan-56-hosted-recovery.md)). The next release check repeats S2 and S4 on its build (owner decision D6); iOS stays with KAN-47. Follow-ups KAN-196/197 are done. |
| Account deletion | [KAN-58](https://michaelwuerthner.atlassian.net/browse/KAN-58), [KAN-59](https://michaelwuerthner.atlassian.net/browse/KAN-59): KAN-57 design approved; implemented (KAN-58), deployed and activated on hosted on 2026-12-15 ([activation record](2026-12-15-kan59-activation.md)); the KAN-59 qualification is closed (Fertig). Public readiness of deletion is part of KAN-78. |
| PF-DATA-001 — Populated migration and restore | [KAN-67](https://michaelwuerthner.atlassian.net/browse/KAN-67): empty resets do not establish populated upgrade/restore safety. Hosted remains documented non-production; every hosted change requires its own approval and drift checks. |
| Authorization and PF-PREMIUM-001 | [KAN-65](https://michaelwuerthner.atlassian.net/browse/KAN-65): review unused premium disposition and historical flags; never reset them automatically. The local findings KAN-200 (excess grants) and KAN-201 (fixture-scoped retention tests) are done; local review does not close hosted acceptance. |
| PF-EMAIL-002 — Sender operations | [KAN-66](https://michaelwuerthner.atlassian.net/browse/KAN-66): review DMARC/reporting and operational risks; the historical sender-authentication record does not establish today's configuration. |
| Native accessibility | [KAN-64](https://michaelwuerthner.atlassian.net/browse/KAN-64): physical TalkBack/VoiceOver acceptance; implemented EN/DE and layout fixes do not close this gate. |
| Android regression and release decision | [KAN-75](https://michaelwuerthner.atlassian.net/browse/KAN-75), KAN-76/78/79; CI enforcement remains KAN-108 and lifecycle qualification KAN-118. No new release/tag is validated while required runs are pending. |
| PF-IOS-001 | [KAN-47](https://michaelwuerthner.atlassian.net/browse/KAN-47), KAN-68–70/101: deferred; Android/Windows evidence does not establish iOS build, device or VoiceOver readiness. |
| Session storage | [KAN-117](https://michaelwuerthner.atlassian.net/browse/KAN-117) (deferred): record the mobile storage threat-model decision before public release. |

Completed prerequisites remain dated evidence: [PF-SDK-001](../sdk-upgrade/PF-SDK-001.md), [PF-EMAIL-001 sender verification](../release-readiness/2026-11-10-email-authentication.md), [PF-DB-001 baseline adoption](hosted-baseline-adoption.md#execution-record--2026-11-11), [PF-I18N-001 / KAN-44](coverage-matrix.md), and legacy scaffold removal (KAN-112). Historical fixture cleanup did not authorize removing the owner's retained manual-test data. The hosted-only RLS auto-enable helper/event trigger was an accepted baseline exception, not authorization for later schema changes; future hosted operations retain both before and after snapshots.
