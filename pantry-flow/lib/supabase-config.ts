// The one place that reads the Supabase connection settings. The shared client and the raw
// logout request both use it, so a raw fetch never targets a different project than the client.
export function supabaseConfig(): { url: string; anonKey: string } {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY. ' +
        'Set them in your .env file.'
    );
  }
  return { url, anonKey };
}
