import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import { statusKey } from '@/lib/constants';

export function StatusBadge({ status, outlined = false }: { status: string; outlined?: boolean }) {
  const { t } = useTranslation();
  const key = statusKey(status);
  const fg = colors.status[key];
  const textColor = colors.statusText[key];
  const bg = colors.statusBg[key];

  return (
    <View style={[styles.badge, { backgroundColor: bg }, outlined && { borderWidth: 1, borderColor: fg }]}>
      <View style={[styles.dot, { backgroundColor: fg }]} />
      <Text style={[styles.text, { color: textColor }]}>{t(`status_${key}`)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  text: { ...typography.small, fontWeight: '600' },
});
