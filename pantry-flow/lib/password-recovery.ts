import { createURL } from 'expo-linking';
import { isAuthApiError, isAuthPKCECodeVerifierMissingError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { assertSecurePkce } from './native-auth-crypto';
import { isEmailShape } from './email-shape';
import { confirmationCode } from './email-confirmation';
import { accessTokenClaims, withAuthLock } from './auth-lifecycle';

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
    const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo: createURL('auth/reset') });
    if (!error) return 'sent';
    return isAuthApiError(error) && error.status === 429 ? 'sent' : 'failed';
  } catch {
    return 'failed';
  } finally { requestActive = false; }
}

export type RecoveryExchangeResult = 'recovery' | 'not_recovery' | 'already_signed_in' | 'missing_verifier' | 'invalid' | 'unknown';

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
      // A rejected code (expired, used, malformed, flow state not found) is a 4xx answer; rate limits, network and server errors
      // are not proof about the code.
      const status = isAuthApiError(result.error) ? result.error.status : 0;
      return status >= 400 && status < 500 && status !== 429 ? 'invalid' : 'unknown';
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
