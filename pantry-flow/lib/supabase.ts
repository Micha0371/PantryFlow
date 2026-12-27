import 'react-native-url-polyfill/auto';
import './native-auth-crypto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { withRequestTimeouts } from './auth-timeout';
import { supabaseConfig } from './supabase-config';

const { url: supabaseUrl, anonKey: supabaseAnonKey } = supabaseConfig();
// The raw logout request reads the same settings (lib/auth-lifecycle.ts).
export { supabaseConfig };

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  // Read fetch at call time, so the platform's fetch (and any polyfill) is the one used.
  global: { fetch: withRequestTimeouts((input, init) => fetch(input, init)) },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});

// Native timers need explicit foreground/background lifecycle management.
if (Platform.OS !== 'web') {
  // KAN-345: fire and forget on purpose. The library logs a failed refresh itself and tries again on its next tick.
  const ignoreRejection = () => {};
  const refreshForState = (state: string | null | undefined) => {
    if (state === 'active') void supabase.auth.startAutoRefresh().catch(ignoreRejection);
    else void supabase.auth.stopAutoRefresh().catch(ignoreRejection);
  };
  refreshForState(AppState.currentState);
  AppState.addEventListener('change', refreshForState);
}
