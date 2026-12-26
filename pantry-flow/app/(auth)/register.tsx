import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useRouter } from 'expo-router';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { PrivacyLink } from '@/components/PrivacyLink';
import { PasswordVisibilityToggle } from '@/components/PasswordVisibilityToggle';
import { NewPasswordField, newPasswordMessage } from '@/components/NewPasswordField';
import { useAuth } from '@/lib/auth';
import { signUpErrorKey } from '@/lib/auth-error';
import { isEmailShape } from '@/lib/email-shape';
import { evaluateNewPassword } from '@/lib/password-policy';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';

export default function RegisterScreen() {
  const { t } = useTranslation();
  const { signUp } = useAuth();
  const router = useRouter();
  // Edge-to-edge Android does not resize for the keyboard, so the ScrollView frame ends
  // above the keyboard by the measured overlap (Android's focus scroll then sees a field
  // behind the keyboard as hidden). iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const [confirmation, setConfirmation] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [repeatVisible, setRepeatVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { error, failures, setError } = useFormError();
  // The email's own message sits on the email field (review of #129), not on the password field.
  const emailForm = useFormError();
  // The mismatch message sits on the repeat field (KAN-329), so the password field keeps its status line.
  const repeatForm = useFormError();
  const submitLock = useRef(false);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const repeatRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const registerDisabled = !name.trim() || !email.trim() || !password || !repeat;

  const onSubmit = async () => {
    if (submitLock.current) return;
    // A malformed email would come back from Auth as a plain validation_failed (assessment M-01): say so here.
    const address = email.trim();
    if (!isEmailShape(address)) {
      setError(null);
      repeatForm.setError(null);
      emailForm.setError(t('err_email_invalid'));
      return;
    }
    emailForm.setError(null);
    // Section 2.6: a refused submit shows the status line's text as the error and sends nothing. The
    // password itself is sent exactly as typed (no trimming, truncation or normalization).
    const evaluation = evaluateNewPassword(password);
    if (!evaluation.meetsMinimum || evaluation.tooLong) {
      repeatForm.setError(null);
      setError(newPasswordMessage(evaluation, t));
      return;
    }
    // Compared exactly as typed, like the password that is sent.
    if (repeat !== password) {
      setError(null);
      repeatForm.setError(t('auth_password_mismatch'));
      return;
    }
    repeatForm.setError(null);
    submitLock.current = true;
    setError(null);
    setSubmitting(true);
    try {
      const outcome = await signUp(name.trim(), address, password);
      if (outcome === 'signed_in') router.replace('/(tabs)');
      else setConfirmation(true);
    } catch (cause) {
      const key = signUpErrorKey(cause, password);
      if (key === 'err_email_invalid') emailForm.setError(t(key));
      else setError(t(key));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

  if (confirmation) return <SafeAreaView style={styles.safe}>
    <View style={styles.confirmContainer}>
      <Text style={styles.confirmTitle} accessibilityRole="header">{t('auth_check_email_title')}</Text>
      <Text style={styles.message}>{t('auth_check_email_message')}</Text>
      <Button testID="register-resend-confirmation" label={t('auth_resend_confirmation')} onPress={() => router.replace({ pathname: '/(auth)/confirm-email', params: { email: email.trim() } })} />
      <Button variant="secondary" label={t('auth_go_to_login')} onPress={() => router.replace('/(auth)/login')} />
    </View>
  </SafeAreaView>;

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View ref={screenRef} style={{ flex: 1 }}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          style={{ marginBottom: overlap }}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <BrandHeader />
          <Text style={styles.title} accessibilityRole="header">{t('auth_register_title')}</Text>

          <Input
            label={t('auth_name')}
            placeholder={t('auth_name_placeholder')}
            value={name}
            onChangeText={setName}
            maxLength={100}
            autoCapitalize="words"
            hint={t('auth_name_hint')}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => emailRef.current?.focus()}
            testID="register-name"
          />
          <Input
            ref={emailRef}
            label={t('auth_email')}
            placeholder={t('auth_email_placeholder')}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            // Typing again clears the email's message, like the password field's.
            onChangeText={value => { setEmail(value); if (emailForm.error) emailForm.setError(null); }}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
            testID="register-email"
            error={emailForm.error}
            announceKey={emailForm.failures}
          />
          <NewPasswordField
            ref={passwordRef}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => repeatRef.current?.focus()}
            label={t('auth_password')}
            value={password}
            // Typing again clears a shown error, so the live status line returns (owner decision 2026-11-28).
            onChangeText={value => { setPassword(value); if (error) setError(null); if (repeatForm.error) repeatForm.setError(null); }}
            testID="register-password"
            error={error}
            announceKey={failures}
          />
          <View style={!password || error ? styles.repeatAfterPolicy : null}>
            <Input
              ref={repeatRef}
              label={t('auth_password_repeat')}
              value={repeat}
              onChangeText={value => { setRepeat(value); if (repeatForm.error) repeatForm.setError(null); }}
              secureTextEntry={!repeatVisible}
              autoComplete="new-password"
              textContentType="newPassword"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="go"
              onSubmitEditing={() => { if (!registerDisabled) void onSubmit(); }}
              testID="register-repeat"
              error={repeatForm.error}
              announceKey={repeatForm.failures}
              trailing={<PasswordVisibilityToggle visible={repeatVisible} onToggle={() => setRepeatVisible(v => !v)} testID="register-repeat-toggle" />}
            />
          </View>

          <Button
            label={t('auth_register_button')}
            onPress={onSubmit}
            loading={submitting}
            // A short password can be submitted: the message then says what the policy needs (section 2.6).
            disabled={registerDisabled}
            accessibilityHint={registerDisabled ? t('auth_register_hint') : undefined}
            style={{ marginTop: spacing.md }}
            testID="register-submit"
          />
          {registerDisabled ? (
            // Read with the button (its accessibilityHint), so this copy is hidden from TalkBack.
            <Text
              style={styles.hint}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              testID="register-hint"
            >
              {t('auth_register_hint')}
            </Text>
          ) : null}

          <PrivacyLink testID="register-privacy-policy" errorTestID="register-privacy-error" />

          <View style={styles.switchRow}>
            <Text style={styles.switchText}>{t('auth_have_account')} </Text>
            <Link href="/(auth)/login" asChild>
              <Pressable testID="go-login" accessibilityRole="link" style={styles.switchTarget}>
                <Text style={styles.switchLink}>{t('auth_go_to_login')}</Text>
              </Pressable>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: formLayout.paddingBottom,
  },
  title: {
    ...typography.title,
    color: colors.text,
    marginBottom: spacing.xl,
  },
  // NewPasswordField ends in its status line, which brings this margin, or (empty or refused) in the policy line, which has none.
  repeatAfterPolicy: { marginTop: spacing.md },
  // The "Check your email" view matches confirm-email.tsx: the gap spaces the stack.
  confirmContainer: {
    paddingHorizontal: formLayout.paddingHorizontal,
    paddingTop: formLayout.paddingTop,
    paddingBottom: formLayout.paddingBottom,
    gap: formLayout.actionGap,
  },
  confirmTitle: { ...typography.title, color: colors.text },
  message: { ...typography.body, color: colors.textMuted },
  switchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  hint: { ...typography.small, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'center' },
  switchText: { ...typography.body, color: colors.textMuted },
  // Prompt and link wrap onto two lines at large font sizes; the link keeps a 48 dp target.
  switchTarget: { minHeight: 48, justifyContent: 'center' },
  switchLink: { ...typography.body, color: colors.primaryDark, fontWeight: '600' },
});
