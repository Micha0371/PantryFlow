import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useRouter } from 'expo-router';
import { AuthGate } from '@/components/AuthGate';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { PasswordVisibilityToggle } from '@/components/PasswordVisibilityToggle';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { announceError } from '@/lib/accessibility';
import { useAuth } from '@/lib/auth';
import { canTryAgain, noticeKey } from '@/lib/deletion-notice';
import { useTranslation } from '@/lib/i18n';
import { SUPPORT_EMAIL, supportMailto } from '@/lib/support';
import { colors, formLayout, spacing, typography } from '@/lib/theme';

const SUPPORT_MAILTO = supportMailto('PantryFlow account deletion');

// In-app account deletion (package I-b, KAN-58, spec 5.2). The screen shows the state of the deletion service and sends nothing
// itself but the user's own actions. It opts into the deletion gate (allowDeletion): the gate closes every other route while a
// deletion is unresolved, and this is where "Check again" lives. The signed-in check is the screen's own, because a finished
// deletion removes the session and must still reach the "Account deleted" screen.
export default function DeleteAccountRoute() {
  return <AuthGate allowDeletion><DeleteAccountScreen /></AuthGate>;
}

function DeleteAccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { deletion, user, signOut } = useAuth();
  useSyncExternalStore(deletion.subscribe, () => deletion.snapshot().version);
  const { phase, notice } = deletion.snapshot();
  // Read from the service itself, not from the context: the context value is one render behind a phase change, and a gate that disagrees
  // with the phase sends this screen and the AuthGate redirecting at each other.
  const gate = deletion.gateFor(user?.id);
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [mailError, setMailError] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const local = useFormError();

  // A request that is on its way cannot be recalled, and the household views behind this screen may show an account that is about to
  // be gone: no header back, no swipe, and the hardware back is swallowed until the answer is in (spec 5.2 Dispatched).
  const inFlight = phase === 'fresh_auth' || phase === 'dispatched';
  useEffect(() => {
    if (!inFlight) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [inFlight]);

  const finished = phase === 'deleted' || phase === 'cleaned_up';
  useEffect(() => { if (finished) router.replace('/account-deleted'); }, [finished, router]);

  const noticeText = notice ? t(noticeKey(notice)) : null;
  const { version } = deletion.snapshot();
  // Spoken when it appears and again when a repeated failure leaves the same text (every attempt changes the version).
  useEffect(() => { if (noticeText) announceError(noticeText); }, [noticeText, version]);
  useEffect(() => { if (local.error) announceError(local.error); }, [local.error, local.failures]);
  // A paused server (maintenance, try_later) is not about the password: it is a notice above the form. Other failed starts stay at the field.
  const pausedRefusal = phase === 'confirming' && notice?.kind === 'ticket_failed' && noticeKey(notice) === 'deletion_rejected_try_later';
  // The notice sits above the field: bring it into view each time it appears (a repeated refusal bumps the version), also with the keyboard open.
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  // The layout event arrives after the commit that mounts the notice: the effect scrolls at once when the notice is already measured (a repeated
  // refusal) and otherwise leaves a pending flag that onLayout consumes. A layout change with nothing pending does not scroll.
  const noticeY = useRef<number | null>(null);
  const scrollPending = useRef(false);
  useEffect(() => {
    if (!pausedRefusal) { noticeY.current = null; scrollPending.current = false; return; }
    if (noticeY.current === null) scrollPending.current = true;
    else scrollRef.current?.scrollTo({ y: noticeY.current, animated: true });
  }, [pausedRefusal, version]);

  const options = <Stack.Screen options={{ title: t('deletion_title'), headerBackVisible: !inFlight, gestureEnabled: !inFlight }} />;
  if (finished) return options;
  if (!user) return <Redirect href="/(auth)/login" />;

  const onSubmit = () => {
    if (inFlight) return;
    if (!password) { local.setError(t('deletion_password_required')); return; }
    local.setError(null);
    void deletion.submit(user.email ?? '', password);
  };
  const onCheckAgain = () => {
    void deletion.reconcile().then(result => { if (result === 'unknown') announceError(t('deletion_unknown')); }, () => undefined);
  };
  const onSupport = async () => {
    setMailError(false);
    try { await Linking.openURL(SUPPORT_MAILTO); } catch { setMailError(true); }
  };
  // The way out of an outcome that cannot be resolved now: the same sign-out as Settings. The deletion marker stays (it is nonsecret), so the
  // next sign-in of this user checks the status again. A token the server no longer accepts still ends the local session.
  const onSignOut = async () => {
    setSignOutError(false); setSigningOut(true);
    try {
      const outcome = await signOut();
      router.replace(outcome === 'local' ? { pathname: '/(auth)/login', params: { notice: 'signed_out_local' } } : '/(auth)/login');
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  };
  const shell = (children: React.ReactNode) => (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {options}
      <View ref={screenRef} style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView ref={scrollRef} style={{ marginBottom: overlap }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled" testID="delete-scroll">
            {children}
          </ScrollView>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );

  const reconciling = phase === 'reconciling' || (phase === 'signed_in' && gate === 'reconciling');
  if (phase === 'unknown' || reconciling || (phase === 'signed_in' && gate === 'unknown')) {
    return shell(<>
      <Text style={styles.title} accessibilityRole="header">{t('deletion_title')}</Text>
      <Text style={styles.body} accessibilityRole="alert" testID="delete-unknown">{t('deletion_unknown')}</Text>
      {noticeText ? <Text style={styles.body} testID="delete-notice">{noticeText}</Text> : null}
      <Button
        label={reconciling ? t('deletion_checking') : t('deletion_check_again')}
        onPress={onCheckAgain}
        loading={reconciling}
        testID="delete-check-again"
      />
      <Button label={t('auth_logout')} onPress={onSignOut} variant="secondary" loading={signingOut} testID="delete-sign-out" />
      {signOutError ? <Text style={styles.error} accessibilityRole="alert">{t('err_signout')}</Text> : null}
      <Text style={styles.body}>{t('deletion_unknown_support')}</Text>
      <Pressable
        testID="delete-support"
        onPress={onSupport}
        accessibilityRole="link"
        accessibilityLabel={t('settings_contact_support')}
        accessibilityHint={t('settings_opens_email')}
        style={styles.link}
      >
        <Text style={styles.linkText}>{t('settings_contact_support')}</Text>
      </Pressable>
      <Text style={styles.muted} selectable testID="delete-support-address">{SUPPORT_EMAIL}</Text>
      {mailError ? <Text style={styles.error} accessibilityRole="alert">{t('err_open_link')}</Text> : null}
    </>);
  }

  if (phase === 'signed_in') {
    // The marker of this user is still being read: Settings would send the user straight back here, so wait for the gate to clear.
    if (gate === 'checking') return <View style={styles.wait}><ActivityIndicator color={colors.primary} /></View>;
    // Nothing to show without a message (Cancel, or a stale entry): back to Settings, but only through an open gate.
    if (!notice || !noticeText) return gate === 'clear' ? <Redirect href="/(tabs)/settings" /> : null;
    return shell(<>
      <Text style={styles.title} accessibilityRole="header">{t('deletion_title')}</Text>
      <Text style={styles.body} accessibilityRole="alert" testID="delete-notice">{noticeText}</Text>
      {canTryAgain(notice) ? <Button label={t('deletion_try_again')} onPress={() => { deletion.open(); }} testID="delete-try-again" /> : null}
      <Button label={t('deletion_back')} onPress={() => router.replace('/(tabs)/settings')} variant="secondary" testID="delete-back" />
    </>);
  }

  // confirming, fresh_auth, dispatched (and a rejected moment that is about to become signed_in)
  const failedStart = phase === 'confirming' && noticeText && !pausedRefusal ? noticeText : null;
  return shell(<>
    <Text style={styles.title} accessibilityRole="header">{t('deletion_title')}</Text>
    <Text style={styles.body}>{t('deletion_disclosure_what')}</Text>
    <Text style={styles.body}>{t('deletion_disclosure_devices')}</Text>
    <Text style={styles.body}>{t('deletion_disclosure_records')}</Text>
    {pausedRefusal ? <Text style={styles.body} accessibilityRole="alert" testID="delete-notice" onLayout={e => {
      noticeY.current = e.nativeEvent.layout.y;
      if (scrollPending.current) { scrollPending.current = false; scrollRef.current?.scrollTo({ y: noticeY.current, animated: true }); }
    }}>{noticeText}</Text> : null}
    <Input
      label={t('deletion_password_label')}
      secureTextEntry={!visible}
      autoComplete="current-password"
      textContentType="password"
      autoCorrect={false}
      autoCapitalize="none"
      value={password}
      editable={!inFlight}
      onChangeText={value => { setPassword(value); if (local.error) local.setError(null); }}
      testID="delete-password"
      error={local.error ?? failedStart}
      trailing={<PasswordVisibilityToggle visible={visible} onToggle={() => setVisible(v => !v)} testID="delete-password-toggle" />}
    />
    {inFlight ? <Text style={styles.body} testID="delete-in-progress">{t('deletion_in_progress')}</Text> : null}
    <Button label={t('deletion_submit')} onPress={onSubmit} variant="danger" loading={inFlight} disabled={inFlight} testID="delete-submit" />
    {inFlight ? null : <Button label={t('common_cancel')} onPress={() => deletion.cancel()} variant="secondary" testID="delete-cancel" />}
  </>);
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  wait: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  container: { flexGrow: 1, padding: spacing.xl, gap: spacing.md, paddingBottom: formLayout.paddingBottom },
  title: { ...typography.title, color: colors.text },
  body: { ...typography.body, color: colors.text },
  muted: { ...typography.small, color: colors.textMuted },
  error: { ...typography.small, color: colors.danger },
  link: { minHeight: 48, justifyContent: 'center' },
  linkText: { ...typography.body, color: colors.primaryDark, textDecorationLine: 'underline' },
});
