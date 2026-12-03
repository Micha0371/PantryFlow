import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { announce } from '@/lib/accessibility';
import { useTranslation } from '@/lib/i18n';
import { takeReauthDone } from '@/lib/reauth-notice';
import { colors, spacing, typography } from '@/lib/theme';

// Shown once on the pantry list after a re-authentication finished the sign-out of the other devices (spec V7-3).
export function ReauthDoneNotice() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (takeReauthDone()) { setShow(true); announce(t('reauth_done')); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show) return null;
  return <Text style={styles.notice} testID="pantry-reauth-done">{t('reauth_done')}</Text>;
}

const styles = StyleSheet.create({
  notice: { ...typography.body, color: colors.text, backgroundColor: colors.surface, padding: spacing.md, marginHorizontal: spacing.md, marginTop: spacing.sm },
});
