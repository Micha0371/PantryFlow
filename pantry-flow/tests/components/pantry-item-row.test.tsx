import React from 'react';
import { StyleSheet, View } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { colors } from '../../lib/theme';
import { PantryItem } from '../../components/PantryItem';

jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});

// The icon is probed through its name and colour props.
jest.mock('@expo/vector-icons', () => {
  const { Text } = jest.requireActual('react-native');
  const Ionicons = ({ name, color, size }: { name: string; color: string; size: number }) => <Text testID={`icon-${name}`} style={{ color, fontSize: size }}>{name}</Text>;
  return { Ionicons };
});

const item = { id: 'i1', name: 'Milk', category: 'dairy', location: 'fridge', status: 'low' } as any;

async function setup(props: Record<string, unknown> = {}) {
  const onPress = jest.fn();
  const onStatusPress = jest.fn();
  await render(<PantryItem item={item} onPress={onPress} onStatusPress={onStatusPress} {...props} />);
  return { onPress, onStatusPress };
}
const state = (id: string) => {
  const p = screen.getByTestId(id).props;
  return p.accessibilityState ?? {
    disabled: p['aria-disabled'], busy: p['aria-busy'], expanded: p['aria-expanded'],
  };
};

test('content and status are sibling controls, the status control is not inside the content control', async () => {
  await setup();
  const content = screen.getByTestId('pantry-item-i1');
  const status = screen.getByTestId('pantry-item-status-i1');
  expect(content.parent).toBe(status.parent);
  expect(content.parent).not.toBe(content);
  let node = status.parent;
  while (node) { expect(node).not.toBe(content); node = node.parent; }
});

test('pressing status never calls onPress', async () => {
  const { onPress, onStatusPress } = await setup();
  await fireEvent.press(screen.getByTestId('pantry-item-status-i1'));
  expect(onPress).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('pantry-item-i1'));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(onStatusPress).not.toHaveBeenCalledWith(expect.anything(), expect.anything(), 'content');
});

test('pressing status measures itself and reports the frame with its ref', async () => {
  // The Jest host View's measureInWindow never calls back; supply a frame via its prototype.
  const probe = React.createRef<any>();
  await render(<View ref={probe} />);
  const proto = Object.getPrototypeOf(probe.current);
  const originalMeasure = proto.measureInWindow;
  const originalImplementation = jest.isMockFunction(originalMeasure)
    ? originalMeasure.getMockImplementation() : undefined;
  let spy: jest.SpyInstance | undefined;
  try {
    spy = jest.spyOn(proto, 'measureInWindow').mockImplementation((cb: any) => cb(10, 20, 90, 56));
    const { onStatusPress } = await setup();
    await fireEvent.press(screen.getByTestId('pantry-item-status-i1'));
    expect(onStatusPress).toHaveBeenCalledTimes(1);
    expect(onStatusPress.mock.calls[0][0]).toEqual({ x: 10, y: 20, width: 90, height: 56 });
    expect(onStatusPress.mock.calls[0][1]).toHaveProperty('current');
  } finally {
    spy?.mockRestore();
    // React Native supplies an existing jest.fn; spy restoration alone cannot restore its implementation.
    if (jest.isMockFunction(originalMeasure)) {
      originalMeasure.mockImplementation(originalImplementation);
    }
  }
});

test('labels carry name, details and the current status', async () => {
  await setup();
  const content = screen.getByTestId('pantry-item-i1').props;
  const status = screen.getByTestId('pantry-item-status-i1').props;
  expect(content['aria-label'] ?? content.accessibilityLabel).toBe('Milk, Dairy, Fridge');
  expect(content.accessibilityHint ?? content['aria-hint']).toBe('Edit item');
  expect(status['aria-label'] ?? status.accessibilityLabel).toBe('Milk, Low');
  expect(status.accessibilityHint ?? status['aria-hint']).toBe('Change status');
});

test('the status control is at least 48 by 48 dp', async () => {
  await setup();
  const style = StyleSheet.flatten(screen.getByTestId('pantry-item-status-i1').props.style);
  expect(style.minWidth).toBeGreaterThanOrEqual(48);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
});

test('busy shows the old status with busy state; disabled props reach accessibilityState', async () => {
  await setup({ statusBusy: true, statusDisabled: true, statusExpanded: true });
  expect(screen.getByText('Low')).toBeTruthy();
  const sp = screen.getByTestId('pantry-item-status-i1').props;
  expect(sp['aria-label'] ?? sp.accessibilityLabel).toContain('Low');
  const s = state('pantry-item-status-i1');
  expect(s.busy).toBe(true);
  expect(s.disabled).toBe(true);
  expect(s.expanded).toBe(true);
});

test('editDisabled disables only the content control', async () => {
  const { onPress } = await setup({ editDisabled: true });
  expect(state('pantry-item-i1').disabled).toBe(true);
  expect(state('pantry-item-status-i1').disabled).toBeFalsy();
  await fireEvent.press(screen.getByTestId('pantry-item-i1'));
  expect(onPress).not.toHaveBeenCalled();
});

test('status badge is vertically centred in the status control, not pinned to its top', async () => {
  await setup();
  const status = screen.getByTestId('pantry-item-status-i1');
  expect(StyleSheet.flatten(status.props.style).alignItems).toBe('center');
  // The badge is the View holding the status label; it must not override the centring.
  let badge = screen.getByText('Low').parent;
  while (badge && StyleSheet.flatten(badge.props.style)?.borderRadius === undefined) badge = badge.parent;
  expect(badge).toBeTruthy();
  expect(StyleSheet.flatten(badge!.props.style).alignSelf).toBeUndefined();
});

// ---- cart button (KAN-151) ----
const cartProps = (p: Record<string, unknown> = {}) => ({ cartState: 'add', onCartPress: jest.fn(), ...p });
const iconName = () => {
  const cart = screen.getByTestId('pantry-item-cart-i1');
  const icon = cart.queryAll(node => String(node.props.testID ?? '').startsWith('icon-'))[0];
  return { name: String(icon.props.testID).slice(5), color: StyleSheet.flatten(icon.props.style).color };
};

test('no cart control without a cart state', async () => {
  await setup();
  expect(screen.queryByTestId('pantry-item-cart-i1')).toBeNull();
});

test('the cart is a separate, labelled button after the status control', async () => {
  await setup(cartProps());
  const cart = screen.getByTestId('pantry-item-cart-i1');
  const status = screen.getByTestId('pantry-item-status-i1');
  expect(cart.parent).toBe(status.parent);
  expect(cart.parent!.children.indexOf(cart as any)).toBeGreaterThan(cart.parent!.children.indexOf(status as any));
  expect(cart.props.accessibilityRole ?? cart.props.role).toBe('button');
  expect(cart.props['aria-label'] ?? cart.props.accessibilityLabel).toBe('Milk, Add to shopping list');
  expect(iconName().name).toBe('cart-outline');
});

test('with an open entry the cart is the filled primary-colour icon and says so', async () => {
  await setup(cartProps({ cartState: 'on' }));
  const cart = screen.getByTestId('pantry-item-cart-i1');
  expect(cart.props['aria-label'] ?? cart.props.accessibilityLabel).toBe('Milk, on the shopping list, tap to remove');
  const icon = iconName();
  expect(icon.name).toBe('cart');
  expect(icon.color).toBe(require('../../lib/theme').colors.primary);
});

test('the cart is at least 48 by 48 dp and has no chip border or background', async () => {
  await setup(cartProps());
  const style = StyleSheet.flatten(screen.getByTestId('pantry-item-cart-i1').props.style);
  expect(style.minWidth).toBeGreaterThanOrEqual(48);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
  expect(style.borderWidth).toBeUndefined();
  expect(style.backgroundColor).toBeUndefined();
});

test('pressing the cart calls onCartPress only, never the row or the status handler', async () => {
  const onCartPress = jest.fn();
  const { onPress, onStatusPress } = await setup({ cartState: 'add', onCartPress });
  await fireEvent.press(screen.getByTestId('pantry-item-cart-i1'));
  expect(onCartPress).toHaveBeenCalledTimes(1);
  expect(onPress).not.toHaveBeenCalled();
  expect(onStatusPress).not.toHaveBeenCalled();
});

test('a busy cart is disabled and reports busy; the status and row labels stay unchanged', async () => {
  await setup(cartProps({ cartBusy: true }));
  const s = state('pantry-item-cart-i1');
  expect(s.disabled).toBe(true);
  expect(s.busy).toBe(true);
  const status = screen.getByTestId('pantry-item-status-i1').props;
  expect(status['aria-label'] ?? status.accessibilityLabel).toBe('Milk, Low');
  const content = screen.getByTestId('pantry-item-i1').props;
  expect(content['aria-label'] ?? content.accessibilityLabel).toBe('Milk, Dairy, Fridge');
});

// KAN-148 / UX-21: the status chip reads as a control.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('the status chevron is 20 dp and uses the text colour', async () => {
  await setup();
  const style = StyleSheet.flatten(screen.getByTestId('icon-chevron-down').props.style);
  expect(style.fontSize).toBe(20);
  expect(style.color).toBe(colors.text);
});

test('the chevron stays visible while the status change is busy', async () => {
  await setup({ statusBusy: true });
  const style = StyleSheet.flatten(screen.getByTestId('icon-chevron-down').props.style);
  expect(style.fontSize).toBe(20);
  expect(style.color).toBe(colors.text);
});

test('the status control has a frame that differs from the badge and the cart', async () => {
  await setup({ cartState: 'add' });
  const style = StyleSheet.flatten(screen.getByTestId('pantry-item-status-i1').props.style);
  expect(style.borderWidth).toBeGreaterThanOrEqual(1);
  expect(Object.values(colors.status)).not.toContain(style.borderColor);
  const badge = StyleSheet.flatten(screen.getByText('Low').parent!.props.style);
  expect(badge.borderColor).toBe(colors.status.low);
  expect(style.borderColor).not.toBe(badge.borderColor);
  const cart = StyleSheet.flatten(screen.getByTestId('pantry-item-cart-i1').props.style);
  expect(cart.borderWidth).toBeUndefined();
});

test('the status control frame has at least 3:1 contrast against the card', async () => {
  await setup();
  const style = StyleSheet.flatten(screen.getByTestId('pantry-item-status-i1').props.style);
  expect(contrast(style.borderColor as string, colors.surface)).toBeGreaterThanOrEqual(3);
});

// KAN-312: the status word uses the darker statusText colour; the dot and the outlined border keep status.
test('the status badge word uses statusText while the dot keeps the status colour', async () => {
  await setup();
  const word = StyleSheet.flatten(screen.getByText('Low').props.style);
  expect(word.color).toBe(colors.statusText.low);
  const dot = screen.getByText('Low').parent!.children.find((c: any) => typeof c !== 'string' && StyleSheet.flatten(c.props.style)?.width === 6) as any;
  expect(StyleSheet.flatten(dot.props.style).backgroundColor).toBe(colors.status.low);
});
