import React, { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link, useRouter } from 'expo-router';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { Input } from '@/components/Input';
import { useAuth } from '@/lib/auth';
import { signInErrorKey } from '@/lib/auth-error';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, spacing, typography } from '@/lib/theme';
import { useFormError } from '@/hooks/useFormError';
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap';

export default function LoginScreen() {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const router = useRouter();
  // Edge-to-edge Android does not resize for the keyboard, so the ScrollView pads
  // by the measured overlap. iOS keeps KeyboardAvoidingView padding and needs none.
  const screenRef = useRef<React.ComponentRef<typeof SafeAreaView>>(null);
  const keyboardOverlap = useKeyboardOverlap(screenRef);
  const overlap = Platform.OS === 'android' ? keyboardOverlap : 0;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { error, failures, setError } = useFormError();

  const signInDisabled = !email || !password;

  const onSubmit = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
      router.replace('/(tabs)');
    } catch (cause) {
      setError(t(signInErrorKey(cause)));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView ref={screenRef} style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={[styles.container, { paddingBottom: formLayout.paddingBottom + overlap }]}
          keyboardShouldPersistTaps="handled"
        >
          <BrandHeader />
          <Text style={styles.title}>{t('auth_login_title')}</Text>

          <Input
            label={t('auth_email')}
            placeholder={t('auth_email_placeholder')}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            testID="login-email"
          />
          <Input
            label={t('auth_password')}
            // KAN-82: no minimum here; accounts from before the 15-character policy still sign in.
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            autoCorrect={false}
            autoCapitalize="none"
            value={password}
            onChangeText={setPassword}
            testID="login-password"
            error={error}
            announceKey={failures}
          />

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
              <Pressable testID="go-register">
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
        </ScrollView>
      </KeyboardAvoidingView>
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
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.xl,
  },
  switchText: { ...typography.body, color: colors.textMuted },
  switchLink: { ...typography.body, color: colors.primary, fontWeight: '600' },
  hint: { ...typography.small, color: colors.textMuted, marginTop: spacing.sm, textAlign: 'center' },
  // Prompt and link wrap onto two lines at large font sizes; the link keeps a 48 dp target.
  resendRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', marginTop: spacing.md },
  resendTarget: { minHeight: 48, justifyContent: 'center' },
});
