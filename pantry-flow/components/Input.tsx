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
  hintTestID?: string;
  error?: string | null;
  // Changes on every failed submit. A failed submit that leaves the same error
  // does not change the live region, so it is announced explicitly (KAN-84).
  announceKey?: number;
  // A control inside the field's end, e.g. the password eye (KAN-182). The text keeps clear of it.
  trailing?: React.ReactNode;
}

export function Input({ label, hint, hintTestID, error, announceKey, style, trailing, ...rest }: Readonly<Props>) {
  const seen = useRef({ key: announceKey, error });
  useEffect(() => {
    const previous = seen.current;
    seen.current = { key: announceKey, error };
    if (announceKey !== previous.key && error && error === previous.error) announceError(error);
  }, [announceKey, error]);
  return (
    <View style={styles.wrap}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={trailing ? styles.row : null}>
        <TextInput
          placeholderTextColor={colors.mutedOnSurface}
          style={[styles.input, error ? styles.inputError : null, trailing ? styles.inputWithTrailing : null, style]}
          {...rest}
          // The visible label is a separate Text, so it is also the field's accessible name; without it
          // TalkBack said only "Bearbeitungsfeld" (phone check 2026-11-28). An explicit one wins.
          accessibilityLabel={rest.accessibilityLabel ?? label}
        />
        {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      </View>
      {hint ? <Text style={styles.hint} testID={hintTestID}>{hint}</Text> : null}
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
    borderColor: colors.fieldBorder,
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
  row: { justifyContent: 'center' },
  // Room for a 48 dp control at the end, so typed text never runs under it.
  inputWithTrailing: { paddingRight: 48 + spacing.xs },
  trailing: { position: 'absolute', right: spacing.xs, top: 0, bottom: 0, justifyContent: 'center' },
  error: {
    ...typography.small,
    color: colors.danger,
    marginTop: spacing.xs,
  },
});
