import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { InlineError } from '@/components/InlineError';
import { useOpenLegalPage } from '@/hooks/useOpenLegalPage';
import { useTranslation } from '@/lib/i18n';
import { colors, spacing, typography } from '@/lib/theme';

// The privacy-policy link on sign-in and registration (KAN-193, ruling F-3): a centred 48 dp row
// that opens the policy in the browser; a refused open shows err_open_link right under it.
export function PrivacyLink({ testID, errorTestID }: Readonly<{ testID: string; errorTestID: string }>) {
  const { t } = useTranslation();
  const { open, failed } = useOpenLegalPage();
  return (
    <View style={styles.row}>
      <Pressable
        testID={testID}
        accessibilityRole="link"
        accessibilityHint={t('settings_opens_browser')}
        onPress={() => open('privacy')}
        style={styles.target}
      >
        <Text style={styles.link}>{t('settings_privacy_policy')}</Text>
      </Pressable>
      <InlineError message={failed ? t('err_open_link') : null} style={styles.error} testID={errorTestID} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', marginTop: spacing.md },
  target: { minHeight: 48, justifyContent: 'center' },
  link: { ...typography.body, color: colors.primaryDark, fontWeight: '600' },
  error: { ...typography.small, color: colors.danger, textAlign: 'center' },
});
