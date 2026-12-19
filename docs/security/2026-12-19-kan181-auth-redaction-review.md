# KAN-181 auth files: redaction repeat and security read — 2026-12-19

Ticket context: [KAN-66](https://michaelwuerthner.atlassian.net/browse/KAN-66) (Reassess dependencies, logging and sender operational risks). Its [2026-12-18 record](2026-12-18-kan66-redaction-sender-review.md) left out the files of KAN-181 (in-app Change password), which was still open then, and said the review would repeat for them after the merge. This record is that repeat. It also adds a security read of the change-password flow.

- **Code read:** main `3fc76c7`. The change is PR #303, merge `f97e409`. The diff read is `4ab1a29..f97e409 -- pantry-flow`; after it, only the KAN-216 pantry layout and the KAN-302 e2e scrub (`e03539f`) changed under `pantry-flow/`; the scrub is read at `3fc76c7` below.
- **Reviewers:**
  - an independent opus refute pass (read-only, fresh context);
  - the controller checked each finding below against the code at `3fc76c7`.
- **Runs:** no tests and no hosted system; one local Auth probe for N1 (below). The other findings rest on code reading plus the existing records of the local tests and the hosted probe ([2026-12-18 probe](../testing/2026-12-18-kan181-hosted-change-probe.md)).

## Part 1: redaction (the KAN-66 criteria)

The criteria are the same as on 2026-12-18:
- diagnostic artifacts redact secrets;
- no user list contents are logged;
- no reset URLs or link codes are logged;
- no account identifiers appear in public logs.

| Path (at `3fc76c7`) | What it logs or writes | Verdict | Evidence |
| --- | --- | --- | --- |
| `lib/password-change.ts` | No console or Sentry call. It writes the credential marker to AsyncStorage: user id, session id, email, flow and phase. These are the same fields as the recovery marker, and no password is stored. Auth errors become result values. The one error it throws itself has fixed text; other rejections, such as a failed storage write, are rethrown unchanged. | Meets the criteria | Read: the marker writes; `throw new Error('A credential operation is already pending')` |
| `app/change-password.tsx` | No logging. The passwords live only in component state and are cleared after a confirmed change. If the outcome is unknown, the email goes into the sign-in route params, as the existing recovery `unknown` notice already does. | Meets the criteria | Read. For Sentry, React Navigation tracing is off (`lib/crash-reporting.ts`), and `scrubBreadcrumb` keeps only origin and path of navigation `from`/`to`, so route params do not reach a report (`lib/crash-scrub.ts`) |
| `lib/password-rejection-text.ts`; the new keys in `lib/i18n/en.ts` and `de.ts` | Static texts | Meets the criteria | No interpolation in the new keys |
| `lib/password-recovery.ts` (`boundedUpdate`, exported `startFinalSignOut`) | No logging. The timeout error has fixed text and is used as a race value, not thrown. | Meets the criteria | Read |
| `lib/auth-lifecycle.ts`, `lib/credential-gate.ts`, `components/AuthGate.tsx`, `components/ActiveSessionBlock.tsx` | No logging. The marker parser and the gate accept the `change` flow. | Meets the criteria | Diff: type and gate changes only |
| `app/auth/reset.tsx`, `app/(auth)/login.tsx`, `app/(tabs)/settings.tsx`, `app/_layout.tsx` | Navigation only. The email is passed in route params as before. | Meets the criteria | Read; scrubbing as above |
| `.maestro/change-password.yaml` | Types the fixture email, the fixture password, a wrong password and the new password, so these values appear in Maestro's debug output inside the uploaded `android-e2e-diagnostics` artifact. `scripts/e2e-scrub.cjs` (KAN-302) scrubs link codes, tokens and JWTs, not typed text. | Meets the criteria: committed fake values that work only on the local stack. See **N3**. | `tests/integration/local-stack.ts` (fixture values; the helper refuses any URL other than `127.0.0.1`); the `NAMES` list in `e2e-scrub.cjs` |
| `scripts/e2e-fixtures.ts` (seed and verify for change-password) | One fixed success line. Assertion messages have fixed text. No user id is printed. | Meets the criteria | Read |
| `scripts/check-ledger-replay.cjs` | Comment change only | n/a | Diff |
| `supabase/config.toml` | `require_current_password = true` (local stack; the hosted setting has been on since 2026-12-06) | n/a (config, no log) | Diff |

**Result: no redaction finding.** The 2026-12-18 limits still apply. Native crash reports bypass `beforeSend` (KAN-104 path), and provider-side logs are the owner's to check.

## Part 2: security read of the change-password flow

No Critical or Important finding. Checked and found sound:
- **Server-side check:** the server enforces the current password, not only the client (hosted probe C3/C4; local R15 covers a direct call, a call after a refresh and a session that only ever refreshed).
- **Recovery hint is not a bypass:** the app's "recovery session" decision (amr contains `recovery`, `lib/auth.tsx`) only picks a route. Faking it skips nothing, because the server still refuses a password session.
- **Double submit:** blocked by the screen's lock ref, the auth lock and the marker check.
- **Gate:** a recovery session sent to the change screen goes to reset, and a signed-out user goes to sign-in.
- **Password policy:** the same as in reset (`evaluateNewPassword`: 15 code points, 72 bytes).
- **Error texts:** they tell "wrong current password" apart from "weak new password" only to someone who already holds the session, and they reveal nothing about which accounts exist.
- **Reset and recovery changes:** no regression in `reset.tsx` or `password-recovery.ts`. The `dispatching` marker is converted only under `withAuthLock`.

| ID | Severity | Finding | Status | What would settle it |
| --- | --- | --- | --- | --- |
| **N1** | Minor | **Wrong current-password guesses on `PUT /user` are not rate limited (local Auth).** Someone who already holds a valid access token (a stolen session; threat model KAN-117, Deferred) can guess the current password through the change call without limit. Each wrong guess returns `current_password_invalid`. A right guess changes the password and ends the owner's other sessions, which turns a session theft into an account takeover. | **Confirmed locally** (owner go 2026-12-19, probe below). The hosted side was not probed: its Auth version matched at the 2026-11-21 read, and none of Auth's rate-limit categories covers this check, but the hosted limits were not read. The `same_password` channel is ruled out, because Auth checks the current password first. A client-side backoff would not help: an attacker calls the API directly. | Proposed: documented acceptance, because the precondition (a stolen session) already gives data access, and the app cannot add a server-side limit. Revisit with KAN-117 or when Auth adds a limit. |
| **N2** | Minor | **The gate's exemption trusts the marker's phase, not "this screen's own request".** `lib/credential-gate.ts`: `allowChange && op?.flow === 'change' && op.phase === 'dispatching'` renders the change screen. If the app is killed mid-change, a `change`/`dispatching` marker stays. Until the start-up `resolveCredentialOp` turns it into the sign-out path, `/change-password` can still render, for example through a deep link: `app/+native-intent.tsx` returns every path unchanged and treats only the callback and reset links specially (it clears the initial URL). | Confirmed by reading; bounded. A Save then fails at the marker check (`A credential operation is already pending`, shown as the generic error), nothing can be written, and every other screen stays blocked. It still breaks the rule that nothing renders behind a pending marker. | A gate unit test with a stale marker and no request in flight. A fix, such as tying the exemption to an in-memory "own request" flag, is an app change (tier H) and would need its own go. |
| **N3** | Info | Fixture passwords appear unscrubbed in the uploaded Maestro artifact (see the table). | Confirmed; acceptable, since the values are committed fakes that work only on the local stack | If a flow ever types a real secret, nothing would catch it. The rule: flows type fixture values only. |
| **N4** | Info | **Which sessions are exempt from the current-password check is not pinned.** The integration test comment says "only a recovery (or OTP) session". No test shows whether a session from a sign-up confirmation link or a magic link is exempt too. | Plausible, unverified. Low risk: such a session needs the same mailbox a recovery link needs, so its holder can already reset the password. | An R15 case for a confirmation-link session, if the owner wants it pinned |
| **N5** | Info | **After a confirmed change, the changing session stays valid**; Auth ends only the other sessions (hosted C7/C8/C10; local R11/R13). A copy of this same session's refresh token (KAN-117) survives too, so "other devices are signed out" is true only of other sessions. An unknown outcome is stricter: it runs a global sign-out. | Confirmed by reading and the records | Product decision; no change proposed |

## N1 local probe (2026-12-19 ~01:58, owner go)

- **Setup:** the local stack at Auth v2.198.0 (it matched the hosted server at the 2026-11-21 read; see the History of the [advisory register](tooling-advisories.md#history)). The probe ran under the shared e2e run lock, with a throwaway account (not a reserved e2e account) that was deleted afterwards. The script printed only status codes and error codes.
- **Results:**
  - New password = the real current password, with a wrong `current_password`: **400 `current_password_invalid`**, so the current password is checked first.
  - **30 wrong current passwords in about 3 s: all 400 `current_password_invalid`, no 429.**
  - The right current password afterwards: **200**, so there is no lockout either.
- **Evidence:** script and output in the package folder (`.superpowers/sdd/2026-12-19-reviews-h4-advisories/evidence/`, local and git-ignored).

## Not checked

- No unit, integration or Maestro run: the R11/R13/R15 results come from the records.
- Hosted Auth rate limits for N1 (the local probe only); Auth's exempt amr methods (N4).
- The hosted probe script, which is git-ignored and outside the repository.
- Runtime logcat and native logging by auth-js or OkHttp; what a failure-time view hierarchy shows for secure text fields.
- iOS behaviour, the deletion gate beyond `AuthGate.tsx`, and how thorough the new tests are.
- KAN-65 (authorization, RLS and grants), which runs in its own package and is not covered here.

## Proposed follow-ups (owner decides)

- **N1:** documented acceptance (proposed, see the table). A hosted probe would need its own go and is not proposed.
- **N2:** a ticket for the gate test plus the exemption fix, tier H (owner go 2026-12-19).
- **N3, N4, N5:** no ticket proposed.
- **KAN-66:** this closes its item "Repeat: this redaction review for the KAN-181 auth files after that work merges". KAN-66 stays Backlog for its other open owner items (the DNS stages, the report destination, the ledger header check, the log-retention checks).
