import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

const mockAddItem = jest.fn();
const mockClearCompleted = jest.fn();
const mockAnnounce = jest.fn();
const mockReopen = jest.fn();
const mockItems = jest.fn<unknown[], []>(() => []);
jest.mock('@/hooks/useShoppingItems', () => ({
  useShoppingItems: () => ({
    householdId: 'h', items: mockItems(), loading: false, error: null, retry: jest.fn(), addItem: mockAddItem,
    clearCompleted: mockClearCompleted, reopenCompleted: jest.fn(), reopenItem: mockReopen, refresh: jest.fn(), refreshing: false, refreshError: null,
  }),
}));
const mockPantry = jest.fn<unknown[], []>(() => []);
const mockSetItemStatus = jest.fn();
jest.mock('@/hooks/usePantryItems', () => ({
  usePantryItems: () => ({ items: mockPantry(), loading: false, error: null, refreshError: null, setItemStatus: mockSetItemStatus, refresh: jest.fn(), retry: jest.fn() }),
}));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn(), useRouter: () => ({ push: jest.fn() }) }));
// KAN-319: the screen reads the remembered view; the signed-in user and the view are fixed (List).
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/hooks/useShoppingView', () => ({ useShoppingView: () => ({ view: 'list', setView: jest.fn() }) }));
jest.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/lib/accessibility', () => ({ announce: (m: string) => mockAnnounce(m), announceError: jest.fn() }));

import ShoppingScreen from '../../app/(tabs)/shopping';

beforeEach(() => {
  jest.useFakeTimers();
  mockAddItem.mockReset();
  mockClearCompleted.mockReset();
  mockAnnounce.mockReset();
  mockItems.mockReset();
  mockItems.mockReturnValue([]);
  mockPantry.mockReset();
  mockPantry.mockReturnValue([]);
  mockSetItemStatus.mockReset();
  mockReopen.mockReset();
});
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

const pending = () => { let resolve!: (v?: unknown) => void; let reject!: (e: unknown) => void;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

test('the add bar shows the hint after 5 s, announces it once, and drops it at once on success', async () => {
  const add = pending();
  mockAddItem.mockReturnValue(add.promise);
  await render(<ShoppingScreen />);
  await fireEvent.changeText(screen.getByTestId('shopping-add-input'), 'Milk');
  await fireEvent.press(screen.getByTestId('shopping-add-submit'));
  await act(async () => { jest.advanceTimersByTime(4999); });
  expect(screen.queryByTestId('shopping-add-still-saving')).toBeNull();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(screen.getByTestId('shopping-add-still-saving')).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  expect(mockAnnounce).toHaveBeenCalledWith('still_saving_hint');
  await act(async () => { add.resolve({ id: 'm' }); });
  expect(screen.queryByTestId('shopping-add-still-saving')).toBeNull();
});

for (const [outcome, error] of [['failure', new Error('boom')], ['an unconfirmed outcome', Object.assign(new Error('timeout'), { code: 'unconfirmed' })]] as const) {
  test(`the add bar hint is gone at once on ${outcome}`, async () => {
    const add = pending();
    mockAddItem.mockReturnValue(add.promise);
    await render(<ShoppingScreen />);
    await fireEvent.changeText(screen.getByTestId('shopping-add-input'), 'Milk');
    await fireEvent.press(screen.getByTestId('shopping-add-submit'));
    await act(async () => { jest.advanceTimersByTime(5000); });
    expect(screen.getByTestId('shopping-add-still-saving')).toBeTruthy();
    await act(async () => { add.reject(error); });
    expect(screen.queryByTestId('shopping-add-still-saving')).toBeNull();
  });
}

test('a bulk action shows its own hint under the bulk buttons, not the add bar hint', async () => {
  const clear = pending();
  mockClearCompleted.mockReturnValue(clear.promise);
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons = []) => { buttons.find(button => button.style === 'destructive')?.onPress?.(); });
  mockItems.mockReturnValue([{ id: 'a', household_id: 'h', pantry_item_id: null, name: 'Milk', is_checked: true,
    completed_at: '2026-01-01', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01' }]);
  await render(<ShoppingScreen />);
  await fireEvent.press(screen.getByTestId('shopping-clear-completed'));
  await act(async () => { jest.advanceTimersByTime(4999); });
  expect(screen.queryByTestId('shopping-bulk-still-saving')).toBeNull();
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(screen.getByTestId('shopping-bulk-still-saving')).toBeTruthy();
  expect(screen.queryByTestId('shopping-add-still-saving')).toBeNull();
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  await act(async () => { clear.resolve(); });
  expect(screen.queryByTestId('shopping-bulk-still-saving')).toBeNull();
});

const lowMilk = { id: 'p1', household_id: 'h', name: 'Milk', status: 'low', category: 'dairy', location: 'fridge',
  created_at: '2026-01-01', updated_at: '2026-01-01' };
const entry = (over: object) => ({ id: 'a', household_id: 'h', pantry_item_id: null, name: 'Bread', is_checked: true,
  completed_at: '2026-01-01', created_by: 'u', created_at: '2026-01-01', updated_at: '2026-01-01', ...over });
const confirmAlert = () => jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons = []) => { buttons.find(button => button.style !== 'cancel')?.onPress?.(); });
const where = (id: string) => within(screen.getByTestId(id));

test('a restock with completed entries shows its hint under Add from pantry, not in the completed header', async () => {
  const add = pending();
  mockAddItem.mockReturnValue(add.promise);
  confirmAlert();
  mockPantry.mockReturnValue([lowMilk]);
  mockItems.mockReturnValue([entry({})]);
  await render(<ShoppingScreen />);
  await fireEvent.press(screen.getByTestId('shopping-add-from-pantry'));
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(screen.getAllByTestId('shopping-bulk-still-saving')).toHaveLength(1);
  expect(where('shopping-section-completed-header').queryByTestId('shopping-bulk-still-saving')).toBeNull();
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  await act(async () => { add.resolve(); });
  expect(screen.queryByTestId('shopping-bulk-still-saving')).toBeNull();
});

test('a restock with nothing completed shows its hint under Add from pantry', async () => {
  const add = pending();
  mockAddItem.mockReturnValue(add.promise);
  confirmAlert();
  mockPantry.mockReturnValue([lowMilk]);
  await render(<ShoppingScreen />);
  await fireEvent.press(screen.getByTestId('shopping-add-from-pantry'));
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(screen.getAllByTestId('shopping-bulk-still-saving')).toHaveLength(1);
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  await act(async () => { add.resolve(); });
});

test('a mark run shows its hint in the completed header, not under Add from pantry', async () => {
  const mark = pending();
  mockSetItemStatus.mockReturnValue(mark.promise);
  confirmAlert();
  mockPantry.mockReturnValue([lowMilk, { ...lowMilk, id: 'p2', name: 'Eggs' }]);
  mockItems.mockReturnValue([entry({ pantry_item_id: 'p1', name: 'Milk' })]);
  await render(<ShoppingScreen />);
  await fireEvent.press(screen.getByTestId('shopping-mark-in-stock'));
  await act(async () => { jest.advanceTimersByTime(5000); });
  expect(screen.getAllByTestId('shopping-bulk-still-saving')).toHaveLength(1);
  expect(where('shopping-section-completed-header').getByTestId('shopping-bulk-still-saving')).toBeTruthy();
  expect(mockAnnounce).toHaveBeenCalledTimes(1);
  await act(async () => { mark.resolve({ status: 'in_stock' }); });
});
