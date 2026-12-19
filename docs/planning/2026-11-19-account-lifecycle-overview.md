# Account lifecycle — overview, threat model and decisions

**Version 0.12.2, 2026-12-04.** **Owner decisions 2026-12-04 (v0.12.2):** OD-B7 option (a), conditional on its four acceptance criteria (deletion spec §7, R-2b); OD-B5a daily during the beta and always before a restore (deletion spec §7); OD-B3's 5-minute in-flight window confirmed.

**Version 0.12.1, 2026-12-04.** Codex evidence review of v0.12 ([record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/reviews/2026-12-04/README.md)): stale statuses updated (V12-6), the I-c list split into a pre-deploy gate, post-deploy checks and an activation gate (V12-4), OD-B7 wording (V12-3). Details in [spec v0.12.1](2026-11-19-account-deletion-spec.md).

**Version 0.12, 2026-12-04.** Package I-a (KAN-57 close-out) folds in [round 4a](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4a.md) (local), [round 4b](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-account-lifecycle-feasibility-round4b.md) (local; documentation claims labelled), the [hosted catalog read](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md) (hosted, read-only) and the [FV-A1 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-21-hosted-auth-read-fv-a1.md). See [deletion spec v0.12](2026-11-19-account-deletion-spec.md) and the [approval summary](2026-12-04-kan57-approval-summary.md). This is not an implementation authorization.
- **OD-B3 accepted** (owner, 2026-12-04): 5 per user per 24 h, **5-minute** in-flight window. The spec used 2 minutes; it now says 5.
- **OD-B4 and OD-B7 rows** now show the owner's 2026-11-26 decisions (they were still "Open" in the table). **OD-B7 is reopened:** the hosted aggregate (9 rows, all older than 24 h, oldest about 24 days 19 h) shows overdue rows, so the 24-hour cleanup is not confirmed (v0.12.1: disabled or failing cleanup or changed provider behaviour are possible explanations); the 2026-11-26 condition (cleanup confirmed) is not met. Owner decision needed.
- **FV-A1 is done** (2026-11-21 record). The access-token lifetime, the one gap, was read by the owner on 2026-12-04: 3600 s, matching OD-A8.
- **Local verification** (rounds 4a and 4b) and the **hosted catalog read** are done; the hosted "it runs" checks moved to I-c (§5). FV-B7 (Resend idempotency) moved to I-c.
- **New open design item for KAN-58:** a per-user bound on fence and status calls (pool protection).

**Remaining before implementation authorization (state at v0.12, 2026-12-04):**
- **Local:** done, except the A3 language note: that `PF_DELETION_ACCOUNT_GONE` classification is independent of the message language holds by construction but was **not demonstrated** (no non-English message catalog in the image).
- **Hosted catalog:** done (FV-B1, B3, B9, B10 permission parts, FV-B8 settings). **FV-A1:** done (2026-11-21 owner dashboard read; the access-token lifetime 3600 s read by the owner in the dashboard on 2026-12-04).
- **Hosted post-deploy checks:** moved to **I-c** (owner decisions 4 and 5): the list is in §5.
- **Owner decisions:** none open for KAN-57. OD-B7 decided 2026-12-04 (option (a), conditional) and OD-B5a decided 2026-12-04 (daily during the beta, always before a restore).
- **Review:** the Codex review of v0.12 is done (verdict "close with fixes"); v0.12.1 applies the fixes ([record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/reviews/2026-12-04/README.md)).
- **Toolchain:** full CLI-3.x compatibility and a fresh Android regression (unchanged).
- **Phone:** FV-A3, TalkBack and native lifecycle checks (unchanged).
- **Edge/provider:** local verification of claims, limiter keying and invocation times is done; hosted gateway and keying, ledger idempotency (FV-B7), hosted invocation limits and D26 are I-c or implementation-time.
- **Operational:** the `flow_state` decision (OD-B7), a restore and crash rehearsal, and external-request verification (unchanged). OD-B4 is decided (2026-11-26), subject to legal review.

**Version 0.11.5, 2026-11-20.** Codex evidence review of round 3b (`b35392c`): **local round-3b feasibility closed**, with the open D25 extension (`PF_DELETION_ACCOUNT_GONE` through all three wrappers, unrelated-FK controls including same-named constraints). This is not an implementation authorization. One Low wording fix in D26 is applied. Payload equality and restore selection remain modelled evidence, not proof of Resend delivery, concurrent deduplication or an operational restore.

Codex indicates no further architecture redesign or broad local concurrency round.

**Version 0.11.4, 2026-11-19.** This version adds the [round-3b evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round3b.md) in a disposable local stack. All four cases were confirmed:
- the full-precision commit-order check (0 violations, 1 tie on independent users, not exhaustive);
- FENCE_ALL's pending-only return;
- lookup failure after a proven fence;
- the `23503` constraint name.

Deletion spec v0.11.4 replaces message matching with a dedicated prefix, `PF_DELETION_ACCOUNT_GONE`. That's specified, not yet verified, and goes to the implementation's D25.

**Next:** a Codex evidence review of round 3b. The hosted, toolchain, phone, Edge/provider and operational gates stay open.

**Version 0.11.3, 2026-11-19.** This version responds to the Codex evidence review of round 3 (`231e294`). There were three Medium findings, with no redesign or policy decision:
- the commit-order replay isn't an exact check yet;
- FENCE_ALL's pending-only return is untested;
- a lookup failure after a proven fence had contradictory generation outcomes.

The spec and evidence are corrected and qualified (deletion spec v0.11.3).

**Next:** a focused local round 3b (commit-order oracle, FENCE_ALL return, lookup-failure helper cases, constraint-specific `23503`), which needs owner authorization. The hosted, toolchain, phone, Edge/provider and operational gates stay open.

**Version 0.11.2, 2026-11-19.** This version adds the [round-3 evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round3.md) for deletion spec v0.11.1, in a disposable local stack:
- **Confirmed locally:** all 11 cases. Both missing-row orders, paused draining, stale versus newer, competing resolvers, ambiguous-then-gone, every D25 prefix, the commit-order-logged D20.7 (0 violations, not exhaustive), V02c selection logic, and the round-2 regression.
- **Folded in:** seven clarifications (deletion spec v0.11.2), none a policy change.
- **Next:** a Codex evidence review of round 3. The hosted, toolchain, phone, Edge-integration and operational gates stay open.

**Version 0.11, 2026-11-19.** This version responds to the Codex review of v0.10 (`0ecad1e`):
- **High:** the fences skip the maintenance barrier, so draining works while paused.
- **Medium:** one authoritative generation-outcome rule (`committed` or `not_committed`), separate from the account-level `account_deleted`, with timestamp-free identical payloads.
- **Medium:** the missing-row test covers both orders.

Codex: round 3 is the right next step after these corrections. No new policy decision or redesign is indicated.

**Version 0.10, 2026-11-19.** This version responds to the Codex evidence review of v0.9 (`b86cc6c`; `docs/reviews/2026-11-19/specs-v0.9-evidence-review.md`, verdict "request changes"):

- **V9-1 (High):** FENCE_OWN and per-generation outcome attribution, with the new kind `superseded`.
- **V9-2 (Medium):** ENSURE_ROW serializes first-row creation before the generation is read.
- **V9-3 (Medium):** a uniform `PF_DELETION_PAUSED` prefix; D25 covers every prefix; D26 separates Edge mapping.
- **V9-4 (Low):** the evidence's gateway timing is corrected.

**Next:** a local verification round 3 for the V9-1 to V9-3 failure cases and a commit-order-logged D20.7, which needs owner authorization. The hosted, toolchain, phone, Edge-integration and operational gates stay open, as listed by Codex.

**Version 0.9, 2026-11-19.** This version adds the [round-2 evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility-round2.md) in a disposable local stack (CLI 3.2.0, Auth v2.198.0):

- **Confirmed locally:** FV-B9, FV-B10, D17, D20.1–D20.7, D21, D22, D24, D25, and the R18 and R20 server facts.
- **FV-A9:** a local configuration bound (Auth's maximum request duration of 10 s) and demonstrated disconnect cancellation, with stated limits.
- **Folded in:** the eight spec clarifications it found. FENCE reads the previous generation; `GONE` is unreachable; one error-prefix table; explicit privileges; PostgREST role timeouts; the `auth.users` trigger can't be disabled; the D24 oracle uses the raw body; D20's replay code.
- **Hosted:** all hosted verification remains open.

**Version 0.8, 2026-11-19.** This version responds to the Codex review of v0.7 (`1c0225e`; `docs/reviews/2026-11-19/specs-v0.7-review.md`, verdict "request changes"):

- **V7-1 (High):** same-account binding of the replacement sign-in.
- **V7-2 (Medium):** recovery when the replacement session is lost.
- **V7-3 (Low):** completion wording.
- **Tests:** R19, R20 and D20 extended; FV-B9 privileges detailed.

Codex: no further deletion-architecture redesign or product-policy decision is indicated. OD-A11 is recommended with the same-account binding, and it remains the owner's decision.

**Version 0.7, 2026-11-19.** This version responds to the Codex review of v0.6 (`4c71e12`; `docs/reviews/2026-11-19/specs-v0.6-review.md`): three High findings and two Medium. Codex judged that the request-bound deletion architecture and the restore selection need no redesign.

| Codex v0.6 finding | 0.7 correction | Where |
|---|---|---|
| V6-1 (High): `session_not_found` isn't a global logout | Only a 204 from `scope=global` with a live session counts. Otherwise **reauth_required**: sign in, then `scope=others` must return 204 [OD-A11, proposed] | Password §3.3, §4.1; decision record A1; R18, R20 |
| V6-2 (High): the marker is written after the crash boundary | `pf.auth.credential_op` is written **before** dispatch, with the phases dispatching → signout_pending → revoked or reauth_required, plus restart rules and interrupted cleanup | Password §3.3; R19 |
| V6-3 (High): the fence cutoff isn't monotonic or clock-safe | Admission needs a **single-use ticket**; every fence clears it. The proof is logical (equality under the row lock), with no clocks | Deletion §5.1; D20 |
| V6-4 (Medium): expiry is 403 `bad_jwt`, not 401 | Proactive refresh at `exp` − 60 s; `bad_jwt` with an expired `exp` → refresh and retry; otherwise the session is unusable | Password §3.3; deletion §3; R18, D23 |
| V6-5 (Medium): the private function isn't reachable over RPC | `public.pf_*` wrappers (`SECURITY INVOKER`, service-role-only `EXECUTE`) around the `private` implementations; the private schema stays unexposed | Deletion §2; FV-B9, FV-B10 |
| Test and verification alignment | D04, D07, D19, D20, D23, R18–R20, FV-A9 (provider and configuration bound with cancellation), FV-B9/B10 (exact boundary); FV-B11 retired | Both specs |

**Version 0.6, 2026-11-19.** This version responds to the Codex review of v0.5 (`ef89b30`; V5-1 to V5-8) and to the owner decisions of 2026-11-19, recorded as **Amendment 1** to the decision record:

- **OD-A10:** close the session.
- **OD-B9:** deletion through a request-bound database function.
- **OD-B8 and OD-B6:** accepted.

**Codex findings V5-1 to V5-8, where 0.6 addresses them:**

| Codex v0.5 finding | 0.6 correction | Where |
|---|---|---|
| V5-1 (High): fencing misses delayed admission and reactivation | `private.delete_own_account(p_user, p_request)` checks the request generation inside its one transaction, so old calls fail `STALE`. Admission requires a password sign-in newer than `fenced_at`. FENCE inserts the row, so there are no zero-row fences | Deletion §2, §4.2, §5.1; D20 |
| V5-2 (High): a pending password update commits after Confirmed | No confirmation after uncertainty: FinalSignOut, and the sign-in screen decides. A late commit is a documented residual, bounded by FV-A9 | Password §3.3; R10c |
| V5-3 (High): TransitionIncomplete restart and adoption retry | Transition removed. The `pf.auth.signout_pending` marker resumes the proven logout on restart, independently of `amr` | Password §3.3; R19 |
| V5-4 (High): SDK sign-out isn't evidence of a 204 | Raw logout, accepting only 204 or 403 `session_not_found`, for both the password and deletion temporary sessions | Password §3.3; deletion §3; R18, D23 |
| V5-5 (High): restore filtering by intent time | Selection by operation lifetime: every unresolved intent regardless of age, plus `deleted` outcomes at or after T − 24 h regardless of intent age; retention counts from the outcome | Deletion §7; V02b |
| V5-6 (High): maintenance admission race | A barrier row: admission and the function read it `FOR SHARE`, and the pause `UPDATE` waits for them and excludes later ones | Deletion §4.3, §5.1; D22 |
| V5-7 (Medium): status can't finish the ledger after deletion | Assigned to operator reconciliation; no automatic claim | Deletion §7 |
| V5-8 (Medium): local sign-out drops retry credentials | Tokens stay in memory, raw logout with retry, orphan documented | Deletion §3; D23 |
| Resend specifics | Bounded retries, a byte-identical immutable payload without a sender timestamp, the 24 h idempotency window, distinct keys for later resolutions, duplicates tolerated | Deletion §7 |

**Superseded in 0.5 by 0.6:**
- the Transition and Check design (N3/N4 are now addressed by FinalSignOut);
- the Admin-API execution path (N1/N2 are now addressed by request-bound execution). This version responds to the Codex review of baseline `f1028869` (`docs/reviews/2026-11-19/specs-v0.4-review.md`), whose verdict was NO-GO with five High findings, N1–N5.

- 0.5 corrects N1–N8 and the `ab83b0f` delta:
  - deletion guard without expiry;
  - fence-then-lookup quiescence;
  - the session transition after password updates;
  - a crash-safe intent/outcome ledger;
  - the external-request challenge;
  - controlled announcements;
  - one temporary-session lifecycle.
- It adds owner decisions OD-A10 and OD-B8, and updates OD-B6.
- 0.2 recorded the owner decisions; 0.3 added the runtime results from the [feasibility evidence](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-19-account-lifecycle-feasibility.md).

**Codex findings N1–N8, where 0.5 addresses them:**

| Codex finding | 0.5 correction | Where |
|---|---|---|
| N1 (High) expiry disables the guard | No time condition: `pending` is always guarded, `fenced` is refused, and only users who never had a row are unguarded | Deletion §2, §4.2; D17, D21 |
| N2 (High) "user exists" isn't a rollback proof | FENCE(U) waits for a mid-commit delete (FOR SHARE vs UPDATE) before the lookup; the status request does app reconciliation; `GET /user` 200 is never terminal | Deletion §5.1, §5.2; D11, D20 |
| N3 (High) authentication doesn't prove update or revocation | Transition: an isolated password sign-in, adoption, then an explicit `signOut others`. Confirmed claims only "this password works, others are signed out"; failed checks stay unknown | Password §3.3, §4.1; R10, R10b, R10c, R11 |
| N4 (High) a stolen continuing recovery session | Transition revokes the recovery session server-side before Confirmed. Residuals (theft during RecoveryPending; offline TransitionIncomplete) go to the owner as [OD-A10] | Password §4.3; R15b |
| N5 (High) the ledger crash gap | Intent before dispatch (no intent, no dispatch), outcome after, Resend idempotency keys; unresolved intents block restoration [OD-B8] | Deletion §7; D19, V02 |
| N6 (Medium) external identity | A 128-bit, single-use, 7-day challenge sent to the account address; forged-sender and replay rejection | Deletion §7; V03 |
| N7 (Medium) live region versus announcement limits | A visual line without a live region, plus a controlled `announce()` on state changes; phone TalkBack check | Password §2.6; P13, P13b |
| N8 (Low) temporary-session contradiction | One lifecycle: in memory until a terminal result; orphan on app death documented | Deletion §3, §5.2; D23 |
| Delta `ab83b0f` | `validation_failed` means "too long" only with the over-72-byte context; unknown or post-send failures never say "not changed"; P17 covers SDK-normalized errors | Password §2.6 |

This page connects the two technical specifications:
- [password policy, recovery and sessions](2026-11-19-password-recovery-session-spec.md) ("password spec", items marked A);
- [account deletion, retention and privileged boundary](2026-11-19-account-deletion-spec.md) ("deletion spec", items marked B).

The authority is the [Slice 3 decision record](2026-11-19-slice-3-decision-record.md), sections 5 and 6.

**Implementation remains NO-GO** until the owner decides the items in section 4, the authorized feasibility items in section 3 are complete, and the Codex follow-up review is done.

## 1. Threat model

| Actor or capability | Asset | Control | Where |
|---|---|---|---|
| Unauthenticated direct API caller | Deletion Edge Function, deletion database function | Gateway JWT verification, then `getUser` (user and session exist). The database function has `EXECUTE` for `service_role` only, and the service key lives only in the Edge Function | Deletion §2, §3 |
| Holder of a stolen or refreshed bearer | Account existence | Fresh `amr` password entry (≤ 300 s) on a live session; a refresh can't create one | Deletion §3 |
| Holder of a stolen session | Password, the owner's other sessions | `update_password_require_current_password` (OD-A4); without it, takeover is possible | Password §4.3 |
| Authenticated A targeting B | B's account and data | Target is always the verified caller; any body field → 400 | Deletion §3 |
| Overlapping, delayed or replayed deletions | Re-registered account, partial state | Request generations (`request_id`) checked inside the deletion transaction; admission newer than the last fence; FENCE quiescence; immutable UUID; no automatic retry | Deletion §4, §5 |
| Concurrent privileged membership or ownership writer | Other members' data | G1–G4 with row locks inside the deletion function's transaction; maintenance barrier with pause-and-drain; trigger refuses other paths for users with a request row | Deletion §2, §4 |
| Forged, replayed, wrong-purpose or intercepted reset link | Password, current session | PKCE verifier on this installation; recovery purpose from the local verifier plus `amr`; no exchange while signed in | Password §3 |
| Mass recovery or guessing traffic | Mail quota, privacy | Provider limiters and neutral replies; client cooldown is feedback only | Password §5 |
| Attacker exhausting a shared rate-limit bucket | Everyone's deletion ability | Mechanism B keeps password checks on the phone's address; per-user function limits | Deletion §3 |
| Operator restoring a backup | Deleted accounts | Isolated restore plus an out-of-band UUID ledger re-applied before access | Deletion §7 |
| Diagnostics and logs | Credentials, identifiers | No passwords, tokens, headers, codes or emails in app, function or crash logs | Password R14, deletion V01 |

**Out of scope:**
- a compromised mailbox, which can always reset the password;
- a stolen password;
- a compromised service-role key;
- rooted devices.

These limits stay explicit. They do not justify weakening the controls above.

## 2. Finding disposition

Codex review: original findings H1–H5 and M1–M3; follow-up findings F1–F3.

| Finding | Disposition | Where | Status |
|---|---|---|---|
| H1 Freshness has no server-verifiable contract | Two mechanisms specified. B (fresh sign-in, `amr` password ≤ 300 s, live session, caller-bound, no target field) is recommended over A (password in the function), because of A's shared rate-limit bucket | Deletion §3 | Specified; OD-B1, FV-B4 |
| H2 Household safety and transaction boundary | G1–G4 with row locks inside `private.delete_own_account`'s single transaction, bound to the request generation (OD-B9); maintenance barrier; trigger backstop | Deletion §2, §4, §5.1 | Specified (Codex 0.5: N1 resolved in design); FV-B9 and D20–D22 to prove |
| H3 Fifteen characters is version-dependent; byte maximum | Code points for the minimum and 72 UTF-8 bytes for the maximum; v2.198.0 or later required (v2.197.0 counts bytes); full boundary table | Password §2 | Blocked on OD-A1, FV-A1, FV-A2 |
| H4 Recovery purpose, active account, restart | State machine; trusted purpose = local recovery verifier plus `amr`; no exchange while signed in; cold-start rule via `amr` and a completion marker | Password §3 | Specified; OD-A3, FV-A3, FV-A4 |
| H5 Uncertain outcomes | 0.6:<ul><li>**Password:** an uncertain outcome claims nothing; FinalSignOut, and the sign-in decides (OD-A10).</li><li>**Deletion:** FENCE (row inserted, generation replaced, waits for an in-flight call) before any terminal "not deleted".</li></ul>No automatic destructive or credential resend | Password §3.3; deletion §5 | Specified; R10, R10b, R10c, D20 |
| M1 Session effects | A recovery or uncertain outcome ends every session with a proven global logout; a confirmed in-app change keeps the current session, with the update's 200 (atomic revocation) as evidence; the outstanding-JWT window is documented | Password §4.1, §4.3 | Specified; R11, R15b, R18, R19 |
| M2 Retention and restoration | Inventory R-1 to R-8; crash-safe intent/outcome ledger with blocking unresolved intents (N5); external challenge (N6) | Deletion §7 | Specified; periods unresolved (OD-B4); OD-B8 |
| M3 Abuse controls and failure UX | Provider versus app enforcement table; neutral recovery for 200 and 429; generic wrong-password errors; one disclosure plus password for deletion | Password §5; deletion §5.2 | Specified; OD-A7 |
| F1 64 characters versus byte maximum | At least 64 ASCII; 18 code points guaranteed for any script; minimum in code points, never silently bytes | Password §2.1, §2.3 | Blocked on OD-A1 |
| F2 Update and revocation failure semantics | Atomic in the provider when the request carries a session id. "Changed" is claimed only on a 200; lost responses go to FinalSignOut `unknown` | Password §4.1 | Specified |
| F3 Conditional compromised-password protection | Applicability rule: entitlement read-back, fail-open if enabled, recorded limitation otherwise; no purchase | Password §2.5 | Owner OD-A6; FV-A1 |

## 3. Provider assumptions requiring verification

Each needs separate authorization, in an isolated disposable environment unless it is a hosted read.

Status after package I-a (2026-12-04):
- **Done:** A1 (hosted read, 2026-11-21 record; access-token lifetime 3600 s read by the owner on 2026-12-04, matching OD-A8), A2 (Auth behavior), A4, A5 (local), A6, A7, B2, B5; B1, B3, B4, B8, B9 and B10 as stated per row below (local, hosted catalog, or both).
- **Open:** A2 (project suites on CLI 3.x, including a fresh Android regression), A3 (phone), and the **I-c post-deploy checks** (§5): the hosted runs of B1, B9 and B10, B4 at the hosted gateway, B6 (local attempt not demonstrable as the CLI configures the stack; hosted keying is a provider assumption, I-c), B7 (Resend idempotency), B8 hosted invocation and pool behaviour.

**Experiments the Codex review asked for** (historical list from v0.6; still not run as standalone experiments; they are D-tests and rehearsals in the KAN-58 implementation verification, not open feasibility items):
- **Guard lifetime:** late delivery with an eligibility change (D21).
- **Delayed-mutation reconciliation:** a held delete against the fence (D20).
- **Password reconciliation:** a lost `same_password`, and a delayed update (R10b, R10c).
- **Ledger crash boundaries** (V02).
- **Auth-operation race** (R17).
- **Admin-path concurrency** beyond B2's direct SQL: membership moves, owner changes, attribution updates (D07, D08).

**Scope of the existing evidence, per Codex:**
- B2 proves direct-SQL lock behaviour for three patterns, not the full Auth/API/function protocol.
- B4 (round 1) proved Auth's timestamp behaviour, not Edge validation. Round 4b (2026-12-04) added local Edge validation in a throwaway function; validation in the production function is D01 and D02, and the hosted gateway is I-c.

| ID | Assumption | Why it matters |
|---|---|---|
| FV-A1 | Hosted Auth version and settings (minimum, requirements, HIBP entitlement, rate limits, `jwt_expiry`, current-password setting) | Policy enforcement and parity. **Hosted read. Done:** [2026-11-21 record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-11-21-hosted-auth-read-fv-a1.md); access-token lifetime 3600 s read by the owner on 2026-12-04 |
| FV-A2 | CLI v3.2.0 bundles Auth v2.198.0 (confirmed from the CLI's Dockerfile); P01–P04 pass against it in a disposable stack; project compatibility with CLI 3.x recorded | Local and CI enforcement of code points |
| FV-A3 | Overlapping recovery requests with auth-js 2.119.0 on React Native | Older-link outcome |
| FV-A4 | `amr` `recovery` present after the exchange, after a refresh and after a password update | Cold-start gating |
| FV-A5 | `update_password_require_current_password` configurable locally and on hosted | Stolen-session takeover |
| FV-A6 | Other-session deletion on password update; outstanding-JWT window | Session contract |
| FV-A7 | Signup enumeration behavior with confirmations enabled | Neutral copy |
| FV-B1 | `BEFORE DELETE` trigger on `auth.users` permitted on hosted; its exception aborts the Admin delete | Guard placement. **Local: done. Hosted catalog (2026-12-04): confirmed** (`postgres` holds TRIGGER; owner `supabase_auth_admin`, `postgres` not a member). **Hosted run (trigger fires): I-c** |
| FV-B2 | Lock semantics of the guard under the section 4.3 interleavings | Race safety |
| FV-B3 | Auth-schema FK cascades (identities, sessions, refresh tokens, factors, flow state) | Table contract. **Local: done. Hosted catalog (2026-12-04): confirmed**, FK set equals local, plus newer Auth tables (`scim_users` SET NULL); hosted Auth schema is newer, re-read the version before deploy (pre-deploy gate, §5) |
| FV-B4 | Fresh isolated sign-in `amr` timestamp; Edge gateway exposes verified claims | Freshness proof. **Local (round 4b): done**: the gateway is a pre-filter only (an `apikey`-only request reached the function; the function must refuse a missing or non-Bearer header itself; the probe refused it only through the empty token's failed verification, so the explicit scheme check is not demonstrated, D01). **Hosted gateway, JWKS and `iss`, a real `is_anonymous` token: I-c** |
| FV-B5 | Admin API error shape for the guard exception | Done; superseded by option X (relevant only to the trigger backstop) |
| FV-A9 | The provider's server-side request and statement lifetime (bounds the late-commit residual) | Password §3.3 |
| FV-B9 | A `postgres`-owned function may delete from `auth.users` (local and hosted); `set_config` local scope reaches the trigger | Deletion §2. **Local: confirmed. Hosted catalog (2026-12-04): confirmed** (`postgres` holds DELETE; `private` absent, migration 00007 creates it). **Hosted run: I-c** |
| FV-B10 | PostgREST RPC returns `P0001` code and message to the service-role caller, through the exact `public.pf_*` boundary | Deletion §2, §4.2. **Local: confirmed. Hosted catalog (2026-12-04):** `authenticator` timeouts 8 s / 8 s. **Hosted run through PostgREST: I-c** |
| FV-B11 | Retired in 0.7 (ticket replaces the clock comparison) | — |
| FV-B6 | Rate-limit keying, direct versus from a function | OD-B1 rate-limit claim. **Local (round 4b): not demonstrable as the CLI configures the stack** (no limiter); with a configured header the client controls the key if the header is trusted. **Hosted keying: provider claim, I-c.** Demonstrated bound: 5 per 24 h per user |
| FV-B7 | Resend idempotency-key behaviour and idempotency-key window for ledger messages (not a retention period; Resend's 30-day copy of sent mail is a separate fact, owner review of 2026-12-07) | **Moved to I-c** (owner, 2026-12-04); no Resend setup now. Open |
| FV-B8 | Fence lock-timeout behaviour inside an Edge Function invocation | **Local (round 4b): done** (single waiter `55P03` about 5 s, delete `57014` about 8 s; under contention fences end between about 5 and 8 s, up to the 8 s statement timeout; ten blocked RPCs reached the local pool's apparent ceiling of 10). **Hosted catalog:** `authenticator` 8 s / 8 s. **Hosted invocation limits and pool: I-c** |

## 4. Owner decisions

| ID | Decision | Recommendation | Owner status (2026-11-19) |
|---|---|---|---|
| OD-A1 | How the 15 minimum is enforced, given v2.197.0 counts bytes | Require Auth ≥ v2.198.0 everywhere; ship the policy only after FV-A1 and FV-A2 confirm. No client-only check. | **Direction approved**; verify local, CI and hosted before rollout |
| OD-A2 | Maximum = 72 UTF-8 bytes (provider) with the stated guidance | Approve | **Approved** (provider-supported byte maximum) |
| OD-A3 | Reset link while signed in | Block the exchange; offer Stay signed in or Sign out plus a new link. An isolated-exchange variant was rejected: it depends on SDK-internal verifier storage. | **Approved**; native warm, cold and interruption runs required |
| OD-A4 | Enable `update_password_require_current_password` and ship the in-app Change password in Slice 3 | Approve both (the hosted change under separate authorization) | **Direction approved**; exemption verified by R15; no hosted change yet |
| OD-A5 | Hint for legacy short passwords | None in Slice 3 | **Settled, owner 2026-12-03:** by the KAN-82 decision: no hint for legacy short passwords; `weakPassword` is ignored at sign-in |
| OD-A6 | Compromised-password protection | Read entitlement; enable fail-open if included; otherwise record the limitation; no purchase | **Settled, owner 2026-12-03:** by the KAN-81 decision: no compromised-password check on the Free plan for the beta (B2 deviation); recorded as a limitation, no purchase |
| OD-A7 | CAPTCHA on auth forms | Not in Slice 3 | **Accepted, owner 2026-12-03:** no CAPTCHA in Slice 3 |
| OD-A8 | Access-token lifetime | Keep 3600 s and document the window | **Accepted, owner 2026-12-03:** keep the 3600 s access-token lifetime and document the window |
| OD-B1 | Freshness mechanism | B: fresh isolated sign-in plus a 300 s `amr` check | **Conditionally approved**: exact checks, temporary sessions, FV-B4 and FV-B6 |
| OD-B2 | Guard scope | Active only for self-service requests (keeps the existing author-deletion semantics and tests); alternative: unconditional guard and rewritten tests | **Conditionally approved**: trusted activation (deletion spec §2.1), concurrency tests |
| OD-B3 | Request limits | 5 per user per 24 h; 5-minute in-flight window | **Accepted, owner 2026-12-04:** 5 per user per 24 h; 5-minute in-flight window (spec changed from 2 min) |
| OD-B4 | Auth audit-log and support-record retention | Owner and legal to set periods; until then "retained, period undecided" in the privacy notice | **Decided for support records (R-8), owner 2026-11-26:** 90 days after case closure for the support thread and the minimal log, then deletion; subject to legal review and any legal hold. The Auth audit log (R-2) is provider-retained (FV-A1: not in the database, 24 h on Free, documentation claim) |
| OD-B5 | Restore ledger | UUID-plus-time notification per deletion to the owner mailbox, kept longer than backups | **Requirement approved**; ledger design in deletion spec §7 for review; **OD-B5a decided 2026-12-04:** check for `ledger_failed` daily during the beta and always before any restore |
| OD-A9 | Signup enumeration (FV-A7: the API reveals existing confirmed accounts) | Accept for Slice 3 and document; keep it explicit and separate from neutral UI wording; revisit with OD-A7 | **Accepted, owner 2026-12-03:** accept and document that sign-up reveals existing accounts |
| OD-A10 | Session after a password reset or an uncertain outcome | **Close the session:** a proven global logout, then sign-in with the new password; a confirmed in-app change keeps this device signed in | **Accepted 2026-11-19** (decision record Amendment 1) |
| OD-B8 | Unresolved ledger intents at restore | Restoration blocked per unresolved intent. Default completion only with explicit owner approval per UUID, after a request-validity check, with an auditable resolution record | **Accepted 2026-11-19** (Codex conditions included) |
| OD-B9 | Deletion execution path (Codex V5-1) | **Option X:** one service-only database function bound to the request id, instead of the Auth Admin API | **Accepted 2026-11-19** (decision record Amendment 1) |
| OD-A11 | Current session gone before global logout is proven (Codex V6-1, A1 disposition) | A **same-account** sign-in, then `logout?scope=others` from the new session must return 204; stay signed in on that fresh password session; if the replacement is lost, sign in again; no tabs until it's done | **Accepted 2026-11-19, as specified** (decision record Amendment 1, A1) |
| OD-B7 | Orphaned `auth.flow_state` rows after deletion (FV-B3) | Accept until provider expiry is verified; otherwise delete them in the function after a confirmed deletion | **Decided 2026-12-04: option (a)**, the function deletes U's rows in the same transaction, conditional on the acceptance criteria in deletion spec R-2b (the 2026-11-26 decision required hosted cleanup to be confirmed; the hosted aggregate showed overdue rows, so it is not confirmed) |
| OD-B6 | Maintenance pause for self-service deletion | Pause plus drain through the admission barrier (deletion §4.3) | **Accepted 2026-11-19** (the requirement; the mechanism is part of v0.6 review) |

**Update 2026-11-26 (appended; the table above is unchanged):**
- **OD-B7** stays open. Auth v2.198.0 cleans up flow states older than 24 hours only if `DB.CleanupEnabled` is set (default off), and the hosted setting is unknown. See the [retention boundaries](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/release-readiness/2026-11-26-deletion-retention-boundaries.md).
- **OD-B4** stays open. The corrected beta privacy draft says the support correspondence is kept, without a period.
- **Owner decisions, 2026-11-26:**
  - **OD-B7:** no additional privileged deletion. Unknown retention is not accepted as final; it needs the hosted cleanup behaviour confirmed, or an authorized observation with an app-created account (KAN-77).
  - **OD-B4:** 90 days after case closure for the support thread and the minimal log, then deletion; subject to legal review and any legal hold.

**Update 2026-12-04 (appended; the table rows above carry the current status, the 2026-11-26 text stays as history):**
- **OD-B3** accepted by the owner: 5 per user per 24 h, 5-minute in-flight window. The deletion spec's 2 minutes (§5.1, §5.3, D09) became 5.
- **OD-B4** row now shows the 2026-11-26 decision for **support records (R-8)**; it was still "Open" in the table. The decision does not set a period for the Auth audit log (R-2), which is provider-retained (FV-A1: not in the database, 24 h on Free, documentation claim).
- **OD-B7 reopened.** The hosted read (catalog and an aggregate, [record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-04-hosted-deletion-read.md)) shows `auth.flow_state` with 9 rows, all older than 24 h, the oldest about 24 days 19 h. Overdue rows were observed, so the 24-hour cleanup is not confirmed (disabled or failing cleanup or changed provider behaviour; v0.12.1, V12-3), and the 2026-11-26 condition (hosted cleanup confirmed) is not met. Options in deletion spec §7, R-2b: (a) the function deletes U's rows after the confirmed delete (acceptance criteria there: privileges and RLS, exact targeting, rollback on failure, concurrent flow creation); (b) a periodic purge (needs N, a scheduler, failure handling); (c) accept and disclose (explicit owner acceptance and a privacy-notice text). Recommendation (a), conditional on those criteria.
- **OD-B5a decided (owner, 2026-12-04):** the operator checks for `ledger_failed` daily during the beta and always before any restore. **OD-B7 decided (owner, 2026-12-04):** option (a), conditional on its acceptance criteria.

## 5. Implementation sequence

No step starts without owner approval of this package, the Codex follow-up review, and the authorization each step names.

| Step | Work | Depends on | Tickets |
|---|---|---|---|
| 0 | Feasibility verification in a disposable stack, plus the hosted read-back. **Done for KAN-57** (package I-a, 2026-12-04): local rounds 1 to 4b and the hosted catalog read. Moved: the hosted runs of B1, B9, B10 and B4, and B6, B7, B8 hosted, to I-c; the interleavings D20 to D22, R10c, R18, R19 to the KAN-58 implementation verification | Separate authorizations (hosted read; disposable experiments) | KAN-80, KAN-57 |
| 1 | Provider prerequisites: CLI pin with Auth ≥ v2.198.0; hosted version confirmed; settings plan (minimum 15, current-password setting, HIBP per OD-A6); new redirect URL `auth/reset` in local and hosted allow-lists | Step 0; OD-A1, A4, A6. Hosted changes need separate authorization. | KAN-81, KAN-80 |
| 2 | Password policy in the app: shared rule matrix, form feedback, legacy handling, in-app Change password | Step 1 | KAN-80, KAN-81 |
| 3 | Recovery: request screen, `auth/reset` route, state machine, cold-start gating, FinalSignOut with raw logout and the `pf.auth.signout_pending` marker | Step 2 | KAN-42, KAN-54, KAN-55 |
| 4 | Deletion database migration: request table, admission barrier (seeded paused), `private.delete_own_account`, backstop trigger; pgTAP plus deterministic race tests through the function | Step 0 (local and catalog parts of FV-B1, B2, B9, B10; their hosted runs are I-c); OD-B2, B3, B7, B9 | KAN-58 |
| 5 | Deletion Edge Function and app flow, reconciliation, local cleanup; deployment under separate authorization | Step 4; OD-B1, B6 | KAN-58, KAN-59 |
| 6 | Retention and public text: privacy notice, external request runbook, restore runbook and ledger | OD-B4, B5; legal review | KAN-59, KAN-72, KAN-78 |
| 7 | Device acceptance (TalkBack, warm and cold recovery, deletion), then Codex and owner review of the implementation | Steps 2–6 | KAN-49 |

**Deploy is not activation** (v0.12.1, V12-4). Deploying the migration and the function makes them available for controlled verification; it does not enable self-service deletion. Migration 00007 seeds the maintenance barrier **paused** (spec §2 item 2), so nothing is admitted until the owner lifts it.

**Pre-deploy gate** (all before KAN-59's deploy, each under its own authorization):
- KAN-58's local implementation verification passes, including D01 to D27 and D26 with the real function locally;
- D26's mapping is reviewed against spec §5.1;
- OD-B7 option (a) (owner, 2026-12-04) is implemented and tested locally against its acceptance criteria (spec §7);
- the pool-protection mechanism is reviewed and D27 passes (spec §5.1);
- **the hosted Auth version is re-read** (hosted Auth's schema migration is newer than local's), and, for OD-B7 (a), the hosted privileges on `auth.flow_state` are read;
- the OD-B5a check (daily during the beta, owner 2026-12-04) is set up in the operator runbook.

**I-c post-deploy checks** (hosted; owner decisions 4 and 5, 2026-12-04). The catalog read cannot show that these run, so they are done after the KAN-58 migration and function are deployed, on **disposable fixtures** (test accounts created for the check), under their own authorization. The pause is lifted only for the check window:
- **FV-B7 first:** ledger intents must be accepted before any deletion can be dispatched (spec §5.1 step 3, §7), so the Resend setup and FV-B7 come before the deletion runs.
- **Hosted FV-B1, B9 and B10 runs** (after FV-B7, with the pause lifted): the trigger fires for Auth's deletes and refuses a guarded user; the function deletes; `set_config` reaches the trigger; `P0001` code, message and `details` arrive through hosted PostgREST; `anon` and `authenticated` get 42501; `private` answers PGRST106.
- **FV-B4 at the hosted gateway:** missing, tampered and other-project tokens, an `apikey`-only request, in-function JWKS verification and `iss` against the configured URL, and a real `is_anonymous` token if anonymous sign-ins are enabled.
- **FV-B6 hosted keying:** the key Auth uses on hosted (client IP, `Sb-Forwarded-For` with a secret key), and whether a client-supplied `X-Forwarded-For` is trusted.
- **FV-B7:** Resend idempotency (no Resend setup before this).
- **FV-B8:** hosted invocation behaviour (wall clock, CPU, idle limits for an 18 to 24 s invocation) and PostgREST pool behaviour against a held lock.
- **D26:** the Edge response mapping with the real function.

**Activation gate:** the pause stays set, and the app build with the in-app flow is not released, until every post-deploy check above has passed and the owner approves activation. Until then, ISSUE_TICKET, admission and the delete can only answer `PF_DELETION_PAUSED` (503 `maintenance`); fences and status calls still run, because they skip the barrier (spec §4.3).

**Dated 2026-12-15 (KAN-59, I-c Task 20):** the owner approved activation and lifted the pause on 2026-12-15. Eight Task 17 rows had not fully passed: seven were not run and one passed with a recorded deviation. With the activation go, the owner accepted those eight rows by name as the waiver of "every post-deploy check above has passed" for them. The rows and the run are listed in the [activation record](https://github.com/Micha0371/PantryFlow/blob/6a3fd08d0b907418722d8aa6f496acac9e276769/docs/testing/2026-12-15-kan59-activation.md).

The usability work (UX-02, UX-04) proceeds independently and touches different files.
