'use strict';
// KAN-130 (F1 task 3): the PantryFlow header on sign-in and registration, and its logo asset.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

const root = path.resolve(__dirname, '..');
const theme = load('lib/theme.ts');
const native = { Image: 'Image', Text: 'Text', View: 'View', StyleSheet: { create: s => s }, useWindowDimensions: () => ({ height: 900, fontScale: 1 }) };
const LOGO_SHA256 = 'ca203ea07f08afeb73a857570ae83158a67e61e5e06731857de9f4d83ec146db';
const LOGO = 'assets/brand/in-app/pantryflow-logo.png';
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));

function mountHeader() {
  const { BrandHeader } = load('components/BrandHeader.tsx', {
    'react-native': native, '@/lib/theme': theme,
    '@/lib/i18n': { useTranslation: () => ({ t: key => `<${key}>` }) },
    '../assets/brand/in-app/pantryflow-logo.png': 'logo-asset',
  });
  let renderer;
  act(() => { renderer = create(React.createElement(BrandHeader)); });
  return renderer;
}

test('the header shows the logo, the name as text and the tagline', () => {
  const r = mountHeader();
  try {
    const image = r.root.findByType('Image');
    assert.equal(image.props.source, 'logo-asset');
    const style = flat(image.props.style);
    assert.equal(style.width, 48);
    assert.equal(style.height, 48);
    assert.equal(style.flexShrink, 0);
    assert.equal(style.resizeMode, 'contain');
    const texts = r.root.findAllByType('Text').map(n => n.props.children);
    assert.deepEqual(texts, ['PantryFlow', '<brand_tagline>']);
  } finally { act(() => r.unmount()); }
});

test('the header is one row: logo first, then a wrapping text column with name and tagline', () => {
  const r = mountHeader();
  try {
    const container = r.root.findAllByType('View')[0];
    const cs = flat(container.props.style);
    assert.equal(cs.flexDirection, 'row');
    assert.equal(cs.marginBottom, theme.formLayout.titleGap);
    const kids = container.children;
    assert.equal(kids.length, 2);
    assert.equal(kids[0].type, 'Image');
    assert.equal(kids[1].type, 'View');
    const column = kids[1];
    assert.equal(flat(column.props.style).flex, 1, 'the column takes the remaining width');
    assert.deepEqual(column.children.map(c => c.props.children), ['PantryFlow', '<brand_tagline>']);
    for (const text of r.root.findAllByType('Text')) {
      assert.equal(text.props.numberOfLines, undefined, 'text wraps, never truncates');
    }
  } finally { act(() => r.unmount()); }
});

test('the logo is decorative and the name is the only header, read once', () => {
  const r = mountHeader();
  try {
    const image = r.root.findByType('Image');
    assert.equal(image.props.accessible, false);
    assert.equal(image.props.importantForAccessibility, 'no-hide-descendants');
    assert.equal(image.props.accessibilityElementsHidden, true);
    assert.equal(image.props.accessibilityLabel, undefined);
    assert.equal(image.props.alt, undefined);
    const headers = r.root.findAll(n => n.props.accessibilityRole === 'header');
    assert.equal(headers.length, 1);
    assert.equal(headers[0].props.children, 'PantryFlow');
  } finally { act(() => r.unmount()); }
});

test('the tagline is in both catalogues and the name is not a key', () => {
  const de = load('lib/i18n/de.ts');
  const catalogue = mod => Object.values(mod).find(v => v && typeof v === 'object' && 'auth_login_title' in v);
  assert.equal(catalogue(load('lib/i18n/en.ts')).brand_tagline, 'Your pantry and shopping list in one place.');
  assert.equal(catalogue(de).brand_tagline, 'Dein Vorrat und deine Einkaufsliste an einem Ort.');
  assert.equal(Object.values(catalogue(load('lib/i18n/en.ts'))).includes('PantryFlow'), false);
});

for (const file of ['app/(auth)/login.tsx', 'app/(auth)/register.tsx']) {
  test(`${file}: the header sits inside the form container, above the title`, () => {
    const t = key => key;
    const screenNative = { Text: 'Text', View: 'View', Pressable: 'Pressable', ScrollView: 'ScrollView',
      KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'ios' }, StyleSheet: { create: s => s } };
    const { default: Screen } = load(file, {
      'react-native': screenNative, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
      'expo-router': { useLocalSearchParams: () => ({}), Link: 'Link', useRouter: () => ({ replace: () => {} }) },
      '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
      '@/components/BrandHeader': { BrandHeader: 'BrandHeader' },
      '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
      '@/components/NewPasswordField': { NewPasswordField: 'NewPasswordField', newPasswordMessage: () => '' },
      '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
      '@/hooks/useFormError': load('hooks/useFormError.ts'),
      '@/lib/auth-error': load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') }),
      '@/lib/email-shape': load('lib/email-shape.ts'), '@/lib/password-policy': load('lib/password-policy.ts'),
      '@/lib/auth': { useAuth: () => ({ signIn: async () => {}, signUp: async () => 'signed_in' }) },
    });
    let r;
    act(() => { r = create(React.createElement(Screen)); });
    try {
      const scroll = r.root.findByType('ScrollView');
      const children = scroll.children.map(c => (typeof c === 'string' ? c : c.type));
      assert.equal(children[0], 'BrandHeader');
      assert.equal(scroll.children[1].type, 'Text');
    } finally { act(() => r.unmount()); }
  });
}

test('the logo asset is present and matches the checksum in the README', () => {
  const bytes = fs.readFileSync(path.join(root, LOGO));
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  assert.equal(sha, LOGO_SHA256, 'the approved logo bytes');
  const readme = fs.readFileSync(path.join(root, 'assets/brand/README.md'), 'utf8');
  const row = readme.split('\n').find(line => line.includes('in-app/pantryflow-logo.png'));
  assert.ok(row, 'the README lists the logo');
  assert.ok(row.includes(sha), 'the README row carries the file\'s SHA-256');
  assert.equal(bytes.readUInt32BE(16), 1024);
  assert.equal(bytes.readUInt32BE(20), 1024);
  assert.equal(bytes[25], 6, 'RGBA');
});
