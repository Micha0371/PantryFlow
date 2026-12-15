# Ticket effort metrics (pilot)

A small record of estimated versus actual effort per ticket, to find out whether calibrated estimates beat first guesses. It changes nothing in the app, the beta or CI.

File: [`ticket-effort.csv`](ticket-effort.csv). From package E on, one row per ticket and one row per package (owner, 2026-12-01); a package of one ticket has one row (owner, 2026-12-06). Package D, the dry run, has only a package row.

## Fields

| Field | Meaning | Source |
|---|---|---|
| `ticket` | Jira key (e.g. KAN-153) | Jira |
| `package` | Work package (e.g. E) | plan |
| `category` | Feature, Bug, Security, UI or Infrastructure; may be extended (for example Docs) when a ticket fits none (owner, 2026-12-06) | plan |
| `complexity_estimate` | The estimate, e.g. "~2 h, range 1-3.5 h of active agent runtime"; a size label alone (S, M, L) is not an estimate | agent proposes, owner approves, in the plan (tier L: the start message) |
| `estimate_recorded_at` | When the estimate was written down | plan commit (tier L: the time of the start message) |
| `calibration_sample` | `yes` only if the estimate was recorded before the first implementation dispatch or edit | rule below |
| `human_effort_min` | The owner's active minutes (thinking, reviewing, deciding, phone checks) | owner, at closure |
| `agent_runtime_min` | Minutes agents and Claude Code work on implementing the item, fixes included: subagent runtimes (implementers, reviewers, fixers) plus the controller's own implementing work. Idle time of a resumed agent between rounds and parallel supporting jobs (drafts, briefs, side reports) do not count (owner, 2026-12-06) | subagent transcripts, session transcript |
| `cycle_start` | Start of implementation (first commit or dispatch) | git |
| `cycle_done` | Merge to main (owner, 2026-12-06: the merge go comes at an unpredictable time; rows before KAN-197 used Fertig if later) | GitHub |
| `rework_count` | Correction cycles (fix rounds, review fix waves, CI fixes) | SDD ledger, git |
| `rework_causes` | One short cause per cycle | SDD ledger |
| `acceptance` | Gates passed: test gate counts, integration, Maestro, CI | test output, CI |
| `scope_change` | none, minor or substantial | plan history |
| `excluded_wait_min` | Minutes of usage-limit waits (token resets) inside the cycle, logged as pauses with start and end; they don't count as cycle time. Environment delays (a hung build, a broken emulator) do count and go into `notes`. Empty where pauses weren't logged | SDD ledger |
| `notes` | Anything that affects comparability | — |

## Rules

- **Estimate first.** Every package, whatever its tier or kind, gets an estimate with the time it was written before the first implementation dispatch or edit: in the plan, or for tier L in the message that asks the owner to start ([risk tiers](../process/risk-tiers.md), 2026-12-13). A row with an estimate given later, or none, gets `calibration_sample = no`, because hindsight biases it.
- **Cycle time is not work time.** A PR open overnight is not eight hours of work; human effort and agent runtime are recorded separately for that reason.
- **Human minutes come from the owner.** Git and Jira can't see thinking or review time. When the owner gives one figure for a package, it goes in the package row and the ticket rows stay empty.
- **Tickets sharing a PR** have the same `cycle_done` (the merge). Their implementation window (first dispatch to approved review) goes into `notes`.
- **Agent runtime** is measured from transcript timestamps: each subagent's working spans (first to last timestamp, minus waits between resumed rounds) plus the controller's turns that implement or fix (for example a script it writes or a CI fix). Where a review has no transcript, the time from dispatch to verdict is used. Rows before KAN-197 summed subagent runtimes only, without the controller's work and without removing idle time between rounds, so they are not directly comparable with later rows.
- **When:** the agent fills its fields after the merge and asks the owner for `human_effort_min`. The rows go into that day's single metrics PR, which collects every package closed that day; the dashboard refresh follows its merge ([risk tiers](../process/risk-tiers.md), "Package close", 2026-12-14).
- **Metrics-only packages get no rows.** A package that only carries other packages' rows into the daily metrics PR and refreshes the dashboard records nothing of its own; recording it would add one row per metrics PR (owner, 2026-12-15).
- **Sample size:** start with 15–25 completed tickets with `calibration_sample = yes` for descriptive statistics. That is not enough for accurate forecasts per category.

The first row (package D) is a dry run of the collection, not a calibration sample.
