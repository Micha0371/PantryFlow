'use strict';
// KAN-97 (UX-07, first-use part; F1 task 4): sign-in and registration hints, the resend row, the name
// hint, the pantry empty state's second button and the Add Item optional-fields hint.
const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

const theme = load('lib/theme.ts');
const { en } = load('lib/i18n/en.ts');
const { de } = load('lib/i18n/de.ts');
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', ActivityIndicator: 'Spinner',
  KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' }, StyleSheet: { create: s => s } };

const APPROVED = {
  auth_login_title: ['Sign in', 'Anmelden'],
  auth_login_hint: ['Enter your email and password to sign in.', 'Gib deine E-Mail und dein Passwort ein, um dich anzumelden.'],
  auth_register_hint: ['Fill in all fields to create your account.', 'Füll alle Felder aus, um dein Konto zu erstellen.'],
  auth_password_repeat: ['Repeat password', 'Passwort wiederholen'],
  auth_password_mismatch: ["The passwords don't match.", 'Die Passwörter stimmen nicht überein.'],
  auth_resend_prompt: ['Registered but not confirmed yet?', 'Registriert, aber noch nicht bestätigt?'],
  auth_name_hint: ["Saved with your account. Other users don't see it.", 'Wird mit deinem Konto gespeichert. Andere Nutzer sehen ihn nicht.'],
  empty_pantry_title: ['Your pantry is empty', 'Dein Vorrat ist leer'],
  empty_pantry_subtitle: ['Add what you have at home, or start with your shopping list.', 'Füge hinzu, was du zu Hause hast, oder fang mit deiner Einkaufsliste an.'],
  empty_pantry_shopping_cta: ['Go to shopping list', 'Zur Einkaufsliste'],
  item_optional_hint: ['Category and location are optional.', 'Kategorie und Lagerort sind optional.'],
  // KAN-97 F1 (owner wording A, 2026-12-25): the web deletion link no longer reads like the in-app "Delete account in the app".
  settings_delete_account: ['Account deletion (website)', 'Kontolöschung (Website)'],
};

test('the approved first-use texts are pinned in English and German', () => {
  for (const [key, [english, german]] of Object.entries(APPROVED)) {
    if (key === 'empty_pantry_title') { assert.equal(en[key], english, key); continue; } // title unchanged; Maestro asserts it
    assert.equal(en[key], english, `en.${key}`);
    assert.equal(de[key], german, `de.${key}`);
  }
});

function authStubs(extra = {}) {
  const t = key => en[key];
  return {
    'react-native': native, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useLocalSearchParams: () => ({}), Link: ({ children }) => children, useRouter: () => ({ replace: () => {} }) },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/BrandHeader': { BrandHeader: 'BrandHeader' }, '@/components/Button': { Button: 'Button' },
    '@/components/Input': { Input: 'Input' },
    '@/components/NewPasswordField': { NewPasswordField: 'NewPasswordField', newPasswordMessage: () => '' },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/lib/auth-error': load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') }),
    '@/lib/email-shape': load('lib/email-shape.ts'), '@/lib/password-policy': load('lib/password-policy.ts'),
    '@/lib/auth': { useAuth: () => ({ signIn: async () => {}, signUp: async () => 'signed_in' }) },
    ...extra,
  };
}
function mount(file, stubs = authStubs()) {
  const { default: Screen } = load(file, stubs);
  let r;
  act(() => { r = create(React.createElement(Screen)); });
  return r;
}
const byId = (r, id) => r.root.findAll(n => n.props.testID === id && typeof n.type !== 'undefined')
  .filter(n => n.type === 'Button' || n.type === 'Text' || n.type === 'Pressable' || n.type === 'View' || n.type === 'Input' || n.type === 'NewPasswordField');
const typeInto = (r, id, value) => act(() => byId(r, id)[0].props.onChangeText(value));

test('sign-in: the hint shows with the disabled button, is its accessibilityHint, and goes away when enabled', () => {
  const r = mount('app/(auth)/login.tsx');
  try {
    assert.equal(byId(r, 'login-submit')[0].props.disabled, true);
    assert.equal(byId(r, 'login-submit')[0].props.accessibilityHint, en.auth_login_hint);
    const hint = byId(r, 'login-hint');
    assert.equal(hint.length, 1);
    assert.equal(hint[0].props.children, en.auth_login_hint);
    // The visible copy is hidden from TalkBack and VoiceOver: it is read once, with the button.
    assert.equal(hint[0].props.importantForAccessibility, 'no-hide-descendants');
    assert.equal(hint[0].props.accessibilityElementsHidden, true);

    typeInto(r, 'login-email', 'a@b.co');
    assert.equal(byId(r, 'login-hint').length, 1, 'still disabled without a password');
    typeInto(r, 'login-password', 'x');
    assert.equal(byId(r, 'login-submit')[0].props.disabled, false);
    assert.equal(byId(r, 'login-submit')[0].props.accessibilityHint, undefined);
    assert.equal(byId(r, 'login-hint').length, 0);

    typeInto(r, 'login-password', '');
    assert.equal(byId(r, 'login-hint').length, 1, 'the hint returns when the button disables again');
  } finally { act(() => r.unmount()); }
});

test('sign-in: the title is Sign in and the resend link has its own row with a prompt and a 48 dp target', () => {
  const r = mount('app/(auth)/login.tsx');
  try {
    assert.ok(r.root.findAllByType('Text').some(n => n.props.children === en.auth_login_title));
    assert.equal(en.auth_login_title, 'Sign in');
    const register = byId(r, 'go-register')[0];
    const resend = byId(r, 'login-resend-confirmation')[0];
    assert.equal(flat(resend.props.style).minHeight, 48);
    const row = byId(r, 'login-resend-row')[0];
    const registerRow = r.root.findAll(n => n.type === 'View' && n.findAll(c => c === register).length > 0 && n !== row)
      .at(-1);
    assert.ok(registerRow, 'the "Create one" row exists');
    assert.equal(registerRow.findAll(c => c.props.testID === 'login-resend-confirmation').length, 0, 'the resend link is not in the Create-one row');
    assert.ok(row.findAll(c => c.props.testID === 'login-resend-confirmation').length > 0);
    const texts = row.findAllByType('Text').map(n => n.props.children);
    assert.equal(texts[0].join('').trim(), en.auth_resend_prompt);
    assert.equal(texts.at(-1), en.auth_resend_confirmation);
    const rowStyle = flat(row.props.style);
    assert.equal(rowStyle.flexWrap, 'wrap', 'prompt and link wrap at the largest font scale');
  } finally { act(() => r.unmount()); }
});

test('registration: the hint follows the disabled state of Create Account and is read once, with the button', () => {
  const r = mount('app/(auth)/register.tsx');
  try {
    const submit = () => byId(r, 'register-submit')[0];
    assert.equal(submit().props.disabled, true);
    assert.equal(submit().props.accessibilityHint, en.auth_register_hint);
    const hint = byId(r, 'register-hint');
    assert.equal(hint.length, 1);
    assert.equal(hint[0].props.children, en.auth_register_hint);
    assert.equal(hint[0].props.importantForAccessibility, 'no-hide-descendants');
    assert.equal(hint[0].props.accessibilityElementsHidden, true);

    typeInto(r, 'register-name', 'Mia');
    typeInto(r, 'register-email', 'a@b.co');
    assert.equal(byId(r, 'register-hint').length, 1, 'a missing password keeps it disabled');
    typeInto(r, 'register-password', 'x');
    assert.equal(submit().props.disabled, true, 'a missing repeat keeps it disabled');
    typeInto(r, 'register-repeat', 'x');
    assert.equal(submit().props.disabled, false);
    assert.equal(submit().props.accessibilityHint, undefined);
    assert.equal(byId(r, 'register-hint').length, 0);
  } finally { act(() => r.unmount()); }
});

test('registration: the Name field carries the name hint', () => {
  const r = mount('app/(auth)/register.tsx');
  try {
    assert.equal(byId(r, 'register-name')[0].props.hint, en.auth_name_hint);
    assert.equal(byId(r, 'register-email')[0].props.hint, undefined);
  } finally { act(() => r.unmount()); }
});

test('Input renders its hint once under the field, below the input and above any error', () => {
  const { Input } = load('components/Input.tsx', {
    'react-native': { ...native, TextInput: 'TextInput' }, '@/lib/theme': theme,
    './InlineError': { InlineError: 'InlineError' }, '@/lib/accessibility': { announceError: () => {} },
  });
  let r;
  act(() => { r = create(React.createElement(Input, { label: 'Name', hint: 'About it', error: 'bad', value: '' })); });
  try {
    const texts = r.root.findAllByType('Text').map(n => n.props.children);
    assert.deepEqual(texts, ['Name', 'About it']);
    const names = r.root.findAll(n => typeof n.type === 'string').map(n => n.type);
    assert.ok(names.indexOf('TextInput') < names.lastIndexOf('Text'), 'the hint renders after the input');
    assert.ok(names.lastIndexOf('Text') < names.indexOf('InlineError'), 'and before the error');
  } finally { act(() => r.unmount()); }
});

test('Button hands its accessibilityHint to the pressable (TalkBack reads it with the button)', () => {
  const { Button } = load('components/Button.tsx', { 'react-native': native, '@/lib/theme': theme, './footer-fit': load('components/footer-fit.ts') });
  let r;
  act(() => { r = create(React.createElement(Button, { label: 'Go', onPress() {}, disabled: true, accessibilityHint: 'Why' })); });
  try {
    assert.equal(r.root.findByType('Pressable').props.accessibilityHint, 'Why');
  } finally { act(() => r.unmount()); }
});

test('EmptyState: the secondary button is optional, has its testID and presses through', () => {
  const { EmptyState } = load('components/EmptyState.tsx', { 'react-native': native, './Button': { Button: 'Button' }, '@/lib/theme': theme });
  let pressed = 0;
  let r;
  act(() => { r = create(React.createElement(EmptyState, { title: 'T', ctaLabel: 'A', onCtaPress() {}, secondaryLabel: 'B', onSecondaryPress: () => { pressed++; } })); });
  try {
    const secondary = r.root.findByProps({ testID: 'empty-state-secondary' });
    assert.equal(secondary.props.label, 'B');
    assert.equal(secondary.props.variant, 'secondary');
    secondary.props.onPress();
    assert.equal(pressed, 1);
    assert.equal(r.root.findByProps({ testID: 'empty-state-cta' }).props.label, 'A');
  } finally { act(() => r.unmount()); }
  act(() => { r = create(React.createElement(EmptyState, { title: 'T', ctaLabel: 'A', onCtaPress() {} })); });
  try {
    assert.equal(r.root.findAllByProps({ testID: 'empty-state-secondary' }).length, 0);
  } finally { act(() => r.unmount()); }
});
