import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { PantryItem } from '../../components/PantryItem';

// useWindowDimensions is a jest.fn so each test sets its own window (no shared reassigned state).
jest.mock('react-native', () => {
  const actual = jest.requireActual('react-native');
  return Object.setPrototypeOf({ useWindowDimensions: jest.fn() }, actual);
});
const { useWindowDimensions } = jest.requireMock('react-native');

jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});
jest.mock('@expo/vector-icons', () => {
  const { Text } = jest.requireActual('react-native');
  return { Ionicons: ({ name }: { name: string }) => <Text>{name}</Text> };
});

const item = { id: 'i1', name: 'Cheese cheddar mature', category: 'dairy', location: 'fridge', status: 'low' } as any;

// KAN-185: the row stacks when width / fontScale < 300 dp.
async function setup(width: number, fontScale: number, props: Record<string, unknown> = {}) {
  useWindowDimensions.mockReturnValue({ width, height: 800, scale: 2.6, fontScale });
  await render(<PantryItem item={item} onPress={jest.fn()} onStatusPress={jest.fn()} cartState="add" onCartPress={jest.fn()} {...props} />);
}
const lines = (text: string) => screen.getByText(text).props.numberOfLines;
const NAME = 'Cheese cheddar mature';
const META = 'Dairy · Fridge';

test('411 dp at font 2.0 stacks: name on two lines, meta on one, status and cart in an actions row', async () => {
  await setup(411, 2);
  expect(lines(NAME)).toBe(2);
  expect(lines(META)).toBe(1);
  const actions = screen.getByTestId('pantry-item-actions-i1');
  expect(actions.parent).toBe(screen.getByTestId('pantry-item-i1').parent);
  const status = screen.getByTestId('pantry-item-status-i1');
  const cart = screen.getByTestId('pantry-item-cart-i1');
  expect(status.parent).toBe(actions);
  expect(cart.parent).toBe(actions);
  expect(StyleSheet.flatten(actions.props.style).justifyContent).toBe('flex-end');
});

test('411 dp at 1.45 (283) stacks', async () => {
  await setup(411, 1.45);
  expect(screen.getByTestId('pantry-item-actions-i1')).toBeTruthy();
});

test('411 dp at font 1.0 is one row, exactly as before', async () => {
  await setup(411, 1);
  expect(screen.queryByTestId('pantry-item-actions-i1')).toBeNull();
  expect(lines(NAME)).toBe(1);
  expect(lines(META)).toBe(1);
  const row = screen.getByTestId('pantry-item-i1').parent!;
  expect(screen.getByTestId('pantry-item-status-i1').parent).toBe(row);
  expect(screen.getByTestId('pantry-item-cart-i1').parent).toBe(row);
  const s = StyleSheet.flatten(screen.getByTestId('pantry-item-status-i1').props.style);
  expect(s.paddingHorizontal).toBe(12);
  expect(s.marginHorizontal).toBe(4);
});

test('320 dp at font 1.0 is not stacked (320 >= 300)', async () => {
  await setup(320, 1);
  expect(screen.queryByTestId('pantry-item-actions-i1')).toBeNull();
});

test('stacked without the cart: the actions row holds only the status control', async () => {
  await setup(411, 2, { cartState: undefined });
  const actions = screen.getByTestId('pantry-item-actions-i1');
  expect(screen.queryByTestId('pantry-item-cart-i1')).toBeNull();
  expect(screen.getByTestId('pantry-item-status-i1').parent).toBe(actions);
});

test('stacked keeps 48 dp targets, the frame, labels, and drops the outer box padding', async () => {
  await setup(411, 2);
  const status = screen.getByTestId('pantry-item-status-i1');
  const s = StyleSheet.flatten(status.props.style);
  expect(s.minWidth).toBeGreaterThanOrEqual(48);
  expect(s.minHeight).toBeGreaterThanOrEqual(48);
  expect(s.borderWidth).toBe(1);
  expect(s.paddingHorizontal ?? 0).toBe(0);
  expect(s.marginHorizontal ?? 0).toBe(0);
  const c = StyleSheet.flatten(screen.getByTestId('pantry-item-cart-i1').props.style);
  expect(c.minWidth).toBeGreaterThanOrEqual(48);
  expect(c.minHeight).toBeGreaterThanOrEqual(48);
  expect(status.props['aria-label'] ?? status.props.accessibilityLabel).toBe(`${NAME}, Low`);
  const content = screen.getByTestId('pantry-item-i1').props;
  expect(content['aria-label'] ?? content.accessibilityLabel).toBe(`${NAME}, Dairy, Fridge`);
});
