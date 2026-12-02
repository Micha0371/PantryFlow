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
// is scrolled into view when it changes and is not already fully visible, never on layout.
export function FilterChips({ options, value, onChange, labelFor, accessibilityLabel, testIDPrefix, toggles }: Props) {
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const chips = useRef(new Map<string, { x: number; width: number }>());
  const viewport = useRef(0);
  const offset = useRef(0);
  const shown = useRef(value);
  // Layout passes only record geometry. The row scrolls only when the selection changes: not at mount (it starts at its
  // beginning, so the toggles and first options are visible), and then only as far as the chip needs to be fully in view.
  useEffect(() => {
    if (shown.current === value) return;
    shown.current = value;
    if (value === options[0]) {
      if (offset.current > 0) scroller.current?.scrollTo({ x: 0, animated: false });
      return;
    }
    const chip = chips.current.get(value);
    if (!chip || viewport.current <= 0) return;
    if (chip.x < offset.current) {
      scroller.current?.scrollTo({ x: Math.max(0, chip.x - spacing.lg), animated: false });
    } else if (chip.x + chip.width > offset.current + viewport.current) {
      scroller.current?.scrollTo({ x: Math.max(0, chip.x + chip.width + spacing.lg - viewport.current), animated: false });
    }
  }, [value, options]);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      ref={scroller}
      onLayout={(event) => { viewport.current = event.nativeEvent.layout.width; }}
      onScroll={(event) => { offset.current = event.nativeEvent.contentOffset.x; }}
      scrollEventThrottle={16}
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
              chips.current.set(opt, { x: event.nativeEvent.layout.x, width: event.nativeEvent.layout.width });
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
  scroll: { flexGrow: 0, marginTop: spacing.sm },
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
