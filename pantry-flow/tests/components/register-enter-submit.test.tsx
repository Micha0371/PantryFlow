import React from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// KAN-300: Enter on the password field registers like the button; earlier fields only move focus.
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
const fill = async (password = PASSWORD) => {
  await fireEvent.changeText(screen.getByTestId('register-name'), ' Ada ');
  await fireEvent.changeText(screen.getByTestId('register-email'), ' ada@example.test ');
  await fireEvent.changeText(screen.getByTestId('register-password'), password);
};

beforeEach(() => { focusMock().mockClear(); mockSignUp.mockReset(); mockReplace.mockReset(); mockSignUp.mockResolvedValue('signed_in'); });

test('Enter on the password field registers like the button', async () => {
  await render(<RegisterScreen />);
  await fill();
  expect(screen.getByTestId('register-password').props.returnKeyType).toBe('go');
  await enter('register-password');
  expect(mockSignUp).toHaveBeenCalledTimes(1);
  expect(mockSignUp).toHaveBeenCalledWith('Ada', 'ada@example.test', PASSWORD);
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
});

test('Enter with a too short password shows the refusal and sends nothing', async () => {
  await render(<RegisterScreen />);
  await fill('short');
  await enter('register-password');
  expect(mockSignUp).not.toHaveBeenCalled();
  expect(screen.queryAllByRole('alert').length).toBeGreaterThan(0);
});

test('Enter on name and email moves focus and submits nothing', async () => {
  await render(<RegisterScreen />);
  await fill();
  expect(screen.getByTestId('register-name').props.returnKeyType).toBe('next');
  expect(screen.getByTestId('register-name').props.submitBehavior).toBe('submit');
  expect(screen.getByTestId('register-email').props.returnKeyType).toBe('next');
  await enter('register-name');
  expect(focusedIds()).toEqual(['register-email']);
  await enter('register-email');
  expect(focusedIds()).toEqual(['register-email', 'register-password']);
  expect(mockSignUp).not.toHaveBeenCalled();
});

test('a second Enter while the first request is pending sends nothing', async () => {
  const request = pending();
  mockSignUp.mockReturnValue(request.promise);
  await render(<RegisterScreen />);
  await fill();
  await enter('register-password');
  await enter('register-password');
  expect(mockSignUp).toHaveBeenCalledTimes(1);
  await act(async () => { request.resolve('signed_in'); });
});

test('Enter sends nothing while the button is disabled', async () => {
  await render(<RegisterScreen />);
  await fireEvent.changeText(screen.getByTestId('register-password'), PASSWORD);
  await enter('register-password');
  expect(mockSignUp).not.toHaveBeenCalled();
  expect(screen.getByTestId('register-submit').props.accessibilityState.disabled).toBe(true);
});
