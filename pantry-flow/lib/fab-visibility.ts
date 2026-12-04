// Scroll-direction logic for the pantry Add button (UX-03, ruling F-1). Pure, so the thresholds are unit-testable.
//
// The button hides once the list has moved down by at least HIDE_AFTER dp in one direction, and shows again on an
// upward move of at least SHOW_AFTER dp. It always shows near the top (offset < TOP_ZONE) and whenever the content
// does not exceed the frame (nothing to scroll).

export const HIDE_AFTER = 24;
export const SHOW_AFTER = 8;
export const TOP_ZONE = 24;

export type FabScroll = {
  visible: boolean;
  // The offset of the previous event.
  lastY: number;
  // The offset where the current direction run started (the last turning point).
  anchorY: number;
  // The current run: 1 down, -1 up, 0 before the first move.
  dir: 1 | 0 | -1;
};

export const initialFabScroll: Readonly<FabScroll> = Object.freeze({ visible: true, lastY: 0, anchorY: 0, dir: 0 });

// One scroll event (or a layout / content-size change, which re-feeds the last offset). The offset is clamped to the
// scrollable range, so an iOS bounce at either end is not read as a turn.
export function nextFabScroll(prev: Readonly<FabScroll>, y: number, contentHeight: number, frameHeight: number): FabScroll {
  const range = contentHeight - frameHeight;
  if (Number.isNaN(range) || range <= 0) return { visible: true, lastY: 0, anchorY: 0, dir: 0 };
  const at = Math.min(Math.max(y, 0), range);
  let dir = prev.dir;
  if (at > prev.lastY) dir = 1;
  else if (at < prev.lastY) dir = -1;
  const anchorY = dir !== 0 && dir !== prev.dir ? prev.lastY : prev.anchorY;
  let visible = prev.visible;
  if (at < TOP_ZONE) visible = true;
  else if (dir === 1 && at - anchorY >= HIDE_AFTER) visible = false;
  else if (dir === -1 && anchorY - at >= SHOW_AFTER) visible = true;
  return { visible, lastY: at, anchorY, dir };
}
