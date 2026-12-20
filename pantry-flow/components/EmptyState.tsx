import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from './Button';
import { colors, spacing, typography } from '@/lib/theme';

interface Props {
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  onCtaPress?: () => void;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
}

export function EmptyState({ title, subtitle, ctaLabel, onCtaPress, secondaryLabel, onSecondaryPress }: Props) {
  return (
    <View style={styles.wrap} testID="empty-state">
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      {ctaLabel && onCtaPress ? (
        <Button label={ctaLabel} onPress={onCtaPress} style={styles.cta} testID="empty-state-cta" />
      ) : null}
      {secondaryLabel && onSecondaryPress ? (
        <Button
          variant="secondary"
          label={secondaryLabel}
          onPress={onSecondaryPress}
          style={styles.secondary}
          testID="empty-state-secondary"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  title: {
    ...typography.heading,
    color: colors.text,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  subtitle: {
    ...typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    marginBottom: spacing.xl,
  },
  cta: { minWidth: 180 },
  secondary: { minWidth: 180, marginTop: spacing.md },
});
