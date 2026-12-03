// One-shot flag for "your other devices are signed out" (reauth_done): set when a re-authentication completes, taken once by the
// pantry list. Held in memory only; a restart shows nothing.
let pending = false;
export function armReauthDone(): void { pending = true; }
export function disarmReauthDone(): void { pending = false; }
export function takeReauthDone(): boolean {
  const was = pending;
  pending = false;
  return was;
}
