import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { PantryItem } from '../../components/PantryItem';

jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});

jest.mock('@expo/vector-icons', () => {
  const { Text } = jest.requireActual('react-native');
  return { Ionicons: ({ name }: { name: string }) => <Text>{name}</Text> };
});

// KAN-158 (DATA-04): values written by a newer app version show as Other.
const unknown = { id: 'u1', name: 'Baguette', category: 'spices', location: 'garage', status: 'in_stock' } as any;

test('a row with an unknown category and location shows Other for both', async () => {
  await render(<PantryItem item={unknown} onPress={jest.fn()} onStatusPress={jest.fn()} />);
  expect(screen.getByText('Other · Other')).toBeTruthy();
});

test('the row label of an unknown category and location names Other, never the raw key', async () => {
  await render(<PantryItem item={unknown} onPress={jest.fn()} onStatusPress={jest.fn()} />);
  const props = screen.getByTestId('pantry-item-u1').props;
  expect(props.accessibilityLabel ?? props['aria-label']).toBe('Baguette, Other, Other');
});

// KAN-338 (DATA-05): a status and a name length written by a newer app version.
test('a row with an unknown status shows and announces Unknown (KAN-338)', async () => {
  await render(<PantryItem item={{ ...unknown, status: 'expired' }} onPress={jest.fn()} onStatusPress={jest.fn()} />);
  expect(screen.getByText('Unknown')).toBeTruthy();
  const props = screen.getByTestId('pantry-item-status-u1').props;
  expect(props.accessibilityLabel ?? props['aria-label']).toBe('Baguette, Unknown');
});

test('a row with a 200-character name renders it in a line-limited text (KAN-338)', async () => {
  const name = 'n'.repeat(200);
  await render(<PantryItem item={{ ...unknown, name }} onPress={jest.fn()} onStatusPress={jest.fn()} />);
  expect(screen.getByText(name).props.numberOfLines).toBeGreaterThanOrEqual(1);
});
