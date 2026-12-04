import { useEffect, useRef, useState, type RefObject } from 'react';
import { AppState, Keyboard, Platform } from 'react-native';

type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

// How far the keyboard reaches up into the given view, in px (0 while hidden).
// Edge-to-edge Android does not resize the window, so a bottom-anchored control
// would sit behind the keyboard. The overlap is measured against the view's own
// bottom edge, so a tab bar or inset below the view is accounted for.
// Pass the view whose bottom edge is where the consumer's frame ends without the keyboard
// (inside any SafeAreaView padding), or that inset is counted twice when applied as a margin.
export function useKeyboardOverlap(ref: RefObject<Measurable | null>): number {
  const [overlap, setOverlap] = useState(0);
  // Every show/hide bumps the token; a measurement from an older one is dropped.
  const token = useRef(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      const mine = ++token.current;
      const { screenY } = e.endCoordinates;
      const node = ref.current;
      // No view to measure against: lift nothing rather than over-lift by the tab bar.
      if (!node) { setOverlap(0); return; }
      node.measureInWindow((_x, y, _w, h) => {
        if (mine === token.current) setOverlap(Math.max(0, y + h - screenY));
      });
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      token.current += 1;
      setOverlap(0);
    });
    // A screen mounted while the keyboard is already up gets no show event, so
    // seed from the current metrics once the node has laid out (next frame).
    const metrics = Keyboard.isVisible?.() ? Keyboard.metrics?.() : undefined;
    const hasRaf = typeof requestAnimationFrame === 'function';
    const raf = (cb: () => void): number => (hasRaf ? requestAnimationFrame(cb) : (setTimeout(cb, 0) as unknown as number));
    const caf = (id: number) => (hasRaf ? cancelAnimationFrame(id) : clearTimeout(id));
    let seed: number | undefined;
    if (metrics) {
      const mine = ++token.current;
      seed = raf(() => {
        const node = ref.current;
        if (!node || mine !== token.current) return;
        node.measureInWindow((_x, y, _w, h) => {
          if (mine === token.current) setOverlap(Math.max(0, y + h - metrics.screenY));
        });
      });
    }
    // A hide missed while backgrounded must not leave the layout lifted.
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') { token.current += 1; setOverlap(0); }
    });
    return () => {
      if (seed !== undefined) { caf(seed); }
      show.remove(); hide.remove(); app.remove();
    };
  }, [ref]);
  return overlap;
}
