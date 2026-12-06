import { createURL } from 'expo-linking';
import { isAuthApiError, isAuthPKCECodeVerifierMissingError, isAuthSessionMissingError, isAuthWeakPasswordError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { assertSecurePkce } from './native-auth-crypto';
import { isEmailShape } from './email-shape';
import { confirmationCode } from './email-confirmation';
import {
  accessTokenClaims, clearCredentialOp, isAuthLockTimeout, rawLogout, readCredentialOp, readResetCooldownUntil, withAuthLock, writeCredentialOp,
  writeResetCooldownUntil, type CredentialOp,
} from './auth-lifecycle';
import { evaluateNewPassword } from './password-policy';
import { abortPendingUserUpdates, AUTH_FORM_TIMEOUT_MS, DATA_REQUEST_TIMEOUT_MS } from './auth-timeout';

// Password recovery (package H1, spec 2026-11-19 sections 1, 3.1, 3.3, 3.4). Nothing here logs or stores a code, token or address.

// The earliest the screen lets the user ask for another reset email (spec 3.3, NeutralSent).
export const RESET_RESEND_COOLDOWN_MS = 60000;

export type ResetRequestResult = 'sent' | 'failed' | 'cooldown';

// The end of the stored cooldown (KAN-196), or null when none is running. A value further away than one cooldown (a clock change)
// is ignored, so a wrong clock cannot block requests.
export async function resetCooldownUntil(now = Date.now()): Promise<number | null> {
  const until = await readResetCooldownUntil();
  if (until === null || until <= now) return null;
  if (until - now <= RESET_RESEND_COOLDOWN_MS) return until;
  // More than one cooldown away: the clock was set back (branch review N1). Dropping it would let the next request meet the 429 this
  // cooldown exists to avoid, so it is capped and stored again; it then ends one cooldown from now, not when the clock catches up.
  // If the capped value cannot be stored, there is no cooldown: holding `now + 60 s` on every call would block requests for good.
  const capped = now + RESET_RESEND_COOLDOWN_MS;
  try { await writeResetCooldownUntil(capped); } catch { return null; }
  return capped;
}

let requestActive = false;
// The provider answers 200 for known and unknown addresses alike, so 'sent' never says whether mail went out. A rate limit
// (429) is shown as 'sent' too: a mail from an earlier request may already be on its way and the screen stays neutral.
// Both store the cooldown, and inside it nothing is sent ('cooldown'): a 429 would strand the earlier email's link (KAN-196).
export async function requestPasswordReset(email: string): Promise<ResetRequestResult> {
  assertSecurePkce();
  if (requestActive) throw new Error('Reset request already running');
  const address = email.trim();
  if (address.length > 254 || !isEmailShape(address)) return 'failed';
  requestActive = true;
  try {
    if (await resetCooldownUntil() !== null) return 'cooldown';
    // resetPasswordForEmail writes the PKCE verifier; a concurrent sign-out (removes all verifiers) or exchange must not interleave
    // (spec 3.4). A lock wait that times out sent nothing and is a plain failure.
    const { error } = await withAuthLock(
      () => supabase.auth.resetPasswordForEmail(address, { redirectTo: createURL('auth/reset') }),
      { waitMs: AUTH_FORM_TIMEOUT_MS },
    );
    if (error && !(isAuthApiError(error) && error.status === 429)) return 'failed';
    // Feedback only, like the screen's countdown: a storage failure must not turn a sent request into a failure.
    await writeResetCooldownUntil(Date.now() + RESET_RESEND_COOLDOWN_MS).catch(() => undefined);
    return 'sent';
  } catch {
    return 'failed';
  } finally { requestActive = false; }
}

// Only a reset link opened while a `reauth_required` marker waits (no session on the device) gives the last three: the recovery session
// is the same-account session ReauthRequired needs, so its cleanup (raw scope=others) runs before RecoveryPending. 'recovery' then
// means the 204 is proven and the marker is cleared; 'cleanup_pending' keeps the recovery session with the marker in `reauth_cleanup`
// (resumeReauthCleanup finishes it); 'wrong_account' ended a recovery session of another account; 'reauth_required' lost the session
// before the 204 and the marker waits for a sign-in again.
export type RecoveryExchangeResult = 'recovery' | 'not_recovery' | 'already_signed_in' | 'missing_verifier' | 'invalid' | 'unknown'
  | 'cleanup_pending' | 'wrong_account' | 'reauth_required';

const INVALID_CODE_ERRORS: ReadonlySet<string> = new Set(['flow_state_not_found', 'flow_state_expired', 'bad_code_verifier', 'validation_failed']);

function hasRecoveryMethod(accessToken: unknown): boolean {
  try { return typeof accessToken === 'string' && accessTokenClaims(accessToken).amr.includes('recovery'); } catch { return false; }
}

// Runs inside the app lock, after the exchange stored `marker`'s replacement candidate. Only a 204 clears the marker (reauthPass).
async function reauthForRecoverySession(marker: CredentialOp): Promise<RecoveryExchangeResult> {
  try {
    const step = await reauthPass(marker);
    if (step === 'complete') return 'recovery';
    if (step === 'wrong_account' || step === 'reauth_required') return step;
    // A request that could not be proven keeps the session only with the marker advanced to `reauth_cleanup` (the resume's state).
    if ((await readCredentialOp())?.phase === 'reauth_cleanup') return 'cleanup_pending';
  } catch { /* the session is ended below; the marker is unchanged or already advanced */ }
  await removeLocalSession().catch(() => false);
  return 'unknown';
}

async function exchange(code: string): Promise<RecoveryExchangeResult> {
  try {
    // Checked inside the lock: only a marker that waits for a sign-in lets a link through (it is the ReauthRequired way out).
    const marker = await readCredentialOp();
    if (marker && marker.phase !== 'reauth_required') return 'unknown';
    const current = await supabase.auth.getSession();
    if (current.error) return 'unknown';
    // Never exchange while a session exists: the exchange would replace that session.
    if (current.data.session) return 'already_signed_in';
    const result = await supabase.auth.exchangeCodeForSession(code);
    if (result.error) {
      if (isAuthPKCECodeVerifierMissingError(result.error)) return 'missing_verifier';
      // Only the answers local Auth gives for a code it rejects prove the link is bad: used, malformed and unknown codes answer
      // 404 flow_state_not_found; an expired flow state answers flow_state_expired. Anything else (401/403, rate limit, network, 5xx,
      // an unexpected body) says nothing about the link and must not be shown as "expired".
      return isAuthApiError(result.error) && INVALID_CODE_ERRORS.has(result.error.code ?? '') ? 'invalid' : 'unknown';
    }
    // auth-js 2.119.0 returns redirectType at runtime (from the stored verifier) but does not type it.
    const { session, redirectType } = result.data as { session: typeof result.data.session; redirectType?: string | null };
    if (!session) return 'unknown';
    // The trusted purpose needs both: the verifier this installation stored for a reset request AND the server's recovery method.
    const recovery = redirectType === 'recovery' && hasRecoveryMethod(session.access_token);
    if (!marker) return recovery ? 'recovery' : 'not_recovery';
    if (recovery) return reauthForRecoverySession(marker);
    // Not a recovery under a marker: never cleanup authority, and no tabs behind the marker. It is ended like a foreign session.
    await endForeignSession(session.access_token);
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

// Only active exchanges are coalesced (per code); results are never cached.
const exchanges = new Map<string, Promise<RecoveryExchangeResult>>();
export function exchangeRecoveryLink(params: Readonly<Record<string, unknown>>): Promise<RecoveryExchangeResult> {
  const code = confirmationCode(params);
  if (!code) return Promise.resolve('invalid');
  const active = exchanges.get(code);
  if (active) return active;
  // The wait for the lock is bounded: a long-running operation must not leave the screen on its spinner. Nothing was started then.
  const request = withAuthLock(() => exchange(code), { waitMs: AUTH_FORM_TIMEOUT_MS })
    .catch((error): RecoveryExchangeResult => { if (isAuthLockTimeout(error)) return 'unknown'; throw error; });
  exchanges.set(code, request);
  void request.finally(() => exchanges.delete(code)).catch(() => undefined);
  return request;
}

// --- Password update and FinalSignOut (spec 3.3 UpdatePending / FinalSignOut, 4.1) -------------------------------------------
// "changed" is returned only after a 200 from PUT /user AND a proven global logout (204). An SDK `{ error: null }` is never
// evidence of either. Nothing here logs or stores the password, a token or a code; the marker holds ids and the address only.

export type RecoveredPasswordResult = 'rejected_weak' | 'rejected_weak_length' | 'rejected_weak_pwned' | 'rejected_weak_characters'
  | 'rejected_too_long' | 'rejected_same' | 'rejected_rate_limited' | 'rejected_other' | 'session_expired'
  | 'signed_out_changed' | 'signed_out_unknown' | 'reauth_required';
// The results that keep the form open (the update was refused and nothing changed). A new rejected_* result lands here by itself.
export type RecoveryRejection = Extract<RecoveredPasswordResult, `rejected_${string}`>;
// Private. null = no confirmed answer: the outcome is unknown and FinalSignOut runs.
type ConfirmedAnswer = Exclude<RecoveredPasswordResult, 'signed_out_changed' | 'signed_out_unknown' | 'reauth_required'>;
export type FinalSignOutResult = 'signed_out_changed' | 'signed_out_unknown' | 'reauth_required';

// Seconds in the retry schedule of a logout that could not be proven: 2, 5, 10, then every 30 s.
export const FINAL_SIGNOUT_BACKOFF_MS: readonly number[] = [2000, 5000, 10000, 30000];
const REFRESH_AHEAD_SECONDS = 60;

export type RecoveryUpdateOptions = {
  backoffMs?: readonly number[];   // injectable for tests; the last entry repeats
  updateTimeoutMs?: number;        // how long the update may stay unanswered before its outcome counts as unknown
};

const sleep = (ms: number, wake: { cancel?: () => void }) => new Promise<void>(resolve => {
  const timer = setTimeout(done, ms);
  function done() { clearTimeout(timer); wake.cancel = undefined; resolve(); }
  wake.cancel = done;
});

// At most one FinalSignOut runs; a second trigger wakes the running one out of its backoff instead of queueing behind the
// lock it holds (the lock is not reentrant and the loop holds it until the logout is proven).
let active: { promise: Promise<FinalSignOutResult | null>; wake: { cancel?: () => void } } | null = null;

type SessionRead = { kind: 'session'; accessToken: string; userId: string } | { kind: 'gone' } | { kind: 'retry' };

async function readStoredSession(): Promise<SessionRead> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return { kind: 'retry' };
    return data.session ? { kind: 'session', accessToken: data.session.access_token, userId: data.session.user.id } : { kind: 'gone' };
  } catch { return { kind: 'retry' }; }
}

function expiresSoon(accessToken: string): boolean {
  try { return accessTokenClaims(accessToken).exp * 1000 - Date.now() < REFRESH_AHEAD_SECONDS * 1000; } catch { return true; }
}

// A refresh the server rejects (the refresh token is gone, used or its session ended) means only this session is lost; the SDK
// has already removed it. Anything else (network, 5xx, 429) says nothing and is retried. Known residual (final review C10): this call
// is unbounded. Refresh is excluded from the request timeouts on purpose (aborting a refresh the server already rotated can revoke the
// session), so a refresh that never answers holds the lock and the FinalSignOut loop; Retry on the Finishing view cannot end it.
async function refreshStored(): Promise<'ok' | 'gone' | 'retry'> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    if (!error && data.session) return 'ok';
    if (error && isAuthApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 429) return 'gone';
    if (error && isAuthSessionMissingError(error)) return 'gone';
    return 'retry';
  } catch { return 'retry'; }
}

// Removes the local session without sending a global logout. auth-js 2.119.0 removes the stored session (and every PKCE verifier)
// and emits SIGNED_OUT first, then sends `logout?scope=local` for that one session. Usually the server session is already ended (or
// lost) and that request answers 403 session_not_found. For a session the marker does not name (red-team RT-1, `gone()`), it is
// still live and the request ends that one session on the server, as `endForeignSession` does. Either way the request is not
// evidence of anything and revokes nothing else; removal never depends on it, so a hanging request is not waited for. Returns
// whether no session is left in storage.
async function removeLocalSession(): Promise<boolean> {
  const wake: { cancel?: () => void } = {};
  try {
    await Promise.race([supabase.auth.signOut({ scope: 'local' }).catch(() => undefined), sleep(DATA_REQUEST_TIMEOUT_MS, wake)]);
  } catch { /* checked below */ } finally { wake.cancel?.(); }
  const read = await readStoredSession();
  return read.kind === 'gone';
}

// Cleanup authority (red-team RT-1): only the session the marker names may prove its global logout. A session of another account, or
// another session, stored beside the marker (for example one a confirmation exchange wrote) is not: logging out with it would end the
// wrong sessions and prove nothing about the marker's. It is treated like the marker's session being gone: the obligation stays.
function isMarkerSession(marker: CredentialOp, read: { accessToken: string; userId: string }): boolean {
  if (read.userId !== marker.user_id) return false;
  try { return accessTokenClaims(read.accessToken).session_id === marker.session_id; } catch { return false; }
}

async function finalSignOutLoop(start: CredentialOp, backoffMs: readonly number[], wake: { cancel?: () => void }): Promise<FinalSignOutResult> {
  let marker: CredentialOp = start;
  const outcome: FinalSignOutResult = start.reason === 'changed' ? 'signed_out_changed' : 'signed_out_unknown';
  let failures = 0;
  let refreshedLast = false;
  const backoff = async () => {
    refreshedLast = false;
    await sleep(backoffMs[Math.min(failures, backoffMs.length - 1)], wake);
    failures++;
  };
  const gone = async (): Promise<FinalSignOutResult> => {
    // Only this session is lost; global revocation is unresolved (spec V6-1). The marker blocks the app until a same-account sign-in.
    marker = { ...marker, phase: 'reauth_required' };
    await writeCredentialOp(marker);
    await removeLocalSession();
    return 'reauth_required';
  };
  for (;;) {
    if (marker.phase === 'revoked') {
      // The server session is proven ended; only the local cleanup is left.
      if (await removeLocalSession()) { await clearCredentialOp(); return outcome; }
      await backoff();
      continue;
    }
    const read = await readStoredSession();
    if (read.kind === 'gone') return gone();
    if (read.kind === 'retry') { await backoff(); continue; }
    if (!isMarkerSession(marker, read)) return gone();
    let accessToken = read.accessToken;
    if (expiresSoon(accessToken)) {
      const refreshed = await refreshStored();
      if (refreshed === 'gone') return gone();
      if (refreshed === 'retry') { await backoff(); continue; }
      const again = await readStoredSession();
      if (again.kind === 'gone') return gone();
      if (again.kind === 'retry') { await backoff(); continue; }
      if (!isMarkerSession(marker, again)) return gone();
      accessToken = again.accessToken;
      refreshedLast = true;
    }
    const result = await rawLogout('global', accessToken);
    if (result === 'proven') {
      marker = { ...marker, phase: 'revoked' };
      await writeCredentialOp(marker);
      continue;
    }
    if (result === 'session_gone') return gone();
    if (result === 'expired' && !refreshedLast) {
      const refreshed = await refreshStored();
      if (refreshed === 'gone') return gone();
      if (refreshed === 'ok') { refreshedLast = true; continue; }
    }
    // A retry, or an expired answer right after a refresh: stay pending and try again later.
    await backoff();
  }
}

// Assumes the auth lock is held by the caller. Runs the loop for a marker in `signout_pending` or `revoked`.
function runFinalSignOut(start: CredentialOp, options: RecoveryUpdateOptions): Promise<FinalSignOutResult> {
  const wake: { cancel?: () => void } = {};
  const promise = finalSignOutLoop(start, options.backoffMs ?? FINAL_SIGNOUT_BACKOFF_MS, wake);
  active = { promise, wake };
  const clear = () => { if (active?.promise === promise) active = null; };
  promise.then(clear, clear);
  return promise;
}

// Entry point for the restart rules and the Retry button. While a FinalSignOut already runs, it only ends that run's backoff wait
// so the next attempt starts now, and returns the running result. Otherwise it takes the lock and resumes from the marker:
// `dispatching` is an unknown outcome, `signout_pending` resumes, `revoked` finishes the cleanup. Any other marker (or none) is
// not a FinalSignOut: null.
export function resumeFinalSignOut(options: RecoveryUpdateOptions = {}): Promise<FinalSignOutResult | null> {
  if (active) { active.wake.cancel?.(); return active.promise; }
  return withAuthLock(async () => {
    if (active) return active.promise;
    const marker = await readCredentialOp();
    if (!marker || marker.flow !== 'recovery') return null;
    if (marker.phase === 'dispatching') {
      const pending: CredentialOp = { ...marker, phase: 'signout_pending', reason: 'unknown' };
      await writeCredentialOp(pending);
      return runFinalSignOut(pending, options);
    }
    if (marker.phase === 'signout_pending' || marker.phase === 'revoked') return runFinalSignOut(marker, options);
    return null;
  });
}

// The request is aborted at `timeoutMs` (lib/auth-timeout.ts) and auth-js then answers with a transport error by itself. This wait ends
// a short grace later, only as a backstop for a fetch that ignores the abort: ending the wait FIRST would let FinalSignOut remove the
// session while the request is still open, and the SDK would save a late answer over it.
const UPDATE_ABORT_GRACE_MS = 500;
async function boundedUpdate(password: string, timeoutMs: number) {
  const wake: { cancel?: () => void } = {};
  try {
    return await Promise.race([
      supabase.auth.updateUser({ password }),
      sleep(timeoutMs + Math.min(UPDATE_ABORT_GRACE_MS, timeoutMs), wake).then(() => ({ data: { user: null }, error: new Error('update unanswered') as unknown })),
    ]);
  } finally {
    wake.cancel?.();
    // The request's own deadline runs from when the SDK sent it, which can be later than this wait's start (the SDK reads the session
    // first). A request still open when the wait ends is ended here, before FinalSignOut removes the session.
    abortPendingUserUpdates();
  }
}

// The server error mapping of spec 2.6 for the recovery update, keyed on the error code, the status and the weak_password reasons,
// never on message text. null means no confirmed answer: a commit cannot be excluded (5xx, network, timeout, a body that is not
// JSON, a 4xx without a code, 408) and the caller runs FinalSignOut with reason 'unknown'.
function confirmedAnswer(error: unknown, password: string): ConfirmedAnswer | null {
  // Nothing was sent (the SDK had no session), or the server answered 403 session_not_found (auth-js reports both this way).
  if (isAuthSessionMissingError(error)) return 'session_expired';
  if (isAuthWeakPasswordError(error)) {
    if (error.status !== 422) return null;
    if (error.reasons.includes('length')) return 'rejected_weak_length';
    if (error.reasons.includes('pwned')) return 'rejected_weak_pwned';
    if (error.reasons.includes('characters')) return 'rejected_weak_characters';
    return 'rejected_weak';
  }
  if (!isAuthApiError(error)) return null;
  const { status, code } = error;
  // A 5xx never is a confirmed answer, whatever code it carries.
  if (status >= 500) return null;
  // Auth v2.199.0 answers reauthentication_needed with 400; the code alone decides. A 401 or 403 is a token the form cannot succeed with.
  if (code === 'reauthentication_needed' || status === 401 || status === 403) return 'session_expired';
  // The limiter runs before the update handler.
  if (status === 429 || code === 'over_request_rate_limit') return 'rejected_rate_limited';
  if (!code || status < 400 || status === 408) return null;
  // Too long only with the submitted value's own byte count; a plain validation_failed says no more than "can't be used".
  if (status === 400 && code === 'validation_failed') return evaluateNewPassword(password).tooLong ? 'rejected_too_long' : 'rejected_weak';
  if (status === 422 && code === 'same_password') return 'rejected_same';
  return 'rejected_other';
}

// Recovery password update. Refuses while any credential marker exists (an unresolved operation must finish first). The marker is
// written BEFORE the request, so a crash or a lost answer is an unknown outcome on restart. The call may stay unanswered for
// `updateTimeoutMs`. The request itself is aborted at the same deadline by lib/auth-timeout.ts (body included), and boundedUpdate aborts
// it when its own wait ends, so auth-js does not save an answer that arrives later (a saved one would bring the revoked recovery
// session back). Remaining: the server's own late commit, and a request the SDK has not yet sent when the wait ends (the SDK stalled
// in its session read for longer than the deadline plus grace); see spec 3.3 "Late commits".
export function updateRecoveredPassword(password: string, options: RecoveryUpdateOptions = {}): Promise<RecoveredPasswordResult> {
  return withAuthLock(async () => {
    if (await readCredentialOp()) throw new Error('A credential operation is already pending');
    const read = await supabase.auth.getSession();
    const session = read.error ? null : read.data.session;
    if (!session) return 'session_expired';
    let sessionId: string;
    try { sessionId = accessTokenClaims(session.access_token).session_id; } catch { return 'session_expired'; }
    const dispatching: CredentialOp = { user_id: session.user.id, session_id: sessionId, email: session.user.email ?? '', flow: 'recovery', phase: 'dispatching' };
    await writeCredentialOp(dispatching);

    let result: Awaited<ReturnType<typeof boundedUpdate>>;
    try { result = await boundedUpdate(password, options.updateTimeoutMs ?? DATA_REQUEST_TIMEOUT_MS); } catch (error) { result = { data: { user: null }, error }; }
    const { data, error } = result;

    if (error) {
      // A confirmed answer (spec 2.6): nothing was changed, so the marker has no obligation left. It is cleared first; a dead session
      // is then removed on this device only (scope=local, never a global logout).
      const answer = confirmedAnswer(error, password);
      if (answer) {
        await clearCredentialOp();
        if (answer === 'session_expired') await removeLocalSession();
        return answer;
      }
    }
    const confirmed = !error && !!data.user;
    const pending: CredentialOp = { ...dispatching, phase: 'signout_pending', reason: confirmed ? 'changed' : 'unknown' };
    await writeCredentialOp(pending);
    return runFinalSignOut(pending, options);
  });
}

// --- Restart rules and ReauthRequired (spec 3.3 FinalSignOut restart rules, ReauthRequired, V7-1 to V7-3) ---------------------------
// The sign-in after a lost session must prove, by a raw `scope=others` 204 from the replacement session, that the account's other
// sessions are gone. Only that 204 clears the marker. A different account never becomes cleanup authority.

export type ReauthResult = 'complete' | 'reauth_required' | 'retry' | 'wrong_account';

// Ends a session of another account that signed in while A's marker exists: a raw local logout with the same evidence discipline
// (an expired token is refreshed once), then the local copy is removed whatever the answer. This session belongs to the account that
// just proved its own password, so an unproven server-side end is not reported to anyone as a claim about A.
async function endForeignSession(accessToken: string): Promise<void> {
  let result = await rawLogout('local', accessToken);
  if (result === 'expired' && await refreshStored() === 'ok') {
    const again = await readStoredSession();
    if (again.kind === 'session') result = await rawLogout('local', again.accessToken);
  }
  await removeLocalSession();
}

// One attempt at the cleanup for a marker in `reauth_required` (right after a sign-in) or `reauth_cleanup` (resumed). Assumes the auth
// lock is held. `reauth_required` is rewritten without the replacement id whenever the replacement is lost.
async function reauthPass(marker: CredentialOp): Promise<ReauthResult> {
  const backToRequired = async (): Promise<ReauthResult> => {
    const { replacement_session_id: _dropped, ...rest } = marker;
    void _dropped;
    await writeCredentialOp({ ...rest, phase: 'reauth_required' });
    return 'reauth_required';
  };
  // At most one refresh per pass; the next asks again with the new token.
  for (let refreshed = false; ;) {
    let read = await readStoredSession();
    if (read.kind === 'retry') return 'retry';
    if (read.kind === 'gone') return marker.phase === 'reauth_cleanup' ? backToRequired() : 'reauth_required';
    // An unreadable marker has no user id: there is nothing to bind to, so any account may finish it, and only the 204 below ends it.
    if (marker.user_id !== '' && read.userId !== marker.user_id) {
      await endForeignSession(read.accessToken);
      return marker.phase === 'reauth_cleanup' ? (await backToRequired(), 'wrong_account') : 'wrong_account';
    }
    if (expiresSoon(read.accessToken) && !refreshed) {
      const result = await refreshStored();
      if (result === 'gone') { await removeLocalSession(); return backToRequired(); }
      if (result === 'retry') return 'retry';
      refreshed = true;
      read = await readStoredSession();
      if (read.kind === 'retry') return 'retry';
      if (read.kind === 'gone') return backToRequired();
    }
    let sessionId: string;
    try { sessionId = accessTokenClaims(read.accessToken).session_id; } catch { await removeLocalSession(); return backToRequired(); }
    if (marker.phase !== 'reauth_cleanup' || marker.replacement_session_id !== sessionId) {
      marker = { ...marker, phase: 'reauth_cleanup', replacement_session_id: sessionId };
      await writeCredentialOp(marker);
    }
    const result = await rawLogout('others', read.accessToken);
    if (result === 'proven') {
      await writeCredentialOp({ ...marker, phase: 'complete' });
      await clearCredentialOp();
      return 'complete';
    }
    if (result === 'session_gone') { await removeLocalSession(); return backToRequired(); }
    if (result === 'expired' && !refreshed) {
      const again = await refreshStored();
      if (again === 'gone') { await removeLocalSession(); return backToRequired(); }
      if (again === 'ok') { refreshed = true; continue; }
    }
    return 'retry';
  }
}

// Called by sign-in with the auth lock held, after the SDK stored the new session. 'no_marker' means this sign-in is not part of a
// credential operation.
export async function reauthSignInStep(): Promise<ReauthResult | 'no_marker'> {
  const marker = await readCredentialOp();
  if (!marker || (marker.phase !== 'reauth_required' && marker.phase !== 'reauth_cleanup')) return 'no_marker';
  return reauthPass(marker);
}

let reauthActive: { promise: Promise<ReauthResult>; wake: { cancel?: () => void } } | null = null;

// Resumes a marker in `reauth_cleanup` with the retry schedule of FinalSignOut. The lock is taken per attempt and never held while
// waiting, so the sign-in screen and sign-out stay usable. A second trigger wakes the wait instead of starting another run.
export function resumeReauthCleanup(options: RecoveryUpdateOptions = {}): Promise<ReauthResult> {
  if (reauthActive) { reauthActive.wake.cancel?.(); return reauthActive.promise; }
  const wake: { cancel?: () => void } = {};
  const backoffMs = options.backoffMs ?? FINAL_SIGNOUT_BACKOFF_MS;
  const promise = (async (): Promise<ReauthResult> => {
    for (let failures = 0; ; failures++) {
      const result = await withAuthLock(async (): Promise<ReauthResult> => {
        const marker = await readCredentialOp();
        if (!marker) return 'complete';
        if (marker.phase !== 'reauth_cleanup') return 'reauth_required';
        return reauthPass(marker);
      });
      if (result !== 'retry') return result;
      await sleep(backoffMs[Math.min(failures, backoffMs.length - 1)], wake);
    }
  })();
  reauthActive = { promise, wake };
  const clear = () => { if (reauthActive?.promise === promise) reauthActive = null; };
  promise.then(clear, clear);
  return promise;
}

// The restart rules (spec 3.3): reads the marker and drives it as far as it can go without the user. Returns the marker that is
// left, or null when none is. A phase that needs the user (reauth_required) is only reported.
export async function resolveCredentialOp(options: RecoveryUpdateOptions = {}): Promise<CredentialOp | null> {
  const marker = await readCredentialOp();
  if (!marker) return null;
  switch (marker.phase) {
    case 'dispatching':
    case 'signout_pending':
    case 'revoked':
      await resumeFinalSignOut(options);
      return readCredentialOp();
    case 'reauth_cleanup':
      await resumeReauthCleanup(options);
      return readCredentialOp();
    case 'complete':
      // The cleanup was proven; only the clearing was interrupted. The session stays.
      await withAuthLock(async () => { if ((await readCredentialOp())?.phase === 'complete') await clearCredentialOp(); });
      return readCredentialOp();
    case 'reauth_required':
      // A kill can land after the exchange (or a sign-in) stored a session and before the cleanup wrote `reauth_cleanup`. Under the
      // lock no sign-in or link exchange is mid-way, so a session stored beside this marker is not cleanup authority: it is removed
      // locally (scope=local only; no scope=others or global logout) and the next link exchanges. The marker stays.
      // auth-js removes every PKCE verifier on a local sign-out even with no session stored, so with none stored nothing is signed out:
      // a reset requested while ReauthRequired waits keeps its verifier (KAN-196). An unreadable session is removed as before.
      await withAuthLock(async () => {
        if ((await readCredentialOp())?.phase !== 'reauth_required') return;
        if ((await readStoredSession()).kind !== 'gone') await removeLocalSession();
      }).catch(() => undefined);
      return readCredentialOp();
    default:
      return marker;
  }
}

// Ends this device's session only (scope 'local'), which also removes the PKCE verifiers. It revokes no other session. Used by
// Cancel on the new-password screen (the recovery session is revoked on the server) and by Sign out on the active-session block.
// auth-js removes the stored session before it sends the request, so a failed request leaves nothing stored; it still throws.
export function signOutLocal(): Promise<void> {
  return withAuthLock(async () => {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    if (error) throw error;
  }, { waitMs: DATA_REQUEST_TIMEOUT_MS });
}
