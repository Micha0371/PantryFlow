import React, { useCallback, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '@/lib/theme';
import { FooterFitContext } from './footer-fit';

type Props = {
  children: React.ReactNode;
  // How far the keyboard covers the screen's bottom edge, in dp (0 when hidden).
  overlap: number;
};

// Primary actions of a modal form, last in the screen column, above the keyboard.
export function FormFooter({ children, overlap }: Readonly<Props>) {
  const { bottom } = useSafeAreaInsets();
  // The buttons sit side by side in equal shares. When a label needs a second line, the footer
  // stacks them full width for this window width and font scale: at the largest sizes the German
  // labels broke inside words (KAN-44 phone session 2026-11-28; owner decision). It never switches
  // back for the same size, so the full-width labels fitting again cannot make it flip.
  const { width, fontScale } = useWindowDimensions();
  const size = `${width}:${fontScale}`;
  const [stackedAt, setStackedAt] = useState<string | null>(null);
  const stacked = stackedAt === size;
  const reportFit = useCallback((wrapped: boolean) => { if (wrapped) setStackedAt(size); }, [size]);
  // The overlap is measured to the window bottom, so it already includes the
  // navigation bar while the keyboard is open.
  return (
    <FooterFitContext.Provider value={reportFit}>
      <View
        style={[styles.footer, stacked && styles.stacked, { paddingBottom: spacing.xl + Math.max(overlap, bottom) }]}
        testID="form-footer"
      >
        {React.Children.map(children, child => <View style={stacked ? null : styles.share}>{child}</View>)}
      </View>
    </FooterFitContext.Provider>
  );
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    backgroundColor: colors.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  stacked: { flexDirection: 'column' },
  share: { flex: 1 },
});
