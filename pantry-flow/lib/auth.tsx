import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { AuthRetryableFetchError, type Session, type User } from '@supabase/supabase-js';
import { createURL } from 'expo-linking';
import { assertSecurePkce } from './native-auth-crypto';
import { supabase } from './supabase';
import { AUTH_FORM_TIMEOUT_MS, DATA_REQUEST_TIMEOUT_MS, boundedWait } from './auth-timeout';
import { isAuthLockTimeout, withAuthLock } from './auth-lifecycle';
import { useTranslation } from './i18n';
import { setPendingLanguage } from './profile-language';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  error: string | null;
  retrySession: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<'signed_in' | 'confirmation_required'>;
  signOut: () => Promise<void>;
}
// A sign-in or registration that waited too long behind another auth operation sent nothing; the form shows the connection
// message it shows for a timed-out request (KAN-122), so the wait ends as the same status-0 transport error.
function formLock<T>(op: () => Promise<T>): Promise<T> {
  return withAuthLock(op, { waitMs: AUTH_FORM_TIMEOUT_MS }).catch(error => {
    throw isAuthLockTimeout(error) ? new AuthRetryableFetchError('The wait for another sign-in operation timed out.', 0) : error;
  });
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { locale } = useTranslation();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const generation = useRef(0);
  const mounted = useRef(true);

  // The actions read state only through refs and setters, so they are created
  // once and the context value changes only with session, loading or error (KAN-27).
  const retrySession = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true); setError(null);
    try {
      // A restore whose token refresh never answers ends in the restore error after the data timeout (KAN-137);
      // a session that arrives later is ignored here, and Retry asks again.
      const { data, error: err } = await boundedWait(supabase.auth.getSession());
      if (err) throw err;
      if (mounted.current && request === generation.current) setSession(data.session);
    } catch {
      if (mounted.current && request === generation.current) {
        setSession(null); setError('err_restore_session');
      }
    } finally {
      if (mounted.current && request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void retrySession();
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      generation.current++;
      if (mounted.current) {
        setSession(next); setError(null); setLoading(false);
      }
    });
    return () => {
      mounted.current = false; generation.current++;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback((email: string, password: string) => formLock(async () => {
    const { data, error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) throw err;
    if (!data.session) throw new Error('No session returned');
    generation.current++;
    if (mounted.current) { setSession(data.session); setError(null); setLoading(false); }
  }), []);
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
  const signOut = useCallback(() => withAuthLock(async () => {
    const { error: err } = await supabase.auth.signOut();
    if (err) throw err;
    generation.current++;
    if (mounted.current) { setSession(null); setError(null); }
  }, { waitMs: DATA_REQUEST_TIMEOUT_MS }), []);
  const value = useMemo(() => ({ session, user: session?.user ?? null, loading, error,
    retrySession, signIn, signUp, signOut }), [session, loading, error, retrySession, signIn, signUp, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
