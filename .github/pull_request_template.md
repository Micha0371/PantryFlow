<!--
Fill in every section below; docs/process/risk-tiers.md lists them as mandatory. Text inside these
comments does not count. Where a section has nothing to report, write "None" and the reason.
The `pr-description` check reports a missing or empty section. After editing this text, rerun the
failed job in the GitHub UI; no push is needed.
-->

## Why and what changes

<!-- What changes and why, with the ticket by number and subject. -->

## Behavior and coverage

<!--
Describe the resulting behavior and link the relevant IDs in
`docs/testing/coverage-matrix.md`, or say why there are none.

For behavior changes, update the acceptance scenarios and regression tests in
this pull request. Identify any manual or deferred coverage explicitly.
-->

## Validation

<!--
The gates run and their results (commands, test counts).

Record the fast/database CI results and the Android run, which starts on its own when the
change reaches the app. If the head moved after a green Android run, record the result of
`node scripts/android-relevance.cjs --since <green> --head <head>` (docs/testing/README.md).
SDK or native dependency changes require the full harness, a fresh Android
build, and a physical-device smoke test. Include links and observed results.

Tests are independent (`docs/testing/test-independence.md`): no shared mutable state, no order, environment or timing dependence.
-->

## Checks not run

<!-- Each check that was not run, with its reason. -->

## Reviews

<!-- Who reviewed (role and model) and what is still open. -->

## Residual risks and open questions

<!-- Residual risks and open questions for the owner. -->

<!--
The line below applies while experiment B1 runs (docs/process/risk-tiers.md, "No PR until ready").
Replace the text in parentheses with a UTC time such as YYYY-MM-DDTHH:MMZ, and "none" with the PR number
and the owner's exception if another PR was open.
-->

B1: ready (UTC time the last required review finished); open PRs at opening: none
