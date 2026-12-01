import React, { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { InlineError } from '@/components/InlineError';
import { useTranslation } from '@/lib/i18n';
import { legalUrl, type LegalPage } from '@/lib/legal-links';
import { colors, spacing, typography } from '@/lib/theme';

const LINKS: ReadonlyArray<{ page: LegalPage; label: 'settings_privacy_policy' | 'settings_delete_account'; testID: string }> = [
  { page: 'privacy', label: 'settings_privacy_policy', testID: 'legal-privacy-policy' },
  { page: 'deleteAccount', label: 'settings_delete_account', testID: 'legal-delete-account' },
];

// Settings links to the privacy policy and the account-deletion page in the app language
// (Google Play: an in-app privacy link and deletion path; B5). They open in the browser.
export function LegalLinks() {
  const { locale, t } = useTranslation();
  const [failed, setFailed] = useState(false);

  const open = async (page: LegalPage) => {
    setFailed(false);
    try {
      await Linking.openURL(legalUrl(page, locale));
    } catch {
      setFailed(true);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">{t('settings_privacy')}</Text>
      {LINKS.map(link => (
        <Pressable
          key={link.page}
          testID={link.testID}
          onPress={() => open(link.page)}
          accessibilityRole="link"
          accessibilityLabel={t(link.label)}
          accessibilityHint={t('settings_opens_browser')}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}
        >
          <Text style={styles.linkText}>{t(link.label)}</Text>
        </Pressable>
      ))}
      <InlineError message={failed ? t('err_open_link') : null} style={styles.error} testID="legal-link-error" />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: spacing.md },
  heading: { ...typography.label, color: colors.text, marginBottom: spacing.xs },
  // At least 48 dp high, the Android minimum touch target.
  link: { minHeight: 48, justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  linkText: { ...typography.body, color: colors.primaryDark, textDecorationLine: 'underline' },
  error: { ...typography.small, color: colors.danger },
});
