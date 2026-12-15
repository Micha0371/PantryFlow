import React from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// KAN-300: Enter on the last field submits like the button; Enter on an earlier field only moves focus.
const mockSignIn = jest.fn();
const mockReplace = jest.fn();
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ signIn: (...a: unknown[]) => mockSignIn(...a), credentialOp: null }) }));
jest.mock('@/lib/reauth-notice', () => ({ armReauthDone: jest.fn(), disarmReauthDone: jest.fn() }));
jest.mock('@/lib/accessibility', () => ({ announce: jest.fn(), announceError: jest.fn() }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: (r: unknown) => mockReplace(r), push: jest.fn() }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import LoginScreen from '../../app/(auth)/login';

// The jest TextInput mock shares one focus mock on its prototype; its call context says which field was focused.
const focusMock = () => (TextInput as unknown as { prototype: { focus: jest.Mock } }).prototype.focus;
const focusedIds = () => focusMock().mock.contexts.map((c: { props: { testID: string } }) => c.props.testID);

const pending = () => { let resolve!: (v?: unknown) => void; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const enter = (id: string) => act(async () => { void fireEvent(screen.getByTestId(id), 'submitEditing'); });
const fill = async (email = ' ada@example.test ', password = 'secret') => {
  await fireEvent.changeText(screen.getByTestId('login-email'), email);
  await fireEvent.changeText(screen.getByTestId('login-password'), password);
};

beforeEach(() => { focusMock().mockClear(); mockSignIn.mockReset(); mockReplace.mockReset(); mockSignIn.mockResolvedValue(undefined); });

test('Enter on the password field signs in like the button', async () => {
  await render(<LoginScreen />);
  await fill();
  await enter('login-password');
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  expect(mockSignIn).toHaveBeenCalledWith('ada@example.test', 'secret');
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('Enter shows the same error as the button when sign-in fails', async () => {
  mockSignIn.mockRejectedValue(new Error('bad'));
  await render(<LoginScreen />);
  await fill();
  await enter('login-password');
  const viaEnter = screen.queryAllByRole('alert').map(n => n.props.children);
  expect(viaEnter.length).toBeGreaterThan(0);
  expect(mockReplace).not.toHaveBeenCalled();
  mockSignIn.mockClear();
  await act(async () => { void fireEvent.press(screen.getByTestId('login-submit')); });
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  expect(screen.queryAllByRole('alert').map(n => n.props.children)).toEqual(viaEnter);
});

test('the key types: next with submit behaviour on email, go on password', async () => {
  await render(<LoginScreen />);
  expect(screen.getByTestId('login-email').props.returnKeyType).toBe('next');
  expect(screen.getByTestId('login-email').props.submitBehavior).toBe('submit');
  expect(screen.getByTestId('login-password').props.returnKeyType).toBe('go');
});

test('Enter on the email field submits nothing and focuses the password field', async () => {
  await render(<LoginScreen />);
  await fill();
  await enter('login-email');
  expect(mockSignIn).not.toHaveBeenCalled();
  expect(focusedIds()).toEqual(['login-password']);
});

test('a second Enter while the first sign-in is pending sends nothing, even with a tap', async () => {
  const request = pending();
  mockSignIn.mockReturnValue(request.promise);
  await render(<LoginScreen />);
  await fill();
  await enter('login-password');
  await enter('login-password');
  await act(async () => { void fireEvent.press(screen.getByTestId('login-submit')); });
  expect(mockSignIn).toHaveBeenCalledTimes(1);
  await act(async () => { request.resolve(); });
  expect(mockReplace).toHaveBeenCalledTimes(1);
});

test('Enter sends nothing while the button is disabled', async () => {
  await render(<LoginScreen />);
  await fireEvent.changeText(screen.getByTestId('login-email'), 'ada@example.test');
  await enter('login-password');
  expect(mockSignIn).not.toHaveBeenCalled();
});
