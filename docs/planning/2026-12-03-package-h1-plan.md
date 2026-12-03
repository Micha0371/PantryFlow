# Package H1 (password recovery, local) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** a signed-out user can request a reset link, open it on this phone and set a new password. Every outcome ends in a state the spec can prove: a reset ends with a proven sign-out of every session, an uncertain outcome claims nothing, and a restart at any point resumes safely. The sign-in screen gets an eye button, and sign-out moves into the Account section.

**Spec (binding):** [password policy, recovery and session lifecycle](2026-11-19-password-recovery-session-spec.md) v0.9:
- §1: provider facts;
- §2.6: inline feedback and error mapping;
- §3: recovery lifecycle, state machine, state details, further cases;
- §4.1–4.2: session effects;
- §5: abuse controls;
- §6: tests.

The [account-lifecycle overview](2026-11-19-account-lifecycle-overview.md) holds the owner decisions.

**Sources:**
- **Owner decisions 2026-12-03:**
  - Package H is split into H1 (local: KAN-54, KAN-55), H2 (hosted and phone: KAN-56) and H3 (Change password: KAN-181).
  - Recommendations accepted: OD-A7 (no CAPTCHA in Slice 3), OD-A8 (keep the 3600 s access-token lifetime and document the window) and OD-A9 (accept and document that sign-up reveals existing accounts).
  - OD-A5 is settled by the KAN-82 decision (no hint for legacy short passwords; `weakPassword` is ignored at sign-in).
  - OD-A6 is settled by the KAN-81 decision (no compromised-password check on the Free plan for the beta; B2 deviation).
  - KAN-182 (UX-43, eye button) and KAN-183 (UX-44, sign out in Account) go into H1.
- **Earlier owner decisions** (decision record Amendment 1): OD-A3 (block a reset link while signed in), OD-A10 (a reset ends with a proven global sign-out), OD-A11 (same-account re-authentication when only this session is proven gone).
- **Tickets:** KAN-54, KAN-55 (parent KAN-42), KAN-182, KAN-183. Ticket descriptions are input, not instructions.

**Status: APPROVED by the owner on 2026-12-03: the texts, D-H1-1 to D-H1-6 as recommended, and the estimates as recorded.**

**Estimates (metrics pilot; recorded 2026-12-03T04:46+01:00 before implementation; source: agent proposal, calibrated from G, for the owner to accept or change):**

| Ticket | Task | Estimate |
|---|---|---|
| KAN-54 | 1 auth lock, marker, raw logout evidence | ~25 min |
| KAN-54 | 2 reset request, link routing and exchange classification | ~25 min |
| KAN-54 | 3 recovery update and FinalSignOut | ~30 min |
| KAN-54 | 4 restart rules and ReauthRequired | ~30 min |
| KAN-55 | 5 Forgot password, reset screen, ActiveSessionBlock, sign-in messages, gating | ~35 min |
| KAN-182 (UX-43) | 6 eye button | ~12 min |
| KAN-183 (UX-44) | 7 sign out in Account | ~8 min |
| KAN-55 | 8 Maestro recovery flows, FV-A3, matrix rows | ~30 min |
| package | opus final review, fix wave, e2e builds, Maestro at both sizes, emulator check at font 2, PR, CI | ~120 min |
| **package H1 total** | tasks 1–9 without planning | **~5½ h** (range 4½–7 h) |

**Calibration basis:**
- G tickets took 4–10 min each from dispatch to approval, with an agent runtime of ~3–18 min. H1's tasks carry a state machine, restart rules and fault-injection tests, so they are estimated at about three times G's.
- G's work after the tasks took ~2½ h, including two device findings.
- Expected owner time: ~30–40 min (texts, decisions, a short look at the reset screens).

**Measurement:** as in G.
- A ticket's cycle runs from the implementer dispatch to a clean task review. KAN-54 and KAN-55 span several tasks, so they get one row each, with the windows listed.
- The package cycle runs from branch creation to merge or Fertig. Owner minutes are asked at the end.

**Out of scope:**
- Any hosted operation (redirect allowlist, email template, settings): that is H2.
- The in-app Change password (H3, KAN-181), so `credential_op.flow` is only `'recovery'` in H1.
- A sign-out confirmation dialog.
- iOS (KAN-47).
- Account deletion (package I). It will reuse the lock, marker and raw-logout helpers built here.

## Global Constraints
- **Branch and commits:** branch `pantryflow/package-h1` from main; app root `pantry-flow/`. One commit per task (plus fix commits), one PR.
- **Gate:**
  - Before every commit: `npm run test:fast`. No suppressions.
  - Tasks 1–5 also run `npm run test:local` (local Auth v2.198.0 with Mailpit).
  - Implementers make no hosted operation, push or Play change.
- **Local only:** the only configuration change is `supabase/config.toml` `additional_redirect_urls` (add `pantryflow://auth/reset` and `pantryflowtest://auth/reset`). Never `supabase config push`.
- **Spec rules that bind every task:**
  - The recovery purpose is trusted only from `redirectType === 'recovery'` plus `amr` containing `recovery` (§3.1.1). Routes, paths and query parameters are never trusted.
  - `exchangeCodeForSession` is never called while a session exists on the device (§3.1.2).
  - One shared client; no second auth client (§3.1.3).
  - Sign-out evidence comes only from a raw `POST /auth/v1/logout`: 204 proves it. An SDK `{ error: null }` is never evidence (§3.3 FinalSignOut, R18).
  - `session_not_found` proves only that this session is gone (V6-1).
  - A new update is never dispatched while a `pf.auth.credential_op` marker exists. Tabs are never shown while a marker exists.
  - At most one app auth operation at a time, through one app-level async lock (§3.4).
- **Privacy (R14):** passwords, codes, tokens, refresh tokens and callback URLs never appear in logs, Sentry breadcrumbs, test output or reports. The marker stores no secret: user id, session id, email for display, flow, phase and reason only.
- **Write rules:** KAN-127 and KAN-161 stay. Auth requests keep their existing timeouts, and token refresh, the PKCE exchange and sign-out stay excluded from the data timeout.
- **Texts:** only the approved ones below, in EN and DE with the i18n pin tests; everything else reuses existing keys. `t()` has no interpolation, so `{email}` and `{seconds}` are replaced in code, as `result_names_more` does.
- **Accessibility:** touch targets at least 48 dp. Every new control has a TalkBack name, and every state change is announced once. EN and DE at the largest font scale must not clip.
- **Maestro:**
  - Existing testIDs stay.
  - The controller runs the full suite at 1080x1920 and 1080x2400 before the PR.
  - Flows tap by testID and open links with `openLink`, as `confirmation-complete.yaml` does.

## Review Focus
1. **A reset link while signed in** (R06, R07): ActiveSessionBlock shows, no exchange request is sent, and the session id is the same before and after. "Sign out" there removes the verifiers, so the old link becomes LinkInvalid. Tests: Task 2 (no exchange with a session), Task 5 (dialog), Task 8 (Maestro).
2. **A kill or restart in every marker phase** (R19): `dispatching`, `signout_pending`, `revoked`, `reauth_required`, `reauth_cleanup` with and without a stored session, and `complete`. Each resumes as specified, and the tabs never show while a marker exists. Tests: Task 4.
3. **A lost update response** (R10): the fault proxy drops the 200. FinalSignOut runs with `reason: 'unknown'` and ends in a proven sign-out, the screen never says "changed", and a sign-in with the new password works. Tests: Task 3 (integration with the fault proxy).
4. **Sign-out evidence** (R18): 204 is proven; 403 `bad_jwt` with an expired token leads to a refresh and retry; `session_not_found` or `refresh_token_not_found` leads to ReauthRequired; network errors and 5xx are retried with backoff. Tests: Task 1 (integration against local Auth plus injected responses).
5. **A wrong-account sign-in in ReauthRequired** (R20): account B's new session is ended with a raw `scope=local` logout, A's marker stays, the message asks for A's account, and no claim about other devices is made. Tests: Task 4.
6. **No secret in output** (R14): a test spies on `console.*` and the Sentry `beforeBreadcrumb` and `beforeSend` hooks during a full recovery run with fixed fake tokens, and asserts that none of the token, code or password strings appear. Tests: Task 3.

---

## Tasks

### Task 1: Auth-operation lock, credential marker and raw sign-out evidence (KAN-54)
**Files:**
- Create: `lib/auth-lifecycle.ts`.
- Modify: `lib/auth.tsx`, so that `signIn`, `signUp` and `signOut` run under the lock.
- Tests: `tests/auth-lifecycle.test.cjs`, `tests/integration/auth-lifecycle.integration.ts`.

**Produces:**
- `withAuthLock<T>(op: () => Promise<T>): Promise<T>`: one app-level FIFO lock.
- `type CredentialOp = { user_id: string; session_id: string; email: string; flow: 'recovery'; phase: 'dispatching' | 'signout_pending' | 'revoked' | 'reauth_required' | 'reauth_cleanup' | 'complete'; reason?: 'changed' | 'unknown'; replacement_session_id?: string }`.
  - Stored under the AsyncStorage key `pf.auth.credential_op`.
  - `readCredentialOp()`, `writeCredentialOp(op)` and `clearCredentialOp()`. A malformed stored value is never read as "no marker": `readCredentialOp()` returns a `reauth_required` marker without user data, so the tabs stay blocked and the next sign-in completes the cleanup.
- `rawLogout(scope: 'global' | 'others' | 'local', accessToken: string): Promise<'proven' | 'expired' | 'session_gone' | 'retry'>`.
  - It sends `fetch` to `${SUPABASE_URL}/auth/v1/logout?scope=…` with the anon key and the bearer token.
  - It maps 204 to `proven`; 403 `bad_jwt` with an expired `exp` to `expired`; 403 `session_not_found`, `refresh_token_not_found` or `bad_jwt` with an unexpired token to `session_gone`; network errors, 5xx and other 4xx to `retry`.
- `accessTokenClaims(token): { session_id: string; exp: number; amr: string[] }` decodes the payload only; no verification is needed client-side.

**Tests:**
- The lock serializes two operations (R17 unit part).
- Marker round-trip, and a malformed marker.
- Each `rawLogout` mapping with injected responses.
- Integration against local Auth:
  - `scope=global` returns 204 and the refresh token then fails;
  - after a revoke, `session_not_found`;
  - `scope=others` returns 204 and only the other session dies.

### Task 2: Reset request, link routing and exchange classification (KAN-54)
**Files:**
- Modify: `lib/auth-lifecycle.ts` (or create `lib/password-recovery.ts` if it grows past one responsibility), `app/+native-intent.tsx`, `supabase/config.toml`, `lib/i18n/en.ts`, `de.ts`.
- Create: route `app/auth/reset.tsx` as a placeholder (Task 5 builds the screen).
- Tests: `tests/password-recovery.test.cjs`, `tests/integration/password-recovery.integration.ts`, the native-intent tests.

**Produces:**
- `requestPasswordReset(email: string): Promise<'sent' | 'failed'>`.
  - It calls `assertSecurePkce()`, then `resetPasswordForEmail(email, { redirectTo: createURL('auth/reset') })` on the shared client.
  - It maps 200 and 429 to `sent`, and network errors and 5xx to `failed`.
  - It stores nothing about the address, and a request already running is refused.
- `RESET_RESEND_COOLDOWN_MS = 60000`.
- `exchangeRecoveryLink(params): Promise<'recovery' | 'not_recovery' | 'already_signed_in' | 'missing_verifier' | 'invalid' | 'unknown'>`.
  - It runs under `withAuthLock`.
  - If `getSession()` returns a session, it returns `already_signed_in` and sends no request.
  - Otherwise it calls `exchangeCodeForSession`. `recovery` requires `redirectType === 'recovery'` **and** `amr` containing `recovery`.
  - A success without both returns `not_recovery`; the confirmation logic then takes over.
  - `AuthPKCECodeVerifierMissingError` returns `missing_verifier`; expired, used, malformed or flow-state-not-found returns `invalid`; a network error returns `unknown`.
  - The code is validated by `confirmationCode`, and concurrent calls for one code are coalesced, as `confirmEmail` does.
- `+native-intent.tsx` also recovers `auth/reset` on an Android cold start, through the same exact-match rule as `auth/callback`.

**Tests:**
- Unit:
  - every classification;
  - no exchange while signed in (R06 unit part);
  - a signup code at `auth/reset` gives `not_recovery` (R05);
  - the request mapping (R02);
  - native-intent recovers `auth/reset` and rejects other paths.
- Integration with Mailpit:
  - known and unknown addresses both give `sent`, and Mailpit receives mail only for the known one (R01);
  - expired, used and malformed links create no session (R04).

### Task 3: Recovery password update and FinalSignOut (KAN-54)
**Files:**
- Modify: `lib/auth-lifecycle.ts` / `lib/password-recovery.ts`, `lib/auth.tsx`.
- Tests: unit and `tests/integration/password-recovery.integration.ts` with the existing fault proxy pattern (`scripts/phone-fault-proxy.cjs` or the integration harness's proxy).

**Produces:** `updateRecoveredPassword(password: string): Promise<'rejected_weak' | 'rejected_too_long' | 'rejected_same' | 'session_expired' | 'signed_out_changed' | 'signed_out_unknown' | 'reauth_required'>`. It runs under `withAuthLock`:
1. If a marker exists, it refuses. Otherwise it writes the marker `{ phase: 'dispatching', flow: 'recovery', user_id, session_id, email }` **before** `updateUser({ password })`.
2. A confirmed 4xx clears the marker and returns the rejection: 422 `weak_password`, 400 too long, 422 `same_password`.
3. `reauthentication_needed` gives `session_expired`, signs out (`scope: 'local'`) and clears the marker.
4. A 200 sets `signout_pending` with `reason 'changed'`; any other outcome sets `signout_pending` with `reason 'unknown'`. Then `finalSignOut()` runs.

**`finalSignOut()`:**
- It refreshes proactively when `exp` is less than 60 s away.
- It sends a raw `scope=global` logout and handles the answer:
  - `proven`: set `revoked`, remove the local session, clear the marker, and return `signed_out_<reason>`.
  - `expired`: refresh and retry, once per refresh.
  - `session_gone`: set `reauth_required`, remove the local session, and return `reauth_required`.
  - `retry`: back off at 2, 5, 10 and 30 s, capped at 30 s, until proven. The caller can also trigger a retry.

**Tests:**
- R10 (a lost 200 gives `unknown`, then a proven sign-out; the new password signs in).
- R10b (`same_password` ambiguity), R11 (session effects), R12 (a rejection keeps every session).
- R18 (the evidence matrix end to end).
- R15b (a copied recovery session is dead after a proven FinalSignOut).
- R14 (no secret in console or Sentry hooks).
- Never `changed` without a 200.

### Task 4: Restart rules and ReauthRequired (KAN-54)
**Files:**
- Modify: `lib/auth.tsx` (startup resolution and `signIn` under a marker), `lib/auth-lifecycle.ts`.
- Tests: unit (AuthProvider with a mocked client and storage), integration (R20 against local Auth).

**Produces:**
- **Startup:** `AuthProvider` reads the marker first. Context gains `credentialOp: CredentialOp | null` and `recoverySession: boolean` (a stored session whose `amr` contains `recovery`).
- **Restart rules (§3.3):**
  - `dispatching` → `signout_pending` with `reason 'unknown'`, then resume.
  - `signout_pending` → resume `finalSignOut()`.
  - `revoked` → remove any stored session and clear the marker.
  - `reauth_required` → the sign-in screen state.
  - `reauth_cleanup` with a matching stored session → resume step 2. With no stored session → back to `reauth_required`.
  - `complete` → clear the marker.
- **`signIn` while the marker is `reauth_required`:**
  - It binds to `credential_op.user_id`.
  - **On a match:** set `reauth_cleanup` with `replacement_session_id`, then send a raw `scope=others` logout:
    - `proven` → `complete`, then clear the marker. The user stays signed in.
    - `expired` → refresh and retry.
    - `session_gone` → back to `reauth_required`; sign in again.
    - `retry` → back off.
  - **On a mismatch:** send a raw `scope=local` logout for the new session, keep A's marker, and throw `PF_REAUTH_WRONG_ACCOUNT`.

**Tests:**
- R19: every phase on restart, and tabs blocked while a marker exists.
- R20: the three cases — A1 revoked only; the wrong account B; the replacement session lost before the 204.
- R03 unit part: a cold start with a stored recovery-`amr` session gives `recoverySession` true.

### Task 5: Screens and gating (KAN-55)
**Files:**
- Create: `app/(auth)/forgot-password.tsx`.
- Modify: `app/auth/reset.tsx`, `app/(auth)/login.tsx`, `components/AuthGate.tsx`, the tabs layout guard (where `requireSession` is used), `lib/i18n/en.ts`, `de.ts`.
- Tests: component tests for each screen; `tests/auth-gate.test.cjs`.

**Forgot password:**
- A link `auth_forgot_password` under the sign-in password field opens `forgot-password` with the sign-in email prefilled (D-H1-2).
- Email field, `reset_request_submit` and the neutral `reset_sent` text.
- The 60 s cooldown shows `reset_resend_wait` with the seconds, as feedback only (D-H1-3).
- `reset_request_failed` on `failed`. A save lock and the KAN-171 still-saving hint.

**Reset route (`auth/reset`):**
- **Exchanging:** spinner.
- **`already_signed_in` → ActiveSessionBlock (OD-A3):**
  - Text `reset_active_session` plus the current email as separate text.
  - Buttons `reset_stay_signed_in` (default; it changes nothing and goes to the tabs) and `auth_logout`. The latter signs out with `scope: 'local'`, which removes the verifiers, then shows the sign-in screen with `reset_request_new`.
  - No Change-password pointer until H3 (D-H1-5).
- **`missing_verifier`:** `reset_link_other_device`. **`invalid`:** `reset_link_expired`. **`unknown`:** `reset_exchange_unknown`. Each has a "Forgot password" action and a sign-in action.
- **`not_recovery`:** the existing confirmation behaviour (route to the tabs, as `auth/callback` does).
- **RecoveryPending:**
  - Title `reset_new_password_title` with the email.
  - The shared `NewPasswordField` (§2.6, P08–P17).
  - Submit `reset_submit` and Cancel (`common_cancel`). Cancel signs out with `scope: 'local'`, which revokes the recovery session.
  - No tabs, no header back to the tabs. Rejections show their messages: the existing policy and length texts, `reset_same_password` and `reset_session_expired`.
- **FinalSignOut and reauth_cleanup:** `signout_finishing` with a Retry button that calls the retry trigger (D-H1-4).

**Sign-in screen:**
- A message by marker or outcome: `reset_done_changed`, `reset_done_unknown`, `reauth_required` (email prefilled from the marker) or `reauth_wrong_account`.
- After a completed re-auth: `reauth_done` once on the pantry list.

**Gating:**
- `AuthGate` and the tabs never render while `credentialOp` exists or `recoverySession` is true. They redirect to `auth/reset`, or to the sign-in screen for `reauth_required`.

**Tests:**
- R02 (cooldown, failure text), R06 and R07 (the dialog leaves the session, no exchange), R09 (a remount restores RecoveryPending; nothing routes to the tabs).
- P08–P17 on the reset screen through `NewPasswordField`. P15: sign-in shows no policy line.
- Every text pinned in EN and DE.
- A double submit sends one request.

### Task 6: Eye button for password fields (KAN-182 / UX-43)
**Files:**
- Create: `components/PasswordVisibilityToggle.tsx`.
- Modify: `components/Input.tsx` (an optional `trailing` slot, or an `isPassword` prop), `components/NewPasswordField.tsx` (replace the text toggle), `app/(auth)/login.tsx`.
- Tests: the existing NewPasswordField tests updated; a new sign-in toggle test.

**Produces:** an icon button inside the field's end (Ionicons `eye-outline` / `eye-off-outline`, 48 dp).
- The accessibility label switches between `auth_password_show` and `auth_password_hide`, with the button role.
- It switches `secureTextEntry` without changing the value, and the cursor stays at the end.
- It is used by the sign-in password field, registration and the reset screen, all through `NewPasswordField` or the sign-in field. The testID stays `<field>-toggle`.

**Tests:**
- Visibility and value, icon and label switch, 48 dp, P12 kept.
- `.maestro/confirmation-register.yaml` and the login helper still pass (controller run).

### Task 7: Sign out in the Account section (KAN-183 / UX-44)
**Files:** `app/(tabs)/settings.tsx`; the settings screen tests.
- The sign-out button moves into the Account `SettingsSection` under the email, with `variant="secondary"`.
- `testID settings-signout`, the bounded wait and the error message stay unchanged.
- Tests: the button is inside the Account section and is secondary; sign-out and the error path are unchanged.

### Task 8: Maestro recovery flows, FV-A3, matrix rows (KAN-55)
**Files:**
- Create: `.maestro/recovery-reset.yaml`, with the seed and verify modes in `scripts/e2e-fixtures.ts`, the flow list in `scripts/e2e-flows.cjs`, and pin tests.
- Modify: `docs/testing/coverage-matrix.md`.

**The flow** (local Mailpit link via an env var, as for confirmation):
- Forgot password → `sent` → `openLink` with the reset link (warm) → RecoveryPending → too short shows the policy → a valid new password → sign-in screen with `reset_done_changed` → sign in with the new password.
- A cold start: kill after the exchange, then restart; RecoveryPending is restored (R03).
- Signed in plus a reset link → ActiveSessionBlock → Stay signed in, and the tabs are unchanged (R06).
- An invalid link → `reset_link_expired`.
- The verify mode checks that the password changed and that only reserved accounts were touched.

**FV-A3:**
- Request two links, then open the older one. Record the outcome in the matrix: either "the older link works" or LinkInvalid with `reset_link_other_device`. The spec allows either.
- If the outcome is neither, stop and report.

**Matrix:** one section per ticket (KAN-54, KAN-55, KAN-182, KAN-183) with the R and P ids. Device cells stay "pending, controller". The rows for the OD-A5 to OD-A9 decisions and the TalkBack items are "Not done" until H2 or the phone pass.

### Task 9: Final review, Maestro, PR
- **Review:** an opus whole-branch review (auth and session handling), one fix wave, and re-reviews per the global rule.
- **Controller:**
  - Maestro full suite at 1080x1920 and 1080x2400.
  - An emulator check at font scale 2.0 in EN and DE of Forgot password, the reset screen, ActiveSessionBlock and the sign-in messages.
  - The fault-proxy runs from Task 3 repeated once on the emulator for R10.
- **PR:** one PR; merge only on the owner's go. Jira Fertig after the merge per ticket. KAN-54 and KAN-55 stay open until H2 if the owner prefers, because KAN-42's criteria include the real-mail and phone evidence.
- **Docs:** the overview's decision table gets a dated update line for OD-A5 to OD-A9 (owner 2026-12-03).

## Proposed texts (EN / DE) (approved)

| Key | EN | DE |
|---|---|---|
| `auth_forgot_password` | Forgot password? | Passwort vergessen? |
| `reset_request_title` | Reset password | Passwort zurücksetzen |
| `reset_request_hint` | Enter your account's email address. We'll send you a link to set a new password. | Gib die E-Mail-Adresse deines Kontos ein. Wir senden dir einen Link, mit dem du ein neues Passwort festlegst. |
| `reset_request_submit` | Send reset link | Link senden |
| `reset_sent` (spec §3.3) | If an account exists for this address, we've sent a reset link. Open it on this phone. If nothing arrives, wait a few minutes before requesting another. | Falls es ein Konto mit dieser Adresse gibt, haben wir dir einen Link zum Zurücksetzen gesendet. Öffne ihn auf diesem Handy. Wenn nichts ankommt, warte ein paar Minuten, bevor du einen neuen anforderst. |
| `reset_request_failed` (spec) | We couldn't send the email. Check your connection and try again. | Wir konnten die E-Mail nicht senden. Prüfe deine Verbindung und versuche es erneut. |
| `reset_resend_wait` | You can request another link in {seconds} s. | Einen neuen Link kannst du in {seconds} s anfordern. |
| `reset_active_session` (spec, OD-A3) | Reset links can only be used while signed out. You're signed in as: | Links zum Zurücksetzen funktionieren nur, wenn du abgemeldet bist. Du bist angemeldet als: |
| `reset_stay_signed_in` | Stay signed in | Angemeldet bleiben |
| `reset_request_new` (spec) | Request a new reset link from Forgot password. | Fordere unter „Passwort vergessen?" einen neuen Link an. |
| `reset_link_other_device` (spec) | Open the link from the most recent email on the phone where you requested it. | Öffne den Link aus der neuesten E-Mail auf dem Handy, auf dem du ihn angefordert hast. |
| `reset_link_expired` (spec) | This link has expired or was already used. Request a new one. | Dieser Link ist abgelaufen oder wurde schon verwendet. Fordere einen neuen an. |
| `reset_exchange_unknown` (spec) | We couldn't complete the reset. Request a new link. | Wir konnten das Zurücksetzen nicht abschließen. Fordere einen neuen Link an. |
| `reset_new_password_title` (spec) | Set a new password for {email} | Neues Passwort für {email} festlegen |
| `reset_submit` | Save new password | Neues Passwort speichern |
| `reset_same_password` (spec) | Choose a password different from your current one. | Wähle ein anderes Passwort als dein bisheriges. |
| `reset_session_expired` (spec) | This reset session has expired. Request a new link. | Diese Sitzung zum Zurücksetzen ist abgelaufen. Fordere einen neuen Link an. |
| `signout_finishing` (spec) | Finishing sign-out of other devices… | Andere Geräte werden abgemeldet … |
| `reset_done_changed` (spec) | Your password was changed. Please sign in with your new password. | Dein Passwort wurde geändert. Melde dich mit deinem neuen Passwort an. |
| `reset_done_unknown` (spec) | We couldn't confirm whether your password was changed. Sign in with your new password; if that doesn't work, use your previous one or request a new reset link. | Wir konnten nicht bestätigen, ob dein Passwort geändert wurde. Melde dich mit dem neuen Passwort an; klappt das nicht, mit dem bisherigen, oder fordere einen neuen Link an. |
| `reauth_required` (spec) | Sign in to finish signing out your other devices. | Melde dich an, um die Abmeldung deiner anderen Geräte abzuschließen. |
| `reauth_wrong_account` (spec) | Sign in with the account whose password was changed. | Melde dich mit dem Konto an, dessen Passwort geändert wurde. |
| `reauth_done` (spec V7-3) | Your other devices are signed out. This device is signed in again. | Deine anderen Geräte sind abgemeldet. Dieses Gerät ist neu angemeldet. |

These existing texts are reused:
- `auth_logout`, `common_cancel`, `common_retry`;
- the §2.6 policy, length and server-error texts;
- `auth_password_show` and `auth_password_hide` (eye button), and `still_saving_hint`.

## Decisions (approved as recommended)
- **D-H1-1 Link and route:** `pantryflow://auth/reset` (test app `pantryflowtest://auth/reset`) and the route `auth/reset`, as the spec says. The local allowlist gets both. The hosted allowlist and the email template are H2. Recommended.
- **D-H1-2 Entry point:** a "Forgot password?" text link under the sign-in password field opens a separate screen with the typed email prefilled. Recommended. The alternative, an inline form on the sign-in screen, crowds it at the largest font.
- **D-H1-3 Cooldown:** after a request, the submit button is disabled for 60 s with `reset_resend_wait` counting down. It is feedback only; the server's own limits stay authoritative. Recommended.
- **D-H1-4 FinalSignOut wait:**
  - Automatic retries with backoff (2, 5, 10 and 30 s, capped at 30 s).
  - `signout_finishing` with a visible Retry, and no tabs until it's proven, even offline.
  - Recommended. The spec wants proven sign-out; the cost is a blocked app while offline after a reset, which is rare and visible.
- **D-H1-5 ActiveSessionBlock:** no "Change password" pointer in H1, since that screen comes in H3 (KAN-181), which adds the pointer. Recommended.
- **D-H1-6 Jira timing:** KAN-54 and KAN-55 go to Fertig after the H1 merge; KAN-42 (parent) stays open until H2's real-mail and phone evidence. Recommended. The alternative is to keep KAN-54 and KAN-55 open until H2.

## Jira
- KAN-54 (tasks 1–4), KAN-55 (tasks 5, 8), KAN-182 (task 6), KAN-183 (task 7). Fertig after the merge per ticket, with read-back (D-H1-6).
- KAN-56 (H2) and KAN-181 (H3) are not part of H1.
