# Codex evidence review brief — account-deletion specification v0.12 (2026-12-04)

**For:** Codex, run by the owner. Earlier reviews of these specifications are in [`../2026-11-19/`](../2026-11-19/README.md). The last was the evidence review of round 3b and v0.11.4 (`b35392c`), which closed local feasibility except one open D25 extension.

## What to review
- **Immutable range:** `067790f..<head of pantryflow/package-i-a>`. The owner adds the head commit when starting the review. Review the files at that commit, not a working copy.
- **Changed specifications:**
  - `docs/planning/2026-11-19-account-deletion-spec.md` v0.12;
  - `docs/planning/2026-11-19-account-lifecycle-overview.md` v0.12.
- **New owner-facing summary:** `docs/planning/2026-12-04-kan57-approval-summary.md`. The owner closes KAN-57 (design approval) with it.
- **New evidence:**
  - `docs/testing/2026-12-04-account-lifecycle-feasibility-round4a.md`, local: the D25 extension `PF_DELETION_ACCOUNT_GONE`, unrelated-FK controls, OD-B3 limits and a prefix regression. Prototype: `docs/testing/evidence/2026-12-04-fv4a-deletion-protocol.sql`.
  - `docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md`, local: FV-B4 (fresh-token claims at the gateway and in a throwaway function), FV-B6 (limiter keying), FV-B8 (fence timeouts inside an invocation, pool behaviour). Probe: `docs/testing/evidence/2026-12-04-fv4b-probe.ts`.
  - `docs/testing/2026-12-04-hosted-deletion-read.md`, hosted read-only catalog: FV-B3, and the FV-B1, B9, B10 and B8 privileges and settings, plus an OD-B7 aggregate. Queries: `docs/testing/evidence/2026-12-04-hosted-deletion-read.sql` and `…-hosted-flow-state-age.sql`.
- **Plan and owner decisions:** `docs/planning/2026-12-04-package-i-a-plan.md`.
- **Raw outputs and scripts** stay outside the repository, on the owner's machine (`C:/pffv4/a/evidence/`, `C:/pffv4/b/evidence/`). The owner can supply them on request; the notes quote the relevant lines.

## Owner decisions in this version (not for re-litigation, but check that they are applied consistently)
- **OD-B3:** 5 admissions per user per 24 h; a **5-minute** in-flight window (v0.11.5 said 2 minutes).
- **Hosted "it runs" checks move to I-c**, the post-deploy package (FV-B1, B9, B10 runs, FV-B4 at the hosted gateway).
- **FV-B7** (Resend idempotency) moves to I-c.

## Questions
1. **Evidence versus claims.** Do rounds 4a and 4b and the hosted read support each v0.12 status exactly as worded? Look especially for:
   - anything shown locally but worded as hosted;
   - catalog evidence worded as "runs";
   - documentation claims worded as verified.
2. **D25 closure.** Is the D25 extension closed by round 4a as stated? Is the A3 gap (message-language independence not demonstrated) stated adequately, or does it block?
3. **ENSURE_ROW classification.** Is matching schema, table and constraint name through `GET STACKED DIAGNOSTICS` sufficient and correct, for example against inheritance, partitions or deferred constraints?
4. **Fence-not-completed rule (§4.2, §5.1).** Round 4b showed fences ending in `57014` or `55P03` at about 8 s under contention. Is the generalised rule (any fence error gives 503 `unknown` and no generation outcome on the "anything else" path) consistent with the mapping table and the ledger rules in §7?
5. **Fresh authentication (§3).** Are the new requirements complete and correct?
   - The function refuses a missing or non-Bearer `Authorization` itself.
   - Any `getUser` error gives 401.
   - `iss` is checked against a configured public URL.
   - The demotion of mechanism B's rate-limit advantage to a provider assumption.
6. **Pool protection (§5.1 open item, D27).** Is the observation correct, and is the requirement adequate as an open KAN-58 item? Or must it be designed before KAN-57 can close? Note the gap: v0.11.5 said the status request "shares the request rate limit", but no specified step counts it.
7. **OD-B7 reopened.** Is reading "cleanup does not run" from the hosted aggregate (9 rows, all older than 24 h) sound? Are options (a) to (c) and the recommendation (a) sound? What must (a) verify?
8. **Consistency.** Find contradictions between the spec, the overview, the approval summary and the plan, such as stale "2 min", "Open" statuses or FV statuses.
9. **I-c list.** Is the I-c post-deploy check list complete? Does anything else need to happen before deploy rather than after?

## Constraints
- No hosted access, no execution needed. The evidence was produced in disposable local stacks and one owner-approved read-only hosted catalog read.
- No implementation is authorized. KAN-58 (migration and function) and KAN-59 (deploy) are separate.

## Requested output
- A verdict: **close** (KAN-57 can be approved), **close with fixes**, or **request changes**.
- Findings numbered `V12-1`, `V12-2` and so on, each with a severity (High, Medium, Low), a line link at the reviewed commit, and what is required.
- A short list of the claims you checked and found supported.
