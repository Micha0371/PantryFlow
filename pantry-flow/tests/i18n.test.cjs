const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');
// The provider reads the build-time default; never depend on a value set in the shell or CI.
delete process.env.EXPO_PUBLIC_DEFAULT_LOCALE;

const language = load('lib/language.ts');
const localization = { getLocales: () => [{ languageCode: 'en' }] };

test('saved locale restores, missing translations fall back and locale changes persist', async () => {
  const storage = new Map([['user_language', 'de']]);
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const { I18nProvider, useTranslation } = load('lib/i18n/index.tsx', {
    './en': { en }, './de': { de }, '../language': language, 'expo-localization': localization,
    '@react-native-async-storage/async-storage': {
      getItem: async key => storage.get(key), setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  let current;
  function Probe() { current = useTranslation(); return React.createElement('Text', null, current.t('err_duplicate_item')); }
  let view;
  try {
    await act(async () => { view = create(React.createElement(I18nProvider, null, React.createElement(Probe))); });
    assert.equal(current.locale, 'de');
    // KAN-60: German is complete, so the restored German locale shows German text.
    assert.equal(view.toJSON().children[0], de.err_duplicate_item);
    assert.notEqual(de.err_duplicate_item, en.err_duplicate_item);
    assert.equal(current.t('unrecognized_test_key'), 'unrecognized_test_key');
    await act(async () => current.setLocale('en'));
    assert.equal(storage.get('user_language'), 'en');
    const { CATEGORIES, LOCATIONS, STATUSES } = load('lib/constants.ts');
    for (const [prefix, values] of [['cat', CATEGORIES], ['loc', LOCATIONS], ['status', STATUSES]]) {
      for (const value of values) assert.notEqual(current.t(`${prefix}_${value}`), `${prefix}_${value}`);
    }
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-27: the context value is memoized, so consumers re-render for locale changes only.
test('the i18n context value is stable across a parent re-render and changes with the locale', async () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const { I18nProvider, useTranslation } = load('lib/i18n/index.tsx', {
    './en': { en }, './de': { de }, '../language': language, 'expo-localization': localization,
    '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => {} },
  });
  const seen = [];
  function Probe() { seen.push(useTranslation()); return null; }
  const tree = () => React.createElement(I18nProvider, null, React.createElement(Probe));
  let view;
  try {
    await act(async () => { view = create(tree()); });
    const first = seen.at(-1);
    act(() => view.update(tree()));
    assert.equal(seen.at(-1), first);
    await act(async () => first.setLocale('de'));
    const german = seen.at(-1);
    assert.notEqual(german, first);
    assert.equal(german.locale, 'de');
    assert.equal(german.t('nav_shopping'), de.nav_shopping ?? en.nav_shopping);
    assert.equal(german.setLocale, first.setLocale);
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-345: a storage that rejects. The real reporting module, initialized with a fake DSN, over a capturing SDK stand-in.
function providerWithBrokenStorage(storage) {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const reporting = load('lib/crash-reporting.ts');
  reporting.initCrashReporting({ init() {} }, { EXPO_PUBLIC_SENTRY_DSN: 'https://key@example.invalid/1' });
  const captured = [];
  const { I18nProvider, useTranslation } = load('lib/i18n/index.tsx', {
    './en': { en }, './de': { de }, '../language': language, 'expo-localization': localization,
    '../crash-reporting': reporting,
    '@sentry/react-native': { captureException: (error, hint) => captured.push([hint.captureContext.tags.handled_site, error.message]) },
    '@react-native-async-storage/async-storage': storage,
  });
  const seen = {};
  function Probe() { seen.current = useTranslation(); return React.createElement('Text', null, seen.current.t('nav_shopping')); }
  const tree = () => React.createElement(I18nProvider, null, React.createElement(Probe));
  return { tree, seen, captured, en, de };
}

// Runs the body and returns the rejections nothing handled while it ran.
async function unhandledDuring(body) {
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason.message);
  process.on('unhandledRejection', onUnhandled);
  try {
    await body();
    await new Promise(resolve => setImmediate(resolve));
  } finally { process.off('unhandledRejection', onUnhandled); }
  return unhandled;
}

test('a failed language read keeps the default locale, renders, and is reported once (KAN-345)', async () => {
  const { tree, seen, captured, en } = providerWithBrokenStorage({
    getItem: async () => { throw new Error('read failed'); }, setItem: async () => {},
  });
  const views = [];
  try {
    const unhandled = await unhandledDuring(async () => {
      await act(async () => { views.push(create(tree())); });
      await act(async () => { views.push(create(tree())); });
    });
    assert.deepEqual(unhandled, []);
    assert.equal(seen.current.locale, 'en');
    assert.equal(views[0].toJSON().children[0], en.nav_shopping);
    assert.deepEqual(captured, [['language-read', 'read failed']]);
  } finally { for (const view of views) act(() => view.unmount()); }
});

test('a failed language write keeps the chosen locale for the run and is reported once (KAN-345)', async () => {
  const { tree, seen, captured, de } = providerWithBrokenStorage({
    getItem: async () => null, setItem: async () => { throw new Error('write failed'); },
  });
  let view;
  try {
    const unhandled = await unhandledDuring(async () => {
      await act(async () => { view = create(tree()); });
      await act(async () => seen.current.setLocale('de'));
      await act(async () => seen.current.setLocale('en'));
      await act(async () => seen.current.setLocale('de'));
    });
    assert.deepEqual(unhandled, []);
    assert.equal(seen.current.locale, 'de');
    assert.equal(view.toJSON().children[0], de.nav_shopping);
    assert.deepEqual(captured, [['language-write', 'write failed']]);
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-60: German is complete today; a key missing from a future German catalogue still
// falls back to English instead of showing its internal name.
test('a key missing from the German catalogue falls back to English', async () => {
  const { en } = load('lib/i18n/en.ts');
  const incompleteDe = { nav_pantry: 'Vorrat' };
  const { I18nProvider, useTranslation } = load('lib/i18n/index.tsx', {
    './en': { en }, './de': { de: incompleteDe }, '../language': language, 'expo-localization': localization,
    '@react-native-async-storage/async-storage': { getItem: async () => 'de', setItem: async () => {} },
  });
  let current;
  function Probe() { current = useTranslation(); return null; }
  let view;
  try {
    await act(async () => { view = create(React.createElement(I18nProvider, null, React.createElement(Probe))); });
    assert.equal(current.locale, 'de');
    assert.equal(current.t('nav_pantry'), 'Vorrat');
    assert.equal(current.t('err_duplicate_item'), en.err_duplicate_item);
  } finally { if (view) act(() => view.unmount()); }
});

// KAN-82 / section 2.6: the policy line, the status phrases and the server-mapped messages. The
// English wording is the spec's; the German wording was approved by the owner on 2026-11-28.
test('section 2.6: the password strings exist in both languages and the placeholder is retired', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const check = String.fromCodePoint(0x2713);
  const oe = String.fromCodePoint(0xf6);
  const ae = String.fromCodePoint(0xe4);
  const keys = ['auth_password_policy', 'auth_password_remaining_many', 'auth_password_remaining_one', 'auth_password_minimum_met',
    'auth_password_too_long', 'auth_password_show', 'auth_password_hide', 'err_password_length', 'err_password_pwned',
    'err_password_characters', 'err_password_unusable'];
  for (const c of [en, de]) {
    for (const key of keys) assert.equal(typeof c[key], 'string', key);
    for (const gone of ['auth_password_placeholder', 'err_password_too_short', 'err_password_too_long']) assert.ok(!(gone in c), gone);
    assert.match(c.auth_password_policy, /15/);
    assert.match(c.err_password_length, /15/);
    assert.doesNotMatch(c.auth_password_too_long, /72/, 'bytes are not a number a user can count');
  }
  assert.equal(en.auth_password_policy, 'Use at least 15 characters. Spaces are allowed. A longer passphrase is harder to guess.');
  assert.equal(en.auth_password_remaining_many, 'more characters needed');
  assert.equal(en.auth_password_remaining_one, 'more character needed');
  assert.equal(en.auth_password_minimum_met, check + ' Minimum length reached');
  assert.equal(en.auth_password_too_long, 'This password is too long. Letters with accents and emoji take up more space, so use fewer characters.');
  assert.equal(en.auth_password_show, 'Show password');
  assert.equal(en.auth_password_hide, 'Hide password');
  assert.equal(en.err_password_length, 'Use at least 15 characters.');
  assert.equal(en.err_password_pwned, 'This password has appeared in a data breach. Choose a different one.');
  assert.equal(en.err_password_characters, "This password doesn't meet the requirements.");
  assert.equal(en.err_password_unusable, "This password can't be used. Check the requirements above.");
  assert.equal(de.auth_password_remaining_one, 'weiteres Zeichen n' + oe + 'tig');
  assert.equal(de.auth_password_remaining_many, 'weitere Zeichen n' + oe + 'tig');
  assert.equal(de.auth_password_minimum_met, check + ' Mindestl' + ae + 'nge erreicht');
});

test('section 2.6 (P11): no password string claims strength or security', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  for (const c of [en, de]) {
    for (const key of Object.keys(c).filter(k => /^(auth_password|err_password)/.test(k))) {
      assert.doesNotMatch(c[key], /strong|secure|safe|stark|sicher/i, key);
    }
  }
});

test('KAN-195: the shopping filter sheet title exists in both languages and the chip-row label is retired', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  assert.equal(en.shopping_filter_title, 'Filter shopping list');
  assert.equal(de.shopping_filter_title, 'Einkaufsliste filtern');
  for (const c of [en, de]) assert.ok(!('shopping_filter_label' in c), 'shopping_filter_label');
});

test('KAN-205 (D-11): the combined-filters no-match title exists in both languages', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const ae = String.fromCodePoint(0xe4);
  assert.equal(en.pantry_filter_no_match_all, 'No items match all selected filters');
  assert.equal(de.pantry_filter_no_match_all, 'Keine Artikel passen zu allen gew' + ae + 'hlten Filtern');
  assert.equal(en.pantry_search_no_match_title, 'No matching items');
});

// Carried over from the deleted filter-chips test (KAN-195): the filter texts, pinned in both languages.
test('the filter texts are pinned in EN and DE', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  const pins = {
    filter_all: ['All', 'Alle'],
    filter_show_all: ['Show all', 'Alle anzeigen'],
    pantry_filter_label: ['Filter pantry', 'Vorrat filtern'],
    pantry_filter_restock: ['Low or out', 'Knapp oder leer'],
    pantry_filter_not_on_list: ['Not on the list', 'Nicht auf der Liste'],
  };
  for (const [key, [e, d]] of Object.entries(pins)) {
    assert.equal(en[key], e, `en ${key}`);
    assert.equal(de[key], d, `de ${key}`);
  }
});

test('KAN-206: the refresh error hint tells how to retry, in both languages', () => {
  const { en } = load('lib/i18n/en.ts');
  const { de } = load('lib/i18n/de.ts');
  assert.equal(en.refresh_error_hint, 'Pull down to try again.');
  assert.equal(de.refresh_error_hint, 'Zum Aktualisieren nach unten ziehen.');
});
