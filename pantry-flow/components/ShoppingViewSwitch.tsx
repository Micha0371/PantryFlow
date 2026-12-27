import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import type { ShoppingView } from '@/lib/shopping-view';

interface Props {
  value: ShoppingView;
  onChange: (next: ShoppingView) => void;
  // Shares a row with the Filters button: takes the width left of it instead of a row of its own.
  compact?: boolean;
}

const OPTIONS: { key: ShoppingView; label: 'shopping_view_list' | 'shopping_view_tiles' }[] = [
  { key: 'list', label: 'shopping_view_list' },
  { key: 'tiles', label: 'shopping_view_tiles' },
];

// KAN-319: the List / Tiles switch, beside the Filters button or in its own full-width row. Segments grow with the font scale.
export function ShoppingViewSwitch({ value, onChange, compact = false }: Props) {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('shopping_view_label')}
      style={[styles.row, compact && styles.rowCompact]}
      testID="shopping-view-switch"
    >
      {OPTIONS.map(({ key, label }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            style={({ pressed }) => [
              styles.segment,
              compact && styles.segmentCompact,
              selected ? styles.segmentSelected : styles.segmentIdle,
              pressed && !selected && styles.pressed,
            ]}
            testID={`shopping-view-${key}`}
          >
            <Text style={[styles.text, selected ? styles.textSelected : styles.textIdle]}>{t(label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignSelf: 'stretch', gap: spacing.sm, marginBottom: spacing.sm },
  // In the Filters row the segments measure by their label, so the row wraps the switch before a label gets squeezed.
  rowCompact: { flexGrow: 1, flexShrink: 1, alignSelf: 'auto', marginBottom: 0, marginLeft: spacing.sm },
  segmentCompact: { flexBasis: 'auto', flexGrow: 1 },
  segment: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  segmentIdle: { backgroundColor: colors.surface, borderColor: colors.fieldBorder },
  segmentSelected: { backgroundColor: colors.primaryDark, borderColor: colors.primaryDark },
  pressed: { backgroundColor: colors.bg },
  text: { ...typography.label, textAlign: 'center' },
  textIdle: { color: colors.text },
  textSelected: { color: colors.primaryOn, fontWeight: '600' },
});
