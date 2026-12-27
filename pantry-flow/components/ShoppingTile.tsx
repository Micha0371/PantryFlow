import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '@/lib/theme';
import type { ShoppingItem } from '@/lib/shopping-data';

interface Props {
  item: ShoppingItem;
  onToggle?: () => void;
  pending?: boolean;
}

// KAN-319: one tile in the Tiles view. The whole tile is the checkbox; name and note are never cut off.
export function ShoppingTile({ item, onToggle, pending }: Props) {
  const checked = item.is_checked;
  const disabled = !onToggle || !!pending;
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={item.note ? `${item.name}, ${item.note}` : item.name}
      testID={`shopping-tile-${item.id}`}
    >
      <Ionicons
        name={checked ? 'checkmark-circle' : 'ellipse-outline'}
        size={22}
        color={checked ? colors.primary : colors.textMuted}
      />
      <Text style={[styles.text, checked && styles.textDone]}>
        {item.name}
        {item.note ? <Text style={styles.note}>{` · ${item.note}`}</Text> : null}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    maxWidth: '100%',
    minHeight: 48,
    minWidth: 48,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    margin: spacing.xs,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.pill,
    borderWidth: 1,
    // fieldBorder is the boundary token that reaches 3:1 on the screen background; border does not.
    borderColor: colors.fieldBorder,
  },
  pressed: { backgroundColor: colors.bg },
  text: { ...typography.body, color: colors.text, flexShrink: 1 },
  note: { color: colors.textMuted },
  textDone: { textDecorationLine: 'line-through', color: colors.textMuted },
});
