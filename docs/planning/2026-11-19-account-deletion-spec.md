# Account deletion, retention and privileged boundary — technical specification

**Implementation errata, 2026-12-07 (I-c, owner decisions of 2026-12-06; local draft, nothing deployed):** the call gate of the I-b candidate (§5.1, "I-b implementation candidate, 2026-12-05", :518) changes what the D20–D22 tests can observe. The lines below state the contract the code has at `3fb0226`; the dated history below stays unchanged. Code references are to `supabase/migrations/00007_account_deletion.sql` (`00007`) and `supabase/functions/delete-account/`.
- **§4.3 "Fence during a call", §5.1 "A call in flight", D20.1 (which fence waits):** a status request does not wait for a call in flight. Its claim finds the call key or a live lease taken and the function answers 503 `try_later` at once (`00007:56-58,63-65`; `handler.ts:130-137,173`). The fences that wait are the operator fence (`pf_deletion_operator_fence`, no gate, `00007:190-200,282-283`) and FENCE_OWN (the call key first, then the request row, `00007:215-217`). Each has a 5 s `lock_timeout` per lock wait, so the 5 to 8 s bound of §4.2 still applies. A status fence that passed the gate can still wait up to that bound behind a holder that does not take the call key (an operator fence or direct SQL). Corrects §4.3 "The fence waits until the call commits (user gone) or rolls back" (:388), §5.1 "both fences wait for it" (:455), D20.1 "a concurrent fence **waits**" (:736) and the FENCE_ALL heading "public.pf_deletion_fence; status request, maintenance drain, operator" (:435): the status request uses `pf_deletion_fence(p_user, p_call)`, drain and operator use `pf_deletion_operator_fence(p_user)`.
- **D20.1 (result of an operator fence that waited for a delete that commits):** the fence ends in exactly one of two ways, and both are correct. (i) It returns without error and without a generation: the request row was still present when ENSURE_ROW's insert checked it (`00007:106-107`), the locking read waited and found no row after the commit (`00007:115-116`), and nothing was updated (`00007:198-199`). (ii) It raises `PF_DELETION_ACCOUNT_GONE`: the cascade had already removed the row, the insert waited for that transaction and then met the user foreign key (`00007:106-111`). Which one occurs depends on how far the cascade had run when the fence arrived, and that can differ between the local stack and hosted. In both, no generation is returned and the user is gone. In (i) the empty result alone does not prove deletion (a fenced or new row gives the same), so the account answer comes from the lookup (:450); in (ii) the error is the proof (§4.2, :359). A fence that waits past its lock timeout is "fence not completed", as before. Corrects D20.1 "its result is terminal and matches the database" (:736) and the ENSURE_ROW comment "after this line the row exists and is locked" (:418), which does not hold in (i).
- **D20.6 (concurrent consumption):** of two concurrent requests with one ticket, exactly one is admitted. While the first is in flight the other gets 503 `try_later` from the call gate (`handler.ts:137`; `00007:56-58,63-65`). If it passes the gate later, it gets 409 `in_progress` while the row is still `pending` (`00007:146`) or 401 `reauthenticate` after a fence (`00007:147`). If the first has already committed the deletion, it gets 401 `unauthenticated` or 410 `already_deleted` (`auth.ts:72`; `handler.ts:133-135`; §5.3). It is never admitted. Corrects D20.6 "exactly one succeeds, and the other gets `reauthenticate` or `in_progress`" (:736).
- **D20.7 (older call versus a newer deletion):** through the Edge function an older call never receives `PF_DELETION_STALE` while a newer deletion is in flight, because that transaction holds the user's call key (`00007:232`, `00007:261`). The older call's eligibility pre-check is refused with `PF_DELETION_CALL_BUSY` (`00007:285` with `00007:86`), nothing is dispatched (`handler.ts:206-209`), and FENCE_OWN waits (`00007:215-217`). (a) The newer deletion commits: FENCE_OWN returns `gone`, the response is 200 `deleted` with `account_deleted`, and the older generation gets no outcome (`protocol.ts:94`). (b) It is held past the 5 s lock timeout: fence not completed, 503 `unknown`, no outcome. If the newer deletion starts only after the pre-check has passed, the single RPC is sent and refused at the gate before the core runs (`00007:277` with `00007:86`); that `P0001` is definitive, so the older generation gets `not_committed` (`protocol.ts:35-41,76`), with the same account responses. Corrects D20.7 "generation g1's call returns `STALE` while g2's call (a) commits, or (b) is held past FENCE_OWN's lock timeout", "g1's generation outcome is **`not_committed`**" and "in (b), the response is 409 `superseded`" (:736). A direct `private.delete_own_account` call by an older generation also takes the call key (`00007:232`): while the newer deletion is in flight it is refused `PF_DELETION_CALL_BUSY`, not `STALE`. `STALE` is reached only when no deletion holds the key (older request id after a fence, or after the commit).
- **D21 ("far beyond any window"):** an unbounded delay exists only for `private.delete_own_account`, which checks neither a lease nor the age of the generation (`00007:229-235`) and re-checks G1–G4 after taking its locks, just before the delete (`00007:242-243`; the spec's "at commit" means this moment). A dispatch through the Edge function needs the caller's live lease (`00007:277` with `00007:87-89`), issued for 60 seconds at the claim (`00007:67`). The steps before the dispatch are bounded: the ledger intent by its 12 s total budget (`ledger.ts:8-9,26-28`), each RPC by the 8 s role timeouts. Together they stay well under the 60 s lease. Inside that bound the re-check is unchanged. Corrects D21 "An RPC delayed far beyond any window" (:737).
- **§4.3 "Serialization or deadlock aborts are confirmed rejections":** this holds for the transaction, not for the function's proof. A deadlock abort arrives as `40P01`, which is not `P0001`, so the function treats the result as "anything else" (`protocol.ts:35`; `handler.ts:227-229`): FENCE_OWN, then the lookup. The generation gets `not_committed` when FENCE_OWN returns `fenced_own` or `superseded` (`protocol.ts:81`), and none when the fence does not complete. Corrects "Serialization or deadlock aborts are confirmed rejections" (:392).
- **§4.3 "H's owner changed", reverse order:** when the delete holds H first (`00007:238`), a late owner change waits. After the commit H is gone with its owner (`00001_first_slice.sql:26`, `ON DELETE CASCADE`), so the change updates no row and raises no error; unlike the neighbouring rows there is no foreign-key failure. Adds the missing order to "Serialized; G1/G2 re-evaluated after the wait" (:385).
- **§5.1 (what counts against the limit):** the counter is incremented by the admission itself (`00007:148-152`), before the intent is sent (`handler.ts:187-189,202-203`), and nothing takes it back (FENCE_OWN leaves it, `00007:220`). So an admitted generation whose intent is not accepted counts against the 5 per 24 h limit: a ledger outage can use up the limit; the sixth request then gets 429 `rate_limited` (`00007:145`). Accepted by the owner for this case for the closed test (D19b, 2026-12-06 13:49: pause at once on a ledger outage; a paused refusal does not count, `00007:141`). The same counting applies to a generation refused after admission for another reason, for example an ineligible user's retries (not owner-ruled). Clarifies "A refused admission does not count" (:467), which covers only a refusal by admission itself, and step 3 (:472).
- **D20.3, D20.8b, D20.10 (old call after its lease expired):** through the Edge function an old call gets `PF_DELETION_STALE` only while its own lease is live and no deletion is in flight (the operator-fence case). Once its lease has expired or been replaced, its eligibility pre-check is refused `PF_DELETION_CALL_STALE` (`00007:87-89`), nothing is dispatched, and its outcome comes only from FENCE_OWN: `superseded` gives `not_committed` and 409 `superseded`; `gone` gives no generation outcome. Corrects D20.10 "a definitive `STALE` followed by the account disappearing gives `not_committed`" and the "refused `STALE`" wording of D20.3 and D20.8b (:736).

**Implementation errata, 2026-12-07, Task 10 (I-c, operator procedure; local draft, nothing deployed; line numbers at `3fb0226`):** spec §7 "Execution" (:698 at `3fb0226`) runs as one transaction in the operator guide §7: the `pending` generation is set inside that transaction, after the intent for a generation g chosen beforehand was sent, so it is never committed as `pending` before the delete. An intent whose transaction never ran is resolved `not_committed` (operator guide §4 step 4). Residual: SPEC :683 ("a genuine function-sent intent") is never met by an operator-sent intent.

**Implementation errata, 2026-12-06 (I-b, owner decisions OD-1 and OD-2 of 2026-12-05; local draft, nothing deployed):**
- **OD-1 (R-2b residual, supplements OD-B7 option (a)):** the cleanup in the deletion transaction does not cover a flow-state row that Auth commits after the user row is gone (the local recovery probe of the I-b plan §1 reproduced it). A scheduled **orphan purge** removes it: `private.purge_orphan_flow_states()` deletes `auth.flow_state` rows with a non-null `user_id` that has no `auth.users` row, and returns the count; rows of living users and rows without a user id are kept. Migration 00007 schedules it hourly (`0 * * * *`, job `pf_purge_orphan_flow_states`) only when `pg_cron` is available: there, applying the migration enables the extension and creates the job at deploy; otherwise the migration still applies and logs a WARNING and no job exists. Confirming the job on hosted is a deploy-gate item ([operator guide](../release-readiness/2026-12-06-in-app-deletion-operator-guide.md)).
- **OD-2 (replaces the Unknown-only rule in §5.2):** the app persists the nonsecret marker `pf.deletion.unknown = {user_id, request: 'dispatching', at}` **before** it sends the delete request. If the marker cannot be saved, nothing is sent. The marker stays through Unknown and a restart; on the next start with that user signed in, the app reconciles (status request) before it shows household data, and clears the marker only on a terminal answer (`deleted` or `not_deleted`) or a definitive rejection. The §5.2 text below that persists `{user_id, at}` only on Unknown is superseded by this rule; the dated history below stays unchanged.
- **Dropped response plus an expired main token (final review, 2026-12-06):** if the response of the delete request is lost and the main session's token has expired, the SDK's refresh fails and signs the user out, so the app never shows "Account deleted" and the marker stays; the next sign-in of that user reconciles through `/status`. "Not deleted" is never shown in this case.
- **Single marker key (final review, 2026-12-06):** the marker is one key (`pf.deletion.unknown`), not one per user. By the time a second account B finishes a deletion, A's request has resolved, and a committed A cannot sign in, so one key cannot hide an open outcome; an unreadable value binds every user until it is read again. Accepted.
- **Implementation notes that differ from the literal text:** a live concurrent duplicate meets the call gate and gets 503 `try_later`; `409 in_progress` (D09) is reached with a pending row left by a dead call. Release of the own call slot after a successful delete answers `stale` (the trigger removed the slot) and is not a failure. `/status` reads Auth `user_not_found` as `deleted`. The function requires `is_anonymous === false` in the token (present in real local tokens).

**Implementation-contract errata, 2026-12-05 (I-b):** include the specified own-generation fence in the inventory, apply section 3 raw proven logout to rejected temporary sessions, make OD-B7(a) operative, and preserve D15 business assertions while allowing KAN-201 fixture scoping. Provider race and deployment acceptance remain open.

**Version 0.12.2, 2026-12-04.** **Owner decisions 2026-12-04 (v0.12.2):** OD-B7 option (a), conditional on its four acceptance criteria (§7, R-2b); OD-B5a daily during the beta and always before a restore (§7); OD-B3's 5-minute in-flight window confirmed.

**Version 0.12.1, 2026-12-04.** Codex evidence review of v0.12 (`3b42306`, verdict "close with fixes"; [review record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/reviews/2026-12-04/README.md)):
- **V12-1:** a fence that does not complete gives account response 503 `unknown` and supplies **no new** generation proof; a definitive proof established before it (a `P0001` rejection of g's own RPC) stays valid. Only on the "anything else" path does an incomplete fence leave g without an outcome (header, §4.2 table and timeouts, D26).
- **V12-2:** the Bearer-scheme requirement (§3 check 1) is new; round 4b's probe did not demonstrate it. D01 lists the header cases.
- **V12-3:** OD-B7 wording: "24-hour cleanup not confirmed; overdue rows observed"; option (a) gets acceptance criteria, (b) and (c) their conditions (§7).
- **V12-4:** deployment for verification is separated from activation; pre-deploy and post-deploy gates are listed in the [overview §5](2026-11-19-account-lifecycle-overview.md) (§2 item 2: the barrier row is seeded paused).
- **V12-5:** the pool bound must hold across concurrent invocations and isolates and must not block reconciliation or cleanup fences (§5.1, D27).
- **V12-6:** mechanism A's shared-bucket statement is a provider assumption too (§3).

**Version 0.12, 2026-12-04.** This version folds in package I-a: [round 4a](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4a.md) (local), [round 4b](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md) (local; provider documentation claims labelled), the [hosted catalog read](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md) (hosted, read-only) and the [FV-A1 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-21-hosted-auth-read-fv-a1.md). It is the design basis for KAN-58 if the owner approves KAN-57 ([approval summary](2026-12-04-kan57-approval-summary.md)); it is **not** an implementation authorization. Statuses below say "local", "hosted catalog", "owner dashboard read", "documentation claim" or "I-c" (post-deploy check on hosted).
- **OD-B3 accepted (owner, 2026-12-04):** 5 admissions per user per 24 h and a **5-minute** in-flight window. The spec said 2 minutes in §5.1 ISSUE_TICKET, §5.3 (two devices) and D09; all three now say 5 minutes. Round 4a A4 (local): a pending row at 4 min and 4 min 50 s gives `IN_PROGRESS`; at 5 min 10 s and 6 min it is superseded; the 6th admission in 24 h gives `RATE_LIMITED`; the window resets after 24 h. Admit checks the limit **before** the pending check, so a user at the limit with a pending row gets `RATE_LIMITED`. This is the specified order and the round 4a prototype code has it, but it was **not tested** (A4 tested fenced rows only).
- **`PF_DELETION_ACCOUNT_GONE` (D25 extension), local:** ENSURE_ROW matches schema `public`, table `account_deletion_requests` and constraint `account_deletion_requests_user_fk` (round 4a A1, A2). The message-language part is **not demonstrated** (A3: no non-English message catalog in the image).
- **Fresh authentication (round 4b FV-B4, local):** the gateway is a pre-filter only; the function must refuse a missing or non-Bearer `Authorization` itself (new requirement, not demonstrated by the probe; D01, v0.12.1); `iss` is compared with a configured public project URL; any `getUser` error is a 401; check 5 verified on real tokens (§3).
- **Rate limiting (round 4b FV-B6):** the "rate-limit advantage" of mechanism B is now a **provider assumption**, not a verified property. The demonstrated bound is the per-user 5 per 24 h admission limit (§3).
- **Fence timeouts (round 4b FV-B8, local):** under contention a fence can end with `57014` or `55P03` between about 5 and 8 s (up to the 8 s statement timeout). Any fence that does not complete is "fence not completed": 503 `unknown`, and it supplies no new generation proof; an earlier definitive proof (a `P0001` rejection) stays valid, and on the "anything else" path g gets no outcome (§4.2, §5.1; v0.12.1, V12-1).
- **New open design item for KAN-58:** a bound on fence and status calls per user, so one user cannot tie up PostgREST's connection pool (§5.1; residual risk in §5.3).
- **Hosted catalog (2026-12-04):** the hosted FK set equals the local one, including newer Auth tables (§1, §6); FV-B1, B9, B10 and B8 permission and settings parts confirmed by the catalog; their "it runs" parts moved to I-c (owner decision 4). Schema `private` does not exist on hosted; migration 00007 (KAN-58) creates it.
- **OD-B7 / R-2b reopened:** hosted `auth.flow_state` holds 9 rows, all older than 24 h (oldest about 24 days 19 h), so the 24-hour cleanup is not confirmed (wording corrected in v0.12.1, V12-3: disabled cleanup, failing cleanup or changed provider behaviour are possible explanations; hosted Auth version not re-read since FV-A1). The owner's 2026-11-26 condition (hosted cleanup confirmed) is not met. **Owner decision needed**; options and recommendation in §7.
- **FV-B7 (Resend idempotency) moved to I-c** (owner decision 5); no Resend setup now.

**Version 0.11.5, 2026-11-20.** This version responds to the Codex evidence review of round 3b (`b35392c`): **local round-3b feasibility closed**, with the explicitly open D25 extension; not an implementation authorization. One Low wording fix: D26 names `PF_DELETION_ACCOUNT_GONE` instead of the superseded ENSURE_ROW `23503`. D25's open item now includes same-named constraints on unrelated tables.

**Version 0.11.4, 2026-11-19.** This version folds in the [round-3b evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round3b.md) (local disposable stack, all four cases confirmed):
- **FENCE_ALL's pending-only return** is verified.
- **D20.7's commit-order check** is redone at full precision inside PostgreSQL.
- **The lookup-failure mapping** matches in all 100 combinations.
- **The ENSURE_ROW `23503`** carries its constraint name in `message` only.

Because message matching is fragile (FK names are unique only per table, and messages depend on the server's message language), ENSURE_ROW now translates its own violation into the new prefix `PF_DELETION_ACCOUNT_GONE`. That translation was **specified, not yet verified** in v0.11.4; v0.12 records the local verification (round 4a).

**Version 0.11.3, 2026-11-19.** This version responds to the Codex evidence review of round 3 (`231e294`, verdict "request changes before closing local feasibility"):
- **Lookup failure after a proven fence:** the account response is 503 `unknown`, and g keeps `not_committed`.
- **FENCE_ALL's pending-only return** is marked as specified but not yet verified.
- **D20's commit-order result is qualified:** the replay lost timestamp precision and broke ties by xid. It is to be redone in round 3b.
- **Sequential and simulated evidence** is qualified as such.
- **`23503` counts as account deletion only for ENSURE_ROW's user foreign key.**

**Version 0.11.2, 2026-11-19.** This version folds in the [round-3 evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round3.md) (local disposable stack, all 11 cases confirmed). Clarifications from its seven discrepancies:
- the barrier comes before ENSURE_ROW in ISSUE_TICKET and admission;
- FENCE_ALL returns `previous` only for a `pending` row;
- `55P03` and `23503` are added to the error handling;
- lookup errors on the definitive paths map to 503 `unknown`;
- the unresolved set is per generation;
- D20's stale-call timings are named;
- the commit-order oracle is local only, and xid order is not commit order.

**Version 0.11.1, 2026-11-19.** This version responds to the Codex review of v0.11 (`d706d49`): restore selection uses two independent sets (deleted, unresolved) under the new outcome names; default completion uses `not_committed`; D20 aligned (definitive `STALE` gives `not_committed`, `superseded` is only an app response); new test V02c.

**Version 0.11, 2026-11-19.** This version responds to the Codex review of v0.10 (`0ecad1e`, recorded in `docs/reviews/2026-11-19/README.md`):
- **Fences skip the maintenance barrier,** so draining works while paused.
- **One authoritative outcome rule per generation** (`committed` or `not_committed`, both provable and monotonic), separate from the account-level `account_deleted`. Payloads carry no per-sender timestamp.
- **The missing-row test covers both possible orders.**

**Version 0.10, 2026-11-19.** This version responds to the Codex evidence review of v0.9 (`docs/reviews/2026-11-19/specs-v0.9-evidence-review.md`):
- **V9-1:** the function's own error handling fences only its own generation (FENCE_OWN), and ledger outcomes are attributed per generation, with a new kind `superseded`.
- **V9-2:** FENCE_ALL creates and locks the row before reading the previous generation.
- **V9-3:** one barrier prefix (`PF_DELETION_PAUSED`) for every RPC; database-error propagation (D25) is separated from Edge mapping (D26).

**Version 0.9, 2026-11-19.** This version folds in the [round-2 evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round2.md) (local disposable stack). FV-B9, FV-B10, D17, D20–D22, D24 and D25 are confirmed locally. Clarifications:
- FENCE reads the previous generation first;
- `GONE` is unreachable;
- one error-prefix table;
- explicit privileges;
- PostgREST role timeouts;
- `auth.users` triggers can't be disabled by `postgres`.

**Version 0.8, 2026-11-19.** Test additions from the Codex review of v0.7: D20 ticket replay, concurrent consumption and ordering; FV-B9/B10 privilege detail. No design change.

**Version 0.7, 2026-11-19.** This version responds to the Codex review of v0.6 (`docs/reviews/2026-11-19/specs-v0.6-review.md`).

**Changes in 0.7:**
- **V6-3: admission uses a single-use ticket instead of a time comparison.** Every fence clears the ticket, so the proof is logical: no clocks, no `fenced_at`, no ordering by `now()` (§5.1).
- **V6-5: callable boundary.** Service-role-only `public` wrappers around the `private` implementations; the private schema stays unexposed (§2).
- **V6-4: expired access tokens** are refreshed proactively; Auth reports expiry as 403 `bad_jwt`, not 401 (§3).
- **Test alignment:** D04, D07, D19, D20, FV-B9/B10; FV-B11 is retired.

**Version 0.6, 2026-11-19.** This version responds to the Codex review of v0.5 (V5-1, V5-5 to V5-8) and to owner decision **OD-B9 (option X)**, recorded as Amendment 1 to the decision record.

**Changes in 0.6:**
- **Deletion runs in one service-only database function bound to the request id (OD-B9, V5-1).** The Auth Admin API is no longer the self-service path. An old or delayed call carries a stale `request_id` and is refused (§2, §4, §5).
- **Atomic admission:**
  - A new request needs a password sign-in newer than the last fence, so a delayed invocation is refused at admission (V5-1).
  - Admission and execution take the maintenance barrier, so a pause excludes requests that aren't admitted yet (V5-6).
- **Restore selection by operation lifetime (V5-5).** Unresolved intents block restoration at any age. When an outcome is missing after a deletion, the operator resolves it (V5-7) (§7).
- **Real revocation evidence:** temporary sessions are revoked with a raw logout call that requires an HTTP 204, using the token held in memory (V5-8) (§3).
- **Resend:** bounded retries, immutable payloads and the 24-hour idempotency window (§7).

**Version 0.5, 2026-11-19, responding to the Codex review of `f1028869` (`docs/reviews/2026-11-19/specs-v0.4-review.md`).**

**Changes in 0.5** (Codex N1, N2, N5, N6, N8, OD-B6):
- **Guard activation never expires (N1).** A self-service request row is `pending` (guarded) or `fenced` (deletion refused). Only users who never had a request row take the unguarded administrative path, and time never grants an exemption (§2).
- **Fence-then-lookup quiescence protocol (N2).** A fencing update waits for any deletion that is mid-commit, so a later "user exists" is terminal. It's used by the function after errors, by a new status call for app reconciliation, by a second request, and by maintenance draining (§5.1, §5.2).
- **Crash-safe deletion ledger (N5):** an intent message is sent *before* dispatch and an outcome message after; Resend idempotency keys; unresolved intents block restoration (§7).
- **External requests (N6):** an unpredictable, expiring, single-use challenge (§7).
- **One temporary-session lifecycle (N8)** (§3, §5.2).
- **Maintenance pause drains in-flight requests (OD-B6)** (§4.3).

**Version 0.3, 2026-11-19, for the focused Codex follow-up review.** Implementation, migrations, Edge Function deployment and destructive tests are not authorized.

**Changes in 0.3:** runtime results from the [feasibility evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility.md) are folded in.
- FV-B1, B2, B3 and B4: confirmed.
- FV-B5: supabase-js hides the guard's error, so the function reconciles after *any* non-200 response (section 5.1).
- FV-B3: `auth.flow_state` rows stay behind after deletion (sections 6 and 7).

**Changes in 0.2** (owner decisions of 2026-11-19):
- OD-B1 conditionally approved: exact claim checks, temporary-session behavior, and verification of the rate-limit advantage (section 3).
- OD-B2 conditionally approved: trusted activation context, why it can't be bypassed, and exempted operations (section 2.1).
- OD-B5 requirement approved and the ledger designed (section 7).

**Sources:**
- the [Slice 3 decision record](2026-11-19-slice-3-decision-record.md), section 6 (KAN-57, option B);
- the Codex account-lifecycle review (H1, H2, H5, M1, M2, M3) and its follow-up, in [`docs/reviews/2026-11-19/`](https://github.com/Micha0371/PantryFlow/tree/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/reviews/2026-11-19);
- [the account-lifecycle overview](2026-11-19-account-lifecycle-overview.md), which holds the threat model, dispositions, provider assumptions, owner decisions and sequence.

**Tickets:**
- [KAN-43](https://michaelwuerthner.atlassian.net/browse/KAN-43), the parent;
- [KAN-57](https://michaelwuerthner.atlassian.net/browse/KAN-57), this contract;
- [KAN-58](https://michaelwuerthner.atlassian.net/browse/KAN-58) and [KAN-59](https://michaelwuerthner.atlassian.net/browse/KAN-59), the implementation;
- [KAN-72](https://michaelwuerthner.atlassian.net/browse/KAN-72), public content.

**Status tags:** as in the [password spec](2026-11-19-password-recovery-session-spec.md): [Settled], [Specified], [Feasibility FV-x], [Owner OD-x], [Blocked].

## 1. Provider and schema facts

These were verified by reading the source. Execution is not verified.

| Fact | Source |
|---|---|
| Admin hard delete runs in **one database transaction**: it inserts an audit entry (`user_id`, `user_email`, `user_phone`) and then `tx.Destroy(user)`, which deletes the `auth.users` row. Any error rolls back both, and the API answers with an error ("Database error deleting user", 500). `should_soft_delete` defaults to false. | [admin.go@v2.197.0](https://raw.githubusercontent.com/supabase/auth/v2.197.0/internal/api/admin.go) `adminUserDelete` |
| Authenticated Auth endpoints answer 403 `user_not_found` for a deleted user (checked before the session) and 403 `session_not_found` for a deleted session. | `api/auth.go` `maybeLoadUserOrSession` |
| Access tokens carry `sub`, `session_id` and `amr` `[{method, timestamp}]`. A password sign-in creates a new session with a `password` entry. A refresh keeps the stored entries. | `tokens/service.go`, `models/amr.go` |
| `public.profiles.id` → `auth.users`, cascade. | `00001_first_slice.sql:12` |
| `public.pantry_households.owner_id` → `auth.users`, cascade. No uniqueness on `owner_id`. | `00001:26` |
| `public.pantry_household_members`: `household_id` → households (cascade); `user_id` → `auth.users` (cascade); `role text DEFAULT 'owner'` with no CHECK; `UNIQUE(user_id)`. One membership per user does **not** mean one member per household. | `00001:35–39` |
| `public.pantry_items`: `household_id` → households (cascade); `created_by` → `auth.users` ON DELETE SET NULL. | `00001`, `00002:17–21` |
| `public.pantry_shopping_items`: `household_id` cascade; `created_by` SET NULL; `(household_id, pantry_item_id)` → pantry ON DELETE SET NULL (pantry_item_id). | `00004:12–31` |
| Signup creates one profile, one owned household and one owner membership through triggers. This is not a database-wide invariant. | `00001` `handle_new_user`, `handle_new_profile` |
| Clients have no write grants on households or memberships; only privileged roles can change them. | `00001`/`00002` grants and policies |
| No Supabase Storage is used by the app. | grep of `lib/` and `app/` |
| **Hosted catalog (2026-12-04):** every FK that references `auth.users`, `auth.sessions` or `auth.mfa_factors` and its `ON DELETE` action is **identical** on hosted and local. Besides the cascades above: `auth.mfa_recovery_code_sets`, `auth.oauth_authorizations`, `auth.oauth_consents`, `auth.webauthn_challenges`, `auth.webauthn_credentials` cascade from the user; `auth.scim_users` is **SET NULL** and holds no PantryFlow data (no SCIM is configured); `auth.mfa_challenges` cascades via factors; `auth.refresh_tokens` and `auth.mfa_amr_claims` via sessions. `auth.flow_state` has no FK. Hosted Auth schema migration `20261116120000` is newer than local `20261030120000`: re-read the Auth version before the I-c deploy (FV-A1 recorded v2.198.0 on 2026-11-21). | [Hosted read](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md) (catalog only; hosted) |
| Existing tests deliberately hard-delete an *author* whose rows live in another household and expect `created_by` to become null: `tests/database.test.cjs:133`, `supabase/tests/database/shopping.test.sql:87–90`, `tests/integration/behavior.integration.ts:251–258`. Fixture cleanup deletes users through the Admin API. | repository |

## 2. Architecture

**[Settled]** (unchanged):
- one narrow Supabase Edge Function, `delete-account`;
- hard deletion;
- no general backend;
- the service-role key only in the function's environment.

**[Amended, OD-B9 option X, decision record Amendment 1]:** the destructive step is **one service-only database function**, not the Auth Admin API.
- **Why:** the Admin API receives only the user id. The database can't tell an old, delayed Admin request from a new one, so neither fencing nor guards can be bound to a single operation (Codex V5-1).
- **The function receives the `request_id`.** Every check and the delete run in one transaction against that exact request generation.

**Database objects (one migration, written after feasibility verification):**

1. **`public.account_deletion_requests`**, one row per user:
   - Columns:
     - `user_id uuid PRIMARY KEY CONSTRAINT account_deletion_requests_user_fk REFERENCES auth.users(id) ON DELETE CASCADE` (explicitly named, because ENSURE_ROW matches it, v0.11.4);
     - `state text NOT NULL CHECK (state IN ('pending','fenced'))`;
     - `request_id uuid NOT NULL`, the current generation;
     - `started_at timestamptz NOT NULL`;
     - `ticket uuid`, the single-use admission ticket, cleared by every admission and every fence (§5.1);
     - `attempts_window_start timestamptz`;
     - `attempts int`.
   - Row level security on, with no policies; grants only to `service_role`.
   - Rows are never deleted by application code. They disappear only through the committed deletion's cascade.
2. **`public.account_deletion_admission`**: a single row `(id = 1, paused boolean NOT NULL DEFAULT true)`, with RLS on and `service_role` only. Migration 00007 inserts the row with `paused = true`, so a deploy does not activate self-service deletion; the owner lifts the pause per the activation gate ([overview §5](2026-11-19-account-lifecycle-overview.md); v0.12.1, V12-4). It is the **maintenance barrier**: admission and execution read it `FOR SHARE`, and pausing updates it.
3. **`private.delete_own_account(p_user uuid, p_request uuid) RETURNS text`:**
   - `SECURITY DEFINER`, `SET search_path = ''`, owned by `postgres`;
   - `EXECUTE` granted **only** to `service_role`, revoked from `PUBLIC`, `anon` and `authenticated`;
   - not exposed through any client grant.

   One transaction (§4.2):
   - barrier;
   - request row `FOR UPDATE` with `state = 'pending' AND request_id = p_request`;
   - user row lock;
   - graph lock and G1–G4;
   - `set_config('pf.deletion_request', p_request::text, true)`;
   - `DELETE FROM auth.users WHERE id = p_user`, whose cascades remove sessions, refresh tokens, identities, factors, profile, household, membership, items and the request row (§6);
   - returns `'deleted'`.

   Hosted permission for a `postgres`-owned function to delete from `auth.users` is [Feasibility FV-B9]. **Hosted catalog (2026-12-04):** `postgres` holds DELETE on `auth.users`. That the function actually runs on hosted is an I-c post-deploy check.
4. **Callable boundary (V6-5).**
   - PostgREST exposes only `public` and `graphql_public` (`supabase/config.toml`), and `private` stays unexposed.
   - Each protocol step is a thin `public` wrapper, `SECURITY INVOKER`, around its `private` implementation:
     - `public.pf_deletion_call_claim(p_user)` and `public.pf_deletion_call_release(p_user, p_call)`;
     - `public.pf_deletion_issue_ticket(p_user, p_call)`;
     - `public.pf_deletion_admit(p_user, p_ticket, p_call)`;
     - `public.pf_deletion_fence(p_user, p_call)` and trusted `public.pf_deletion_operator_fence(p_user)`;
     - `public.pf_deletion_fence_own(p_user, p_request)`;
     - `public.pf_delete_own_account(p_user, p_request, p_call)`.
   - These are the I-b candidate interfaces below. The private operator deletion retains its two arguments. `p_call` is server-owned coordination state, never an accepted client-body field. Earlier round-2 evidence used the older wrapper signatures; the new wrappers need their own real RPC/Edge qualification.
   - **Privileges** (confirmed in round 2):
     - `service_role` needs `USAGE` on schema `private`, and `EXECUTE` on both the wrapper and the private function.
     - It needs **no** table grants for the RPC path, because the `postgres`-owned `SECURITY DEFINER` functions access the tables.
     - **Explicit** `REVOKE … FROM PUBLIC, anon, authenticated` on both tables and every wrapper is **required**. Supabase's default privileges otherwise grant `anon` and `authenticated` rights on new `public` objects.
     - The trigger function is `SECURITY DEFINER` in `private`.
   - [Feasibility FV-B9/B10] invoke these exact RPCs through PostgREST: they prove the private implementation runs, and that anonymous and authenticated callers get permission errors. Local: confirmed (round 2). Hosted: the "runs" parts are I-c post-deploy checks.
   - **Schema `private` does not exist on hosted** (hosted catalog, 2026-12-04). Migration 00007 (KAN-58) creates it, with `USAGE` only for `service_role`. Default privileges in `public` on hosted grant `anon` and `authenticated` full rights, as locally, so the explicit `REVOKE` above is required there too.
5. **Trigger `pf_guard_account_deletion`** (`BEFORE DELETE ON auth.users`). It is the backstop for every **other** deletion path (dashboard, Admin API, SQL):

   | Request row for OLD.id | Behaviour |
   |---|---|
   | None | Existing administrative/test semantics when the same-user transaction gate is free; contention raises `PF_DELETION_CALL_BUSY`, with the whole Admin transaction rolled back (I-b candidate below) |
   | Exists, and `current_setting('pf.deletion_request', true)` equals its `request_id` with `state = 'pending'` | Allowed. This is the function's own delete, already checked |
   | Exists, otherwise | Raise `PF_DELETION_USE_FUNCTION`. A user who ever requested deletion can only be deleted through the function |

   The setting is transaction-local and can only be set inside the deleting transaction, which needs privileged SQL access anyway. [Feasibility FV-B1] covers this on hosted. **Hosted catalog (2026-12-04):** `postgres` holds TRIGGER on `auth.users`; the owner is `supabase_auth_admin` and `postgres` is not a member of it. That the trigger fires for Auth's deletes on hosted is an I-c post-deploy check.
   - **`postgres` cannot disable this trigger:** `auth.users` is owned by `supabase_auth_admin` (round 2). No runbook or test may plan to disable it. Users with a request row are deleted only through the function.

**Costs of option X (accepted with OD-B9):**
- Auth's Admin handler, with its `user_deleted` audit entry, is bypassed. The ledger (§7) and the function's own minimal log are the deletion audit.
- Any future Auth-side deletion hooks would not run; none are used today.
- The deletion relies on the auth-schema foreign keys verified in FV-B3 (cascades for sessions, refresh tokens, identities, factors and AMR claims; `flow_state` not cascaded, R-2b).

### 2.1 Administrative and test paths

- **Unguarded:** only users who **never** had a request row, such as disposable or local test fixtures, the existing author-deletion tests, and owner-approved test or legacy accounts. Self-service and external requests always create a row first. A row is removed only by the committed deletion, so no self-service operation can reach the unguarded path, whether delayed, fenced or unresolved.
- **Users with a row:** they can only be deleted through `private.delete_own_account` with a current `pending` generation; the trigger refuses everything else. External requests (§7) use the same function, executed by the operator.
- **Maintenance:** privileged writers touching ownership, membership or attribution run only after pause-and-drain (§4.3), or follow the lock order.
- **No forgery:** clients have no grants on the tables, the function or `auth.users`. A forged row or setting would only *block* deletions.

## 3. Caller identity and fresh authentication

**[Owner OD-B1]. Two candidate mechanisms; recommended: B.**

| | A: password checked inside the function | **B: fresh sign-in by the app, verified by the function** |
|---|---|---|
| How | The app sends the current password to the function. The function signs in with an isolated non-persisting Auth client, checks that the returned id equals the caller, deletes, then signs the temporary session out. | The app signs in again with an isolated non-persisting client (memory storage, `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`) using the current account's email and the entered password. It sends that fresh session's access token as the bearer. The function verifies the token and its freshness. |
| Password handling | The password passes through an extra server hop, with log-hygiene risk. | The password goes only to Auth, exactly like a normal sign-in. |
| Rate limiting | Auth's limiter would see the **function's** address for every user (provider assumption, not verified, like B's: see FV-B6 below). That would create a shared bucket: anyone can exhaust deletion checks for all users, and per-attacker limits are lost. It needs function-side per-user limits *and* [Feasibility] on Auth's keying. | Auth's sign-in limiter would see the **phone's** address, as at normal login (provider assumption, not verified: see FV-B6 below). The function adds per-user request limits, which are the demonstrated bound. |
| Temporary credentials | Created in the function and must be cleaned up there. | The fresh session belongs to the app. The hard delete removes it on success; the app signs it out on rejection. |
| Freshness proof | The direct password check. | `amr` contains `password` with `timestamp ≥ now − 300 s`, on a session that still exists. A refreshed token keeps its old `amr` timestamp, so a stolen refresh token cannot produce a fresh entry. A client flag or `iat` is never used. |

**[Conditionally approved, OD-B1, 2026-11-19]: B, if the proof is sufficient.** The function rejects with 401 `not_fresh` (or 401 `unauthenticated`) unless every check holds. Each check is independent of the app.

| # | Check | How |
|---|---|---|
| 1 | **Authenticity** | The JWT signature is verified against the project's Auth signing keys (the gateway's `verify_jwt = true` plus an in-function verification of the same token). Expected claims: `iss` equals a **configured public project URL** (`<project URL>/auth/v1`), not the function's `SUPABASE_URL` (which is an internal address locally), `aud` is `authenticated`, `role` is `authenticated`, `exp` in the future (60 s clock tolerance), `is_anonymous` false, `sub` a UUID, `session_id` a non-nil UUID. **The gateway is a pre-filter only:** the function itself refuses a missing or non-Bearer `Authorization` header with 401 `unauthenticated`. Local (round 4b FV-B4): the gateway refused missing, tampered, other-key and `alg: none` tokens, but a request with an `apikey` header and **no** `Authorization` reached the function. The probe refused that request only because the empty token failed signature verification; it stripped an optional `Bearer ` prefix and did not require the scheme, so the explicit scheme check is a **new requirement, not demonstrated** (D01; v0.12.1, V12-2). The probe's request-supplied expected `iss` and its raw-Auth check were experimental scaffolding; production uses the configured URL. In-function verification (JWKS with `jose`, and `getClaims`) agreed. The gateway at hosted, hosted JWKS and `iss`, and a real `is_anonymous` token are I-c checks. |
| 2 | **Current session and user** | `auth.getUser(token)` succeeds. Auth itself looks up the user, then the session named in the token (403 `user_not_found` / `session_not_found`). The function treats **any** `getUser` error, or a missing user, as 401 `unauthenticated`, and never branches on the status alone: supabase-js maps `session_not_found` to `AuthSessionMissingError` (status 400, no code) and `user_not_found` to `AuthApiError` 403 (round 4b, local). The check is required, not optional: a logged-out session's unexpired token passes the gateway and signature verification, and only `getUser` then fails (`session_not_found`). |
| 3 | **Immutable identity** | The caller is `getUser().user.id`; it must equal `sub`. The target is always the caller. Email is never used for targeting. |
| 4 | **No client target** | The body contains only `{ "ticket": "<uuid>" }` (§5.1); any other field, such as a user id or email, gives 400 `unexpected_field`. The ticket names no account. It is checked against the caller's own request row |
| 5 | **Password method, server-derived time, ≤ 300 s** | The verified token's `amr` contains an entry with `method === 'password'`, and that entry's `timestamp` satisfies `now − 300 ≤ timestamp ≤ now + 60`. The timestamp is written by Auth when it issues the session (`mfa_amr_claims.updated_at`) and signed into the token. The app supplies nothing for this check. Verified on real tokens (round 4b, local): a refresh changes `iat` and keeps the password timestamp; a new sign-in gives a new timestamp; a token passes at 270 s and fails at 305 s; a token refreshed at 250 s fails at 305 s. |

**Why a refreshed token cannot renew the window:**
- A refresh issues a new access token from the session's stored `amr` entries and adds no new entry; `AddClaimToSession` runs only when a session is issued (`tokens/service.go`).
- The `password` timestamp therefore stays at the original sign-in time.
- `iat` is never used. [Feasibility FV-B4] verified this locally (round 4b): a fresh `iat` with a stale password timestamp fails; a stale `iat` with a fresh timestamp passes.

**Why recovery, OTP and other sessions cannot satisfy it:**
- Only `method === 'password'` counts. `recovery`, `otp`, `magiclink`, `email/signup` and `token_refresh` entries are ignored. Locally, recovery and magic-link sessions record method `otp` (no `password` entry), and a refresh adds no entry (round 4b).
- `amr` is per session, so another session's sign-in never appears in this token.
- A just-recovered user satisfies the check by signing in with the new password, which creates a new session.

**Temporary and replacement sessions** (the fresh session belongs to the isolated client and never replaces the main session):

| Situation | Behavior |
|---|---|
| Cancel during or after FreshAuth, before dispatch | Raw logout of the fresh session (below), which revokes it server-side |
| Confirmed rejection | Same; the main session stays the active one |
| Confirmed deletion | Every session, the fresh one included, is gone with the user |
| Unknown (the single lifecycle; §5.2 uses the same) | The fresh session's **access and refresh tokens stay in memory** until Reconciling reaches a terminal result. On `deleted`, nothing remains. On `not_deleted` or a confirmed rejection, they're revoked by **raw logout**. If the app is closed or killed first, the fresh session is an orphan: its tokens existed only in memory, and the server row remains until the provider's session limits remove it. This residual is documented (D23). |

**Raw logout** (V5-8; supersedes the SDK sign-out here, because the SDK clears the session *before* the server call and suppresses some 401, 403 and 404 errors):
- **Request:** `POST /auth/v1/logout?scope=local` with the in-memory access token.
- **Revoked:** **204**, or **403 `session_not_found`**, meaning the session no longer exists.
- **Expired access token (V6-4).**
  - Before calling, the app refreshes proactively when `exp` is less than 60 s away.
  - Auth v2.198.0 reports an expired or invalid JWT as **403 `bad_jwt`**, not 401. On `bad_jwt`, the app decodes `exp` locally:
    - expired: refresh with the in-memory refresh token and retry, at most once per refresh;
    - not expired (signature or other invalidity): the session is treated as unusable, and revocation stays pending.
  - A refresh failing with `refresh_token_not_found` means *this* session is gone.
  - None of these retry endlessly.
- **Anything else** (network, 5xx, other 4xx): revocation is pending, and the tokens stay in memory for a retry.
- **Never inferred from an SDK `{ error: null }`.**

**Rate-limit advantage and residual risk** [Feasibility FV-B6]:
- **Claim (a provider assumption, not a verified property):**
  - With B, password attempts would reach Auth from the phone's address, so a per-address limiter would apply per attacker.
  - With A, every user's attempt would come from the function's egress address and, if keyed by address, share one bucket.
- **What round 4b showed (local):**
  - **Not demonstrable as the CLI configures the stack.** The CLI sets no rate-limit header, so Auth applies no per-address limiter: 40 password sign-ins from the host and 40 from inside a function all succeeded. The CLI's `sign_in_sign_ups` maps to the OTP limit, not to the password grant.
  - **With a configured header** (a supplementary second Auth container, not the stack as configured), the key is the **leftmost value** of that header. If a client-supplied header is trusted, the client chooses its key; rotating a value per request evaded the limit, and a chosen value can collide with another address's bucket.
- **Hosted keying is a provider claim and an I-c check.** The documentation ([supabase.com/docs/guides/auth/rate-limits](https://supabase.com/docs/guides/auth/rate-limits), read 2026-12-04) says Auth uses the client IP by default, and that a request made with a secret API key can set `Sb-Forwarded-For` to an end-user address. It does not say whether a client-supplied `X-Forwarded-For` is trusted. Not tested on hosted.
- **The demonstrated bound** is the per-user admission limit of 5 per 24 h (OD-B3, round 4a A4, local).
- **Recommendation unchanged:** mechanism B. Its advantage over A is a provider assumption until the I-c check, not a verified property.
- **Residual risk, stated plainly:** an attacker who obtains a fresh token (for example, malware on the phone) within its 300-second window, while that session is alive, can trigger deletion. This is equivalent to having just stolen the password. The 5-per-24-hour request limit bounds repetition, not a single use.

**Also specified:**
- **Logging:** the function logs only `request_id`, the outcome code and the duration. It never logs headers, tokens, passwords or emails.
- **Wrong password:** fails at the app's sign-in with "Password is incorrect" (generic).
- **Auth unavailable:** "We couldn't verify your password. Nothing was deleted."

## 4. Eligible household graph and the commit-time guard

### 4.1 Eligibility for caller U (Slice 3)

**[Specified] from the owner's preferred contract.**

| Rule | Condition | Failure code |
|---|---|---|
| G1 | Exactly one `pantry_households` row with `owner_id = U`; call it H | `no_household` / `multiple_households` |
| G2 | Exactly one `pantry_household_members` row with `household_id = H`, and it is `(user_id = U, role = 'owner')` | `extra_members` / `membership_mismatch` |
| G3 | U's membership row (at most one, by `UNIQUE(user_id)`) exists and has `household_id = H` | `membership_mismatch` |
| G4 | No `pantry_items` and no `pantry_shopping_items` with `created_by = U` and `household_id ≠ H` | `foreign_attribution` |

**Ineligible graphs fail closed:**
- The function returns 409 with the code. The app shows: "Your account can't be deleted automatically. Contact support." No other user's details are revealed.
- **Support repair procedure:**
  - Inspect the graph by UUID.
  - Agree the repair with the owner.
  - Any data change follows a reviewed SQL script, recorded with date and UUID only.
  - The user then retries.
- In today's app these graphs arise only from privileged fixtures or legacy data.

### 4.2 The deletion function

```text
private.delete_own_account(p_user, p_request)   -- one transaction; reached only via public.pf_delete_own_account (service_role)
  SELECT paused FROM public.account_deletion_admission WHERE id = 1 FOR SHARE      -- maintenance barrier
  if paused: RAISE 'PF_DELETION_PAUSED'
  SELECT state, request_id FROM public.account_deletion_requests WHERE user_id = p_user FOR UPDATE
  if no row or state <> 'pending' or request_id <> p_request: RAISE 'PF_DELETION_STALE'   -- fenced or older generation
  SELECT 1 FROM auth.users WHERE id = p_user FOR UPDATE   -- always present here: the row's FK cascade plus its lock make a prior deletion impossible (round 2)
  lock: SELECT id FROM public.pantry_households WHERE owner_id = p_user ORDER BY id FOR UPDATE
  lock: SELECT id FROM public.pantry_household_members
          WHERE household_id IN (those ids) OR user_id = p_user ORDER BY id FOR UPDATE
  evaluate G1–G4 with fresh statements; on failure RAISE 'PF_DELETION_INELIGIBLE' USING DETAIL = <code>
  PERFORM set_config('pf.deletion_request', p_request::text, true)
  DELETE FROM auth.users WHERE id = p_user        -- trigger allows exactly this; cascades follow
  RETURN 'deleted'
```

Errors are raised with SQLSTATE `P0001` and a stable message prefix. PostgREST's RPC returns them as `{code, message, details}` to the service-role caller (FV-B10, confirmed locally), unlike the Admin API's opaque 500.

**Error prefixes, one table for all RPCs:**

| Prefix | Raised by | Edge Function response |
|---|---|---|
| `PF_DELETION_PAUSED` | ISSUE_TICKET, admission and the delete function at the barrier (V9-3; the round-2 prototype used `MAINTENANCE` for admission and is to be aligned). **Never** the fences | 503 `maintenance` |
| `PF_DELETION_RATE_LIMITED` | admit | 429 `rate_limited` |
| `PF_DELETION_IN_PROGRESS` | issue_ticket, admit (row `pending`) | 409 `in_progress` |
| `PF_DELETION_REAUTHENTICATE` | admit (ticket missing or mismatched while `fenced`) | 401 `reauthenticate` |
| `PF_DELETION_STALE` | delete (fenced, older generation, no row) | No fence; lookup, then 200 `deleted` or 409 `superseded` (§5.1) |
| `PF_DELETION_INELIGIBLE` (`details` = code) | delete | FENCE_OWN, then 409 with the code (§5.1) |
| `PF_DELETION_ACCOUNT_GONE` | ENSURE_ROW in ISSUE_TICKET, admission and FENCE_ALL (user FK violation; v0.11.4; **verified locally**, round 4a A1 for all three wrappers, `P0001` with the message, `details` null; message-language independence by construction, **not demonstrated**, A3). The classification holds for the specified ordinary table with an immediate FK; partitioning, inheritance or a deferred constraint on `account_deletion_requests` needs a new review (Codex v0.12 review) | Record `account_deleted`, no generation outcome; 200 `deleted` |

`PF_DELETION_GONE` is removed, because it was unreachable. This table describes **database propagation**, tested by D25. The Edge Function's HTTP responses are tested separately by D26, once the function exists.

**Other SQLSTATEs** (observed through PostgREST in round 3; not `P0001`, so not prefixes):

| SQLSTATE | Raised by | Meaning and Edge handling |
|---|---|---|
| `57014` | any RPC blocked past the `authenticator` statement timeout (HTTP 500): the delete at about 8 s; a fence under contention, between about 5 and 8 s (up to the 8 s statement timeout; round 4b B8-2, local) | From the delete: "Anything else" path (FENCE_OWN plus lookup). From a **fence**: fence not completed, 503 `unknown`; no new generation proof. Generation outcome per §5.1: none on the "anything else" path, `not_committed` after a definitive `P0001` |
| `55P03` | a fence's own `lock_timeout`: at about 5 s for a single waiter, between about 5 and 8 s under contention (up to the 8 s statement timeout; HTTP 500; round 4b B8-2, local) | Fence not completed: 503 `unknown`. Generation outcome per §5.1: none on the "anything else" path, `not_committed` after a definitive `P0001` |
| `23503` | any other foreign-key violation (HTTP 409) | ENSURE_ROW's own user-FK violation arrives as `PF_DELETION_ACCOUNT_GONE` instead (above), so a raw `23503` is **never** proof of deletion and takes the "anything else" path. Round 4a (local) kept every control raw `23503`: an FK to `auth.users` from a scratch table, the same constraint name on another table, the same table and constraint name in another schema, and names with the constraint name as prefix or suffix; `details` cannot discriminate. Round 3b: PostgREST carries the constraint name only in `message`, not in `details`; message matching is rejected, because FK names are unique only per table and messages depend on the server's message language. The issue and admit responses need phase-specific Edge and client tests (D26) |

**Timeouts:** PostgREST runs RPCs as the `authenticator` role, with `statement_timeout = 8s` and `lock_timeout = 8s` locally (round 2). An RPC blocked longer fails with SQLSTATE `57014`. That is not a `P0001` prefix, so it takes the "anything else" path (FENCE_OWN plus lookup). The fences' own 5 s `lock_timeout` fits under it for a single waiter only. **Round 4b (local, inside an Edge invocation):**
- One waiter on a held row: a fence ends `55P03` at about 5 s and the delete `57014` at about 8 s; a whole invocation (FENCE_OWN, FENCE_ALL, delete) takes about 18 s.
- Three parallel invocations: fences ended `57014` or `55P03` between about 5 and 8 s (up to the 8 s statement timeout; some `55P03` at about 5 s, others at about 8 s; round 4b B8-2), because `lock_timeout` restarts for each lock acquisition (tuple lock, then transaction) and the 8 s `statement_timeout` is shorter than two 5 s waits. An invocation then lasts up to about 24 s.
- So a fence that ends with `55P03`, `57014` or any other error is **fence not completed**: 503 `unknown`. It supplies no new generation proof: a definitive proof from before the fence (g's own RPC rejected with a `P0001`) keeps `not_committed`, and on the "anything else" path g gets no outcome (§5.1 mapping). Never infer the account's fate from it.
- Local Edge runtime: wall clock 400 s, CPU 1 s soft and 2 s hard (code read). Documentation claim (supabase.com/docs/guides/functions/limits, read 2026-12-04): wall clock 150 s on Free and 400 s on paid plans, request idle timeout 150 s. App-side timeouts must exceed 18 to 24 s, or the app reconciles.
- **Hosted catalog (2026-12-04):** `authenticator` has `statement_timeout` and `lock_timeout` 8 s / 8 s on hosted, equal to local. Hosted invocation limits and pool behaviour are I-c checks.

### 4.3 Concurrency argument

[Feasibility FV-B2] and the D20–D22 tests must prove each case with deterministic interleavings **through the real function**, not only direct SQL (Codex: the B2 evidence covers direct SQL for three patterns).

| Competing operation | Locks | Outcome |
|---|---|---|
| Membership inserted or moved into H for another user V | `KEY SHARE` on H vs the function's `FOR UPDATE` on H | Committed before the lock: G2 fails and the call aborts. After: it waits, then fails its FK |
| H's owner changed | Row lock on H | Serialized; G1/G2 re-evaluated after the wait |
| Second household for U; item or shopping row with `created_by = U` elsewhere | `KEY SHARE` on U's row vs the function's `FOR UPDATE` on U | Committed first: G1/G4 abort. Otherwise it waits, then fails its FK |
| **Old or delayed call of an earlier generation** | The request row `FOR UPDATE` | Its `p_request` no longer matches (a newer request or a fence changed it): **refused** with `PF_DELETION_STALE` (V5-1) |
| **Fence during a call** | The fence's `UPDATE` vs the function's `FOR UPDATE` on the request row | The fence waits until the call commits (user gone) or rolls back. After it, every older generation is refused |
| **Maintenance pause during admission or a call** | The pause's `UPDATE` on the barrier vs `FOR SHARE` in admission and in the function | The pause waits for in-flight admissions and calls. After it, none can start (V5-6) |

**Further rules:**
- **Isolation:** READ COMMITTED. The I-b candidate rejects other isolation levels with `P0001 / PF_DELETION_UNSUPPORTED_ISOLATION` before reading request/slot state, including in the Auth delete trigger. Serialization or deadlock aborts are confirmed rejections.
- **Lock order:** barrier → request row → user row → households (by id) → memberships (by id). Privileged writers follow it, or run only after pause-and-drain.
- **Pause and drain [OD-B6, accepted]:**
  1. `UPDATE account_deletion_admission SET paused = true`. This waits for in-flight admissions and calls, and no new admission or call can start afterwards.
  2. FENCE_ALL every `pending` row.
  3. Start repairs.
  4. Resume with `paused = false`, **except before activation**: migration 00007 seeds the barrier paused, and only the owner lifts that initial pause, per the activation gate (overview §5; v0.12.1). A maintenance resume never activates self-service deletion.

  "No pending rows" is no longer the only proof, because the barrier excludes not-yet-admitted requests too (D22).
- **Rollback:** any raise aborts the whole transaction. Nothing is deleted.

## 5. Request protocol and state machine

### 5.1 Function steps

**Admission ticket (V6-3, a logical post-fence proof).** A deletion needs a ticket that no fence has invalidated. Each procedure below runs in one transaction.
- **Behind the barrier:** ISSUE_TICKET, admission and the delete function take `SELECT paused … FOR SHARE` and raise `PF_DELETION_PAUSED` when paused.
- **Not behind it:** the fences (FENCE_ALL, FENCE_OWN) neither read nor wait for the barrier. They can only *stop* deletions, so they must keep working while paused; that is how pause-and-drain fences every pending row after the pause (§4.3).

```text
ENSURE_ROW(U)      -- shared step; serializes first-row creation (V9-2). First step of the fences; after the barrier in ISSUE_TICKET and admission (round 3)
  INSERT INTO account_deletion_requests (user_id, state, request_id, started_at, ticket)
    VALUES (U, 'fenced', gen_random_uuid(), now(), NULL)
  ON CONFLICT (user_id) DO NOTHING
  RETURNING true AS created;                                  -- created = this transaction made the row
  SELECT request_id, state, started_at, ticket FROM account_deletion_requests WHERE user_id = U FOR UPDATE;
  -- after this line the row exists and is locked; the values read are the generation actually present
  -- FK violation on the INSERT ⇒ U no longer exists. ENSURE_ROW catches foreign_key_violation and reads
  -- GET STACKED DIAGNOSTICS SCHEMA_NAME, TABLE_NAME and CONSTRAINT_NAME. It matches schema 'public', table
  -- 'account_deletion_requests' and constraint 'account_deletion_requests_user_fk' (all three: a table and
  -- constraint of the same names exist in another schema as a control); only that one is re-raised as
  -- P0001 'PF_DELETION_ACCOUNT_GONE', any other error propagates unchanged. No message text is read.
  -- Local: verified (round 4a A1/A2: issue, admit, FENCE_ALL; controls stay raw 23503; `details` cannot
  -- discriminate). Message-language independence holds by construction, not demonstrated (A3).

ISSUE_TICKET(U)    -- public.pf_deletion_issue_ticket, normal authentication
  barrier: SELECT paused … FOR SHARE; if paused → PF_DELETION_PAUSED   -- a paused system creates no rows
  ENSURE_ROW(U)
  if state = 'pending' and started_at > now() - 5 min → PF_DELETION_IN_PROGRESS       -- UX only (OD-B3: 5-minute window; verified locally, round 4a A4)
  if state = 'pending' (older) → supersede it: set state 'fenced', new request_id      -- its call, if in flight, was waited for by FOR UPDATE
                                  (outcome for the old generation: superseded or deleted, see the mapping)
  UPDATE … SET ticket = gen_random_uuid() RETURNING ticket

FENCE_ALL(U)       -- public.pf_deletion_fence; status request, maintenance drain, operator
  SET LOCAL lock_timeout = '5s'
  ENSURE_ROW(U)                                               -- previous = the request_id read under the lock
  UPDATE … SET state = 'fenced', request_id = gen_random_uuid(), ticket = NULL
  RETURN previous if the row read was 'pending', else NULL   -- verified locally in round 3b: new row, fenced rows (by issue, fence, fenced_own) → NULL; pending → its generation
    -- NULL when ENSURE_ROW created the row or it was already 'fenced': a fenced row's request_id is a placeholder
    -- that never had an intent, so no generation outcome is emitted for it (round 3)

FENCE_OWN(U, g)    -- public.pf_deletion_fence_own; the delete function's own error handling (V9-1)
  SET LOCAL lock_timeout = '5s'
  SELECT request_id, state FROM account_deletion_requests WHERE user_id = U FOR UPDATE  -- waits for an in-flight call
  no row                       → 'gone'          (the user was deleted: by g or by a newer generation)
  request_id = g, 'pending'    → set state 'fenced', new request_id, ticket NULL → 'fenced_own'
  otherwise                    → 'superseded'    (a newer generation or a fence replaced g; it is NOT touched)

then, after any fence: lookup admin.getUserById(U)  404 → account deleted | found → account exists | error → unknown
fence not completed (55P03, 57014 or any other error) or lookup error ⇒ account "unknown" (503); g's generation outcome still follows the mapping (a proven fence keeps not_committed; a fence that did not complete gives none)
```

**Why a result after a fence is terminal**, with no clocks involved:
1. **A call in flight:** both fences wait for it, because the call holds the row `FOR UPDATE`.
2. **An earlier call that hasn't reached the database:** after FENCE_ALL, or a FENCE_OWN that returns `fenced_own`, its `request_id` no longer matches, so it fails `STALE`.
3. **An invocation that hasn't been admitted yet:** its ticket was cleared, so admission refuses it.
4. **Ordering:** everything serializes on the request row lock. ENSURE_ROW guarantees the row exists **before** the generation is read, so a concurrent first creation can't slip between the read and the update (V9-2).
5. **FENCE_OWN after `superseded`:** this answers only for generation g, which can't commit. The account's fate belongs to the newer generation, so the response is `superseded`, not terminal for the account. The app then reconciles through the status request (FENCE_ALL).

A positive lookup *without* a prior fence is never terminal.

**Delete request** (fresh authentication, §3; body `{ ticket }`):
1. Verify the caller and freshness; a failure returns 401.
2. **Atomic admission** (`public.pf_deletion_admit`):
   - barrier (`PF_DELETION_PAUSED`), then ENSURE_ROW;
   - attempt limit (`PF_DELETION_RATE_LIMITED`, ≥ 5 in 24 h, OD-B3, accepted 2026-12-04). It is checked **before** the pending check, so a user at the limit with a pending row gets `RATE_LIMITED`, not `IN_PROGRESS`. This is the specified order and the round 4a prototype code has it, but it was **not tested** (A4 tested fenced rows only). A refused admission does not count, and the ticket is kept (round 4a A4, local);
   - require `state = 'fenced'` and `ticket = p_ticket` (not null), otherwise:
     - `PF_DELETION_IN_PROGRESS` if the row is `pending`;
     - `PF_DELETION_REAUTHENTICATE` otherwise;
   - on success: `state = 'pending'`, a new `request_id` g, `started_at = now()`, `ticket = NULL`.
3. **Ledger intent** for g (§7). If it isn't accepted: FENCE_OWN(U, g), 503 `try_later`, with outcome per the mapping. Nothing is dispatched without an intent.
4. Eligibility pre-check (§4.1). If ineligible: FENCE_OWN(U, g), 409 with the code, and outcome per the mapping.
5. Call `rpc('pf_delete_own_account', { p_user: U, p_request: g, p_call: serverCallId })` **exactly once**, with no client retry.
6. **Map the result.** There are two separate layers.
   - **Generation layer:** what provably happened to request g. One authoritative rule, which every resolver applies identically:
     - **`committed`:** only when g's own (single) RPC returned `'deleted'`.
     - **`not_committed`:** when g's single RPC failed definitively (any `P0001`), **or** g was replaced while its request row still existed. A present row implies the user still exists, because of the FK cascade. So g can't have committed, and it never can.
     - Otherwise **no generation outcome**: attribution unavailable, kept as uncertainty.
     - The two kinds are mutually exclusive and monotonic, so concurrent resolvers can't disagree.
   - **Account layer:** whether the account still exists, from a lookup after a fence. When it no longer exists, an `account_deleted` message for the UUID is recorded. That is independent of which generation deleted it.

   | RPC result | Next step | Response (account layer) | Generation outcome for g |
   |---|---|---|---|
   | `'deleted'` | none | 200 `deleted`, plus `account_deleted` | `committed` |
   | `PF_DELETION_STALE` | no fence; lookup | account gone → 200 `deleted` plus `account_deleted`; exists → 409 `superseded` (the app reconciles); lookup error → 503 `unknown` | `not_committed` (g's single call failed definitively) |
   | `PF_DELETION_INELIGIBLE`, `PF_DELETION_PAUSED` | FENCE_OWN(U, g) for state hygiene, then lookup | `fenced_own` and exists → the table response; `superseded` and exists → 409 `superseded`; gone → 200 `deleted` plus `account_deleted`; fence not completed or lookup error → 503 `unknown` | `not_committed` (definitive, whatever the fence or lookup returns) |
   | Anything else (timeout, `57014`, reset, 5xx, unparsable) | FENCE_OWN(U, g), then lookup | `gone` → 200 `deleted` plus `account_deleted`; `fenced_own` and exists → 500 `not_deleted`; `superseded` and exists → 409 `superseded`; fence not completed (`55P03`, `57014` or any other error) or lookup error → 503 `unknown` | `not_committed` whenever FENCE_OWN returned `fenced_own` or `superseded` (g was replaced while the row existed), **even if the following lookup fails** and the account response is 503 `unknown`; **none** when FENCE_OWN returned `gone` (g or a newer generation deleted it, so attribution is unavailable) or when FENCE_OWN itself did not complete (`55P03`, `57014` or any other error: no generation outcome) |

   The **status request**, the **takeover** in ISSUE_TICKET and the **operator** apply the same rule. Replacing generation p while the row exists gives `not_committed` for p. An FK failure means the account is gone: `account_deleted`, and no outcome for p.

**App order:**
1. Get a ticket (the main session).
2. Sign in with the password through the isolated client (FreshAuth).
3. Send the delete request with the ticket.
4. A `superseded` or `unknown` response leads to Reconciling (§5.2).

A ticket whose fresh sign-in isn't completed within the 300 s freshness window is just retried from step 1.

**Status request** (normal authentication; app reconciliation; FENCE_ALL plus the lookup):
- Auth rejecting the caller's token with `user_not_found` means deleted. The ledger outcome is then left to the **operator** (§7, V5-7).
- Otherwise: FENCE_ALL(U), then `deleted`, `not_deleted` or `unknown` for the **account**.
  - For the replaced generation `previous` (returned only when the row was `pending`): `not_committed`, because it was replaced while the row existed. A `NULL` previous emits no generation outcome. When ENSURE_ROW's insert hits the FK (account gone): `account_deleted`, with no outcome for `previous`.
  - FENCE_ALL deliberately stops any running request, which is the cancel semantics of reconciliation. It shares the request rate limit (intent unchanged since v0.11.5). **Gap (v0.12):** no specified step counts it. The OD-B3 counter is checked and incremented only in admission, so fence and status calls are not counted today (see the open item below).

#### Pool protection for fence and status calls (open design item for KAN-58)

**[Specified: open, recommendation]**
- **Observation (round 4b, local):** ten blocked RPCs reached the local PostgREST pool's apparent ceiling of 10 concurrent lock waiters, and an unrelated user's call waited 3.8 s once for a free connection before it ran. No `PGRST003` occurred. "5 to 8 s" is round 4b's estimate of the possible delay, not a measurement. The lock holder in the test was a direct pg session; whether an API-only user can hold the row lock long enough (it needs a delete in flight) is not shown. A user who holds a request row and sends enough fence or status calls could therefore delay other users' RPCs. The hosted pool size is unknown (I-c).
- **Gap:** the spec says the status request shares the request rate limit (above). The only specified counter is checked and incremented in admission (OD-B3), so fence and status calls are not counted in practice.
- **Requirement:** KAN-58 bounds fence and status calls per user, so one user cannot tie up the pool (v0.12.1, V12-5):
  - the bound holds **across concurrent Edge invocations and isolates**, and takes effect **before** a call takes a PostgREST connection that can block; a process-local flag or in-memory counter does not satisfy it;
  - it applies at **every user-triggered entry point** (the status request, ISSUE_TICKET and the request call) before any RPC that can block. Fences that run inside an invocation that already passed the bound are not refused separately: FENCE_OWN after the user's own delete RPC (at most one per generation, so bounded by the 5 per 24 h admission limit) and the takeover inside ISSUE_TICKET. Pause-and-drain and the operator's fences are not user-triggered and are never refused;
  - its state, keying and failure behaviour (what happens when the bound's own store is unavailable) are part of the design.
- **Gate:** the mechanism is KAN-58 work and does not block KAN-57; its review and a passing D27 are required before deploy (overview §5).
- **Recommended direction (not a full mechanism):** reject a fence or status call for a user while one of that user's calls is already in flight, or apply a short per-user cooldown, in the Edge Function before it calls PostgREST. The mechanism, its state and its tests are KAN-58's to design and to bring to review (test D27).

**I-b implementation candidate, 2026-12-05 (local only; D27 remains open).** Migration 00007 adds `private.account_deletion_call_slots`, with no Auth FK and no direct service/client table grants. Claim takes a nonblocking transaction advisory lock derived from the full immutable user UUID and a fixed namespace. It checks user existence and atomically issues an opaque 60-second lease. Every user-triggered protocol RPC checks that lease under the same advisory transaction lock before taking potentially blocking row locks. A live transaction keeps exclusion even after its lease expires; an old call or release cannot use or remove a replacement lease. Expired slots are reclaimed on the next claim; no cleanup scheduler is assumed. Gate/store failure never permits dispatch. Hash collisions may delay unrelated users; they cannot authorize another user's operation.

The Edge adapter must claim before ticket, status and request work, release only its own call ID in `finally`, and treat busy/stale/unavailable gates as unavailable, never as deletion proof. A definitive `P0001` from the single destructive RPC retains the generation rejection proof; its account response still requires reconciliation. Claim expiry does not interrupt an already running transaction. Refreshing or replacing a lease cannot authorize a second destructive dispatch.

Internal FENCE_OWN needs no lease. It waits for the same advisory transaction lock and then the request row, under the existing five-second lock timeout; timeout is fence-not-completed and supplies no new proof. Operator FENCE_ALL bypasses the user gate and retains its bounded row wait, including while paused. The bound is one potentially blocking **user protocol transaction per user**, plus the already specified bounded internal cleanup fences; it is not a global request-flood limit. Separate-connection rollback probes observed the actual advisory wait, successful fencing after release, and unchanged generation after timeout. Weakening the wait was detected. Real multi-isolate Edge and pool-load D27 remain required.

The Auth backstop uses the same nonblocking key to serialize no-FK slot cleanup with claim. A permitted Admin delete can therefore receive transient `PF_DELETION_CALL_BUSY`; retry only after contention clears, without deleting request rows or disabling the trigger. User deletion and slot removal commit or roll back together. READ COMMITTED is enforced before the trigger's request check, so unsupported isolation is rejected before `USE_FUNCTION`. SQL tests cover the candidate; previous real-Auth Admin prototype evidence is not qualification of this final trigger.

### 5.2 App state machine

```mermaid
stateDiagram-v2
    [*] --> SignedIn
    SignedIn --> Confirming: Settings, Delete account
    Confirming --> SignedIn: Cancel, nothing sent
    Confirming --> FreshAuth: enter password, Delete
    FreshAuth --> Confirming: wrong password, rate limit, Auth unavailable
    FreshAuth --> Dispatched: fresh session for the same user id
    Dispatched --> Rejected: 401, 409, 429, 500 not_deleted
    Dispatched --> Deleted: 200 deleted
    Dispatched --> Unknown: 503 unknown, timeout, network loss after send
    Rejected --> SignedIn: temporary session signed out, message
    Unknown --> Reconciling: Check again, automatic on app start
    Reconciling --> Deleted: status deleted, or Auth user_not_found
    Reconciling --> SignedIn: status not_deleted, terminal after the server fence
    Reconciling --> Unknown: status unknown, offline, session_not_found; support path offered
    Deleted --> CleanedUp: local cleanup
    CleanedUp --> [*]: signed-out Account deleted screen
```

| State | Behavior |
|---|---|
| **Confirming** | One disclosure, then the password field and a destructive **Delete account** button. The disclosure says what is deleted (account, household, pantry and shopping lists), that it is permanent, that other signed-in devices lose access within an hour and keep any offline copy until they reconnect, and what remains in operational records (section 7). Cancel sends nothing. There is no typed confirmation phrase. |
| **FreshAuth** | First request an admission ticket with the main session (§5.1), then sign in through the isolated client (section 3). It asserts that the fresh session's user id equals the main session's user id; otherwise it aborts and signs the fresh session out. |
| **Dispatched** | The button is disabled and there is no cancel, because a dispatched request cannot be recalled. One request per tap. |
| **Rejected** | Nothing changed. The app proves temporary-session revocation using the raw logout contract in section 3; an ambiguous response remains cleanup-pending. Messages by code: `not_fresh` ("Please enter your password again"), `in_progress`, `rate_limited`, ineligible ("Contact support"), `not_deleted` ("Nothing was deleted. Try again later."), `try_later`, `already_deleted` (treated as Deleted), `reauthenticate` ("Please enter your password again"). |
| **Unknown** | Persist `pf.deletion.unknown = {user_id, at}` (not secret). The temporary session follows the single lifecycle in §3: it stays in memory until a terminal result. Show "We couldn't confirm whether your account was deleted." It is never retried automatically. Starting a new deletion requires Reconciling to reach a **terminal** result first. |
| **Reconciling** | The **status request** (§5.1) with the main session. `deleted`, or Auth's `user_not_found` → Deleted. `not_deleted` → SignedIn ("Your account was not deleted"), clear the flag, sign the temporary session out. `unknown`, offline or `session_not_found` → stay Unknown, offering "Check again" and the support contact. A plain `GET /user` returning 200 is **not** terminal and never clears the flag (N2). It runs again on every app start while the flag exists. |
| **CleanedUp** | The local sign-out (`removeLocalSession`: a session probe, `signOut({ scope: 'local' })` on the main client, a closing read) and the removal of the `pf.` and `sb-` keys run through the app's auth lock (KAN-197; lock wait 20 s). If the lock wait fails, they run once anyway, outside the lock. The sign-out tolerates errors and its result is ignored, because the server already removed the sessions. The service waits at most 20 s for it, but `removeLocalSession` can run up to 60 s (20 s probe, 20 s logout wait, 20 s closing read), so after a slow probe the SDK sign-out and the closing read can run after the lock is released. A stalled probe sends no SDK sign-out; the keys, including `sb-`, are still removed directly. The worst case in the Deleted state is 40 s (20 s lock wait plus 20 s service wait); before KAN-197 it was 20 s. Remove the PantryFlow AsyncStorage keys (session, verifiers, markers, unknown flag; the language preference may stay), reset the providers' in-memory household lists, and route to "Your account was deleted". Late in-flight responses are dropped by the existing scope guards (`isCurrent`). |

### 5.3 Further cases

- **Duplicate taps:** the button is disabled, and the server request row serializes requests.
- **Two devices:** the second gets 409 `in_progress` within 5 minutes, 401 or 410 after completion, or, later, fences the first request before proceeding. At most one deletion commits in every order (D20).
- **Replay of a captured fresh token:** after deletion, 401 because the user is gone. Before deletion, an attacker needs the token within 5 minutes plus a valid session; that is equivalent to a stolen fresh login and is documented as a residual risk.
- **Pool tie-up by one user (residual risk until the KAN-58 bound exists):** blocked fence or status calls could exhaust the PostgREST pool and delay other users' RPCs (§5.1, open item; measured locally: pool ceiling of 10 reached, one unrelated call waited 3.8 s once; the 5 to 8 s figure is an estimate, and whether an API-only user can hold the lock is not shown). The 5 per 24 h limit bounds admissions only.
- **Re-registration with the same email:** gets a new UUID. Nothing is keyed by email, so old request rows and flags cannot affect it. The local unknown flag compares `user_id`.
- **Offline other devices:** lose server access once their JWT expires (≤ 3600 s; PostgREST data access ends at once in practice, because the memberships are gone) and the refresh fails. Their local cache is cleared on their next authenticated refresh failure. **No promise of remote erasure of an offline device.**

## 6. Table-by-table hard-deletion contract

All of this happens in Auth's single deletion transaction, after the guard passes for an eligible graph.

| Data | Effect | Verified by |
|---|---|---|
| `auth.users` (U) | Deleted | D05 |
| `auth.identities`, `auth.sessions`, `auth.refresh_tokens`, `auth.mfa_factors`, `auth.mfa_amr_claims`, `auth.one_time_tokens`; also `auth.mfa_challenges` (via factors), `auth.mfa_recovery_code_sets`, `auth.oauth_authorizations`, `auth.oauth_consents`, `auth.webauthn_challenges`, `auth.webauthn_credentials` | Removed by Auth's FK cascades. [Feasibility FV-B3]: local confirmed; **hosted catalog (2026-12-04): the FK set and actions are identical**, including the newer tables (the app uses none of them). `refresh_tokens` and `mfa_amr_claims` go via sessions. | D05, D12 |
| `auth.scim_users` | `user_id` set to NULL (**SET NULL**, not a cascade); the row stays. It holds no PantryFlow data (no SCIM is configured). Hosted catalog, 2026-12-04 | — |
| `auth.flow_state` rows of U | **Deleted transactionally for exactly U under OD-B7(a), conditional on R-2b acceptance.** Historical FV-B3 baseline: without this implementation, the row survives a hard delete because there is no FK. They hold U's id and PKCE flow data, not pantry content. Hosted: the aggregate (9 rows, all older than 24 h) shows overdue rows, so the 24-hour cleanup is **not confirmed** (disabled cleanup, failing cleanup or changed provider behaviour are possible explanations; V12-3). **OD-B7 decided (owner, 2026-12-04): option (a)**, the function deletes U's rows in the same transaction, conditional on the acceptance criteria in retention R-2b. | D05 |
| `auth.audit_log_entries` | **Retained:** earlier entries only. With option X no `user_deleted` entry is written, because Auth's handler is bypassed. The ledger and the function's minimal log are the deletion audit. There is no FK. | Retention R-2 |
| `public.profiles` (U) | Cascade-deleted | D05 |
| `public.pantry_households` (H) | Cascade-deleted | D05 |
| `public.pantry_household_members` (U's, the only row of H) | Cascade-deleted | D05 |
| `public.pantry_items` in H | Cascade-deleted | D05 |
| `public.pantry_shopping_items` in H | Cascade-deleted; links inside H vanish with the rows | D05 |
| Rows elsewhere with `created_by = U` | None exist (G4) | D06 |
| `public.account_deletion_requests` (U) | Cascade-deleted | D05 |
| Storage | Not used; nothing to delete | — |
| Device-local data (this installation) | Cleared by CleanedUp | D13 |
| Other users' rows | Unchanged, byte for byte | D04, D05 |

Application data is **never** deleted in a separate request before the Auth user.

## 7. Retention inventory and restoration

No periods are invented. "Unverified" means it needs a plan or settings read (authorized) or a legal review.

| ID | Category | Data | Role | Period | Deletion mechanism | Justification | Status |
|---|---|---|---|---|---|---|---|
| R-1 | Live application data | Profile, household, pantry, shopping | PantryFlow (controller); Supabase (processor) | Until account deletion | Section 6 | Service | Specified |
| R-2 | Auth audit log | User id, email, phone, IP, actions | Same | Not written to the database (FV-A1 record); Auth logs kept 24 hours on the Free plan (pricing page, documentation claim) | None today; provider-retained | Security investigation | Provider-retained per FV-A1; revisit on a plan change. The OD-B4 decision covers support records (R-8), not this log |
| R-2b | Auth PKCE flow states | User id, flow type and timestamps of past confirmation and recovery flows | Same | No FK, so they survive deletion. **Hosted read 2026-12-04:** the aggregate (9 rows, all older than 24 h, oldest about 24 days 19 h) shows overdue rows; the 24-hour cleanup is not confirmed | **[Owner OD-B7, decided 2026-12-04]**: option (a), conditional on the acceptance criteria in the update below | Flow integrity | **Decided: (a), conditional** |
| R-3 | Supabase platform logs (API, Auth, function) | Request metadata, IPs, no bodies | Supabase (processor) | Unverified (plan-dependent) | Expiry | Operations | Unverified |
| R-4 | Database backups / PITR | Everything in R-1 and R-2 at backup time | Supabase (processor) | Unverified (plan-dependent) | Expiry; restore procedure below | Disaster recovery | Unverified |
| R-5 | Resend delivery records | Recipient email, subject, delivery events | Resend (processor) | Unverified (Resend plan) | Expiry or Resend deletion request | Delivery troubleshooting | Unverified, legal review |
| R-6 | Sentry (future, OPS-01) | Scrubbed crash data, no email | Sentry (processor) | Unverified until OPS-01 | Expiry; per-user deletion only if user ids are ever attached (not planned) | Crash diagnosis | Pending OPS-01 |
| R-7 | Device-local storage | Session, cache, preferences | User's device | Until cleanup or uninstall | CleanedUp on this device; other devices on their next refresh failure | — | Specified |
| R-8 | Support and external requests | Email thread, UUID, outcome | PantryFlow | [Owner OD-B4] | Manual | Proof of fulfillment | Owner decision |

**Restoration and the deletion ledger [Requirement approved, OD-B5, 2026-11-19; design below for review]:**

**Update 2026-11-26 (appended; the table above is unchanged):** facts found since, recorded in the [retention boundaries](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-11-26-deletion-retention-boundaries.md):
- **R-2:** the hosted project does not write Auth audit entries to the database (dashboard setting, FV-A1). Auth v2.198.0 writes a `user_deleted` entry with the email when the Admin API deletes a user, unless that storage is disabled.
- **R-2b:** Auth v2.198.0 deletes flow states older than 24 hours only when `DB.CleanupEnabled` is set, and the default is off (`cleanup.go`, `configuration.go`). Whether hosted enables it is unknown.
- **R-3:** on Free, API and database logs are kept 1 day and Auth audit logs 24 hours (pricing page, FV-A1).
- **R-4:** the hosted project has **no backups and no PITR** (Free plan, FV-A1).
- **R-8 (owner, 2026-11-26):** 90 days after case closure for the support thread and the minimal log, then deletion; subject to legal review and any legal hold.
- **R-2b (owner, 2026-11-26):** unknown retention is not accepted as final; no additional privileged deletion; confirm hosted cleanup or observe with an app-created account.
- **R-5:** Resend is the custom SMTP sender ([2026-11-09 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-11-09.md), [sender check](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-11-10-email-authentication.md)). Its retention is still unverified.

**Update 2026-12-04 (appended; the table and the 2026-11-26 update above stay as history):**
- **R-2b, hosted read** ([record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md), aggregate only): `auth.flow_state` has 9 rows, all older than 24 h, the oldest about 24 days 19 h. **The 24-hour cleanup is not confirmed; overdue rows were observed** (v0.12.1, V12-3). Possible explanations: cleanup disabled (Auth v2.198.0 runs it only with `DB.CleanupEnabled`), cleanup failing, or changed provider behaviour; the hosted Auth version was not re-read since 2026-11-21. The read shows ages only, not which rows belong to which user or whether that user was deleted.
- **OD-B7 reopened:** the owner's 2026-11-26 condition (hosted cleanup confirmed, or observed under KAN-77) is not met: the cleanup is not confirmed. **Owner decision 2026-12-04: option (a)**, conditional on its acceptance criteria (v0.12.2). Options as presented:
  - **(a)** the deletion function deletes U's `auth.flow_state` rows after the confirmed delete, in the same transaction. Acceptance criteria (V12-3), each a KAN-58 test, with the hosted parts in the pre-deploy catalog read or I-c:
    - the effective `SELECT` and `DELETE` privileges of the function's owner on `auth.flow_state`, and any RLS on it (local, and a hosted catalog read before deploy);
    - exact targeting by U's UUID: other users' rows, and rows without a user id, are unchanged;
    - a failing cleanup statement rolls back the whole deletion (no deleted user with a failed cleanup, no cleanup without the delete);
    - **concurrent flow creation:** with no FK, deleting the existing rows does not by itself prevent a flow-state insert for U that commits after the deletion (for example a recovery request in flight). KAN-58 shows by a deterministic interleaving whether Auth can still write such a row once U's user row is locked or gone; if it can, the residual is stated and covered by (b) or by disclosure;
  - **(b)** a periodic purge of rows older than N days. It needs a defined N, a scheduler (where it runs, under which role), and failure handling (alerting, and what a missed run means for retention);
  - **(c)** accept and disclose. It needs explicit owner acceptance and a disclosure text in the privacy notice (KAN-72).
  - **Recommendation: (a), conditional on the criteria above.** It removes U's rows when U is deleted and needs no schedule. The 2026-11-26 "no additional privileged deletion" decision would be changed by this choice.
- **R-8 and OD-B4** (owner, 2026-11-26) are unchanged: 90 days after case closure for **support records** (the support thread and the minimal log), subject to legal review and any legal hold. The decision does not set a period for the **Auth audit log (R-2)**: per the FV-A1 record, Auth audit entries are not written to the database, and Auth logs are kept 24 hours on the Free plan (pricing page, documentation claim). R-2 is provider-retained; revisit on a plan change.

Requirement: a restored backup never silently brings deleted accounts back into an accessible system.

| Ledger option | Survives a database restore? | New infrastructure | Verdict |
|---|---|---|---|
| A table in the same database | No: rolled back with the restore, losing exactly the deletions that matter | None | Rejected |
| Platform logs | Only within their (plan-dependent, unverified) retention | None | Fallback only |
| **One notification per completed deletion to the owner's mailbox, sent through the existing Resend account** | Yes: stored outside the database | None (Resend already sends Auth email) | **Proposed** |

**Ledger: intent and outcome** (N5; v0.6 adds V5-5, V5-7 and the Resend specifics).
- **Messages:** sent through the existing Resend account to the owner's mailbox, containing only:
  - the UUID;
  - the `request_id`;
  - the kind, one of:
    - `intent` (per generation);
    - `committed` or `not_committed` (per generation, under §5.1's single rule);
    - `account_deleted` (per account: UUID only, no generation);
  - **no timestamp or other sender-specific field in the payload.** Different resolvers then produce **byte-identical** payloads under the same key, which Resend requires (a changed payload under a key is rejected). The time comes from the mailbox's receive time.
- **Intent:** sent before the RPC (§5.1 step 3). No intent means no dispatch.
- **Outcome:** sent when the function or the status request reaches a terminal result.
- **Idempotency:** keys `intent-<g>`, `outcome-<g>` (carrying `committed` or `not_committed`) and `account-deleted-<uuid>`, with at most 3 attempts per sender.
  - Resend's idempotency window is **24 hours** [FV-B7: provider claim, not verified here; the check moved to I-c, no Resend setup now]. Later resolutions use distinct keys (`outcome-<request_id>-op-<n>`).
  - Duplicate messages are identical by construction, and restoration deduplicates them by key.
- **Crash boundaries:**

  | Crash point | Effect |
  |---|---|
  | Before the intent | No dispatch |
  | After the intent, before the RPC | The row stays `pending`; the next status call or request replaces the generation while the row exists, and records `not_committed` for it |
  | After the commit, before the outcome | The status call sees `user_not_found` and can't run, so the intent stays **unresolved** until the operator resolves it |

- **Operator reconciliation** (V5-7; frequency per OD-B5a, **owner 2026-12-04: daily during the beta and always before any restore**; revisit when deletions become frequent): list intents without an outcome, older than one hour. For each:
  1. Look the UUID up with `getUserById`.
  2. Read its request row, if it still exists.
  3. If the account is gone: send `account_deleted` for the UUID. The generation outcome stays absent unless g's own `committed` evidence exists.
  4. If it exists and the row no longer carries g as `pending`: send `not_committed` for g (replaced while the row existed).
  5. If it exists with the same `pending` generation: FENCE_ALL, then the same steps.
  6. Record the action in the support log.

  No automatic completion is claimed for this case.
- **Retention:** an intent and its outcome are kept for the longest backup or PITR retention plus 30 days **after the outcome**. Unresolved intents are kept until resolved. An intent is never discarded while its operation could still execute.
- **Durability, access, privacy:** independent of the Supabase database and its backups; owner mailbox only; the UUID is pseudonymous personal data kept as a minimal fulfilment record (legal review; privacy notice, KAN-72).

**Restore procedure** (operations runbook, owner-executed):
1. Restore into an **isolated** project and note the recovery point T.
2. **Selection by operation lifetime (V5-5).** Two independent sets, combined by UUID:
   - **Deleted set:** every UUID with an `account_deleted` message, or a `committed` outcome for any of its generations, whose **receive time is ≥ T − 24 h**, regardless of the intent's age or of whether its intents count as resolved.
   - **Unresolved set:** every UUID with an intent `intent-<g>` that has neither an outcome **for that same generation g** (`committed` or `not_committed`) **nor** an `account_deleted` message for the UUID, regardless of age. A `not_committed` for g1 never resolves an open intent for g2.
3. Resolve each selected UUID still present in the restored `auth.users`:
   - **in the deleted set:** re-apply;
   - **only in the unresolved set:** restoration stays **blocked** for it. Check production if it's still available;
   - `not_committed` messages only say that generation deleted nothing. They never remove a UUID from either set.
4. **Default completion [OD-B8, accepted; Codex conditions]:** applies only when production can't answer, and only with the owner's explicit approval per UUID. Requirements:
   - a **request-validity check**: a genuine function-sent intent with a `request_id`, **no `not_committed` outcome for that same generation** (a generation proven not to have deleted can't be the basis for completion), and a UUID that matches the restored user;
   - an **auditable resolution record** in the support log: date, operator, UUID, `request_id`, evidence and decision.
5. Re-apply a deletion by creating a new `pending` generation for the UUID, sending a new intent, then running `private.delete_own_account` as the operator, guarded. An ineligible graph goes through the support repair procedure.
6. Open access only when every selected intent is resolved and verified.

**External deletion requests** (no app access) **[Specified, N6]:**
- **Request channel:** the support email published under KAN-72, which is also the web deletion route Google Play requires.
- **Identity challenge:**
  - The operator looks up the UUID once by email at intake. From then on, only the UUID is used.
  - The operator sends a challenge **to the account's email address, never to a reply-to header**. It contains a random 128-bit code (for example 26 base32 characters) bound to a support reference and the UUID.
  - The code expires after 7 days and is single-use.
  - The support record keeps only a hash of the code.
- **Verification:** the requester returns the exact code. A sender address or subject line alone is never accepted.
  - A mismatched, expired or already-used code is rejected, and a new challenge can be issued.
  - Forged senders and replays are rejected (V03).
- **Execution:** create a `pending` generation, send the intent, run `private.delete_own_account` (guarded), then record date, UUID and outcome (R-8) and send the outcome message.
- **Timing:** a reply within the period stated in the privacy notice (KAN-72, legal review).

**Technical guarantees versus legal requirements:**
- This spec states technical behavior.
- These need a separate legal review, which this spec does not provide:
  - whether the retained categories (R-2 to R-5, R-8) and their periods satisfy GDPR and store policy;
  - the response deadlines.

## 8. Tests

These are proposed tests, not a claim that any currently passes. Destructive and concurrency tests run only in a disposable stack. Mocked Admin calls alone are not accepted as proof. Migration 00007 seeds the barrier paused (§2 item 2), so fixtures that exercise issue, admission or execution set `paused = false` first; D20, D22 and D25 test maintenance pauses, not the seed (v0.12.1).

| ID | Requirement | Oracle | Layer |
|---|---|---|---|
| D01 | Missing, malformed or expired bearer | 401; nothing deleted. Header cases (V12-2): no `Authorization` (with and without `apikey`), a bare JWT without a scheme, a wrong scheme (`Basic …`, `Token …`), a malformed `Bearer` (empty, extra parts, two tokens), the anon key as bearer | Function integration |
| D02 | Stolen or refreshed bearer without a fresh password | Token whose `amr` password entry is older than 300 s → 401 `not_fresh`; a client flag in the body → 400 | Function + Auth |
| D03 | Wrong password or Auth outage | App sign-in fails; the function is never called; no temporary session leaks | Comp + Auth |
| D04 | A targets B | Body `{user_id: B}` or any field besides `ticket` → 400. A's ticket can't admit B's row, because tickets are compared on the caller's own row. B's graph unchanged byte for byte | Function + DB |
| D05 | Eligible hard delete through the function | `rpc('pf_delete_own_account')` with the current generation → `'deleted'`; every section 6 row matches (including the FV-B3 auth cascades); B's data unchanged; U's refresh fails; `getUserById(U)` → 404 | Real Auth + DB |
| D06 | Ineligible graphs | Each G1–G4 failure → 409 with its code; nothing deleted (all rows and the audit table unchanged) | Fixture graphs + function |
| D07 | Membership race | Deterministic interleavings with two DB connections and `pg_locks` polling: (a) T2 inserts a membership into H and holds it; T1's `delete_own_account` call blocks; T2 commits; T1 aborts `extra_members`; full rollback. (b) T1's `delete_own_account` call holds its locks; T2's insert blocks; T1 commits; T2 fails its FK. | DB, plus one end-to-end run through the Edge Function and `pf_delete_own_account` |
| D08 | Ownership, second household and foreign attribution races; deadlock | The same method for each section 4.3 row; a forced deadlock aborts one side without a partial state | DB |
| D09 | Duplicate and replay | Concurrent calls within 5 min (OD-B3): one proceeds, the other 409. A later second request fences the first before proceeding. Replay after deletion → 401. At most one commit in every order | Function + DB |
| D10 | Failure before commit | Guard exception, or an injected FK failure → 500/409; full graph intact | DB + function |
| D11 | Commit, then lost response | The proxy drops the function's 200 → app Unknown → Reconciling (status) → `deleted`. A plain `GET /user` 200 before the fence is never treated as terminal. Re-registering the same email afterwards is unaffected | Function + Comp + Auth |
| D12 | Stale tokens after deletion | Old JWT: PostgREST returns no pantry, shopping or profile rows (memberships gone); Auth `GET /user` → `user_not_found`; refresh fails; the function → 401 | Multi-client API |
| D13 | Local cleanup | After Deleted, restart shows the signed-out screen; no cached rows; late responses dropped | Comp + Native |
| D14 | UX | Cancel before dispatch has no effect; no cancel after; errors announced; English and German; TalkBack | Comp + Native |
| D15 | Unguarded paths unchanged | The existing author-deletion tests (`database.test.cjs`, `shopping.test.sql`, `behavior.integration.ts`) and fixture cleanup preserve their business/retention assertions; KAN-201 may scope their fixtures to explicit IDs/households | Existing suites |
| D16 | Request table unreachable by clients | As `anon` and `authenticated`: insert, update, delete and select on `account_deletion_requests` are all denied | pgTAP |
| D17 | Activation never expires; generations bind | No row → existing semantics (D15). A row in any state with deletion outside the function → `PF_DELETION_USE_FUNCTION`. A function call with a fenced or older generation → `PF_DELETION_STALE`. The current `pending` generation of **any** age (including > 1 day) → G1–G4 checked at commit | pgTAP + DB **Local result (round 2): confirmed** |
| D18 | Freshness claims | Tokens with a `password` entry at 301 s → 401; `recovery`, `otp` or `magiclink` entries only → 401; refreshed token of a 10-minute-old password session → 401; wrong `aud`, `role` or `iss`, anonymous, or missing `session_id` → 401 | Function + Auth |
| D19 | Ledger | Exactly one intent before any dispatch (key `intent-<g>`); intent not accepted → FENCE_OWN, no dispatch, 503 `try_later`. Generation outcomes follow §5.1's single rule (`committed` or `not_committed`), and account outcomes are `account_deleted` per UUID. Payloads are byte-identical across senders, with no per-sender timestamp, so retries and competing resolvers deduplicate under the same key. Messages contain only UUID, `request_id` (generation messages) and kind | Function |
| D24 | Other deletion paths are refused | Admin API, dashboard or SQL deletion of a user **with** a request row → `PF_DELETION_USE_FUNCTION`, nothing deleted; a user without a row → existing semantics (D15) | DB + Admin API The oracle checks the database state and the **raw** HTTP body, because supabase-js reports only "Database error deleting user". **Local result (round 2): confirmed** |
| D25 | Database error propagation | **Every** prefix in the §4.2 table, including `RATE_LIMITED`, arrives through PostgREST at the service-role caller as `P0001` with message (and `details` for INELIGIBLE). The barrier raises `PAUSED` in issue, admit and delete, never in the fences. `57014` is observed as such. **Round 2 (local):** STALE, INELIGIBLE, PAUSED, IN_PROGRESS and REAUTHENTICATE were demonstrated, plus `MAINTENANCE` under its old name; `RATE_LIMITED` was **not** demonstrated. **Local result (round 3): confirmed**: every prefix including `RATE_LIMITED` and INELIGIBLE `details`, `PAUSED` from issue, admit and delete, `57014` at about 8 s, no `MAINTENANCE` in any function. **Local result (round 4a, 2026-12-04): confirmed**: `PF_DELETION_ACCOUNT_GONE` through all three wrappers (issue, admit, FENCE_ALL), with unrelated-FK controls that stay raw `23503`, including the same constraint name on an unrelated table and in another schema, and prefix and suffix names; the OD-B3 limits (A4) and the full prefix table (A5). **Not demonstrated:** message-language independence (A3: no non-English message catalog in the image); it holds by construction, as the handler reads no message text | Function + DB |
| D26 | Edge response mapping | With the real Edge Function, each database result (every prefix, `57014`, `55P03`, `PF_DELETION_ACCOUNT_GONE` in issue, admit and status, unrelated raw `23503` never interpreted as deletion proof, timeout, success) maps to the §5.1 response, ledger outcome and generation attribution, including `superseded`. A fence ending `55P03`, `57014` or any other error maps to 503 `unknown` and supplies no new generation proof: after a definitive `P0001` the outcome stays `not_committed`; on the "anything else" path there is none. Not testable with the prototype; this is part of the implementation verification | Edge Function |
| D27 | Pool protection (open, KAN-58) | Repeated fence and status calls by one user against a held row, sent **in parallel through several invocations**, cannot exhaust the PostgREST pool: an unrelated user's RPC is not delayed beyond its normal time, a reconciliation fence after an ambiguous result still runs, and a user's own reconciliation fences (one per admitted generation) cannot tie up the pool either. The mechanism is KAN-58's design (§5.1); a pre-deploy gate | Edge Function + DB |
| D20 | Fence and quiescence | Deterministic barriers through the real RPCs:<ol><li>A call held inside `pf_delete_own_account` before commit: a concurrent fence **waits**, and its result is terminal and matches the database.</li><li>**Pre-admission:** an invocation holding ticket T is paused before admission; a fence runs; release, and admission is refused (`reauthenticate`).</li><li>**Reactivation:** an old RPC is delayed before the database; a fence, a new ticket and a new request run; release the old call, which is refused `STALE`.</li><li>**Fence ordering (V6-3):** two fences complete in the reverse of their start order, then a ticket issued between them is presented: refused.</li><li>**Consumed ticket replayed:** after a successful admission, presenting the same ticket again → `in_progress` while the row is `pending`, or `reauthenticate` after a fence. Never admitted.</li><li>**Concurrent consumption:** two admissions with the same ticket at once → exactly one succeeds, and the other gets `reauthenticate` or `in_progress`.</li><li>**Stale call versus a newer deletion (V9-1):** generation g1's call returns `STALE` while g2's call (a) commits, or (b) is held past FENCE_OWN's lock timeout. Timing (round 3): a g1 call that reaches the row while g2's call holds it **blocks**, then returns `STALE` after g2 commits (a), or fails `57014` at the 8 s statement timeout; `STALE` during the hold (b) needs g1's call to finish before g2's call starts. Assert:<ul><li>no fence touches g2;</li><li>g1's generation outcome is **`not_committed`**: its own call definitively returned `STALE`, even when the account later disappears through g2;</li><li>in (a), the response is 200 `deleted` with `account_deleted`;</li><li>in (b), the response is 409 `superseded`, an **app response and never a ledger outcome**, or 503 `unknown` if the lookup fails;</li><li>no account-level `not_deleted` claim in either case.</li></ul></li><li>**Initially missing row, both orders (V9-2):**<ul><li>(a) **The fence inserts first** and holds its uncommitted insert: a concurrent ISSUE_TICKET waits. The fence returns `NULL`, which is correct because no generation existed; issuance then proceeds.</li><li>(b) **Issuance and admission commit first:** FENCE_ALL returns the admitted generation, invalidates it, and a call with it is refused `STALE`.</li></ul></li><li>**Paused draining:**<ol><li>Pause.</li><li>FENCE_ALL every pending row: it succeeds while paused.</li><li>ISSUE_TICKET, admission and delete calls raise `PAUSED`.</li><li>Resume, then issuance works again.</li></ol></li><li>**Competing ledger resolvers:** a status call fences g while g's delayed handler later receives `STALE`. Both compute `not_committed` for g with byte-identical payloads under `outcome-<g>`. Two further cases:<ul><li>a **lost or ambiguous** response for g, followed by the account disappearing (`gone`): `account_deleted`, and **no** generation outcome for g;</li><li>a **definitive** `STALE` for g, followed by the account disappearing: `not_committed` for g, plus `account_deleted`.</li></ul></li><li>**Issue, admit and fence interleavings:** each order of these three on one user leaves at most one live generation, and never admits a ticket issued before a completed fence.</li></ol>At most one deletion commits, matching the current generation | DB + Function **Local result (round 2): confirmed**, with `pg_blocking_pids` proof; the concurrent-orders oracle is weak (no commit-order log). **Local result (round 3): confirmed** for both missing-row orders, paused draining, and stale versus newer. Competing resolvers: byte-identical payloads, computed **sequentially** (not concurrent delivery or Resend deduplication). Ambiguous-then-gone: the lost response was **simulated**. Commit-order log: 0 violations over 1250 operations, 137 admissions and 73 deletions, but **the replay is not an exact commit-order check**: it sorted millisecond-precision client timestamps and broke ties by xid (Codex, round-3 review). It supports the recorded workload only. **Round 3b redid it:** ordered inside PostgreSQL by `pg_xact_commit_timestamp(xid), seq` at microsecond precision, with no xid tie-breaker. Over 1242 operations, 127 admissions and 70 deletions, there was 1 tie (two transactions on independent users) and 0 violations, with the history retained. It strengthens the evidence but isn't exhaustive: sampled orders, direct pg connections, and the forced-order delete oracle was uninformative, so committing deletions come from the racing workload only. The oracle is a **local test technique**: `track_commit_timestamp` needs a server restart, and xid order is **not** commit order, so it isn't a hosted check |
| D21 | Late delivery | An RPC delayed far beyond any window with an eligibility change injected meanwhile (same generation): G1–G4 re-checked at commit and the call aborts; the other member's graph is intact. With a newer generation it is refused as `STALE` | DB + Function **Local result (round 2): confirmed** |
| D22 | Maintenance admission barrier (V5-6) | A request paused **between its maintenance check and its upsert** while the pause is set: the pause waits for it or it fails `PAUSED`; it never becomes executable during repairs. An RPC in flight finishes before the pause commits; later RPCs fail `PAUSED`; drain fences every `pending` row | DB + Function **Local result (round 2): confirmed**; round 3 regression with the uniform `PAUSED` |
| D23 | Temporary-session lifecycle (V5-8, V6-4) | The fresh tokens stay in memory through Unknown. A first raw logout fails (network); after connectivity returns, the retry gets 204 and the fresh session's refresh fails. With an **expired access token and a valid refresh token**: 403 `bad_jwt` → refresh → logout 204, with no endless loop. A 403 other than `session_not_found` or expired `bad_jwt` leaves revocation pending. App killed → orphan documented | Comp + Auth |
| V01 | Diagnostics | Function logs and crash payloads contain no password, token, authorization header or email | Review + test |
| V02b | Old intent across the recovery point (V5-5) | Intent created two days before T; backup at T; deletion committed after T, with or without its outcome mail; restore → the UUID is selected, and access stays blocked until the deletion is re-applied or resolved | Operational exercise |
| V02c | Restore selection never skips a resolved deletion | An account whose intents are all resolved (`committed`, or `account_deleted` after an ambiguous response) and whose deletion message was received after T − 24 h is **selected and re-applied**; a `not_committed` message for another of its generations doesn't remove it. A UUID with only `not_committed` outcomes and the account present isn't re-applied. **Selection logic demonstrated locally (round 3)** as a pure function over recorded messages, including the messages from D20's outcome cases; the operational exercise remains | Operational exercise |
| V02 | Restore rehearsal and crash boundaries | Terminate the function before the intent, after the intent, after the commit, and after the outcome send. The disposable restore then either re-applies the deletion (`account_deleted` or `committed`), skips it (`not_committed`), or **stays blocked** on the unresolved intent until it's resolved. Never silently reopens a deleted account | Operational exercise |
| V03 | External request | The runbook is executed on a fixture account. A correct code is accepted. A forged sender without the code, a wrong code, an expired code and a replayed (used) code are each rejected. Another user is unaffected | Manual |
| G01 | Regression | Signup, confirmation, login, CRUD and household-isolation suites green | Existing suites |

**Feasibility verification items** (separate authorization; disposable environment):

| ID | What it checks |
|---|---|
| FV-B1 | **Local: done.** Trigger creation as `postgres` works; it fires for Auth's deletes; ineligible deletions roll back fully, including the audit entry; the experimental guard ignored rows older than 5 minutes, which v0.5 deliberately reverses (no time condition; D17 must be re-run against the v0.5 guard); clients are denied the request table. **Hosted catalog (2026-12-04): confirmed (permission part):** `postgres` holds TRIGGER on `auth.users`; the owner is `supabase_auth_admin`; `postgres` is not a member. **Hosted run** (the trigger fires for Auth's deletes and refuses a guarded user): I-c post-deploy. |
| FV-B2 | **Done:** all six interleavings (three patterns, each in both orders) proven blocking through `pg_locks` and `pg_blocking_pids`, with the expected outcomes. Caveat: T1 was a direct SQL delete, while Auth's own path was exercised in FV-B1. |
| FV-B3 | **Done (local v2.198.0):** cascades confirmed, plus `flow_state` without an FK. **Hosted catalog (2026-12-04): confirmed**: the FK set and actions equal local, plus newer Auth tables (§1, §6); hosted Auth schema migration is newer than local, so re-read the Auth version before deploy (pre-deploy gate, overview §5). |
| FV-B4 | **Done for Auth:** `iat` changes on refresh while the password timestamp stays, and a new sign-in creates a new timestamp. **Local (round 4b, 2026-12-04): done:** gateway refusals, in-function JWKS and `getClaims` verification, the freshness matrix, real-token ageing (270 s passes, 305 s fails), logged-out session (check 2 required), recovery and magic-link `amr` method `otp`, SDK error mapping (§3). **I-c post-deploy:** the hosted gateway (including an `apikey`-only request), hosted JWKS and `iss`, and a real `is_anonymous` token. |
| FV-B5 | **Done (Admin API path, now superseded by option X):** raw REST 500 with `P0001 PF_DELETION_INELIGIBLE: <code>`; supabase-js hides it. Relevant only to the trigger's backstop (D24). |
| FV-B9 | **Local: confirmed (round 2)**: the exact boundary, the privileges listed in §2, cascades as in §6 (`flow_state` survives), `set_config` reaching the trigger, `anon` and `authenticated` refused (42501), `private` not exposed (PGRST106). Round 3 regression confirmed, including `pf_deletion_fence_own`. **Hosted catalog (2026-12-04): confirmed (permission part):** `postgres` holds DELETE on `auth.users`; default privileges in `public` grant `anon` and `authenticated`, so the explicit REVOKE is required; schema `private` is absent (migration 00007 creates it). **Hosted run** (function deletes, `set_config` reaches the trigger, cascades, `anon` and `authenticated` get 42501, `private` answers PGRST106): I-c post-deploy. |
| FV-B10 | **Local: confirmed (round 2)**: `P0001` code, message and `details` intact through PostgREST. **Hosted catalog (2026-12-04):** `authenticator` timeouts 8 s / 8 s, `authenticated` 8 s, `anon` 3 s, equal to local; exposed schemas are not a role setting on hosted. **Hosted run** (`P0001` code, message and `details` through hosted PostgREST): I-c post-deploy. |
| FV-B11 | **Retired in 0.7:** the clock comparison was replaced by the ticket (§5.1). |
| FV-B6 | **Local (round 4b, 2026-12-04): not demonstrable as the CLI configures the stack** (no rate-limit header, so no limiter). With a configured header (supplementary Auth container): the key is the header's leftmost value; per-request rotation evades it; host and function have separate buckets by address. **Hosted keying: provider claim, I-c check** (§3). The demonstrated bound is the 5 per 24 h admission limit. |
| FV-B7 | **Moved to I-c** (owner decision, 2026-12-04): Resend idempotency-key behaviour and retention window for the ledger messages (sandbox or test domain only). No Resend account, domain or key is set up now. Open. |
| FV-B8 | **Local (round 4b, 2026-12-04): done.** One waiter: fence `55P03` at about 5 s, delete `57014` at about 8 s, invocation about 18 s. Three parallel invocations: fences `57014` or `55P03` between about 5 and 8 s (up to the 8 s statement timeout), invocation about 24 s; ten blocked RPCs exhausted the local pool (§5.1, open item). **Hosted catalog (2026-12-04):** `authenticator` timeouts 8 s / 8 s. **I-c post-deploy:** hosted invocation limits (documentation claim: 150 s Free, 400 s paid) and pool behaviour. |

## 9. Slice 4 compatibility

These assumptions must be replaced, not relaxed, before sharing is enabled:

- **Owner deletion with other members:** today G2 rejects it. Slice 4 must choose between ownership transfer and household deletion with member notice, and only then change G2.
- **Ownership transfer:** a new privileged write path that must take the guard's lock order.
- **Non-owner member deletion:** today G1 rejects it (no owned household). Slice 4 must define leaving the household, keeping shared rows with `created_by` set to null, and how the member's attribution is presented.
- **Invitations:** pending invitations to or from U need a defined cascade or revocation. No invitation table exists today.
- **Historical attribution:** G4 becomes a real branch once rows in shared households carry U as creator. The SET NULL semantics already pinned by tests are the likely basis.
- **Concurrent membership operations:** every new membership writer obeys section 4.3's lock order, and the deterministic race tests extend to it.

The present guard stays fail-closed until a reviewed Slice 4 contract replaces it.
