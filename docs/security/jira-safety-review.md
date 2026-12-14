# Jira integration safety review — 2026-11-09

Reference: PR #4, merged main `01b66239886d5ced543700bea356c5c26e728b4c`.
Review requested after merge. Fixes are isolated on `pantryflow/jira-safety-review`.
No live Jira issue was created, edited or transitioned for this review.

## Findings and changes

1. **Exact write intent was not enforced (medium).** Default argparse behavior
   accepted `--a` and `--app` as `--apply`. New regression cases reproduced this
   for creation, update and transition before correction. All parsers now reject
   abbreviations. A separate request-layer write gate is disabled by default and
   enabled only by the exact parsed boolean flag. Handler previews and validation
   failures have assertions that no mutation request is sent.
2. **Argument-error output bypassed redaction (medium).** Argparse echoed unknown
   arguments, including a synthetic secret in the reproducer, before the credential
   redactor existed. The parser now returns a fixed safe diagnostic. Existing
   selected-field output, configured-secret redaction, discarded HTTP error bodies
   and fixed unexpected-exception messages remain in place. Tests exercise each
   failure-output path and never use real credentials.
3. **Ambiguous write failures lacked actionable semantics (medium).** Network,
   malformed-response and 5xx failures could follow a committed Jira operation.
   Such outcomes now explicitly return `write_outcome_unknown` and instruct callers
   to inspect Jira before retrying. Requests are never automatically replayed.
   HTTP 429 preserves only a sanitized numeric Retry-After hint; no error body or
   raw header is emitted. Tests cover 400/401/403/404/409/429 and changed workflow
   availability between transition discovery and application.

## Limits that remain explicit

- This is not a transactional multi-agent write coordinator. It has no distributed
  lock, local writer lock, optimistic version precondition or idempotency ledger.
  Simultaneous creates can duplicate work; edits may be last-writer-wins. A read
  preflight cannot prevent a Jira project move racing the request. Current use
  should have one writer; stronger guarantees require a separate design.
- A successful account/project read does not prove mutation permission. Real write
  permissions and workflow validators remain untested without an authorized
  disposable issue. Fixture rejection tests establish client behavior only.
- Credentials exist in process memory and remain accessible to other code running
  under the same Windows identity. The CLI does not provide OS-level isolation.
- Normal issue content is intentionally returned to agents. Redaction covers the
  configured credentials and known encodings, not arbitrary unrelated secrets or
  every possible transformation of secret text. No raw response/header debugging
  should be added.

## Validation

`python -m unittest discover -s tools/jira -p test_*.py -v`: 22 tests pass locally.
The two reproducing tests failed against the original parser before the fix.
Windows/Linux fixture CI and the repository's existing required checks run on the
follow-up PR. Review source, tests and these limits together; a passing suite is
not proof of exactly-once semantics or blanket secret protection.

References: [Python argparse abbreviation behavior](https://docs.python.org/3/library/argparse.html#allow-abbrev),
[Atlassian rate limits and Retry-After](https://developer.atlassian.com/cloud/jira/platform/rate-limiting/).

Subsequent operational milestone: after PR #5 merged, the owner authorized a
disposable live write test. Create/update/transition/read-back passed on KAN-4;
concurrency debt is recorded as non-blocking KAN-5. See the separate
[operational validation record](../testing/jira-operational-validation.md).
The earlier live-write limitation above describes the audit's original scope;
concurrency and exactly-once limitations still apply.

## Update 2026-12-13 (KAN-5, fixture-only)

The "no local writer lock, optimistic precondition or idempotency ledger" limits above
describe the audit's original scope. KAN-5 (protect Jira CLI concurrent writers and
ambiguous retries) adds single-host coordination: a per-site/project write lock, a
SQLite operation ledger with keyed intent fingerprints, a single-use dispatch token at
the request layer, `--expected-updated` stale-edit detection, and local-only
`ops`/`reconcile`. Still true: no exactly-once delivery; no protection from other
hosts, other OS users, older checkouts, the Jira web UI or deleted local state; the
freshness check and the write are not atomic (Jira offers no compare-and-set); the
ledger is not a security boundary against the same OS user. This was verified with
fixture tests only; no live write was performed or claimed. Fix round 2 hardened
reconciliation and persistence: a canonical key-and-project read precedes every
comment read; "not applied" never uses a narrowing hint and fails closed on malformed
or inconsistent readbacks; an existing empty ledger file is never re-keyed; a
mutation counts as confirmed only on its documented status (201 create/comment, 204
update/transition); only issue keys and numeric IDs are persisted; a cooldown that
cannot be stored is an error, not silence. Fix round 3 closed two review findings:
negative evidence (absence, prior-marker recheck) now refuses on any possible marker
(quoted, embedded, inline, raw attribute, split or foreign-author copy) while positive
evidence still needs the exact final paragraph by the verified actor; and an unknown
that the owner judges unreconcilable can be retired locally with its own explicit
owner flag (`retired_unknown`, outcome still unknown), which releases unrelated
intents but permanently blocks the same change under any ID. Also: `reconcile
--apply` recovers a hot journal as the writer, lineage no longer stops at a
definitive rejection, and an unrecorded rejection is reported. Fix round 4 closed a
final-review finding: retirement of every kind now waits the same 15 minutes after the
attempt as "not applied", checked before any Jira read or ledger change, because
releasing the fence early let a delayed request of the attempt overwrite an unrelated
later write. That wait is a heuristic, not a guarantee that no delayed request can
still arrive. Retirement is the owner's judgment, not code proof that the operation is
unreconcilable: its readback also accepts a still-present target (`present`) and, for
a create, a readable project (`project_readable`). Negative evidence is still no proof
of absence: a create's search is limited to the configured project (a removed marker
label or an issue moved to another project is not seen), and paginated scans are not
atomic. Dated evidence, not a standing promise: `python tools/jira/run_tests.py`: 146
tests pass locally (2026-12-13, after fix round 4; 144 after round 3, 126 after round
2). See
[tools/jira/README.md](../../tools/jira/README.md).
