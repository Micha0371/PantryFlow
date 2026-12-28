import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import type { ShoppingView } from '@/lib/shopping-view';

interface Props {
  value: ShoppingView;
  onChange: (next: ShoppingView) => void;
  // Shares the Filters row: as wide as its icons, and wraps to the next line as a whole when the row is full.
  compact?: boolean;
}

const OPTIONS: { key: ShoppingView; label: 'shopping_view_list' | 'shopping_view_tiles'; icon: 'list-outline' | 'grid-outline' }[] = [
  { key: 'list', label: 'shopping_view_list', icon: 'list-outline' },
  { key: 'tiles', label: 'shopping_view_tiles', icon: 'grid-outline' },
];

const ICON_SIZE = 22;

// KAN-319: the List / Tiles switch, one joined control (unlike the separate filter chips), beside the Filters button
// or in its own full-width row. The segments show icons that grow with the font scale; the label is spoken.
export function ShoppingViewSwitch({ value, onChange, compact = false }: Props) {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={t('shopping_view_label')}
      style={[styles.row, compact && styles.rowCompact]}
      testID="shopping-view-switch"
    >
      {OPTIONS.map(({ key, label, icon }) => {
        const selected = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="radio"
            accessibilityLabel={t(label)}
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.segment,
              compact ? styles.segmentCompact : styles.segmentFill,
              selected ? styles.segmentSelected : styles.segmentIdle,
              pressed && !selected && styles.pressed,
            ]}
            testID={`shopping-view-${key}`}
          >
            <Ionicons name={icon} size={Math.round(ICON_SIZE * fontScale)} color={selected ? colors.primaryOn : colors.text} />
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
  // Never shrinks: the Filters row wraps the whole switch and never squeezes a segment.
  rowCompact: { flexGrow: 0, flexShrink: 0, alignSelf: 'auto', marginBottom: 0, marginLeft: 'auto' },
  // No `flex` here: `flex: 1` gives a zero basis on native, so the icon would not set the width.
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
});
