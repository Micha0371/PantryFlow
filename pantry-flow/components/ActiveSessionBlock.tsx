import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { InlineError } from '@/components/InlineError';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, typography } from '@/lib/theme';

interface Props {
  email: string;
  busy: boolean;
  error: string | null;
  onStay: () => void;
  onSignOut: () => void;
}

// A reset link opened while signed in (spec OD-A3): nothing is exchanged and the session is untouched. "Stay signed in" is the
// default and changes nothing; "Sign out" ends this device's session only. The current address is its own text (t() has no
// interpolation). The Change password pointer is text only (spec 3.3, OD-A3): it names the Settings route and navigates nowhere.
export function ActiveSessionBlock({ email, busy, error, onStay, onSignOut }: Readonly<Props>) {
  const { t } = useTranslation();
  return <View style={styles.container} testID="reset-active-session">
    <Text style={styles.message}>{t('reset_active_session')}</Text>
    <Text style={styles.email} testID="reset-active-email">{email}</Text>
    <Text style={styles.message} testID="reset-active-change-pointer">{t('reset_active_change_pointer')}</Text>
    <Button testID="reset-stay-signed-in" label={t('reset_stay_signed_in')} onPress={onStay} disabled={busy} />
    <Button testID="reset-sign-out" variant="secondary" label={t('auth_logout')} onPress={onSignOut} loading={busy} />
    <InlineError message={error} style={styles.error} testID="reset-active-error" />
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: formLayout.actionGap },
  message: { ...typography.body, color: colors.text },
  email: { ...typography.heading, color: colors.text },
  error: { ...typography.small, color: colors.danger },
});
