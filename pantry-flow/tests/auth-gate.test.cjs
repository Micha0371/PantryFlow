const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// Package H1 / KAN-55: the tabs and every gated route stay closed while a credential marker exists or the session is a recovery
// session, whatever else the session says (the mismatch rule can briefly publish a wrong-account session).
const theme = load('lib/theme.ts');
const gate = load('lib/credential-gate.ts');
const op = (phase, extra = {}) => ({ user_id: 'u1', session_id: 's0', email: 'u1@example.test', flow: 'recovery', phase, ...extra });

test('gateTarget: every marker phase and a recovery session close the app; only reauth_required waits at sign-in', () => {
  for (const phase of ['dispatching', 'signout_pending', 'revoked', 'reauth_cleanup', 'complete']) {
    assert.equal(gate.gateTarget(op(phase), false), 'reset', phase);
    assert.equal(gate.gateTarget(op(phase), true), 'reset', `${phase} with a recovery session`);
  }
  assert.equal(gate.gateTarget(op('reauth_required'), false), 'login');
  assert.equal(gate.gateTarget(op('reauth_required', { user_id: '', email: '' }), false), 'login', 'an unreadable marker waits at sign-in too');
  assert.equal(gate.gateTarget(null, true), 'reset');
  assert.equal(gate.gateTarget(null, false), null);
  assert.equal(gate.gateTarget(undefined, undefined), null);
});

test('gateTarget: allowChange keeps only the change screen\'s own dispatching marker (KAN-181)', () => {
  const change = (phase, extra = {}) => op(phase, { flow: 'change', ...extra });
  const allow = { allowChange: true };
  assert.equal(gate.gateTarget(change('dispatching'), false, allow), null);
  assert.equal(gate.gateTarget(change('dispatching'), false), 'reset');
  assert.equal(gate.gateTarget(change('dispatching'), false, { allowChange: false }), 'reset');
  for (const phase of ['signout_pending', 'revoked', 'reauth_cleanup', 'complete']) assert.equal(gate.gateTarget(change(phase), false, allow), 'reset', phase);
  assert.equal(gate.gateTarget(change('reauth_required'), false, allow), 'login');
  assert.equal(gate.gateTarget(op('dispatching'), false, allow), 'reset', 'the opt-in is for the change flow only');
  assert.equal(gate.gateTarget(null, true, allow), 'reset');
  assert.equal(gate.gateTarget(null, false, allow), null);
});

function mountGate(state, props = {}) {
  let mounted = 0;
  const { AuthGate } = load('components/AuthGate.tsx', {
    'react-native': { View: 'View', Text: 'Text', ActivityIndicator: 'Spinner', StyleSheet: { create: s => s } },
    'expo-router': { Redirect: 'Redirect' }, './Button': { Button: 'Button' },
    '@/hooks/useErrorAnnouncement': { useErrorAnnouncement: () => {} },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t: key => key }) },
    '@/lib/auth': { useAuth: () => ({ loading: false, error: null, session: null, credentialOp: null, recoverySession: false, retrySession: async () => {}, ...state }) },
  });
  function Private() { mounted++; return React.createElement('Private'); }
  let renderer;
  act(() => { renderer = create(React.createElement(AuthGate, props, React.createElement(Private))); });
  const redirects = renderer.root.findAllByType('Redirect').map(r => r.props.href);
  act(() => renderer.unmount());
  return { mounted, redirects };
}

const signedIn = { session: { user: { id: 'u1' } } };

test('R09: a recovery session never reaches the tabs, even with a session; it goes to the reset route', () => {
  assert.deepEqual(mountGate({ ...signedIn, recoverySession: true }, { requireSession: true }), { mounted: 0, redirects: ['/auth/reset'] });
  assert.deepEqual(mountGate({ ...signedIn, recoverySession: true }), { mounted: 0, redirects: ['/auth/reset'] });
});

test('a marker keeps the gate closed for a signed-in session; FinalSignOut and cleanup go to the reset route', () => {
  for (const phase of ['dispatching', 'signout_pending', 'revoked', 'reauth_cleanup', 'complete']) {
    assert.deepEqual(mountGate({ ...signedIn, credentialOp: op(phase) }, { requireSession: true }), { mounted: 0, redirects: ['/auth/reset'] }, phase);
  }
});

test('reauth_required goes to sign-in, also for the briefly published wrong-account session; no children mount', () => {
  assert.deepEqual(mountGate({ ...signedIn, credentialOp: op('reauth_required') }, { requireSession: true }), { mounted: 0, redirects: ['/(auth)/login'] });
  assert.deepEqual(mountGate({ session: null, credentialOp: op('reauth_required') }, { requireSession: true }), { mounted: 0, redirects: ['/(auth)/login'] });
  assert.deepEqual(mountGate({ ...signedIn, credentialOp: op('reauth_required') }), { mounted: 0, redirects: ['/(auth)/login'] });
});

test('the sign-in layout (allowReauth) shows the sign-in for reauth_required but still sends other states to the reset route', () => {
  assert.deepEqual(mountGate({ credentialOp: op('reauth_required') }, { allowReauth: true }), { mounted: 1, redirects: [] });
  assert.deepEqual(mountGate({ credentialOp: op('signout_pending') }, { allowReauth: true }), { mounted: 0, redirects: ['/auth/reset'] });
  assert.deepEqual(mountGate({ recoverySession: true, ...signedIn }, { allowReauth: true }), { mounted: 0, redirects: ['/auth/reset'] });
});

test('without a marker or a recovery session the gate is unchanged', () => {
  assert.deepEqual(mountGate(signedIn, { requireSession: true }), { mounted: 1, redirects: [] });
  assert.deepEqual(mountGate({}, { requireSession: true }), { mounted: 0, redirects: ['/(auth)/login'] });
});

function mountAuthLayout(state) {
  const { default: Layout } = load('app/(auth)/_layout.tsx', {
    react: React,
    '@/components/AuthGate': { AuthGate: ({ children, allowReauth }) => React.createElement('Gate', { allowReauth }, children) },
    'expo-router': { Stack: 'Stack', Redirect: 'Redirect' },
    '@/lib/auth': { useAuth: () => ({ loading: false, session: null, credentialOp: null, recoverySession: false, ...state }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Layout)); });
  const out = { redirects: renderer.root.findAllByType('Redirect').map(r => r.props.href), gate: renderer.root.findAllByType('Gate').length,
    allowReauth: renderer.root.findAllByType('Gate')[0]?.props.allowReauth };
  act(() => renderer.unmount());
  return out;
}

test('the sign-in layout sends a clean session to the tabs, but not a session under a marker or a recovery session', () => {
  assert.deepEqual(mountAuthLayout(signedIn), { redirects: ['/(tabs)'], gate: 0, allowReauth: undefined });
  assert.deepEqual(mountAuthLayout({ ...signedIn, credentialOp: op('reauth_required') }), { redirects: [], gate: 1, allowReauth: true });
  assert.deepEqual(mountAuthLayout({ ...signedIn, credentialOp: op('signout_pending') }), { redirects: [], gate: 1, allowReauth: true });
  assert.deepEqual(mountAuthLayout({ ...signedIn, recoverySession: true }), { redirects: [], gate: 1, allowReauth: true });
  assert.deepEqual(mountAuthLayout({}), { redirects: [], gate: 1, allowReauth: true });
});

test('the wrong-account code in auth-error is the one auth-lifecycle throws', () => {
  const lifecycle = load('lib/auth-lifecycle.ts', {
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
    './supabase-config': { supabaseConfig: () => ({ url: 'https://x.invalid', anonKey: 'k' }) },
  });
  const { signInErrorKey } = load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') });
  assert.equal(signInErrorKey(lifecycle.wrongAccountError()), 'reauth_wrong_account');
  assert.equal(signInErrorKey(new Error('other')), 'err_generic');
});

test('KAN-181: with allowChange a change marker in dispatching renders the children; without it the app goes to the reset route', () => {
  const change = { ...signedIn, credentialOp: op('dispatching', { flow: 'change' }) };
  assert.deepEqual(mountGate(change, { requireSession: true, allowChange: true }), { mounted: 1, redirects: [] });
  assert.deepEqual(mountGate(change, { requireSession: true }), { mounted: 0, redirects: ['/auth/reset'] });
  const recovery = { ...signedIn, credentialOp: op('dispatching') };
  assert.deepEqual(mountGate(recovery, { requireSession: true, allowChange: true }), { mounted: 0, redirects: ['/auth/reset'] });
});
