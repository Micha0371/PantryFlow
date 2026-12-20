import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

type ViewRef = React.ComponentRef<typeof View>;

// KAN-195: the Filters button and the active-category chip, shared by the pantry and the shopping list so both tabs
// look and act the same. The row that holds them is the screen's own (it also holds screen-specific chips).

interface ButtonProps {
  // How many filters are set; the badge shows only above zero.
  count: number;
  onPress: () => void;
  testIDPrefix: string;
  ref?: React.Ref<ViewRef>;
}

export function FilterButton({ count, onPress, testIDPrefix, ref }: Readonly<ButtonProps>) {
  const { t } = useTranslation();
  return (
    <Pressable
      ref={ref}
      testID={`${testIDPrefix}-open`}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count > 0 ? t('filter_open_a11y').replace('{count}', String(count)) : t('filter_open')}
      style={[filterChipStyles.chip, filterChipStyles.chipIdle, filterChipStyles.chipRow]}
    >
      <Ionicons name="options-outline" size={18} color={colors.text} />
      <Text style={[filterChipStyles.chipText, filterChipStyles.chipTextIdle]}>{t('filter_open')}</Text>
      {count > 0 ? (
        <View style={filterChipStyles.badge} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={filterChipStyles.badgeText} testID={`${testIDPrefix}-open-count`} importantForAccessibility="no-hide-descendants">{count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

interface ChipProps {
  label: string;
  onRemove: () => void;
  testID: string;
}

export function ActiveFilterChip({ label, onRemove, testID }: Readonly<ChipProps>) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID={testID}
      onPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={t('filter_remove_a11y').replace('{name}', label)}
      style={[filterChipStyles.chip, filterChipStyles.chipSelected, filterChipStyles.chipRow]}
    >
      <Text style={[filterChipStyles.chipText, filterChipStyles.chipTextSelected]}>{label}</Text>
      <Ionicons name="close" size={18} color={colors.primaryOn} />
    </Pressable>
  );
}

// KAN-153 (D-G-4) chip styling; the row wraps (no sideways scrolling), so at font 2.0 a chip drops to the next line.
export const filterRowStyle = {
  flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm, paddingVertical: spacing.xs, paddingHorizontal: spacing.lg,
} as const;

// Exported so the pantry's own Low-or-out chip looks the same.
export const filterChipStyles = StyleSheet.create({
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.pill, borderWidth: 1 },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  chipIdle: { backgroundColor: colors.surface, borderColor: colors.border },
  chipSelected: { backgroundColor: colors.primaryDark, borderColor: colors.primaryDark },
  chipText: { ...typography.label },
  chipTextIdle: { color: colors.text },
  chipTextSelected: { color: colors.primaryOn, fontWeight: '600' },
  badge: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, paddingVertical: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryDark },
  badgeText: { ...typography.small, color: colors.primaryOn, fontWeight: '600' },
});
