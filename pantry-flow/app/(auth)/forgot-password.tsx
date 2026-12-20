import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useLocalSearchParams } from 'expo-router';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { StillSavingHint } from '@/components/StillSavingHint';
import { announce, announceError } from '@/lib/accessibility';
import { isEmailShape } from '@/lib/email-shape';
import { useTranslation } from '@/lib/i18n';
import { RESET_RESEND_COOLDOWN_MS, requestPasswordReset, resetCooldownUntil, type ResetRequestResult } from '@/lib/password-recovery';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';
import { useStillSaving } from '@/hooks/useStillSaving';

// Request a password reset email (package H1, spec 3.3 NeutralSent). The message is the same for known and unknown addresses.
export default function ForgotPasswordScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ email?: string | string[] }>();
  const prefill = Array.isArray(params.email) ? params.email[0] : params.email;
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const [email, setEmail] = useState(prefill ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  // When the resend cooldown ends (ms since epoch), and the clock the countdown reads. Stored on the device (KAN-196); the server limits requests too.
  const [until, setUntil] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const { error, failures, setError } = useFormError();
  const failure = useFormError();
  const submitLock = useRef(false);
  const mounted = useRef(true);
  const stillSaving = useStillSaving(submitting);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // A cooldown stored by an earlier visit or before a restart still holds (KAN-196): leaving the screen must not reopen it.
  const showStoredCooldown = async () => {
    let stored: number | null = null;
    try { stored = await resetCooldownUntil(); } catch { /* no stored cooldown is shown; the server still limits requests */ }
    if (stored !== null && mounted.current) { setNow(Date.now()); setUntil(stored); }
    return stored;
  };
  useEffect(() => { void showStoredCooldown(); }, []);
  useEffect(() => {
    if (until === null) return undefined;
    const timer = setInterval(() => {
      const next = Date.now();
      setNow(next);
      if (next >= until) { setUntil(null); clearInterval(timer); }
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);

  const seconds = until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
  const waiting = until !== null && seconds > 0;
  const disabled = !email.trim() || waiting;

  const onSubmit = async () => {
    if (submitLock.current || waiting) return;
    const address = email.trim();
    if (!isEmailShape(address)) { setError(t('err_email_invalid')); return; }
    submitLock.current = true;
    setError(null); failure.setError(null); setSent(false);
    setSubmitting(true);
    let result: ResetRequestResult;
    try { result = await requestPasswordReset(address); } catch { result = 'failed'; }
    submitLock.current = false;
    if (!mounted.current) return;
    setSubmitting(false);
    if (result === 'sent') {
      const start = Date.now();
      setSent(true); setNow(start); setUntil(start + RESET_RESEND_COOLDOWN_MS);
      announce(t('reset_sent'));
    } else if (result === 'cooldown') {
      // Nothing was sent; a screen reader hears the wait line, the only visible change.
      const stored = await showStoredCooldown();
      const left = stored === null ? 0 : Math.ceil((stored - Date.now()) / 1000);
      if (!mounted.current) return;
      if (left > 0) announce(t('reset_resend_wait').replace('{seconds}', String(left)));
      // The cooldown ended between the check and this read (branch review N2): nothing was sent, so say so; the button is free again.
      else failure.setError(t('reset_request_failed'));
    } else {
      failure.setError(t('reset_request_failed'));
    }
  };

  useEffect(() => { if (failure.error) announceError(failure.error); }, [failure.error, failure.failures]);

  return <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
    <View ref={screenRef} style={{ flex: 1 }}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView style={{ marginBottom: overlap }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <BrandHeader />
        <Text style={styles.title} accessibilityRole="header">{t('reset_request_title')}</Text>
        <Text style={styles.hint}>{t('reset_request_hint')}</Text>
        <Input
          label={t('auth_email')}
          placeholder={t('auth_email_placeholder')}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={value => { setEmail(value); if (error) setError(null); }}
          returnKeyType="go"
          onSubmitEditing={() => { if (!disabled) void onSubmit(); }}
          testID="forgot-email"
          error={error}
          announceKey={failures}
        />
        <Button
          label={t('reset_request_submit')}
          onPress={onSubmit}
          loading={submitting}
          disabled={disabled}
          accessibilityHint={waiting ? t('reset_resend_wait').replace('{seconds}', String(seconds)) : undefined}
          style={{ marginTop: spacing.md }}
          testID="forgot-submit"
        />
        <StillSavingHint visible={stillSaving} testID="forgot-still-saving" />
        {failure.error ? <Text style={styles.failure} accessibilityRole="alert" testID="forgot-failed">{failure.error}</Text> : null}
        {sent ? <Text style={styles.sent} testID="forgot-sent">{t('reset_sent')}</Text> : null}
        {waiting ? <Text style={styles.wait} testID="forgot-wait">{t('reset_resend_wait').replace('{seconds}', String(seconds))}</Text> : null}
        <View style={styles.switchRow}>
          <Link href="/(auth)/login" asChild>
            <Pressable testID="forgot-back-to-login" accessibilityRole="link" style={styles.target}>
              <Text style={styles.link}>{t('auth_go_to_login')}</Text>
            </Pressable>
          </Link>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: formLayout.paddingBottom },
  title: { ...typography.title, color: colors.text, marginBottom: spacing.md },
  hint: { ...typography.body, color: colors.textMuted, marginBottom: spacing.xl },
  failure: { ...typography.body, color: colors.danger, marginTop: spacing.md },
  sent: { ...typography.body, color: colors.text, marginTop: spacing.md },
  wait: { ...typography.small, color: colors.textMuted, marginTop: spacing.sm },
  switchRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginTop: spacing.xl },
  target: { minHeight: 48, justifyContent: 'center' },
  link: { ...typography.body, color: colors.primaryDark, fontWeight: '600' },
});
