// Primitives for the password-recovery session lifecycle (package H1, spec 2026-11-19 sections 3.3 and 3.4):
// the app-level auth-operation lock, the restart-safe credential marker and the raw logout request.
// Nothing here logs or returns a token; the marker stores no secret.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabaseConfig } from './supabase-config';

// --- Auth-operation lock (3.4) -------------------------------------------------------------------
// At most one app auth operation runs at a time, in FIFO order, in addition to the SDK's own lock.
// Not reentrant: an operation that awaits another withAuthLock call would wait for itself forever,
// so a locked operation calls the unlocked SDK or helper functions only.
let tail: Promise<unknown> = Promise.resolve();

export function withAuthLock<T>(op: () => Promise<T>): Promise<T> {
  const run = tail.then(op, op);
  // A failed operation must not block the next one, and its error goes only to its own caller.
  tail = run.then(() => undefined, () => undefined);
  return run;
}

// --- Credential marker ----------------------------------------------------------------------------
export const CREDENTIAL_OP_KEY = 'pf.auth.credential_op';

const PHASES = ['dispatching', 'signout_pending', 'revoked', 'reauth_required', 'reauth_cleanup', 'complete'] as const;
export type CredentialOp = {
  user_id: string; session_id: string; email: string; flow: 'recovery';
  phase: (typeof PHASES)[number]; reason?: 'changed' | 'unknown'; replacement_session_id?: string;
};

// What an unreadable marker means: a credential operation was in flight and its state is lost. The tabs stay
// blocked and the next sign-in completes the cleanup. It carries no user data.
const UNREADABLE: CredentialOp = { user_id: '', session_id: '', email: '', flow: 'recovery', phase: 'reauth_required', reason: 'unknown' };

const isString = (value: unknown): value is string => typeof value === 'string';

function parseCredentialOp(raw: string): CredentialOp | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isString(v.user_id) || !isString(v.session_id) || !isString(v.email) || v.flow !== 'recovery') return null;
  if (!PHASES.includes(v.phase as never)) return null;
  if (v.reason !== undefined && v.reason !== 'changed' && v.reason !== 'unknown') return null;
  if (v.replacement_session_id !== undefined && !isString(v.replacement_session_id)) return null;
  const op: CredentialOp = { user_id: v.user_id, session_id: v.session_id, email: v.email, flow: 'recovery', phase: v.phase as CredentialOp['phase'] };
  if (v.reason !== undefined) op.reason = v.reason as CredentialOp['reason'];
  if (v.replacement_session_id !== undefined) op.replacement_session_id = v.replacement_session_id as string;
  return op;
}

// null only when no marker is stored. A malformed value, or storage that cannot be read, is never "no marker".
export async function readCredentialOp(): Promise<CredentialOp | null> {
  let raw: string | null;
  try { raw = await AsyncStorage.getItem(CREDENTIAL_OP_KEY); } catch { return { ...UNREADABLE }; }
  if (raw === null) return null;
  return parseCredentialOp(raw) ?? { ...UNREADABLE };
}

export async function writeCredentialOp(op: CredentialOp): Promise<void> {
  await AsyncStorage.setItem(CREDENTIAL_OP_KEY, JSON.stringify(op));
}

export async function clearCredentialOp(): Promise<void> {
  await AsyncStorage.removeItem(CREDENTIAL_OP_KEY);
}

// --- Access token claims --------------------------------------------------------------------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function base64UrlToText(input: string): string {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  let bits = 0, acc = 0, out = '';
  for (const ch of clean) {
    const index = B64.indexOf(ch);
    if (index < 0) throw new Error('Invalid token');
    acc = (acc << 6) | index; bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 0xff); acc &= (1 << bits) - 1; }
  }
  return out;
}

// Decodes the payload only. The server is the authority; nothing is verified client-side.
export function accessTokenClaims(token: string): { session_id: string; exp: number; amr: string[] } {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const payload = JSON.parse(base64UrlToText(parts[1])) as Record<string, unknown>;
  const amr = Array.isArray(payload.amr)
    // Auth writes amr entries as { method, timestamp }; a plain string is accepted too.
    ? payload.amr.map(entry => (typeof entry === 'string' ? entry : (entry as { method?: unknown } | null)?.method)).filter(isString)
    : [];
  return { session_id: isString(payload.session_id) ? payload.session_id : '', exp: typeof payload.exp === 'number' ? payload.exp : 0, amr };
}

// --- Raw logout -----------------------------------------------------------------------------------
// The SDK's signOut reports { error: null } for sessions the server never revoked, so only the raw
// response is evidence (spec 3.3). A raw fetch with the shared client's configuration, not a second client.
export type LogoutResult = 'proven' | 'expired' | 'session_gone' | 'retry';

export async function rawLogout(scope: 'global' | 'others' | 'local', accessToken: string): Promise<LogoutResult> {
  const { url, anonKey } = supabaseConfig();
  let response: Response;
  try {
    response = await fetch(`${url}/auth/v1/logout?scope=${scope}`, {
      method: 'POST', headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` },
    });
  } catch { return 'retry'; }
  if (response.status === 204) return 'proven';
  if (response.status !== 403) return 'retry';
  let code = '';
  try {
    const body = await response.json() as { error_code?: unknown; code?: unknown };
    code = isString(body.error_code) ? body.error_code : isString(body.code) ? body.code : '';
  } catch { return 'retry'; }
  if (code === 'session_not_found' || code === 'refresh_token_not_found') return 'session_gone';
  if (code !== 'bad_jwt') return 'retry';
  try {
    return accessTokenClaims(accessToken).exp * 1000 <= Date.now() ? 'expired' : 'session_gone';
  } catch { return 'session_gone'; }
}
