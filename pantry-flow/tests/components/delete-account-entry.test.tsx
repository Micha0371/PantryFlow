import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

// Package I-b / KAN-58, ruling R-3: the in-app deletion entry in Settings shows only in a build made with EXPO_PUBLIC_ACCOUNT_DELETION=1 (every e2e build; a release build only with --deletion-entry=on).
// The plain web link to the deletion page (KAN-183, Play listing) is separate and is always there.
const mockPush = jest.fn();
const mockOpen = jest.fn(() => true);
jest.mock('@/lib/i18n', () => {
  const { en: english } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ locale: 'en', setLocale: jest.fn(), t: (key: string) => english[key] ?? key }) };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'a@example.com' }, signOut: jest.fn(), deletion: { open: () => mockOpen() } }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: (href: string) => mockPush(href), replace: jest.fn() }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: null } }));
jest.mock('@/hooks/useOpenLegalPage', () => ({ useOpenLegalPage: () => ({ open: jest.fn(), failed: false }) }));
jest.mock('@/lib/profile-language', () => ({
  clearPendingLanguage: jest.fn(), noteLanguageChoice: jest.fn(), saveProfileLanguage: jest.fn(), setPendingLanguage: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import SettingsScreen from '../../app/(tabs)/settings';
import { en } from '../../lib/i18n/en';

const original = process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
beforeEach(() => { mockPush.mockReset(); mockOpen.mockClear(); });
afterEach(() => { if (original === undefined) delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION; else process.env.EXPO_PUBLIC_ACCOUNT_DELETION = original; });

test('without the flag the in-app entry is hidden and the web link stays', async () => {
  delete process.env.EXPO_PUBLIC_ACCOUNT_DELETION;
  await render(<SettingsScreen />);
  expect(screen.queryByTestId('settings-delete-in-app')).toBeNull();
  expect(screen.getByTestId('legal-delete-account')).toBeTruthy();
  expect(screen.getByText(en.settings_delete_account)).toBeTruthy();
});

test('any value but 1 keeps it hidden', async () => {
  process.env.EXPO_PUBLIC_ACCOUNT_DELETION = 'true';
  await render(<SettingsScreen />);
  expect(screen.queryByTestId('settings-delete-in-app')).toBeNull();
});

test('with the flag the entry opens the confirmation and goes to the deletion screen; the web link stays', async () => {
  process.env.EXPO_PUBLIC_ACCOUNT_DELETION = '1';
  await render(<SettingsScreen />);
  expect(screen.getByTestId('legal-delete-account')).toBeTruthy();
  const entry = screen.getByTestId('settings-delete-in-app');
  expect(entry.props.accessibilityRole).toBe('button');
  expect(entry.props.accessibilityLabel).toBe(en.settings_delete_in_app);
  await fireEvent.press(entry);
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockPush).toHaveBeenCalledWith('/delete-account');
});
