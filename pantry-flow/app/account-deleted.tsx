import React, { useEffect, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Stack, useRouter } from 'expo-router';
import { BrandHeader } from '@/components/BrandHeader';
import { Button } from '@/components/Button';
import { announce } from '@/lib/accessibility';
import { useAuth } from '@/lib/auth';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, spacing, typography } from '@/lib/theme';

// The signed-out screen after an in-app account deletion (package I-b, spec 5.2 CleanedUp). It needs no session, so it is not behind
// the AuthGate; the deletion service keeps its cleaned-up state until this screen has been seen.
export default function AccountDeletedScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { deletion, user } = useAuth();
  useSyncExternalStore(deletion.subscribe, () => deletion.snapshot().version);
  const { phase } = deletion.snapshot();
  // Only a finished deletion shows this screen; a deep link must not tell a signed-in user that the account is gone.
  const finished = phase === 'deleted' || phase === 'cleaned_up';
  useEffect(() => { if (finished) announce(t('deletion_done_title')); }, [t, finished]);
  const onContinue = () => {
    deletion.acknowledge();
    router.replace('/(auth)/login');
  };
  if (!finished) return <Redirect href={user ? '/(tabs)/settings' : '/(auth)/login'} />;
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <ScrollView contentContainerStyle={styles.container}>
        <BrandHeader />
        <Text style={styles.title} accessibilityRole="header">{t('deletion_done_title')}</Text>
        <Text style={styles.body}>{t('deletion_done_body')}</Text>
        <Button label={t('deletion_done_continue')} onPress={onContinue} testID="account-deleted-continue" />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, padding: spacing.xl, gap: spacing.md, paddingBottom: formLayout.paddingBottom },
  title: { ...typography.title, color: colors.text },
  body: { ...typography.body, color: colors.text },
});
