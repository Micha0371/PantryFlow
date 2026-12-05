import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTestUsers, type TestUser } from './local-stack';
import type { PantryItem } from '../../lib/pantry-data';
import { cartRemoval, planCartToggle, planSingleRestock, restockOutcome } from '../../lib/pantry-shopping';
import { deleteShoppingItem, fetchAllShoppingItems, insertShoppingItem, setShoppingItemChecked } from '../../lib/shopping-data';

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

const pantryStatus = async (user: TestUser, id: string) =>
  (await user.client.from('pantry_items').select('status').eq('id', id).single()).data?.status;

test('removing the open entry and Undo re-inserting an equivalent one works for a member and leaves the pantry status alone (KAN-213)', () => withTestUsers(1, 'cart-undo', async ([a]) => {
  const milk = await addPantry(a, 'Milk', 'low');
  const entry = await insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: milk.id, category: 'dairy', note: '2 l' });
  const plan = planCartToggle(milk, await fetchAllShoppingItems(a.client, a.household));
  assert.equal(plan.kind, 'remove');
  const snapshot = cartRemoval(entry);

  await deleteShoppingItem(a.client, a.household, entry.id);
  assert.deepEqual(await fetchAllShoppingItems(a.client, a.household), []);
  assert.equal(await pantryStatus(a, milk.id), 'low');

  const back = await insertShoppingItem(a.client, a.household, a.id, {
    name: snapshot.name, pantryItemId: snapshot.pantryItemId ?? undefined, category: snapshot.category, note: snapshot.note,
  });
  assert.notEqual(back.id, entry.id, 'Undo creates a new entry');
  assert.deepEqual([back.name, back.pantry_item_id, back.category, back.note, back.is_checked], ['Milk', milk.id, 'dairy', '2 l', false]);
  assert.equal((await fetchAllShoppingItems(a.client, a.household)).length, 1);
  assert.equal(await pantryStatus(a, milk.id), 'low');
}));

test('another household can neither delete the open entry nor insert an equivalent one, and the entry stays (KAN-213)', () => withTestUsers(2, 'cart-undo-rls', async ([a, b]) => {
  const milk = await addPantry(a, 'Milk', 'low');
  const entry = await insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: milk.id });
  const before = await fetchAllShoppingItems(a.client, a.household);

  // RLS hides A's row from B: the delete matches nothing (PF_SHOPPING_MISSING), with A's household id and with B's.
  const asA = await rejection(() => deleteShoppingItem(b.client, a.household, entry.id));
  const asB = await rejection(() => deleteShoppingItem(b.client, b.household, entry.id));
  // Undo's insert into A's household, and linked to A's pantry item from B's own household, is refused.
  const intoA = await rejection(() => insertShoppingItem(b.client, a.household, b.id, { name: 'Rice' }));
  const linkedToA = await rejection(() => insertShoppingItem(b.client, b.household, b.id, { name: 'Milk', pantryItemId: milk.id }));
  // The exact outcome of each, so an unrelated failure (session, network) cannot pass for a refusal.
  const codes = { asA: 'PF_SHOPPING_MISSING', asB: 'PF_SHOPPING_MISSING', intoA: '42501', linkedToA: '23503' };
  for (const [what, code] of Object.entries(codes)) {
    assert.equal((({ asA, asB, intoA, linkedToA }) as Record<string, { code?: string } | undefined>)[what]?.code, code, `${what} outcome`);
  }
  for (const [what, error] of Object.entries({ asA, asB, intoA, linkedToA })) {
    assert.notEqual(error, undefined, `${what} must be refused`);
    assert.equal(restockOutcome('added', error), 'failed', `${what} is a failure, not "already on the list"`);
  }

  assert.deepEqual(await fetchAllShoppingItems(a.client, a.household), before);
  assert.deepEqual(await fetchAllShoppingItems(b.client, b.household), []);
  assert.equal(await pantryStatus(a, milk.id), 'low');
}));

test('Undo after another phone re-added the entry gets 23505, leaves exactly one open entry and the status unchanged (KAN-213)', () => withTestUsers(1, 'cart-undo-race', async ([a]) => {
  const milk = await addPantry(a, 'Milk', 'out');
  const entry = await insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: milk.id });
  const snapshot = cartRemoval(entry);
  await deleteShoppingItem(a.client, a.household, entry.id);
  // The other phone taps the cart again before Undo.
  const other = await insertShoppingItem(a.client, a.household, a.id, { name: 'Milk', pantryItemId: milk.id });

  const undo = await rejection(() => insertShoppingItem(a.client, a.household, a.id, {
    name: snapshot.name, pantryItemId: snapshot.pantryItemId ?? undefined, category: snapshot.category, note: snapshot.note,
  }));
  assert.equal((undo as { code?: string }).code, '23505');
  assert.equal(restockOutcome('added', undo), 'skipped');
  const rows = await fetchAllShoppingItems(a.client, a.household);
  assert.deepEqual(rows.map(row => [row.id, row.is_checked]), [[other.id, false]]);
  assert.equal(await pantryStatus(a, milk.id), 'out');
}));
