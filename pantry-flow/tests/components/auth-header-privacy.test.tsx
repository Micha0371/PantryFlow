import React from 'react';
import { Linking, useWindowDimensions } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

// UX-13 / KAN-193: the compact auth header and the privacy link on sign-in and registration.
const mockLocale = jest.fn<string, []>(() => 'en');
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ signIn: jest.fn(), signUp: jest.fn(), credentialOp: null, recoverySession: false }) }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  const { de } = jest.requireActual('@/lib/i18n/de');
  return { useTranslation: () => ({ locale: mockLocale(), t: (key: string) => (mockLocale() === 'de' ? de : en)[key] ?? key }) };
});
jest.mock('expo-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => children,
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
}));
jest.mock('@/hooks/useKeyboardOverlap', () => ({ useKeyboardOverlap: () => 0 }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: jest.requireActual('react-native').View }));

import { BrandHeader } from '../../components/BrandHeader';
import LoginScreen from '../../app/(auth)/login';
import RegisterScreen from '../../app/(auth)/register';
import { en } from '../../lib/i18n/en';
import { de } from '../../lib/i18n/de';
import { legalUrl } from '../../lib/legal-links';

const mockDims = useWindowDimensions as unknown as jest.Mock;
const flat = (style: unknown) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
let openURL: jest.SpyInstance;

beforeEach(() => {
  mockLocale.mockReturnValue('en');
  mockDims.mockReturnValue({ width: 411, height: 914, scale: 2.6, fontScale: 1 });
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => { openURL.mockRestore(); });

for (const [height, fontScale, shown] of [[731, 2, false], [731, 1.45, true], [914, 1, true], [914, 1.9, true], [914, 2, false], [958, 2, false], [960, 2, true]] as const) {
  test(`the tagline is ${shown ? 'shown' : 'hidden'} at ${height} dp and font scale ${fontScale}`, async () => {
    mockDims.mockReturnValue({ width: 411, height, scale: 2.6, fontScale });
    await render(<BrandHeader />);
    expect(screen.queryByTestId('brand-tagline') !== null).toBe(shown);
    expect(screen.getByTestId('brand-logo', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('brand-name')).toBeTruthy();
  });
}

const screens = [
  ['login', LoginScreen, 'login-privacy-policy', 'login-privacy-error'],
  ['register', RegisterScreen, 'register-privacy-policy', 'register-privacy-error'],
] as const;

for (const [name, Screen, linkId, errorId] of screens) {
  test(`${name}: the privacy link is a 48 dp link with the existing text`, async () => {
    await render(<Screen />);
    const link = screen.getByTestId(linkId);
    expect(link.props.accessibilityRole).toBe('link');
    expect(flat(link.props.style).minHeight).toBe(48);
    expect(screen.getByText(en.settings_privacy_policy)).toBeTruthy();
    expect(screen.queryByTestId(errorId)).toBeNull();
  });

  for (const [locale, catalogue] of [['en', en], ['de', de]] as const) {
    test(`${name}: pressing it opens the ${locale} privacy page`, async () => {
      mockLocale.mockReturnValue(locale);
      await render(<Screen />);
      expect(screen.getByText(catalogue.settings_privacy_policy)).toBeTruthy();
      await fireEvent.press(screen.getByTestId(linkId));
      expect(openURL).toHaveBeenCalledTimes(1);
      expect(openURL).toHaveBeenCalledWith(legalUrl('privacy', locale));
      expect(screen.queryByTestId(errorId)).toBeNull();
    });
  }

  test(`${name}: a refused open shows err_open_link under the link`, async () => {
    openURL.mockRejectedValue(new Error('no browser'));
    await render(<Screen />);
    await fireEvent.press(screen.getByTestId(linkId));
    expect(screen.getByTestId(errorId).props.children).toBe(en.err_open_link);
  });
}

// Tree order of every testID, for the placement checks below.
const order = () => {
  const out: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node === 'string') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const n = node as { props?: Record<string, unknown>; children?: unknown };
    if (typeof n.props?.testID === 'string') out.push(n.props.testID);
    walk(n.children);
  };
  walk(screen.toJSON());
  return out;
};

test('login: the privacy link comes after the resend row', async () => {
  await render(<LoginScreen />);
  const ids = order();
  expect(ids.indexOf('login-resend-row')).toBeGreaterThanOrEqual(0);
  expect(ids.indexOf('login-privacy-policy')).toBeGreaterThan(ids.indexOf('login-resend-row'));
});

test('register: the privacy link sits between Create Account and the switch row', async () => {
  await render(<RegisterScreen />);
  const ids = order();
  const submit = ids.indexOf('register-submit');
  const link = ids.indexOf('register-privacy-policy');
  const back = ids.indexOf('go-login');
  expect(submit).toBeGreaterThanOrEqual(0);
  expect(link).toBeGreaterThan(submit);
  expect(back).toBeGreaterThan(link);
});
