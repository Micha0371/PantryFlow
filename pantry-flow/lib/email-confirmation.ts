import { createURL } from 'expo-linking';
import { supabase } from './supabase';
import { assertSecurePkce } from './native-auth-crypto';
import { isEmailShape } from './email-shape';
import { readCredentialOp, withAuthLock } from './auth-lifecycle';
import { readStoredSession } from './auth-session';
import { AUTH_FORM_TIMEOUT_MS } from './auth-timeout';

export function confirmationCode(params: Readonly<Record<string, unknown>>): string | null {
  if (params.error !== undefined || params.error_code !== undefined || params.error_description !== undefined) return null;
  const code = params.code;
  if (typeof code !== 'string' || !code || code.length > 2048 || /\s|[\u0000-\u001f\u007f]/u.test(code)) return null;
  return code;
}

// Only coalesce active requests. Completed codes/session tokens are not cached.
const exchanges = new Map<string, Promise<void>>();
export function confirmEmail(params: Readonly<Record<string, unknown>>): Promise<void> {
  const code = confirmationCode(params);
  if (!code) return Promise.reject(new Error('Invalid confirmation link'));
  const active = exchanges.get(code);
  if (active) return active;
  // The exchange stores a session, so it runs under the app auth lock like every other auth operation (red-team RT-1; it used to be the
  // known residual C10). Inside the lock it re-checks that no session and no credential marker is on the device: a password reset's
  // cleanup must never find another account's session in place of the marker's. A lock wait that times out exchanges nothing.
  const request = withAuthLock(async () => {
    // A stalled or failed read decides nothing (KAN-197): no exchange is sent. The callback screen treats every rejection alike.
    const current = await readStoredSession();
    if (current.kind === 'stalled') throw new Error('Session read timed out');
    if (current.kind === 'retry') throw new Error('Session read failed');
    if (current.kind === 'session') throw new Error('Already signed in');
    if (await readCredentialOp()) throw new Error('A credential operation is pending');
    // The persisted PKCE verifier binds the email link to this app installation.
    const result = await supabase.auth.exchangeCodeForSession(code);
    if (result.error) throw result.error;
    if (!result.data.session) throw new Error('Confirmation returned no session');
  }, { waitMs: AUTH_FORM_TIMEOUT_MS });
  exchanges.set(code, request);
  void request.finally(() => exchanges.delete(code)).catch(() => undefined);
  return request;
}

// The shape check lives in ./email-shape so the registration screen can use it too (assessment M-01).
export { isEmailShape };

let resendActive = false;
export async function resendConfirmation(email: string): Promise<void> {
  assertSecurePkce();
  const address = email.trim();
  if (address.length > 254 || !isEmailShape(address)) throw new Error('Invalid email');
  if (resendActive) throw new Error('Confirmation request already running');
  resendActive = true;
  try {
    const { error } = await supabase.auth.resend({
      type: 'signup', email: address,
      options: { emailRedirectTo: createURL('auth/callback') },
    });
    if (error) throw error;
  } finally { resendActive = false; }
}
