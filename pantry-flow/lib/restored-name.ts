// UX-55 (usability 2026-12-05): a failed name put back into the empty field is selected, so typing on
// replaces it instead of gluing on ("BreadJam"). On Android the text reaches the native field one update
// before its selection, so keystrokes in that gap arrive as "<restored><typed>" (CI "RiceSalt"). While the
// restored name is pending, such a change keeps only the typed part, as the selection would have.

export type RestoredNameChange = { text: string; pending: string | null };

// The name stays pending while the field still starts with it, so keystrokes that reach native before the
// correction are trimmed too. Any other change (the selection replaced it, Backspace, a paste) ends it.
export function typeOverRestoredName(pending: string | null, text: string): RestoredNameChange {
  if (pending === null || !text.startsWith(pending)) return { text, pending: null };
  return { text: text.length > pending.length ? text.slice(pending.length) : text, pending };
}
