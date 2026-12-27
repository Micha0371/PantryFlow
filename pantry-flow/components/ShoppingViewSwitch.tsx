import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import type { ShoppingView } from '@/lib/shopping-view';

interface Props {
  value: ShoppingView;
  onChange: (next: ShoppingView) => void;
  // Shares the Filters row: as wide as its labels, and wraps to the next line as a whole when the row is full.
  compact?: boolean;
}

const OPTIONS: { key: ShoppingView; label: 'shopping_view_list' | 'shopping_view_tiles' }[] = [
  { key: 'list', label: 'shopping_view_list' },
  { key: 'tiles', label: 'shopping_view_tiles' },
];

// KAN-319: the List / Tiles switch, one joined control (unlike the separate filter chips), beside the Filters button
// or in its own full-width row. Segments grow with the font scale.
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
              compact ? styles.segmentCompact : styles.segmentFill,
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
  // One outline around both segments; overflow clips the selected fill to it.
  row: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    overflow: 'hidden',
    marginBottom: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.fieldBorder,
    backgroundColor: colors.surface,
  },
  // Never shrinks: the Filters row wraps the whole switch before a label can break.
  rowCompact: { flexGrow: 0, flexShrink: 0, alignSelf: 'auto', marginBottom: 0, marginLeft: 'auto' },
  // No `flex` here: `flex: 1` gives a zero basis on native, so the label would not set the width.
  segmentCompact: { flexGrow: 0, flexShrink: 0 },
  segmentFill: { flex: 1 },
  segment: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  segmentIdle: { backgroundColor: colors.surface },
  segmentSelected: { backgroundColor: colors.primaryDark },
  pressed: { backgroundColor: colors.bg },
  text: { ...typography.label, textAlign: 'center' },
  textIdle: { color: colors.text },
  textSelected: { color: colors.primaryOn, fontWeight: '600' },
});
