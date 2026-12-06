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
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ deletion: { acknowledge: () => mockAcknowledge() } }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ replace: (href: string) => mockReplace(href) }) }));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import AccountDeletedScreen from '../../app/account-deleted';
import { en } from '../../lib/i18n/en';
import { de } from '../../lib/i18n/de';

beforeEach(() => { mockAcknowledge.mockReset(); mockReplace.mockReset(); mockAnnounce.mockReset(); mockLocale.mockReturnValue('en'); });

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
