import React from 'react';
import { AccessibilityInfo, LayoutAnimation, StyleSheet } from 'react-native';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { CartUndoRow, useUndoAnimation } from '../../components/CartUndoRow';

jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: (key: string) => en[key] ?? key }) };
});

// KAN-213: the inline Undo row after the cart removed an entry. Timers are fake; the accessibility state is injected per test.
interface Setup { screenReader?: boolean; reduceMotion?: boolean; recommended?: number }
function arrange({ screenReader = false, reduceMotion = false, recommended }: Setup = {}) {
  const probe: { reader?: (on: boolean) => void; remove: jest.Mock } = { remove: jest.fn() };
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockImplementation(async () => screenReader);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
  jest.spyOn(AccessibilityInfo, 'getRecommendedTimeoutMillis').mockImplementation(async (ms: number) => recommended ?? ms);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((name: string, handler: (on: boolean) => void) => {
    if (name === 'screenReaderChanged') probe.reader = handler;
    return { remove: probe.remove };
  }) as never);
  return probe;
}

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const tick = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); await Promise.resolve(); });

async function mount(setup: Setup = {}) {
  const probe = arrange(setup);
  const onUndo = jest.fn();
  const onExpire = jest.fn();
  const view = await render(<CartUndoRow name="Milk" busy={false} onUndo={onUndo} onExpire={onExpire} />);
  await settle();
  return { onUndo, onExpire, view, probe };
}

test('shows the approved English row text and the Undo button', async () => {
  await mount();
  expect(screen.getByTestId('cart-undo-text').props.children).toBe('Milk removed from the shopping list');
  const button = screen.getByTestId('cart-undo-button');
  expect(button.props.accessibilityLabel).toBe('Undo');
  expect(button.props.accessibilityRole).toBe('button');
  expect(screen.getByTestId('cart-undo-row')).toBeTruthy();
});

test('a name with a dollar-ampersand pattern is shown literally, not expanded as a replacement pattern (KAN-213)', async () => {
  arrange();
  await render(<CartUndoRow name="Mix $& $' $1" busy={false} onUndo={jest.fn()} onExpire={jest.fn()} />);
  await settle();
  expect(screen.getByTestId('cart-undo-text').props.children).toBe("Mix $& $' $1 removed from the shopping list");
});

test('the Undo button is at least 48 dp high and wide', async () => {
  await mount();
  const style = StyleSheet.flatten(screen.getByTestId('cart-undo-button').props.style);
  expect(style.minHeight).toBeGreaterThanOrEqual(48);
  expect(style.minWidth).toBeGreaterThanOrEqual(48);
});

test('pressing Undo calls onUndo once; a busy row ignores the press', async () => {
  const { onUndo, view } = await mount();
  await fireEvent.press(screen.getByTestId('cart-undo-button'));
  expect(onUndo).toHaveBeenCalledTimes(1);
  await view.rerender(<CartUndoRow name="Milk" busy onUndo={onUndo} onExpire={jest.fn()} />);
  expect(screen.getByTestId('cart-undo-button').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
});

test('the row dismisses itself after 8 seconds, not before', async () => {
  const { onExpire } = await mount();
  await tick(7999);
  expect(onExpire).not.toHaveBeenCalled();
  await tick(1);
  expect(onExpire).toHaveBeenCalledTimes(1);
});

test('the timeout is the longer of 8 seconds and the system recommendation', async () => {
  const { onExpire } = await mount({ recommended: 20000 });
  await tick(19999);
  expect(onExpire).not.toHaveBeenCalled();
  await tick(1);
  expect(onExpire).toHaveBeenCalledTimes(1);
});

test('a recommendation below 8 seconds does not shorten the timeout', async () => {
  const { onExpire } = await mount({ recommended: 3000 });
  await tick(7999);
  expect(onExpire).not.toHaveBeenCalled();
});

test('unmounting cancels the timer', async () => {
  const { onExpire, view, probe } = await mount();
  await view.unmount();
  await tick(60000);
  expect(onExpire).not.toHaveBeenCalled();
  expect(probe.remove).toHaveBeenCalled();
});

test('with a screen reader on the row never auto-dismisses', async () => {
  const { onExpire } = await mount({ screenReader: true });
  await tick(120000);
  expect(onExpire).not.toHaveBeenCalled();
});

test('a screen reader switched on later stops the timer; switched off starts a fresh one', async () => {
  const { onExpire, probe } = await mount();
  await tick(5000);
  await act(async () => { probe.reader?.(true); });
  await tick(60000);
  expect(onExpire).not.toHaveBeenCalled();
  await act(async () => { probe.reader?.(false); });
  await tick(7999);
  expect(onExpire).not.toHaveBeenCalled();
  await tick(1);
  expect(onExpire).toHaveBeenCalledTimes(1);
});

describe('useUndoAnimation', () => {
  test('configures a layout animation before the change', async () => {
    arrange();
    const configureNext = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const { result } = await renderHook(() => useUndoAnimation());
    await settle();
    result.current();
    expect(configureNext).toHaveBeenCalledTimes(1);
  });

  test('reduce motion skips the animation', async () => {
    arrange({ reduceMotion: true });
    const configureNext = jest.spyOn(LayoutAnimation, 'configureNext').mockImplementation(() => {});
    const { result } = await renderHook(() => useUndoAnimation());
    await settle();
    result.current();
    expect(configureNext).not.toHaveBeenCalled();
  });
});

// Fix round 1: the timer pauses while an Undo runs and starts a full fresh window after it fails.
test('the timer does not run while Undo is busy, and a failed Undo gets a full fresh window', async () => {
  const { onExpire, view } = await mount();
  await tick(5000);
  const props = { name: 'Milk', onUndo: jest.fn(), onExpire };
  await view.rerender(<CartUndoRow {...props} busy />);
  await tick(60000);
  expect(onExpire).not.toHaveBeenCalled();
  await view.rerender(<CartUndoRow {...props} busy={false} />);
  await tick(7999);
  expect(onExpire).not.toHaveBeenCalled();
  await tick(1);
  expect(onExpire).toHaveBeenCalledTimes(1);
});
