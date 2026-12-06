import { isAuthApiError, isAuthSessionMissingError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { DATA_REQUEST_TIMEOUT_MS } from './auth-timeout';

// Bounded session calls (KAN-197). getSession and refreshSession can stall behind a token refresh that never answers (auth-js
// single-flights the refresh, and getSession itself refreshes within 90 s of expiry). The refresh request is never aborted (aborting
// a refresh the server already rotated can revoke the session), so a stalled call is only no longer waited for: it stays as the
// stall, and nothing that would queue behind it (signOut, refreshSession, updateUser) is started while a stall is outstanding.
// Stalled calls are counted (callers outside the lock can overlap): pending() is true until the last one settles.
export const SESSION_STALL_MS = DATA_REQUEST_TIMEOUT_MS;
// Bounds only the wait for the SDK's local logout request in removeLocalSession, never a session read.
export const LOCAL_FALLBACK_WAIT_MS = 2000;

export type SessionRead = { kind: 'session'; accessToken: string; userId: string; email: string } | { kind: 'gone' } | { kind: 'retry' } | { kind: 'stalled' };

const STALLED = Symbol('stalled');
let outstanding = 0;
const listeners = new Set<() => void>();

// A listener that throws changes nothing: not the result of the call, and not the listeners after it.
function notify() { for (const listener of [...listeners]) { try { listener(); } catch { /* isolated */ } } }

export const sessionStall = {
  pending: (): boolean => outstanding > 0,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
};

// Races start() against ms. On timeout the call itself stays counted as outstanding until it settles.
async function bounded<T>(start: () => Promise<T>, ms: number): Promise<T | typeof STALLED> {
  if (outstanding > 0) return STALLED;
  const call = start();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof STALLED>(resolve => { timer = setTimeout(() => resolve(STALLED), ms); });
  try {
    const result = await Promise.race([call, timeout]);
    if (result === STALLED) {
      outstanding++;
      if (outstanding === 1) notify();
      void call.then(() => undefined, () => undefined).then(() => {
        outstanding--;
        if (outstanding === 0) notify();
      });
    }
    return result;
  } finally { clearTimeout(timer); }
}

export async function readStoredSession(ms: number = SESSION_STALL_MS): Promise<SessionRead> {
  try {
    const result = await bounded(() => supabase.auth.getSession(), ms);
    if (result === STALLED) return { kind: 'stalled' };
    const { data, error } = result;
    if (error) return { kind: 'retry' };
    return data.session ? { kind: 'session', accessToken: data.session.access_token, userId: data.session.user.id, email: data.session.user.email ?? '' } : { kind: 'gone' };
  } catch { return { kind: 'retry' }; }
}

// A refresh the server rejects (the refresh token is gone, used or its session ended) means only this session is lost; the SDK
// has already removed it. Anything else (network, 5xx, 429) says nothing and is retried. A refresh that never answers is not
// aborted: after ms it is only no longer waited for (see the handle above).
export async function refreshStored(ms: number = SESSION_STALL_MS): Promise<'ok' | 'gone' | 'retry' | 'stalled'> {
  try {
    const result = await bounded(() => supabase.auth.refreshSession(), ms);
    if (result === STALLED) return 'stalled';
    const { data, error } = result;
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
// evidence of anything and revokes nothing else; removal never depends on it, so a hanging request is not waited for (logoutWaitMs).
// Steps: probe the session store (a stalled read starts nothing), send the local sign-out, read again.
export async function removeLocalSession(logoutWaitMs: number = DATA_REQUEST_TIMEOUT_MS): Promise<'gone' | 'kept' | 'stalled'> {
  if ((await readStoredSession(SESSION_STALL_MS)).kind === 'stalled') return 'stalled';
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      supabase.auth.signOut({ scope: 'local' }).catch(() => undefined),
      new Promise<void>(resolve => { timer = setTimeout(resolve, logoutWaitMs); }),
    ]);
  } catch { /* checked below */ } finally { clearTimeout(timer); }
  const read = await readStoredSession(SESSION_STALL_MS);
  if (read.kind === 'gone') return 'gone';
  return read.kind === 'stalled' ? 'stalled' : 'kept';
}
