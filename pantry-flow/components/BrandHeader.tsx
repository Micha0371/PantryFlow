import React from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from '@/lib/i18n';
import { colors, formLayout, spacing, typography } from '@/lib/theme';

// KAN-130: the product header on sign-in and registration, one compact row: the logo on the left,
// the name and tagline in a column to its right. The name is real text (it scales, stays sharp and
// is read once by TalkBack, as a header); the logo is decorative. "PantryFlow" is a name and is not
// translated. The text column takes the remaining width and wraps, so large fonts and German never clip.
const LOGO_SIZE = 48;
// UX-13 (ruling F-2): on a short screen the tagline goes, so the form stays in reach. The test is the height in
// dp as the system font scale would leave it: below this the tagline is hidden, the logo and the name stay.
const COMPACT_HEIGHT_DP = 480;
const logo = require('../assets/brand/in-app/pantryflow-logo.png');

export function BrandHeader() {
  const { t } = useTranslation();
  const { height, fontScale } = useWindowDimensions();
  const compact = height / (fontScale || 1) < COMPACT_HEIGHT_DP;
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
      <View style={styles.textColumn}>
        <Text accessibilityRole="header" style={styles.name} testID="brand-name">PantryFlow</Text>
        {compact ? null : <Text style={styles.tagline} testID="brand-tagline">{t('brand_tagline')}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', marginBottom: formLayout.titleGap },
  logo: { width: LOGO_SIZE, height: LOGO_SIZE, flexShrink: 0, resizeMode: 'contain' },
  textColumn: { flex: 1, marginLeft: spacing.md },
  name: { ...typography.heading, color: colors.text },
  tagline: { ...typography.body, color: colors.textMuted, marginTop: spacing.xs },
});
