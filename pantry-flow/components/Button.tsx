import React, { useContext } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { FooterFitContext } from './footer-fit';

type Variant = 'primary' | 'secondary' | 'danger';

const BACKGROUND: Record<Variant, string> = {
  primary: colors.primaryDark,
  secondary: 'transparent',
  danger: colors.danger,
};

function opacityFor(disabled: boolean, pressed: boolean): number {
  if (disabled) return 0.6;
  return pressed ? 0.9 : 1;
}

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  loading?: boolean;
  disabled?: boolean;
  // KAN-120 (L8): body-size label for a button in an inline row; height stays at least 48 dp.
  compact?: boolean;
  // Read by TalkBack with the button (for example why it is disabled).
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  compact = false,
  accessibilityHint,
  style,
  testID,
}: Props) {
  const isDisabled = disabled || loading;
  // Inside a form footer the label reports whether it needs more than one line (KAN-44).
  const reportFit = useContext(FooterFitContext);

  const bg = BACKGROUND[variant];
  const fg =
    variant === 'secondary' ? colors.text : colors.primaryOn;
  const borderColor =
    variant === 'secondary' ? colors.border : 'transparent';

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      // While loading the label Text is not rendered, so the name comes from here.
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg, borderColor, opacity: opacityFor(isDisabled, pressed) },
        style,
      ]}
    >
      <View style={styles.inner}>
        {loading ? (
          <ActivityIndicator color={fg} />
        ) : (
          <Text
            style={[styles.label, compact && styles.labelCompact, { color: fg }]}
            onTextLayout={reportFit ? event => reportFit(event.nativeEvent.lines.length > 1) : undefined}
          >
            {label}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    // A minimum, not a fixed height: at large font sizes a label wraps (phone session 2026-11-26).
    minHeight: 48,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    justifyContent: 'center',
  },
  inner: { alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  label: { ...typography.heading, textAlign: 'center' },
  labelCompact: { ...typography.body, fontWeight: '600' },
});
