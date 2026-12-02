const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-120 (UX-06B): the form spacing convention of docs/quality/2026-11-19-form-layout-evaluation.md
// section 3, asserted per role, and chips that wrap instead of scrolling (D-F1-1).
const theme = load('lib/theme.ts');
const constants = load('lib/constants.ts');
const pagination = load('lib/pagination.ts');
const pantryData = load('lib/pantry-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './constants': constants, './pagination': pagination });
const shoppingData = load('lib/shopping-data.ts', { './write-outcome': load('lib/write-outcome.ts'), './pagination': pagination });
const t = key => key;
const flat = style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
const item = { id: '1', household_id: 'h', name: 'Milk', category: 'dairy', location: 'fridge', status: 'in_stock' };
const shoppingItem = { id: '1', household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: false,
  completed_at: null, created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' };

const originalFrames = { request: global.requestAnimationFrame, cancel: global.cancelAnimationFrame };
afterEach(() => {
  for (const [name, original] of [['requestAnimationFrame', originalFrames.request], ['cancelAnimationFrame', originalFrames.cancel]]) {
    if (original === undefined) delete global[name]; else global[name] = original;
  }
});

const native = { Text: 'Text', View: 'View', ActivityIndicator: 'Spinner', Pressable: 'Pressable', ScrollView: 'ScrollView',
  KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'android' }, Alert: { alert: () => {} },
  Keyboard: { isVisible: () => false, metrics: () => undefined, addListener: () => ({ remove: () => {} }) },
  AppState: { addEventListener: () => ({ remove: () => {} }) }, StyleSheet: { create: s => s, hairlineWidth: 1 },
  useWindowDimensions: () => ({ width: 360, height: 800, fontScale: 1, scale: 3 }) };

const FILES = { add: 'app/add-item.tsx', edit: 'app/edit-item/[id].tsx', shopping: 'app/shopping-item/[id].tsx' };

function mountForm(kind, { loadError = null } = {}) {
  global.requestAnimationFrame = () => 1;
  global.cancelAnimationFrame = () => {};
  const footerFit = load('components/footer-fit.ts');
  const FormFooter = load('components/FormFooter.tsx', { 'react-native': native, '@/lib/theme': theme, './footer-fit': footerFit,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }) } });
  const { default: Screen } = load(FILES[kind], {
    'react-native': native, '@/lib/theme': theme, '@/lib/constants': constants, '@/lib/chip-order': load('lib/chip-order.ts'), '@/lib/i18n': { useTranslation: () => ({ t }) },
    'expo-router': { useRouter: () => ({ back: () => {} }), useLocalSearchParams: () => ({ id: '1' }) },
    '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/components/OptionChips': { OptionChips: 'OptionChips' }, '@/components/InlineError': { InlineError: 'InlineError' },
    '@/components/AuthGate': { AuthGate: ({ children }) => children },
    '@/components/MissingItemState': { MissingItemState: 'MissingItemState' },
    '@/components/FormFooter': FormFooter,
    '@/hooks/useKeyboardOverlap': load('hooks/useKeyboardOverlap.ts', { 'react-native': native }),
    '@/hooks/useItemMutation': load('hooks/useItemMutation.ts', { 'expo-router': { useFocusEffect: () => {} } }),
    '@/hooks/useFormError': load('hooks/useFormError.ts'), '@/hooks/useDiscardGuard': { useDiscardGuard: () => () => {} },
    '@/hooks/useErrorAnnouncement': { useFocusedErrorAnnouncement: () => {} },
    '@/lib/accessibility': { announce: () => {} },
    '@/hooks/useShoppingPrompt': { useShoppingPrompt: () => ({ prompting: false, offer: () => {} }) },
    '@/lib/pantry-data': pantryData, '@/lib/shopping-data': shoppingData,
    '@/hooks/usePantryItems': { usePantryItems: () => ({ householdId: 'h', loading: false, error: loadError, retry: () => {},
      addItem: async () => item, getItem: () => item, updateItem: async () => item, deleteItem: async () => {} }) },
    '@/hooks/useShoppingItems': { useShoppingItems: () => ({ loading: false, error: null, retry: () => {},
      getItem: () => shoppingItem, items: [], updateDetails: async () => {}, renameItem: async () => {}, deleteItem: async () => {} }) },
  });
  let renderer;
  act(() => { renderer = create(React.createElement(Screen), { createNodeMock: () => ({ measureInWindow: cb => cb(0, 0, 360, 800) }) }); });
  const root = renderer.root;
  const text = key => flat(root.findAllByType('Text').find(n => n.props.children === key).props.style);
  return {
    root, cleanup: () => act(() => renderer.unmount()),
    container: () => flat(root.findByType('ScrollView').props.contentContainerStyle),
    title: text, label: text,
    spacers: () => root.findAllByType('View').filter(v => { const s = flat(v.props.style); return s.height === 12 || s.width === 12; }),
  };
}

for (const [kind, titleKey] of [['add', 'item_add_title'], ['edit', 'item_edit_title'], ['shopping', 'shopping_edit_title']]) {
  test(`${kind}: modal container is 24 / 24 (under the header) / 32 and the title sits 24 above the content`, () => {
    const h = mountForm(kind);
    try {
      const c = h.container();
      assert.equal(c.paddingHorizontal, 24);
      assert.equal(c.paddingTop, 24);
      assert.equal(c.paddingBottom, 32);
      assert.equal(c.paddingHorizontal, theme.formLayout.paddingHorizontal);
      assert.equal(h.title(titleKey).marginBottom, 24);
      assert.equal(h.spacers().length, 0, 'no spacer Views');
    } finally { h.cleanup(); }
  });
}

test('add-item: section labels carry no margin after the input and 12 dp between chip groups', () => {
  const h = mountForm('add');
  try {
    assert.equal(h.label('item_category').marginTop, undefined);
    assert.equal(h.label('item_location').marginTop, 12);
    assert.equal(h.label('item_location').marginBottom, 4);
  } finally { h.cleanup(); }
});

test('add-item shows the optional-fields hint once, right under the Category label; edit-item has none (KAN-97)', () => {
  const h = mountForm('add');
  try {
    const hints = h.root.findAll(n => n.props.testID === 'add-item-optional-hint');
    assert.equal(hints.length, 1);
    assert.equal(hints[0].props.children, 'item_optional_hint');
    const texts = h.root.findAllByType('Text').map(n => n.props.children);
    assert.equal(texts.indexOf('item_optional_hint'), texts.indexOf('item_category') + 1);
    assert.equal(texts.filter(x => x === 'item_optional_hint').length, 1);
  } finally { h.cleanup(); }
  const edit = mountForm('edit');
  try {
    assert.equal(edit.root.findAllByType('Text').filter(n => n.props.children === 'item_optional_hint').length, 0);
  } finally { edit.cleanup(); }
});

test('edit-item: Status 0, Category 12 and Location 12 dp above their labels; Delete 24 dp below', () => {
  const h = mountForm('edit');
  try {
    assert.equal(h.label('item_status').marginTop, 0);
    assert.equal(h.label('item_category').marginTop, 12);
    assert.equal(h.label('item_location').marginTop, 12);
    const del = h.root.findAllByType('Button').find(b => b.props.testID === 'edit-item-delete');
    assert.equal(flat(del.props.style).marginTop, 24);
  } finally { h.cleanup(); }
});

test('shopping-item: Remove sits 12 dp below the input, which adds its own 12 (24 in all)', () => {
  const h = mountForm('shopping');
  try {
    const remove = h.root.findAllByType('Button').find(b => b.props.testID === 'shopping-edit-remove');
    assert.equal(flat(remove.props.style).marginTop, 12);
  } finally { h.cleanup(); }
});

test('add-item: the load error has a danger style, 8 dp above a Retry button that sits 12 dp above the form', () => {
  const h = mountForm('add', { loadError: 'err_load' });
  try {
    const error = h.root.findByType('InlineError');
    const style = flat(error.props.style);
    assert.equal(style.color, theme.colors.danger);
    assert.equal(style.marginBottom, 8);
    const retry = h.root.findAllByType('Button').find(b => b.props.label === 'common_retry');
    assert.equal(flat(retry.props.style).marginBottom, 12);
  } finally { h.cleanup(); }
});

// Auth screens.
function authStubs() {
  return {
    'react-native': native, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'expo-router': { Link: 'Link', useRouter: () => ({ replace: () => {} }), useLocalSearchParams: () => ({}) },
    '@/lib/theme': theme, '@/lib/i18n': { useTranslation: () => ({ t }) },
    '@/components/BrandHeader': { BrandHeader: 'BrandHeader' }, '@/components/Button': { Button: 'Button' }, '@/components/Input': { Input: 'Input' },
    '@/hooks/useKeyboardOverlap': { useKeyboardOverlap: () => 0 },
    '@/hooks/useFormError': load('hooks/useFormError.ts'),
    '@/lib/auth-error': load('lib/auth-error.ts', { './password-policy': load('lib/password-policy.ts') }),
    '@/lib/email-shape': load('lib/email-shape.ts'), '@/lib/password-policy': load('lib/password-policy.ts'),
    '@/components/NewPasswordField': load('components/NewPasswordField.tsx', { 'react-native': native, '@/lib/theme': theme,
      '@/components/Input': { Input: 'Input' }, '@/lib/i18n': { useTranslation: () => ({ t }) }, '@/lib/accessibility': { announce: () => {} },
      '@/lib/password-policy': load('lib/password-policy.ts') }),
    '@/lib/email-confirmation': { confirmationCode: () => null, confirmEmail: async () => {}, resendConfirmation: async () => {} },
    '@/lib/auth': { useAuth: () => ({ loading: true, user: null, signIn: async () => {}, signUp: async () => 'confirmation_required' }) },
  };
}
function mountAuth(file) {
  const { default: Screen } = load(file, authStubs());
  let renderer;
  act(() => { renderer = create(React.createElement(Screen)); });
  return renderer;
}

for (const [file, titleKey] of [['app/(auth)/login.tsx', 'auth_login_title'], ['app/(auth)/register.tsx', 'auth_register_title']]) {
  test(`${file}: form container is 24 / 32 / 32 and the title sits 24 above the first field`, () => {
    const r = mountAuth(file);
    try {
      const c = flat(r.root.findByType('ScrollView').props.contentContainerStyle);
      assert.equal(c.paddingHorizontal, 24);
      assert.equal(c.paddingTop, 32);
      assert.equal(c.paddingBottom, 32);
      const title = flat(r.root.findAllByType('Text').find(n => n.props.children === titleKey).props.style);
      assert.equal(title.marginBottom, 24);
    } finally { act(() => r.unmount()); }
  });
}

test('confirm-email: 24 / 32 / 32 container, 12 dp gap between title, message, field and actions', () => {
  const r = mountAuth('app/(auth)/confirm-email.tsx');
  try {
    const c = flat(r.root.findByType('ScrollView').props.contentContainerStyle);
    assert.deepEqual([c.paddingHorizontal, c.paddingTop, c.paddingBottom, c.gap], [24, 32, 32, 12]);
  } finally { act(() => r.unmount()); }
});

test('callback: same container as confirm-email and the working spinner is centred', () => {
  const r = mountAuth('app/auth/callback.tsx');
  try {
    const c = flat(r.root.findByType('SafeAreaView').findByType('View').props.style);
    assert.deepEqual([c.paddingHorizontal, c.paddingTop, c.paddingBottom, c.gap], [24, 32, 32, 12]);
    assert.equal(flat(r.root.findByType('Spinner').props.style).alignSelf, 'center');
  } finally { act(() => r.unmount()); }
});

// Chips that wrap (D-F1-1).
const { OptionChips } = load('components/OptionChips.tsx', { 'react-native': native, '@/lib/theme': theme });
const twelve = Array.from({ length: 12 }, (_, i) => `option-${i}`);

test('a 12-option chip group renders every chip in a wrapping row without a scroll container', () => {
  let view;
  act(() => { view = create(React.createElement(OptionChips, { options: twelve, value: 'option-3', onChange: () => {},
    labelFor: k => k.toUpperCase(), testIDPrefix: 'chip', accessibilityLabel: 'Group' })); });
  try {
    assert.equal(view.root.findAllByType('ScrollView').length, 0);
    const group = view.root.findByProps({ accessibilityRole: 'radiogroup' });
    assert.equal(group.props.accessibilityLabel, 'Group');
    const row = flat(group.props.style);
    assert.equal(row.flexDirection, 'row');
    assert.equal(row.flexWrap, 'wrap');
    assert.equal(row.gap, 8);
    const chips = view.root.findAllByType('Pressable');
    assert.equal(chips.length, 12);
    assert.deepEqual(chips.map(c => c.props.testID), twelve.map(k => `chip-${k}`));
    assert.ok(chips.every(c => c.props.accessibilityRole === 'radio'));
    assert.deepEqual(chips.map(c => c.props.accessibilityState.checked), twelve.map(k => k === 'option-3'));
    for (const chip of chips) assert.ok(flat(chip.props.style).minHeight >= 48);
    assert.ok(chips.every(c => flat(c.props.style).marginRight === undefined), 'gap alone spaces the chips');
    for (const k of twelve) assert.ok(view.root.findAllByType('Text').some(n => n.props.children === k.toUpperCase()));
  } finally { act(() => view.unmount()); }
});

// KAN-120 (L8): `compact` shrinks only the label; height and the default label stay.
test('Button: compact label is body size, default is heading size, both keep a 48 dp minimum', () => {
  const { Button } = load('components/Button.tsx', { 'react-native': native, '@/lib/theme': theme, './footer-fit': load('components/footer-fit.ts') });
  const labelStyle = props => {
    let view;
    act(() => { view = create(React.createElement(Button, { label: 'Add', onPress: () => {}, ...props })); });
    const text = flat(view.root.findByType('Text').props.style);
    const base = flat(view.root.findByType('Pressable').props.style({ pressed: false }));
    act(() => view.unmount());
    return { fontSize: text.fontSize, minHeight: base.minHeight };
  };
  assert.deepEqual(labelStyle({}), { fontSize: theme.typography.heading.fontSize, minHeight: 48 });
  assert.deepEqual(labelStyle({ compact: true }), { fontSize: theme.typography.body.fontSize, minHeight: 48 });
});
