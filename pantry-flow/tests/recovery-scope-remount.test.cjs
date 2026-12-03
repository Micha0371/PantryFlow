const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { create, act } = require('react-test-renderer');
const { load } = require('./helpers.cjs');

// KAN-55: the data providers sit above the navigator and are keyed by the user. A recovery session that ends (the new-password
// update's proven logout removes the session) must not change the key: the key change remounts the whole navigator, and with it the
// reset screen that is still waiting for the update's outcome, so the sign-in notice was never shown.
const gate = load('lib/credential-gate.ts');
const PROVIDERS = [
  ['hooks/household-scope.tsx', 'HouseholdProvider'],
  ['hooks/usePantryItems.tsx', 'PantryProvider'],
  ['hooks/useShoppingItems.tsx', 'ShoppingProvider'],
];

function keysWithDataScopeKey(file) {
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
  assert.match(source, /key=\{dataScopeKey\(/, `${file} keys its scope with dataScopeKey`);
}

test('every data provider keys its scope with dataScopeKey', () => {
  for (const [file] of PROVIDERS) keysWithDataScopeKey(file);
});

test('household scope: the end of a recovery session does not remount the subtree', async () => {
  const state = { user: { id: 'alice' }, recoverySession: true };
  const stubs = {
    '@/lib/auth': { useAuth: () => ({ user: state.user, recoverySession: state.recoverySession }) },
    '@/lib/credential-gate': gate, './useHousehold': { useHousehold: () => ({}) },
  };
  const scope = load('hooks/household-scope.tsx', stubs);
  let mounts = 0;
  function Child() { React.useEffect(() => { mounts++; }, []); return null; }
  const tree = () => React.createElement(scope.HouseholdProvider, null, React.createElement(Child));
  let renderer;
  act(() => { renderer = create(tree()); });
  state.user = null; state.recoverySession = false;
  act(() => renderer.update(tree()));
  assert.equal(mounts, 1, 'the navigator under the providers must survive the recovery logout');
  // An ordinary user change still re-keys (no old results leak).
  state.user = { id: 'bob' };
  act(() => renderer.update(tree()));
  assert.equal(mounts, 2);
  act(() => renderer.unmount());
});

test('dataScopeKey: a recovery session is the guest scope, a user is its own', () => {
  assert.equal(gate.dataScopeKey({ id: 'u1' }, true), 'guest');
  assert.equal(gate.dataScopeKey({ id: 'u1' }, false), 'u1');
  assert.equal(gate.dataScopeKey(null, false), 'guest');
  assert.equal(gate.dataScopeKey({ id: 'u1' }, undefined), 'u1');
});
