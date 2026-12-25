import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// Package H1 / KAN-55: the reset route in every state. The lib calls are mocked (tests/password-recovery*.test.cjs cover them).
const mockExchange = jest.fn();
const mockUpdate = jest.fn();
const mockSignOutLocal = jest.fn();
const mockResumeFinal = jest.fn();
const mockResumeReauth = jest.fn();
const mockRefresh = jest.fn();
const mockReplace = jest.fn();
const mockAnnounceError = jest.fn();
const mockArm = jest.fn();
const mockParams = jest.fn<Record<string, string>, []>(() => ({}));
const mockLocale = jest.fn<string, []>(() => 'en');
const mockAuth = jest.fn<Record<string, unknown>, []>(() => ({}));
jest.mock('@/lib/password-recovery', () => ({
  exchangeRecoveryLink: (p: unknown) => mockExchange(p),
  updateRecoveredPassword: (pw: string) => mockUpdate(pw),
  signOutLocal: () => mockSignOutLocal(),
  resumeFinalSignOut: () => mockResumeFinal(),
  resumeReauthCleanup: () => mockResumeReauth(),
}));
const mockStallPending = jest.fn(() => false);
const mockStall = { listeners: new Set<() => void>() };
jest.mock('@/lib/auth-session', () => ({ sessionStall: {
  pending: () => mockStallPending(),
  subscribe: (l: () => void) => { mockStall.listeners.add(l); return () => mockStall.listeners.delete(l); },
} }));
const setStall = (pending: boolean) => act(() => { mockStallPending.mockReturnValue(pending); mockStall.listeners.forEach(l => l()); });
jest.mock('@/lib/reauth-notice', () => ({ armReauthDone: () => mockArm() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/lib/accessibility', () => ({ announce: jest.fn(), announceError: (m: string) => mockAnnounceError(m) }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  const { de } = jest.requireActual('@/lib/i18n/de');
  return { useTranslation: () => ({ t: (key: string) => (mockLocale() === 'de' ? de : en)[key] ?? key }) };
});
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual('react-native');
  return {
    useLocalSearchParams: () => mockParams(),
    useRouter: () => ({ replace: (r: unknown) => mockReplace(r) }),
    Redirect: ({ href }: { href: string }) => <Text testID="redirect">{href}</Text>,
  };
});
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import ResetPassword from '../../app/auth/reset';
import { en } from '../../lib/i18n/en';

const PASSWORD = 'a long enough passphrase';
const base = { loading: false, session: null, user: null, credentialOp: null, recoverySession: false, refreshCredentialOp: () => mockRefresh() };
const marker = (phase: string, extra: Record<string, unknown> = {}) =>
  ({ user_id: 'u1', session_id: 's0', email: 'u1@example.test', flow: 'recovery', phase, ...extra });
const recovery = { ...base, session: { user: { id: 'u1', email: 'ada@example.test' } }, user: { id: 'u1', email: 'ada@example.test' }, recoverySession: true };
const pending = () => { let resolve!: (v: unknown) => void; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const press = async (id: string) => { await act(async () => { void fireEvent.press(screen.getByTestId(id)); }); };
const flush = async () => { await act(async () => { await Promise.resolve(); }); };

beforeEach(() => {
  for (const mock of [mockExchange, mockUpdate, mockSignOutLocal, mockResumeFinal, mockResumeReauth, mockRefresh, mockReplace, mockAnnounceError, mockArm]) mock.mockReset();
  mockLocale.mockReturnValue('en');
  mockStallPending.mockReset(); mockStallPending.mockReturnValue(false); mockStall.listeners.clear();
  mockRefresh.mockResolvedValue(undefined);
  mockSignOutLocal.mockResolvedValue(undefined);
  mockResumeFinal.mockResolvedValue(null);
  mockResumeReauth.mockResolvedValue('complete');
  mockParams.mockReturnValue({ code: 'link-code' });
  mockAuth.mockReturnValue({ ...base });
});

describe('link exchange', () => {
  test('shows progress, waits for the session restore, and exchanges the link once', async () => {
    mockExchange.mockReturnValue(pending().promise);
    mockAuth.mockReturnValue({ ...base, loading: true });
    const view = await render(<ResetPassword />);
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    expect(mockExchange).not.toHaveBeenCalled();
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    await view.rerender(<ResetPassword />);
    expect(mockExchange).toHaveBeenCalledTimes(1);
    expect(mockExchange).toHaveBeenCalledWith({ code: 'link-code' });
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  for (const [outcome, text] of [['missing_verifier', en.reset_link_other_device], ['invalid', en.reset_link_expired], ['unknown', en.reset_exchange_unknown]] as const) {
    test(`${outcome}: its own text, announced, with Forgot password and sign-in actions`, async () => {
      mockExchange.mockResolvedValue(outcome);
      await render(<ResetPassword />);
      await flush();
      expect(screen.getByTestId('reset-problem').props.children).toBe(text);
      expect(mockAnnounceError).toHaveBeenCalledWith(text);
      await press('reset-forgot');
      expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/forgot-password');
      await press('reset-login');
      expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/login');
    });
  }

  test('not_recovery behaves like the confirmation callback: on to the tabs', async () => {
    mockExchange.mockResolvedValue('not_recovery');
    await render(<ResetPassword />);
    await flush();
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });

  test('a recovery result keeps the progress until the session shows it, then RecoveryPending opens (no tabs)', async () => {
    mockExchange.mockResolvedValue('recovery');
    const view = await render(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    mockAuth.mockReturnValue(recovery);
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-title').props.children).toBe('Set a new password');
    expect(screen.getByTestId('reset-email-label').props.children).toBe('For');
    expect(screen.getByTestId('reset-email').props.children).toBe('ada@example.test');
    expect(screen.getByTestId('reset-email-label').parent?.props.accessibilityLabel).toBe('For ada@example.test');
    expect(mockExchange).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('the German label reads as one sentence on the wrapper', async () => {
    mockLocale.mockReturnValue('de');
    mockAuth.mockReturnValue(recovery);
    mockParams.mockReturnValue({});
    await render(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('reset-email-label').props.children).toBe('Für');
    expect(screen.getByTestId('reset-email').props.children).toBe('ada@example.test');
    expect(screen.getByTestId('reset-email-label').parent?.props.accessibilityLabel).toBe('Für ada@example.test');
  });
});

describe('R06 / R07: a link opened while signed in', () => {
  const signedIn = { ...base, session: { user: { id: 'u1', email: 'ada@example.test' } }, user: { id: 'u1', email: 'ada@example.test' } };
  async function open() {
    mockAuth.mockReturnValue(signedIn);
    mockExchange.mockResolvedValue('already_signed_in');
    await render(<ResetPassword />);
    await flush();
  }

  test('shows the text and the address as separate texts, with Stay signed in and Sign Out, and the text-only Change-password pointer (R07)', async () => {
    await open();
    expect(screen.getByText(en.reset_active_session)).toBeTruthy();
    expect(screen.getByTestId('reset-active-email').props.children).toBe('ada@example.test');
    expect(screen.getByTestId('reset-stay-signed-in').props.accessibilityLabel).toBe(en.reset_stay_signed_in);
    expect(screen.getByTestId('reset-sign-out').props.accessibilityLabel).toBe(en.auth_logout);
    expect(screen.getByTestId('reset-active-change-pointer').props.children).toBe(en.reset_active_change_pointer);
    expect(screen.getByText(en.reset_active_change_pointer)).toBeTruthy();
    expect(screen.getByTestId('reset-active-change-pointer').props.onPress).toBeUndefined();
    expect(screen.queryByTestId('reset-new-password')).toBeNull();
  });

  test('Stay signed in changes nothing and goes to the tabs', async () => {
    await open();
    await press('reset-stay-signed-in');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    expect(mockSignOutLocal).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockExchange).toHaveBeenCalledTimes(1);
  });

  test('Sign Out ends this device only (local scope), then shows sign-in with the request-a-new-link text', async () => {
    await open();
    await press('reset-sign-out');
    expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'request_new' } });
    expect(mockExchange).toHaveBeenCalledTimes(1);
  });

  test('a failed sign-out stays on the block with an error', async () => {
    await open();
    mockSignOutLocal.mockRejectedValue(new Error('offline'));
    await press('reset-sign-out');
    expect(screen.getByTestId('reset-active-error').props.children).toBe(en.err_generic);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe('RecoveryPending', () => {
  beforeEach(() => { mockAuth.mockReturnValue(recovery); });
  const field = () => screen.getByTestId('reset-new-password');
  const type = async (value: string) => { await fireEvent.changeText(field(), value); };

  test('R09: a remount restores the form without exchanging the link, and nothing routes to the tabs', async () => {
    const view = await render(<ResetPassword key="first" />);
    expect(screen.getByTestId('reset-title')).toBeTruthy();
    // A new key is a real remount: the first instance is torn down and a fresh one starts from the stored session.
    await view.rerender(<ResetPassword key="second" />);
    await flush();
    expect(screen.getByTestId('reset-title').props.children).toBe('Set a new password');
    expect(screen.getByTestId('reset-email-label').props.children).toBe('For');
    expect(screen.getByTestId('reset-email').props.children).toBe('ada@example.test');
    expect(mockExchange).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('P08-P11: the shared field shows the policy, the remaining count, the met line and the too-long text, and hides the password', async () => {
    await render(<ResetPassword />);
    expect(screen.getByTestId('reset-new-password-policy').props.children).toBe(en.auth_password_policy);
    expect(field().props.secureTextEntry).toBe(true);
    expect(field().props.autoComplete).toBe('new-password');
    expect(screen.queryByTestId('reset-new-password-status')).toBeNull();
    await type('short');
    expect(screen.getByTestId('reset-new-password-status').props.children.join('')).toBe(`10 ${en.auth_password_remaining_many}`);
    await type(PASSWORD);
    expect(screen.getByTestId('reset-new-password-status').props.children).toBe(en.auth_password_minimum_met);
    await type('é'.repeat(40));
    expect(screen.getByTestId('reset-new-password-status').props.children).toBe(en.auth_password_too_long);
  });

  test('P12: a refused submit shows the status text as the error and sends nothing; typing clears it', async () => {
    await render(<ResetPassword />);
    await type('short');
    await press('reset-submit');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(screen.getByText(`10 ${en.auth_password_remaining_many}`)).toBeTruthy();
    await type('shorte');
    expect(screen.queryByTestId('reset-new-password-status')).not.toBeNull();
  });

  test('P13: the password is sent exactly as typed (spaces kept), once, even on a double press', async () => {
    const update = pending();
    mockUpdate.mockReturnValue(update.promise);
    await render(<ResetPassword />);
    await type(`  ${PASSWORD}  `);
    await press('reset-submit');
    await press('reset-submit');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith(`  ${PASSWORD}  `);
    await act(async () => { update.resolve('signed_out_changed'); });
  });

  for (const [outcome, text] of [
    ['rejected_weak', en.err_password_unusable], ['rejected_weak_length', en.err_password_length], ['rejected_weak_pwned', en.err_password_pwned],
    ['rejected_weak_characters', en.err_password_characters], ['rejected_too_long', en.auth_password_too_long], ['rejected_same', en.reset_same_password],
    ['rejected_rate_limited', en.err_password_rate_limit], ['rejected_other', en.err_password_not_changed],
  ] as const) {
    test(`${outcome} shows its message on the field, keeps the form and the typed value, and allows another try`, async () => {
      mockUpdate.mockResolvedValue(outcome);
      await render(<ResetPassword />);
      await type(PASSWORD);
      await press('reset-submit');
      expect(screen.getByText(text)).toBeTruthy();
      expect(field().props.value).toBe(PASSWORD);
      expect(mockReplace).not.toHaveBeenCalled();
      expect(mockSignOutLocal).not.toHaveBeenCalled();
      await press('reset-submit');
      expect(mockUpdate).toHaveBeenCalledTimes(2);
    });
  }

  test('session_expired replaces the form with the expiry text and the Forgot password action', async () => {
    mockUpdate.mockResolvedValue('session_expired');
    await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_session_expired);
    expect(screen.queryByTestId('reset-new-password')).toBeNull();
    // The recovery session is still there: the bounded local removal runs first (KAN-197), then the navigation.
    await press('reset-forgot');
    expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenLastCalledWith({ pathname: '/(auth)/forgot-password', params: { email: 'ada@example.test' } });
  });

  test('not_sent shows the connection text on the field and keeps the form (nothing was sent, nothing removed)', async () => {
    mockUpdate.mockResolvedValue('not_sent');
    await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    expect(screen.getByText(en.err_auth_connection)).toBeTruthy();
    expect(screen.getByTestId('reset-new-password')).toBeTruthy();
    expect(field().props.value).toBe(PASSWORD);
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockSignOutLocal).not.toHaveBeenCalled();
    await press('reset-submit');
    expect(mockUpdate).toHaveBeenCalledTimes(2);
  });

  describe('expired view (KAN-197): the recovery session is removed before leaving', () => {
    const expire = async () => {
      mockUpdate.mockResolvedValue('session_expired');
      await render(<ResetPassword />);
      await type(PASSWORD);
      await press('reset-submit');
      expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_session_expired);
    };
    const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled;
    for (const [id, target] of [['reset-forgot', { pathname: '/(auth)/forgot-password', params: { email: 'ada@example.test' } }], ['reset-login', '/(auth)/login']] as const) {
      test(`${id} runs signOutLocal once, then navigates; both buttons are disabled meanwhile`, async () => {
        const out = pending();
        mockSignOutLocal.mockReturnValue(out.promise);
        await expire();
        await press(id);
        expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
        expect(mockReplace).not.toHaveBeenCalled();
        expect(disabled('reset-forgot')).toBe(true);
        expect(disabled('reset-login')).toBe(true);
        await press(id === 'reset-forgot' ? 'reset-login' : 'reset-forgot');
        expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
        await act(async () => { out.resolve(undefined); });
        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(mockReplace).toHaveBeenCalledWith(target);
      });

      test(`${id}: a failed removal shows the generic error, announces it, navigates nowhere and enables both buttons`, async () => {
        mockSignOutLocal.mockRejectedValueOnce(new Error('stalled'));
        await expire();
        await press(id);
        await flush();
        expect(screen.getByTestId('reset-problem-error').props.children).toBe(en.err_generic);
        expect(mockAnnounceError).toHaveBeenCalledWith(en.err_generic);
        expect(mockReplace).not.toHaveBeenCalled();
        expect(disabled('reset-forgot')).toBeFalsy();
        expect(disabled('reset-login')).toBeFalsy();
        await press(id);
        await flush();
        expect(mockSignOutLocal).toHaveBeenCalledTimes(2);
        expect(mockReplace).toHaveBeenCalledWith(target);
      });
    }

    test('with no recovery session (already removed) the buttons navigate without a signOutLocal call', async () => {
      mockUpdate.mockResolvedValue('session_expired');
      const view = await render(<ResetPassword />);
      await type(PASSWORD);
      await press('reset-submit');
      mockAuth.mockReturnValue({ ...base });
      await view.rerender(<ResetPassword />);
      await press('reset-forgot');
      expect(mockReplace).toHaveBeenLastCalledWith({ pathname: '/(auth)/forgot-password', params: { email: 'ada@example.test' } });
      await press('reset-login');
      expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/login');
      expect(mockSignOutLocal).not.toHaveBeenCalled();
    });
  });

  for (const [outcome, notice] of [['signed_out_changed', 'changed'], ['signed_out_unknown', 'unknown']] as const) {
    test(`${outcome} refreshes the marker and shows sign-in with the ${notice} message`, async () => {
      mockUpdate.mockResolvedValue(outcome);
      await render(<ResetPassword />);
      await type(PASSWORD);
      await press('reset-submit');
      expect(mockRefresh).toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice, email: 'ada@example.test' } });
    });
  }

  test('reauth_required refreshes the marker (the gate then sends the app to sign-in) and leaves no tabs route', async () => {
    mockUpdate.mockResolvedValue('reauth_required');
    await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalledWith('/(tabs)');
  });

  test('a thrown update (marker write failed) shows a generic error and re-reads the marker', async () => {
    mockUpdate.mockRejectedValue(new Error('storage'));
    await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    expect(screen.getByText(en.err_generic)).toBeTruthy();
    expect(mockRefresh).toHaveBeenCalled();
  });

  test('a fast update removes the session before its answer: the form stays until the outcome is reported, then sign-in follows', async () => {
    const update = pending();
    mockUpdate.mockReturnValue(update.promise);
    const view = await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-title').props.children).toBe('Set a new password');
    expect(screen.getByTestId('reset-email-label').props.children).toBe('For');
    expect(screen.getByTestId('reset-email').props.children).toBe('ada@example.test');
    expect(mockExchange).not.toHaveBeenCalled();
    await act(async () => { update.resolve('signed_out_changed'); });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'changed', email: 'ada@example.test' } });
  });

  test('H1-fix: the recovery session vanishes with no update in flight: the expiry text with a way out, not a spinner', async () => {
    const view = await render(<ResetPassword />);
    expect(screen.getByTestId('reset-title')).toBeTruthy();
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    await flush();
    expect(screen.queryByTestId('reset-progress')).toBeNull();
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_session_expired);
    expect(screen.getByTestId('reset-forgot')).toBeTruthy();
    expect(screen.getByTestId('reset-login')).toBeTruthy();
    expect(mockExchange).not.toHaveBeenCalled();
    await press('reset-login');
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  test('H1-fix: a session that vanishes right after a cold-start restore (owned, no form shown yet) also offers the way out', async () => {
    mockAuth.mockReturnValue({ ...recovery, loading: true });
    const view = await render(<ResetPassword />);
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    mockAuth.mockReturnValue({ ...recovery });
    await view.rerender(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    await flush();
    expect(screen.queryByTestId('reset-progress')).toBeNull();
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_session_expired);
    expect(mockExchange).not.toHaveBeenCalled();
  });

  test('H1-fix2: the session clears before the Cancel sign-out resolves: no expiry text, and sign-in follows', async () => {
    const out = pending();
    mockSignOutLocal.mockReturnValue(out.promise);
    const view = await render(<ResetPassword />);
    await press('reset-cancel');
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(screen.queryByTestId('reset-problem')).toBeNull();
    expect(screen.queryByTestId('reset-progress')).toBeNull();
    await act(async () => { out.resolve(undefined); });
    expect(screen.queryByText(en.reset_session_expired)).toBeNull();
    expect(mockAnnounceError).not.toHaveBeenCalledWith(en.reset_session_expired);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  test('H1-fix3: the form unmounts while Cancel is pending: the parent still completes it and goes to sign-in', async () => {
    const out = pending();
    mockSignOutLocal.mockReturnValue(out.promise);
    const view = await render(<ResetPassword />);
    await press('reset-cancel');
    mockAuth.mockReturnValue({ ...base, loading: true });
    await view.rerender(<ResetPassword />);
    expect(screen.queryByTestId('reset-title')).toBeNull();
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    await act(async () => { out.resolve(undefined); });
    expect(screen.queryByText(en.reset_session_expired)).toBeNull();
    expect(mockAnnounceError).not.toHaveBeenCalledWith(en.reset_session_expired);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  test('H1-fix2: a failed Cancel sign-out shows the generic error on the form and allows another try', async () => {
    mockSignOutLocal.mockRejectedValueOnce(new Error('x'));
    await render(<ResetPassword />);
    await press('reset-cancel');
    await flush();
    expect(screen.getByText(en.err_generic)).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    await press('reset-cancel');
    await flush();
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  });

  test('a slow update shows FinalSignOut when its marker appears, keeps the typed form underneath, and a rejection brings the form back', async () => {
    const update = pending();
    mockUpdate.mockReturnValue(update.promise);
    const view = await render(<ResetPassword />);
    await type(PASSWORD);
    await press('reset-submit');
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('dispatching') });
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
    expect(screen.getByTestId('reset-new-password', { includeHiddenElements: true }).props.value).toBe(PASSWORD);
    // The rejected update clears its marker; that is not a finished logout.
    mockAuth.mockReturnValue(recovery);
    await view.rerender(<ResetPassword />);
    await act(async () => { update.resolve('rejected_same'); });
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText(en.reset_same_password)).toBeTruthy();
    expect(field().props.value).toBe(PASSWORD);
  });

  // The real provider's refresh() publishes the marker the lib holds in storage at that moment; the lib clears it before it answers a
  // confirmed rejection. Here the stored marker is a variable and the mocked refresh copies it into the context.
  for (const [outcome, check] of [
    ['rejected_rate_limited', () => { expect(screen.getByText(en.err_password_rate_limit)).toBeTruthy(); expect(field().props.value).toBe(PASSWORD); }],
    ['session_expired', () => { expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_session_expired); }],
  ] as const) {
    test(`a slow confirmed ${outcome} answer after the poll published the marker does not leave the Finishing view`, async () => {
      jest.useFakeTimers();
      try {
        let stored: unknown = null;
        let published: unknown = null;
        mockAuth.mockImplementation(() => ({ ...recovery, credentialOp: published }));
        mockRefresh.mockImplementation(async () => { published = stored; });
        const update = pending();
        mockUpdate.mockImplementation(() => { stored = marker('dispatching'); return update.promise; });
        const view = await render(<ResetPassword />);
        await type(PASSWORD);
        await press('reset-submit');
        await act(async () => { jest.advanceTimersByTime(5000); });
        await act(async () => { jest.advanceTimersByTime(2000); });
        await view.rerender(<ResetPassword />);
        expect(published).toEqual(marker('dispatching'));
        expect(screen.getByTestId('reset-finishing')).toBeTruthy();
        // The lib clears its marker, then answers.
        stored = null;
        await act(async () => { update.resolve(outcome); });
        await view.rerender(<ResetPassword />);
        // The context must not keep the marker the lib has cleared (AuthGate sends any marker back to this screen's Finishing view).
        expect(published).toBeNull();
        expect(screen.queryByTestId('reset-finishing')).toBeNull();
        check();
      } finally { jest.useRealTimers(); }
    });
  }

  test('Cancel signs out locally (revoking the recovery session) and shows sign-in', async () => {
    await render(<ResetPassword />);
    await press('reset-cancel');
    expect(mockSignOutLocal).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test('a form is not offered while a marker exists', async () => {
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('signout_pending') });
    await render(<ResetPassword />);
    expect(screen.queryByTestId('reset-new-password')).toBeNull();
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
  });

  test('KAN-171: a slow update shows the hint and has the marker re-read, so FinalSignOut can take the screen', async () => {
    jest.useFakeTimers();
    try {
      const update = pending();
      mockUpdate.mockReturnValue(update.promise);
      await render(<ResetPassword />);
      await type(PASSWORD);
      await press('reset-submit');
      expect(screen.queryByTestId('reset-still-saving')).toBeNull();
      await act(async () => { jest.advanceTimersByTime(5000); });
      expect(screen.getByTestId('reset-still-saving')).toBeTruthy();
      await act(async () => { jest.advanceTimersByTime(2000); });
      expect(mockRefresh).toHaveBeenCalled();
      await act(async () => { update.resolve('rejected_same'); });
    } finally { jest.useRealTimers(); }
  });
});

describe('FinalSignOut and the reauth cleanup', () => {
  test('KAN-344: a cleanup finished in phase complete leads to the pantry, not to sign-in', async () => {
    const session = { user: { id: 'u1' } };
    mockAuth.mockReturnValue({ ...base, session, credentialOp: marker('complete') });
    const view = await render(<ResetPassword />);
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
    mockAuth.mockReturnValue({ ...base, session });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
  });

  // ReauthRequired: the library has answered, the screen still re-reads the marker, and only now does the recovery session go away.
  // The same link must not be exchanged again then: the code verifier is used up, and that answer would replace the real one.
  test('KAN-344: a session that goes away while the screen re-reads the marker does not use the link a second time', async () => {
    const first = pending();
    const second = pending();
    const answers = [first.promise, second.promise];
    // As in the library (lib/password-recovery.ts): a call made while one is in flight gets the same promise, a later one is new.
    let inFlight: Promise<unknown> | null = null;
    mockExchange.mockImplementation(() => {
      if (inFlight) return inFlight;
      const request = answers.shift()!;
      inFlight = request;
      void request.finally(() => { inFlight = null; });
      return request;
    });
    const reread = pending();
    mockRefresh.mockReturnValueOnce(reread.promise);
    const waiting = { ...base, credentialOp: marker('reauth_required') };
    mockAuth.mockReturnValue(waiting);
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('reauth_required') });
    await view.rerender(<ResetPassword />);
    await act(async () => { first.resolve('unknown'); });
    mockAuth.mockReturnValue(waiting);
    await view.rerender(<ResetPassword />);
    await act(async () => { reread.resolve(undefined); });
    // What the library answers to a second use of the link: the code verifier is gone.
    await act(async () => { second.resolve('missing_verifier'); });
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reset_exchange_unknown);
    expect(mockExchange).toHaveBeenCalledTimes(1);
  });

  test('D-H1-4: shows the finishing text and a Retry that wakes the logout, then re-reads the marker', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { reason: 'changed' }) });
    await render(<ResetPassword />);
    expect(screen.getByTestId('reset-finishing').props.children).toBe(en.signout_finishing);
    expect(screen.queryByTestId('reset-new-password')).toBeNull();
    await press('reset-retry');
    expect(mockResumeFinal).toHaveBeenCalledTimes(1);
    expect(mockRefresh).toHaveBeenCalled();
    expect(mockExchange).not.toHaveBeenCalled();
  });

  test('a lock-wait error from the retry is swallowed', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('dispatching') });
    mockResumeFinal.mockRejectedValue(new Error('PF_AUTH_LOCK_TIMEOUT'));
    await render(<ResetPassword />);
    await press('reset-retry');
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
  });

  test('the reauth cleanup shows the same view; its Retry resumes the cleanup', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u1' } }, credentialOp: marker('reauth_cleanup', { replacement_session_id: 'r1' }) });
    await render(<ResetPassword />);
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
    await press('reset-retry');
    expect(mockResumeReauth).toHaveBeenCalledTimes(1);
    expect(mockResumeFinal).not.toHaveBeenCalled();
  });

  test('a marker that waits for the user goes to sign-in when no link is in the route', async () => {
    mockParams.mockReturnValue({});
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('reauth_required') });
    await render(<ResetPassword />);
    expect(screen.getByTestId('redirect').props.children).toBe('/(auth)/login');
    expect(mockExchange).not.toHaveBeenCalled();
  });

  test('a marker that waits for the user, with a session on the device, goes to sign-in and exchanges nothing', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u2' } }, user: { id: 'u2' }, credentialOp: marker('reauth_required') });
    await render(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('redirect').props.children).toBe('/(auth)/login');
    expect(mockExchange).not.toHaveBeenCalled();
  });

  for (const [reason, notice] of [['changed', 'changed'], ['unknown', 'unknown'], [undefined, 'unknown']] as const) {
    test(`a proven logout (${reason}) ends on sign-in with the ${notice} message`, async () => {
      mockAuth.mockReturnValue({ ...base, credentialOp: marker('revoked', { reason }) });
      const view = await render(<ResetPassword />);
      mockAuth.mockReturnValue({ ...base });
      await view.rerender(<ResetPassword />);
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice, email: 'u1@example.test' } });
      expect(mockExchange).not.toHaveBeenCalled();
    });
  }

  test('KAN-181: a change marker that vanishes after dispatching ends on sign-in with the change_unknown message and the address', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { flow: 'change', reason: 'unknown' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'change_unknown', email: 'u1@example.test' } });
  });

  test('KAN-181: a vanished change marker in dispatching is not a logout (the change screen reports it)', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('dispatching', { flow: 'change' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).not.toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ notice: 'change_unknown' }) }));
  });

  test('KAN-181: a recovery marker that vanishes in signout_pending still ends with the unknown message', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { reason: 'unknown' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'unknown', email: 'u1@example.test' } });
  });

  test('a finished reauth cleanup goes to the pantry and arms the "other devices signed out" notice', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u1' } }, credentialOp: marker('reauth_cleanup') });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u1' } } });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)');
    expect(mockArm).toHaveBeenCalledTimes(1);
  });

  test('an unreadable marker (no account) never arms the notice', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u1' } }, credentialOp: marker('reauth_cleanup', { user_id: '' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u1' } } });
    await view.rerender(<ResetPassword />);
    expect(mockArm).not.toHaveBeenCalled();
  });
});

describe('ReauthRequired: a reset link with no session on the device (final review B, owner 2026-12-03)', () => {
  const waiting = { ...base, credentialOp: marker('reauth_required') };
  beforeEach(() => { mockAuth.mockReturnValue(waiting); });

  test('the link is exchanged once and the progress shows meanwhile (no redirect to sign-in)', async () => {
    mockExchange.mockReturnValue(pending().promise);
    await render(<ResetPassword />);
    await flush();
    expect(mockExchange).toHaveBeenCalledTimes(1);
    expect(mockExchange).toHaveBeenCalledWith({ code: 'link-code' });
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    expect(screen.queryByTestId('redirect')).toBeNull();
  });

  test('the recovery session arriving before the marker is re-read does not send the screen to sign-in', async () => {
    const exchange = pending();
    mockExchange.mockReturnValue(exchange.promise);
    const view = await render(<ResetPassword />);
    await flush();
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('reauth_required') });
    await view.rerender(<ResetPassword />);
    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(screen.getByTestId('reset-progress')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  test('a proven cleanup (recovery): the marker is re-read, RecoveryPending opens, and nothing goes to sign-in or the tabs', async () => {
    mockExchange.mockResolvedValue('recovery');
    const view = await render(<ResetPassword />);
    await flush();
    expect(mockRefresh).toHaveBeenCalled();
    mockAuth.mockReturnValue(recovery);
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-title').props.children).toBe('Set a new password');
    expect(screen.getByTestId('reset-email-label').props.children).toBe('For');
    expect(screen.getByTestId('reset-email').props.children).toBe('ada@example.test');
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockArm).not.toHaveBeenCalled();
    expect(mockExchange).toHaveBeenCalledTimes(1);
  });

  test('an unproven cleanup shows Finishing and resumes it; when it clears, the recovery session shows the form (no tabs, no notice)', async () => {
    mockExchange.mockResolvedValue('cleanup_pending');
    const view = await render(<ResetPassword />);
    await flush();
    expect(mockResumeReauth).toHaveBeenCalledTimes(1);
    const cleanup = { ...recovery, credentialOp: marker('reauth_cleanup', { replacement_session_id: 'rs-1' }) };
    mockAuth.mockReturnValue(cleanup);
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-finishing')).toBeTruthy();
    expect(screen.queryByTestId('reset-new-password')).toBeNull();
    mockAuth.mockReturnValue(recovery);
    await view.rerender(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('reset-title')).toBeTruthy();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockArm).not.toHaveBeenCalled();
  });

  test('another account: the reauth_wrong_account text with the Forgot password and sign-in actions, nothing about other devices', async () => {
    mockExchange.mockResolvedValue('wrong_account');
    await render(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reauth_wrong_account);
    expect(mockAnnounceError).toHaveBeenCalledWith(en.reauth_wrong_account);
    expect(screen.queryByTestId('redirect')).toBeNull();
    await press('reset-forgot');
    expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/forgot-password');
    await press('reset-login');
    expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/login');
  });

  test('KAN-207 review: the wrong-account Forgot password carries no address although another user is signed in', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u2', email: 'bob@example.test' } }, user: { id: 'u2', email: 'bob@example.test' } });
    mockExchange.mockResolvedValue('wrong_account');
    await render(<ResetPassword />);
    await flush();
    await press('reset-forgot');
    expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/forgot-password');
  });

  test('the recovery session was lost before the 204: back to sign-in', async () => {
    mockExchange.mockResolvedValue('reauth_required');
    await render(<ResetPassword />);
    await flush();
    expect(screen.getByTestId('redirect').props.children).toBe('/(auth)/login');
  });

  // Re-review Minor 3: the branches follow the exchange outcome, not the context snapshot, which may still be (or be again) without the marker.
  test('reauth_required outcome while the context shows no marker: sign-in, not an endless spinner', async () => {
    mockExchange.mockImplementation(async () => { mockAuth.mockReturnValue({ ...base }); return 'reauth_required'; });
    const view = await render(<ResetPassword />);
    await flush();
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('redirect').props.children).toBe('/(auth)/login');
  });

  test('wrong_account outcome while the context never showed the marker: the wrong-account text, not an endless spinner', async () => {
    mockAuth.mockReturnValue({ ...base });
    mockExchange.mockResolvedValue('wrong_account');
    const view = await render(<ResetPassword />);
    await flush();
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reauth_wrong_account);
  });

  test('wrong_account outcome while the context snapshot lost the marker after the exchange: still the wrong-account text', async () => {
    mockExchange.mockImplementation(async () => { mockAuth.mockReturnValue({ ...base }); return 'wrong_account'; });
    const view = await render(<ResetPassword />);
    await flush();
    await view.rerender(<ResetPassword />);
    expect(screen.getByTestId('reset-problem').props.children).toBe(en.reauth_wrong_account);
  });

  for (const [outcome, text] of [['unknown', en.reset_exchange_unknown], ['invalid', en.reset_link_expired], ['missing_verifier', en.reset_link_other_device]] as const) {
    test(`${outcome}: the link problem with its way out, the marker stays (no Finishing view)`, async () => {
      mockExchange.mockResolvedValue(outcome);
      await render(<ResetPassword />);
      await flush();
      expect(screen.getByTestId('reset-problem').props.children).toBe(text);
      expect(screen.queryByTestId('reset-finishing')).toBeNull();
      expect(mockReplace).not.toHaveBeenCalled();
    });
  }
});

describe('KAN-197 stalled sign-out', () => {
  test('a stall shows the stalled text with Retry enabled and never leaves the view', async () => {
    mockStallPending.mockReturnValue(true);
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { reason: 'changed' }) });
    await render(<ResetPassword />);
    expect(screen.getByTestId('reset-stalled').props.children).toBe(en.signout_stalled);
    expect(screen.getByTestId('reset-retry').props.accessibilityState?.disabled).toBeFalsy();
    expect(mockReplace).not.toHaveBeenCalled();
    await setStall(false); expect(screen.queryByTestId('reset-stalled')).toBeNull();
  });
  test('no stall: no stalled text, and a later stall shows it', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { reason: 'changed' }) });
    await render(<ResetPassword />);
    expect(screen.queryByTestId('reset-stalled')).toBeNull();
    await setStall(true); expect(screen.getByTestId('reset-stalled')).toBeTruthy();
  });
});

describe('final review C1/C2', () => {
  test('C1: Retry on the Finishing view is available again after a short bound while the loop is still offline', async () => {
    jest.useFakeTimers();
    try {
      mockAuth.mockReturnValue({ ...base, credentialOp: marker('signout_pending', { reason: 'changed' }) });
      mockResumeFinal.mockReturnValue(new Promise(() => undefined)); // the loop never ends while offline
      await render(<ResetPassword />);
      await press('reset-retry');
      expect(screen.getByTestId('reset-retry').props.accessibilityState?.disabled).toBe(true);
      await act(async () => { jest.advanceTimersByTime(3500); });
      expect(screen.getByTestId('reset-retry').props.accessibilityState?.disabled).toBeFalsy();
      expect(mockRefresh).toHaveBeenCalled();
      await press('reset-retry');
      expect(mockResumeFinal).toHaveBeenCalledTimes(2);
    } finally { jest.useRealTimers(); }
  });

  test('C2: a slow update whose marker vanishes before the form reports its outcome leaves for sign-in once', async () => {
    const update = pending();
    mockUpdate.mockReturnValue(update.promise);
    mockAuth.mockReturnValue(recovery);
    const view = await render(<ResetPassword />);
    await fireEvent.changeText(screen.getByTestId('reset-new-password'), PASSWORD);
    await press('reset-submit');
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('signout_pending', { reason: 'changed' }) });
    await view.rerender(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    await act(async () => { update.resolve('signed_out_changed'); });
    await flush();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'changed', email: 'ada@example.test' } });
  });
});

describe('KAN-207: the address travels to sign-in and the request screen as a route parameter', () => {
  test('a finished marker with no known account address and no marker address sends no email parameter', async () => {
    mockAuth.mockReturnValue({ ...base, credentialOp: marker('revoked', { reason: 'changed', email: '' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'changed' } });
  });

  test('the reset account address wins over the marker address', async () => {
    mockAuth.mockReturnValue({ ...recovery, credentialOp: marker('signout_pending', { reason: 'unknown' }) });
    const view = await render(<ResetPassword />);
    mockAuth.mockReturnValue({ ...base });
    await view.rerender(<ResetPassword />);
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'unknown', email: 'ada@example.test' } });
  });

  test('Cancel carries no address', async () => {
    mockAuth.mockReturnValue({ ...recovery });
    await render(<ResetPassword />);
    await press('reset-cancel');
    expect(mockReplace).toHaveBeenLastCalledWith('/(auth)/login');
  });

  test('the request_new notice carries no address', async () => {
    mockAuth.mockReturnValue({ ...base, session: { user: { id: 'u2', email: 'bob@example.test' } }, user: { id: 'u2', email: 'bob@example.test' } });
    mockExchange.mockResolvedValue('already_signed_in');
    await render(<ResetPassword />);
    await flush();
    await press('reset-sign-out');
    expect(mockReplace).toHaveBeenLastCalledWith({ pathname: '/(auth)/login', params: { notice: 'request_new' } });
  });
});
