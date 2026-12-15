import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActiveSessionBlock } from '@/components/ActiveSessionBlock';
import { Button } from '@/components/Button';
import { NewPasswordField, newPasswordMessage } from '@/components/NewPasswordField';
import { StillSavingHint } from '@/components/StillSavingHint';
import { announceError } from '@/lib/accessibility';
import { useAuth } from '@/lib/auth';
import type { CredentialOp } from '@/lib/auth-lifecycle';
import { sessionStall } from '@/lib/auth-session';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n/en';
import { evaluateNewPassword } from '@/lib/password-policy';
import {
  exchangeRecoveryLink, resumeFinalSignOut, resumeReauthCleanup, signOutLocal, updateRecoveredPassword,
  type RecoveredPasswordResult, type RecoveryExchangeResult, type RecoveryRejection,
} from '@/lib/password-recovery';
import { armReauthDone } from '@/lib/reauth-notice';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { useStillSaving } from '@/hooks/useStillSaving';

// The password-recovery link target (package H1, spec 3.2 and 3.3). The view follows the credential marker and the session first
// (they survive a restart: RecoveryPending, FinalSignOut, the reauth cleanup); only without them does the link in the route
// parameters get exchanged.
const LINK_PROBLEM: Partial<Record<RecoveryExchangeResult, TranslationKey>> = {
  missing_verifier: 'reset_link_other_device',
  invalid: 'reset_link_expired',
  unknown: 'reset_exchange_unknown',
};

// Every rejection that leaves the form open maps to one text on the password field (no sign-out, no marker change).
const REJECTION_TEXT: Record<RecoveryRejection, TranslationKey> = {
  rejected_weak: 'err_password_unusable',
  rejected_weak_length: 'err_password_length',
  rejected_weak_pwned: 'err_password_pwned',
  rejected_weak_characters: 'err_password_characters',
  rejected_too_long: 'auth_password_too_long',
  rejected_same: 'reset_same_password',
  rejected_rate_limited: 'err_password_rate_limit',
  rejected_other: 'err_password_not_changed',
};

const isRejection = (outcome: RecoveredPasswordResult): outcome is RecoveryRejection => outcome in REJECTION_TEXT;

type Notice = 'changed' | 'unknown';

// How long Retry stays disabled when the wake-up it sent has not been answered (the logout loop sleeps or an attempt is still running).
const RETRY_BOUND_MS = 3000;

export default function ResetPassword() {
  const params = useLocalSearchParams();
  const { loading, session, user, credentialOp, recoverySession, refreshCredentialOp } = useAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const [result, setResult] = useState<RecoveryExchangeResult | 'exchanging'>('exchanging');
  const [expired, setExpired] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Leaving is decided once: the parent's marker effect and the form's own outcome can both want to go to sign-in.
  const leavingRef = useRef(false);
  // A link opened in ReauthRequired (no session on the device, marker waiting): the exchange, and the cleanup it runs, own the screen.
  const [reauthBusy, setReauthBusy] = useState(false);
  const [wrongAccount, setWrongAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  // The form's update is in flight. The form stays mounted until it has reported its outcome, whatever the session and the marker
  // do meanwhile (a fast update removes the session before the answer arrives; a slow one writes its marker first).
  const [updating, setUpdating] = useState(false);
  // Cancel's local sign-out is running. The operation belongs to this component, so it completes whether or not the form is mounted
  // when the sign-out resolves (it clears the session, and the form may be gone by then).
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  // The expired view's removal of the recovery session is running (both buttons share it), and its failure text.
  const [expiredBusy, setExpiredBusy] = useState(false);
  const [expiredError, setExpiredError] = useState<string | null>(null);
  const [blockError, setBlockError] = useState<string | null>(null);
  const mounted = useRef(true);
  const attempted = useRef<string | undefined>(undefined);
  const lastOp = useRef<CredentialOp | null>(null);
  const code = typeof params.code === 'string' ? params.code : '';
  const reauthWaiting = credentialOp?.phase === 'reauth_required' && !session;
  const blocked = (!!credentialOp && !reauthWaiting) || recoverySession;
  // Once a marker or a recovery session owned this screen, the link in the route is spent or stale: it is never exchanged afterwards
  // (a finished logout or a Cancel clears the state before the navigation away has happened).
  const owned = useRef(false);
  // The address shown in the title survives the session that carried it.
  const emailRef = useRef('');
  if (user?.email) emailRef.current = user.email;
  if (blocked && !reauthBusy) owned.current = true;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // KAN-207: a finished reset hands the account's address to sign-in as a route parameter only (never stored).
  const toLogin = (notice?: Notice | 'request_new', markerEmail?: string) => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    const email = notice === 'changed' || notice === 'unknown' ? emailRef.current || markerEmail : '';
    if (notice) router.replace({ pathname: '/(auth)/login', params: email ? { notice, email } : { notice } });
    else router.replace('/(auth)/login');
  };

  // A marker seen on this screen that is gone now: the sign-out of the other devices (or the reauth cleanup) was proven.
  useEffect(() => {
    if (credentialOp) { lastOp.current = credentialOp; return; }
    const finished = lastOp.current;
    if (!finished || leaving) return;
    lastOp.current = null;
    // A vanished `dispatching` marker is a rejected update (the form reports it); only the later phases prove the logout. A vanished
    // `reauth_required` marker is the 204 of the cleanup that this screen's own link ran.
    if (finished.phase === 'dispatching' || finished.phase === 'reauth_required') return;
    // The cleanup was proven ('complete' is the same proof with the clearing still to do): the session stays. A recovery session
    // stays on this route for its new password (the link's own cleanup); any other session is the pantry.
    if (finished.phase === 'reauth_cleanup' || finished.phase === 'complete') {
      if (recoverySession) return;
      if (finished.user_id) armReauthDone();
      leavingRef.current = true;
      setLeaving(true);
      router.replace('/(tabs)');
    } else toLogin(finished.reason === 'changed' ? 'changed' : 'unknown', finished.email);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // The exchange runs once per link and only while nothing else owns the screen.
  useEffect(() => {
    if (loading || blocked || owned.current || leaving || attempted.current === code) return;
    if (reauthWaiting && !code) return; // nothing to exchange: the marker's own way is the sign-in
    attempted.current = code;
    setResult('exchanging');
    const underMarker = reauthWaiting;
    if (underMarker) setReauthBusy(true);
    void exchangeRecoveryLink(params).then(async outcome => {
      if (underMarker) {
        // The cleanup the link ran left its marker as it is (or proved it); the context has to see that before the screen decides.
        // An unproven cleanup keeps retrying in the background, with the recovery session kept.
        if (outcome === 'cleanup_pending') void resumeReauthCleanup().catch(() => undefined).then(() => refreshCredentialOp()).catch(() => undefined);
        await refreshCredentialOp().catch(() => undefined);
        if (mounted.current) setReauthBusy(false);
      }
      if (!mounted.current) return;
      // The outcome decides these screens, not the context snapshot (which may lag behind the exchange or never have shown the marker).
      if (outcome === 'wrong_account') setWrongAccount(true);
      if (outcome === 'not_recovery') { leavingRef.current = true; setLeaving(true); router.replace('/(tabs)'); } // same as the confirmation callback
      setResult(outcome);
    });
  }, [loading, blocked, leaving, code]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancelRecovery = () => {
    if (updating || cancelling) return;
    setCancelling(true); setCancelError(null);
    signOutLocal().then(() => { if (mounted.current) toLogin(); }, () => {
      if (!mounted.current) return;
      setCancelling(false); setCancelError(t('err_generic'));
    });
  };

  const goForgot = () => {
    const known = user?.email ?? emailRef.current;
    if (known) router.replace({ pathname: '/(auth)/forgot-password', params: { email: known } });
    else router.replace('/(auth)/forgot-password');
  };
  const goLogin = () => router.replace('/(auth)/login');
  // The expired view (KAN-197): a recovery session that is still on the device is removed first (bounded; a successful removal emits
  // SIGNED_OUT, which clears recoverySession, so the navigation is not redirected back). It navigates only when that succeeded.
  const leaveExpired = (go: () => void) => {
    if (!recoverySession) { go(); return; }
    if (expiredBusy) return;
    setExpiredBusy(true); setExpiredError(null);
    signOutLocal().then(() => { if (mounted.current) go(); }, () => {
      if (!mounted.current) return;
      setExpiredBusy(false); setExpiredError(t('err_generic'));
    });
  };

  let body: React.ReactNode;
  if (leaving || loading) body = <Progress />;
  else if (expired) body = <LinkProblem message={t('reset_session_expired')} onForgot={() => leaveExpired(goForgot)} onLogin={() => leaveExpired(goLogin)}
    busy={expiredBusy} error={expiredError} />;
  // The wrong-account view opens Forgot password without an address: the signed-in user there is not the reset link's account.
  else if (wrongAccount) body = <LinkProblem message={t('reauth_wrong_account')} onForgot={() => router.replace('/(auth)/forgot-password')} onLogin={goLogin} />;
  else if (reauthBusy) body = <Progress />;
  else if (result === 'reauth_required' || (credentialOp?.phase === 'reauth_required' && (session || !code))) return <Redirect href="/(auth)/login" />;
  else if ((credentialOp && credentialOp.phase !== 'reauth_required') || recoverySession || updating || cancelling) {
    const form = recoverySession || updating || cancelling ? <NewPasswordForm email={user?.email ?? emailRef.current} refresh={refreshCredentialOp}
      hidden={!!credentialOp} onUpdating={setUpdating} cancelling={cancelling} cancelError={cancelError} onCancel={cancelRecovery}
      onExpired={() => setExpired(true)} onDone={notice => toLogin(notice)} /> : null;
    body = credentialOp ? <>{updating ? form : null}<Finishing phase={credentialOp.phase} refresh={refreshCredentialOp} /></> : form;
  } else if (result === 'already_signed_in') {
    body = <ActiveSessionBlock email={session?.user.email ?? ''} busy={busy} error={blockError}
      onStay={() => { leavingRef.current = true; setLeaving(true); router.replace('/(tabs)'); }}
      onSignOut={() => {
        setBusy(true); setBlockError(null);
        signOutLocal().then(() => { if (mounted.current) toLogin('request_new'); }, () => {
          if (!mounted.current) return;
          setBusy(false); setBlockError(t('err_generic')); announceError(t('err_generic'));
        });
      }} />;
  } else {
    // A marker or a recovery session owned this screen and none applies any more (a sign-out after a failed refresh, a server revoke):
    // the link is spent and nothing re-runs the exchange, so this is the expired session, never an endless spinner.
    const key = owned.current ? 'reset_session_expired' : LINK_PROBLEM[result as RecoveryExchangeResult];
    body = key ? <LinkProblem message={t(key)} onForgot={goForgot} onLogin={goLogin} /> : <Progress />;
  }

  return <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>{body}</SafeAreaView>;
}

function Progress() {
  return <View style={styles.container}><ActivityIndicator testID="reset-progress" color={colors.primary} style={styles.spinner} /></View>;
}

// A link that cannot be used: the reason, then a way to ask for a new link and a way to sign in. Nothing here claims anything about
// an account.
function LinkProblem({ message, onForgot, onLogin, busy = false, error = null }: Readonly<{
  message: string; onForgot: () => void; onLogin: () => void; busy?: boolean; error?: string | null;
}>) {
  const { t } = useTranslation();
  useEffect(() => { announceError(message); }, [message]);
  useEffect(() => { if (error) announceError(error); }, [error]);
  return <View style={styles.container}>
    <Text style={styles.message} accessibilityRole="alert" testID="reset-problem">{message}</Text>
    {error ? <Text style={styles.message} accessibilityRole="alert" testID="reset-problem-error">{error}</Text> : null}
    <Button testID="reset-forgot" label={t('auth_forgot_password')} onPress={onForgot} disabled={busy} />
    <Button testID="reset-login" variant="secondary" label={t('auth_go_to_login')} onPress={onLogin} disabled={busy} />
  </View>;
}

// FinalSignOut and the reauth cleanup (D-H1-4): the other devices are being signed out; no tabs. Retry wakes the running loop.
function Finishing({ phase, refresh }: Readonly<{ phase: CredentialOp['phase']; refresh: () => Promise<void> }>) {
  const { t } = useTranslation();
  const [waiting, setWaiting] = useState(false);
  const stalled = useSyncExternalStore(sessionStall.subscribe, sessionStall.pending);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const retry = () => {
    setWaiting(true);
    // A lock wait that fails while the logout loop holds the lock is expected; the marker decides what the screen shows.
    // The promise is the whole loop's, and offline it never ends: Retry wakes the loop and is available again after a short bound
    // (or at once when the loop ends), so it is never stuck disabled for the whole offline period.
    const run: Promise<unknown> = phase === 'reauth_cleanup' ? resumeReauthCleanup() : resumeFinalSignOut();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bound = new Promise<void>(resolve => { timer = setTimeout(resolve, RETRY_BOUND_MS); });
    Promise.race([run.catch(() => undefined), bound]).then(() => refresh()).catch(() => undefined).then(() => {
      clearTimeout(timer);
      if (mounted.current) setWaiting(false);
    }).catch(() => undefined);
  };
  return <View style={styles.container}>
    <Text style={styles.title} accessibilityLiveRegion="polite" testID="reset-finishing">{t('signout_finishing')}</Text>
    {stalled ? <Text style={styles.message} accessibilityLiveRegion="polite" testID="reset-stalled">{t('signout_stalled')}</Text> : null}
    <ActivityIndicator testID="reset-progress" color={colors.primary} style={styles.spinner} />
    <Button testID="reset-retry" label={t('common_retry')} onPress={retry} disabled={waiting} />
  </View>;
}

// RecoveryPending (spec 3.3, section 2.6): the new-password field with the registration behaviour. No tabs and no way back to them;
// Cancel ends this recovery session.
function NewPasswordForm({ email, refresh, hidden, onUpdating, cancelling, cancelError, onCancel, onExpired, onDone }: Readonly<{
  email: string; refresh: () => Promise<void>; hidden: boolean; onUpdating: (updating: boolean) => void;
  cancelling: boolean; cancelError: string | null; onCancel: () => void; onExpired: () => void; onDone: (notice: Notice) => void;
}>) {
  const { t } = useTranslation();
  const { credentialOp } = useAuth();
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { error, failures, setError } = useFormError();
  const lock = useRef(false);
  const mounted = useRef(true);
  const stillSaving = useStillSaving(submitting);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // A slow update may already have written its marker; the screen then switches to the FinalSignOut view, so the context has to
  // see it. The password stays here, in this state, only until the update returns.
  useEffect(() => {
    if (!stillSaving) return undefined;
    const timer = setInterval(() => { void refresh().catch(() => undefined); }, 2000);
    return () => clearInterval(timer);
  }, [stillSaving, refresh]);

  const onSubmit = async () => {
    if (lock.current || cancelling) return;
    const evaluation = evaluateNewPassword(password);
    if (!evaluation.meetsMinimum || evaluation.tooLong) { setError(newPasswordMessage(evaluation, t)); return; }
    // The marker guard of updateRecoveredPassword: an unresolved operation finishes first, so no form is offered.
    if (credentialOp) return;
    lock.current = true;
    setError(null); setSubmitting(true); onUpdating(true);
    try {
      const outcome = await updateRecoveredPassword(password);
      if (!mounted.current) return;
      // A slow answer may have been preceded by the poll publishing the marker; the lib has cleared it by now, so the context is
      // re-read before the screen reacts (else the stale marker keeps the Finishing view).
      if (isRejection(outcome)) {
        await refresh().catch(() => undefined);
        if (mounted.current) setError(t(REJECTION_TEXT[outcome]));
        return;
      }
      switch (outcome) {
        case 'session_expired': await refresh().catch(() => undefined); if (mounted.current) onExpired(); break;
        case 'not_sent':
          // Nothing was sent and nothing was changed (a session read stalled or failed): the form stays for another try.
          await refresh().catch(() => undefined);
          if (mounted.current) setError(t('err_auth_connection'));
          break;
        case 'signed_out_changed': await refresh().catch(() => undefined); onDone('changed'); break;
        case 'signed_out_unknown': await refresh().catch(() => undefined); onDone('unknown'); break;
        default: await refresh().catch(() => undefined); // reauth_required: the marker sends the screen to the sign-in
      }
    } catch {
      // A marker write failed or a marker already exists; nothing was confirmed.
      if (mounted.current) { setError(t('err_generic')); void refresh().catch(() => undefined); }
    } finally {
      lock.current = false;
      onUpdating(false);
      if (mounted.current) setSubmitting(false);
    }
  };

  // The parent runs Cancel; its failure comes back as a text for the field.
  useEffect(() => { if (cancelError) setError(cancelError); }, [cancelError]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCancelPress = () => { if (!lock.current) onCancel(); };

  const emailSentence = t('reset_new_password_for').replace('{email}', email);
  const emailLabel = t('reset_new_password_for').split('{email}')[0].trim();

  return <View ref={screenRef} style={[{ flex: 1 }, hidden && styles.hidden]}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
    <ScrollView style={{ marginBottom: overlap }} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <View>
        <Text style={styles.title} testID="reset-title">{t('reset_new_password_title')}</Text>
        {/* One TalkBack stop reads the whole sentence; the label and the address are two lines so the address never breaks mid-word. */}
        <View style={styles.emailBlock} accessible accessibilityLabel={emailSentence}>
          <Text style={styles.email} testID="reset-email-label">{emailLabel}</Text>
          <Text style={styles.email} testID="reset-email">{email}</Text>
        </View>
        <NewPasswordField
          label={t('auth_password')}
          value={password}
          onChangeText={value => { setPassword(value); if (error) setError(null); }}
          testID="reset-new-password"
          error={error}
          announceKey={failures}
        />
        <Button label={t('reset_submit')} onPress={onSubmit} loading={submitting} disabled={!password || cancelling}
          style={{ marginTop: spacing.md }} testID="reset-submit" />
        <StillSavingHint visible={stillSaving} testID="reset-still-saving" />
        <Button label={t('common_cancel')} variant="secondary" onPress={onCancelPress} loading={cancelling} disabled={submitting}
          style={{ marginTop: spacing.md }} testID="reset-cancel" />
      </View>
    </ScrollView>
  </KeyboardAvoidingView></View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: {
    paddingHorizontal: formLayout.paddingHorizontal,
    paddingTop: formLayout.paddingTop,
    paddingBottom: formLayout.paddingBottom,
    gap: formLayout.actionGap,
  },
  form: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: formLayout.paddingBottom },
  title: { ...typography.title, color: colors.text, marginBottom: spacing.sm },
  emailBlock: { marginBottom: spacing.xl },
  email: { ...typography.body, color: colors.text },
  spinner: { alignSelf: 'center' },
  hidden: { display: 'none' },
  message: { ...typography.body, color: colors.text },
});
