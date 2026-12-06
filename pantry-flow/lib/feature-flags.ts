// In-app account deletion is paused on the server by default (package I-b, controller ruling R-3): the Settings entry shows only
// in a build made with EXPO_PUBLIC_ACCOUNT_DELETION=1 (the test/e2e build). Literal process.env access, so Expo inlines the build's
// value; read when called, so tests can toggle it.
export function accountDeletionEntryEnabled(): boolean {
  return process.env.EXPO_PUBLIC_ACCOUNT_DELETION === '1';
}
