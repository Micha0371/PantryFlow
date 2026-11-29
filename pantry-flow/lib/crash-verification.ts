// KAN-104: the controlled forced-crash trigger. It exists only in a build made with
// EXPO_PUBLIC_SENTRY_VERIFICATION=1 (the separate verification build); every other build, including the
// beta release, registers nothing, so testers cannot reach it. It is not in any screen, gesture or setting:
// an operator opens <scheme>://sentry-verify/js (unhandled JavaScript error) or /native (native crash).

import type { Linking as RNLinking } from 'react-native';

type Deps = {
  Linking: Pick<typeof RNLinking, 'addEventListener' | 'getInitialURL'>;
  Sentry: { nativeCrash: () => void };
  schedule?: (fn: () => void) => void;
};

export function registerCrashVerification(env: { EXPO_PUBLIC_SENTRY_VERIFICATION?: string }, deps: Deps): boolean {
  if (env.EXPO_PUBLIC_SENTRY_VERIFICATION !== '1') return false;
  // A timer makes the error unhandled, so it goes through the global handler like a real one.
  const schedule = deps.schedule ?? ((fn: () => void) => { setTimeout(fn, 0); });
  const handle = (url: string | null | undefined) => {
    if (!url) return;
    if (/:\/\/sentry-verify\/js(?:$|[?#])/.test(url)) {
      schedule(() => { throw new Error(`PantryFlow Sentry verification ${Date.now()}`); });
    } else if (/:\/\/sentry-verify\/native(?:$|[?#])/.test(url)) {
      deps.Sentry.nativeCrash();
    }
  };
  deps.Linking.addEventListener('url', event => handle(event.url));
  void deps.Linking.getInitialURL().then(handle);
  return true;
}
