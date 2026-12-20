import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';
import type { ShoppingItem as ShoppingItemData } from '@/lib/shopping-data';

interface Props {
  item: ShoppingItemData;
  onToggle?: () => void;
  onPress?: () => void;
  pending?: boolean;
  // KAN-175: a trailing remove button; the screen asks first. removeBusy is this entry's delete running.
  onRemove?: () => void;
  removeBusy?: boolean;
}

export function ShoppingItem({ item, onToggle, onPress, pending, onRemove, removeBusy }: Props) {
  const { t } = useTranslation();
  const checked = item.is_checked;
  const toggleDisabled = !onToggle || !!pending;
  const removeDisabled = !!pending || !!removeBusy;
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onToggle}
        disabled={toggleDisabled}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled: toggleDisabled }}
        accessibilityLabel={item.name}
        testID={`shopping-toggle-${item.id}`}
      >
        <Ionicons
          name={checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={26}
          color={checked ? colors.primary : colors.textMuted}
        />
      </Pressable>
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={item.note ? `${item.name}, ${item.note}` : undefined}
        accessibilityHint={onPress ? t('item_edit_hint') : undefined}
        style={({ pressed }) => [styles.nameWrap, pressed && styles.pressed]}
        testID={`shopping-item-${item.id}`}
      >
        <Text style={[styles.name, checked && styles.nameDone]} numberOfLines={2}>
          {item.name}
        </Text>
        {item.note ? (
          <Text
            style={styles.note}
            numberOfLines={1}
            ellipsizeMode="tail"
            testID={`shopping-item-note-${item.id}`}
          >
            {item.note}
          </Text>
        ) : null}
      </Pressable>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          disabled={removeDisabled}
          accessibilityRole="button"
          accessibilityLabel={`${item.name}, ${t('shopping_remove')}`}
          accessibilityState={{ disabled: removeDisabled, busy: !!removeBusy }}
          style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
          testID={`shopping-remove-${item.id}`}
        >
          <Ionicons name="trash-outline" size={24} color={colors.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  toggle: { padding: spacing.xs, marginRight: spacing.sm },
  nameWrap: { flex: 1, minHeight: 48, justifyContent: 'center', paddingVertical: spacing.sm },
  remove: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginLeft: spacing.xs },
  pressed: { opacity: 0.75 },
  name: { ...typography.body, color: colors.text },
  note: { ...typography.small, color: colors.textMuted },
  nameDone: { textDecorationLine: 'line-through', color: colors.textMuted },
});
