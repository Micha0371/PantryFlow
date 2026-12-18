import React from 'react';
import { BackHandler } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// Package H4 / KAN-181: the Change password screen. lib/password-change is mocked at the module boundary (tests/password-change*.test.cjs
// cover it); every result it can return is mapped here to its text or route.
const mockChange = jest.fn();
const mockRefresh = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockAnnounce = jest.fn();
const mockScreenOptions = jest.fn();
const mockGate = jest.fn();
const mockRedirect = jest.fn();
const mockAuth = jest.fn<Record<string, unknown>, []>();
const mockLocale = jest.fn<'en' | 'de', []>(() => 'en');

jest.mock('@/lib/password-change', () => ({ changePassword: (current: string, next: string) => mockChange(current, next) }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: (m: string) => mockAnnounce(m) }));
jest.mock('@/lib/i18n', () => {
  const { en: english } = jest.requireActual('@/lib/i18n/en');
  const { de: german } = jest.requireActual('@/lib/i18n/de');
  return { useTranslation: () => ({ t: (key: string) => (mockLocale() === 'de' ? german : english)[key] ?? key }) };
});
// Models the real gate: with requireSession and no session it renders a redirect to plain sign-in instead of its children.
jest.mock('@/components/AuthGate', () => ({
  AuthGate: (props: { children: React.ReactNode; requireSession?: boolean }) => {
    mockGate(props);
    const { Redirect } = jest.requireMock('expo-router');
    if (props.requireSession && !mockAuth().session) return <Redirect href="/(auth)/login" />;
    return props.children;
  },
}));
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => { mockRedirect(href); return null; },
  Stack: { Screen: ({ options }: { options: unknown }) => { mockScreenOptions(options); return null; } },
  useRouter: () => ({ replace: (r: unknown) => mockReplace(r), back: () => mockBack() }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import ChangePasswordRoute from '../../app/change-password';
import { de } from '../../lib/i18n/de';
import { en } from '../../lib/i18n/en';

const CURRENT = 'old pass';
const NEXT = 'a long enough passphrase';
const pending = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; };
const type = async (id: string, value: string) => { await fireEvent.changeText(screen.getByTestId(id), value); };
const press = async (id: string) => { await act(async () => { void fireEvent.press(screen.getByTestId(id)); }); };
const fill = async (current = CURRENT, next = NEXT) => { await type('change-current', current); await type('change-new', next); };
const submit = async (current = CURRENT, next = NEXT) => { await fill(current, next); await press('change-submit'); };
const text = (id: string) => screen.getByTestId(id).props.children;
const errorTexts = () => screen.queryAllByRole('alert').map(node => node.props.children);

beforeEach(() => {
  for (const mock of [mockChange, mockRefresh, mockReplace, mockBack, mockAnnounce, mockScreenOptions, mockGate, mockRedirect]) mock.mockReset();
  mockLocale.mockReturnValue('en');
  mockRefresh.mockResolvedValue(undefined);
  mockAuth.mockReturnValue({ session: { access_token: 'x' }, user: { id: 'u1', email: 'ada@example.test' }, refreshCredentialOp: () => mockRefresh() });
});

describe('the form', () => {
  test('opts into the change gate without a gate-level session requirement, and sets the title', async () => {
    await render(<ChangePasswordRoute />);
    expect(mockGate).toHaveBeenCalledWith(expect.objectContaining({ allowChange: true }));
    expect(mockGate.mock.calls[0][0].requireSession).toBeFalsy();
    expect(mockScreenOptions).toHaveBeenLastCalledWith(expect.objectContaining({ title: en.settings_change_password, headerBackVisible: true, gestureEnabled: true }));
    expect(screen.getByRole('header').props.children).toBe(en.settings_change_password);
  });

  test('P08/P11: the new field shows the policy line when empty and as its hint; the current field has none', async () => {
    await render(<ChangePasswordRoute />);
    expect(text('change-new-policy')).toBe(en.auth_password_policy);
    expect(screen.getByTestId('change-new').props.accessibilityHint).toBe(en.auth_password_policy);
    expect(screen.queryByTestId('change-current-policy')).toBeNull();
    expect(screen.queryByTestId('change-current-status')).toBeNull();
    await type('change-current', 'abc');
    expect(screen.queryByTestId('change-current-status')).toBeNull();
    expect(screen.getAllByText(en.auth_password_policy)).toHaveLength(1);
  });

  test('P12: autofill attributes and no strength text anywhere', async () => {
    await render(<ChangePasswordRoute />);
    const current = screen.getByTestId('change-current').props;
    expect(current.autoComplete).toBe('current-password');
    expect(current.textContentType).toBe('password');
    expect(current.autoCorrect).toBe(false);
    expect(current.autoCapitalize).toBe('none');
    expect(screen.getByTestId('change-new').props.autoComplete).toBe('new-password');
    expect(screen.getByTestId('change-new').props.textContentType).toBe('newPassword');
    await fill('x', 'short');
    expect(screen.queryByText(/strong|secure|weak|meter|stark|sicher|schwach/i)).toBeNull();
  });

  test('P12: both toggles switch the visibility without changing the value', async () => {
    await render(<ChangePasswordRoute />);
    await fill();
    for (const [field, toggle, value] of [['change-current', 'change-current-toggle', CURRENT], ['change-new', 'change-new-toggle', NEXT]] as const) {
      expect(screen.getByTestId(field).props.secureTextEntry).toBe(true);
      await press(toggle);
      expect(screen.getByTestId(field).props.secureTextEntry).toBe(false);
      expect(screen.getByTestId(field).props.value).toBe(value);
      await press(toggle);
      expect(screen.getByTestId(field).props.secureTextEntry).toBe(true);
      expect(screen.getByTestId(field).props.value).toBe(value);
    }
  });

  test('P15: the current field accepts and submits a 6-character value unchanged', async () => {
    mockChange.mockResolvedValue('changed');
    await render(<ChangePasswordRoute />);
    await submit('abc123', NEXT);
    expect(mockChange).toHaveBeenCalledWith('abc123', NEXT);
  });

  test('P13: typing 20 characters one by one gives at most two state announcements and one count', async () => {
    jest.useFakeTimers();
    try {
      await render(<ChangePasswordRoute />);
      let value = '';
      for (let i = 0; i < 20; i += 1) { value += 'a'; await type('change-new', value); }
      await act(async () => { jest.advanceTimersByTime(2000); });
      expect(mockAnnounce.mock.calls.length).toBeLessThanOrEqual(3);
    } finally { jest.useRealTimers(); }
  });

  test('Enter on the current field moves focus to the new field; Enter on the new field submits', async () => {
    mockChange.mockResolvedValue('changed');
    await render(<ChangePasswordRoute />);
    await fill();
    expect(screen.getByTestId('change-current').props.returnKeyType).toBe('next');
    expect(screen.getByTestId('change-current').props.submitBehavior).toBe('submit');
    expect(screen.getByTestId('change-new').props.returnKeyType).toBe('go');
    await act(async () => { fireEvent(screen.getByTestId('change-current'), 'submitEditing'); });
    expect(mockChange).not.toHaveBeenCalled();
    await act(async () => { fireEvent(screen.getByTestId('change-new'), 'submitEditing'); });
    expect(mockChange).toHaveBeenCalledTimes(1);
  });
});

describe('submit', () => {
  test('an empty current password: its message on the current field, nothing sent', async () => {
    await render(<ChangePasswordRoute />);
    await submit('', NEXT);
    expect(mockChange).not.toHaveBeenCalled();
    expect(errorTexts()).toEqual([en.change_current_required]);
  });

  test('P16: a client-invalid new password is not sent (zero calls) and shows the count text', async () => {
    await render(<ChangePasswordRoute />);
    await submit(CURRENT, 'too short');
    expect(mockChange).not.toHaveBeenCalled();
    expect(errorTexts()).toEqual([`${15 - 9} ${en.auth_password_remaining_many}`]);
    await submit(CURRENT, 'a'.repeat(73));
    expect(mockChange).not.toHaveBeenCalled();
    expect(errorTexts()).toEqual([en.auth_password_too_long]);
  });

  test('a double tap sends once and Cancel is disabled and Back is blocked meanwhile', async () => {
    const call = pending<string>();
    mockChange.mockReturnValue(call.promise);
    const handlers: Array<() => boolean> = [];
    const add = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_event: string, handler: () => boolean) => {
      handlers.push(handler);
      return { remove: () => { handlers.splice(handlers.indexOf(handler), 1); } };
    }) as never);
    try {
      await render(<ChangePasswordRoute />);
      await fill();
      await press('change-submit');
      await press('change-submit');
      expect(mockChange).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('change-cancel').props.accessibilityState?.disabled).toBe(true);
      expect(mockScreenOptions).toHaveBeenLastCalledWith(expect.objectContaining({ headerBackVisible: false, gestureEnabled: false }));
      expect(handlers).toHaveLength(1);
      expect(handlers[0]()).toBe(true);
      await act(async () => { call.resolve('rejected_current'); await Promise.resolve(); });
      expect(handlers).toHaveLength(0);
      expect(mockScreenOptions).toHaveBeenLastCalledWith(expect.objectContaining({ headerBackVisible: true, gestureEnabled: true }));
    } finally { add.mockRestore(); }
  });

  test('Cancel goes back when nothing is running', async () => {
    await render(<ChangePasswordRoute />);
    await press('change-cancel');
    expect(mockBack).toHaveBeenCalledTimes(1);
  });

  test('a slow save shows the hint and refreshes the credential marker every 2 s', async () => {
    jest.useFakeTimers();
    try {
      mockChange.mockReturnValue(pending<string>().promise);
      await render(<ChangePasswordRoute />);
      await fill();
      await press('change-submit');
      expect(screen.queryByTestId('change-still-saving')).toBeNull();
      await act(async () => { jest.advanceTimersByTime(5000); });
      expect(screen.getByTestId('change-still-saving')).toBeTruthy();
      mockRefresh.mockClear();
      await act(async () => { jest.advanceTimersByTime(4000); });
      expect(mockRefresh).toHaveBeenCalledTimes(2);
    } finally { jest.useRealTimers(); }
  });
});

describe('P17: every result maps to its text or route', () => {
  test('changed: success view with the announced text; Done goes to Settings', async () => {
    mockChange.mockResolvedValue('changed');
    await render(<ChangePasswordRoute />);
    await submit();
    expect(text('change-done')).toBe(en.change_done);
    expect(screen.getByTestId('change-done').props.accessibilityRole).toBe('alert');
    expect(mockAnnounce).toHaveBeenCalledWith(en.change_done);
    expect(screen.queryByTestId('change-current')).toBeNull();
    expect(screen.queryByTestId('change-submit')).toBeNull();
    await press('change-done-button');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/settings');
  });

  test('rejected_current: on the current field', async () => {
    mockChange.mockResolvedValue('rejected_current');
    await render(<ChangePasswordRoute />);
    await submit();
    expect(errorTexts()).toEqual([en.change_current_incorrect]);
    expect(screen.queryByTestId('change-done')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  for (const [result, key] of [
    ['rejected_weak', 'err_password_unusable'], ['rejected_weak_length', 'err_password_length'], ['rejected_weak_pwned', 'err_password_pwned'],
    ['rejected_weak_characters', 'err_password_characters'], ['rejected_too_long', 'auth_password_too_long'], ['rejected_same', 'reset_same_password'],
    ['rejected_rate_limited', 'err_password_rate_limit'], ['rejected_other', 'err_password_not_changed'],
  ] as const) {
    test(`P16: ${result} shows ${key} on the new field and no success`, async () => {
      mockChange.mockResolvedValue(result);
      await render(<ChangePasswordRoute />);
      await submit();
      expect(mockChange).toHaveBeenCalledWith(CURRENT, NEXT);
      expect(errorTexts()).toEqual([en[key]]);
      expect(screen.queryByTestId('change-done')).toBeNull();
      expect(mockReplace).not.toHaveBeenCalled();
    });
  }

  test('not_sent: the connection text on the form, which stays', async () => {
    mockChange.mockResolvedValue('not_sent');
    await render(<ChangePasswordRoute />);
    await submit();
    expect(errorTexts()).toEqual([en.err_auth_connection]);
    expect(text('change-form-error')).toBe(en.err_auth_connection);
    expect(screen.getByTestId('change-submit')).toBeTruthy();
  });

  test('session_ended: sign-in with the session_ended notice', async () => {
    mockChange.mockResolvedValue('session_ended');
    await render(<ChangePasswordRoute />);
    await submit();
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'session_ended' } });
  });

  test('signed_out_unknown: sign-in with the change_unknown notice and the account address', async () => {
    mockChange.mockResolvedValue('signed_out_unknown');
    await render(<ChangePasswordRoute />);
    await submit();
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'change_unknown', email: 'ada@example.test' } });
  });

  test('signed_out_unknown keeps the address when the session is already gone', async () => {
    const call = pending<string>();
    mockChange.mockReturnValue(call.promise);
    const view = await render(<ChangePasswordRoute />);
    await fill();
    await press('change-submit');
    mockAuth.mockReturnValue({ session: null, user: null, refreshCredentialOp: () => mockRefresh() });
    await view.rerender(<ChangePasswordRoute />);
    await act(async () => { call.resolve('signed_out_unknown'); await Promise.resolve(); });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'change_unknown', email: 'ada@example.test' } });
  });

  for (const result of ['reauth_required', 'stalled'] as const) {
    test(`${result}: only the credential marker is re-read; the gate decides`, async () => {
      mockChange.mockResolvedValue(result);
      await render(<ChangePasswordRoute />);
      await submit();
      expect(mockRefresh).toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(errorTexts()).toEqual([]);
    });
  }

  test('a throw: the generic text and a marker re-read', async () => {
    mockChange.mockRejectedValue(new Error('a marker exists'));
    await render(<ChangePasswordRoute />);
    await submit();
    expect(errorTexts()).toEqual([en.err_generic]);
    expect(text('change-form-error')).toBe(en.err_generic);
    expect(mockRefresh).toHaveBeenCalled();
  });

  // The auth session goes null inside changePassword (the local removal), before the result is returned. The notice route must still be taken.
  for (const [result, params] of [
    ['session_ended', { notice: 'session_ended' }],
    ['signed_out_unknown', { notice: 'change_unknown', email: 'ada@example.test' }],
  ] as const) {
    test(`${result}: the session goes null during the call and the notice route is still taken, not plain sign-in`, async () => {
      const call = pending<string>();
      mockChange.mockReturnValue(call.promise);
      const view = await render(<ChangePasswordRoute />);
      await fill();
      await press('change-submit');
      mockAuth.mockReturnValue({ session: null, user: null, refreshCredentialOp: () => mockRefresh() });
      await view.rerender(<ChangePasswordRoute />);
      expect(mockRedirect).not.toHaveBeenCalled();
      await act(async () => { call.resolve(result); await Promise.resolve(); });
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params });
      expect(mockRedirect).not.toHaveBeenCalled();
    });
  }

  test('a signed-out screen with no submit in flight redirects to sign-in', async () => {
    mockAuth.mockReturnValue({ session: null, user: null, refreshCredentialOp: () => mockRefresh() });
    await render(<ChangePasswordRoute />);
    expect(mockRedirect).toHaveBeenCalledWith('/(auth)/login');
    expect(screen.queryByTestId('change-submit')).toBeNull();
  });

  test('a result that arrives after unmount is ignored', async () => {
    const call = pending<string>();
    mockChange.mockReturnValue(call.promise);
    const view = await render(<ChangePasswordRoute />);
    await fill();
    await press('change-submit');
    await view.unmount();
    await act(async () => { call.resolve('rejected_current'); await Promise.resolve(); });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('typing after an error clears it', async () => {
    mockChange.mockResolvedValue('rejected_current');
    await render(<ChangePasswordRoute />);
    await submit();
    await type('change-current', 'x');
    expect(errorTexts()).toEqual([]);
  });

  test('the German texts are used with the German locale', async () => {
    mockLocale.mockReturnValue('de');
    mockChange.mockResolvedValue('rejected_current');
    await render(<ChangePasswordRoute />);
    expect(screen.getByRole('header').props.children).toBe(de.settings_change_password);
    await submit();
    expect(errorTexts()).toEqual([de.change_current_incorrect]);
  });
});
