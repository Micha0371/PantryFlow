const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-96 H1 (auth) and H2: keyboard-safe sign-in/registration, aligned confirmation views.
const theme = load('lib/theme.ts');
const t = key => key;
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

function stubs(os, overlap) {
  const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
      KeyboardAvoidingView: 'KeyboardAvoidingView', ActivityIndicator: 'Spinner', Platform: { OS: os },
      StyleSheet: { create: s => s } };
  return {
    'react-native': native,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { Link: 'Link', useRouter: () => ({ replace: () => {} }), useLocalSearchParams: () => ({}) },
    '@/lib/accessibility': { announce: () => {}, announceError: () => {} },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/BrandHeader': { BrandHeader: 'BrandHeader' }, '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => overlap },
    '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/lib/auth-error': load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') }),
    '@/lib/email-shape': load('lib/email-shape.ts'),
    '@/lib/password-policy': load('lib/password-policy.ts'),
    '@/lib/password-rejection-text': load('lib/password-rejection-text.ts'),
    '@/components/NewPasswordField': load('components/NewPasswordField.tsx', { 'react-native': native, '@/lib/theme': theme,
      '@/components/Input': { Input: 'Input' }, '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/lib/accessibility': { announce: () => {} },
      '@/lib/password-policy': load('lib/password-policy.ts') }),
    '@/lib/email-confirmation': { confirmationCode: () => null, confirmEmail: async () => {}, resendConfirmation: async () => {} },
    '@/lib/auth': { useAuth: () => ({ signIn: async () => {}, signUp: async () => 'confirmation_required',
      loading: false, session: null, user: { email: 'a@example.com' }, credentialOp: null, recoverySession: true, refreshCredentialOp: async () => {} }) },
    '@/lib/password-recovery': { RESET_RESEND_COOLDOWN_MS: 60000, requestPasswordReset: async () => 'sent', resetCooldownUntil: async () => null, exchangeRecoveryLink: async () => 'invalid',
      resumeFinalSignOut: async () => {}, resumeReauthCleanup: async () => {}, signOutLocal: async () => {}, updateRecoveredPassword: async () => 'rejected_weak' },
    '@/components/ActiveSessionBlock': { ActiveSessionBlock: 'ActiveSessionBlock' }, '@/components/StillSavingHint': { StillSavingHint: 'StillSavingHint' },
    '@/lib/auth-session': { sessionStall: { pending: () => false, subscribe: () => () => {} } },
    '@/hooks/useStillSaving': { useStillSaving: () => false }, '@/lib/reauth-notice': { armReauthDone: () => {} },
  };
}

function mount(file, os = 'android', overlap = 240) {
  const { default: Screen } = load(file, stubs(os, overlap));
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  return renderer;
}

// KAN-184: the ScrollView frame, not its content, stops above the keyboard, so Android's
// focus scroll sees a field behind the keyboard as hidden and scrolls it into view.
for (const file of ['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/forgot-password.tsx', 'app/auth/reset.tsx']) {
  test(`${file}: the keyboard overlap shrinks the ScrollView frame on Android, never its content padding`, () => {
    const android = mount(file, 'android', 300);
    const ios = mount(file, 'ios', 300);
    const closed = mount(file, 'android', 0);
    try {
      const frame = r => flat(r.root.findByType('ScrollView').props.style);
      const content = r => flat(r.root.findByType('ScrollView').props.contentContainerStyle);
      assert.equal(frame(android).marginBottom, 300);
      assert.equal(content(android).paddingBottom, theme.formLayout.paddingBottom, 'content padding is the base value only');
      assert.ok(!frame(ios).marginBottom, 'iOS applies no overlap to the frame');
      assert.equal(content(ios).paddingBottom, theme.formLayout.paddingBottom);
      assert.ok(!frame(closed).marginBottom, 'keyboard closed: no frame inset');
      assert.equal(content(closed).paddingBottom, theme.formLayout.paddingBottom);
      assert.equal(ios.root.findByType('KeyboardAvoidingView').props.behavior, 'padding');
    } finally { act(() => { android.unmount(); ios.unmount(); closed.unmount(); }); }
  });
}

// KAN-184 (CI evidence, 3-button navigation): the frame must end exactly at the keyboard top. The
// real hook measures the element passed as its ref; SafeAreaView pads its bottom by the inset, so
// a ref on the SafeAreaView itself would count that inset twice. Window 1920 px high, the
// SafeAreaView fills it, every other View sits inside the bottom padding.
const WINDOW_H = 1920;
for (const file of ['app/(auth)/login.tsx', 'app/(auth)/register.tsx', 'app/(auth)/forgot-password.tsx']) {
  for (const inset of [0, 126]) { // 0 dp (gesture navigation) and 48 dp * 2.625 (3-button navigation)
    test(`${file}: with a bottom inset of ${inset} px the ScrollView frame ends at the keyboard top`, () => {
      const keyboardTop = 1020;
      const listeners = [];
      const Keyboard = { isVisible: () => false, metrics: () => undefined,
        addListener: (name, cb) => { const l = { name, cb }; listeners.push(l); return { remove: () => listeners.splice(listeners.indexOf(l), 1) }; } };
      const AppState = { addEventListener: () => ({ remove: () => {} }) };
      const base = stubs('android', 0);
      const native = { ...base['react-native'], Keyboard, AppState };
      const { default: Screen } = load(file, { ...base, 'react-native': native,
        '@/hooks/useKeyboardOverlap': load('hooks/useKeyboardOverlap.ts', { 'react-native': native }) });
      const bottomOf = el => (el.type === 'SafeAreaView' ? WINDOW_H : WINDOW_H - inset);
      let r;
      act(() => { r = create(React.createElement(Screen), { createNodeMock: el => ({ measureInWindow: cb => cb(0, 0, 1080, bottomOf(el)) }) }); });
      try {
        act(() => listeners.filter(l => l.name === 'keyboardDidShow').forEach(l => l.cb({ endCoordinates: { screenY: keyboardTop } })));
        const scroll = r.root.findByType('ScrollView');
        const mb = flat(scroll.props.style).marginBottom || 0;
        // The ScrollView's parent chain ends at the SafeAreaView's content box (inside the inset).
        assert.equal(WINDOW_H - inset - mb, keyboardTop);
      } finally { act(() => r.unmount()); }
    });
  }
}

async function registered() {
  const r = mount('app/(auth)/register.tsx', 'ios', 0);
  const inputs = r.root.findAllByType('Input');
  act(() => { inputs[0].props.onChangeText('Alice'); inputs[1].props.onChangeText('a@example.com'); inputs[2].props.onChangeText('milk and eggs on tuesday'); inputs[3].props.onChangeText('milk and eggs on tuesday'); });
  await act(async () => r.root.findByType('Button').props.onPress());
  return r;
}

test('the post-registration view stacks message, Resend and Go to sign in with gap 12, Resend first', async () => {
  const r = await registered();
  try {
    const container = r.root.findByType('SafeAreaView').findByType('View');
    assert.equal(flat(container.props.style).gap, theme.spacing.md);
    assert.equal(theme.spacing.md, 12);
    const order = container.children.map(c => c.props.testID || c.props.label || c.props.children);
    assert.deepEqual(order, ['auth_check_email_title', 'auth_check_email_message',
      'register-resend-confirmation', 'auth_go_to_login']);
    const buttons = r.root.findAllByType('Button');
    assert.equal(buttons[0].props.testID, 'register-resend-confirmation');
    assert.equal(buttons[1].props.label, 'auth_go_to_login');
    assert.equal(buttons[1].props.testID, undefined);
  } finally { act(() => r.unmount()); }
});

test("the post-registration title spacing equals confirm-email's", async () => {
  const r = await registered();
  const c = mount('app/(auth)/confirm-email.tsx', 'ios', 0);
  try {
    const regTitle = flat(r.root.findAllByType('Text').find(n => n.props.children === 'auth_check_email_title').props.style);
    const confTitle = flat(c.root.findAllByType('Text').find(n => n.props.children === 'auth_check_email_title').props.style);
    assert.deepEqual(regTitle, confTitle);
    const regC = flat(r.root.findByType('SafeAreaView').findByType('View').props.style);
    const confC = flat(c.root.findByType('ScrollView').props.contentContainerStyle);
    for (const k of ['paddingHorizontal', 'paddingTop', 'paddingBottom', 'gap']) assert.equal(regC[k], confC[k], k);
  } finally { act(() => { r.unmount(); c.unmount(); }); }
});

test('Go to sign in uses the secondary variant on all three confirmation screens', async () => {
  const r = await registered();
  const c = mount('app/(auth)/confirm-email.tsx', 'ios', 0);
  const cb = load('app/auth/callback.tsx', { ...stubs('ios', 0),
    '@/lib/auth': { useAuth: () => ({ loading: false, user: null }) } }).default;
  let k;
  act(() => { k = create(React.createElement(cb)); }); // no code: the invalid phase shows the actions
  try {
    const login = (root, id) => id ? root.findByProps({ testID: id }) : root.findAllByType('Button').find(b => b.props.label === 'auth_go_to_login');
    for (const [root, id] of [[r.root, null], [c.root, 'confirmation-back-login'], [k.root, 'confirmation-login']]) {
      const b = login(root, id);
      assert.equal(b.props.variant, 'secondary');
      assert.equal(b.props.label, 'auth_go_to_login');
    }
    assert.notEqual(r.root.findByProps({ testID: 'register-resend-confirmation' }).props.variant, 'secondary');
    assert.notEqual(c.root.findByProps({ testID: 'confirmation-resend' }).props.variant, 'secondary');
  } finally { act(() => { r.unmount(); c.unmount(); k.unmount(); }); }
});

// KAN-187: prompt and link wrap at large font sizes; the link keeps a 48 dp target.
for (const [file, id] of [['app/(auth)/login.tsx', 'go-register'], ['app/(auth)/register.tsx', 'go-login'], ['app/(auth)/forgot-password.tsx', 'forgot-back-to-login']]) {
  test(`${file}: the ${id} row wraps, centres and its link is at least 48 dp tall`, () => {
    const r = mount(file, 'android', 0);
    try {
      const link = r.root.findByProps({ testID: id });
      let row = link.parent;
      while (row.type !== 'View') row = row.parent;
      const rowStyle = flat(row.props.style);
      assert.equal(rowStyle.flexDirection, 'row');
      assert.equal(rowStyle.flexWrap, 'wrap');
      assert.equal(rowStyle.alignItems, 'center');
      assert.equal(rowStyle.justifyContent, 'center');
      assert.ok(rowStyle.marginTop > 0, 'the row keeps its top margin');
      const linkStyle = flat(link.props.style);
      assert.ok(linkStyle.minHeight >= 48, 'link target is at least 48 dp');
      assert.equal(linkStyle.justifyContent, 'center');
    } finally { act(() => r.unmount()); }
  });
}

// KAN-97 F2: Resend on the check-email view carries the address just registered, so the confirm-email form does not ask for it again.
test('the post-registration Resend opens confirm-email with the registered address (trimmed)', async () => {
  const routes = [];
  const base = stubs('ios', 0);
  const { default: Screen } = load('app/(auth)/register.tsx', { ...base,
    'expo-router': { ...base['expo-router'], useRouter: () => ({ replace: route => routes.push(route) }) } });
  let r;
  act(() => { r = create(React.createElement(Screen)); });
  try {
    const inputs = r.root.findAllByType('Input');
    act(() => { inputs[0].props.onChangeText('Alice'); inputs[1].props.onChangeText('  a@example.com '); inputs[2].props.onChangeText('milk and eggs on tuesday'); inputs[3].props.onChangeText('milk and eggs on tuesday'); });
    await act(async () => r.root.findByType('Button').props.onPress());
    act(() => r.root.findByProps({ testID: 'register-resend-confirmation' }).props.onPress());
    assert.deepEqual(routes, [{ pathname: '/(auth)/confirm-email', params: { email: 'a@example.com' } }]);
  } finally { act(() => r.unmount()); }
});
