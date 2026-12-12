// In-app account deletion is paused on the server by default (package I-b, controller ruling R-3): the Settings entry shows only
// in a build made with EXPO_PUBLIC_ACCOUNT_DELETION=1: always the test/e2e build, and a release build only when it is built with
// --deletion-entry=on. Literal process.env access, so Expo inlines the build's value; read when called, so tests can toggle it.
export function accountDeletionEntryEnabled(): boolean {
  return process.env.EXPO_PUBLIC_ACCOUNT_DELETION === '1';
}

// What the build chose, readable from the bundle itself (scripts/build-release.cjs deletionEntryState). The entry function and the
// marker read the same variable; tests/deletion-build-marker.test.cjs asserts both. Expo inlines the variable in a production
// bundle and constant folding keeps exactly one literal.
export const ACCOUNT_DELETION_BUILD_MARKER =
  process.env.EXPO_PUBLIC_ACCOUNT_DELETION === '1' ? 'pf-build-deletion-entry-on' : 'pf-build-deletion-entry-off';
