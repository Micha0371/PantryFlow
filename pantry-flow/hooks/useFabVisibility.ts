import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { initialFabScroll, nextFabScroll, type FabScroll } from '@/lib/fab-visibility';

const SLIDE_MS = 180;

// The pantry Add button gets out of the way while the list scrolls down (UX-03, F-1). `listShown` is false while no
// scrollable list is on screen (empty or no-match states); `offscreen` is how far the button must travel to leave the
// screen. A screen reader on keeps it visible, so it never moves under the user's focus; reduce motion snaps.
export function useFabVisibility(listShown: boolean, offscreen: number) {
  const [scrolledAway, setScrolledAway] = useState(false);
  const [screenReader, setScreenReader] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const scroll = useRef<FabScroll>(initialFabScroll);
  const sizes = useRef({ content: 0, frame: 0 });
  const slide = useRef(new Animated.Value(0)).current;
  const target = useRef(0);

  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => { if (live) setScreenReader(on); }, () => {});
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => { if (live) setReduceMotion(on); }, () => {});
    const reader = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { live = false; reader.remove(); motion.remove(); };
  }, []);

  const feed = useCallback((y: number) => {
    scroll.current = nextFabScroll(scroll.current, y, sizes.current.content, sizes.current.frame);
    setScrolledAway(!scroll.current.visible);
  }, []);
  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    sizes.current = { content: contentSize.height, frame: layoutMeasurement.height };
    feed(contentOffset.y);
  }, [feed]);
  const onLayout = useCallback((e: LayoutChangeEvent) => { sizes.current.frame = e.nativeEvent.layout.height; feed(scroll.current.lastY); }, [feed]);
  const onContentSizeChange = useCallback((_w: number, h: number) => { sizes.current.content = h; feed(scroll.current.lastY); }, [feed]);

  // A list that unmounts (empty or no-match state) and remounts starts at the top: forget the old position. Reset
  // during render (not in an effect), so no committed render sees a stale scrolledAway and slides the button.
  const [shown, setShown] = useState(listShown);
  if (shown !== listShown) {
    setShown(listShown);
    setScrolledAway(false);
    scroll.current = initialFabScroll;
  }

  const visible = !scrolledAway || screenReader || !listShown;
  useEffect(() => {
    const to = visible ? 0 : offscreen;
    if (to === target.current) return;
    target.current = to;
    if (reduceMotion) { slide.setValue(to); return; }
    Animated.timing(slide, { toValue: to, duration: SLIDE_MS, useNativeDriver: true }).start();
  }, [visible, offscreen, reduceMotion, slide]);

  return { visible, slide, onScroll, onLayout, onContentSizeChange };
}
