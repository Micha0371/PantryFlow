import { isAuthApiError, isAuthSessionMissingError, isAuthWeakPasswordError } from '@supabase/supabase-js';
import { supabaseConfig } from './supabase-config';
import { accessTokenClaims, clearCredentialOp, isAuthLockTimeout, readCredentialOp, withAuthLock, writeCredentialOp, type CredentialOp } from './auth-lifecycle';
import { evaluateNewPassword } from './password-policy';
import { readStoredSession, removeLocalSession } from './auth-session';
import { AUTH_FORM_TIMEOUT_MS, DATA_REQUEST_TIMEOUT_MS } from './auth-timeout';
import { boundedUpdate, startFinalSignOut, type FinalSignOutResult, type RecoveryRejection, type RecoveryUpdateOptions } from './password-recovery';

// In-app password change (KAN-181, spec 2026-11-19 section 4.3). Evidence rule: 'changed' only on the update's own 200 with a user; any
// other unclear answer is an unknown outcome and runs FinalSignOut (reason 'unknown'). Nothing here logs or stores a password, token or code.

export type ChangePasswordResult =
  | 'changed' | 'rejected_current' | RecoveryRejection | 'session_ended' | 'not_sent'
  | FinalSignOutResult;   // unknown outcome; never 'signed_out_changed' here

type ChangeAnswer = 'rejected_current' | RecoveryRejection | 'session_ended';

// Server error mapping of spec 2.6 for the change update: keyed on code, status and weak_password reasons, never on message text.
// null = no confirmed answer (a commit cannot be excluded).
function changeAnswer(error: unknown, next: string): ChangeAnswer | null {
  if (isAuthSessionMissingError(error)) return 'session_ended';
  if (isAuthWeakPasswordError(error)) {
    if (error.status !== 422) return null;
    if (error.reasons.includes('length')) return 'rejected_weak_length';
    if (error.reasons.includes('pwned')) return 'rejected_weak_pwned';
    if (error.reasons.includes('characters')) return 'rejected_weak_characters';
    return 'rejected_weak';
  }
  if (!isAuthApiError(error)) return null;
  const { status, code } = error;
  if (status >= 500) return null;
  if (code === 'current_password_required' || code === 'current_password_invalid' || code === 'current_password_mismatch') return 'rejected_current';
  if (code === 'reauthentication_needed') return 'rejected_other';
  if (status === 401 || status === 403) return 'session_ended';
  if (status === 429 || code === 'over_request_rate_limit') return 'rejected_rate_limited';
  if (!code || status < 400 || status === 408) return null;
  if (status === 400 && code === 'validation_failed') return evaluateNewPassword(next).tooLong ? 'rejected_too_long' : 'rejected_weak';
  if (status === 422 && code === 'same_password') return 'rejected_same';
  return 'rejected_other';
}

// Proves the session is reachable and alive before anything is written: one GET /user. 'dead' = the server says the session is gone.
async function checkSession(accessToken: string, timeoutMs: number): Promise<'alive' | 'dead' | 'unreachable'> {
  const { url, anonKey } = supabaseConfig();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<'unreachable'>(resolve => { timer = setTimeout(() => { controller.abort(); resolve('unreachable'); }, timeoutMs); });
  const attempt = async (): Promise<'alive' | 'dead' | 'unreachable'> => {
    try {
      const response = await fetch(`${url}/auth/v1/user`, { method: 'GET', headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` }, signal: controller.signal });
      if (response.status !== 403) void Promise.resolve(response.body?.cancel()).catch(() => {}); // the body is not read on this path
      if (response.status === 200) return 'alive';
      if (response.status === 401) return 'dead';
      if (response.status !== 403) return 'unreachable';
      const body = await response.json() as { error_code?: unknown; code?: unknown };
      const code = typeof body.error_code === 'string' ? body.error_code : typeof body.code === 'string' ? body.code : '';
      return code === 'session_not_found' || code === 'refresh_token_not_found' ? 'dead' : 'unreachable';
    } catch { return 'unreachable'; }
  };
  try { return await Promise.race([attempt(), deadline]); } finally { clearTimeout(timer); }
}

export function changePassword(current: string, next: string, options: RecoveryUpdateOptions & { reachabilityTimeoutMs?: number } = {}): Promise<ChangePasswordResult> {
  return withAuthLock<ChangePasswordResult>(async () => {
    if (await readCredentialOp()) throw new Error('A credential operation is already pending');
    const read = await readStoredSession();
    if (read.kind === 'stalled' || read.kind === 'retry') return 'not_sent';
    if (read.kind === 'gone') return 'session_ended';
    let sessionId: string;
    try { sessionId = accessTokenClaims(read.accessToken).session_id; } catch { await removeLocalSession(); return 'session_ended'; }

    const alive = await checkSession(read.accessToken, options.reachabilityTimeoutMs ?? AUTH_FORM_TIMEOUT_MS);
    if (alive === 'unreachable') return 'not_sent';
    if (alive === 'dead') { await removeLocalSession(); return 'session_ended'; }

    const dispatching: CredentialOp = { user_id: read.userId, session_id: sessionId, email: read.email, flow: 'change', phase: 'dispatching' };
    await writeCredentialOp(dispatching);
    let result: Awaited<ReturnType<typeof boundedUpdate>>;
    try { result = await boundedUpdate({ password: next, current_password: current }, options.updateTimeoutMs ?? DATA_REQUEST_TIMEOUT_MS); } catch (error) { result = { data: { user: null }, error }; }
    const { data, error } = result;

    if (error) {
      const answer = changeAnswer(error, next);
      if (answer) {
        await clearCredentialOp();
        if (answer === 'session_ended') await removeLocalSession();
        return answer;
      }
    } else if (data.user) {
      // Decision 10159.7: re-read once after the 200 (what auth-js stored is not trusted); the result is ignored.
      await clearCredentialOp();
      await readStoredSession();
      return 'changed';
    }
    const pending: CredentialOp = { ...dispatching, phase: 'signout_pending', reason: 'unknown' };
    await writeCredentialOp(pending);
    return startFinalSignOut(pending, options);
  }, { waitMs: AUTH_FORM_TIMEOUT_MS }).catch(error => {
    if (isAuthLockTimeout(error)) return 'not_sent';
    throw error;
  });
}
