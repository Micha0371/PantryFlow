import React, { useRef } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { StatusBadge } from './StatusBadge';
import { useTranslation } from '@/lib/i18n';
import { categoryKey, locationKey, statusKey } from '@/lib/constants';
import type { Frame } from '@/lib/status-menu';
import type { ViewRef } from './StatusSelector';
import type { PantryItem as PantryItemData } from '@/hooks/usePantryItems';

interface Props {
  item: PantryItemData;
  onPress: () => void;
  onStatusPress: (anchor: Frame, ref: React.RefObject<ViewRef | null>) => void;
  editDisabled?: boolean;
  statusDisabled?: boolean;
  statusBusy?: boolean;
  statusExpanded?: boolean;
  // The cart (KAN-151): undefined hides it; 'on' means an open shopping entry exists.
  cartState?: 'add' | 'on';
  cartBusy?: boolean;
  onCartPress?: () => void;
}

// Below this width in font-scaled units (dp / fontScale) the row stacks (KAN-185): the name
// gets the full width and the controls move to a second row.
const STACK_BELOW = 300;

// Two sibling controls inside one card: the content opens the editor, the status
// control opens the anchored selector. Neither is nested in the other.
export function PantryItem({
  item, onPress, onStatusPress, editDisabled, statusDisabled, statusBusy, statusExpanded,
  cartState, cartBusy, onCartPress,
}: Props) {
  const { t } = useTranslation();
  const statusRef = useRef<ViewRef>(null);
  const { width, fontScale } = useWindowDimensions();
  const stacked = width / fontScale < STACK_BELOW;

  const openStatus = () => {
    statusRef.current?.measureInWindow((frameX, frameY, frameWidth, frameHeight) => {
      onStatusPress({ x: frameX, y: frameY, width: frameWidth, height: frameHeight }, statusRef);
    });
  };

  const controls = (
    <>
      <Pressable
        ref={statusRef}
        onPress={openStatus}
        disabled={statusDisabled}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${t(`status_${statusKey(item.status)}`)}`}
        accessibilityHint={t('status_change_hint')}
        accessibilityState={{ disabled: !!statusDisabled, busy: !!statusBusy, expanded: !!statusExpanded }}
        style={({ pressed }) => [styles.status, stacked && styles.statusStacked, pressed && styles.pressed]}
        testID={`pantry-item-status-${item.id}`}
      >
        <StatusBadge status={item.status} outlined />
        {statusBusy ? (
          <ActivityIndicator size="small" color={colors.textMuted} style={styles.spinner} />
        ) : null}
        <Ionicons name="chevron-down" size={20} color={colors.text} style={styles.chevron} />
      </Pressable>
      {cartState ? (
        <Pressable
          onPress={onCartPress}
          disabled={cartBusy}
          accessibilityRole="button"
          accessibilityLabel={cartState === 'on' ? t('pantry_on_shopping_list_remove_a11y').replace('{name}', () => item.name) : `${item.name}, ${t('pantry_add_to_shopping')}`}
          accessibilityState={{ disabled: !!cartBusy, busy: !!cartBusy }}
          style={({ pressed }) => [styles.cart, pressed && styles.pressed]}
          testID={`pantry-item-cart-${item.id}`}
        >
          <Ionicons name={cartState === 'on' ? 'cart' : 'cart-outline'} size={24}
            color={cartState === 'on' ? colors.primary : colors.textMuted} />
        </Pressable>
      ) : null}
    </>
  );

  return (
    <View style={[styles.row, stacked && styles.rowStacked]}>
      <Pressable
        onPress={onPress}
        disabled={editDisabled}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${t(`cat_${categoryKey(item.category)}`)}, ${t(`loc_${locationKey(item.location)}`)}`}
        accessibilityHint={t('item_edit_hint')}
        accessibilityState={{ disabled: !!editDisabled }}
        style={({ pressed }) => [styles.content, stacked && styles.contentStacked, pressed && styles.pressed]}
        testID={`pantry-item-${item.id}`}
      >
        <Text style={styles.name} numberOfLines={stacked ? 2 : 1}>
          {item.name}
        </Text>
        <Text style={styles.meta}>
          {t(`cat_${categoryKey(item.category)}`)} · {t(`loc_${locationKey(item.location)}`)}
        </Text>
      </Pressable>
      {stacked ? (
        <View style={styles.actions} testID={`pantry-item-actions-${item.id}`}>
          {controls}
        </View>
      ) : controls}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  rowStacked: { flexDirection: 'column' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: spacing.xs, paddingBottom: spacing.xs },
  statusStacked: { paddingHorizontal: 0, marginHorizontal: 0, alignSelf: 'auto' },
  contentStacked: { flex: 0 },
  pressed: { opacity: 0.75 },
  content: { flex: 1, justifyContent: 'center', padding: spacing.lg, minHeight: 48 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    justifyContent: 'center',
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    // A neutral frame (textMuted on the white card is 7.33:1) marks the chip as a control.
    borderWidth: 1,
    borderColor: colors.textMuted,
    borderRadius: radii.md,
    marginVertical: spacing.xs,
    marginHorizontal: spacing.xs,
  },
  cart: { alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch', minWidth: 48, minHeight: 48 },
  chevron: { marginLeft: spacing.xs },
  spinner: { marginLeft: spacing.xs },
  name: { ...typography.heading, color: colors.text, marginBottom: 2 },
  meta: { ...typography.small, color: colors.textMuted },
});
