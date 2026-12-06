import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { AuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { createURL } from 'expo-linking';
import { assertSecurePkce } from './native-auth-crypto';
import { supabase } from './supabase';
import { AUTH_FORM_TIMEOUT_MS, DATA_REQUEST_TIMEOUT_MS, boundedWait } from './auth-timeout';
import { accessTokenClaims, base64UrlToText, isAuthLockTimeout, rawLogout, readCredentialOp, withAuthLock, wrongAccountError, type CredentialOp } from './auth-lifecycle';
import { LOCAL_FALLBACK_WAIT_MS, readStoredSession, removeLocalSession, sessionStall } from './auth-session';
import { resolveCredentialOp, reauthSignInStep } from './password-recovery';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useTranslation } from './i18n';
import { setPendingLanguage } from './profile-language';
import { createAccountDeletion, type AccountDeletion, type AccountDeletionDeps, type DeletionGate, type FunctionAnswer } from './account-deletion';
import { createDeletionSession } from './deletion-session';
import { supabaseConfig } from './supabase-config';
import { accountDeletionEntryEnabled } from './feature-flags';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  error: string | null;
  // The credential marker (package H1): while it exists the tabs never render, whatever the session says. `recoverySession` is a
  // stored session whose amr contains 'recovery' (cold start opens the new-password screen).
  credentialOp: CredentialOp | null;
  recoverySession: boolean;
  // Re-reads the marker after an operation outside this provider changed it (the new-password screen's update).
  refreshCredentialOp: () => Promise<void>;
  retrySession: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<'signed_in' | 'confirmation_required'>;
  // 'signed_out': the session is gone and the server logout was proven (or there was none); 'local': this device only (offline fallback).
  signOut: () => Promise<'signed_out' | 'local'>;
  // In-app account deletion (spec 5.2, OD-2). While the gate is not 'clear' (a deletion marker is being read or reconciled,
  // or the account was just deleted) the protected views stay closed; AuthGate enforces it.
  deletion: AccountDeletion;
  deletionGate: DeletionGate;
}
// A sign-in or registration that waited too long behind another auth operation sent nothing; the form shows the connection
// message it shows for a timed-out request (KAN-122), so the wait ends as the same status-0 transport error.
function formLock<T>(op: () => Promise<T>): Promise<T> {
  return withAuthLock(op, { waitMs: AUTH_FORM_TIMEOUT_MS }).catch(error => {
    throw isAuthLockTimeout(error) ? new AuthRetryableFetchError('The wait for another sign-in operation timed out.', 0) : error;
  });
}
function hasRecoveryMethod(session: Session | null): boolean {
  try { return !!session && accessTokenClaims(session.access_token).amr.includes('recovery'); } catch { return false; }
}
// The deletion functions are called with the platform fetch under the data-request deadline. A body that is not JSON has no code.
async function callDeletionFunction(path: 'ticket' | 'request' | 'status', accessToken: string, body?: { ticket: string }): Promise<FunctionAnswer> {
  const { url, anonKey } = supabaseConfig();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DATA_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${url}/functions/v1/delete-account/${path}`, {
      method: 'POST', signal: controller.signal,
      headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let parsed: { code?: unknown; ticket?: unknown } = {};
    try { parsed = await response.json() as typeof parsed; } catch { /* no code */ }
    return { status: response.status, code: typeof parsed.code === 'string' ? parsed.code : null,
      ticket: typeof parsed.ticket === 'string' ? parsed.ticket : null };
  } finally { clearTimeout(timer); }
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [credentialOp, setCredentialOp] = useState<CredentialOp | null>(null);
  const credentialOpRef = useRef<CredentialOp | null>(null);
  const { locale } = useTranslation();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const generation = useRef(0);
  const mounted = useRef(true);
  // `loading` ends only after the first marker read has finished (success or failure): the marker decides what a session means, so
  // a session event that arrives first (INITIAL_SESSION) must not let the tabs render before the marker is known (final review C3).
  const markerRead = useRef(false);
  const eventBeforeMarker = useRef(false);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;
  // One service per provider. Its boundaries read the main session at call time, so a switched account is seen by its scope guards.
  const deletionRef = useRef<AccountDeletion | null>(null);
  if (!deletionRef.current) {
    const deps: AccountDeletionDeps = {
      storage: AsyncStorage,
      main: () => (sessionRef.current ? { userId: sessionRef.current.user.id, accessToken: sessionRef.current.access_token } : null),
      call: callDeletionFunction,
      createSession: userId => {
        const { url, anonKey } = supabaseConfig();
        return createDeletionSession({ baseUrl: url, anonKey, userId, fetch: (input, init) => fetch(input, init),
          decodeClaims: token => JSON.parse(base64UrlToText(token.split('.')[1])) as { sub?: unknown; session_id?: unknown; exp?: unknown } });
      },
      // The server already removed the sessions: a removal that stalls or keeps the session still ends the provider session.
      // The wait for it is bounded by the service, so this may resolve long after: a session that was established in the meantime
      // is not this one and stays. The removal can also outlive the lock: it runs up to 60 s (probe, logout wait, closing read) while the
      // service waits 20 s, so its SDK sign-out and closing read can run after the lock is released.
      lock: op => withAuthLock(op, { waitMs: DATA_REQUEST_TIMEOUT_MS }),
      localSignOut: async () => {
        const signingOut = sessionRef.current;
        // The result is ignored on purpose: 'stalled' or 'kept' still ends the provider session below.
        try { await removeLocalSession(); } finally {
          const newer = sessionRef.current !== null && sessionRef.current !== signingOut;
          if (!newer) {
            generation.current++;
            if (mounted.current) { setSession(null); setError(null); setLoading(false); }
          }
        }
      },
      resetProviders: () => { generation.current++; },
      now: () => Date.now(),
      enabled: accountDeletionEntryEnabled,
    };
    deletionRef.current = createAccountDeletion(deps);
  }
  const deletion = deletionRef.current;
  const [deletionVersion, setDeletionVersion] = useState(0);
  useEffect(() => deletion.subscribe(() => { if (mounted.current) setDeletionVersion(v => v + 1); }), [deletion]);
  // The marker is read (and a pending deletion reconciled) whenever a different user is signed in, including at cold start.
  const userId = session?.user.id ?? null;
  useEffect(() => { if (userId) void deletion.resume().catch(() => undefined); }, [userId, deletion]);

  // The actions read state only through refs and setters, so they are created
  // once and the context value changes only with session, loading or error (KAN-27).
  const syncCredentialOp = useCallback(async () => {
    const next = await readCredentialOp();
    credentialOpRef.current = next;
    if (mounted.current) setCredentialOp(next);
  }, []);
  // Applies the restart rules to the marker (FinalSignOut resumes, the reauth cleanup resumes, a finished marker clears) and
  // publishes what is left. It never throws: a failure leaves the marker as it is, and the next trigger asks again.
  const driveCredentialOp = useCallback(async () => {
    try { await resolveCredentialOp(); } catch { /* the marker is unchanged; a foreground or restart tries again */ }
    try { await syncCredentialOp(); } catch { /* keep the last published marker */ }
  }, [syncCredentialOp]);

  const retrySession = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(null);
    try {
      // The marker decides what the session means (restart rules, spec 3.3), so it is published before the session. The restore's
      // bounded wait starts at once: reading the marker must not delay its timeout.
      const restore = boundedWait(supabase.auth.getSession());
      restore.catch(() => undefined); // awaited below; this only keeps a rejection from being unhandled while the marker is read
      try { await syncCredentialOp(); } catch { /* the restore result still applies; a later trigger reads the marker again */ }
      markerRead.current = true;
      // A session event that came first left `loading` for this point; its generation bump stops the finally below from ending it.
      if (eventBeforeMarker.current) { eventBeforeMarker.current = false; if (mounted.current) setLoading(false); }
      // The restart rules read the stored session themselves, so they do not wait for, or depend on, the restore: an offline
      // cold start (restore error) must still resume FinalSignOut or the reauth cleanup.
      if (credentialOpRef.current) void driveCredentialOp();
      // A restore whose token refresh never answers ends in the restore error after the data timeout (KAN-137);
      // a session that arrives later is ignored here, and Retry asks again.
      const { data, error: err } = await restore;
      if (err) throw err;
      if (mounted.current && request === generation.current) setSession(data.session);
    } catch {
      if (mounted.current && request === generation.current) {
        setSession(null); setError('err_restore_session');
      }
    } finally {
      if (mounted.current && request === generation.current) setLoading(false);
    }
  }, [syncCredentialOp, driveCredentialOp]);

  useEffect(() => {
    mounted.current = true;
    void retrySession();
    // A returning network must not wait out a 30 s backoff: a foreground wakes the pending logout or cleanup.
    // The single entry re-reads the marker from storage (a marker written outside this provider is picked up) and wakes a running loop.
    const appState = AppState.addEventListener('change', state => { if (state === 'active') void driveCredentialOp(); });
    // A stalled session read settling is the moment the pending logout or cleanup can go on: re-drive the marker once.
    const offStall = sessionStall.subscribe(() => { if (!sessionStall.pending()) void driveCredentialOp(); });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      generation.current++;
      if (mounted.current) {
        setSession(next); setError(null);
        if (markerRead.current) setLoading(false); else eventBeforeMarker.current = true;
      }
    });
    return () => {
      mounted.current = false; generation.current++;
      sub.subscription.unsubscribe();
      appState.remove();
      offStall();
    };
  }, []);

  const signIn = useCallback((email: string, password: string) => formLock(async () => {
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) throw err;
    if (!data.session) throw new Error('No session returned');
    // A marker from an earlier password reset binds this sign-in (spec 3.3 ReauthRequired): the cleanup runs here, under the same
    // lock, and a different account is ended again instead of becoming the user.
    const step = await reauthSignInStep();
    if (step !== 'no_marker') await syncCredentialOp();
    if (step === 'wrong_account') throw wrongAccountError();
    generation.current++;
    // A replacement session lost before the 204 is gone from storage: the sign-in screen stays and asks again.
    if (mounted.current) { setSession(step === 'reauth_required' ? null : data.session); setError(null); setLoading(false); }
    // A request that failed is retried in the background with backoff; the marker, and so the blocked tabs, stay until the 204.
    if (step === 'retry') void driveCredentialOp();
  }), [syncCredentialOp, driveCredentialOp]);
  const signUp = useCallback<AuthContextType['signUp']>((name, email, password) => formLock(async () => {
    if (!name.trim() || Array.from(name.trim()).length > 100) throw new Error('Invalid name');
    assertSecurePkce();
    const { data, error: err } = await supabase.auth.signUp({
      email, password, options: { data: { name: name.trim() }, emailRedirectTo: createURL('auth/callback') },
    });
    if (err) throw err;
    if (data.user) {
      // supabase.auth.signUp notifies SIGNED_IN before it returns, so this runs after the session is set. That is safe
      // only because LanguageSync's effect runs later and AsyncStorage serializes its read after this write. The path
      // is dormant while email confirmation is required (local and hosted): there is no session until the user confirms.
      try { await setPendingLanguage(data.user.id, localeRef.current); } catch { /* the account language is applied from the profile instead */ }
    }
    if (!data.session) return 'confirmation_required';
    generation.current++;
    if (mounted.current) { setSession(data.session); setError(null); setLoading(false); }
    return 'signed_in';
  }), []);
  // Global sign-out with an offline fallback (KAN-197, KAN-117 F3). Nothing is sent while a credential marker exists or while a session
  // read is stalled (the screen shows err_signout). A global logout the server did not answer ends this device only ('local').
  const signOut = useCallback(() => withAuthLock(async (): Promise<'signed_out' | 'local'> => {
    if (await readCredentialOp()) throw new Error('sign-out refused: a credential operation is pending');
    const read = await readStoredSession();
    if (read.kind === 'stalled') throw new Error('sign-out refused: the session read is stalled');
    let outcome: 'signed_out' | 'local' = 'signed_out';
    if (read.kind !== 'gone') {
      const answer = read.kind === 'session' ? await rawLogout('global', read.accessToken) : 'retry';
      const proven = answer === 'proven' || answer === 'session_gone';
      if (await removeLocalSession(proven ? undefined : LOCAL_FALLBACK_WAIT_MS) !== 'gone') throw new Error('sign-out did not remove the session');
      outcome = proven ? 'signed_out' : 'local';
    }
    generation.current++;
    if (mounted.current) { setSession(null); setError(null); }
    return outcome;
  }, { waitMs: DATA_REQUEST_TIMEOUT_MS }), []);
  const recoverySession = useMemo(() => hasRecoveryMethod(session), [session]);
  const refreshCredentialOp = useCallback(() => syncCredentialOp(), [syncCredentialOp]);
  const deletionGate = deletion.gateFor(userId);
  const value = useMemo(() => ({ session, user: session?.user ?? null, loading, error, credentialOp, recoverySession, refreshCredentialOp,
    retrySession, signIn, signUp, signOut, deletion, deletionGate }),
  // deletionVersion: the gate is derived from the service, which changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [session, loading, error, credentialOp, recoverySession, refreshCredentialOp, retrySession, signIn, signUp, signOut, deletion, deletionGate, deletionVersion]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
