import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth';
import { confirmEmail, confirmationCode } from '@/lib/email-confirmation';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, typography } from '@/lib/theme';

const TITLE = {
  working: 'auth_confirming',
  already: 'auth_already_signed_in',
  invalid: 'auth_confirmation_invalid',
} as const;

export default function ConfirmationCallback() {
  const params = useLocalSearchParams();
  const code = confirmationCode(params);
  const { loading, user } = useAuth();
  const { t } = useTranslation();
  const router = useRouter();
  const [phase, setPhase] = useState<'working' | 'invalid' | 'already'>('working');
  const mounted = useRef(false);
  const attempted = useRef<string | null | undefined>(undefined);
  const generation = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (loading || attempted.current === code) return;
    attempted.current = code;
    const request = ++generation.current;
    if (user) { setPhase('already'); return; }
    if (!code) { setPhase('invalid'); return; }
    setPhase('working');
    void confirmEmail({ code }).then(() => {
      if (mounted.current && request === generation.current) router.replace('/(tabs)');
    }).catch(() => {
      if (mounted.current && request === generation.current) setPhase('invalid');
    });
  }, [code, loading, user, router]);

  return <SafeAreaView style={styles.safe}>
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header" accessibilityLiveRegion="polite">{t(TITLE[phase])}</Text>
      {phase === 'working' ? <ActivityIndicator testID="confirmation-progress" color={colors.primary} style={styles.spinner} /> : <>
        {phase === 'invalid' && <Text style={styles.message}>{t('auth_confirmation_recovery')}</Text>}
        <Button testID="confirmation-recover" label={t(phase === 'already' ? 'nav_pantry' : 'auth_resend_confirmation')}
          onPress={() => router.replace(phase === 'already' ? '/(tabs)' : '/(auth)/confirm-email')} />
        <Button testID="confirmation-login" variant="secondary" label={t('auth_go_to_login')} onPress={() => router.replace('/(auth)/login')} />
      </>}
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: {
    paddingHorizontal: formLayout.paddingHorizontal,
    paddingTop: formLayout.paddingTop,
    paddingBottom: formLayout.paddingBottom,
    gap: formLayout.actionGap,
  },
  title: { ...typography.title, color: colors.text },
  // KAN-120 (L4): centred like the spinners on the other screens.
  spinner: { alignSelf: 'center' },
  message: { ...typography.body, color: colors.textMuted },
});
