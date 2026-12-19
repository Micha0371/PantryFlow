import React, { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useAuth } from '@/lib/auth';
import { gateTarget } from '@/lib/credential-gate';
import { useErrorAnnouncement } from '@/hooks/useErrorAnnouncement';
import { useTranslation } from '@/lib/i18n';
import { colors, spacing } from '@/lib/theme';
import { Button } from './Button';

// Used by every route, including direct links to root-level item modals.
// While a credential marker exists or the session is a recovery session (package H1), nothing behind the gate renders: the app goes
// to the reset route, or to sign-in for a marker that waits for the user (`allowReauth` is the sign-in layout itself).
// `allowChange` is for the change-password screen; its own update in `dispatching` keeps it there.
// While an account deletion is being checked, reconciled or unresolved (package I-b, spec 5.2), nothing behind the gate renders either:
// the household views would show an account that may already be gone. `allowDeletion` is for the deletion screens themselves, which
// must stay reachable to offer "Check again". The deleted state needs no block once its session is gone (`requireSession` redirects);
// a session that is still live in that state (the local sign-out has not finished) is blocked like any unresolved deletion.
export function AuthGate({ children, requireSession = false, allowReauth = false, allowDeletion = false, allowChange = false }: { children: ReactNode; requireSession?: boolean; allowReauth?: boolean; allowDeletion?: boolean; allowChange?: boolean }) {
  const { loading, error, session, retrySession, credentialOp, recoverySession, deletionGate } = useAuth();
  const { t } = useTranslation();
  // AuthGate wraps whole layouts, so its error is announced without a screen focus (KAN-39).
  useErrorAnnouncement(!loading && error ? t(error) : null);
  if (loading) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  const target = gateTarget(credentialOp, recoverySession, { allowChange });
  if (target === 'reset') return <Redirect href="/auth/reset" />;
  if (target === 'login' && !allowReauth) return <Redirect href="/(auth)/login" />;
  const deletionBlocked = !!deletionGate && deletionGate !== 'clear' && !(deletionGate === 'deleted' && !session) && !allowDeletion;
  // An Unknown or Reconciling deletion has its own screen ("Check again", the support contact); the other routes lead there. A gate that
  // is only 'checking' waits for the marker read.
  if (deletionBlocked && (deletionGate === 'unknown' || deletionGate === 'reconciling')) return <Redirect href="/delete-account" />;
  if (deletionBlocked) return <View style={styles.center}><ActivityIndicator color={colors.primary} /></View>;
  if (error) return <View style={styles.center}>
    <Text accessibilityRole="alert">{t(error)}</Text>
    <Button label={t('common_retry')} onPress={() => { void retrySession(); }} />
  </View>;
  if (requireSession && !session) return <Redirect href="/(auth)/login" />;
  return <>{children}</>;
}
const styles = StyleSheet.create({ center: {
  flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl,
  gap: spacing.md, backgroundColor: colors.bg,
} });
