# Ticket effort metrics (pilot)

A small record of estimated versus actual effort per ticket, to find out whether calibrated estimates beat first guesses. It changes nothing in the app, the beta or CI.

File: [`ticket-effort.csv`](ticket-effort.csv). From package E on, one row per ticket and one row per package (owner, 2026-12-01); a package of one ticket has one row (owner, 2026-12-06). Package D, the dry run, has only a package row.

## Fields

| Field | Meaning | Source |
|---|---|---|
| `ticket` | Jira key (e.g. KAN-153) | Jira |
| `package` | Work package (e.g. E) | plan |
| `category` | Feature, Bug, Security, UI or Infrastructure; may be extended (for example Docs) when a ticket fits none (owner, 2026-12-06) | plan |
| `complexity_estimate` | The estimate, e.g. "~2 h" | owner, in the plan |
| `estimate_recorded_at` | When the estimate was written down | plan commit |
| `calibration_sample` | `yes` only if the estimate was recorded before implementation started | rule below |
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

- **Estimate first.** The estimate goes into the plan, with its date, before the first implementation dispatch. A row with an estimate given later gets `calibration_sample = no`, because hindsight biases it.
- **Cycle time is not work time.** A PR open overnight is not eight hours of work; human effort and agent runtime are recorded separately for that reason.
- **Human minutes come from the owner.** Git and Jira can't see thinking or review time. When the owner gives one figure for a package, it goes in the package row and the ticket rows stay empty.
- **Tickets sharing a PR** have the same `cycle_done` (the merge). Their implementation window (first dispatch to approved review) goes into `notes`.
- **Agent runtime** is measured from transcript timestamps: each subagent's working spans (first to last timestamp, minus waits between resumed rounds) plus the controller's turns that implement or fix (for example a script it writes or a CI fix). Where a review has no transcript, the time from dispatch to verdict is used. Rows before KAN-197 summed subagent runtimes only, without the controller's work and without removing idle time between rounds, so they are not directly comparable with later rows.
- **When:** the agent fills its fields after the merge and asks the owner for `human_effort_min`.
- **Sample size:** start with 15–25 completed tickets with `calibration_sample = yes` for descriptive statistics. That is not enough for accurate forecasts per category.

The first row (package D) is a dry run of the collection, not a calibration sample.
