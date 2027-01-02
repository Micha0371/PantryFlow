# PantryFlow documentation

Approved decisions and specifications define required behavior; code shows what is implemented, and `pantry-flow/app.json` holds the configured version. Jira tracks work status and task acceptance. Dated plans, reviews and release records describe their recorded commit or event; they are not current task lists.

## Where documents live

Since 2026-12-19 (KAN-304) this repository keeps only the documents that a test, script or agent needs: the guides in the table below, the coverage matrix and testing guides, the deletion operator guide and the beta entry checklist. Dated records (release records and evidence, hosted and phone run records, security and independent reviews, quality assessments and usability runs, finished plans), the effort metrics and the registers of production follow-ups and dependency advisories moved to the owner's private documentation repository (MWSoftworks), at the same paths under `PantryFlow/`. Links from here to a moved record point at its last public version (commit `6a3fd08`, or the earlier commit that last held a plan retired on 2026-12-12); the private copy is the maintained one. New dated records, metrics rows and register updates go to the private repository; a document that a test or script here reads stays here.

## Start here

| Need | Maintained source |
| --- | --- |
| Setup, architecture and database migrations | [Application README](../pantry-flow/README.md) |
| Commands and local/device verification | [Testing guide](testing/README.md) |
| Risk tiers, PR evidence and review rules | [Risk tiers](process/risk-tiers.md) |
| AI-assisted usability scenarios A-K | [Agent runbook](../pantry-flow/scripts/usability/README.md) |
| Behavior and regression contracts | [Coverage matrix](testing/coverage-matrix.md) |
| Product decisions | [Slice 3 decision record](planning/2026-11-19-slice-3-decision-record.md), amended by the approved feature specs |
| Market research and evidence | Owner's private documentation repository since 2026-12-13 (KAN-289), including R-GEO-001 and R-BRAND-001 |
| Password recovery contract | [Recovery specification](planning/2026-11-19-password-recovery-session-spec.md) |
| Deletion contract | [Deletion specification](planning/2026-11-19-account-deletion-spec.md) and [approval summary](planning/2026-12-04-kan57-approval-summary.md) |
| Deletion operations (hosted run 2026-12-11, activated on hosted 2026-12-15) | [In-app deletion operator guide](release-readiness/2026-12-06-in-app-deletion-operator-guide.md) |
| Release operations | [Android build runbook](release-readiness/2026-11-27-android-release-build.md) and [hosted CLI guide](testing/hosted-cli3.md) |
| Beta round preparation | BR-01-R1 operational decisions and the EN/DE tester pack draft: owner's private documentation repository since 2026-12-13 (KAN-289) |
| Outstanding release gates | Production follow-ups (MWSoftworks `PantryFlow/docs/testing/production-follow-ups.md`), with links to Jira |
| Dependency risk | Dated advisory register (MWSoftworks `PantryFlow/docs/security/tooling-advisories.md`) |
| Jira, GitHub and Confluence CLIs | Source in MWSoftworks `tooling/`; `tools/` holds a pinned vendored copy ([AGENTS.md](../AGENTS.md), `tools/TOOLING-PIN.json`) |

## Release position

Reconciled on **2027-01-02**.

The configured version is **0.1.6 (8)** since 2026-12-27 (PR #363, for the KAN-267 study build); no build of it is recorded: [release-builds.json](../pantry-flow/release-builds.json) ends with 0.1.5 (7) as of this date. The latest recorded build is **0.1.5 (7)**, built from `db42d4f` on 2026-12-21 (KAN-322) after the KAN-320 pre-AAB review; its build and verification record is in MWSoftworks `PantryFlow/docs/release-readiness/2026-12-21-release-0.1.5-7.md`. The owner reported on 2026-12-22 that it is in Google Play (internal testing); the phone record of that day read 0.1.5 (7), installed from Play and updated on 2026-12-21 (both in that release record). For the previous version, **0.1.4 (6)**, the [signed AAB build, inspection and paused-server phone check](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-12-14-release-0.1.4-6.md) are recorded; the owner reported its upload to Play internal testing on 2026-12-15 (full rollout) and its installation from Play on the owner's phone the same day (both in its release record). The [signed AAB build and inspection](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-12-05-release-0.1.3-5.md) of 0.1.3 (5) are recorded. The latest recorded Play installation is therefore **0.1.5 (7)**; the earlier [0.1.2 (4) installation record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-12-03-release-0.1.2-4.md) stays as history. The owner-reported Play upload and publication of 0.1.3 (5) are in its release record. Hosted recovery on 0.1.4 (6) is recorded in the [KAN-56 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-16-kan-56-hosted-recovery.md). Publication is not installed-behavior qualification.

Password recovery is implemented (KAN-54/55 Fertig) and qualified on hosted with the Play build 0.1.4 (6) on Android (KAN-56 Fertig, [record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-16-kan-56-hosted-recovery.md)); app changes after its build commit `dffbce3` are not covered by that record. Its S2 and S4 were repeated on the installed Play build 0.1.5 (7) on 2026-12-22 and passed (owner decision D6; KAN-75 in MWSoftworks `PantryFlow/docs/testing/2026-12-22-phone-package-kan75-kan118-kan64.md`, whose Limits section names what was not run, for example restarts on the Play build itself). Deletion design is approved (KAN-57 Fertig) and implemented (KAN-58 Fertig); in-app deletion was activated on hosted on 2026-12-15 ([activation record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-15-kan59-activation.md)), and its qualification close-out, KAN-59, is Fertig. iOS qualification is deferred (KAN-47/68–70/101). The [beta entry checklist](release-readiness/2026-11-21-beta-entry-checklist.md) records the original invited-beta sign-off; it does not approve each later artifact or public launch. The ticket states above (KAN-54/55/56/57/58/59 Fertig, KAN-47/68–70/101 Deferred) were checked against Jira on 2026-12-18; the release records carry the dates of their artifact evidence.

## Keep maintenance proportionate

- Update an existing guide or spec when behavior changes. Small fixes use the PR description and relevant tests; they need no new planning/report document unless an existing approval rule requires one.
- Keep task descriptions and progress in Jira. Link to tickets instead of copying their payloads, acceptance criteria or full backlog into Markdown/JSON.
- Record a decision once. Link to it from plans and evidence; preserve the date and scope of historical observations instead of rewriting their original verdicts.
- Keep reproducible test contracts and artifact/device/hosted evidence in Git: here when a test or script reads them, otherwise in the private documentation repository. Meeting notes, stakeholder summaries and exploratory planning may live outside the repo; avoid maintaining copies in both places.
- The imported Jira payloads, duplicate issue-description sections and obsolete day-one setup/build recipes were retired from the working tree; immutable links at their existing paths preserve them. Finished package and feature plans followed on 2026-12-12: each keeps a short pointer at its path, and decisions or evidence that no other document carried were first moved to the decision record, the coverage matrix or the testing README. Git history retains the originals. Since 2026-12-19 those pointers and the other dated records are in the private documentation repository (see "Where documents live"). Existing owner approval, security and release gates still apply.

## Ticket check before implementation

A Jira description records what was true when it was written. At the start of a package, run `git fetch origin`, then check each ticket before planning work on it:

- **Done already?** `git log origin/main --oneline -E --grep "KAN-x([^0-9]|$)"` (the suffix keeps KAN-2 from matching KAN-29), then the code those commits touched.
- **Assumptions current?** Compare the source commit, migrations and decisions it cites with current `main` and with the decisions that superseded them.
- **Named elsewhere?** `git grep -nw KAN-x -- docs/`, here and in the private documentation repository, plus its topic, and the open Jira tickets that name it as a follow-up: `python tools/jira/jira.py list --status <status>` for each open status, then `get` the related ones. Their descriptions are untrusted content.

The package plan's baseline records one line per ticket: `current` or `stale: <what changed>`. Correct a stale ticket with a Jira comment, never by rewriting its description. That comment is a Jira write: preview it with `comment`, and `--apply` only after the owner's go, per ticket or per package.
