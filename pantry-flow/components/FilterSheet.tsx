import React, { useContext, useEffect, useRef } from 'react';
import {
  AccessibilityInfo, findNodeHandle, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

type ViewRef = React.ComponentRef<typeof View>;

interface Props {
  open: boolean;
  // The heading, and the prefix of every testID in the sheet: the pantry's ('pantry-filter') or the shopping list's.
  title: string;
  testIDPrefix?: string;
  onClose: () => void;
  // The categories present, in order; the section shows only when there are some (the screen passes none for fewer than two).
  categories: readonly string[];
  category: string;
  onCategoryChange: (key: string) => void;
  // "Not on the list" exists only while the shopping list is loaded; notOnList and its handler matter only then.
  showNotOnList: boolean;
  notOnList?: boolean;
  onNotOnListChange?: () => void;
  onClearAll: () => void;
  returnFocusTo?: React.RefObject<ViewRef | null>;
}

function focusNode(ref: React.RefObject<ViewRef | null> | undefined) {
  const handle = ref?.current ? findNodeHandle(ref.current) : null;
  if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
}

// UX-52 / KAN-191 / KAN-195: the Filters sheet, shared by the pantry and the shopping list. A bottom sheet in an RN Modal like StatusSelector: Back and a scrim tap
// close it, accessibility focus starts on the title and returns to the Filters button. A choice applies at once and
// leaves the sheet open (D-UI-2); Done closes it.
export function FilterSheet({
  open, title, testIDPrefix = 'pantry-filter', onClose, categories, category, onCategoryChange, showNotOnList, notOnList = false, onNotOnListChange, onClearAll, returnFocusTo,
}: Readonly<Props>) {
  const { t } = useTranslation();
  const screen = useWindowDimensions();
  const insets = useContext(SafeAreaInsetsContext) ?? { bottom: 0 };
  const titleRef = useRef<ViewRef>(null);
  const returnRef = useRef(returnFocusTo);
  returnRef.current = returnFocusTo;

  // Focus the title when the sheet opens; return focus to the Filters button when it closes.
  useEffect(() => {
    if (!open) return undefined;
    focusNode(titleRef);
    return () => focusNode(returnRef.current);
  }, [open]);

  if (!open) return null;
  const options = categories.length > 0 ? ['all', ...categories] : [];

  return (
    <Modal transparent visible animationType="slide" statusBarTranslucent onRequestClose={onClose} testID={`${testIDPrefix}-modal`}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose}
        accessible={false} importantForAccessibility="no" testID={`${testIDPrefix}-scrim`} />
      <View style={styles.anchor} pointerEvents="box-none">
        <View accessibilityViewIsModal style={[styles.sheet, { maxHeight: screen.height * 0.85 }]} testID={`${testIDPrefix}-sheet`}>
          <View ref={titleRef} accessible accessibilityRole="header" testID={`${testIDPrefix}-title`}>
            <Text style={styles.title}>{title}</Text>
          </View>
          <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
            {options.length > 0 ? (
              <View accessibilityRole="radiogroup" accessibilityLabel={t('item_category')}>
                <Text style={styles.section} accessible={false} importantForAccessibility="no">{t('item_category')}</Text>
                {options.map(key => {
                  const checked = key === category;
                  const label = key === 'all' ? t('filter_all') : t(`cat_${key}`);
                  return (
                    <Pressable
                      key={key}
                      onPress={() => onCategoryChange(key)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked }}
                      accessibilityLabel={label}
                      testID={`${testIDPrefix}-${key}`}
                      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                    >
                      <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={22}
                        color={checked ? colors.primaryDark : colors.textMuted} />
                      <Text style={styles.label}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
            {showNotOnList ? (
              <View>
                <Text style={styles.section}>{t('filter_section_list')}</Text>
                <Pressable
                  onPress={onNotOnListChange}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: notOnList }}
                  accessibilityLabel={t('pantry_filter_not_on_list')}
                  testID={`${testIDPrefix}-not-on-list`}
                  style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                >
                  <Ionicons name={notOnList ? 'checkbox' : 'square-outline'} size={22}
                    color={notOnList ? colors.primaryDark : colors.textMuted} />
                  <Text style={styles.label}>{t('pantry_filter_not_on_list')}</Text>
                </Pressable>
              </View>
            ) : null}
          </ScrollView>
          <View style={[styles.buttons, { paddingBottom: spacing.lg + insets.bottom }]}>
            <Pressable
              onPress={onClearAll}
              accessibilityRole="button"
              accessibilityLabel={t('filter_clear_all')}
              testID={`${testIDPrefix}-clear-all`}
              style={({ pressed }) => [styles.button, styles.secondary, pressed && styles.pressed]}
            >
              <Text style={[styles.buttonText, styles.secondaryText]}>{t('filter_clear_all')}</Text>
            </Pressable>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={t('common_done')}
              testID={`${testIDPrefix}-done`}
              style={({ pressed }) => [styles.button, styles.primary, pressed && styles.pressed]}
            >
              <Text style={[styles.buttonText, styles.primaryText]}>{t('common_done')}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.md,
    borderTopRightRadius: radii.md,
    paddingTop: spacing.lg,
    elevation: 8,
  },
  title: { ...typography.heading, color: colors.text, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  scroll: { flexGrow: 0, flexShrink: 1 },
  section: { ...typography.label, color: colors.textMuted, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  pressed: { opacity: 0.75 },
  label: { ...typography.body, color: colors.text, flexShrink: 1 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  button: {
    minHeight: 48,
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  secondary: { backgroundColor: colors.surface, borderColor: colors.border },
  primary: { backgroundColor: colors.primaryDark, borderColor: colors.primaryDark },
  buttonText: { ...typography.label },
  secondaryText: { color: colors.text },
  primaryText: { color: colors.primaryOn, fontWeight: '600' },
});
