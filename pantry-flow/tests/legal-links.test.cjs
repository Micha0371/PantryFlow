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
const SettingsSection = load('components/SettingsSection.tsx', { 'react-native': native, '@/lib/theme': theme });
const catalogue = {
  settings_privacy: 'Privacy',
  settings_privacy_policy: 'Privacy policy',
  settings_delete_account: 'Account deletion (website)',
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
  const i18n = { useTranslation: () => ({ locale, t: k => catalogue[k] ?? `<<${k}>>` }) };
  const { LegalLinks } = load('components/LegalLinks.tsx', {
    'react-native': { ...native, Linking },
    '@/lib/theme': theme,
    '@/lib/legal-links': links,
    '@/components/InlineError': { InlineError },
    '@/components/SettingsSection': SettingsSection,
    '@/hooks/useOpenLegalPage': load('hooks/useOpenLegalPage.ts', { 'react-native': { Linking }, '@/lib/legal-links': links, '@/lib/i18n': i18n }),
    '@/lib/i18n': i18n,
  });
  let view;
  return {
    opened,
    async mount() { await act(async () => { view = create(React.createElement(LegalLinks)); }); },
    link: id => view.root.findAll(n => n.props.testID === id && n.type === 'Pressable')[0],
    async press(id) { await act(async () => { await this.link(id).props.onPress(); }); },
    errorText: () => view.root.findAll(n => n.props.testID === 'legal-link-error' && n.type === 'Text').map(n => n.props.children),
    heading: () => view.root.findAll(n => n.type === 'Text' && n.props.children === 'Privacy')[0],
    text: () => view.root.findAll(n => n.type === 'Text').map(n => n.props.children),
    dispose() { act(() => view.unmount()); },
  };
}

test('Settings shows a privacy section with two links that TalkBack announces as links opening the browser', async () => {
  const f = fixture();
  await f.mount();
  for (const [id, label] of [['legal-privacy-policy', 'Privacy policy'], ['legal-delete-account', 'Account deletion (website)']]) {
    const link = f.link(id);
    assert.ok(link, id);
    assert.equal(link.props.accessibilityRole, 'link');
    assert.equal(link.props.accessibilityLabel, label);
    assert.equal(link.props.accessibilityHint, 'Opens in your browser');
  }
  assert.ok(f.text().includes('Privacy'), 'section heading');
  assert.equal(f.heading().props.accessibilityRole, 'header');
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

// Settings with its own modules inert: LegalLinks, OptionChips and Button are plain elements here.
async function renderSettings({ email, config = { version: '0.1.0', android: { versionCode: 2 } }, open = async () => {}, realLegal = false } = {}) {
  const opened = [];
  const Linking = { openURL: async url => { opened.push(url); return open(url); } };
  const rn = { ...native, Linking };
  const { default: Settings } = load('app/(tabs)/settings.tsx', {
    'react-native': rn, '@/lib/theme': theme, '@/lib/language': load('lib/language.ts'),
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { useRouter: () => ({ replace() {} }) },
    'expo-constants': { __esModule: true, default: { expoConfig: config } },
    '@/lib/app-version': load('lib/app-version.ts'),
    '@/components/SettingsSection': load('components/SettingsSection.tsx', { 'react-native': rn, '@/lib/theme': theme }),
    '@/components/Button': { Button: 'Button' }, '@/components/InlineError': { InlineError },
    '@/components/OptionChips': { OptionChips: 'OptionChips' },
    '@/components/LegalLinks': realLegal
      ? load('components/LegalLinks.tsx', { 'react-native': rn, '@/lib/theme': theme, '@/lib/legal-links': links, '@/components/InlineError': { InlineError }, '@/components/SettingsSection': load('components/SettingsSection.tsx', { 'react-native': rn, '@/lib/theme': theme }), '@/hooks/useOpenLegalPage': load('hooks/useOpenLegalPage.ts', { 'react-native': rn, '@/lib/legal-links': links, '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k }) } }), '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k }) } })
      : { LegalLinks: 'LegalLinks' },
    '@/lib/auth': { useAuth: () => ({ user: { id: 'u1', email }, signOut: async () => {} }) },
    '@/lib/i18n': { useTranslation: () => ({ locale: 'en', t: k => k, setLocale() {} }) },
    '@/lib/profile-language': { saveProfileLanguage: async () => {}, setPendingLanguage: async () => {}, clearPendingLanguage: async () => {}, noteLanguageChoice() {} },
  });
  let view;
  await act(async () => { view = create(React.createElement(Settings)); });
  return { view, opened };
}
test('Settings scrolls, so Sign Out stays reachable when large text makes the content taller than the screen', async () => {
  // Pre-RC review 2026-11-30: with the privacy section, a small phone at the largest font could
  // push Sign Out under the tab bar of a fixed screen.
  const { view } = await renderSettings();

  const scroll = view.root.findAll(n => n.type === 'ScrollView' && n.props.testID === 'settings-scroll');
  assert.equal(scroll.length, 1, 'Settings content sits in one ScrollView');
  for (const pick of [n => n.type === 'OptionChips', n => n.type === 'LegalLinks', n => n.type === 'Button' && n.props.testID === 'settings-signout']) {
    assert.equal(scroll[0].findAll(pick).length, 1, 'each part of Settings is inside the ScrollView');
  }
  // The content can grow past the screen; padding moves to the content, not the frame.
  assert.equal(scroll[0].props.contentContainerStyle.flexGrow, 1);
  act(() => view.unmount());
});

test('KAN-183: Sign Out sits in the Account section as a secondary button, before the language row and the privacy links', async () => {
  const { view } = await renderSettings();

  const order = view.root.findAll(n => n.type === 'OptionChips' || n.type === 'LegalLinks' || (n.type === 'Button' && n.props.testID === 'settings-signout')).map(n => n.type);
  assert.deepEqual(order, ['Button', 'OptionChips', 'LegalLinks']);
  const button = view.root.findAll(n => n.type === 'Button' && n.props.testID === 'settings-signout')[0];
  assert.equal(button.props.variant, 'secondary', 'Sign Out is a routine action: secondary; Delete account is a text link in LegalLinks');
  // renderSettings loads its own SettingsSection, so the section is found by its title (t returns the key here).
  let section = button.parent;
  while (section && section.props.title === undefined) section = section.parent;
  assert.ok(section, 'the button is inside a titled Settings section');
  assert.equal(section.props.title, 'settings_account');
  act(() => view.unmount());
});

const textOf = (view, id) => view.root.findAll(n => n.props.testID === id && n.type === 'Text').map(n => n.props.children.join ? n.props.children.join('') : n.props.children);

test('Settings shows the signed-in email in one wrapping text, and omits the line without an email', async () => {
  const { view } = await renderSettings({ email: 'anna@example.com' });
  assert.deepEqual(textOf(view, 'settings-account-email'), ['anna@example.com']);
  const node = view.root.findAll(n => n.props.testID === 'settings-account-email' && n.type === 'Text')[0];
  assert.equal(node.props.numberOfLines, undefined);
  act(() => view.unmount());

  const none = await renderSettings({ email: undefined });
  assert.deepEqual(textOf(none.view, 'settings-account-email'), []);
  act(() => none.view.unmount());
});

test('Settings order is Account (with Sign Out), Language, Privacy, Help, and section titles are headers', async () => {
  const { view } = await renderSettings({ email: 'anna@example.com' });
  const order = view.root.findAll(n => n.props.testID === 'settings-account-email' || n.type === 'OptionChips' || n.type === 'LegalLinks'
    || n.props.testID === 'settings-contact-support' || n.props.testID === 'settings-version' || n.props.testID === 'settings-signout')
    .map(n => n.props.testID ?? n.type);
  assert.deepEqual(order, ['settings-account-email', 'settings-signout', 'OptionChips', 'LegalLinks', 'settings-contact-support', 'settings-version']);
  act(() => view.unmount());

  // The real Privacy section joins the other three as a header.
  const real = await renderSettings({ email: 'anna@example.com', realLegal: true });
  const headers = real.view.root.findAll(n => n.type === 'Text' && n.props.accessibilityRole === 'header').map(n => n.props.children);
  assert.deepEqual(headers, ['settings_account', 'settings_language', 'settings_privacy', 'settings_help']);
  act(() => real.view.unmount());
});

test('Contact support opens exactly the support mailto, as a link of at least 48 dp', async () => {
  const { view, opened } = await renderSettings({ email: 'a@b.c' });
  const row = view.root.findAll(n => n.props.testID === 'settings-contact-support' && n.type === 'Pressable')[0];
  assert.equal(row.props.accessibilityRole, 'link');
  assert.equal(row.props.accessibilityHint, 'settings_opens_email');
  const rested = row.props.style({ pressed: false }).flat().filter(Boolean);
  assert.ok(rested.some(s => s.minHeight >= 48));
  assert.ok(row.props.style({ pressed: true }).flat().some(s => s && s.opacity === 0.7));
  await act(async () => { await row.props.onPress(); });
  assert.deepEqual(opened, ['mailto:contact@mwsoftworks.com?subject=PantryFlow%20beta']);
  assert.equal(view.root.findAll(n => n.type === 'Text' && n.props.children === 'err_open_link').length, 0);
  act(() => view.unmount());
});

test('Settings always shows the support address as selectable text matching the mailto address', async () => {
  // Owner decision 2026-12-01: if the mail app cannot open, the user can still copy the address.
  const { view, opened } = await renderSettings({ email: 'a@b.c', open: async () => { throw new Error('no mail app'); } });
  const nodes = view.root.findAll(n => n.props.testID === 'settings-support-address' && n.type === 'Text');
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].props.selectable, true);
  assert.equal(nodes[0].props.children, 'contact@mwsoftworks.com');
  const row = view.root.findAll(n => n.props.testID === 'settings-contact-support' && n.type === 'Pressable')[0];
  await act(async () => { await row.props.onPress(); });
  assert.equal(opened[0].slice('mailto:'.length).split('?')[0], nodes[0].props.children);
  assert.equal(view.root.findAll(n => n.props.testID === 'settings-support-address' && n.type === 'Text').length, 1, 'still shown after a failed open');
  act(() => view.unmount());
});

test('a mail app that cannot be opened shows err_open_link', async () => {
  const { view } = await renderSettings({ email: 'a@b.c', open: async () => { throw new Error('no mail app'); } });
  const row = view.root.findAll(n => n.props.testID === 'settings-contact-support' && n.type === 'Pressable')[0];
  await act(async () => { await row.props.onPress(); });
  assert.equal(view.root.findAll(n => n.type === 'Text' && n.props.children === 'err_open_link').length, 1);
  act(() => view.unmount());
});

test('the version row shows the version and build, and is omitted without a version', async () => {
  const { view } = await renderSettings({ email: 'a@b.c' });
  assert.deepEqual(textOf(view, 'settings-version'), ['settings_version 0.1.0 (2)']);
  act(() => view.unmount());

  const none = await renderSettings({ email: 'a@b.c', config: {} });
  assert.deepEqual(textOf(none.view, 'settings-version'), []);
  act(() => none.view.unmount());
});
