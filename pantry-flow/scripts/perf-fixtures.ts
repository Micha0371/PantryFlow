import assert from 'node:assert/strict';
import { localStack, fixtures, cleanup } from '../tests/integration/local-stack';

// Device performance fixtures for KAN-111 (PERF-01), prepared by KAN-332 (PERF-02).
// Local stack only: localStack() refuses any other Supabase target and any running e2e run before a client exists.
// The rows belong to the two reserved accounts (Alice, Bob), so `npm run e2e:cleanup` removes them with the accounts.
// Run sheet: docs/testing/perf-baseline-run-sheet.md.

type Stack = ReturnType<typeof localStack>;
type Account = Awaited<ReturnType<typeof fixtures>>[number];

// Each set: pantry rows by status, open shopping rows, completed shopping rows (Alice), and Bob's pantry size.
// Open and completed entries are free (no pantry link) and match no pantry name, as in the 2026-12-04 static review.
export type PerfSet = { inStock: number; low: number; out: number; open: number; completed: number; bobPantry: number };
export const PERF_SETS: Record<string, PerfSet> = {
  // Small household: every pantry row low or out, so "add all" restocks exactly 20; 20 completed entries to reopen in one batch.
  'p20': { inStock: 0, low: 10, out: 10, open: 0, completed: 20, bobPantry: 20 },
  // Either side of the 200-row page (lib/pagination.ts): 199 rows fit one page, 201 need a second.
  'p150-s199': { inStock: 50, low: 50, out: 50, open: 199, completed: 0, bobPantry: 20 },
  'p150-s201': { inStock: 50, low: 50, out: 50, open: 201, completed: 0, bobPantry: 20 },
  // Completed history growth: 1,000 completed entries the restock and mark-in-stock planners must scan.
  'p150-h1000': { inStock: 50, low: 50, out: 50, open: 0, completed: 1000, bobPantry: 20 },
};

const CATEGORIES = ['dairy', 'produce', 'bakery', 'grains', 'canned', 'frozen', 'beverages', 'snacks', 'cleaning', 'other'];
const pad = (n: number, width: number) => String(n).padStart(width, '0');

export function pantryRows(set: Pick<PerfSet, 'inStock' | 'low' | 'out'>) {
  const statuses = [...Array(set.inStock).fill('in_stock'), ...Array(set.low).fill('low'), ...Array(set.out).fill('out')] as string[];
  return statuses.map((status, i) => ({ name: `Pantry ${pad(i + 1, 3)}`, category: CATEGORIES[i % CATEGORIES.length], status }));
}

export function shoppingRows(open: number, completed: number) {
  return [
    ...Array.from({ length: open }, (_, i) => ({ name: `Shop ${pad(i + 1, 4)}`, category: CATEGORIES[i % CATEGORIES.length], is_checked: false })),
    ...Array.from({ length: completed }, (_, i) => ({ name: `Bought ${pad(i + 1, 4)}`, category: CATEGORIES[i % CATEGORIES.length], is_checked: true })),
  ];
}

// Inserts in batches of 250 through the account's own client, the way the app writes.
async function insert(account: Account, table: string, rows: Record<string, unknown>[]) {
  for (let start = 0; start < rows.length; start += 250) {
    const batch = rows.slice(start, start + 250).map(row => ({ household_id: account.household, created_by: account.id, ...row,
      ...(table === 'pantry_shopping_items' ? { pantry_item_id: null } : {}) }));
    const { error } = await account.client.from(table).insert(batch);
    assert.equal(error, null, `insert into ${table} failed`);
  }
}

async function count(account: Account, table: string, filter?: [string, unknown]) {
  let query = account.client.from(table).select('id', { count: 'exact', head: true }).eq('household_id', account.household);
  if (filter) query = query.eq(filter[0], filter[1]);
  const { count: rows, error } = await query;
  assert.equal(error, null, `count on ${table} failed`);
  return rows;
}

// Reads the counts back through the owner's own client: the seed fails unless they are exact.
async function assertCounts(alice: Account, bob: Account, set: PerfSet) {
  assert.equal(await count(alice, 'pantry_items', ['status', 'in_stock']), set.inStock, 'in-stock pantry rows');
  assert.equal(await count(alice, 'pantry_items', ['status', 'low']), set.low, 'low pantry rows');
  assert.equal(await count(alice, 'pantry_items', ['status', 'out']), set.out, 'out pantry rows');
  assert.equal(await count(alice, 'pantry_shopping_items', ['is_checked', false]), set.open, 'open shopping rows');
  assert.equal(await count(alice, 'pantry_shopping_items', ['is_checked', true]), set.completed, 'completed shopping rows');
  assert.equal(await count(bob, 'pantry_items'), set.bobPantry, "Bob's pantry rows");
  assert.equal(await count(bob, 'pantry_shopping_items'), 0, "Bob's shopping rows");
}

async function seed(stack: Stack, name: string, set: PerfSet) {
  try {
    // fixtures() first removes and re-creates the reserved accounts, so every seed starts from empty households.
    const [alice, bob] = await fixtures(stack);
    await insert(alice, 'pantry_items', pantryRows(set));
    await insert(alice, 'pantry_shopping_items', shoppingRows(set.open, set.completed));
    await insert(bob, 'pantry_items', pantryRows({ inStock: set.bobPantry, low: 0, out: 0 }));
    await assertCounts(alice, bob, set);
    console.log(`Seeded performance set ${name}: pantry ${set.inStock}/${set.low}/${set.out} (in stock/low/out), `
      + `shopping ${set.open} open + ${set.completed} completed; Bob ${set.bobPantry} pantry rows.`);
  } catch (error) { await cleanup(stack.admin); throw error; }
}

// The set is checked before any stack exists; localStack() then refuses a non-local target or a running e2e run.
export async function runCommand(command: string | undefined) {
  const name = /^seed:(.+)$/.exec(command ?? '')?.[1];
  const set = name !== undefined && Object.hasOwn(PERF_SETS, name) ? PERF_SETS[name] : undefined;
  if (!name || !set) throw new Error(`Expected seed:<set> (${Object.keys(PERF_SETS).join(', ')}); remove with npm run e2e:cleanup`);
  await seed(localStack(), name, set);
}
// Only the command line runs it; tests load this file and call runCommand with stubs.
if (require.main === module) runCommand(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
