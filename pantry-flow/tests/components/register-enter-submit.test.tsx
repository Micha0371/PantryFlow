import React from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AuthApiError } from '@supabase/supabase-js';

// KAN-300: Enter on the last field registers like the button; earlier fields only move focus.
// KAN-329: the last field repeats the password, and a mismatch is refused before anything is sent.
const mockSignUp = jest.fn();
const mockReplace = jest.fn();
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ signUp: (...a: unknown[]) => mockSignUp(...a) }) }));
jest.mock('@/lib/accessibility', () => ({ announce: jest.fn(), announceError: jest.fn() }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useRouter: () => ({ replace: (r: unknown) => mockReplace(r), push: jest.fn() }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import RegisterScreen from '../../app/(auth)/register';

// The jest TextInput mock shares one focus mock on its prototype; its call context says which field was focused.
const focusMock = () => (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
const focusedIds = () => focusMock().mock.contexts.map((c: { props: { testID: string } }) => c.props.testID);

const pending = () => { let resolve!: (v?: unknown) => void; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const enter = (id: string) => act(async () => { void fireEvent(screen.getByTestId(id), 'submitEditing'); });
const PASSWORD = 'a-long-enough-passphrase-1';
const fill = async (password = PASSWORD, repeat = password) => {
  await fireEvent.changeText(screen.getByTestId('register-name'), ' Ada ');
  await fireEvent.changeText(screen.getByTestId('register-email'), ' ada@example.test ');
  await fireEvent.changeText(screen.getByTestId('register-password'), password);
  await fireEvent.changeText(screen.getByTestId('register-repeat'), repeat);
};

beforeEach(() => { focusMock().mockClear(); mockSignUp.mockReset(); mockReplace.mockReset(); mockSignUp.mockResolvedValue('signed_in'); });

test('Enter on the repeat field registers like the button', async () => {
  await render(<RegisterScreen />);
  await fill();
  expect(screen.getByTestId('register-repeat').props.returnKeyType).toBe('go');
  await enter('register-repeat');
  expect(mockSignUp).toHaveBeenCalledTimes(1);
  expect(mockSignUp).toHaveBeenCalledWith('Ada', 'ada@example.test', PASSWORD);
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('Enter with a too short password shows the refusal and sends nothing', async () => {
  await render(<RegisterScreen />);
  await fill('short');
  await enter('register-repeat');
  expect(mockSignUp).not.toHaveBeenCalled();
  expect(screen.queryAllByRole('alert').length).toBeGreaterThan(0);
});

test('Enter on name, email and password moves focus and submits nothing', async () => {
  await render(<RegisterScreen />);
  await fill();
  expect(screen.getByTestId('register-name').props.returnKeyType).toBe('next');
  expect(screen.getByTestId('register-name').props.submitBehavior).toBe('submit');
  expect(screen.getByTestId('register-email').props.returnKeyType).toBe('next');
  await enter('register-name');
  expect(focusedIds()).toEqual(['register-email']);
  await enter('register-email');
  expect(focusedIds()).toEqual(['register-email', 'register-password']);
  expect(screen.getByTestId('register-password').props.returnKeyType).toBe('next');
  expect(screen.getByTestId('register-password').props.submitBehavior).toBe('submit');
  await enter('register-password');
  expect(focusedIds()).toEqual(['register-email', 'register-password', 'register-repeat']);
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('a second Enter while the first request is pending sends nothing', async () => {
  const request = pending();
  mockSignUp.mockReturnValue(request.promise);
  await render(<RegisterScreen />);
  await fill();
  await enter('register-repeat');
  await enter('register-repeat');
  expect(mockSignUp).toHaveBeenCalledTimes(1);
  await act(async () => { request.resolve('signed_in'); });
});

test('Enter sends nothing while the button is disabled', async () => {
  await render(<RegisterScreen />);
  await fireEvent.changeText(screen.getByTestId('register-password'), PASSWORD);
  await enter('register-repeat');
  expect(mockSignUp).not.toHaveBeenCalled();
  expect(screen.getByTestId('register-submit').props.accessibilityState.disabled).toBe(true);
});

const MISMATCH = "The passwords don't match.";
const submit = () => fireEvent.press(screen.getByTestId('register-submit'));

test('KAN-329: the repeat field is hidden, marked as a new password and has its own eye', async () => {
  await render(<RegisterScreen />);
  await fill();
  const repeat = () => screen.getByTestId('register-repeat').props;
  expect(repeat().accessibilityLabel).toBe('Repeat password');
  expect(repeat().secureTextEntry).toBe(true);
  expect(repeat().autoComplete).toBe('new-password');
  expect(repeat().textContentType).toBe('newPassword');
  expect(repeat().autoCorrect).toBe(false);
  expect(repeat().autoCapitalize).toBe('none');
  await fireEvent.press(screen.getByTestId('register-repeat-toggle'));
  expect(repeat().secureTextEntry).toBe(false);
  expect(repeat().value).toBe(PASSWORD);
  expect(screen.getByTestId('register-password').props.secureTextEntry).toBe(true);
});

test.each([
  ['a typing error', `${PASSWORD}x`],
  ['a trailing space', `${PASSWORD} `],
  ['another case', PASSWORD.toUpperCase()],
])('KAN-329: a repeat with %s is refused and sends nothing', async (_name, repeat) => {
  await render(<RegisterScreen />);
  await fill(PASSWORD, repeat);
  await submit();
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  expect(mockSignUp).not.toHaveBeenCalled();
});

test.each(['register-password', 'register-repeat'])('KAN-329: typing in %s clears the mismatch, and matching entries register', async id => {
  await render(<RegisterScreen />);
  await fill(id === 'register-password' ? `${PASSWORD}x` : PASSWORD, id === 'register-password' ? PASSWORD : `${PASSWORD}x`);
  await submit();
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId(id), PASSWORD);
  expect(screen.queryByText(MISMATCH)).toBeNull();
  await submit();
  expect(mockSignUp).toHaveBeenCalledTimes(1);
  expect(mockSignUp).toHaveBeenCalledWith('Ada', 'ada@example.test', PASSWORD);
});

test('KAN-329: the password policy is explained before the mismatch, and only one message shows', async () => {
  await render(<RegisterScreen />);
  await fill(PASSWORD, 'other');
  await submit();
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('register-password'), 'short');
  await submit();
  expect(screen.queryByText(MISMATCH)).toBeNull();
  expect(screen.getByText('10 more characters needed')).toBeTruthy();
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('KAN-329: a malformed email is explained before the mismatch, and only one message shows', async () => {
  await render(<RegisterScreen />);
  await fill(PASSWORD, `${PASSWORD}x`);
  await submit();
  expect(screen.getByText(MISMATCH)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('register-email'), 'name.example.test');
  await submit();
  expect(screen.queryByText(MISMATCH)).toBeNull();
  expect(screen.getByText('Enter a valid email address, like name@example.com.')).toBeTruthy();
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('KAN-329: the button stays disabled until the repeat is filled', async () => {
  await render(<RegisterScreen />);
  await fill(PASSWORD, '');
  expect(screen.getByTestId('register-submit').props.accessibilityState.disabled).toBe(true);
  await enter('register-repeat');
  expect(mockSignUp).not.toHaveBeenCalled();
});

// KAN-344: what the form shows after a refused or failed sign-up, and without a name.
const INVALID_EMAIL = 'Enter a valid email address, like name@example.com.';
const buttonState = () => screen.getByTestId('register-submit').props.accessibilityState;

test('KAN-344: after a failed sign-up the button is no longer busy and can be pressed again', async () => {
  mockSignUp.mockRejectedValueOnce(new Error('refused'));
  await render(<RegisterScreen />);
  await fill();
  await submit();
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(buttonState()).toEqual({ disabled: false, busy: false });
  expect(screen.getByText('Create Account')).toBeTruthy();
  await submit();
  expect(mockSignUp).toHaveBeenCalledTimes(2);
});

test.each([['no name', ''], ['a name of spaces only', '   ']])('KAN-344: with %s the button stays disabled and sends nothing', async (_case, name) => {
  await render(<RegisterScreen />);
  await fill();
  await fireEvent.changeText(screen.getByTestId('register-name'), name);
  expect(buttonState().disabled).toBe(true);
  await submit();
  await enter('register-repeat');
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('KAN-344: an email message from the server is gone when the next attempt fails for another reason', async () => {
  mockSignUp
    .mockRejectedValueOnce(new AuthApiError('refused', 400, 'validation_failed'))
    .mockRejectedValueOnce(new Error('refused'));
  await render(<RegisterScreen />);
  await fill();
  await submit();
  expect(screen.getByText(INVALID_EMAIL)).toBeTruthy();
  await submit();
  expect(mockSignUp).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(INVALID_EMAIL)).toBeNull();
});
