import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '@/lib/theme';

// One Settings section: a header-role title (same style as the Privacy heading in
// LegalLinks) above its content, with the shared spacing.
export function SettingsSection({ title, children, testID }: { title: string; children: React.ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID}>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md, marginBottom: spacing.md },
  heading: { ...typography.label, color: colors.text, marginBottom: spacing.xs },
});
