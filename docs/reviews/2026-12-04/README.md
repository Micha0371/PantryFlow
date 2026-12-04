# Codex account-deletion reviews — 2026-12-04

Reviews of package I-a (KAN-57 close-out). Earlier reviews of these specifications are in [`../2026-11-19/`](../2026-11-19/README.md).

- `codex-brief-v0.12.md`: the brief for the evidence review of v0.12.
- `specs-v0.12-evidence-review.md`: the Codex evidence review of v0.12 (`067790f..3b42306`), run by the owner on 2026-12-04, unmodified copy. Verdict **close with fixes**, with findings V12-1 to V12-5 (Medium) and V12-6 (Low). Version 0.12.1 responds to it:
  - **V12-1:** a fence that does not complete supplies no new generation proof; an earlier definitive proof stays valid. Fixed in the spec header, the §4.2 `57014` row and timeouts, D26 and the approval summary. The §5.1 mapping and pseudocode already said this.
  - **V12-2:** the explicit Bearer-scheme check is labelled a new requirement, not demonstrated (the probe only stripped an optional prefix). D01 lists the header cases. Round 4b's note is corrected.
  - **V12-3:** "cleanup does not run" becomes "24-hour cleanup not confirmed; overdue rows observed" in the spec, overview, summary, plan and hosted record. Option (a) gets four acceptance criteria, including concurrent flow creation; (b) and (c) get their conditions. **Not changed:** the query file `2026-12-04-hosted-flow-state-age.sql`, because it is the text the owner approved; the hosted record carries the corrected reading of its comment.
  - **V12-4:** overview §5 now separates a pre-deploy gate (including the hosted Auth version re-read), post-deploy checks on disposable fixtures (FV-B7 first) and an activation gate. Migration 00007 seeds the maintenance barrier paused (spec §2 item 2), so a deploy does not activate self-service deletion.
  - **V12-5:** the pool bound must hold across invocations and isolates before a blocking connection is taken, must not block reconciliation, takeover, drain or operator fences, and its review and D27 are pre-deploy gates.
  - **V12-6:** overview historical lists labelled; B4 scope, sequence steps 0 and 4, the summary's review line and mechanism A's provider-assumption qualification are updated.
  - **Also applied:** the ENSURE_ROW caveat from the supported-claims list (partitioning, inheritance or a deferred constraint needs a new review).
  - **Own refutation pass (sonnet) on the fix diff:** 3 Important, 5 Minor; applied in the same version. Pool bound at every user entry point (exempt fences bounded by admission); a maintenance resume never lifts the initial activation pause, and test fixtures unpause; FV-B7 first in the I-c list; the Auth version re-read labelled pre-deploy everywhere; the remaining two Bearer claims and the B4-1 row qualified; the activation sentence names which RPCs still run while paused.
  - **Owner decisions (v0.12.2, 2026-12-04):** OD-B7 option (a), conditional on its acceptance criteria; OD-B5a daily during the beta and always before a restore; 5-minute window confirmed. That settles the open dispositions Codex asked for.
