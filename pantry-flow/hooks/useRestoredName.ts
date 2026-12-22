import { useCallback, useRef, useState } from 'react';
import type { TextInputProps } from 'react-native';
import { restoredNameSelected, typeOverRestoredName } from '@/lib/restored-name';

// UX-55 (usability 2026-12-05): a failed name put back into the empty field is selected, so the next
// keystroke replaces it instead of gluing on ("BreadJam"). The selection is controlled only until the next
// keystroke or cursor move. Android applies it one update after the text, so the restored name also stays
// pending until the field reports it selected, a tap, a submit or an edit that drops it: keystrokes from that
// gap (CI "RiceSalt") replace it too.
// The screen keeps the field's text; this hook holds only the selection and the pending name. Its functions
// are stable for the life of the component.
export function useRestoredName() {
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  const pendingName = useRef<string | null>(null);

  // The screen puts `text` back into the field: select all of it.
  const restore = useCallback((text: string) => {
    pendingName.current = text;
    setSelection({ start: 0, end: text.length });
  }, []);
  // A change of the field's text; returns the text the field keeps.
  const typeOver = useCallback((typed: string) => {
    const { text, pending } = typeOverRestoredName(pendingName.current, typed);
    pendingName.current = pending;
    setSelection(undefined);
    return text;
  }, []);
  const end = useCallback(() => { pendingName.current = null; }, []);
  const onSelectionChange = useCallback<NonNullable<TextInputProps['onSelectionChange']>>(({ nativeEvent }) => {
    setSelection(undefined);
    if (restoredNameSelected(pendingName.current, nativeEvent.selection)) pendingName.current = null;
  }, []);

  return { selection, restore, typeOver, end, inputProps: { onSelectionChange, onPressIn: end } };
}
