import type { TextInputSelectionChangeEvent } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { useRestoredName } from '../../hooks/useRestoredName';

// UX-55 (KAN-279): the shared hook behind the restored failed name on Shopping and Add Item.
const report = (start: number, end: number) =>
  ({ nativeEvent: { selection: { start, end } } }) as TextInputSelectionChangeEvent;

async function restored(name: string) {
  const { result } = await renderHook(() => useRestoredName());
  await act(async () => { result.current.restore(name); });
  return result;
}

async function typed(result: Awaited<ReturnType<typeof restored>>, value: string) {
  let kept = '';
  await act(async () => { kept = result.current.typeOver(value); });
  return kept;
}

test('nothing is selected or trimmed before a restore', async () => {
  const { result } = await renderHook(() => useRestoredName());
  expect(result.current.selection).toBeUndefined();
  expect(await typed(result, 'RiceSalt')).toBe('RiceSalt');
});

test('a restore selects the whole name', async () => {
  const result = await restored('Rice');
  expect(result.current.selection).toEqual({ start: 0, end: 4 });
});

test('typing while pending keeps only the typed part and drops the controlled selection', async () => {
  const result = await restored('Rice');
  expect(await typed(result, 'RiceS')).toBe('S');
  expect(result.current.selection).toBeUndefined();
  expect(await typed(result, 'RiceSalt')).toBe('Salt');
});

test('a report of the whole name selected ends pending', async () => {
  const result = await restored('Rice');
  await act(async () => { result.current.inputProps.onSelectionChange(report(0, 4)); });
  expect(result.current.selection).toBeUndefined();
  expect(await typed(result, 'Rice pudding')).toBe('Rice pudding');
});

test('a partial selection report drops the controlled selection and keeps the name pending', async () => {
  const result = await restored('Rice');
  await act(async () => { result.current.inputProps.onSelectionChange(report(4, 4)); });
  expect(result.current.selection).toBeUndefined();
  expect(await typed(result, 'RiceSalt')).toBe('Salt');
});

test('a tap ends pending', async () => {
  const result = await restored('Rice');
  await act(async () => { result.current.inputProps.onPressIn(); });
  expect(await typed(result, 'Rice pudding')).toBe('Rice pudding');
});

test('end() ends pending', async () => {
  const result = await restored('Rice');
  await act(async () => { result.current.end(); });
  expect(await typed(result, 'Rice pudding')).toBe('Rice pudding');
});

test('the functions stay the same across renders', async () => {
  const { result } = await renderHook(() => useRestoredName());
  const first = result.current;
  await act(async () => { result.current.restore('Rice'); });
  expect(result.current).not.toBe(first);
  expect(result.current.restore).toBe(first.restore);
  expect(result.current.typeOver).toBe(first.typeOver);
  expect(result.current.end).toBe(first.end);
  expect(result.current.inputProps.onSelectionChange).toBe(first.inputProps.onSelectionChange);
  expect(result.current.inputProps.onPressIn).toBe(first.inputProps.onPressIn);
});
