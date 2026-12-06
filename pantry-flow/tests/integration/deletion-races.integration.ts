import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { awaitBlocked, blockedBehind, openHolder, type Holder } from '../../scripts/deletion-race-tools.cjs';
import type { TestUser } from './local-stack';
import {
  addData, call, freshToken, graphOf, id, mainToken, messagesFor, requestRow, setAdmission, sql, startSink, stopSink, ticketFor,
  userExists, waitFor, withUsers, type Reply, type Stack,
} from './deletion-harness';

// KAN-59: race tests for the account-deletion activation gates, against the real stack. Served by the same run
// script as deletion-edge.integration.ts (scripts/run-local-db.cjs, edgeTests). Every race is forced, never timed:
// a holder (a second psql session) keeps the competing write uncommitted, and the case waits until pg_blocking_pids
// shows the real pf_delete_own_account RPC blocked behind it before the holder commits. The handler's eligibility
// pre-check takes no locks (handler.ts:206), so a change committed earlier would be refused there and never reach the guard.
// Two holders:
//   H-graph  keeps the competing write uncommitted (the delete waits for it before its locks).
//   H-commit keeps one of U's pantry_items rows FOR UPDATE: the delete parks inside its cascade with every lock held,
//            and a second holder's write has to wait behind the delete itself.

before(startSink);
after(async () => {
  await stopSink();
  setAdmission(true); // the run script also re-pauses; belt and braces
});

const RPC = 'pf_delete_own_account';
const parse = (graph: string) => JSON.parse(graph) as Record<'profile' | 'households' | 'members' | 'items' | 'shopping', Record<string, unknown>[]>;

// A /request that has passed the gate and is in flight. `reply` settles with the function's answer.
async function startDelete(stack: Stack, user: TestUser) {
  setAdmission(false);
  const token = await freshToken(stack, user);
  const ticket = await ticketFor(stack, await mainToken(user));
  let settled = false;
  const reply = call('/request', { token, body: { ticket }, stack }).finally(() => { settled = true; });
  reply.catch(() => undefined); // a failing wait elsewhere must not leave this rejection unhandled
  return { reply, settled: () => settled };
}
type Delete = Awaited<ReturnType<typeof startDelete>>;
const blockedDelete = (holder: Holder, run: Delete) => awaitBlocked({ holderPid: holder.pid, rpc: RPC, settled: run.settled });

// Blocked behind the delete's own backend, not behind another holder.
async function awaitHolderBlocked(deletePid: number, other: Holder, ms = 3000) {
  const end = Date.now() + ms;
  while (!blockedBehind(deletePid).some(row => row.pid === other.pid)) {
    if (Date.now() > end) throw new Error(`holder ${other.label} was never blocked behind the delete`);
    await new Promise(resolve => setTimeout(resolve, 50));
  }
}

// Opens the holders up front (an empty holder is an idle transaction) so the forced hold stays well under HOLD_BUDGET_MS.
async function withHolders<T>(sets: string[], run: (holders: Holder[]) => Promise<T>, pending: () => Promise<unknown>[] = () => []) {
  const holders: Holder[] = [];
  try {
    for (const statements of sets) holders.push(await openHolder(statements));
    return await run(holders);
  } finally {
    // Never leave a lock behind: a killed holder releases at once, and the delete then finishes or fails on its own.
    for (const holder of holders) await holder.kill();
    await Promise.allSettled(pending());
  }
}

const itemOf = (user: TestUser) => `SELECT id FROM public.pantry_items WHERE household_id=${id(user.household)} FOR UPDATE;`;
const memberMove = (who: TestUser, household: string) => `UPDATE public.pantry_household_members SET household_id=${id(household)} WHERE user_id=${id(who.id)};`;
const gone = (user: TestUser) => JSON.parse(sql(`SELECT json_build_object(
  'users',(SELECT count(*) FROM auth.users WHERE id=${id(user.id)}),
  'identities',(SELECT count(*) FROM auth.identities WHERE user_id=${id(user.id)}),
  'sessions',(SELECT count(*) FROM auth.sessions WHERE user_id=${id(user.id)}),
  'profiles',(SELECT count(*) FROM public.profiles WHERE id=${id(user.id)}),
  'households',(SELECT count(*) FROM public.pantry_households WHERE owner_id=${id(user.id)}),
  'members',(SELECT count(*) FROM public.pantry_household_members WHERE user_id=${id(user.id)}),
  'items',(SELECT count(*) FROM public.pantry_items WHERE household_id=${id(user.household)}),
  'shopping',(SELECT count(*) FROM public.pantry_shopping_items WHERE household_id=${id(user.household)}),
  'requests',(SELECT count(*) FROM public.account_deletion_requests WHERE user_id=${id(user.id)}),
  'slots',(SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=${id(user.id)}));`)) as Record<string, number>;
const allGone = Object.fromEntries(['users', 'identities', 'sessions', 'profiles', 'households', 'members', 'items', 'shopping', 'requests', 'slots'].map(name => [name, 0]));

async function expectKinds(user: TestUser, kinds: string[]) {
  await waitFor(() => messagesFor(user.id).length >= kinds.length, `the ledger messages ${kinds.join(', ')}`);
  const messages = messagesFor(user.id);
  assert.deepEqual(messages.map(message => message.kind), kinds);
  const generation = messages[0].request!;
  assert.deepEqual(messages.map(message => message.key), [`intent-${generation}`, `outcome-${generation}`].slice(0, kinds.length));
}

// Order 2 (the delete holds its locks first): H-commit parks it in the cascade, a second holder's write waits behind it.
async function lateWrite(stack: Stack, user: TestUser, late: string, after: (late: Holder, reply: Reply) => Promise<void>) {
  let run: Delete | undefined;
  await withHolders([itemOf(user), ''], async ([parked, second]) => {
    run = await startDelete(stack, user);
    const deletePid = await blockedDelete(parked, run);
    second.send(late);
    await awaitHolderBlocked(deletePid, second);
    await parked.commit(); // releases the item row; the delete finishes, then the late write meets what is left
    const reply = await run.reply;
    await after(second, reply);
  }, () => (run ? [run.reply] : []));
}

test('D07a: a membership moved into the household while the delete waits on the household lock aborts extra_members; nothing is deleted', { timeout: 120000 }, () =>
  withUsers(2, 'del-d07a', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    let run: Delete | undefined;
    try {
      await withHolders([memberMove(v, u.household)], async ([holder]) => {
        run = await startDelete(stack, u);
        await blockedDelete(holder, run); // blocked on the household row: the holder's foreign-key check holds a share lock on it
        await holder.commit();
        const reply = await run.reply;
        assert.deepEqual([reply.status, reply.code], [409, 'extra_members']);
      }, () => (run ? [run.reply] : []));
      assert.equal(await graphOf(stack, u), uBefore, 'nothing of the user is deleted');
      const vAfter = parse(await graphOf(stack, v));
      const vWas = parse(vBefore);
      assert.deepEqual([vAfter.profile, vAfter.households, vAfter.items, vAfter.shopping], [vWas.profile, vWas.households, vWas.items, vWas.shopping]);
      assert.equal(sql(`SELECT household_id FROM public.pantry_household_members WHERE user_id=${id(v.id)};`), u.household, "V's membership row now names H");
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(requestRow(u.id)!.state, 'fenced');
    } finally {
      sql(memberMove(v, v.household)); // eligibility restored before the teardown, which re-checks it
    }
  }));

test('D07b: a membership move that arrives while the delete holds its locks waits and fails its foreign key; the account is deleted', { timeout: 120000 }, () =>
  withUsers(2, 'del-d07b', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const vBefore = await graphOf(stack, v);
    await lateWrite(stack, u, memberMove(v, u.household), async (second, reply) => {
      assert.deepEqual([reply.status, reply.code], [200, 'deleted']);
      await assert.rejects(second.commit());
      assert.ok(second.sqlstates().includes('23503'), `the late move failed its foreign key (sqlstates: ${second.sqlstates().join(',')})`);
    });
    assert.equal(await graphOf(stack, v), vBefore);
    assert.equal(await userExists(stack, u.id), false);
  }));

test("D07c: the user's own membership moved away while the delete waits on the membership lock aborts membership_mismatch; nothing is deleted", { timeout: 120000 }, () =>
  withUsers(2, 'del-d07c', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    let run: Delete | undefined;
    try {
      await withHolders([memberMove(u, v.household)], async ([holder]) => {
        run = await startDelete(stack, u);
        await blockedDelete(holder, run);
        await holder.commit();
        const reply = await run.reply;
        assert.deepEqual([reply.status, reply.code], [409, 'membership_mismatch']);
      }, () => (run ? [run.reply] : []));
      const [was, now] = [parse(uBefore), parse(await graphOf(stack, u))];
      assert.deepEqual(now.members, was.members.map(row => ({ ...row, household_id: v.household })), "U's graph differs only in its membership row");
      assert.deepEqual([now.profile, now.households, now.items, now.shopping], [was.profile, was.households, was.items, was.shopping]);
      assert.equal(await graphOf(stack, v), vBefore, "graphOf reads members by user_id, so V's graph is unchanged");
      assert.equal(sql(`SELECT count(*) FROM public.pantry_household_members WHERE household_id=${id(v.household)};`), '2', "V's household now has two members");
      await expectKinds(u, ['intent', 'not_committed']);
    } finally {
      sql(memberMove(u, u.household));
    }
  }));

// Both orders of one competing write. `order1` is the holder that waits for the delete's first lock; `late` is the
// same write sent while the delete holds its locks.
async function bothOrders(label: string, scenario: (n: 1 | 2) => Promise<void>) {
  for (const n of [1, 2] as const) {
    try { await scenario(n); } catch (error) { throw new Error(`${label}, order ${n}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  }
}

test('D08 owner change, both orders: the delete re-evaluates G1 after the wait (no_household); the late change touches no row', { timeout: 240000 }, () =>
  bothOrders('owner change', n => withUsers(2, `del-d08o${n}`, async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    const change = `UPDATE public.pantry_households SET owner_id=${id(v.id)} WHERE id=${id(u.household)}`;
    if (n === 1) {
      let run: Delete | undefined;
      try {
        await withHolders([`${change};`], async ([holder]) => {
          run = await startDelete(stack, u);
          await blockedDelete(holder, run);
          await holder.commit();
          const reply = await run.reply;
          assert.deepEqual([reply.status, reply.code], [409, 'no_household']);
        }, () => (run ? [run.reply] : []));
        const [was, now] = [parse(uBefore), parse(await graphOf(stack, u))];
        assert.deepEqual([now.profile, now.members, now.items, now.shopping], [was.profile, was.members, was.items, was.shopping], 'nothing of U is deleted');
      } finally {
        sql(`UPDATE public.pantry_households SET owner_id=${id(u.id)} WHERE id=${id(u.household)};`);
      }
      assert.equal(await graphOf(stack, v), vBefore, "V's graph is as before once the owner is restored");
    } else {
      await lateWrite(stack, u, `${change} RETURNING id;`, async (second, reply) => {
        assert.deepEqual([reply.status, reply.code], [200, 'deleted']);
        await second.commit();
        assert.deepEqual(second.sqlstates(), [], 'no error');
        assert.match(second.output(), /^UPDATE 0$/mu, 'the late change touched no row');
        assert.doesNotMatch(second.output(), /^UPDATE [1-9]/mu);
      });
      assert.equal(await graphOf(stack, v), vBefore);
      assert.equal(await userExists(stack, u.id), false);
    }
  })));

test('D08 second household, both orders: multiple_households before the lock; 23503 after it', { timeout: 240000 }, () =>
  bothOrders('second household', n => withUsers(2, `del-d08h${n}`, async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    const insert = `INSERT INTO public.pantry_households(owner_id) VALUES(${id(u.id)})`;
    if (n === 1) {
      let run: Delete | undefined;
      try {
        await withHolders([`${insert};`], async ([holder]) => {
          run = await startDelete(stack, u);
          await blockedDelete(holder, run);
          await holder.commit();
          const reply = await run.reply;
          assert.deepEqual([reply.status, reply.code], [409, 'multiple_households']);
        }, () => (run ? [run.reply] : []));
        assert.equal(sql(`SELECT count(*) FROM public.pantry_households WHERE owner_id=${id(u.id)};`), '2');
        const [was, now] = [parse(uBefore), parse(await graphOf(stack, u))];
        assert.deepEqual([now.profile, now.members, now.items, now.shopping], [was.profile, was.members, was.items, was.shopping], 'nothing of U is deleted');
      } finally {
        sql(`DELETE FROM public.pantry_households WHERE owner_id=${id(u.id)} AND id<>${id(u.household)};`);
      }
    } else {
      await lateWrite(stack, u, `${insert};`, async (second, reply) => {
        assert.deepEqual([reply.status, reply.code], [200, 'deleted']);
        await assert.rejects(second.commit());
        assert.ok(second.sqlstates().includes('23503'), `the late insert failed its foreign key (sqlstates: ${second.sqlstates().join(',')})`);
      });
      assert.equal(await userExists(stack, u.id), false);
    }
    assert.equal(await graphOf(stack, v), vBefore);
  })));

test('D08 foreign attribution, both orders (pantry and shopping): foreign_attribution before the lock; 23503 after it', { timeout: 480000 }, async () => {
  for (const table of ['pantry_items', 'pantry_shopping_items'] as const) {
    await bothOrders(table, n => withUsers(2, `del-d08a${n}`, async ([u, v], stack) => {
      await addData(u, 'u'); await addData(v, 'v');
      const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
      const insert = `INSERT INTO public.${table}(household_id,created_by,name) VALUES(${id(v.household)},${id(u.id)},'foreign')`;
      const key = table === 'pantry_items' ? 'items' : 'shopping';
      if (n === 1) {
        let run: Delete | undefined;
        try {
          await withHolders([`${insert};`], async ([holder]) => {
            run = await startDelete(stack, u);
            await blockedDelete(holder, run);
            await holder.commit();
            const reply = await run.reply;
            assert.deepEqual([reply.status, reply.code], [409, 'foreign_attribution']);
          }, () => (run ? [run.reply] : []));
          const [was, now] = [parse(vBefore), parse(await graphOf(stack, v))];
          const added = now[key].filter(row => !was[key].some(old => old.id === row.id));
          assert.equal(added.length, 1, 'exactly the inserted row');
          assert.equal(added[0].created_by, u.id);
          assert.equal(now[key].length, was[key].length + 1);
          const other = key === 'items' ? 'shopping' : 'items';
          assert.deepEqual([now.profile, now.households, now.members, now[other]], [was.profile, was.households, was.members, was[other]]);
          assert.equal(await graphOf(stack, u), uBefore, 'nothing of U is deleted');
        } finally {
          sql(`DELETE FROM public.${table} WHERE created_by=${id(u.id)} AND household_id=${id(v.household)};`);
        }
      } else {
        await lateWrite(stack, u, `${insert};`, async (second, reply) => {
          assert.deepEqual([reply.status, reply.code], [200, 'deleted']);
          await assert.rejects(second.commit());
          assert.ok(second.sqlstates().includes('23503'), `the late insert failed its foreign key (sqlstates: ${second.sqlstates().join(',')})`);
        });
        assert.equal(await graphOf(stack, v), vBefore);
        assert.equal(await userExists(stack, u.id), false);
      }
    }));
  }
});

test('D08 deadlock: exactly one side aborts and no partial state remains', { timeout: 120000 }, t =>
  withUsers(2, 'del-d08d', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    let run: Delete | undefined;
    // The holder locks H; the delete holds the auth.users row and the call key and waits for H; the holder then asks for the
    // users row: a cycle. Which side Postgres aborts is not asserted.
    const outcome = await withHolders([`SELECT 1 FROM public.pantry_households WHERE id=${id(u.household)} FOR UPDATE;`], async ([holder]) => {
      run = await startDelete(stack, u);
      await blockedDelete(holder, run);
      holder.send(`SELECT 1 FROM auth.users WHERE id=${id(u.id)} FOR UPDATE;`);
      const reply = await run.reply;
      const holderAborted = holder.sqlstates().includes('40P01');
      if (holderAborted) await assert.rejects(holder.commit());
      else await holder.commit();
      return { reply, holderAborted, holderStates: holder.sqlstates() };
    }, () => (run ? [run.reply] : []));
    const { reply, holderAborted, holderStates } = outcome;
    t.diagnostic(holderAborted ? 'deadlock victim: the holder (the delete went through)' : 'deadlock victim: the delete (not_committed)');
    const detail = `reply ${reply.status} ${reply.code}, holder sqlstates ${holderStates.join(',') || 'none'}`;
    if (!holderAborted) {
      // The delete was the victim: the function fences and reports not_committed; the holder's lock request succeeded.
      assert.deepEqual([reply.status, reply.code], [500, 'not_deleted'], detail);
      assert.deepEqual(holderStates, [], detail);
      assert.equal(await graphOf(stack, u), uBefore, 'no partial state');
      await waitFor(() => messagesFor(u.id).some(message => message.kind === 'not_committed'), 'the not_committed outcome');
      assert.equal(requestRow(u.id)!.state, 'fenced');
    } else {
      // The holder was the victim: the delete went through.
      assert.deepEqual([reply.status, reply.code], [200, 'deleted'], detail);
      assert.ok(holderStates.includes('40P01'), detail);
      assert.deepEqual(gone(u), allGone);
      assert.equal(await userExists(stack, u.id), false);
    }
    assert.equal(await graphOf(stack, v), vBefore);
  }));
