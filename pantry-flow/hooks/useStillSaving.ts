import { useEffect, useState } from 'react';

// How long a save may run before the screen says it is still going (KAN-171).
export const STILL_SAVING_DELAY_MS = 5000;

// True once `busy` has lasted `delayMs`; false again the moment `busy` ends.
export function useStillSaving(busy: boolean, delayMs: number = STILL_SAVING_DELAY_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) { setSlow(false); return undefined; }
    const timer = setTimeout(() => setSlow(true), delayMs);
    return () => clearTimeout(timer);
  }, [busy, delayMs]);
  // A stale `slow` from the previous save never shows for one frame after busy ended.
  return busy && slow;
}
