**Verdict: close with fixes.** KAN-57 can be approved after the contradictions below are corrected and the open decisions have explicit disposition. No broad concurrency redesign or repeat feasibility round is needed.

Reviewed immutable range `067790f..3b423066432b6b9d3a07871b8e2a528d3f6b258e`, using committed documents and prototypes. No hosted access, probe execution, implementation, or Jira changes. Raw outputs outside the repository were not independently reviewed.

1. **V12-1 — Medium: preserve definitive generation evidence when a fence fails.**  
   [Spec §4.2, line 352](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-deletion-spec.md#L352) and [approval summary, line 33](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-12-04-kan57-approval-summary.md#L33) say a failed fence gives no generation outcome. However, the [authoritative mapping, line 465](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-deletion-spec.md#L465) correctly retains `not_committed` after a definitive deletion-RPC rejection, whatever the fence returns.

   **Required:** qualify every blanket statement: a failed fence gives account response 503 `unknown`; it supplies no new generation proof. Previously established definitive proof remains valid. On the ambiguous “anything else” path, an unsuccessful fence gives no generation outcome. Align the header, SQLSTATE rows, pseudocode, D26 and approval summary with that rule and §7.

2. **V12-2 — Medium: the probe does not demonstrate explicit Bearer-scheme rejection.**  
   [Round 4b, line 68](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md#L68) says the probe refuses a missing bearer itself. Its [header parser, line 67](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/testing/evidence/2026-12-04-fv4b-probe.ts#L67) merely strips a Bearer prefix when present. A bare JWT remains available for signature verification; the parser does not require the scheme.

   **Required:** distinguish the new production requirement from demonstrated probe behavior. Add explicit missing-header, bare-JWT, wrong-scheme and malformed-Bearer cases to implementation verification. The configured issuer and “any `getUser` error → 401” requirements are sound; the probe’s optional, request-supplied issuer and raw-Auth check remain experimental scaffolding.

3. **V12-3 — Medium: weaken the cleanup diagnosis and complete option (a)’s acceptance criteria.**  
   [Aggregate query, line 3](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/testing/evidence/2026-12-04-hosted-flow-state-age.sql#L3) equates old rows with cleanup being disabled. The [approval summary, line 21](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-12-04-kan57-approval-summary.md#L21) also describes those observed rows as holding a deleted user’s ID, although the aggregate cannot establish their ownership or deletion status.

   **Required:** say “24-hour cleanup is not confirmed; overdue rows were observed.” Disabled cleanup is one possible explanation, alongside failed cleanup or changed provider behavior. Reopening OD-B7 is justified.

   Option (a) is a reasonable recommendation, conditional on review. Its verification must cover:

   - Effective `SELECT`/`DELETE` privileges and any RLS restrictions.
   - Exact UUID targeting, with other users’ rows unchanged.
   - Cleanup failure rolling back the whole deletion transaction.
   - Concurrent flow creation: without an FK, deleting existing rows alone does not establish that a late flow-state insert cannot leave another orphan.

   Option (b) needs a defined period, scheduling and failure handling. Option (c) needs explicit owner acceptance and disclosure.

4. **V12-4 — Medium: make the boundary between deployment and activation explicit.**  
   The [I-c checklist, line 286](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-lifecycle-overview.md#L286) places runtime checks after deployment, including Resend and D26. That matches the owner’s decisions, but the documents do not clearly gate ordinary use on their results. The Auth version reread is also listed under post-deploy checks despite being required before deployment.

   **Required:** distinguish deployment for controlled verification from enabling self-service deletion. Before deployment, complete local implementation checks, review D26, resolve the chosen OD-B7 design and pool mechanism, and reread the hosted Auth version. After deployment, run the authorized hosted checks on disposable fixtures before enabling ordinary use. Keep FV-B7 in I-c as decided, with accepted ledger intent required before any deletion dispatch. Record OD-B7 and OD-B5a decisions—or explicit deferred gates—before presenting KAN-57 as fully settled.

5. **V12-5 — Medium: define the required scope of pool protection.**  
   [Spec §5.1, line 490](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-deletion-spec.md#L490) suggests rejecting calls while one is already in flight, but leaves coordination unspecified.

   **Required:** state that the bound must work across concurrent Edge invocations and isolates, before they consume blocked PostgREST connections. It must preserve necessary reconciliation and cleanup fences. A process-local flag would not satisfy it. The mechanism can remain KAN-58 work without blocking design approval, provided its review and D27 are mandatory gates. The measured pool observation is adequately qualified; API-only exploitability remains unproved.

6. **V12-6 — Low: remove stale current-status wording.**  
   The [overview, line 199](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-lifecycle-overview.md#L199) still calls D20/D21 “not run,” and line 209 says B4 does not prove Edge validation, despite later evidence. The [sequence, line 277](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-11-19-account-lifecycle-overview.md#L277) retains preimplementation FV dependencies now moved to I-c. The [summary, line 57](https://github.com/Micha0371/PantryFlow/blob/3b423066432b6b9d3a07871b8e2a528d3f6b258e/docs/planning/2026-12-04-kan57-approval-summary.md#L57) says the existing review brief is unwritten.

   **Required:** update these statements or label them historical. Mechanism A’s shared-bucket statement should also carry the provider-assumption qualification applied to B. The operative ISSUE_TICKET, two-device and D09 windows consistently say five minutes; historical references to two minutes are appropriate.

Claims checked and supported:

- **D25 is closed locally with the stated A3 qualification.** A1/A2 cover all three wrappers and relevant unrelated-FK controls. The handler reads structured diagnostics, so the absent non-English demonstration does not block this design.
- **ENSURE_ROW classification is sufficient for the specified ordinary table and immediate FK.** The prototype declares neither partitioning nor a deferred constraint. This is not a general guarantee for future partitions, inherited tables or deferred checks; such changes require review.
- **OD-B3:** local evidence supports five admissions per 24-hour window and the tested five-minute boundaries. The untested limit-before-pending combination is expressly identified.
- **FV-B4:** signature verification, real-token ageing, refresh timestamp behavior, logged-out-session rejection and SDK error differences are appropriately scoped.
- **FV-B8:** contention-dependent `55P03`/`57014`, measured invocation times and the local pool observation support the qualified claims.
- **Hosted evidence:** FK actions, privileges, absent `private` schema and recorded role settings support catalog claims. They do not prove execution, which generally remains correctly assigned to I-c.
