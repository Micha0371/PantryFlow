import React, { useEffect, useRef, type Ref } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { InlineError } from './InlineError';
import { announceError } from '@/lib/accessibility';

interface Props extends TextInputProps {
  // React 19 passes ref as a prop; it reaches the TextInput through ...rest.
  ref?: Ref<React.ComponentRef<typeof TextInput>>;
  label?: string;
  // Helper text under the field, read once as its own element.
  hint?: string;
  error?: string | null;
  // Changes on every failed submit. A failed submit that leaves the same error
  // does not change the live region, so it is announced explicitly (KAN-84).
  announceKey?: number;
}

export function Input({ label, hint, error, announceKey, style, ...rest }: Readonly<Props>) {
  const seen = useRef({ key: announceKey, error });
  useEffect(() => {
    const previous = seen.current;
    seen.current = { key: announceKey, error };
    if (announceKey !== previous.key && error && error === previous.error) announceError(error);
  }, [announceKey, error]);
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.textMuted}
        style={[styles.input, error ? styles.inputError : null, style]}
        {...rest}
        // The visible label is a separate Text, so it is also the field's accessible name; without it
        // TalkBack said only "Bearbeitungsfeld" (phone check 2026-11-28). An explicit one wins.
        accessibilityLabel={rest.accessibilityLabel ?? label}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      <InlineError message={error ?? null} style={styles.error} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.md },
  label: {
    ...typography.label,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  input: {
    ...typography.body,
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  hint: {
    ...typography.small,
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  inputError: { borderColor: colors.danger },
  error: {
    ...typography.small,
    color: colors.danger,
    marginTop: spacing.xs,
  },
});
