import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { localStack, fixtures, cleanup, appRoot, emails, password, recoveredPassword, changedPassword } from '../tests/integration/local-stack';
import { confirmationLink, messages, openRecoveryVerification, openVerification } from '../tests/integration/confirmation-mail';
import { e2eLocaleEnv } from './e2e-locale';
import { assertNoOtherRun, isAlive, lockFile } from './e2e-lock.cjs';
import { setTimeout as delay } from 'node:timers/promises';
import { ledgerFile, readLedger } from './e2e-ledger-sink.cjs';

type Fixtures = Awaited<ReturnType<typeof fixtures>>;
type Alice = Fixtures[number];

// Alice inserts through her own authenticated client, the way the app does.
async function addPantry(alice: Alice, rows: { name: string; category?: string; status?: string }[]) {
  const inserted = await alice.client.from('pantry_items').insert(rows.map(row => ({
    household_id: alice.household, created_by: alice.id, category: 'other', status: 'in_stock', ...row,
  }))).select('id, name');
  assert.equal(inserted.error, null);
  return new Map(inserted.data!.map(row => [row.name as string, row.id as string]));
}

async function addShopping(alice: Alice, rows: { name: string; pantry_item_id?: string; is_checked?: boolean; category?: string; note?: string }[]) {
  const inserted = await alice.client.from('pantry_shopping_items').insert(rows.map(row => ({
    household_id: alice.household, created_by: alice.id, pantry_item_id: null, is_checked: false, ...row,
  })));
  assert.equal(inserted.error, null);
}

// Precondition check: read back what the flow's first steps expect, through ordinary clients.
async function assertSeeded(stack: ReturnType<typeof localStack>, alice: Alice, expected: {
  pantry: { name: string; category: string; status: string }[];
  shopping: { name: string; linked: boolean; checked: boolean }[];
}) {
  const pantry = await alice.client.from('pantry_items').select('id, name, category, status').order('name');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data!.map(({ name, category, status }) => ({ name, category, status })), expected.pantry,
    'Seeded pantry rows must match the starting state of the flow');
  const shopping = await alice.client.from('pantry_shopping_items')
    .select('name, is_checked, completed_at, pantry_item_id').order('name').order('is_checked');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data!.map(row => ({ name: row.name, linked: row.pantry_item_id !== null, checked: row.is_checked })),
    expected.shopping, 'Seeded shopping rows must match the starting state of the flow');
  for (const row of shopping.data!) assert.equal(row.completed_at !== null, row.is_checked);
  const milk = pantry.data!.find(row => row.name === 'Milk');
  for (const row of shopping.data!.filter(row => row.pantry_item_id !== null)) assert.equal(row.pantry_item_id, milk?.id);
  const users = await stack.admin.auth.admin.listUsers({ perPage: 1000 });
  assert.equal(users.error, null);
  assert.ok(!users.data.users.some(user => emails.slice(2).includes(user.email ?? '')), 'Registration accounts must start absent');
}

const milkLow = { name: 'Milk', category: 'dairy', status: 'low' };
const milkOut = { name: 'Milk', category: 'dairy', status: 'out' };
const stocked = [{ name: 'Rice', category: 'other', status: 'in_stock' }, { name: 'Rye flour', category: 'other', status: 'in_stock' }];

// Each seed builds exactly the starting state its flow's header comment names.
const seeds: Record<string, (stack: ReturnType<typeof localStack>, alice: Alice) => Promise<void>> = {
  'slice-1-1': async (stack, alice) => {
    await assertSeeded(stack, alice, { pantry: [], shopping: [] });
    // Both households start empty: read Bob's side through Bob's own client.
    const bob = stack.client();
    assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
    const bobPantry = await bob.from('pantry_items').select('id');
    assert.equal(bobPantry.error, null);
    assert.deepEqual(bobPantry.data, [], "Bob's pantry must start empty");
    const bobShopping = await bob.from('pantry_shopping_items').select('id');
    assert.equal(bobShopping.error, null);
    assert.deepEqual(bobShopping.data, [], "Bob's shopping list must start empty");
    await bob.auth.signOut();
  },
  'slice-2-shopping': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
  'slice-3-status': async (stack, alice) => {
    const ids = await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await addShopping(alice, [{ name: 'Milk', pantry_item_id: ids.get('Milk') }, { name: 'Rye bread', is_checked: true }]);
    await assertSeeded(stack, alice, { pantry: [milkLow],
      shopping: [{ name: 'Milk', linked: true, checked: false }, { name: 'Rye bread', linked: false, checked: true }] });
  },
  'slice-3-search': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'out' }, { name: 'Rice' }, { name: 'Rye flour' }]);
    await assertSeeded(stack, alice, { pantry: [milkOut, ...stocked], shopping: [] });
  },
  'slice-3-entry': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'out' }, { name: 'Rice' }, { name: 'Rye flour' }]);
    await assertSeeded(stack, alice, { pantry: [milkOut, ...stocked], shopping: [] });
  },
  'pantry-cart-toggle': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
  // The pantry list is newest first, so the rows go in one by one (the batch insert shares one timestamp):
  // Cheese 01 is the oldest and sits at the bottom, Milk the newest and first. 15 rows make the list scroll.
  'slice-3-categories': async (stack, alice) => {
    const cheeses = Array.from({ length: 14 }, (_, i) => `Cheese ${String(i + 1).padStart(2, '0')}`);
    for (const name of cheeses) await addPantry(alice, [{ name, category: 'dairy', status: 'in_stock' }]);
    await addPantry(alice, [{ name: 'Milk', category: 'beverages', status: 'out' }]);
    await addShopping(alice, [{ name: 'Eggs' }]);
    await assertSeeded(stack, alice, {
      pantry: [{ name: 'Milk', category: 'beverages', status: 'out' },
        ...cheeses.map(name => ({ name, category: 'dairy', status: 'in_stock' }))].sort((a, b) => (a.name < b.name ? -1 : 1)),
      shopping: [{ name: 'Eggs', linked: false, checked: false }] });
  },
  // KAN-319: two open free entries; the flow ticks and reopens Bread in the Tiles view and never changes the pantry.
  'shopping-tiles': async (stack, alice) => {
    await addShopping(alice, [{ name: 'Bread' }, { name: 'Eggs' }]);
    await assertSeeded(stack, alice, { pantry: [],
      shopping: [{ name: 'Bread', linked: false, checked: false }, { name: 'Eggs', linked: false, checked: false }] });
  },
  // Password recovery (KAN-55) is one test too. Alice (reserved) is the account whose password is reset; her one Milk row is what
  // the signed-in tabs show after the reset, and Bob's untouched password is what verify:recovery checks.
  recovery: async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
  // In-app account deletion (KAN-74): Alice owns a household with two pantry rows and one shopping row. The ids go to a state file for the
  // verify step (they are not secrets); the ledger sink's record starts empty. The two flows differ only in what the server does.
  'account-deletion': async (stack, alice) => { await seedDeletion(stack, alice); },
  'account-deletion-paused': async (stack, alice) => { await seedDeletion(stack, alice); },
  // In-app Change password (KAN-181): Alice's one Milk row is what the Pantry tab shows after the flow signs in again with the new password.
  // fixtures() re-creates the reserved accounts before every seed, so Alice starts with the fixture password on every run.
  'change-password': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
  // TEST-08 (KAN-192): two categories so the Filters button exists; Edit Item's Delete is opened and cancelled.
  // KAN-195: two open free shopping entries in two categories, so the shopping Filters button exists too (this seed is the large-font flow's alone).
  'large-font': async (stack, alice) => {
    // Two inserts: Milk gets the older created_at, so it is the last pantry row (newest first) and the KAN-215 cart tap needs the scroll.
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'out' }]);
    await addPantry(alice, [{ name: 'Rice' }]);
    await addShopping(alice, [{ name: 'Bread', category: 'bakery' }, { name: 'Cheddar', category: 'dairy' }]);
    await assertSeeded(stack, alice, { pantry: [milkOut, stocked[0]],
      shopping: [{ name: 'Bread', linked: false, checked: false }, { name: 'Cheddar', linked: false, checked: false }] });
  },
  // KAN-270: Alice's one Milk row; the flow types a name on Add Item and never saves it.
  'font-scale-change': async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
  // The confirmation scenario is one test: the PKCE link only opens in the app that registered.
  // Alice owns one row in another household, so the new user's "empty household" (the flow's
  // "Your pantry is empty" and verify:confirmation) also proves it cannot see foreign rows.
  confirmation: async (stack, alice) => {
    await addPantry(alice, [{ name: 'Milk', category: 'dairy', status: 'low' }]);
    await assertSeeded(stack, alice, { pantry: [milkLow], shopping: [] });
  },
};

// Every command mutates the reserved accounts or reads state a live run is relying on (verify
// signs in; the confirmation steps open links and delete the account), so one guard covers them
// all, before anything else can run or clean up. The runner's own child passes via its pid.
export function assertCommandAllowed(env: NodeJS.ProcessEnv = process.env) {
  assertNoOtherRun(lockFile(env), Number(env.PANTRY_E2E_RUNNER_PID) || null, isAlive);
}

type Stack = ReturnType<typeof localStack>;
// The ids of the account the deletion flows delete (or, paused, must not delete); written by the seed, read by verify.
const deletionState = path.join(appRoot, '.verification/deletion-state.json');
const deletionPantry = [{ name: 'Milk', category: 'dairy', status: 'low' }, { name: 'Rice', category: 'other', status: 'in_stock' }];
async function seedDeletion(stack: Stack, alice: Alice) {
  await addPantry(alice, deletionPantry);
  await addShopping(alice, [{ name: 'Bread' }]);
  await assertSeeded(stack, alice, { pantry: [milkLow, stocked[0]], shopping: [{ name: 'Bread', linked: false, checked: false }] });
  await fs.mkdir(path.dirname(deletionState), { recursive: true });
  await fs.writeFile(deletionState, JSON.stringify({ userId: alice.id, householdId: alice.household }));
  await fs.rm(ledgerFile, { force: true });
}
// Holds the reset link between the two Maestro files; the link is a secret, so the file lives only under .verification and is never printed.
const recoveryState = path.join(appRoot, '.verification/recovery-state.json');

async function runSeed(stack: Stack, flow: string) {
  const seed = Object.hasOwn(seeds, flow) ? seeds[flow] : undefined;
  if (!seed) throw new Error(`Unknown flow ${flow}; expected one of ${Object.keys(seeds).join(', ')}`);
  try {
    const [alice] = await fixtures(stack);
    await seed(stack, alice);
    if (flow === 'confirmation') {
      await fs.mkdir(path.join(appRoot, '.verification'), { recursive: true });
      await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({
        previousIds: (await messages()).map(message => message.ID),
      }));
    }
    if (flow === 'recovery') {
      await fs.mkdir(path.join(appRoot, '.verification'), { recursive: true });
      await fs.writeFile(recoveryState, JSON.stringify({ previousIds: (await messages()).map(message => message.ID) }));
    }
    console.log(`Seeded ${flow}.`);
  } catch (error) { await cleanup(stack.admin); throw error; }
}

async function prepare(stack: Stack) {
  try {
    const target = process.env.PANTRY_TEST_TARGET ?? 'emulator';
    assert.ok(['emulator', 'device'].includes(target), 'Expected emulator or device test target');
    await fixtures(stack);
    await fs.mkdir(path.join(appRoot, '.verification'), { recursive: true });
    await fs.writeFile(path.join(appRoot, '.verification/e2e-env.json'), JSON.stringify({
      // Only a local anon key is copied into the APK. Never the admin key.
      ...e2eLocaleEnv(process.env.PANTRY_TEST_LOCALE),
      EXPO_PUBLIC_SUPABASE_ANON_KEY: stack.key,
      // Device HTTP is loopback-only through ADB reverse; the proxy binds 127.0.0.1.
      // These endpoints are confined to disposable fixtures, never the hosted app.
      EXPO_PUBLIC_SUPABASE_URL: target === 'device' ? 'http://127.0.0.1:54329' : 'http://10.0.2.2:54329',
    }));
    await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({
      previousIds: (await messages()).map(message => message.ID),
    }));
    console.log('Prepared two isolated households; registration account starts absent.');
  } catch (error) { await cleanup(stack.admin); throw error; }
}

async function verifySlice11(stack: Stack) {
  const client = stack.client();
  assert.equal((await client.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const result = await client.from('pantry_items').select('*');
  assert.equal(result.error, null);
  assert.equal(result.data?.length, 1, 'Android must leave exactly one persisted item');
  assert.equal(result.data![0].name, 'Milk');
  assert.equal(result.data![0].category, 'dairy', 'First keyboard-open chip tap must select Dairy');
  assert.equal(result.data![0].status, 'low');
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_items').select('*')).data, []);
  const users = await stack.admin.auth.admin.listUsers({ perPage: 1000 });
  assert.equal(users.error, null);
  const registration = users.data.users.find(user => user.email === emails[2]);
  assert.ok(registration, 'Android registration must reach real local Auth');
  assert.ok(!registration.email_confirmed_at, 'Registration requires confirmation');
  console.log('Verified Android database outcomes, household isolation and confirmation-required registration.');
}

async function verifySlice2Shopping(stack: Stack) {
  // Ordinary clients only: what each household member can actually read.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('id, name, category, status');
  assert.equal(pantry.error, null);
  assert.equal(pantry.data?.length, 1, 'The shopping journey must not add or remove pantry items');
  const milk = pantry.data![0];
  assert.deepEqual({ name: milk.name, category: milk.category, status: milk.status },
    { name: 'Milk', category: 'dairy', status: 'in_stock' }, 'The flow marks the bought Milk In Stock, and the cart that follows must not change the status');
  const shopping = await alice.from('pantry_shopping_items').select('name, is_checked, completed_at, pantry_item_id').order('name');
  assert.equal(shopping.error, null);
  // The refresh step adds "Outside item" from outside the app (outside-write); it sorts between them.
  assert.deepEqual(shopping.data?.map(row => row.name), ['Milk', 'Outside item', 'Rye bread'], 'Expected exactly Milk, Outside item and Rye bread');
  const [linked, outside, bread] = shopping.data!;
  assert.equal(outside.pantry_item_id, null);
  assert.equal(outside.is_checked, false);
  assert.equal(linked.pantry_item_id, milk.id, 'The prompt add must link Milk to its pantry item');
  assert.equal(linked.is_checked, false, 'The last step taps the pantry cart, which puts the bought Milk entry back on the list (KAN-151)');
  assert.equal(linked.completed_at, null, 'The reopened entry has no completion time');
  assert.equal(bread.pantry_item_id, null, 'A manual add has no pantry link');
  assert.equal(bread.is_checked, true);
  assert.ok(bread.completed_at, 'A completed item carries its server-set completion time');
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_shopping_items').select('id')).data, []);
  assert.deepEqual((await bob.from('pantry_items').select('id')).data, []);
  await alice.auth.signOut();
  await bob.auth.signOut();
  console.log('Verified Android shopping outcomes, the pantry link, completion state and household isolation.');
}

async function verifySlice3Status(stack: Stack) {
  // Ordinary clients only: what each household member can actually read.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('id, name, category, status');
  assert.equal(pantry.error, null);
  assert.equal(pantry.data?.length, 1, 'The status journey must not add or remove pantry items');
  const milk = pantry.data![0];
  assert.deepEqual({ name: milk.name, category: milk.category, status: milk.status },
    { name: 'Milk', category: 'dairy', status: 'out' }, 'Milk must end Out with name and category unchanged');
  const shopping = await alice.from('pantry_shopping_items').select('id, name, is_checked, completed_at, pantry_item_id').order('name');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data?.map(row => row.name), ['Milk', 'Milk', 'Rye bread'],
    'Expected the completed Milk, the new open Milk and Rye bread, and no row from the duplicate or declined prompts');
  const milkRows = shopping.data!.filter(row => row.name === 'Milk');
  const done = milkRows.find(row => row.is_checked);
  const open = milkRows.find(row => !row.is_checked);
  assert.ok(done && open, 'One Milk must be completed and one open');
  assert.notEqual(done.id, open.id, 'The accepted add must create a new row');
  assert.equal(done.pantry_item_id, milk.id, 'The completed Milk stays linked');
  assert.ok(done.completed_at, 'The completed Milk carries its server-set completion time');
  assert.equal(open.pantry_item_id, milk.id, 'The new open Milk must be linked to the pantry item');
  assert.equal(open.completed_at, null);
  const bread = shopping.data!.find(row => row.name === 'Rye bread')!;
  assert.equal(bread.pantry_item_id, null, 'Rye bread keeps no pantry link');
  assert.equal(bread.is_checked, true);
  assert.ok(bread.completed_at);
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_shopping_items').select('id')).data, []);
  assert.deepEqual((await bob.from('pantry_items').select('id')).data, []);
  await alice.auth.signOut();
  await bob.auth.signOut();
  console.log('Verified Android status outcomes: Milk out, the linked add, the duplicate and declined prompts, and household isolation.');
}

async function verifySlice3Search(stack: Stack) {
  // Ordinary clients only: search is local, so it must have written nothing.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('name, category, status').order('name');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data?.map(row => row.name), ['Milk', 'Rice', 'Rye flour'],
    'The search journey must leave exactly Milk, Rice and Rye flour');
  const milk = pantry.data!.find(row => row.name === 'Milk')!;
  assert.deepEqual({ category: milk.category, status: milk.status }, { category: 'dairy', status: 'out' },
    'Milk must stay as seeded');
  assert.deepEqual(pantry.data!.filter(row => row.name !== 'Milk').map(row => row.status), ['in_stock', 'in_stock'],
    'Rice and Rye flour must keep their default status');
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_items').select('id')).data, []);
  await alice.auth.signOut();
  await bob.auth.signOut();
  console.log('Verified the search journey wrote nothing: Milk, Rice and Rye flour unchanged.');
}

async function verifySlice3Entry(stack: Stack) {
  // Ordinary clients only: the entry journey added Oats and Tea; the duplicate Rice wrote nothing.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('name, category, location, status').order('name');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data?.map(row => row.name).sort(), ['Milk', 'Oats', 'Rice', 'Rye flour', 'Tea'],
    'The entry journey must leave exactly Milk, Rice, Rye flour, Oats and Tea');
  for (const name of ['Oats', 'Tea']) {
    const found: { category: string; location: string; status: string } = pantry.data!.find(entry => entry.name === name)!;
    assert.deepEqual({ category: found.category, location: found.location, status: found.status },
      { category: 'other', location: 'pantry', status: 'in_stock' }, `${name} must keep the default category, location and status`);
  }
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_items').select('id')).data, []);
  await alice.auth.signOut();
  await bob.auth.signOut();
  console.log('Verified the entry journey: Oats and Tea added with defaults, no duplicate Rice, nothing for the other household.');
}

async function verifyPantryCartToggle(stack: Stack) {
  // Ordinary clients only: the cart added, removed and Undo re-created the Milk entry; the status never changed.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('id, name, category, status');
  assert.equal(pantry.error, null);
  assert.equal(pantry.data?.length, 1, 'The cart journey must not add or remove pantry items');
  const milk = pantry.data![0];
  assert.deepEqual({ name: milk.name, category: milk.category, status: milk.status },
    { name: 'Milk', category: 'dairy', status: 'low' }, 'The cart must not change the pantry status');
  const shopping = await alice.from('pantry_shopping_items').select('name, is_checked, pantry_item_id');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data, [{ name: 'Milk', is_checked: false, pantry_item_id: milk.id }],
    'Expected exactly one open linked Milk entry, re-created by Undo');
  await alice.auth.signOut();
  console.log('Verified the cart toggle: one open linked Milk entry after Undo, pantry status unchanged.');
}

async function verifyShoppingTiles(stack: Stack) {
  // Ordinary clients only: Bread was ticked and reopened in the Tiles view, so both entries are open again; the pantry is untouched.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const shopping = await alice.from('pantry_shopping_items').select('name, is_checked, completed_at, pantry_item_id').order('name');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data?.map(row => row.name), ['Bread', 'Eggs'], 'The tiles journey must leave exactly Bread and Eggs');
  for (const row of shopping.data!) {
    assert.equal(row.is_checked, false, `${row.name} must be open: Bread was reopened and Eggs was never ticked`);
    assert.equal(row.completed_at, null, `${row.name} must have no completion time`);
    assert.equal(row.pantry_item_id, null, 'A free entry has no pantry link');
  }
  const pantry = await alice.from('pantry_items').select('id');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data, [], 'The tiles journey must not add pantry items');
  await alice.auth.signOut();
  console.log('Verified the tiles journey: Bread and Eggs open again, pantry unchanged.');
}

async function verifySlice3Categories(stack: Stack) {
  // Ordinary clients only: the journey added Bread (Bakery, note, completed) and removed Eggs; the pantry is unchanged.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const shopping = await alice.from('pantry_shopping_items').select('name, category, note, is_checked, completed_at, pantry_item_id');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data?.map(row => row.name), ['Bread'], 'Eggs must be removed and Bread the only shopping row');
  const bread = shopping.data![0];
  assert.equal(bread.category, 'bakery', 'The item screen must store the chosen category');
  assert.equal(bread.note, 'Sliced', 'The item screen must store the note');
  assert.equal(bread.pantry_item_id, null, 'A free entry has no pantry link');
  assert.equal(bread.is_checked, true, 'Bread was ticked off under the filter');
  assert.ok(bread.completed_at, 'A completed entry carries its server-set completion time');
  const pantry = await alice.from('pantry_items').select('name, status');
  assert.equal(pantry.error, null);
  assert.equal(pantry.data?.length, 15, 'The journey must not add or remove pantry items');
  assert.deepEqual(pantry.data!.filter(row => row.status !== 'in_stock').map(row => `${row.name}:${row.status}`), ['Milk:out'],
    'Only Milk is out, as seeded');
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null);
  assert.deepEqual((await bob.from('pantry_shopping_items').select('id')).data, []);
  assert.deepEqual((await bob.from('pantry_items').select('id')).data, []);
  await alice.auth.signOut();
  await bob.auth.signOut();
  console.log('Verified the categories journey: Bread with category and note, completed; Eggs removed; pantry unchanged.');
}

// What the deletion contract says is gone (spec section 6), read with the admin client: the account, its profile, the household it
// owned, the membership and both lists. Returns a count per kind; all zeros means gone.
async function deletionRemains(stack: Stack, state: { userId: string; householdId: string }) {
  const count = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const result = await query;
    assert.equal(result.error, null, 'the admin read must work, or "gone" proves nothing');
    return result.count ?? 0;
  };
  const head = { count: 'exact', head: true } as const;
  const account = await stack.admin.auth.admin.getUserById(state.userId);
  return {
    account: account.data.user ? 1 : 0,
    profile: await count(stack.admin.from('profiles').select('id', head).eq('id', state.userId)),
    household: await count(stack.admin.from('pantry_households').select('id', head).eq('id', state.householdId)),
    membership: await count(stack.admin.from('pantry_household_members').select('user_id', head).eq('user_id', state.userId)),
    pantry: await count(stack.admin.from('pantry_items').select('id', head).eq('household_id', state.householdId)),
    shopping: await count(stack.admin.from('pantry_shopping_items').select('id', head).eq('household_id', state.householdId)),
  };
}
const readDeletionState = async () => JSON.parse(await fs.readFile(deletionState, 'utf8')) as { userId: string; householdId: string };

// Bob is the control: his account and sign-in must be untouched by either deletion flow.
const assertBobUntouched = async (stack: Stack) => {
  const bob = stack.client();
  assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null, "Bob's account must be untouched");
  await bob.auth.signOut({ scope: 'local' });
};

async function verifyAccountDeletion(stack: Stack) {
  const state = await readDeletionState();
  assert.deepEqual(await deletionRemains(stack, state), { account: 0, profile: 0, household: 0, membership: 0, pantry: 0, shopping: 0 },
    'The account, profile, household, membership, pantry rows and shopping rows must all be gone');
  // The ledger sink saw the intent before the outcome, for the same generation, and the account-deleted message follows in the background.
  const mine = () => readLedger().filter(record => record.user === state.userId);
  const deadline = Date.now() + 30000;
  while (!mine().some(record => record.kind === 'account_deleted') && Date.now() < deadline) await delay(500);
  const records = mine();
  const kinds = records.map(record => record.kind);
  assert.deepEqual(kinds, ['intent', 'committed', 'account_deleted'], `The ledger must hold exactly intent, committed, account_deleted for the deleted account (saw: ${kinds.join(', ') || 'nothing'})`);
  const [intent, committed, accountDeleted] = records;
  assert.ok(intent.request, 'The intent names its generation');
  assert.equal(intent.key, `intent-${intent.request}`);
  assert.equal(committed.key, `outcome-${intent.request}`, 'The outcome belongs to the same generation as the intent');
  assert.equal(accountDeleted.key, `account-deleted-${state.userId}`);
  assert.ok(intent.at <= committed.at, 'The intent must precede the outcome');
  await assertBobUntouched(stack);
  console.log('Verified the account deletion: account, profile, household, lists gone; ledger saw intent, outcome and account-deleted; Bob untouched.');
}

async function verifyAccountDeletionPaused(stack: Stack) {
  const state = await readDeletionState();
  assert.deepEqual(await deletionRemains(stack, state), { account: 1, profile: 1, household: 1, membership: 1, pantry: 2, shopping: 1 },
    'The paused server must leave the account, household and every list row in place');
  const kinds = readLedger().filter(record => record.user === state.userId).map(record => record.kind);
  assert.deepEqual(kinds.filter(kind => ['intent', 'committed', 'account_deleted'].includes(kind)), [],
    'A paused server must not take an intent or report an outcome for the account');
  await assertBobUntouched(stack);
  console.log('Verified the paused deletion: nothing deleted, no ledger intent or outcome; Bob untouched.');
}

async function confirmationFirst(stack: Stack) {
  const state = JSON.parse(await fs.readFile(path.join(appRoot, '.verification/confirmation-state.json'), 'utf8'));
  const location = await openVerification(await confirmationLink(emails[3], new Set(state.previousIds)));
  assert.ok(location.searchParams.get('code'), 'The first signup email must return a PKCE code');
  await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({ confirmed: location.toString() }));
}

async function confirmationReset(stack: Stack) {
  const users = await stack.admin.auth.admin.listUsers({ perPage: 1000 });
  assert.equal(users.error, null);
  const user = users.data.users.find(user => user.email === emails[3]);
  assert.ok(user?.email_confirmed_at && user.last_sign_in_at, 'First signup must establish a real Android session before reset');
  assert.equal((await stack.admin.auth.admin.deleteUser(user.id)).error, null);
  await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({
    previousIds: (await messages()).map(message => message.ID),
  }));
  console.log('Verified first-signup Android session and reset only the reserved local confirmation account.');
}

async function confirmationExpired(stack: Stack) {
  const state = JSON.parse(await fs.readFile(path.join(appRoot, '.verification/confirmation-state.json'), 'utf8'));
  const link = await confirmationLink(emails[3], new Set(state.previousIds));
  console.log('Waiting for the disposable 60-second email expiry before Android recovery validation.');
  await delay(65000);
  const expired = await openVerification(link);
  assert.equal(new URLSearchParams(expired.hash.slice(1)).get('error_code'), 'otp_expired');
  await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({
    expired: expired.toString(), previousIds: (await messages()).map(message => message.ID),
  }));
}

async function confirmationResent(stack: Stack) {
  const state = JSON.parse(await fs.readFile(path.join(appRoot, '.verification/confirmation-state.json'), 'utf8'));
  const location = await openVerification(await confirmationLink(emails[3], new Set(state.previousIds)));
  assert.ok(location.searchParams.get('code'), 'The resent native email must use PKCE, never implicit access tokens');
  await fs.writeFile(path.join(appRoot, '.verification/confirmation-state.json'), JSON.stringify({ ...state, confirmed: location.toString() }));
}

async function recoveryLink(stack: Stack) {
  const state = JSON.parse(await fs.readFile(recoveryState, 'utf8'));
  const location = await openRecoveryVerification(await confirmationLink(emails[0], new Set(state.previousIds)));
  assert.ok(location.searchParams.get('code'), 'The recovery email must return a PKCE code');
  await fs.writeFile(recoveryState, JSON.stringify({ reset: location.toString() }));
}

async function verifyLargeFont(stack: Stack) {
  // The flow cancels Delete's confirmation; its one write is the KAN-215 cart tap on Milk. Ordinary clients only.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('name, category, status').order('name');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data, [milkOut, stocked[0]], 'The large-font flow must leave Milk (Out) and Rice as seeded; Delete was cancelled');
  const shopping = await alice.from('pantry_shopping_items').select('name, category, is_checked').order('name');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data, [{ name: 'Bread', category: 'bakery', is_checked: false }, { name: 'Cheddar', category: 'dairy', is_checked: false },
      { name: 'Milk', category: 'dairy', is_checked: false }],
    'The large-font flow only opens and closes the shopping sheet and adds Milk (dairy) with the KAN-215 cart tap; Bread and Cheddar stay as seeded');
  await alice.auth.signOut();
  console.log('Verified the large-font flow: pantry unchanged (Milk, Rice); shopping holds Bread, Cheddar and the one Milk entry from the cart tap.');
}

async function verifyFontScaleChange(stack: Stack) {
  // The flow discards the typed item, so nothing may have changed. Ordinary clients only.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const pantry = await alice.from('pantry_items').select('name, category, status').order('name');
  assert.equal(pantry.error, null);
  assert.deepEqual(pantry.data, [milkLow], 'The typed name was never saved: the font-scale-change flow must leave only Milk');
  const shopping = await alice.from('pantry_shopping_items').select('name');
  assert.equal(shopping.error, null);
  assert.deepEqual(shopping.data, [], 'The font-scale-change flow must not create shopping rows');
  await alice.auth.signOut();
  console.log('Verified the font-scale-change flow wrote nothing: only Milk, no shopping rows.');
}

// The flow reset Alice's password on the app. Prove it through independent clients, then put the fixture password back so a later
// flow's login helper still works. Only the reserved accounts Alice and Bob are touched. The restore runs in a finally, but only once
// the sign-in with the recovered password has shown that the password really was changed; a failed restore fails the command.
async function verifyRecovery(stack: Stack) {
  let changedAliceId: string | undefined;
  try {
    const old = stack.client();
    // Only a wrong-credentials answer proves the old password is gone; a network or rate-limit error must not pass.
    assert.equal((await old.auth.signInWithPassword({ email: emails[0], password })).error?.code, 'invalid_credentials', 'The old password must be rejected as invalid_credentials');
    const changed = stack.client();
    const login = await changed.auth.signInWithPassword({ email: emails[0], password: recoveredPassword });
    assert.equal(login.error, null, 'The new password must work');
    changedAliceId = login.data.user?.id;
    const rows = await changed.from('pantry_items').select('name, category, status');
    assert.deepEqual(rows.data, [milkLow], "Alice's household data must be unchanged");
    await changed.auth.signOut({ scope: 'local' });
    const bob = stack.client();
    assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null, "Bob's password must be untouched");
    await bob.auth.signOut({ scope: 'local' });
    const users = await stack.admin.auth.admin.listUsers({ perPage: 1000 });
    assert.equal(users.error, null);
    // Only reserved accounts were touched: Bob's password is untouched (above), and no account outside the reserved fixtures has a
    // recovery request or a recovery token (Auth clears Alice's own once her link is used).
    const stray = users.data.users.filter(user => !emails.includes(user.email ?? '') && user.recovery_sent_at);
    assert.deepEqual(stray.map(user => user.id), [],
      'No non-reserved account may have a recovery request (a leftover non-reserved account from an aborted run also fails here)');
    assert.equal(users.data.users.find(user => user.email === emails[1])?.recovery_sent_at ?? null, null, 'Bob must have no recovery request');
  } finally {
    if (changedAliceId) {
      const restored = await stack.admin.auth.admin.updateUserById(changedAliceId, { password });
      assert.equal(restored.error, null, "Alice's fixture password must be restored");
    }
  }
  console.log('Verified the reset: old password rejected, new password accepted, household data and Bob unchanged; Alice restored.');
}

// The flow changed Alice's password in the app (KAN-181). Prove it through independent clients, then put the fixture password back.
// Same shape as verifyRecovery: the restore runs in a finally, only once the new password has been shown to work.
async function verifyChangePassword(stack: Stack) {
  let changedAliceId: string | undefined;
  try {
    // Only a wrong-credentials answer proves the old password is gone; a network or rate-limit error must not pass.
    assert.equal((await stack.client().auth.signInWithPassword({ email: emails[0], password })).error?.code, 'invalid_credentials', 'The old password must be rejected as invalid_credentials');
    const changed = stack.client();
    const login = await changed.auth.signInWithPassword({ email: emails[0], password: changedPassword });
    assert.equal(login.error, null, 'The new password must work');
    changedAliceId = login.data.user?.id;
    const rows = await changed.from('pantry_items').select('name, category, status');
    assert.deepEqual(rows.data, [milkLow], "Alice's household data must be unchanged");
    await changed.auth.signOut({ scope: 'local' });
    const bob = stack.client();
    assert.equal((await bob.auth.signInWithPassword({ email: emails[1], password })).error, null, "Bob's password must be untouched");
    await bob.auth.signOut({ scope: 'local' });
  } finally {
    if (changedAliceId) {
      const restored = await stack.admin.auth.admin.updateUserById(changedAliceId, { password });
      assert.equal(restored.error, null, "Alice's fixture password must be restored");
    }
  }
  console.log('Verified the password change: old password rejected, new password accepted, household data and Bob unchanged; Alice restored.');
}

async function verifyConfirmation(stack: Stack) {
  const users = await stack.admin.auth.admin.listUsers({ perPage: 1000 });
  assert.equal(users.error, null);
  const user = users.data.users.find(user => user.email === emails[3]);
  assert.ok(user?.email_confirmed_at, 'Android must confirm the actual local Auth account');
  assert.ok(user.last_sign_in_at, 'Android callback must establish a session before independent password verification');
  const client = stack.client();
  const session = await client.auth.signInWithPassword({ email: emails[3], password });
  assert.equal(session.error, null);
  assert.deepEqual((await client.from('pantry_items').select('id')).data, []);
  await client.auth.signOut();
  // The foreign row the empty household was checked against must still exist, or that check proves nothing.
  const alice = stack.client();
  assert.equal((await alice.auth.signInWithPassword({ email: emails[0], password })).error, null);
  const aliceRows = await alice.from('pantry_items').select('name, category, status');
  assert.equal(aliceRows.error, null);
  assert.deepEqual(aliceRows.data, [milkLow], "Alice's seeded Milk must still exist, so the empty household was checked against a foreign row");
  await alice.auth.signOut();
  console.log('Verified native signup, expired email recovery, PKCE resend, confirmation and independent empty household.');
}

// A change made "outside the app" (another device): Alice adds one fixed row through her own
// client, never through the app under test. No parameters; the e2e proxy runs it for one flow's
// pull-to-refresh step (KAN-135). Reserved account only, local stack only (localStack()).
async function outsideWrite(stack: Stack) {
  const client = stack.client();
  const session = await client.auth.signInWithPassword({ email: emails[0], password });
  assert.equal(session.error, null);
  const membership = await client.from('pantry_household_members').select('household_id').single();
  assert.equal(membership.error, null);
  const inserted = await client.from('pantry_shopping_items').insert({
    household_id: membership.data!.household_id, created_by: session.data.user!.id, name: 'Outside item', pantry_item_id: null, is_checked: false,
  });
  assert.equal(inserted.error, null);
  // Local scope: the default (global) would also revoke the app's own session mid-flow.
  await client.auth.signOut({ scope: 'local' });
  console.log('Added the one outside shopping row for Alice.');
}

async function cleanupCommand(stack: Stack) {
  await cleanup(stack.admin);
  await fs.rm(path.join(appRoot, '.verification/e2e-env.json'), { force: true });
  await fs.rm(path.join(appRoot, '.verification/confirmation-state.json'), { force: true });
  await fs.rm(recoveryState, { force: true });
  await fs.rm(deletionState, { force: true });
  await fs.rm(ledgerFile, { force: true });
  console.log('Removed only reserved local test accounts and their cascading household data.');
}

// One handler per command; seed:<flow> is dispatched separately. The guard runs before any of them.
const handlers: Record<string, (stack: Stack) => Promise<void>> = {
  'prepare': prepare,
  'verify:slice-1-1': verifySlice11,
  'verify:slice-2-shopping': verifySlice2Shopping,
  'verify:slice-3-status': verifySlice3Status,
  'verify:slice-3-search': verifySlice3Search,
  'verify:slice-3-entry': verifySlice3Entry,
  'verify:pantry-cart-toggle': verifyPantryCartToggle,
  'verify:slice-3-categories': verifySlice3Categories,
  'verify:shopping-tiles': verifyShoppingTiles,
  'confirmation-first': confirmationFirst,
  'confirmation-reset': confirmationReset,
  'confirmation-expired': confirmationExpired,
  'confirmation-resent': confirmationResent,
  'verify:confirmation': verifyConfirmation,
  'recovery-link': recoveryLink,
  'verify:recovery': verifyRecovery,
  'verify:account-deletion': verifyAccountDeletion,
  'verify:account-deletion-paused': verifyAccountDeletionPaused,
  'verify:change-password': verifyChangePassword,
  'verify:large-font': verifyLargeFont,
  'verify:font-scale-change': verifyFontScaleChange,
  'outside-write': outsideWrite,
  'cleanup': cleanupCommand,
};

export async function runCommand(command: string | undefined, env: NodeJS.ProcessEnv = process.env) {
  assertCommandAllowed(env);
  const stack = localStack();
  const seedMatch = /^seed:(.+)$/.exec(command ?? '');
  if (seedMatch) return runSeed(stack, seedMatch[1]);
  const handler = command !== undefined && Object.hasOwn(handlers, command) ? handlers[command] : undefined;
  if (!handler) throw new Error(`Expected prepare, seed:<flow>, verify:<flow> (${Object.keys(seeds).join(', ')}), confirmation-first/reset/expired/resent, recovery-link or cleanup`);
  await handler(stack);
}
// Only the command line runs it; tests load this file and call runCommand with stubs.
if (require.main === module) runCommand(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
