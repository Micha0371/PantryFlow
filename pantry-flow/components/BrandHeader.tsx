import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from '@/lib/i18n';
import { colors, spacing, typography } from '@/lib/theme';

// KAN-130: the product header on sign-in and registration. The name is real text (it scales, stays
// sharp and is read once by TalkBack, as a header); the logo is decorative. "PantryFlow" is a name
// and is not translated.
const LOGO_SIZE = 64;
const logo = require('../assets/brand/in-app/pantryflow-logo.png');

export function BrandHeader() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Image
        source={logo}
        style={styles.logo}
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        testID="brand-logo"
      />
      <Text accessibilityRole="header" style={styles.name} testID="brand-name">PantryFlow</Text>
      <Text style={styles.tagline} testID="brand-tagline">{t('brand_tagline')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginBottom: spacing.xl },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE, resizeMode: 'contain' },
  name: { ...typography.heading, color: colors.text, marginTop: spacing.sm },
  tagline: { ...typography.body, color: colors.textMuted, marginTop: spacing.xs },
});
