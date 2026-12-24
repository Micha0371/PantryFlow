import React, { useState } from 'react';
import { Text } from 'react-native';
import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import RootLayout from '../../app/_layout';

// KAN-341 (OPS-05): the real root layout and navigator, with stand-ins for the providers, so one of them or a screen can fail.
const mockFailure = { provider: false, screen: false, providerMounts: 0 };
jest.mock('@/lib/auth', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    AuthProvider: ({ children }: { children: React.ReactNode }) => {
      if (mockFailure.provider) throw new Error('provider failure');
      useEffect(() => { mockFailure.providerMounts += 1; }, []);
      return children;
    },
  };
});
jest.mock('@/lib/i18n', () => ({ I18nProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/hooks/household-scope', () => ({ HouseholdProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/hooks/usePantryItems', () => ({ PantryProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/hooks/useShoppingItems', () => ({ ShoppingProvider: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/LanguageSync', () => ({ LanguageSync: () => null }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('@sentry/react-native', () => ({ init: jest.fn(), captureException: jest.fn() }));

// Renders first, then fails on a press, so the providers are already mounted when it does.
function Home() {
  const [, setRenders] = useState(0);
  if (mockFailure.screen) throw new Error('screen failure');
  return <Text onPress={() => { mockFailure.screen = true; setRenders(renders => renders + 1); }}>home screen</Text>;
}

let consoleError: jest.SpyInstance;
let consoleWarn: jest.SpyInstance;
beforeEach(() => {
  Object.assign(mockFailure, { provider: false, screen: false, providerMounts: 0 });
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  // The layout names routes that this small route tree does not have.
  consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  consoleError.mockRestore();
  consoleWarn.mockRestore();
});

test('a failing screen shows the error screen and Try again keeps the providers mounted (KAN-341)', async () => {
  await renderRouter({ _layout: RootLayout, index: Home });
  await fireEvent.press(screen.getByText('home screen'));
  expect(screen.getByTestId('error-screen')).toBeTruthy();
  // independence-ok: beforeEach resets mockFailure before every test
  mockFailure.screen = false;
  await fireEvent.press(screen.getByTestId('error-screen-retry'));
  expect(screen.getByText('home screen')).toBeTruthy();
  expect(mockFailure.providerMounts).toBe(1);
});

test('a failing provider shows the error screen and Try again starts the app tree again (KAN-341)', async () => {
  // independence-ok: beforeEach resets mockFailure before every test
  mockFailure.provider = true;
  await renderRouter({ _layout: RootLayout, index: Home });
  expect(screen.getByTestId('error-screen')).toBeTruthy();
  // independence-ok: beforeEach resets mockFailure before every test
  mockFailure.provider = false;
  await fireEvent.press(screen.getByTestId('error-screen-retry'));
  expect(screen.getByText('home screen')).toBeTruthy();
});
