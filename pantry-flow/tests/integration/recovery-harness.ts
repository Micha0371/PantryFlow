import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { localUrl } from './local-stack';
import { confirmationLink, messages, openRecoveryVerification } from './confirmation-mail';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { load } = require('../helpers.cjs');

// Shared by password-recovery.integration.ts and lifecycle-isolation.integration.ts: the app's recovery and password-change
// modules on a real client against the local stack, and the reset mail -> link -> code steps. Codes and links are never printed.
type Recovery = {
  requestPasswordReset(email: string): Promise<'sent' | 'failed' | 'cooldown'>;
  exchangeRecoveryLink(params: Record<string, unknown>): Promise<string>;
  updateRecoveredPassword(password: string, options?: { backoffMs?: number[]; updateTimeoutMs?: number }): Promise<string>;
  resumeFinalSignOut(options?: { backoffMs?: number[] }): Promise<string | null>;
  resolveCredentialOp(options?: { backoffMs?: number[] }): Promise<{ phase: string; user_id: string; replacement_session_id?: string } | null>;
  reauthSignInStep(): Promise<'complete' | 'reauth_required' | 'retry' | 'wrong_account' | 'no_marker'>;
};



// One "installation": a client with its own storage and its own copy of the app modules (own lock, own coalescing state).
// A restart is a new installation over the same `storage` and `markers` (TQ-1).
export function installation(key: string, storage = new Map<string, string>(), url = localUrl, markers = new Map<string, string>()) {
  // `markers` is the AsyncStorage stand-in: the credential marker and the reset cooldown live here
  const client = createClient(url, key, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
      storage: { getItem: k => storage.get(k) ?? null, setItem: (k, value) => { storage.set(k, value); }, removeItem: k => { storage.delete(k); } } },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  });
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: (k: string) => Promise.resolve(markers.get(k) ?? null),
      setItem: (k: string, v: string) => { markers.set(k, v); return Promise.resolve(); },
      removeItem: (k: string) => { markers.delete(k); return Promise.resolve(); },
    },
    './supabase-config': { supabaseConfig: () => ({ url, anonKey: key }) },
  });
  // One session module (one stall handle) for the recovery module and the confirmation callback.
  const authSession = load('lib/auth-session.ts', { './supabase': { supabase: client } });
  const app: Recovery = load('lib/password-recovery.ts', {
    'expo-linking': { createURL: (path: string) => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-session': authSession,
    './email-confirmation': load('lib/email-confirmation.ts', { 'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {} }),
    './auth-lifecycle': lifecycle,
  });
  // The confirmation callback on the same client and the same app lock (TQ-1: it competes with recovery cleanup).
  const confirm: { confirmEmail(params: Record<string, unknown>): Promise<void> } = load('lib/email-confirmation.ts', {
    'expo-linking': { createURL: (path: string) => `pantryflowtest://${path}` },
    './native-auth-crypto': { assertSecurePkce() {} },
    './supabase': { supabase: client },
    './auth-session': authSession,
    './auth-lifecycle': lifecycle,
  });
  // KAN-181: the in-app change on the same client, session module and lifecycle as the recovery module.
  const change: { changePassword(current: string, next: string, options?: { backoffMs?: number[]; updateTimeoutMs?: number }): Promise<string> } = load('lib/password-change.ts', {
    './password-recovery': app,
    './auth-lifecycle': lifecycle,
    './auth-session': authSession,
    './supabase-config': { supabaseConfig: () => ({ url, anonKey: key }) },
  });
  return { storage, markers, client, app, lifecycle, confirm, change };
}

export async function openRecovery(link: string): Promise<string> {
  const code = (await openRecoveryVerification(link)).searchParams.get('code');
  assert.ok(code, 'the recovery redirect carries a code');
  return code;
}

export async function requestedRecoveryCode(own: ReturnType<typeof installation>, email: string) {
  const previous = new Set((await messages()).map(m => m.ID));
  assert.equal(await own.app.requestPasswordReset(email), 'sent');
  return openRecovery(await confirmationLink(email, previous));
}
