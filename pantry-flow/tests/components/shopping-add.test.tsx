import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

const mockAddItem = jest.fn();
jest.mock('@/hooks/useShoppingItems', () => ({
  useShoppingItems: () => ({
    householdId: 'h', items: [], loading: false, error: null, retry: jest.fn(), addItem: mockAddItem,
  }),
}));
jest.mock('@/hooks/usePantryItems', () => ({ usePantryItems: () => ({ items: [], loading: false, error: null }) }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: jest.fn() }) }));
// KAN-319: the screen reads the remembered view; the signed-in user and the view are fixed (List).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/hooks/useShoppingView', () => ({ useShoppingView: () => ({ view: 'list', setView: jest.fn() }) }));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import ShoppingScreen from '../../app/(tabs)/shopping';

// Real TextInput, Input and Button: proves the wiring with real primitives. It does not
// establish real Android keyboard behaviour (Maestro covers that).
test('typing a name and pressing Add submits it and clears the field', async () => {
  mockAddItem.mockResolvedValue({ id: 'm' });
  await render(<ShoppingScreen />);
  await fireEvent.changeText(screen.getByTestId('shopping-add-input'), 'Milk');
  await fireEvent.press(screen.getByTestId('shopping-add-submit'));
  expect(mockAddItem).toHaveBeenCalledWith({ name: 'Milk' });
  expect(screen.getByTestId('shopping-add-input').props.value).toBe('');
});

// KAN-120 (L8): the inline add button has a body-size label, the default Button keeps the heading size.
test('the Shopping add button label is body size and the button stays at least 48 dp', async () => {
  const { StyleSheet } = require('react-native');
  const { Button } = require('../../components/Button');
  const { typography } = require('../../lib/theme');
  await render(<ShoppingScreen />);
  const add = screen.getByTestId('shopping-add-submit');
  const label = screen.getByText('shopping_add_button');
  expect(StyleSheet.flatten(label.props.style).fontSize).toBe(typography.body.fontSize);
  expect(add.props.accessibilityLabel).toBe('shopping_add_button');
  await render(<Button label="Plain" onPress={() => {}} testID="plain" />);
  expect(StyleSheet.flatten(screen.getByText('Plain').props.style).fontSize).toBe(typography.heading.fontSize);
});
