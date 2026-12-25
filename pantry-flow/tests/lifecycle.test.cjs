const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

// Loads lib/supabase.ts on Android in the foreground with the given auth client and returns the app-state listener it registered.
function loadNativeClient(auth) {
  let change;
  const saved = { url: process.env.EXPO_PUBLIC_SUPABASE_URL, key: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY };
  process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'local-test-only';
  try {
    load('lib/supabase.ts', {
      'react-native-url-polyfill/auto': {},
      './native-auth-crypto': {}, './auth-timeout': load('lib/auth-timeout.ts'),
      'react-native': { Platform: { OS: 'android' }, AppState: {
        currentState: 'active', addEventListener: (_, callback) => { change = callback; },
      } },
      '@react-native-async-storage/async-storage': {},
      '@supabase/supabase-js': { createClient: () => ({ auth }) },
    });
    return state => change(state);
  } finally {
    for (const [name, value] of [['EXPO_PUBLIC_SUPABASE_URL', saved.url], ['EXPO_PUBLIC_SUPABASE_ANON_KEY', saved.key]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
}

test('native background stops refresh and returning active restarts it', () => {
  const events = [];
  const change = loadNativeClient({
    startAutoRefresh: async () => { events.push('refreshing'); }, stopAutoRefresh: async () => { events.push('stopped'); },
  });
  change('background'); change('inactive'); change('active');
  assert.deepEqual(events, ['refreshing', 'stopped', 'stopped', 'refreshing']);
});

test('a rejected refresh start or stop is not left unhandled, and later state changes still reach the client (KAN-345)', async () => {
  const events = [];
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason.message);
  process.on('unhandledRejection', onUnhandled);
  try {
    const change = loadNativeClient({
      startAutoRefresh: async () => { events.push('start'); throw new Error('start failed'); },
      stopAutoRefresh: async () => { events.push('stop'); throw new Error('stop failed'); },
    });
    change('background'); change('active');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, ['start', 'stop', 'start']);
    assert.deepEqual(unhandled, []);
  } finally { process.off('unhandledRejection', onUnhandled); }
});
