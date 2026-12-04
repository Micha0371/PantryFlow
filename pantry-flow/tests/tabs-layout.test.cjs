const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-186: the tab bar grows with the label size so the gesture bar stays clear of the labels.
const host = name => ({ children, ...props }) => React.createElement(name, props, children);

function tabBarStyleFor(fontScale, bottom) {
  let screenOptions;
  const Tabs = ({ children, screenOptions: o }) => { screenOptions = o; return React.createElement(React.Fragment, null, children); };
  Tabs.Screen = 'TabScreen';
  const theme = load('lib/theme.ts');
  const { default: Layout } = load('app/(tabs)/_layout.tsx', {
    'expo-router': { Tabs }, '@expo/vector-icons': { Ionicons: 'Icon' },
    '@/components/AuthGate': { AuthGate: host('Gate') },
    '@/lib/i18n': { useTranslation: () => ({ t: k => k }) },
    '@/lib/theme': theme,
    'react-native': { useWindowDimensions: () => ({ fontScale, width: 1080, height: 1920, scale: 1 }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom }) },
  });
  let renderer;
  try {
    act(() => { renderer = create(React.createElement(Layout)); });
    return { style: screenOptions.tabBarStyle, theme, options: screenOptions };
  } finally { if (renderer) act(() => renderer.unmount()); }
}

test('font 2.0 with a 24 inset: bar height 122, clear of icon + scaled label + inset', () => {
  const { style } = tabBarStyleFor(2, 24);
  assert.equal(style.height, 122);
  assert.ok(style.height >= 24 + 10 * 2 * 1.2 + 24);
});

test('font 1.45 scales the bar by the font scale plus the inset', () => {
  assert.equal(tabBarStyleFor(1.45, 24).style.height, 49 * 1.45 + 24);
});

test('font scale beyond 2 is capped at 2 for the height only', () => {
  assert.equal(tabBarStyleFor(3, 0).style.height, 98);
});

test('font 1.0 and below set no height, so the library default applies', () => {
  for (const scale of [1, 0.85]) {
    assert.equal('height' in tabBarStyleFor(scale, 24).style, false);
  }
});

test('tab bar colors and label scaling are unchanged at every font scale', () => {
  for (const scale of [0.85, 1, 1.45, 2]) {
    const { style, theme, options } = tabBarStyleFor(scale, 24);
    assert.equal(style.backgroundColor, theme.colors.surface);
    assert.equal(style.borderTopColor, theme.colors.border);
    assert.equal('tabBarAllowFontScaling' in options, false);
  }
});
