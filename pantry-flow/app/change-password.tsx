import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useRouter } from 'expo-router';
import { AuthGate } from '@/components/AuthGate';
import { Button } from '@/components/Button';
import { InlineError } from '@/components/InlineError';
import { Input } from '@/components/Input';
import { NewPasswordField, newPasswordMessage } from '@/components/NewPasswordField';
import { PasswordVisibilityToggle } from '@/components/PasswordVisibilityToggle';
import { StillSavingHint } from '@/components/StillSavingHint';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { useStillSaving } from '@/hooks/useStillSaving';
import { announce } from '@/lib/accessibility';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { changePassword } from '@/lib/password-change';
import { evaluateNewPassword } from '@/lib/password-policy';
import { REJECTION_TEXT } from '@/lib/password-rejection-text';
import { colors, formLayout, spacing, typography } from '@/lib/theme';

// In-app Change password (package H4, KAN-181, spec 4.3). It opts into the change gate (allowChange): the screen's own update, in
// `dispatching`, keeps it open; every later marker phase sends the app to the reset route (Finishing). Values stay in this state only.
// The signed-in check is the screen's own: an update that ends this session (session_ended, an unknown outcome) removes it before the
// result is back, and the gate would send the app to plain sign-in first and lose the notice that screen has to show.
export default function ChangePasswordRoute() {
  return <AuthGate allowChange><ChangePasswordScreen /></AuthGate>;
}

const isRejection = (outcome: string): outcome is keyof typeof REJECTION_TEXT => outcome in REJECTION_TEXT;

function ChangePasswordScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, refreshCredentialOp } = useAuth();
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;
  const newRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [currentVisible, setCurrentVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const currentError = useFormError();
  const newError = useFormError();
  const formError = useFormError();
  const lock = useRef(false);
  const mounted = useRef(true);
  const leaving = useRef(false);
  // The address survives the session that carried it (an unknown outcome signs this device out).
  const emailRef = useRef('');
  if (user?.email) emailRef.current = user.email;
  const stillSaving = useStillSaving(submitting);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // A request on its way cannot be recalled: no header back, no swipe, and the hardware back is swallowed until the answer is in.
  useEffect(() => {
    if (!submitting) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, [submitting]);

  // A slow update may already have written its next marker; the context has to see it so the gate moves the app to Finishing.
  useEffect(() => {
    if (!stillSaving) return undefined;
    const timer = setInterval(() => { void refreshCredentialOp().catch(() => undefined); }, 2000);
    return () => clearInterval(timer);
  }, [stillSaving, refreshCredentialOp]);

  useEffect(() => { if (done) announce(t('change_done')); }, [done, t]);

  const toLogin = (notice: 'session_ended' | 'change_unknown') => {
    const email = notice === 'change_unknown' ? emailRef.current : '';
    leaving.current = true;
    router.replace({ pathname: '/(auth)/login', params: email ? { notice, email } : { notice } });
  };

  const onSubmit = async () => {
    if (lock.current) return;
    if (!current) { newError.setError(null); currentError.setError(t('change_current_required')); return; }
    const evaluation = evaluateNewPassword(next);
    if (!evaluation.meetsMinimum || evaluation.tooLong) { currentError.setError(null); newError.setError(newPasswordMessage(evaluation, t)); return; }
    lock.current = true;
    currentError.setError(null); newError.setError(null); formError.setError(null); setSubmitting(true);
    try {
      const outcome = await changePassword(current, next);
      // The poll may have published a marker the lib has cleared by now; the context is re-read before the screen reacts.
      await refreshCredentialOp().catch(() => undefined);
      if (!mounted.current) return;
      if (outcome === 'changed') { setCurrent(''); setNext(''); setDone(true); }
      else if (outcome === 'rejected_current') currentError.setError(t('change_current_incorrect'));
      else if (isRejection(outcome)) newError.setError(t(REJECTION_TEXT[outcome]));
      else if (outcome === 'not_sent') formError.setError(t('err_auth_connection'));
      else if (outcome === 'session_ended') toLogin('session_ended');
      else if (outcome === 'signed_out_unknown') toLogin('change_unknown');
      // reauth_required and stalled: the marker moves the gate to sign-in or to the Finishing view.
    } catch {
      // A marker write failed or a marker already exists; nothing was confirmed.
      if (mounted.current) { formError.setError(t('err_generic')); void refreshCredentialOp().catch(() => undefined); }
    } finally {
      lock.current = false;
      if (mounted.current) setSubmitting(false);
    }
  };

  // No session and no update on its way: nothing to change here. While one runs, its own result decides where this screen goes.
  if (!user && !submitting && !leaving.current) return <Redirect href="/(auth)/login" />;

  const options = <Stack.Screen options={{ title: t('settings_change_password'), headerBackVisible: !submitting, gestureEnabled: !submitting }} />;
  if (done) {
    return <SafeAreaView style={styles.safe} edges={['bottom']}>{options}
      <View style={styles.form}>
        <Text style={styles.message} accessibilityRole="alert" testID="change-done">{t('change_done')}</Text>
        <Button label={t('common_done')} onPress={() => router.replace('/(tabs)/settings')} testID="change-done-button" />
      </View>
    </SafeAreaView>;
  }
  return <SafeAreaView style={styles.safe} edges={['bottom']}>{options}
    <View ref={screenRef} style={{ flex: 1 }}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView style={{ marginBottom: overlap }} contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" testID="change-scroll">
        <Text style={styles.title} accessibilityRole="header">{t('settings_change_password')}</Text>
        <Input
          label={t('change_current_label')}
          value={current}
          onChangeText={value => { setCurrent(value); if (currentError.error) currentError.setError(null); if (formError.error) formError.setError(null); }}
          secureTextEntry={!currentVisible}
          autoComplete="current-password"
          textContentType="password"
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => newRef.current?.focus()}
          testID="change-current"
          error={currentError.error}
          announceKey={currentError.failures}
          trailing={<PasswordVisibilityToggle visible={currentVisible} onToggle={() => setCurrentVisible(v => !v)} testID="change-current-toggle" />}
        />
        <NewPasswordField
          ref={newRef}
          label={t('change_new_label')}
          value={next}
          onChangeText={value => { setNext(value); if (newError.error) newError.setError(null); if (formError.error) formError.setError(null); }}
          returnKeyType="go"
          onSubmitEditing={() => { void onSubmit(); }}
          testID="change-new"
          error={newError.error}
          announceKey={newError.failures}
        />
        <InlineError message={formError.error} testID="change-form-error" />
        <Button label={t('reset_submit')} onPress={onSubmit} loading={submitting} style={{ marginTop: spacing.md }} testID="change-submit" />
        <StillSavingHint visible={stillSaving} testID="change-still-saving" />
        <Button label={t('common_cancel')} variant="secondary" onPress={() => router.back()} disabled={submitting}
          style={{ marginTop: spacing.md }} testID="change-cancel" />
      </ScrollView>
    </KeyboardAvoidingView></View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  form: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: formLayout.paddingBottom, gap: formLayout.actionGap },
  title: { ...typography.title, color: colors.text, marginBottom: spacing.sm },
  message: { ...typography.body, color: colors.text },
});
