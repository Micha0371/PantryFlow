const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

// React 19 requires test runners outside Jest to declare their act environment.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Compile the production TS/TSX unchanged. Only native/network boundaries are
// injected; React hooks and context execute with the real React renderer.
// Each file runs as a real Module compiled under its own TS file name with an inline source map, so V8 coverage
// and stack traces attribute the code to the source (KAN-283).
const noop = () => {};
exports.load = (file, stubs = {}) => {
  const filename = path.resolve(__dirname, '..', file);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022, esModuleInterop: true, inlineSourceMap: true }, fileName: filename,
  }).outputText;
  const mod = new Module(filename, module);
  mod.filename = filename;
  // Module name -> factory. Factories are lazy: a real module is only compiled when something requires it.
  const defaults = {
    // Pure module without native boundaries: the app's own timeout helpers run unstubbed, as the relative sibling imports do.
    '@/lib/feature-flags': () => exports.load('lib/feature-flags.ts'),
    '@/lib/auth-timeout': () => exports.load('lib/auth-timeout.ts'),
    '@/lib/support': () => exports.load('lib/support.ts'),
    // Pure modules of the password-recovery gating and its one-shot notice (package H1).
    '@/lib/credential-gate': () => exports.load('lib/credential-gate.ts'),
    '@/lib/reauth-notice': () => exports.load('lib/reauth-notice.ts'),
    // The pantry Add button's scroll hiding (UX-03) is inert here (always visible); tests/fab-visibility.test.cjs loads the real hook.
    '@/hooks/useFabVisibility': () => ({ useFabVisibility: () => ({ visible: true, slide: 0, onScroll: () => {}, onLayout: () => {}, onContentSizeChange: () => {} }) }),
    '@/lib/fab-visibility': () => exports.load('lib/fab-visibility.ts'),
    '@/lib/fab-geometry': () => exports.load('lib/fab-geometry.ts'),
    // The privacy link on the auth screens (KAN-193) is an inert host element here; tests/components and tests/legal-links.test.cjs cover it.
    '@/components/PrivacyLink': () => ({ PrivacyLink: 'PrivacyLink' }),
    // The native Sentry SDK cannot load under Node; tests/crash-reporting.test.cjs and tests/i18n.test.cjs observe their own stand-ins.
    '@sentry/react-native': () => ({ captureException: noop }),
    // Screen-reader announcements are inert unless a test stubs them to observe.
    '@/lib/accessibility': () => ({ announce: () => {}, announceError: () => {} }),
    // Pure data modules the shopping item screen shares with the pantry screens.
    '@/lib/constants': () => exports.load('lib/constants.ts'),
    '@/lib/shopping-category': () => exports.load('lib/shopping-category.ts'),
    '@/lib/chip-order': () => exports.load('lib/chip-order.ts'),
    '@/lib/restored-name': () => exports.load('lib/restored-name.ts'),
    '@/hooks/useRestoredName': () => exports.load('hooks/useRestoredName.ts'),
    // The still-saving hint (KAN-171) is on every save screen: the real timer hook runs, the hint renders as an inert host element.
    // tests/still-saving.test.cjs and the Shopping component tests check it for real; any test can stub either explicitly.
    '@/hooks/useStillSaving': () => exports.load('hooks/useStillSaving.ts'),
    '@/components/StillSavingHint': () => ({ StillSavingHint: 'StillSavingHint' }),
    // The inline Undo row after the cart removed an entry (KAN-213) is an inert host element here (its props are the screen contract); tests/components/cart-undo-row.test.tsx covers the real row.
    '@/components/CartUndoRow': () => ({ CartUndoRow: 'CartUndoRow', useUndoAnimation: () => noop }),
    // The one-shot "other devices are signed out" notice on the pantry list (package H1): inert here; tests/components covers it.
    '@/components/ReauthDoneNotice': () => ({ ReauthDoneNotice: 'ReauthDoneNotice' }),
    // The Filters button and active chip (KAN-195) are shared by the pantry and shopping screens: the real component, with the screen's own stubs.
    '@/components/FilterControls': () => exports.load('components/FilterControls.tsx', { '@expo/vector-icons': { Ionicons: 'Icon' }, ...stubs }),
    // The password eye (KAN-182) is part of every password field: the real component, with the screen's own stubs for its imports.
    '@/components/PasswordVisibilityToggle': () => exports.load('components/PasswordVisibilityToggle.tsx', { '@expo/vector-icons': { Ionicons: 'Icon' }, ...stubs }),
  };
  mod.require = name => {
    if (Object.hasOwn(stubs, name)) return stubs[name];
    if (Object.hasOwn(defaults, name)) return defaults[name]();
    if (name.startsWith('.')) {
      // A relative TypeScript import is compiled the same way, so a module needs no stub for its sibling.
      const target = path.resolve(path.dirname(filename), name);
      // Deno needs explicit '.ts' specifiers (supabase/functions); app code omits the extension.
      const source = ['', '.ts', '.tsx'].map(ext => target + ext).find(candidate => /\.tsx?$/.test(candidate) && fs.existsSync(candidate));
      return source ? exports.load(path.relative(path.resolve(__dirname, '..'), source)) : require(target);
    }
    return require(name);
  };
  mod._compile(code, filename);
  return mod.exports;
};
exports.deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
// react-native stand-in for hooks that only listen to AppState: the listener never fires.
exports.inertReactNative = { AppState: { addEventListener: () => ({ remove: () => {} }) } };
// A supabase stand-in answers the session wait that every read makes first (KAN-137), without a session.
exports.withSession = client => Object.assign(client, { auth: client.auth ?? { getSession: async () => ({ data: { session: null }, error: null }) } });
// The part of the AuthProvider context that every screen stub carries since package H1 (controller ruling H1-3).
exports.defaultAuth = (extra = {}) => ({ credentialOp: null, recoverySession: false, ...extra });
// An in-memory AsyncStorage for tests that load lib/auth.tsx (it reads the credential marker).
exports.memoryAsyncStorage = () => { const store = new Map(); return { getItem: async k => (store.has(k) ? store.get(k) : null), setItem: async (k, v) => { store.set(k, v); }, removeItem: async k => { store.delete(k); } }; };
// Stubs for the boundaries lib/auth.tsx gained in package H1: AppState, the marker storage and the recovery module (no marker, nothing to resume).
exports.authProviderBoundary = () => ({
  'react-native': exports.inertReactNative,
  '@react-native-async-storage/async-storage': exports.memoryAsyncStorage(),
  './auth-session': { sessionStall: { pending: () => false, subscribe: () => () => {} }, readStoredSession: async () => ({ kind: 'gone' }), refreshStored: async () => 'gone', removeLocalSession: async () => 'gone' },
  './password-recovery': { resolveCredentialOp: async () => null, reauthSignInStep: async () => 'no_marker', resumeFinalSignOut: async () => null, resumeReauthCleanup: async () => 'complete' },
});
// KAN-197 Task 6: the provider's sign-out needs the REAL auth-session over the test's fake `auth` (one stall handle) and a
// './auth-lifecycle' that reads the boundary's own storage (loaded nested it would read the real AsyncStorage: an unreadable marker,
// so step 1 throws), with rawLogout replaced by a counting stub. `answer(scope, token)` returns the LogoutResult (default 'proven').
exports.signOutBoundary = (auth, { answer, boundary = exports.authProviderBoundary() } = {}) => {
  const storage = boundary['@react-native-async-storage/async-storage'];
  const lifecycle = exports.load('lib/auth-lifecycle.ts', { '@react-native-async-storage/async-storage': storage, './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) } });
  const logouts = [];
  const rawLogout = async (scope, accessToken) => { logouts.push({ scope, accessToken }); return answer ? answer(scope, accessToken) : 'proven'; };
  const session = exports.load('lib/auth-session.ts', { './supabase': { supabase: { auth } } });
  return { stubs: { ...boundary, './auth-session': session, './auth-lifecycle': { ...lifecycle, rawLogout }, './supabase': { supabase: { auth } } }, logouts, storage, session, lifecycle };
};
