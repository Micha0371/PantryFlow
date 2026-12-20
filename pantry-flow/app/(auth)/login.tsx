import React, { useEffect, useRef, useState } from 'react';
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
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { PrivacyLink } from '@/components/PrivacyLink';
import { PasswordVisibilityToggle } from '@/components/PasswordVisibilityToggle';
import { announce } from '@/lib/accessibility';
import { useAuth } from '@/lib/auth';
import { signInErrorKey } from '@/lib/auth-error';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n/en';
import { armReauthDone, disarmReauthDone } from '@/lib/reauth-notice';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';

// What the screen says before the form (package H1): the credential marker wins, then the outcome the reset screen sent along.
const NOTICE_BY_PARAM: Record<string, TranslationKey> = {
  changed: 'reset_done_changed', unknown: 'reset_done_unknown', request_new: 'reset_request_new', signed_out_local: 'signout_local_only',
  change_unknown: 'change_done_unknown', session_ended: 'change_session_ended',
};

export default function LoginScreen() {
  const { t } = useTranslation();
  const { signIn, credentialOp } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ notice?: string | string[]; email?: string | string[] }>();
  const emailParam = Array.isArray(params.email) ? params.email[0] : params.email;
  const noticeParam = Array.isArray(params.notice) ? params.notice[0] : params.notice;
  const reauth = credentialOp?.phase === 'reauth_required';
  const noticeKey: TranslationKey | null = reauth ? 'reauth_required' : (noticeParam && NOTICE_BY_PARAM[noticeParam]) || null;
  const notice = noticeKey ? t(noticeKey) : null;
  useEffect(() => { if (notice) announce(notice); }, [notice]);
  // Edge-to-edge Android does not resize for the keyboard, so the ScrollView frame ends
  // above the keyboard by the measured overlap (Android's focus scroll then sees a field
  // behind the keyboard as hidden). iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof View>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const [email, setEmail] = useState(emailParam ?? '');
  const [password, setPassword] = useState('');
  // KAN-182: the eye shows the typed password; it never changes the value.
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const { error, failures, setError } = useFormError();

  const signInDisabled = !email || !password;
  // KAN-300: one lock for Enter and the button, so a second Enter while a sign-in runs sends nothing.
  const submitLock = useRef(false);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // The marker's address is offered once, while the field is still empty. A marker with no address (unreadable) offers none.
  const markerEmail = reauth ? credentialOp?.email : '';
  useEffect(() => { if (markerEmail) setEmail(current => current || markerEmail); }, [markerEmail]);
  // The address route parameter (KAN-207) fills the field at mount (initial state) and, if it arrives later, only while the field is empty.
  useEffect(() => { if (emailParam) setEmail(current => current || emailParam); }, [emailParam]);

  const onSubmit = async () => {
    if (submitLock.current) return;
    submitLock.current = true;
    setError(null);
    setSubmitting(true);
    // A sign-in that completes a re-authentication ends with "other devices are signed out" on the pantry list. An unreadable
    // marker (no account) never claims it (ruling H1-6).
    if (reauth && credentialOp?.user_id) armReauthDone();
    try {
      await signIn(email.trim(), password);
      // A lost replacement session or an unfinished cleanup keeps the marker: the gate sends the app back to sign-in or to the reset screen.
      router.replace('/(tabs)');
    } catch (cause) {
      disarmReauthDone();
      setError(t(signInErrorKey(cause)));
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  };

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
          <Text style={styles.title} accessibilityRole="header">{t('auth_login_title')}</Text>
          {notice ? <Text style={styles.notice} testID="login-notice">{notice}</Text> : null}

          <Input
            label={t('auth_email')}
            placeholder={t('auth_email_placeholder')}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
            testID="login-email"
          />
          <Input
            ref={passwordRef}
            label={t('auth_password')}
            // KAN-82: no minimum here; accounts from before the 15-character policy still sign in.
            secureTextEntry={!passwordVisible}
            autoComplete="current-password"
            textContentType="password"
            autoCorrect={false}
            autoCapitalize="none"
            value={password}
            onChangeText={setPassword}
            returnKeyType="go"
            onSubmitEditing={() => { if (!signInDisabled) void onSubmit(); }}
            testID="login-password"
            error={error}
            announceKey={failures}
            trailing={<PasswordVisibilityToggle visible={passwordVisible} onToggle={() => setPasswordVisible(v => !v)} testID="login-password-toggle" />}
          />
          <Pressable
            testID="login-forgot-password"
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/(auth)/forgot-password', params: email.trim() ? { email: email.trim() } : {} })}
            style={styles.forgotTarget}
          >
            <Text style={styles.switchLink}>{t('auth_forgot_password')}</Text>
          </Pressable>

          <Button
            label={t('auth_login_button')}
            onPress={onSubmit}
            loading={submitting}
            disabled={signInDisabled}
            accessibilityHint={signInDisabled ? t('auth_login_hint') : undefined}
            style={{ marginTop: spacing.md }}
            testID="login-submit"
          />
          {signInDisabled ? (
            // Read with the button (its accessibilityHint), so this copy is hidden from TalkBack.
            <Text
              style={styles.hint}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
              testID="login-hint"
            >
              {t('auth_login_hint')}
            </Text>
          ) : null}

          <View style={styles.switchRow}>
            <Text style={styles.switchText}>{t('auth_no_account')} </Text>
            <Link href="/(auth)/register" asChild>
              <Pressable testID="go-register" accessibilityRole="link" style={styles.switchTarget}>
                <Text style={styles.switchLink}>{t('auth_go_to_register')}</Text>
              </Pressable>
            </Link>
          </View>
          <View style={styles.resendRow} testID="login-resend-row">
            <Text style={styles.switchText}>{t('auth_resend_prompt')} </Text>
            <Link href="/(auth)/confirm-email" asChild>
              <Pressable testID="login-resend-confirmation" accessibilityRole="link" style={styles.resendTarget}>
                <Text style={styles.switchLink}>{t('auth_resend_confirmation')}</Text>
              </Pressable>
            </Link>
          </View>
          <PrivacyLink testID="login-privacy-policy" errorTestID="login-privacy-error" />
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
  notice: { ...typography.body, color: colors.text, marginBottom: spacing.lg },
  forgotTarget: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  switchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  switchText: { ...typography.body, color: colors.textMuted },
  // Prompt and link wrap onto two lines at large font sizes; the link keeps a 48 dp target.
  switchTarget: { minHeight: 48, justifyContent: 'center' },
  switchLink: { ...typography.body, color: colors.primaryDark, fontWeight: '600' },
  hint: { ...typography.small, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'center' },
  // Prompt and link wrap onto two lines at large font sizes; the link keeps a 48 dp target.
  resendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginTop: spacing.md },
  resendTarget: { minHeight: 48, justifyContent: 'center' },
});
