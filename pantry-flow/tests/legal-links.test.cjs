const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// Google Play requires an in-app link to the privacy policy and an in-app path to account
// deletion; a link to the deletion web page counts (owner decision 2026-11-30: in the release
// candidate, B5). The pages live on householdkit.app, one per language.

const theme = load('lib/theme.ts');
const native = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: { create: s => s } };
const InlineError = load('components/InlineError.tsx', { 'react-native': native }).InlineError;
const links = load('lib/legal-links.ts');
const catalogue = {
  settings_privacy: 'Privacy',
  settings_privacy_policy: 'Privacy policy',
  settings_delete_account: 'Delete account',
  settings_opens_browser: 'Opens in your browser',
  err_open_link: 'Could not open the page.',
};

test('each legal page has one householdkit.app address per language', () => {
  assert.equal(links.legalUrl('privacy', 'en'), 'https://householdkit.app/pantryflow/privacy');
  assert.equal(links.legalUrl('privacy', 'de'), 'https://householdkit.app/pantryflow/datenschutz');
  assert.equal(links.legalUrl('deleteAccount', 'en'), 'https://householdkit.app/pantryflow/delete-account');
  assert.equal(links.legalUrl('deleteAccount', 'de'), 'https://householdkit.app/pantryflow/konto-loeschen');
});

function fixture({ locale = 'en', open = async () => {} } = {}) {
  const opened = [];
  const Linking = { openURL: async url => { opened.push(url); return open(url); } };
  const { LegalLinks } = load('components/LegalLinks.tsx', {
    'react-native': { ...native, Linking },
    '@/lib/theme': theme,
    '@/lib/legal-links': links,
    '@/components/InlineError': { InlineError },
    '@/lib/i18n': { useTranslation: () => ({ locale, t: k => catalogue[k] ?? `<<${k}>>` }) },
  });
  let view;
  return {
    opened,
    async mount() { await act(async () => { view = create(React.createElement(LegalLinks)); }); },
    link: id => view.root.findAll(n => n.props.testID === id && n.type === 'Pressable')[0],
    async press(id) { await act(async () => { await this.link(id).props.onPress(); }); },
    errorText: () => view.root.findAll(n => n.props.testID === 'legal-link-error' && n.type === 'Text').map(n => n.props.children),
    text: () => view.root.findAll(n => n.type === 'Text').map(n => n.props.children),
    dispose() { act(() => view.unmount()); },
  };
}

test('Settings shows a privacy section with two links that TalkBack announces as links opening the browser', async () => {
  const f = fixture();
  await f.mount();
  for (const [id, label] of [['legal-privacy-policy', 'Privacy policy'], ['legal-delete-account', 'Delete account']]) {
    const link = f.link(id);
    assert.ok(link, id);
    assert.equal(link.props.accessibilityRole, 'link');
    assert.equal(link.props.accessibilityLabel, label);
    assert.equal(link.props.accessibilityHint, 'Opens in your browser');
  }
  assert.ok(f.text().includes('Privacy'), 'section heading');
  assert.deepEqual(f.errorText(), []);
  f.dispose();
});

test('the links open the page in the app language', async () => {
  const en = fixture({ locale: 'en' });
  await en.mount();
  await en.press('legal-privacy-policy');
  await en.press('legal-delete-account');
  assert.deepEqual(en.opened, ['https://householdkit.app/pantryflow/privacy', 'https://householdkit.app/pantryflow/delete-account']);
  en.dispose();

  const de = fixture({ locale: 'de' });
  await de.mount();
  await de.press('legal-privacy-policy');
  await de.press('legal-delete-account');
  assert.deepEqual(de.opened, ['https://householdkit.app/pantryflow/datenschutz', 'https://householdkit.app/pantryflow/konto-loeschen']);
  de.dispose();
});

test('a page that cannot be opened shows an error, and the next successful open clears it', async () => {
  let fail = true;
  const f = fixture({ open: async () => { if (fail) throw new Error('no browser'); } });
  await f.mount();
  await f.press('legal-delete-account');
  assert.deepEqual(f.errorText(), ['Could not open the page.']);
  fail = false;
  await f.press('legal-privacy-policy');
  assert.deepEqual(f.errorText(), []);
  f.dispose();
});

test('Settings scrolls, so Sign Out stays reachable when large text makes the content taller than the screen', async () => {
  // Pre-RC review 2026-11-30: with the privacy section, a small phone at the largest font could
  // push Sign Out under the tab bar of a fixed screen.
  const { default: Settings } = load('app/(tabs)/settings.tsx', {
    'react-native': native, '@/lib/theme': theme, '@/lib/language': load('lib/language.ts'),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ replace() {} }) },
    '@/components/Button': { Button: 'Button' }, '@/components/InlineError': { InlineError },
    '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/components/LegalLinks': { LegalLinks: 'LegalLinks' },
    '@/lib/auth': { useAuth: () => ({ user: { id: 'u1' }, signOut: async () => {} }) },
    '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k, setLocale() {} }) },
    '@/lib/profile-language': { saveProfileLanguage: async () => {}, setPendingLanguage: async () => {}, clearPendingLanguage: async () => {}, noteLanguageChoice() {} },
  });
  let view;
  await act(async () => { view = create(React.createElement(Settings)); });
  const scroll = view.root.findAll(n => n.type === 'ScrollView' && n.props.testID === 'settings-scroll');
  assert.equal(scroll.length, 1, 'Settings content sits in one ScrollView');
  for (const pick of [n => n.type === 'OptionChips', n => n.type === 'LegalLinks', n => n.type === 'Button' && n.props.testID === 'settings-signout']) {
    assert.equal(scroll[0].findAll(pick).length, 1, 'each part of Settings is inside the ScrollView');
  }
  // The content can grow past the screen; padding moves to the content, not the frame.
  assert.equal(scroll[0].props.contentContainerStyle.flexGrow, 1);
  act(() => view.unmount());
});

test('Settings places the privacy links between the language row and Sign Out', async () => {
  const { default: Settings } = load('app/(tabs)/settings.tsx', {
    'react-native': native, '@/lib/theme': theme, '@/lib/language': load('lib/language.ts'),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ replace() {} }) },
    '@/components/Button': { Button: 'Button' }, '@/components/InlineError': { InlineError },
    '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/components/LegalLinks': { LegalLinks: 'LegalLinks' },
    '@/lib/auth': { useAuth: () => ({ user: { id: 'u1' }, signOut: async () => {} }) },
    '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k, setLocale() {} }) },
    '@/lib/profile-language': { saveProfileLanguage: async () => {}, setPendingLanguage: async () => {}, clearPendingLanguage: async () => {}, noteLanguageChoice() {} },
  });
  let view;
  await act(async () => { view = create(React.createElement(Settings)); });
  const order = view.root.findAll(n => n.type === 'OptionChips' || n.type === 'LegalLinks' || (n.type === 'Button' && n.props.testID === 'settings-signout')).map(n => n.type);
  assert.deepEqual(order, ['OptionChips', 'LegalLinks', 'Button']);
  act(() => view.unmount());
});
