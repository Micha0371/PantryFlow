import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTestUsers, type TestUser } from './local-stack';
import type { PantryItem } from '../../lib/pantry-data';
import { planSingleRestock, restockOutcome } from '../../lib/pantry-shopping';
import { fetchAllShoppingItems, insertShoppingItem, setShoppingItemChecked } from '../../lib/shopping-data';

async function addPantry(user: TestUser, name: string, status = 'low') {
  const result = await user.client.from('pantry_items').insert({
    household_id: user.household, created_by: user.id, name, status,
  }).select().single();
  assert.equal(result.error, null);
  return result.data as PantryItem;
}

const rejection = (work: () => Promise<unknown>) => work().then(() => undefined, (error: unknown) => error ?? new Error('rejected'));

test('the cart tap of another household\'s pantry item or entry is refused and changes nothing (KAN-151)', () => withTestUsers(2, 'cart-rls', async ([a, b]) => {
  const bMilk = await addPantry(b, 'Milk');
  const bEntry = await insertShoppingItem(b.client, b.household, b.id, { name: 'Rice' });
  await setShoppingItemChecked(b.client, b.household, bEntry.id, true);
  const before = await fetchAllShoppingItems(b.client, b.household);

  // Add into B's household, and add into A's own household linked to B's pantry item.
  const intoB = await rejection(() => insertShoppingItem(a.client, b.household, a.id, { name: 'Milk', pantryItemId: bMilk.id }));
  const linkedToB = await rejection(() => insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: bMilk.id }));
  // Reactivate B's completed entry, with B's household id and with A's.
  const reopenB = await rejection(() => setShoppingItemChecked(a.client, b.household, bEntry.id, false));
  const reopenAsA = await rejection(() => setShoppingItemChecked(a.client, a.household, bEntry.id, false));
  for (const [what, error] of Object.entries({ intoB, linkedToB, reopenB, reopenAsA })) {
    assert.notEqual(error, undefined, `${what} must be refused`);
    assert.equal(restockOutcome('added', error), 'failed', `${what} is a failure, not "already on the list"`);
  }

  assert.deepEqual(await fetchAllShoppingItems(b.client, b.household), before);
  assert.deepEqual(await fetchAllShoppingItems(a.client, a.household), []);
}));

test('two phones tapping the cart at once leave one open entry; the loser reads already on the list', () => withTestUsers(1, 'cart-race', async ([a]) => {
  const milk = await addPantry(a, 'Milk', 'in_stock');
  const input = { name: milk.name, pantryItemId: milk.id };
  const answers = await Promise.all([1, 2].map(() => rejection(() => insertShoppingItem(a.client, a.household, a.id, input))));
  const refused = answers.filter(answer => answer !== undefined);
  assert.equal(refused.length, 1, 'exactly one of the concurrent inserts is refused by the open-name index');
  assert.equal(restockOutcome('added', refused[0]), 'skipped');
  const rows = await fetchAllShoppingItems(a.client, a.household);
  assert.equal(rows.filter(row => !row.is_checked).length, 1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].pantry_item_id, milk.id);
  assert.equal(planSingleRestock(milk, rows).kind, 'skip');
}));

test('an add of the name after the completed entry was reactivated is refused and leaves one open entry', () => withTestUsers(1, 'cart-reopen-race', async ([a]) => {
  const eggs = await addPantry(a, 'Eggs', 'out');
  const old = await insertShoppingItem(a.client, a.household, a.id, { name: 'Eggs', pantryItemId: eggs.id });
  await setShoppingItemChecked(a.client, a.household, old.id, true);
  const plan = planSingleRestock(eggs, await fetchAllShoppingItems(a.client, a.household));
  assert.equal(plan.kind, 'reactivate');
  await setShoppingItemChecked(a.client, a.household, old.id, false);
  const late = await rejection(() => insertShoppingItem(a.client, a.household, a.id, { name: 'eggs', pantryItemId: eggs.id }));
  assert.equal(restockOutcome('added', late), 'skipped');
  const rows = await fetchAllShoppingItems(a.client, a.household);
  assert.deepEqual(rows.map(row => [row.id, row.is_checked]), [[old.id, false]]);
}));
