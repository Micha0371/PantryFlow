import 'react-native-url-polyfill/auto';
import { Platform } from 'react-native';
import { clearInitialURL, createURL, getLinkingURL } from 'expo-linking';

// The email confirmation link and the password-recovery link (KAN-54) share one exact-match rule.
const RECOVERED_ROUTES = ['auth/callback', 'auth/reset'];

function isConfirmationURL(value: string | null): value is string {
  if (!value) return false;
  try {
    const candidate = new URL(value);
    return RECOVERED_ROUTES.some(route => {
      const expected = new URL(createURL(route));
      return candidate.protocol === expected.protocol && candidate.host === expected.host &&
        candidate.pathname === expected.pathname && !candidate.username && !candidate.password;
    });
  } catch { return false; }
}

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  if (Platform.OS !== 'android') return path;
  try {
    if (isConfirmationURL(path)) {
      clearInitialURL();
      return path;
    }
    // Router's Android bridge timeout can substitute the root during a cold
    // start. Expo's native listener retains the actual incoming link already.
    // Recover only our confirmation and recovery routes, never overwrite another navigation.
    if (initial && (path === '/' || path === createURL('/'))) {
      const pending = getLinkingURL();
      if (isConfirmationURL(pending)) {
        clearInitialURL();
        return pending;
      }
    }
  } catch { /* Keep the original route if the native link API is unavailable. */ }
  return path;
}
