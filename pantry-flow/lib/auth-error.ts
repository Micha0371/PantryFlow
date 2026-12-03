import { isAuthApiError, isAuthRetryableFetchError, isAuthWeakPasswordError } from '@supabase/supabase-js';
import type { TranslationKey } from './i18n/en';
import { evaluateNewPassword } from './password-policy';

// KAN-122 (UX-09): only a genuine credential rejection may say the password is wrong.
// supabase-js reports a failed, aborted or timed-out request as AuthRetryableFetchError with
// status 0, and 5xx/gateway answers as the same error with their status.
function transportErrorKey(error: unknown): TranslationKey | null {
  if (isAuthRetryableFetchError(error)) return error.status === 0 ? 'err_auth_connection' : 'err_auth_server';
  if (isAuthApiError(error) && error.status >= 500) return 'err_auth_server';
  return null;
}

// Same value as REAUTH_WRONG_ACCOUNT in auth-lifecycle.ts (not imported: that module reads storage); a test pins the two together.
const WRONG_ACCOUNT_CODE = 'PF_REAUTH_WRONG_ACCOUNT';

export function signInErrorKey(error: unknown): TranslationKey {
  if ((error as { code?: unknown } | null)?.code === WRONG_ACCOUNT_CODE) return 'reauth_wrong_account';
  const transport = transportErrorKey(error);
  if (transport) return transport;
  if (!isAuthApiError(error)) return 'err_generic';
  if (error.code === 'invalid_credentials') return 'err_login_failed';
  if (error.code === 'email_not_confirmed') return 'err_login_unconfirmed';
  if (error.status === 429) return 'err_login_rate_limit';
  return 'err_generic';
}

// Registration keeps its own message for every rejection; only the transport and the email rate
// limit (sign-up sends the confirmation email) get the shared messages. Section 2.6: the password
// rejections map from the error code and the weak_password reasons, never from the provider's message
// text. `submittedPassword` is the value the screen sent: the server's 72-byte limit arrives as a
// plain validation_failed, so only the client-side byte count tells it from other validation errors.
// At registration the password has already passed the screen's checks (15 characters to 72 bytes), so any
// other validation_failed is the email: Auth answers a malformed address with exactly that (section 2.6
// amendment 2026-11-30; quality assessment M-01 and its review). The screen shows it on the email field.
export function signUpErrorKey(error: unknown, submittedPassword: string): TranslationKey {
  const transport = transportErrorKey(error);
  if (transport) return transport;
  if (isAuthApiError(error) && error.status === 429) return 'err_confirmation_rate_limit';
  if (isAuthWeakPasswordError(error)) {
    if (error.reasons.includes('length')) return 'err_password_length';
    if (error.reasons.includes('pwned')) return 'err_password_pwned';
    if (error.reasons.includes('characters')) return 'err_password_characters';
  }
  if (isAuthApiError(error) && error.code === 'validation_failed') {
    return evaluateNewPassword(submittedPassword).tooLong ? 'auth_password_too_long' : 'err_email_invalid';
  }
  return 'err_register_failed';
}
