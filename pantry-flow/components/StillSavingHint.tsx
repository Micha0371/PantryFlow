import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { announce } from '@/lib/accessibility';

type Props = {
  visible: boolean;
  testID: string;
  // Form screens place the hint above the footer, which needs the screen's side gutter.
  inset?: boolean;
};

// "Still saving…" after a slow write (KAN-171). It claims nothing about the outcome. TalkBack gets it
// once, through announce() when it appears; the Text is not a live region, so it is not spoken twice.
export function StillSavingHint({ visible, testID, inset }: Readonly<Props>) {
  const { t } = useTranslation();
  const message = t('still_saving_hint');
  // Once per appearance: a language change while it is shown does not repeat it.
  const shown = useRef(false);
  useEffect(() => {
    if (visible && !shown.current) announce(message);
    shown.current = visible;
  }, [visible, message]);
  if (!visible) return null;
  return <Text style={[styles.hint, inset && styles.inset]} testID={testID}>{message}</Text>;
}

const styles = StyleSheet.create({
  hint: { ...typography.small, color: colors.textMuted, marginTop: spacing.xs },
  inset: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, backgroundColor: colors.bg },
});
