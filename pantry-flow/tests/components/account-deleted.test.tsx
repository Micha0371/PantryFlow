import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

// Package I-b / KAN-58: the signed-out "Your account was deleted" screen (spec 5.2 CleanedUp).
const mockAcknowledge = jest.fn();
const mockReplace = jest.fn();
const mockAnnounce = jest.fn();
const mockLocale = jest.fn<'en' | 'de', []>(() => 'en');
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: jest.fn() }));
jest.mock('@/lib/i18n', () => {
  const { en: english } = jest.requireActual('@/lib/i18n/en');
  const { de: german } = jest.requireActual('@/lib/i18n/de');
  return { useTranslation: () => ({ t: (key: string) => (mockLocale() === 'de' ? german : english)[key] ?? key }) };
});
const mockPhase = jest.fn<string, []>(() => 'cleaned_up');
const mockUser = jest.fn<{ id: string } | null, []>(() => null);
const mockDeletion = { acknowledge: () => mockAcknowledge(), subscribe: () => () => undefined, snapshot: () => ({ phase: mockPhase(), notice: null, version: 0 }) };
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ deletion: mockDeletion, user: mockUser() }) }));
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => { mockReplace(`redirect:${href}`); return null; },
  Stack: { Screen: () => null }, useRouter: () => ({ replace: (href: string) => mockReplace(href) }),
}));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import AccountDeletedScreen from '../../app/account-deleted';
import { en } from '../../lib/i18n/en';
import { de } from '../../lib/i18n/de';

beforeEach(() => { mockAcknowledge.mockReset(); mockReplace.mockReset(); mockAnnounce.mockReset(); mockLocale.mockReturnValue('en'); mockPhase.mockReturnValue('cleaned_up'); mockUser.mockReturnValue(null); });

test('says the account was deleted, announces it, and the button acknowledges and goes to sign-in', async () => {
  await render(<AccountDeletedScreen />);
  expect(screen.getByText(en.deletion_done_title)).toBeTruthy();
  expect(screen.getByText(en.deletion_done_body)).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledWith(en.deletion_done_title);
  expect(mockAcknowledge).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('account-deleted-continue'));
  expect(mockAcknowledge).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
});

test('the German screen shows German texts', async () => {
  mockLocale.mockReturnValue('de');
  await render(<AccountDeletedScreen />);
  expect(screen.getByText(de.deletion_done_title)).toBeTruthy();
  expect(screen.getByTestId('account-deleted-continue').props.accessibilityLabel).toBe(de.deletion_done_continue);
});

test('a deep link without a finished deletion never says the account was deleted: signed in goes to Settings, signed out to sign-in', async () => {
  mockPhase.mockReturnValue('signed_in'); mockUser.mockReturnValue({ id: 'u1' });
  const view = await render(<AccountDeletedScreen />);
  expect(screen.queryByText(en.deletion_done_title)).toBeNull();
  expect(screen.queryByTestId('account-deleted-continue')).toBeNull();
  expect(mockAnnounce).not.toHaveBeenCalled();
  expect(mockReplace).toHaveBeenCalledWith('redirect:/(tabs)/settings');
  mockReplace.mockReset(); mockUser.mockReturnValue(null);
  await view.rerender(<AccountDeletedScreen />);
  expect(mockReplace).toHaveBeenCalledWith('redirect:/(auth)/login');
});

test('the Deleted phase (the local sign-out has not finished) already shows the screen', async () => {
  mockPhase.mockReturnValue('deleted');
  await render(<AccountDeletedScreen />);
  expect(screen.getByText(en.deletion_done_title)).toBeTruthy();
});
