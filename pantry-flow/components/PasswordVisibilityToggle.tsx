import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/lib/i18n';
import { colors } from '@/lib/theme';

// The eye at the end of a password field (KAN-182 / UX-43). It switches only the field's visibility, never its value; the field keeps
// the cursor. TalkBack reads "Show password" / "Hide password" as a button with its selected state (spec P12). 48 dp target.
export function PasswordVisibilityToggle({ visible, onToggle, testID }: Readonly<{ visible: boolean; onToggle: () => void; testID?: string }>) {
  const { t } = useTranslation();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(visible ? 'auth_password_hide' : 'auth_password_show')}
      accessibilityState={{ selected: visible }}
      onPress={onToggle}
      hitSlop={4}
      style={styles.toggle}
      testID={testID}
    >
      <Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toggle: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
});
