import { createURL } from 'expo-linking';
import { isAuthApiError, isAuthPKCECodeVerifierMissingError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { assertSecurePkce } from './native-auth-crypto';
import { isEmailShape } from './email-shape';
import { confirmationCode } from './email-confirmation';
import { accessTokenClaims, withAuthLock } from './auth-lifecycle';
import { AUTH_FORM_TIMEOUT_MS } from './auth-timeout';

// Password recovery (package H1, spec 2026-11-19 sections 1, 3.1, 3.3, 3.4). Nothing here logs or stores a code, token or address.

// The earliest the screen lets the user ask for another reset email (spec 3.3, NeutralSent).
export const RESET_RESEND_COOLDOWN_MS = 60000;

export type ResetRequestResult = 'sent' | 'failed';

let requestActive = false;
// The provider answers 200 for known and unknown addresses alike, so 'sent' never says whether mail went out. A rate limit
// (429) is shown as 'sent' too: a mail from an earlier request may already be on its way and the screen stays neutral.
export async function requestPasswordReset(email: string): Promise<ResetRequestResult> {
  assertSecurePkce();
  if (requestActive) throw new Error('Reset request already running');
  const address = email.trim();
  if (address.length > 254 || !isEmailShape(address)) return 'failed';
  requestActive = true;
  try {
    // resetPasswordForEmail writes the PKCE verifier; a concurrent sign-out (removes all verifiers) or exchange must not interleave
    // (spec 3.4). A lock wait that times out sent nothing and is a plain failure.
    const { error } = await withAuthLock(
      () => supabase.auth.resetPasswordForEmail(address, { redirectTo: createURL('auth/reset') }),
      { waitMs: AUTH_FORM_TIMEOUT_MS },
    );
    if (!error) return 'sent';
    return isAuthApiError(error) && error.status === 429 ? 'sent' : 'failed';
  } catch {
    return 'failed';
  } finally { requestActive = false; }
}

export type RecoveryExchangeResult = 'recovery' | 'not_recovery' | 'already_signed_in' | 'missing_verifier' | 'invalid' | 'unknown';

const INVALID_CODE_ERRORS: ReadonlySet<string> = new Set(['flow_state_not_found', 'flow_state_expired', 'bad_code_verifier', 'validation_failed']);

function hasRecoveryMethod(accessToken: unknown): boolean {
  try { return typeof accessToken === 'string' && accessTokenClaims(accessToken).amr.includes('recovery'); } catch { return false; }
}

async function exchange(code: string): Promise<RecoveryExchangeResult> {
  try {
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
    return redirectType === 'recovery' && hasRecoveryMethod(session.access_token) ? 'recovery' : 'not_recovery';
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
  const request = withAuthLock(() => exchange(code));
  exchanges.set(code, request);
  void request.finally(() => exchanges.delete(code)).catch(() => undefined);
  return request;
}
