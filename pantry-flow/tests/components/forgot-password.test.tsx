import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// Package H1 / KAN-55: the Forgot-password screen. The request itself is covered by tests/password-recovery.test.cjs.
const mockRequest = jest.fn();
const mockAnnounce = jest.fn();
const mockAnnounceError = jest.fn();
const mockParams = jest.fn<Record<string, string>, []>(() => ({}));
const mockCooldown = jest.fn<Promise<number | null>, []>();
jest.mock('@/lib/password-recovery', () => ({
  RESET_RESEND_COOLDOWN_MS: 60000, requestPasswordReset: (email: string) => mockRequest(email), resetCooldownUntil: () => mockCooldown(),
}));
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: (m: string) => mockAnnounceError(m) }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});
jest.mock('expo-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => children, useLocalSearchParams: () => mockParams() }));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('@/components/BrandHeader', () => ({ BrandHeader: () => null }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import ForgotPassword from '../../app/(auth)/forgot-password';
import { en } from '../../lib/i18n/en';

const pending = () => { let resolve!: (v: unknown) => void; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const submit = () => screen.getByTestId('forgot-submit');
// A press whose handler waits on a pending request must not be awaited: fireEvent returns the handler's promise.
const press = async (el: ReturnType<typeof submit>) => { await act(async () => { void fireEvent.press(el); }); };
const disabled = () => screen.getByTestId('forgot-submit').props.accessibilityState.disabled;

beforeEach(() => {
  jest.useFakeTimers(); mockRequest.mockReset(); mockAnnounce.mockReset(); mockAnnounceError.mockReset(); mockParams.mockReturnValue({});
  mockCooldown.mockReset(); mockCooldown.mockResolvedValue(null);
});
afterEach(() => { jest.useRealTimers(); });

async function typeEmail(value = 'a@example.com') { await fireEvent.changeText(screen.getByTestId('forgot-email'), value); }

test('the sign-in email is prefilled, and an empty field keeps the button disabled', async () => {
  mockParams.mockReturnValue({ email: 'typed@example.com' });
  await render(<ForgotPassword />);
  expect(screen.getByTestId('forgot-email').props.value).toBe('typed@example.com');
  await fireEvent.changeText(screen.getByTestId('forgot-email'), '');
  expect(disabled()).toBe(true);
  expect(screen.getByText(en.reset_request_title)).toBeTruthy();
  expect(screen.getByText(en.reset_request_hint)).toBeTruthy();
});

test('R02: a double submit sends one request; the neutral text and the cooldown follow, announced once', async () => {
  const request = pending();
  mockRequest.mockReturnValue(request.promise);
  await render(<ForgotPassword />);
  await typeEmail(' a@example.com ');
  await press(submit());
  await press(submit());
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledWith('a@example.com');
  await act(async () => { request.resolve('sent'); });
  expect(screen.getByTestId('forgot-sent').props.children).toBe(en.reset_sent);
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  expect(mockAnnounce).toHaveBeenCalledWith(en.reset_sent);
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 60\u00A0s.');
  expect(disabled()).toBe(true);
  await press(submit());
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

test('R02: the cooldown counts down as feedback and ends after 60 s, when another link can be requested', async () => {
  mockRequest.mockResolvedValue('sent');
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  await act(async () => { await Promise.resolve(); });
  await act(async () => { jest.advanceTimersByTime(10000); });
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 50\u00A0s.');
  await act(async () => { jest.advanceTimersByTime(49000); });
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 1\u00A0s.');
  expect(disabled()).toBe(true);
  await act(async () => { jest.advanceTimersByTime(1000); });
  expect(screen.queryByTestId('forgot-wait')).toBeNull();
  expect(disabled()).toBe(false);
  expect(screen.getByTestId('forgot-sent')).toBeTruthy();
  await press(submit());
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

for (const [name, arrange] of [
  ['a failed request', () => mockRequest.mockResolvedValue('failed')],
  ['a request that throws (one is already running)', () => mockRequest.mockRejectedValue(new Error('Reset request already running'))],
] as const) {
  test(`R02: ${name} shows the failure text, no cooldown, and can be retried`, async () => {
    arrange();
    await render(<ForgotPassword />);
    await typeEmail();
    await press(submit());
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByTestId('forgot-failed').props.children).toBe(en.reset_request_failed);
    expect(screen.queryByTestId('forgot-sent')).toBeNull();
    expect(screen.queryByTestId('forgot-wait')).toBeNull();
    expect(disabled()).toBe(false);
  });
}

test('H1-10: a second request that fails after the cooldown shows only the failure, not the sent text', async () => {
  mockRequest.mockResolvedValueOnce('sent').mockResolvedValueOnce('failed');
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByTestId('forgot-sent')).toBeTruthy();
  await act(async () => { jest.advanceTimersByTime(60000); });
  await press(submit());
  await act(async () => { await Promise.resolve(); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('forgot-failed').props.children).toBe(en.reset_request_failed);
  expect(screen.queryByTestId('forgot-sent')).toBeNull();
});

test('a malformed address sends nothing and says so on the field', async () => {
  await render(<ForgotPassword />);
  await typeEmail('not-an-address');
  await press(submit());
  expect(mockRequest).not.toHaveBeenCalled();
  expect(screen.getByText(en.err_email_invalid)).toBeTruthy();
});

test('KAN-171: the still-saving hint shows after 5 s of waiting and goes with the answer', async () => {
  const request = pending();
  mockRequest.mockReturnValue(request.promise);
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  await act(async () => { jest.advanceTimersByTime(4999); });
  expect(screen.queryByText(en.still_saving_hint)).toBeNull();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(screen.getByTestId('forgot-still-saving')).toBeTruthy();
  await act(async () => { request.resolve('failed'); });
  expect(screen.queryByTestId('forgot-still-saving')).toBeNull();
});

// KAN-196: the cooldown outlives the screen. A cooldown stored by an earlier visit (or before a restart) shows the wait line and keeps
// the button disabled; a request the service refuses inside the cooldown ('cooldown') shows the wait line, not the sent text.
test('KAN-196: a cooldown left from an earlier visit shows the wait line and keeps the button disabled', async () => {
  mockCooldown.mockResolvedValue(Date.now() + 30000);
  await render(<ForgotPassword />);
  await typeEmail();
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 30\u00A0s.');
  expect(disabled()).toBe(true);
  await press(submit());
  expect(mockRequest).not.toHaveBeenCalled();
  expect(screen.queryByTestId('forgot-sent')).toBeNull();
});

test('KAN-196: a refused request whose cooldown ended before the screen read it shows the failure text and can be retried', async () => {
  mockRequest.mockResolvedValue('cooldown');
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByTestId('forgot-failed').props.children).toBe(en.reset_request_failed);
  expect(screen.queryByTestId('forgot-sent')).toBeNull();
  expect(screen.queryByTestId('forgot-wait')).toBeNull();
  expect(disabled()).toBe(false);
});

test('KAN-196: a request refused inside the cooldown shows the wait line, with no sent text', async () => {
  mockRequest.mockResolvedValue('cooldown');
  await render(<ForgotPassword />);
  mockCooldown.mockResolvedValue(Date.now() + 20000);
  await typeEmail();
  await press(submit());
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('forgot-sent')).toBeNull();
  expect(screen.queryByTestId('forgot-failed')).toBeNull();
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 20\u00A0s.');
  expect(disabled()).toBe(true);
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  expect(mockAnnounce).toHaveBeenCalledWith('You can request another link in 20\u00A0s.');
});

// KAN-300: Enter on the email field requests like the button.
const enter = () => act(async () => { void fireEvent(screen.getByTestId('forgot-email'), 'submitEditing'); });

test('KAN-300: Enter requests the reset like the button, once, and not while the button is disabled', async () => {
  const request = pending();
  mockRequest.mockReturnValue(request.promise);
  await render(<ForgotPassword />);
  expect(screen.getByTestId('forgot-email').props.returnKeyType).toBe('go');
  await enter();
  expect(mockRequest).not.toHaveBeenCalled();
  await typeEmail(' a@example.com ');
  await enter();
  await enter();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledWith('a@example.com');
  await act(async () => { request.resolve('sent'); });
  expect(screen.getByTestId('forgot-sent')).toBeTruthy();
  // The cooldown now disables the button, so Enter sends nothing either.
  await enter();
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

test('KAN-300: Enter with a malformed address shows the same error as the button', async () => {
  await render(<ForgotPassword />);
  await typeEmail('not-an-email');
  await enter();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(screen.getByText(en.err_email_invalid)).toBeTruthy();
});

test('KAN-344: a successful retry after a failure shows the sent text only, not the old failure', async () => {
  mockRequest.mockResolvedValueOnce('failed').mockResolvedValueOnce('sent');
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  expect(screen.getByTestId('forgot-failed')).toBeTruthy();
  await press(submit());
  expect(screen.getByTestId('forgot-sent')).toBeTruthy();
  expect(screen.queryByTestId('forgot-failed')).toBeNull();
});

test('KAN-344: the countdown starts at 60 s, however long the screen was open before the request', async () => {
  mockRequest.mockResolvedValue('sent');
  await render(<ForgotPassword />);
  await act(async () => { jest.advanceTimersByTime(30000); });
  await typeEmail();
  await press(submit());
  expect(screen.getByTestId('forgot-wait').props.children).toBe('You can request another link in 60\u00A0s.');
});

test('KAN-344: a failed request is announced to a screen reader, again when a retry fails too', async () => {
  mockRequest.mockResolvedValue('failed');
  await render(<ForgotPassword />);
  await typeEmail();
  await press(submit());
  expect(mockAnnounceError).toHaveBeenCalledTimes(1);
  expect(mockAnnounceError).toHaveBeenLastCalledWith(en.reset_request_failed);
  await press(submit());
  expect(mockAnnounceError).toHaveBeenCalledTimes(2);
  expect(mockAnnounceError).toHaveBeenLastCalledWith(en.reset_request_failed);
});
