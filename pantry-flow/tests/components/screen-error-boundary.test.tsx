import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ScreenErrorBoundary } from '../../components/ScreenErrorBoundary';
import { initCrashReporting } from '../../lib/crash-reporting';
import { de } from '../../lib/i18n/de';
import { en } from '../../lib/i18n/en';

// KAN-341 (OPS-05): the error screen, rendered without any provider.
const mockLocales = jest.fn();
jest.mock('expo-localization', () => ({ getLocales: () => mockLocales() }));
const mockCapture = jest.fn();
jest.mock('@sentry/react-native', () => ({ captureException: (...args: unknown[]) => mockCapture(...args) }));
const mockAnnounce = jest.fn();
jest.mock('@/lib/accessibility', () => ({ announceError: (message: string) => mockAnnounce(message) }));

// Reporting is on, as in a build with a DSN. Each test throws its own message, because a repeat is reported once per session.
initCrashReporting({ init: () => {} }, { EXPO_PUBLIC_SENTRY_DSN: 'https://public@example.invalid/1' });

let consoleError: jest.SpyInstance;
beforeEach(() => {
  mockLocales.mockReturnValue([{ languageCode: 'en' }]);
  // React logs every caught render error.
  consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

// Throws while `failure.message` is set.
function Child({ failure }: Readonly<{ failure: { message: string | null; renders: number } }>) {
  failure.renders += 1;
  if (failure.message) throw new Error(failure.message);
  return <Text>screen content</Text>;
}

const boundary = (failure: { message: string | null; renders: number }) =>
  render(<ScreenErrorBoundary><Child failure={failure} /></ScreenErrorBoundary>);

test.each([['en', en], ['de', de]] as const)('shows the %s error screen with no technical text (KAN-341)', async (language, texts) => {
  mockLocales.mockReturnValue([{ languageCode: language }]);
  await boundary({ message: `TypeError secret detail ${language}`, renders: 0 });
  expect(screen.getByText(texts.error_screen_title)).toBeTruthy();
  expect(screen.getByText(texts.error_screen_message)).toBeTruthy();
  expect(screen.getByRole('button', { name: texts.common_retry })).toBeTruthy();
  expect(screen.queryByText(/secret detail|TypeError|Error:| at /)).toBeNull();
  expect(screen.queryByText('screen content')).toBeNull();
});

test('the title is a heading, the button is labelled and the screen is announced once (KAN-341)', async () => {
  await boundary({ message: 'accessibility failure', renders: 0 });
  expect(screen.getByRole('header', { name: en.error_screen_title })).toBeTruthy();
  expect(screen.getByTestId('error-screen-retry').props.accessibilityLabel).toBe(en.common_retry);
  expect(mockAnnounce.mock.calls).toEqual([[`${en.error_screen_title}. ${en.error_screen_message}`]]);
});

test('a render error is reported as a crash, with the component stack in the hint that scrubbing then drops (KAN-341)', async () => {
  await boundary({ message: 'reported failure', renders: 0 });
  expect(mockCapture).toHaveBeenCalledTimes(1);
  const [error, hint] = mockCapture.mock.calls[0];
  expect((error as Error).message).toBe('reported failure');
  expect(hint.mechanism).toEqual({ type: 'react.errorboundary', handled: false });
  expect(hint.captureContext.level).toBe('fatal');
  expect(hint.captureContext.contexts.react.componentStack).toContain('ScreenErrorBoundary');
});

test('Try again shows the content again after a temporary error (KAN-341)', async () => {
  const failure = { message: 'temporary failure' as string | null, renders: 0 };
  await boundary(failure);
  failure.message = null;
  await fireEvent.press(screen.getByTestId('error-screen-retry'));
  expect(screen.getByText('screen content')).toBeTruthy();
  expect(screen.queryByTestId('error-screen')).toBeNull();
});

test('an error that repeats brings the screen back, without a loop or a second report (KAN-341)', async () => {
  const failure = { message: 'lasting failure', renders: 0 };
  await boundary(failure);
  const first = failure.renders;
  // Nothing renders the failed content again by itself.
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(failure.renders).toBe(first);
  for (let press = 1; press <= 2; press += 1) {
    const before = failure.renders;
    await fireEvent.press(screen.getByTestId('error-screen-retry'));
    expect(screen.getByTestId('error-screen')).toBeTruthy();
    expect(failure.renders).toBeGreaterThan(before);
  }
  const afterPresses = failure.renders;
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(failure.renders).toBe(afterPresses);
  expect(mockCapture).toHaveBeenCalledTimes(1);
});
