import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// KAN-217 (UX-68): Sign Out asks for confirmation first; only the confirm action signs out.
const mockSignOut = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { email: 'ada@example.test' }, signOut: () => mockSignOut(), deletion: { open: jest.fn() } }),
}));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ locale: 'en', setLocale: jest.fn(), t: (key: string) => en[key] ?? key }) };
});
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: (r: unknown) => mockReplace(r), push: (r: unknown) => mockPush(r) }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));
jest.mock('@/hooks/useOpenLegalPage', () => ({ useOpenLegalPage: () => ({ open: jest.fn(), failed: false }) }));
jest.mock('@/lib/profile-language', () => ({
  clearPendingLanguage: jest.fn(), noteLanguageChoice: jest.fn(), saveProfileLanguage: jest.fn(), setPendingLanguage: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import SettingsScreen from '../../app/(tabs)/settings';
import { en } from '../../lib/i18n/en';

type Btn = { text: string; style?: string; onPress?: () => void };
let alertSpy: jest.SpyInstance;
const lastDialog = () => {
  const call = alertSpy.mock.calls[alertSpy.mock.calls.length - 1];
  return { title: call[0] as string, message: call[1] as string, buttons: call[2] as Btn[], options: call[3] as { cancelable?: boolean; onDismiss?: () => void } };
};

beforeEach(() => {
  mockSignOut.mockReset();
  mockReplace.mockReset();
  mockPush.mockReset();
  mockSignOut.mockResolvedValue('remote');
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

const tap = () => fireEvent.press(screen.getByTestId('settings-signout'));

test('tapping Sign Out opens the confirmation and does not sign out', async () => {
  await render(<SettingsScreen />);
  await tap();
  expect(alertSpy).toHaveBeenCalledTimes(1);
  const d = lastDialog();
  expect(d.title).toBe('Sign out?');
  expect(d.message).toBe('To sign in again, you need your email and password.');
  expect(d.buttons.map(b => b.text)).toEqual([en.common_cancel, en.auth_logout]);
  expect(d.buttons[0].style).toBe('cancel');
  expect(d.options.cancelable).toBe(true);
  expect(mockSignOut).not.toHaveBeenCalled();
});

test('confirm signs out once and navigates to login', async () => {
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().buttons[1].onPress?.(); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
});

test('a local-only sign-out carries the notice', async () => {
  mockSignOut.mockResolvedValue('local');
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().buttons[1].onPress?.(); });
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'signed_out_local' } });
});

test('KAN-181: the Change password row sits in the Account section directly above Sign Out and pushes the route', async () => {
  await render(<SettingsScreen />);
  const row = screen.getByTestId('settings-change-password');
  expect(row.props.accessibilityLabel).toBe(en.settings_change_password);
  const ids = screen.getAllByTestId(/^settings-(change-password|signout)$/).map(node => node.props.testID);
  expect(ids).toEqual(['settings-change-password', 'settings-signout']);
  await fireEvent.press(row);
  expect(mockPush).toHaveBeenCalledWith('/change-password');
  expect(alertSpy).not.toHaveBeenCalled();
});

test('a rejected sign-out shows err_signout and stays', async () => {
  mockSignOut.mockRejectedValue(new Error('x'));
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().buttons[1].onPress?.(); });
  expect(screen.getByText(en.err_signout)).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalled();
});

test('Cancel changes nothing and a later tap opens the dialog again', async () => {
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().buttons[0].onPress?.(); });
  expect(mockSignOut).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  await tap();
  expect(alertSpy).toHaveBeenCalledTimes(2);
});

test('dismissing the dialog (Back) changes nothing and a later tap opens it again', async () => {
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().options.onDismiss?.(); });
  expect(mockSignOut).not.toHaveBeenCalled();
  await tap();
  expect(alertSpy).toHaveBeenCalledTimes(2);
});

test('two taps before answering open one dialog', async () => {
  await render(<SettingsScreen />);
  await tap();
  await tap();
  expect(alertSpy).toHaveBeenCalledTimes(1);
});

test('no second dialog while a confirmed sign-out runs, and it signs out once', async () => {
  let finish: (v: string) => void = () => {};
  mockSignOut.mockReturnValue(new Promise<string>(r => { finish = r; }));
  await render(<SettingsScreen />);
  await tap();
  await act(async () => { lastDialog().buttons[1].onPress?.(); });
  await tap();
  expect(alertSpy).toHaveBeenCalledTimes(1);
  await act(async () => { finish('remote'); });
  expect(mockSignOut).toHaveBeenCalledTimes(1);
});
