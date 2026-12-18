// Primitives for the password credential lifecycle (recovery: package H1; in-app change: KAN-181; spec 2026-11-19 sections 3.3 and 3.4):
// the app-level auth-operation lock, the restart-safe credential marker and the raw logout request.
// Nothing here logs or returns a token; the marker stores no secret.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabaseConfig } from './supabase-config';
import { DATA_REQUEST_TIMEOUT_MS } from './auth-timeout';

// --- Auth-operation lock (3.4) -------------------------------------------------------------------
// At most one app auth operation runs at a time, in FIFO order, in addition to the SDK's own lock.
// Not reentrant: an operation that awaits another withAuthLock call would wait for itself forever,
// so a locked operation calls the unlocked SDK or helper functions only.
let tail: Promise<unknown> = Promise.resolve();

export const AUTH_LOCK_TIMEOUT = 'PF_AUTH_LOCK_TIMEOUT';

export function isAuthLockTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === AUTH_LOCK_TIMEOUT;
}

// `waitMs` bounds the WAIT for the lock, never the operation: an operation that hangs (sign-out is excluded from the request
// timeouts on purpose, lib/auth-timeout.ts) keeps the lock, because releasing it early would let a late sign-out remove a
// session that was signed in meanwhile. A waiter whose wait ended rejects with a coded error, never runs `op` later and does
// not block the queue behind it. Nothing was sent, so this is a confirmed "not started" failure.
export function withAuthLock<T>(op: () => Promise<T>, options: { waitMs?: number } = {}): Promise<T> {
  let started = false, abandoned = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = tail.then(() => {
    if (abandoned) return undefined as T;
    started = true; clearTimeout(timer);
    return op();
  });
  // A failed operation must not block the next one, and its error goes only to its own caller.
  tail = run.then(() => undefined, () => undefined);
  if (options.waitMs === undefined) return run;
  return new Promise<T>((resolve, reject) => {
    timer = setTimeout(() => {
      if (started) return;
      abandoned = true;
      reject(Object.assign(new Error('The wait for another sign-in operation timed out.'), { code: AUTH_LOCK_TIMEOUT }));
    }, options.waitMs);
    run.then(resolve, reject);
  });
}

// --- Credential marker ----------------------------------------------------------------------------
export const CREDENTIAL_OP_KEY = 'pf.auth.credential_op';

const PHASES = ['dispatching', 'signout_pending', 'revoked', 'reauth_required', 'reauth_cleanup', 'complete'] as const;
export type CredentialOp = {
  user_id: string; session_id: string; email: string; flow: 'recovery' | 'change';
  phase: (typeof PHASES)[number]; reason?: 'changed' | 'unknown'; replacement_session_id?: string;
};

// What an unreadable marker means: a credential operation was in flight and its state is lost. The tabs stay
// blocked and the next sign-in completes the cleanup. It carries no user data.
const UNREADABLE: CredentialOp = { user_id: '', session_id: '', email: '', flow: 'recovery', phase: 'reauth_required', reason: 'unknown' };

// Thrown by sign-in while a marker binds the app to another account: the account that signed in is not the one whose password
// was changed. Coded so the sign-in screen can pick its message.
export const REAUTH_WRONG_ACCOUNT = 'PF_REAUTH_WRONG_ACCOUNT';

export function wrongAccountError(): Error & { code: string } {
  return Object.assign(new Error('Signed in with another account than the one whose password was changed.'), { code: REAUTH_WRONG_ACCOUNT });
}

const isString = (value: unknown): value is string => typeof value === 'string';

function parseCredentialOp(raw: string): CredentialOp | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!isString(v.user_id) || !isString(v.session_id) || !isString(v.email) || (v.flow !== 'recovery' && v.flow !== 'change')) return null;
  if (!PHASES.includes(v.phase as never)) return null;
  if (v.reason !== undefined && v.reason !== 'changed' && v.reason !== 'unknown') return null;
  if (v.replacement_session_id !== undefined && !isString(v.replacement_session_id)) return null;
  const op: CredentialOp = { user_id: v.user_id, session_id: v.session_id, email: v.email, flow: v.flow, phase: v.phase as CredentialOp['phase'] };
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

// --- Reset request cooldown (KAN-196) ----------------------------------------------------------------
// When this device may ask for another reset email, in ms since the epoch. It is stored, so leaving the screen or restarting the app
// does not reopen the provider's per-user interval, whose 429 makes auth-js delete the shared PKCE verifier key and so strands the
// earlier email's link. Device-wide, not per address; it holds no address. Unreadable or malformed reads as none.
export const RESET_COOLDOWN_KEY = 'pf.auth.reset_cooldown_until';

export async function readResetCooldownUntil(): Promise<number | null> {
  let raw: string | null;
  try { raw = await AsyncStorage.getItem(RESET_COOLDOWN_KEY); } catch { return null; }
  const value = raw === null ? Number.NaN : Number(raw);
  return Number.isFinite(value) ? value : null;
}

export async function writeResetCooldownUntil(until: number): Promise<void> {
  await AsyncStorage.setItem(RESET_COOLDOWN_KEY, String(until));
}

// --- Access token claims --------------------------------------------------------------------------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64UrlToText(input: string): string {
  // Trailing padding is cut with a plain scan: a regex like /=+$/ backtracks on long runs of '=' (SonarCloud S8786).
  let end = input.length;
  while (end > 0 && input[end - 1] === '=') end -= 1;
  const clean = input.slice(0, end).replaceAll('-', '+').replaceAll('_', '/');
  let bits = 0, acc = 0, out = '';
  for (const ch of clean) {
    const index = B64.indexOf(ch);
    if (index < 0) throw new Error('Invalid token');
    acc = (acc << 6) | index; bits += 6;
    if (bits >= 8) { bits -= 8; out += String.fromCodePoint((acc >> bits) & 0xff); acc &= (1 << bits) - 1; }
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

// A request that never answers (RN has no default timeout) or a body that never arrives ends as 'retry' after `timeoutMs`
// (spec 3.3: network failures retry with backoff). The abort signal goes to fetch; the race also covers a body read that ignores it.
export async function rawLogout(scope: 'global' | 'others' | 'local', accessToken: string, timeoutMs: number = DATA_REQUEST_TIMEOUT_MS): Promise<LogoutResult> {
  const { url, anonKey } = supabaseConfig();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<LogoutResult>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve('retry'); }, timeoutMs);
  });
  const attempt = async (): Promise<LogoutResult> => {
    let response: Response;
    try {
      response = await fetch(`${url}/auth/v1/logout?scope=${scope}`, {
        method: 'POST', headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` }, signal: controller.signal,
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
  };
  try { return await Promise.race([attempt(), deadline]); } finally { clearTimeout(timer); }
}
