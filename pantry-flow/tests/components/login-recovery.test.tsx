import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// Package H1 / KAN-55: what the sign-in screen adds for password recovery. The sign-in itself is covered by tests/screens.test.cjs.
const mockSignIn = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockArm = jest.fn();
const mockDisarm = jest.fn();
const mockAnnounce = jest.fn();
const mockParams = jest.fn<Record<string, string>, []>(() => ({}));
const mockAuth = jest.fn<Record<string, unknown>, []>(() => ({}));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/lib/reauth-notice', () => ({ armReauthDone: () => mockArm(), disarmReauthDone: () => mockDisarm() }));
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: jest.fn() }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useLocalSearchParams: () => mockParams(),
  useRouter: () => ({ replace: (r: unknown) => mockReplace(r), push: (r: unknown) => mockPush(r) }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import LoginScreen from '../../app/(auth)/login';
import { en } from '../../lib/i18n/en';
import { de } from '../../lib/i18n/de';

const op = (phase: string, extra: Record<string, unknown> = {}) => ({ user_id: 'u1', session_id: 's0', email: 'ada@example.test', flow: 'recovery', phase, ...extra });
const notice = () => screen.queryByTestId('login-notice')?.props.children ?? null;

beforeEach(() => {
  for (const mock of [mockSignIn, mockReplace, mockPush, mockArm, mockDisarm, mockAnnounce]) mock.mockReset();
  mockSignIn.mockResolvedValue(undefined);
  mockParams.mockReturnValue({});
  mockAuth.mockReturnValue({ signIn: (...a: unknown[]) => mockSignIn(...a), credentialOp: null, recoverySession: false });
});

test('D-H1-2: the Forgot password link opens the request screen with the typed email', async () => {
  await render(<LoginScreen />);
  const link = screen.getByTestId('login-forgot-password');
  expect(link.props.accessibilityRole).toBe('link');
  expect(screen.getByText(en.auth_forgot_password)).toBeTruthy();
  await fireEvent.press(link);
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/(auth)/forgot-password', params: {} });
  await fireEvent.changeText(screen.getByTestId('login-email'), ' ada@example.test ');
  await fireEvent.press(link);
  expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/(auth)/forgot-password', params: { email: 'ada@example.test' } });
});

test('no message without a marker or an outcome, and no policy line (P15 stays true)', async () => {
  await render(<LoginScreen />);
  expect(notice()).toBeNull();
  expect(screen.queryByText(en.auth_password_policy)).toBeNull();
});

for (const [param, text] of [['changed', en.reset_done_changed], ['unknown', en.reset_done_unknown], ['request_new', en.reset_request_new], ['signed_out_local', en.signout_local_only], ['change_unknown', en.change_done_unknown], ['session_ended', en.change_session_ended]] as const) {
  test(`the ${param} outcome shows its text once, announced`, async () => {
    mockParams.mockReturnValue({ notice: param });
    await render(<LoginScreen />);
    expect(notice()).toBe(text);
    expect(mockAnnounce).toHaveBeenCalledTimes(1);
    expect(mockAnnounce).toHaveBeenCalledWith(text);
    // Announced once: the text itself is no live region, so TalkBack does not read it a second time.
    expect(screen.getByTestId('login-notice').props.accessibilityLiveRegion).toBeUndefined();
  });
}

test('an unknown notice parameter shows nothing', async () => {
  mockParams.mockReturnValue({ notice: 'whatever' });
  await render(<LoginScreen />);
  expect(notice()).toBeNull();
});

test('ReauthRequired shows its text with the marker address prefilled, and the marker wins over an outcome parameter', async () => {
  mockParams.mockReturnValue({ notice: 'changed' });
  mockAuth.mockReturnValue({ ...mockAuth(), credentialOp: op('reauth_required') });
  await render(<LoginScreen />);
  expect(notice()).toBe(en.reauth_required);
  expect(screen.getByTestId('login-email').props.value).toBe('ada@example.test');
});

test('an unreadable marker (no address) shows the text and prefills nothing', async () => {
  mockAuth.mockReturnValue({ ...mockAuth(), credentialOp: op('reauth_required', { user_id: '', email: '' }) });
  await render(<LoginScreen />);
  expect(notice()).toBe(en.reauth_required);
  expect(screen.getByTestId('login-email').props.value).toBe('');
});

test('the marker address does not overwrite what the user already typed', async () => {
  const view = await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-email'), 'other@example.test');
  mockAuth.mockReturnValue({ ...mockAuth(), credentialOp: op('reauth_required') });
  await view.rerender(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('other@example.test');
});

test('a wrong account shows reauth_wrong_account on the password field and does not arm the "done" notice', async () => {
  mockAuth.mockReturnValue({ ...mockAuth(), credentialOp: op('reauth_required') });
  mockSignIn.mockRejectedValue(Object.assign(new Error('x'), { code: 'PF_REAUTH_WRONG_ACCOUNT' }));
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-password'), 'secret');
  await act(async () => { void fireEvent.press(screen.getByTestId('login-submit')); });
  expect(screen.getByText(en.reauth_wrong_account)).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(mockDisarm).toHaveBeenCalled();
  expect(notice()).toBe(en.reauth_required);
});

test('a re-authentication sign-in arms the "other devices signed out" notice before it goes on to the tabs', async () => {
  mockAuth.mockReturnValue({ ...mockAuth(), credentialOp: op('reauth_required') });
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-password'), 'secret');
  await act(async () => { void fireEvent.press(screen.getByTestId('login-submit')); });
  expect(mockArm).toHaveBeenCalledTimes(1);
  expect(mockSignIn).toHaveBeenCalledWith('ada@example.test', 'secret');
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

async function signInWith(auth: Record<string, unknown>) {
  mockAuth.mockReturnValue({ ...mockAuth(), ...auth });
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-email'), 'ada@example.test');
  await fireEvent.changeText(screen.getByTestId('login-password'), 'secret');
  await act(async () => { void fireEvent.press(screen.getByTestId('login-submit')); });
}

test('an ordinary sign-in never arms the notice', async () => {
  await signInWith({});
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  expect(mockArm).not.toHaveBeenCalled();
});

test('a sign-in under an unreadable marker never arms the notice (ruling H1-6)', async () => {
  await signInWith({ credentialOp: op('reauth_required', { user_id: '', email: '' }) });
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  expect(mockArm).not.toHaveBeenCalled();
});

test('every recovery text is pinned in English and German', () => {
  const keys = ['reset_done_changed', 'reset_done_unknown', 'reauth_required', 'reauth_wrong_account', 'reset_request_new', 'auth_forgot_password'] as const;
  for (const key of keys) {
    expect(en[key].length).toBeGreaterThan(0);
    expect(de[key]).not.toBe(en[key]);
  }
  expect(de.reset_request_new).toBe('Fordere unter „Passwort vergessen?" einen neuen Link an.');
  expect(de.reauth_wrong_account).toBe('Melde dich mit dem Konto an, dessen Passwort geändert wurde.');
});

test('KAN-182: the eye inside the sign-in password field shows and hides the password without changing it', async () => {
  await render(<LoginScreen />);
  const field = screen.getByTestId('login-password');
  await fireEvent.changeText(field, ' my password ');
  const eye = screen.getByTestId('login-password-toggle');
  expect(eye.props.accessibilityRole).toBe('button');
  expect(eye.props.accessibilityLabel).toBe(en.auth_password_show);
  expect(screen.getByTestId('login-password').props.secureTextEntry).toBe(true);
  await fireEvent.press(eye);
  expect(screen.getByTestId('login-password').props.secureTextEntry).toBe(false);
  expect(screen.getByTestId('login-password-toggle').props.accessibilityLabel).toBe(en.auth_password_hide);
  expect(screen.getByTestId('login-password').props.value).toBe(' my password ');
  await fireEvent.press(screen.getByTestId('login-password-toggle'));
  expect(screen.getByTestId('login-password').props.secureTextEntry).toBe(true);
});

test('KAN-207: the email route parameter pre-fills the sign-in email (string or first of an array)', async () => {
  mockParams.mockReturnValue({ notice: 'changed', email: 'ada@example.test' });
  const view = await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('ada@example.test');
  await view.unmount();
  mockParams.mockReturnValue({ email: ['bob@example.test', 'x@example.test'] as unknown as string });
  await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('bob@example.test');
});

test('KAN-207: without an email parameter the field starts empty', async () => {
  mockParams.mockReturnValue({ notice: 'changed' });
  await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('');
});

test('KAN-207: the marker address does not overwrite a pre-filled email', async () => {
  mockParams.mockReturnValue({ email: 'param@example.test' });
  mockAuth.mockReturnValue({ signIn: (...a: unknown[]) => mockSignIn(...a), credentialOp: op('reauth_required'), recoverySession: false });
  await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('param@example.test');
});

test('KAN-207: an email parameter that arrives after mount fills an empty field and never overwrites a typed value', async () => {
  const view = await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('');
  mockParams.mockReturnValue({ email: 'late@example.test' });
  await view.rerender(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('late@example.test');
  await fireEvent.changeText(screen.getByTestId('login-email'), 'typed@example.test');
  mockParams.mockReturnValue({ email: 'other@example.test' });
  await view.rerender(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.value).toBe('typed@example.test');
});
