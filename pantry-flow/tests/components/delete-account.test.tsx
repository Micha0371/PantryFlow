import React from 'react';
import { BackHandler, Linking, ScrollView } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

// Package I-b / KAN-58: the deletion screen on top of the real state machine (lib/account-deletion.ts, proven by
// tests/account-deletion.test.cjs). Only the network, the isolated session and storage are faked; every phase is real.
const mockAnnounce = jest.fn();
const mockReplace = jest.fn();
const mockScreenOptions = jest.fn();
const mockGate = jest.fn();
const mockSignOut = jest.fn(async (): Promise<'signed_out' | 'local'> => 'signed_out');
const mockAuth = jest.fn<{ deletion: unknown; deletionGate: string; user: { id: string; email: string } | null; signOut: () => Promise<'signed_out' | 'local'> }, []>();
const mockLocale = jest.fn<'en' | 'de', []>(() => 'en');

jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: (m: string) => mockAnnounce(m) }));
jest.mock('@/lib/i18n', () => {
  const { en: english } = jest.requireActual('@/lib/i18n/en');
  const { de: german } = jest.requireActual('@/lib/i18n/de');
  return { useTranslation: () => ({ t: (key: string) => (mockLocale() === 'de' ? german : english)[key] ?? key }) };
});
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth() }));
jest.mock('@/components/AuthGate', () => ({ AuthGate: (props: { children: React.ReactNode }) => { mockGate(props); return props.children; } }));
jest.mock('expo-router', () => ({
  Redirect: ({ href }: { href: string }) => { mockReplace(`redirect:${href}`); return null; },
  Stack: { Screen: ({ options }: { options: unknown }) => { mockScreenOptions(options); return null; } },
  useRouter: () => ({ replace: (href: unknown) => mockReplace(href), back: jest.fn() }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import DeleteAccountScreen from '../../app/delete-account';
import { createAccountDeletion, type FunctionAnswer } from '../../lib/account-deletion';
import { en } from '../../lib/i18n/en';
import { de } from '../../lib/i18n/de';

const answer = (status: number, code: string | null, ticket: string | null = null): FunctionAnswer => ({ status, code, ticket });
const pending = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; };

type Calls = { ticket: () => Promise<FunctionAnswer>; request: () => Promise<FunctionAnswer>; status: () => Promise<FunctionAnswer> };
async function setup(calls: Partial<Calls> = {}, options: { signIn?: 'ready' | 'failed' | 'wrong'; marker?: string; waitForResume?: boolean } = {}) {
  const store = new Map<string, string>();
  if (options.marker) store.set('pf.deletion.unknown', options.marker);
  const call = jest.fn(async (path: 'ticket' | 'request' | 'status') => {
    const handler = calls[path] ?? (path === 'ticket' ? async () => answer(200, 'ticket', 'T1') : async () => answer(200, 'deleted'));
    return handler();
  });
  const freshSignIn = jest.fn(async () => options.signIn === 'failed' ? { kind: 'cleanup_pending' } : options.signIn === 'wrong' ? { kind: 'rejected', reason: 'invalid_credentials' } : { kind: 'ready', accessToken: 'fresh' });
  const deletion = createAccountDeletion({
    storage: {
      getItem: async k => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); },
      removeItem: async k => { store.delete(k); }, getAllKeys: async () => [...store.keys()],
    },
    main: () => ({ userId: 'u1', accessToken: 'main' }),
    call: call as never,
    createSession: () => ({ freshSignIn, revoke: async () => ({ kind: 'revoked' }), accountDeleted: () => undefined }) as never,
    localSignOut: async () => undefined, resetProviders: () => undefined, now: () => 0,
  });
  if (options.waitForResume === false) { await act(async () => { void deletion.resume(); await Promise.resolve(); }); } else await act(async () => { await deletion.resume(); });
  mockAuth.mockReturnValue({ deletion, deletionGate: deletion.gateFor('u1'), user: { id: 'u1', email: 'a@example.com' }, signOut: mockSignOut });
  return { deletion, call, freshSignIn, store };
}
const press = async (el: ReturnType<typeof screen.getByTestId>) => { await act(async () => { void fireEvent.press(el); }); };
const typePassword = async (value = 'a long enough password') => { await fireEvent.changeText(screen.getByTestId('delete-password'), value); };
const submitButton = () => screen.getByTestId('delete-submit');
const disabled = (el: ReturnType<typeof submitButton>) => el.props.accessibilityState.disabled;
const backHandlers: Array<Parameters<typeof BackHandler.addEventListener>[1]> = [];
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
  backHandlers.length = 0;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backHandlers.push(handler);
    return { remove: () => { backHandlers.splice(backHandlers.indexOf(handler), 1); } };
  });
  mockAnnounce.mockReset(); mockReplace.mockReset(); mockScreenOptions.mockReset(); mockGate.mockReset(); mockSignOut.mockReset(); mockSignOut.mockResolvedValue('signed_out'); mockLocale.mockReturnValue('en'); });

async function openConfirming(calls: Partial<Calls> = {}, options: Parameters<typeof setup>[1] = {}) {
  const h = await setup(calls, options);
  h.deletion.open();
  await render(<DeleteAccountScreen />);
  return h;
}

test('the screen opts into the deletion gate, or its own closed gate would block it', async () => {
  await openConfirming();
  expect(mockGate).toHaveBeenCalledWith(expect.objectContaining({ allowDeletion: true }));
});

test('Confirming: one disclosure with the 5.2 content, a labelled password field with the visibility toggle, a destructive Delete button and Cancel', async () => {
  await openConfirming();
  expect(screen.getByText(en.deletion_disclosure_what)).toBeTruthy();
  expect(screen.getByText(en.deletion_disclosure_devices)).toBeTruthy();
  expect(screen.getByText(en.deletion_disclosure_records)).toBeTruthy();
  expect(screen.getByTestId('delete-password').props.accessibilityLabel).toBe(en.deletion_password_label);
  expect(screen.getByTestId('delete-password').props.secureTextEntry).toBe(true);
  await press(screen.getByTestId('delete-password-toggle'));
  expect(screen.getByTestId('delete-password').props.secureTextEntry).toBe(false);
  expect(submitButton().props.accessibilityLabel).toBe(en.deletion_submit);
  expect(screen.getByTestId('delete-cancel').props.accessibilityLabel).toBe(en.common_cancel);
});

test('the German screen shows German texts', async () => {
  mockLocale.mockReturnValue('de');
  await openConfirming();
  expect(screen.getByText(de.deletion_disclosure_what)).toBeTruthy();
  expect(screen.getByText(de.deletion_disclosure_devices)).toBeTruthy();
  expect(screen.getByTestId('delete-password').props.accessibilityLabel).toBe(de.deletion_password_label);
  expect(submitButton().props.accessibilityLabel).toBe(de.deletion_submit);
});

test('large font: the content sits in a scroll view and no text is limited to a number of lines', async () => {
  await openConfirming();
  expect(screen.getByTestId('delete-scroll')).toBeTruthy();
  const texts = screen.getAllByText(/./);
  expect(texts.length).toBeGreaterThan(5);
  for (const node of texts) expect(node.props.numberOfLines).toBeUndefined();
});

test('Cancel sends nothing and leaves the screen', async () => {
  const h = await openConfirming();
  await typePassword();
  await press(screen.getByTestId('delete-cancel'));
  expect(h.call).not.toHaveBeenCalled();
  expect(h.freshSignIn).not.toHaveBeenCalled();
  expect(h.deletion.snapshot().phase).toBe('signed_in');
  expect(mockReplace).toHaveBeenCalledWith('redirect:/(tabs)/settings');
});

test('an empty password sends nothing and says so on the field', async () => {
  const h = await openConfirming();
  await press(submitButton());
  expect(h.call).not.toHaveBeenCalled();
  expect(screen.getByText(en.deletion_password_required)).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledWith(en.deletion_password_required);
});

test('Dispatched: the button is disabled, there is no Cancel, a second tap sends nothing, and back is blocked', async () => {
  const request = pending<FunctionAnswer>();
  const h = await openConfirming({ request: () => request.promise });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('dispatched');
  expect(disabled(submitButton())).toBe(true);
  expect(screen.queryByTestId('delete-cancel')).toBeNull();
  expect(screen.getByText(en.deletion_in_progress)).toBeTruthy();
  await press(submitButton());
  expect(h.call.mock.calls.filter(c => c[0] === 'request')).toHaveLength(1);
  // The header back and the swipe are off, and the hardware back is swallowed instead of leaving the screen.
  expect(mockScreenOptions).toHaveBeenLastCalledWith(expect.objectContaining({ headerBackVisible: false, gestureEnabled: false }));
  expect(backHandlers).toHaveLength(1);
  expect(backHandlers[0]({} as never)).toBe(true);
  await act(async () => { request.resolve(answer(200, 'deleted')); });
  // Once nothing is in flight the hardware back is no longer swallowed.
  expect(backHandlers).toHaveLength(0);
});

for (const [name, response, text] of [
  ['not_fresh', answer(401, 'not_fresh'), en.deletion_rejected_password],
  ['reauthenticate', answer(401, 'reauthenticate'), en.deletion_rejected_password],
  ['in_progress', answer(409, 'in_progress'), en.deletion_rejected_in_progress],
  ['rate_limited', answer(429, 'rate_limited'), en.deletion_rejected_rate_limited],
  ['ineligible', answer(409, 'no_household'), en.deletion_rejected_ineligible],
  ['not_deleted', answer(500, 'not_deleted'), en.deletion_rejected_not_deleted],
  ['try_later', answer(503, 'try_later'), en.deletion_rejected_try_later],
] as const) {
  test(`Rejected ${name}: shows its message, announced, and leads back`, async () => {
    const h = await openConfirming({ request: async () => response });
    await typePassword();
    await press(submitButton());
    await flush();
    expect(h.deletion.snapshot().phase).toBe('signed_in');
    expect(screen.getByTestId('delete-notice').props.children).toBe(text);
    expect(screen.getByTestId('delete-notice').props.accessibilityRole).toBe('alert');
    expect(mockAnnounce).toHaveBeenCalledWith(text);
    expect(screen.getByTestId('delete-back')).toBeTruthy();
  });
}

test('a wrong password stays in Confirming with the message on the field, announced', async () => {
  const h = await openConfirming({}, { signIn: 'wrong' });
  await typePassword('wrong');
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('confirming');
  expect(screen.getByText(en.deletion_err_password)).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledWith(en.deletion_err_password);
  expect(disabled(submitButton())).toBe(false);
});

test('a password that could not be checked stays in Confirming with the check text on the field, announced', async () => {
  const h = await openConfirming({}, { signIn: 'failed' });
  await typePassword('whatever');
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('confirming');
  expect(screen.getByText(en.deletion_err_sign_in)).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledWith(en.deletion_err_sign_in);
  expect(disabled(submitButton())).toBe(false);
});

test('a failed ticket stays in Confirming and says nothing was deleted', async () => {
  await openConfirming({ ticket: async () => answer(500, null) });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(screen.getByText(en.deletion_err_ticket)).toBeTruthy();
});

test('Unknown after a send: the not-confirmed text, Check again and the support contact; a still-unknown answer stays', async () => {
  let statusAnswer = answer(503, 'unknown');
  const h = await openConfirming({ request: async () => answer(503, 'unknown'), status: async () => statusAnswer });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('unknown');
  expect(screen.getByTestId('delete-unknown').props.children).toBe(en.deletion_unknown);
  expect(screen.getByText('contact@mwsoftworks.com')).toBeTruthy();
  expect(screen.getByTestId('delete-support').props.accessibilityLabel).toBe(en.settings_contact_support);
  const openURL = jest.spyOn(Linking, 'openURL').mockImplementation(async () => undefined as never);
  try {
    await press(screen.getByTestId('delete-support'));
    expect(openURL).toHaveBeenCalledWith('mailto:contact@mwsoftworks.com?subject=PantryFlow%20account%20deletion');
  } finally {
    openURL.mockRestore();
  }
  expect(screen.queryByTestId('delete-submit')).toBeNull();
  await press(screen.getByTestId('delete-check-again'));
  await flush();
  expect(h.call.mock.calls.filter(c => c[0] === 'status')).toHaveLength(1);
  expect(h.deletion.snapshot().phase).toBe('unknown');
  expect(screen.getByTestId('delete-check-again')).toBeTruthy();
  statusAnswer = answer(200, 'not_deleted');
  await press(screen.getByTestId('delete-check-again'));
  await flush();
  expect(h.deletion.snapshot().phase).toBe('signed_in');
  expect(screen.getByTestId('delete-notice').props.children).toBe(en.deletion_not_deleted);
});

test('Unknown found at app start (marker on the device): the gate-closed user reaches Check again here', async () => {
  const status = pending<FunctionAnswer>();
  const h = await setup({ status: () => status.promise }, { marker: JSON.stringify({ user_id: 'u1', request: 'dispatching', at: '2026-12-05T00:00:00.000Z' }), waitForResume: false });
  await render(<DeleteAccountScreen />);
  // Reconciling: the button waits, it is not pressable twice.
  expect(h.deletion.snapshot().phase).toBe('reconciling');
  expect(disabled(screen.getByTestId('delete-check-again'))).toBe(true);
  await act(async () => { status.resolve(answer(503, 'unknown')); });
  expect(disabled(screen.getByTestId('delete-check-again'))).toBe(false);
  expect(screen.getByTestId('delete-unknown')).toBeTruthy();
});

test('a deleted account moves to the signed-out Account deleted screen', async () => {
  await openConfirming({ request: async () => answer(200, 'deleted') });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(mockReplace).toHaveBeenCalledWith('/account-deleted');
});

test('entering without opening (a stale link) goes back to Settings', async () => {
  await setup();
  await render(<DeleteAccountScreen />);
  expect(mockReplace).toHaveBeenCalledWith('redirect:/(tabs)/settings');
});

// Final review, Important 2: a paused server refuses at the ticket stage, which is where the screen meets it.
test('a paused server (503 maintenance at the ticket) shows the try-later text as a notice and the button is enabled again', async () => {
  const h = await openConfirming({ ticket: async () => answer(503, 'maintenance') });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('confirming');
  expect(screen.getByTestId('delete-notice').props.children).toBe(en.deletion_rejected_try_later);
  expect(mockAnnounce).toHaveBeenCalledWith(en.deletion_rejected_try_later);
  expect(disabled(submitButton())).toBe(false);
  expect(h.freshSignIn).not.toHaveBeenCalled();
  expect(h.call.mock.calls.filter(c => c[0] === 'request')).toHaveLength(0);
  expect(screen.getByTestId('delete-cancel')).toBeTruthy();
});

// KAN-59 (I-c, PR 4): the try-later refusal is a notice above the form, not the password field's error.
test('a paused refusal is shown as a notice and not as the password field\'s error', async () => {
  const h = await openConfirming({ ticket: async () => answer(503, 'maintenance') });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('confirming');
  const notice = screen.getByTestId('delete-notice');
  expect(notice.props.children).toBe(en.deletion_rejected_try_later);
  expect(notice.props.accessibilityRole).toBe('alert');
  // Input gives its error text no testID: the text appears once, and that one element is the notice (not also the field's error).
  const shown = screen.getAllByText(en.deletion_rejected_try_later);
  expect(shown).toHaveLength(1);
  expect(shown[0].props.testID).toBe('delete-notice');
  expect(screen.getByTestId('delete-submit')).toBeTruthy();
  expect(screen.getByTestId('delete-cancel')).toBeTruthy();
});

// The notice sits above the field: with the keyboard open or a large font it must be brought into view by the screen itself, at its measured y
// (the layout event arrives after the commit that mounts the notice).
const layoutAt = (y: number) => fireEvent(screen.getByTestId('delete-notice'), 'layout', { nativeEvent: { layout: { x: 0, y, width: 300, height: 40 } } });

test('the first paused refusal scrolls to the notice once it is measured', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  try {
    await openConfirming({ ticket: async () => answer(503, 'maintenance') });
    await typePassword();
    await press(submitButton());
    await flush();
    // Not measured yet: no scroll to a guessed position.
    expect(scrollTo).not.toHaveBeenCalled();
    await act(async () => { layoutAt(240); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 240, animated: true });
  } finally {
    scrollTo.mockRestore();
  }
});

test('a repeated paused refusal scrolls to the measured y again', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  try {
    const h = await openConfirming({ ticket: async () => answer(503, 'maintenance') });
    await typePassword();
    await press(submitButton());
    await flush();
    await act(async () => { layoutAt(240); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await press(submitButton());
    await flush();
    expect(h.deletion.snapshot().phase).toBe('confirming');
    // The notice may have stayed mounted (already measured) or been mounted anew (measured by a fresh layout event).
    if (scrollTo.mock.calls.length === 1) await act(async () => { layoutAt(240); });
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 240, animated: true });
  } finally {
    scrollTo.mockRestore();
  }
});

test('a layout event without a pending refusal does not scroll', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  try {
    await openConfirming({ ticket: async () => answer(503, 'maintenance') });
    await typePassword();
    await press(submitButton());
    await flush();
    await act(async () => { layoutAt(240); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    await act(async () => { layoutAt(300); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
  } finally {
    scrollTo.mockRestore();
  }
});

test('a wrong-connection failed start does not scroll to a notice', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  try {
    await openConfirming({ ticket: async () => { throw new Error('connection lost'); } });
    await typePassword();
    await press(submitButton());
    await flush();
    expect(screen.getByText(en.deletion_err_ticket)).toBeTruthy();
    expect(scrollTo).not.toHaveBeenCalled();
  } finally {
    scrollTo.mockRestore();
  }
});

test('a wrong-connection failed start is still shown at the password field', async () => {
  await openConfirming({ ticket: async () => { throw new Error('connection lost'); } });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(screen.getByText(en.deletion_err_ticket)).toBeTruthy();
  expect(screen.queryByTestId('delete-notice')).toBeNull();
});

// Owner-mandated: the response of the request is lost; only the status answer tells the truth.
test('a lost response: one request, Unknown, then exactly one status call decides, and a deleted account ends on the Account deleted screen', async () => {
  const h = await openConfirming({
    request: async () => { throw new Error('connection lost'); },
    status: async () => answer(200, 'deleted'),
  });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('unknown');
  expect(screen.getByTestId('delete-unknown')).toBeTruthy();
  expect(screen.queryByText(en.deletion_not_deleted)).toBeNull();
  expect(h.call.mock.calls.filter(c => c[0] === 'status')).toHaveLength(0);
  await press(screen.getByTestId('delete-check-again'));
  await flush();
  expect(h.call.mock.calls.filter(c => c[0] === 'request')).toHaveLength(1);
  expect(h.call.mock.calls.filter(c => c[0] === 'status')).toHaveLength(1);
  expect(h.deletion.snapshot().phase).toBe('cleaned_up');
  expect(mockReplace).toHaveBeenCalledWith('/account-deleted');
});

// Owner-mandated ping-pong guard: while the gate is not clear, AuthGate sends other routes here, so this screen must not send the user back.
test('signed_in with the marker not yet read does not redirect to Settings, even when the context gate is stale and says clear', async () => {
  const marker = JSON.stringify({ user_id: 'u1', request: 'dispatching', at: '2026-12-05T00:00:00.000Z' });
  const store = new Map<string, string>([['pf.deletion.unknown', marker]]);
  const deletion = createAccountDeletion({
    storage: { getItem: async k => store.get(k) ?? null, setItem: async (k, v) => { store.set(k, v); }, removeItem: async k => { store.delete(k); }, getAllKeys: async () => [...store.keys()] },
    main: () => ({ userId: 'u1', accessToken: 'main' }), call: (async () => answer(503, 'unknown')) as never,
    createSession: () => ({}) as never, localSignOut: async () => undefined, resetProviders: () => undefined, now: () => 0,
  });
  expect(deletion.gateFor('u1')).toBe('checking');
  mockAuth.mockReturnValue({ deletion, deletionGate: 'clear', user: { id: 'u1', email: 'a@example.com' }, signOut: mockSignOut });
  await render(<DeleteAccountScreen />);
  expect(mockReplace).not.toHaveBeenCalledWith('redirect:/(tabs)/settings');
  // Once the gate is open the stale link still goes back to Settings.
  await act(async () => { await deletion.resume(); });
  expect(deletion.gateFor('u1')).toBe('unknown');
  expect(screen.getByTestId('delete-unknown')).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalledWith('redirect:/(tabs)/settings');
});

// Owner decision 2026-12-06 (item 11): the Unknown screen has a way out.
test('Unknown has a Sign out button that signs out through the app sign-out, keeps the marker and leaves for sign-in', async () => {
  const h = await openConfirming({ request: async () => answer(503, 'unknown') });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('unknown');
  const button = screen.getByTestId('delete-sign-out');
  expect(button.props.accessibilityLabel).toBe(en.auth_logout);
  await press(button);
  await flush();
  expect(mockSignOut).toHaveBeenCalledTimes(1);
  expect(mockReplace).toHaveBeenCalledWith('/(auth)/login');
  expect(h.store.has('pf.deletion.unknown')).toBe(true);
});

test('a Sign out that only reached this device leaves for sign-in with the signed_out_local notice', async () => {
  mockSignOut.mockResolvedValueOnce('local');
  await openConfirming({ request: async () => answer(503, 'unknown') });
  await typePassword();
  await press(submitButton());
  await flush();
  await press(screen.getByTestId('delete-sign-out'));
  await flush();
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/(auth)/login', params: { notice: 'signed_out_local' } });
  expect(screen.queryByText(en.err_signout)).toBeNull();
});

test('a Sign out that fails says so and stays on the Unknown screen', async () => {
  mockSignOut.mockRejectedValue(new Error('offline'));
  await openConfirming({ request: async () => answer(503, 'unknown') });
  await typePassword();
  await press(submitButton());
  await flush();
  await press(screen.getByTestId('delete-sign-out'));
  await flush();
  expect(screen.getByText(en.err_signout)).toBeTruthy();
  expect(mockReplace).not.toHaveBeenCalledWith('/(auth)/login');
  expect(screen.getByTestId('delete-unknown')).toBeTruthy();
});

test('the Sign out button is only on the Unknown screen', async () => {
  await openConfirming();
  expect(screen.queryByTestId('delete-sign-out')).toBeNull();
  await screen.unmount();
  const h = await openConfirming({ request: async () => answer(503, 'try_later') });
  await typePassword();
  await press(submitButton());
  await flush();
  expect(h.deletion.snapshot().phase).toBe('signed_in');
  expect(screen.queryByTestId('delete-sign-out')).toBeNull();
});

// KAN-287 (TEST-14): the effect's own scroll (the notice is already measured) is not reached by a repeated refusal: submit() passes through
// fresh_auth, which clears the notice, so the notice is measured anew. A republish of the same phase and notice (resume() after a sign-in
// check publishes checkedUser and bumps the version) keeps the measured notice and scrolls to it at once.
test('a republished paused refusal scrolls at once to the already measured notice, without a new layout event', async () => {
  const scrollTo = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
  try {
    const h = await openConfirming({ ticket: async () => answer(503, 'maintenance') });
    await typePassword();
    await press(submitButton());
    await flush();
    await act(async () => { layoutAt(240); });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const before = h.deletion.snapshot();
    await act(async () => { await h.deletion.resume(); });
    const after = h.deletion.snapshot();
    expect(after.phase).toBe('confirming');
    expect(after.notice).toEqual(before.notice);
    expect(after.version).toBeGreaterThan(before.version);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 240, animated: true });
  } finally {
    scrollTo.mockRestore();
  }
});

// KAN-287: the notice view after a decided "not deleted" offers Try again (back to the form) and Back (to Settings).
async function notDeletedNotice() {
  const h = await setup({ status: async () => answer(200, 'not_deleted') }, { marker: JSON.stringify({ user_id: 'u1', request: 'dispatching', at: '2026-12-05T00:00:00.000Z' }) });
  expect(h.deletion.snapshot()).toEqual(expect.objectContaining({ phase: 'signed_in', notice: { kind: 'not_deleted' } }));
  await render(<DeleteAccountScreen />);
  expect(screen.getByTestId('delete-notice').props.children).toBe(en.deletion_not_deleted);
  expect(screen.queryByTestId('delete-submit')).toBeNull();
  return h;
}

test('Try again on the not-deleted notice opens the confirmation form again, sending nothing', async () => {
  const h = await notDeletedNotice();
  const calls = h.call.mock.calls.length;
  expect(screen.getByTestId('delete-try-again').props.accessibilityLabel).toBe(en.deletion_try_again);
  await press(screen.getByTestId('delete-try-again'));
  expect(h.deletion.snapshot()).toEqual(expect.objectContaining({ phase: 'confirming', notice: null }));
  expect(screen.getByTestId('delete-password')).toBeTruthy();
  expect(submitButton()).toBeTruthy();
  expect(screen.queryByTestId('delete-notice')).toBeNull();
  expect(h.call.mock.calls.length).toBe(calls);
  expect(mockReplace).not.toHaveBeenCalled();
});

test('Back on the not-deleted notice returns to Settings and keeps the deletion closed', async () => {
  const h = await notDeletedNotice();
  await press(screen.getByTestId('delete-back'));
  expect(mockReplace).toHaveBeenCalledWith('/(tabs)/settings');
  expect(h.deletion.snapshot().phase).toBe('signed_in');
});
