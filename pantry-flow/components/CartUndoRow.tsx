import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing, typography } from '@/lib/theme';
import { useTranslation } from '@/lib/i18n';

// KAN-213: the Undo row stays at least this long, longer when the system recommends more (users who need more time).
const MIN_TIMEOUT_MS = 8000;

async function readTimeoutMs(): Promise<number> {
  const recommend = (AccessibilityInfo as { getRecommendedTimeoutMillis?: (ms: number) => Promise<number> }).getRecommendedTimeoutMillis;
  if (typeof recommend !== 'function') return MIN_TIMEOUT_MS;
  try { return Math.max(MIN_TIMEOUT_MS, await recommend.call(AccessibilityInfo, MIN_TIMEOUT_MS)); } catch { return MIN_TIMEOUT_MS; }
}

// Returns the function that eases the next layout change (the row opening or closing). It must run before the state
// change, so the reduce-motion answer is kept in a ref; reduce motion skips the animation.
export function useUndoAnimation(): () => void {
  const reduce = useRef(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (live) reduce.current = on; }, () => {});
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => { reduce.current = on; });
    return () => { live = false; motion.remove(); };
  }, []);
  return useCallback(() => { if (!reduce.current) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); }, []);
}

interface Props {
  name: string;
  busy: boolean;
  onUndo: () => void;
  // The timeout elapsed: the owner drops the row. Never called while a screen reader is on.
  onExpire: () => void;
}

// One inline row under the pantry row whose entry the cart removed. It dismisses itself after a while, except while a
// screen reader is on (a swipe-driven reader needs the time), and its timer dies with the row.
export function CartUndoRow({ name, busy, onUndo, onExpire }: Readonly<Props>) {
  const { t } = useTranslation();
  const [screenReader, setScreenReader] = useState<boolean | null>(null);
  const [timeoutMs, setTimeoutMs] = useState<number | null>(null);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => { if (live) setScreenReader(on); }, () => { if (live) setScreenReader(false); });
    void readTimeoutMs().then((ms) => { if (live) setTimeoutMs(ms); });
    const reader = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => { live = false; reader.remove(); };
  }, []);

  // Paused while an Undo runs, so a failed Undo gets the full window again for a retry. Started only once both answers are known; a screen reader on (now or later) cancels it, off starts a fresh one.
  useEffect(() => {
    if (screenReader !== false || timeoutMs === null || busy) return;
    const timer = setTimeout(() => expire.current(), timeoutMs);
    return () => clearTimeout(timer);
  }, [screenReader, timeoutMs, busy]);

  return (
    <View style={styles.row} testID="cart-undo-row">
      <Text style={styles.text} testID="cart-undo-text">{t('cart_removed_text').replace('{name}', () => name)}</Text>
      <Pressable
        onPress={onUndo}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={t('cart_removed_undo')}
        accessibilityState={{ disabled: busy, busy }}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        testID="cart-undo-button"
      >
        <Text style={styles.buttonText}>{t('cart_removed_undo')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
    paddingLeft: spacing.lg,
    paddingVertical: spacing.xs,
  },
  text: { flex: 1, ...typography.body, color: colors.text, paddingRight: spacing.sm },
  button: { alignItems: 'center', justifyContent: 'center', minWidth: 48, minHeight: 48, paddingHorizontal: spacing.lg },
  buttonText: { ...typography.body, fontWeight: '600', color: colors.primaryDark },
  pressed: { opacity: 0.75 },
});
