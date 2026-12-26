const test = require('node:test');
const assert = require('node:assert/strict');

test('G7: the callback title is a polite live region, so TalkBack reads the phase change (KAN-63)', () => {
  const Screen = load('app/auth/callback.tsx', { ...shared,
    'expo-router': { useRouter: () => ({ replace: () => {} }), useLocalSearchParams: () => ({ code: 'real-code' }) },
    '@/lib/auth': { useAuth: () => ({ loading: false, user: null }) },
    '@/lib/email-confirmation': { confirmationCode: parser, confirmEmail: () => deferred().promise },
  }).default;
  let view;
  try {
    act(() => { view = create(React.createElement(Screen)); });
    const title = view.root.findAll(n => n.type === 'Text' && n.props.children === 'auth_confirming');
    assert.equal(title.length, 1);
    assert.equal(title[0].props.accessibilityLiveRegion, 'polite');
  } finally { if (view) act(() => view.unmount()); }
});
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, deferred } = require('./helpers.cjs');
const theme = load('lib/theme.ts');
const parser = load('lib/email-confirmation.ts', {
  'expo-linking': {}, './supabase': {}, './auth-session': {}, './native-auth-crypto': {}, './email-shape': load('lib/email-shape.ts'),
}).confirmationCode;
const shared = {
  'react-native': { View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', ScrollView: 'ScrollView', StyleSheet: { create: x => x } },
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
  '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
  '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t: x => x }) },
};

test('callback waits for restoration, exchanges once, and navigates only after completion despite auth events', async () => {
  const pending = deferred();
  const routes = [];
  const router = { replace: path => routes.push(path) };
  let auth = { loading: true, user: null }, exchanges = 0;
  const Screen = load('app/auth/callback.tsx', { ...shared,
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => ({ code: 'real-code' }) },
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/email-confirmation': { confirmationCode: parser, confirmEmail: () => { exchanges++; return pending.promise; } },
  }).default;
  let view;
  try {
    act(() => { view = create(React.createElement(Screen)); });
    assert.equal(exchanges, 0);
    auth = { loading: false, user: null };
    act(() => view.update(React.createElement(Screen)));
    assert.equal(exchanges, 1);
    assert.deepEqual(routes, []);
    auth = { loading: false, user: { id: 'verified' } };
    act(() => view.update(React.createElement(Screen)));
    assert.equal(exchanges, 1);
    await act(async () => pending.resolve());
    assert.deepEqual(routes, ['/(tabs)']);
  } finally { if (view) act(() => view.unmount()); }
});

test('invalid/expired callback provides translated recovery without exposing raw link errors or signing in', async () => {
  const routes = [];
  let params = { error: 'access_denied', error_description: 'private-token-value' }, calls = 0;
  const router = { replace: path => routes.push(path) };
  const Screen = load('app/auth/callback.tsx', { ...shared,
    'expo-router': { useRouter: () => router, useLocalSearchParams: () => params },
    '@/lib/auth': { useAuth: () => ({ loading: false, user: null }) },
    '@/lib/email-confirmation': { confirmationCode: parser, confirmEmail: async () => { calls++; throw new Error('expired'); } },
  }).default;
  let view;
  try {
    await act(async () => { view = create(React.createElement(Screen)); });
    assert.equal(calls, 0);
    assert.match(JSON.stringify(view.toJSON()), /auth_confirmation_invalid/);
    assert.doesNotMatch(JSON.stringify(view.toJSON()), /private-token-value/);
    act(() => view.root.findAllByType('Button').find(b => b.props.testID === 'confirmation-recover').props.onPress());
    assert.deepEqual(routes, ['/(auth)/confirm-email']);
    params = { code: 'expired-code' };
    await act(async () => view.update(React.createElement(Screen)));
    assert.equal(calls, 1);
    assert.match(JSON.stringify(view.toJSON()), /auth_confirmation_invalid/);
    assert.equal(routes.includes('/(tabs)'), false);
  } finally { if (view) act(() => view.unmount()); }
});

test('resend UI blocks double submits, recovers from rate limits, and shows privacy-preserving success/cooldown', async () => {
  let request = deferred(), calls = 0;
  const Screen = load('app/(auth)/confirm-email.tsx', { ...shared,
    'expo-router': { useRouter: () => ({ replace() {} }), useLocalSearchParams: () => ({}) },
    '@/lib/email-confirmation': { resendConfirmation: () => { calls++; return request.promise; } },
  }).default;
  let view;
  const button = () => view.root.findAllByType('Button').find(b => b.props.testID === 'confirmation-resend');
  try {
    act(() => { view = create(React.createElement(Screen)); });
    act(() => view.root.findByType('Input').props.onChangeText('a@example.com'));
    let first, second;
    act(() => { first = button().props.onPress(); second = button().props.onPress(); });
    assert.equal(calls, 1);
    await act(async () => { request.reject({ status: 429 }); await Promise.all([first, second]); });
    assert.equal(view.root.findByType('Input').props.error, 'err_confirmation_rate_limit');
    assert.equal(button().props.loading, false);
    request = deferred();
    let retry;
    act(() => { retry = button().props.onPress(); });
    await act(async () => { request.resolve(); await retry; });
    assert.equal(calls, 2);
    assert.match(JSON.stringify(view.toJSON()), /auth_confirmation_sent/);
    const announcement = view.root.findAllByType('Text').find(t => t.props.testID === 'confirmation-sent');
    assert.equal(announcement.props.accessibilityLiveRegion, 'polite', 'Announce resend success through Android live regions');
    assert.notEqual(announcement.props.accessibilityRole, 'status', 'Android rejects the web-only status accessibility role');
    assert.equal(button().props.disabled, true);
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-27: pins the working and already-signed-in states before flattening the screen's conditions.
test('callback shows progress while confirming and a pantry link when already signed in', async () => {
  const routes = [];
  let auth = { loading: false, user: null };
  const pending = deferred();
  const Screen = load('app/auth/callback.tsx', { ...shared,
    'expo-router': { useRouter: () => ({ replace: path => routes.push(path) }), useLocalSearchParams: () => ({ code: 'real-code' }) },
    '@/lib/auth': { useAuth: () => auth },
    '@/lib/email-confirmation': { confirmationCode: parser, confirmEmail: () => pending.promise },
  }).default;
  let view;
  try {
    act(() => { view = create(React.createElement(Screen)); });
    assert.match(JSON.stringify(view.toJSON()), /auth_confirming/);
    assert.equal(view.root.findAllByProps({ testID: 'confirmation-progress' }).length, 1);
    assert.equal(view.root.findAllByType('Button').length, 0);
  } finally { if (view) act(() => view.unmount()); }
  auth = { loading: false, user: { id: 'signed-in' } };
  try {
    act(() => { view = create(React.createElement(Screen)); });
    assert.match(JSON.stringify(view.toJSON()), /auth_already_signed_in/);
    const button = view.root.findAllByType('Button').find(b => b.props.testID === 'confirmation-recover');
    assert.equal(button.props.label, 'nav_pantry');
    act(() => button.props.onPress());
    assert.deepEqual(routes, ['/(tabs)']);
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-97 F2: the address passed from registration prefills the field and is what Resend sends; it stays editable,
// an array param uses its first value, and no param (the expired-link route) leaves the field empty.
test('confirm-email prefills the address passed by registration and sends what the field holds', async () => {
  const sent = [];
  const render = params => load('app/(auth)/confirm-email.tsx', { ...shared,
    'expo-router': { useRouter: () => ({ replace() {} }), useLocalSearchParams: () => params },
    '@/lib/email-confirmation': { resendConfirmation: async address => { sent.push(address); } },
  }).default;
  let view;
  const field = () => view.root.findByType('Input');
  try {
    act(() => { view = create(React.createElement(render({ email: 'a@example.com' }))); });
    assert.equal(field().props.value, 'a@example.com');
    const resend = () => view.root.findAllByType('Button').find(b => b.props.testID === 'confirmation-resend');
    assert.equal(resend().props.disabled, false);
    act(() => field().props.onChangeText('b@example.com'));
    await act(async () => resend().props.onPress());
    assert.deepEqual(sent, ['b@example.com']);
  } finally { if (view) act(() => view.unmount()); }
  try {
    act(() => { view = create(React.createElement(render({ email: ['c@example.com', 'd@example.com'] }))); });
    assert.equal(field().props.value, 'c@example.com');
  } finally { if (view) act(() => view.unmount()); }
  try {
    act(() => { view = create(React.createElement(render({}))); });
    assert.equal(field().props.value, '');
  } finally { if (view) act(() => view.unmount()); }
});
