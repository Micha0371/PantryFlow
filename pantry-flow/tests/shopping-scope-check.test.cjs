const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load, inertReactNative } = require('./helpers.cjs');

// KAN-160: the real scopeCheck() of the ShoppingProvider is what silences a failure notice for a
// stale scope. These tests drive the real provider; only the boundary (auth, household, client) is stubbed.
function mount() {
  const state = { user: { id: 'u' }, householdId: 'h' };
  const client = {
    auth: { getSession: () => Promise.resolve({ data: { session: null }, error: null }) },
    from() { return { select() { return this; }, eq() { return this; }, order() { return this; },
      range() { return Promise.resolve({ data: [], count: 0, error: null }); } }; },
  };
  const boundary = { 'react-native': inertReactNative, '@/lib/supabase': { supabase: client }, '@/lib/auth': { useAuth: () => ({ user: state.user }) },
    './household-scope': { useHouseholdScope: () => ({ householdId: state.householdId, loading: false, error: null, refreshHousehold: async () => {} }) } };
  const hooks = load('hooks/useShoppingItems.tsx', { ...boundary, './household-list': load('hooks/household-list.ts', boundary), '@/lib/shopping-data': load('lib/shopping-data.ts') });
  let value;
  function Probe() { value = hooks.useShoppingItems(); return null; }
  const tree = () => React.createElement(hooks.ShoppingProvider, null, React.createElement(Probe));
  let renderer;
  act(() => { renderer = create(tree()); });
  return { state, get value() { return value; },
    rerender: () => act(() => renderer.update(tree())),
    unmount: () => act(() => renderer.unmount()) };
}

test('scopeCheck is true while the scope is unchanged, even across re-renders', async () => {
  const m = mount();
  try {
    const check = m.value.scopeCheck();
    assert.equal(check(), true);
    m.rerender();
    assert.equal(check(), true);
  } finally { m.unmount(); }
});

test('scopeCheck turns false after the household changes and stays false when it changes back', async () => {
  const m = mount();
  try {
    const check = m.value.scopeCheck();
    m.state.householdId = 'other'; m.rerender();
    assert.equal(check(), false);
    m.state.householdId = 'h'; m.rerender();
    assert.equal(check(), false, 'a checker from before the change never revives');
  } finally { m.unmount(); }
});

test('a checker taken after the change is true for the new scope and false after the next change', async () => {
  const m = mount();
  try {
    const old = m.value.scopeCheck();
    m.state.householdId = 'other'; m.rerender();
    const fresh = m.value.scopeCheck();
    assert.equal(fresh(), true);
    assert.equal(old(), false);
    m.state.householdId = 'third'; m.rerender();
    assert.equal(fresh(), false);
  } finally { m.unmount(); }
});

test('scopeCheck turns false when the provider unmounts', async () => {
  const m = mount();
  const check = m.value.scopeCheck();
  assert.equal(check(), true);
  m.unmount();
  assert.equal(check(), false);
});

test('scopeCheck turns false on an identity change: the provider is keyed by user and remounts', async () => {
  const m = mount();
  try {
    const check = m.value.scopeCheck();
    m.state.user = { id: 'v' }; m.rerender();
    assert.equal(check(), false);
    assert.equal(m.value.scopeCheck()(), true, 'the new provider instance has its own live scope');
  } finally { m.unmount(); }
});
