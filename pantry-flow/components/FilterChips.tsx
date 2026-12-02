import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';

interface Toggle {
  key: string;
  label: string;
  on: boolean;
  onPress: () => void;
}

interface Props {
  options: string[];
  value: string;
  onChange: (next: string) => void;
  labelFor: (key: string) => string;
  // Names the group for screen readers.
  accessibilityLabel: string;
  testIDPrefix?: string;
  // Independent on/off chips before the options (checkbox semantics), for filters that are not a choice among options.
  toggles?: ReadonlyArray<Toggle>;
}

// KAN-153 (D-G-4): the filter chips share one horizontally scrolling row, so a long category list
// does not push the list down. Same radio semantics and 48 dp targets as OptionChips; the selected chip
// is scrolled into view, so a choice made earlier is never hidden at the edge.
export function FilterChips({ options, value, onChange, labelFor, accessibilityLabel, testIDPrefix, toggles }: Props) {
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const positions = useRef(new Map<string, number>());
  const reveal = (key: string) => {
    const x = positions.current.get(key);
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - spacing.lg), animated: false });
  };
  useEffect(() => { reveal(value); }, [value]);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      ref={scroller}
      style={styles.scroll}
      contentContainerStyle={styles.row}
    >
      {toggles?.map((toggle) => (
        <Pressable
          key={toggle.key}
          testID={testIDPrefix ? `${testIDPrefix}-${toggle.key}` : undefined}
          onPress={toggle.onPress}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: toggle.on }}
          style={[styles.chip, toggle.on ? styles.chipSelected : styles.chipIdle]}
        >
          <Text style={[styles.chipText, toggle.on ? styles.chipTextSelected : styles.chipTextIdle]}>
            {toggle.label}
          </Text>
        </Pressable>
      ))}
      {options.map((opt) => {
        const selected = opt === value;
        return (
          <Pressable
            key={opt}
            testID={testIDPrefix ? `${testIDPrefix}-${opt}` : undefined}
            onPress={() => onChange(opt)}
            onLayout={(event) => {
              positions.current.set(opt, event.nativeEvent.layout.x);
              if (opt === value) reveal(opt);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={[styles.chip, selected ? styles.chipSelected : styles.chipIdle]}
          >
            <Text style={[styles.chipText, selected ? styles.chipTextSelected : styles.chipTextIdle]}>
              {labelFor(opt)}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.xs, paddingHorizontal: spacing.lg, gap: spacing.sm },
  chip: {
    // KAN-100 (L1): at least a 48 dp touch target.
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  chipIdle: { backgroundColor: colors.surface, borderColor: colors.border },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { ...typography.label },
  chipTextIdle: { color: colors.text },
  chipTextSelected: { color: colors.primaryOn, fontWeight: '600' },
});
