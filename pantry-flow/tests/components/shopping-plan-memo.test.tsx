import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import * as pantryShopping from '../../lib/pantry-shopping';

// The lists keep their identity between renders, as the providers' state does.
const stamp = { household_id: 'h', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' };
const mockShoppingList = jest.fn<unknown[], []>();
const mockPantryList = [{ ...stamp, id: 'p1', name: 'Milk', status: 'low', category: 'other', location: 'pantry' }];
jest.mock('@/hooks/useShoppingItems', () => ({
  useShoppingItems: () => ({
    householdId: 'h', items: mockShoppingList(), loading: false, error: null, refreshError: null,
    retry: jest.fn(), addItem: jest.fn(), refresh: jest.fn(), refreshing: false,
  }),
}));
jest.mock('@/hooks/usePantryItems', () => ({
  usePantryItems: () => ({ items: mockPantryList, loading: false, error: null, refreshError: null }),
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: jest.fn() }) }));
// KAN-319: the screen reads the remembered view; the signed-in user and the view are fixed (List).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/hooks/useShoppingView', () => ({ useShoppingView: () => ({ view: 'list', setView: jest.fn() }) }));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import ShoppingScreen from '../../app/(tabs)/shopping';

const nothingListed: unknown[] = [];
beforeEach(() => { mockShoppingList.mockReset(); mockShoppingList.mockReturnValue(nothingListed); });
afterEach(() => { jest.restoreAllMocks(); });

test('a render that changes neither list does not plan the bulk actions again (KAN-339)', async () => {
  const plans = jest.spyOn(pantryShopping, 'bulkActionPlans');
  const view = await render(<ShoppingScreen />);
  expect(plans).toHaveBeenCalled();
  expect(screen.getByTestId('shopping-add-from-pantry')).toBeTruthy();
  plans.mockClear();
  await fireEvent.changeText(screen.getByTestId('shopping-add-input'), 'Eggs');
  expect(screen.getByTestId('shopping-add-input').props.value).toBe('Eggs');
  expect(plans).not.toHaveBeenCalled();
  // A changed list is planned again: the open entry now covers the only Low item.
  mockShoppingList.mockReturnValue([{ ...stamp, id: 's1', name: 'Milk', pantry_item_id: 'p1', is_checked: false, completed_at: null, category: null, note: null }]);
  await view.rerender(<ShoppingScreen />);
  expect(plans).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('shopping-add-from-pantry')).toBeNull();
});
