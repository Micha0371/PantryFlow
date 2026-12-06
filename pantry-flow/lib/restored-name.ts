// UX-55 (usability 2026-12-05): a failed name put back into the empty field is selected, so typing on
// replaces it instead of gluing on ("BreadJam"). On Android the text reaches the native field one update
// before its selection, so keystrokes in that gap arrive as "<restored><typed>" (CI "RiceSalt"). While the
// restored name is pending, such a change keeps only the typed part, as the selection would have.

export type RestoredNameChange = { text: string; pending: string | null };

// The name stays pending while the field still starts with it, so keystrokes that reach native before the
// correction are trimmed too. A change that no longer starts with it (Backspace, the correction landing) ends it.
export function typeOverRestoredName(pending: string | null, text: string): RestoredNameChange {
  if (pending === null || !text.startsWith(pending)) return { text, pending: null };
  return { text: text.length > pending.length ? text.slice(pending.length) : text, pending };
}

// The field reporting the whole restored name selected ends the gap: from then on a keystroke replaces it
// natively, and a paste or cursor move that keeps the name is the user's own.
export function restoredNameSelected(pending: string | null, selection: { start: number; end: number }): boolean {
  return pending !== null && selection.start === 0 && selection.end === pending.length;
}
