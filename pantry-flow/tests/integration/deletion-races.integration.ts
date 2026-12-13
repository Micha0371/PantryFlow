import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { assertRaceLocksFree, awaitBlocked, blockedBehind, cancelBackend, openHolder, type Holder } from '../../scripts/deletion-race-tools.cjs';
import type { TestUser } from './local-stack';
import {
  addData, call, expireLease, freshToken, graphOf, id, mainToken, messagesFor, parkAtSink, requestRow, setAdmission, sinkAnswers, sql, startSink, stopSink, ticketFor,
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
// Two more hooks for the D20 tests (the fence and the quiescence of a call in flight):
//   H-barrier keeps the admission row FOR UPDATE (D20.2): an admit waits at the barrier while an operator fence commits.
//   H-sink    parkAtSink / withParked hold the call's intent message at the ledger sink, so the delete is not yet dispatched
//             (D20.3 to D20.7); released within HOLD_BUDGET_MS. The operator fence is called through the admin client or, when it must
//             stay uncommitted, inside a holder.
// A holder's initial statements run under a 3 s lock_timeout; a blocked setup fails fast with 55P03 and names its blockers.
// afterEach fails a test that leaves a holder or an admission-row lock behind.

before(startSink);
afterEach(() => assertRaceLocksFree());
after(async () => {
  await stopSink();
  setAdmission(true); // the run script also re-pauses; belt and braces
});

const RPC = 'pf_delete_own_account';
const parse = (graph: string) => JSON.parse(graph) as Record<'profile' | 'households' | 'members' | 'items' | 'shopping', Record<string, unknown>[]>;

// Admission open, a fresh token and a ticket. Sign-in and /ticket read the barrier and the user row, so a test with holders
// calls this before the first holder opens.
async function prepareDelete(stack: Stack, user: TestUser) {
  setAdmission(false);
  const token = await freshToken(stack, user);
  const ticket = await ticketFor(stack, await mainToken(user));
  return { token, ticket };
}
// A /request that has passed the gate and is in flight. `reply` settles with the function's answer.
function fireDelete(stack: Stack, { token, ticket }: Awaited<ReturnType<typeof prepareDelete>>) {
  let settled = false;
  const reply = call('/request', { token, body: { ticket }, stack }).finally(() => { settled = true; });
  reply.catch(() => undefined); // a failing wait elsewhere must not leave this rejection unhandled
  return { reply, settled: () => settled, token, ticket };
}
// For cases with no holder open yet (the prepare step and the call in one).
async function startDelete(stack: Stack, user: TestUser) { return fireDelete(stack, await prepareDelete(stack, user)); }
type Delete = ReturnType<typeof fireDelete>;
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
type HolderSet = string | [string, { verbosity: 'verbose' }];
async function withHolders<T>(sets: HolderSet[], run: (holders: Holder[]) => Promise<T>, pending: () => Promise<unknown>[] = () => []) {
  const holders: Holder[] = [];
  try {
    for (const set of sets) holders.push(typeof set === 'string' ? await openHolder(set) : await openHolder(set[0], set[1]));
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

// Order 1 (the holder's write is in first): the delete is observed blocked behind it, the holder commits, and the
// delete answers with the refusal. The write stays uncommitted until the block is seen (the pre-check takes no locks).
async function earlyWrite(stack: Stack, user: TestUser, write: string, expected: [number, string]) {
  let run: Delete | undefined;
  await withHolders([write], async ([holder]) => {
    run = await startDelete(stack, user);
    await blockedDelete(holder, run);
    await holder.commit();
    const reply = await run.reply;
    assert.deepEqual([reply.status, reply.code], expected);
  }, () => (run ? [run.reply] : []));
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
    try {
      await earlyWrite(stack, u, memberMove(v, u.household), [409, 'extra_members']);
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
    try {
      await earlyWrite(stack, u, memberMove(u, v.household), [409, 'membership_mismatch']);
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
      try {
        await earlyWrite(stack, u, `${change};`, [409, 'no_household']);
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
      try {
        await earlyWrite(stack, u, `${insert};`, [409, 'multiple_households']);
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
        try {
          await earlyWrite(stack, u, `${insert};`, [409, 'foreign_attribution']);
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

// ---------------------------------------------------------------- D20: the fence and the quiescence of a call in flight
const fenceOf = (user: TestUser, stack: Stack) => stack.admin.rpc('pf_deletion_operator_fence', { p_user: user.id });
const fenceSql = (user: TestUser) => `SELECT public.pf_deletion_operator_fence(${id(user.id)});`;
// The lines a holder printed after its PF_HELD marker line; the first one is the result of the statement sent first.
const afterMarker = (holder: Holder) => holder.output().replace(/^[\s\S]*?PF_HELD\|\d+\n?/u, '').split('\n');
const fenceValue = (holder: Holder) => { const lines = afterMarker(holder); return lines.length >= 2 ? lines[0] : null; };
const outcomesOf = (user: TestUser, generation: string) => messagesFor(user.id).filter(message => message.key === `outcome-${generation}`);

// A /request parked at the ledger sink (the intent has arrived), the delete not yet dispatched. Tokens and ticket come first.
async function withParked(stack: Stack, user: TestUser, body: (run: Delete, park: ReturnType<typeof parkAtSink>) => Promise<void>) {
  const park = parkAtSink(user.id);
  let run: Delete | undefined;
  try {
    run = await startDelete(stack, user);
    const early = run.reply.then(reply => { throw new Error(`the call answered before the intent was held: ${reply.status} ${reply.code}`); });
    early.catch(() => undefined);
    await Promise.race([park.reached, early]);
    await body(run, park);
  } finally {
    try { park.release(); } catch { /* the body reports its own budget overrun; the gate is open either way */ }
    sinkAnswers(user.id);
    if (run) await Promise.allSettled([run.reply]);
  }
}
const pair = (reply: Reply) => [reply.status, reply.code];

test('D20.1: a fence waits for a delete held before commit; its answer matches the database (commit and cancel)', { timeout: 240000 }, async t => {
  await withUsers(2, 'del-d201c', async ([u], stack) => {
    await addData(u, 'u');
    const main = await mainToken(u);
    const prepared = await prepareDelete(stack, u);
    let run: Delete | undefined;
    await withHolders([itemOf(u), ['', { verbosity: 'verbose' }]], async ([parked, fence]) => {
      run = fireDelete(stack, prepared);
      const deletePid = await blockedDelete(parked, run);
      const status = await call('/status', { token: main, stack });
      assert.deepEqual(pair(status), [503, 'try_later']);
      assert.ok(status.ms < 3000, `status answered at once (${status.ms} ms)`);
      fence.send(fenceSql(u));
      await awaitHolderBlocked(deletePid, fence);
      await parked.commit();
      const reply = await run.reply;
      assert.deepEqual(pair(reply), [200, 'deleted']);
      let committed = true;
      await fence.commit().catch(() => { committed = false; });
      if (committed) {
        assert.deepEqual(fence.sqlstates(), []);
        assert.equal(fenceValue(fence), '', 'an empty fence result');
        t.diagnostic('D20.1 commit: fence result (i) no error, empty value');
      } else {
        assert.deepEqual(fence.sqlstates(), ['P0001']);
        assert.match(fence.errors(), /PF_DELETION_ACCOUNT_GONE/u);
        t.diagnostic('D20.1 commit: fence result (ii) PF_DELETION_ACCOUNT_GONE');
      }
      assert.equal(requestRow(u.id), null);
      assert.equal(await userExists(stack, u.id), false);
    }, () => (run ? [run.reply] : []));
  });

  await withUsers(2, 'del-d201x', async ([u], stack) => {
    await addData(u, 'u');
    const before = await graphOf(stack, u);
    const main = await mainToken(u);
    const prepared = await prepareDelete(stack, u);
    let run: Delete | undefined;
    await withHolders([itemOf(u), ''], async ([parked, fence]) => {
      run = fireDelete(stack, prepared);
      const deletePid = await blockedDelete(parked, run);
      assert.deepEqual(pair(await call('/status', { token: main, stack })), [503, 'try_later']);
      fence.send(fenceSql(u));
      await awaitHolderBlocked(deletePid, fence);
      cancelBackend(deletePid);
      await waitFor(() => fenceValue(fence) !== null, 'the fence result after the cancel');
      const returned = fenceValue(fence)!;
      await fence.commit(); // within the hold budget of the cancel
      const reply = await run.reply;
      await waitFor(() => messagesFor(u.id).length >= 2, 'the ledger messages');
      const generation = messagesFor(u.id)[0].request!;
      if (returned !== '') {
        assert.equal(returned, generation, 'the fence returned the pending generation');
        assert.deepEqual(pair(reply), [409, 'superseded']);
        t.diagnostic('D20.1 cancel: the fence returned g, 409 superseded');
      } else {
        assert.deepEqual(pair(reply), [500, 'not_deleted']);
        t.diagnostic('D20.1 cancel: the fence returned empty, 500 not_deleted');
      }
      assert.equal(await graphOf(stack, u), before, 'byte-equal graph');
      assert.equal(requestRow(u.id)!.state, 'fenced');
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(outcomesOf(u, generation).length, 1);
    }, () => (run ? [run.reply] : []));
  });
});

test('D20.2: a fence between ticket and admission refuses the admission with reauthenticate', { timeout: 120000 }, () =>
  withUsers(1, 'del-d202', async ([u], stack) => {
    setAdmission(false);
    const token = await freshToken(stack, u);
    const ticket = await ticketFor(stack, await mainToken(u));
    const attempts = requestRow(u.id)!.attempts;
    let settled = false;
    let reply: Promise<Reply> | undefined;
    await withHolders([`SELECT 1 FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;`], async ([barrier]) => {
      reply = call('/request', { token, body: { ticket }, stack }).finally(() => { settled = true; });
      reply.catch(() => undefined);
      await awaitBlocked({ holderPid: barrier.pid, rpc: 'pf_deletion_admit', settled: () => settled });
      assert.equal((await fenceOf(u, stack)).error, null);
      await barrier.commit();
      assert.deepEqual(pair(await reply), [401, 'reauthenticate']);
    }, () => (reply ? [reply] : []));
    assert.deepEqual(messagesFor(u.id), [], 'no intent is sent');
    assert.equal(requestRow(u.id)!.attempts, attempts);
  }));

test('D20.3: a call parked before dispatch is refused STALE after an operator fence (409 superseded, not_committed)', { timeout: 120000 }, () =>
  withUsers(1, 'del-d203', async ([u], stack) => {
    await withParked(stack, u, async (run, park) => {
      const fence = await fenceOf(u, stack);
      assert.equal(fence.error, null);
      assert.match(String(fence.data), /^[0-9a-f-]{36}$/u);
      park.release();
      assert.deepEqual(pair(await run.reply), [409, 'superseded']);
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(messagesFor(u.id)[0].request, fence.data);
      assert.equal(park.retries(), 0);
    });
    assert.equal(await userExists(stack, u.id), true);
  }));

test('D20.3b/D20.10: after the lease expires a status call and a new generation proceed; the old call never dispatches and both resolvers send identical outcomes', { timeout: 240000 }, () =>
  withUsers(2, 'del-d203b', async ([a, b], stack) => {
    const mainA = await mainToken(a);
    await withParked(stack, a, async (run, park) => {
      expireLease(a.id);
      assert.deepEqual(pair(await call('/status', { token: mainA, stack })), [200, 'not_deleted']);
      park.release();
      assert.deepEqual(pair(await run.reply), [409, 'superseded']);
      const g1 = messagesFor(a.id)[0].request!;
      await waitFor(() => outcomesOf(a, g1).length >= 2, 'both outcomes of g1');
      const outcomes = outcomesOf(a, g1);
      assert.equal(outcomes.length, 2);
      assert.ok(outcomes.every(message => message.kind === 'not_committed'));
      assert.equal(outcomes[0].text, outcomes[1].text);
      assert.equal(outcomes[0].idempotency, outcomes[1].idempotency);
      assert.equal(park.retries(), 0);
    });
    const mainB = await mainToken(b);
    await withParked(stack, b, async (run, park) => {
      expireLease(b.id);
      assert.deepEqual(pair(await call('/status', { token: mainB, stack })), [200, 'not_deleted']);
      const ticket = await ticketFor(stack, mainB);
      assert.deepEqual(pair(await call('/request', { token: run.token, body: { ticket }, stack })), [200, 'deleted']);
      park.release();
      assert.deepEqual(pair(await run.reply), [200, 'deleted']);
      await waitFor(() => messagesFor(b.id).filter(message => message.kind === 'account_deleted').length >= 2, 'both account-deleted messages');
      const messages = messagesFor(b.id);
      const intents = messages.filter(message => message.kind === 'intent');
      assert.equal(intents.length, 2);
      const [g1, g2] = intents.map(message => message.request!);
      assert.notEqual(g1, g2);
      assert.equal(messages.filter(message => message.kind === 'committed' && message.request === g1).length, 0, 'no committed for g1');
      assert.equal(messages.filter(message => message.kind === 'committed' && message.request === g2).length, 1);
      // The status call fenced g1 and sent its not_committed; the old call (FENCE_OWN: gone) sends none.
      assert.deepEqual(outcomesOf(b, g1).map(message => message.kind), ['not_committed']);
      const deleted = messages.filter(message => message.kind === 'account_deleted');
      assert.ok(deleted.every(message => message.key.startsWith('account-deleted-')));
      for (const message of deleted) { assert.equal(message.text, deleted[0].text); assert.equal(message.idempotency, deleted[0].idempotency); assert.equal(message.key, deleted[0].key); }
      assert.equal(park.retries(), 1, "g2's intent counts as a retry of the parked one");
    });
    assert.equal(await userExists(stack, b.id), false);
  }));

test('D20.4: a ticket issued before a later fence commits is refused after it', { timeout: 120000 }, () =>
  withUsers(1, 'del-d204', async ([u], stack) => {
    setAdmission(false);
    const token = await freshToken(stack, u);
    const main = await mainToken(u);
    assert.equal((await fenceOf(u, stack)).error, null);
    const ticket = await ticketFor(stack, main);
    await withHolders([fenceSql(u)], async ([second]) => { await second.commit(); });
    assert.deepEqual(pair(await call('/request', { token, body: { ticket }, stack })), [401, 'reauthenticate']);
    assert.deepEqual(messagesFor(u.id), [], 'no intent is sent');
  }));

test('D20.5/D20.6: a consumed ticket is never admitted twice', { timeout: 240000 }, t =>
  withUsers(2, 'del-d205', async ([a, b], stack) => {
    await withParked(stack, a, async (run, park) => {
      expireLease(a.id);
      const again = () => call('/request', { token: run.token, body: { ticket: run.ticket }, stack });
      assert.deepEqual(pair(await again()), [409, 'in_progress']);
      assert.equal((await fenceOf(a, stack)).error, null);
      assert.deepEqual(pair(await again()), [401, 'reauthenticate']);
      park.release();
      assert.deepEqual(pair(await run.reply), [409, 'superseded']);
      assert.equal(requestRow(a.id)!.attempts, 1);
      assert.equal(messagesFor(a.id).filter(message => message.kind === 'intent').length, 1);
      assert.equal(park.retries(), 0);
    });

    setAdmission(false);
    const token = await freshToken(stack, b);
    const ticket = await ticketFor(stack, await mainToken(b));
    const before = requestRow(b.id);
    assert.ok(before, 'the ticket call created the request row');
    const losers = ['try_later', 'in_progress', 'reauthenticate'];
    // The call slot's try-lock lets both simultaneous calls answer try_later: nothing is admitted and no intent arrives, so a round can end refused.
    for (let round = 1; round <= 3; round += 1) {
      const park = parkAtSink(b.id);
      const calls = [0, 1].map(() => call('/request', { token, body: { ticket }, stack }));
      calls.forEach(each => each.catch(() => undefined));
      try {
        const outcome = await Promise.race([park.reached.then(() => 'parked' as const), Promise.allSettled(calls).then(() => 'refused' as const)]);
        if (outcome === 'refused') {
          const settled = await Promise.allSettled(calls);
          const codes = settled.map(each => {
            assert.equal(each.status, 'fulfilled', `a call was rejected: ${each.status === 'rejected' ? String(each.reason) : ''}`);
            const reply = (each as PromiseFulfilledResult<Reply>).value;
            assert.ok(losers.includes(reply.code ?? ''), `a call answered ${reply.status} ${reply.code}`);
            return reply.code;
          });
          assert.deepEqual(requestRow(b.id), before, 'nothing admitted: ticket kept, attempts unchanged');
          assert.equal(messagesFor(b.id).filter(message => message.kind === 'intent').length, 0);
          t.diagnostic(`round ${round}: both calls refused (${codes.join(', ')}); nothing admitted`);
          continue;
        }
        // The winner stays parked at the sink, so the account exists while the loser is answered.
        const first = await Promise.race(calls.map((each, index) => each.then(reply => ({ reply, index }))));
        assert.ok(losers.includes(first.reply.code ?? ''), `the loser answered ${first.reply.status} ${first.reply.code}`);
        assert.equal(requestRow(b.id)!.attempts, 1, 'read while the winner is parked');
        park.release();
        const winner = await calls[1 - first.index];
        assert.deepEqual(pair(winner), [200, 'deleted']);
        assert.equal(requestRow(b.id), null);
        assert.equal(messagesFor(b.id).filter(message => message.kind === 'intent').length, 1);
        assert.equal(park.retries(), 0);
        return;
      } finally {
        try { park.release(); } catch { /* already reported */ }
        sinkAnswers(b.id);
        await Promise.allSettled(calls);
      }
    }
    throw new Error('every round refused both calls (3 rounds); nothing was admitted');
  }));

test('holder diagnostics: a forced lock wait fails fast with 55P03 and names the blocker', { timeout: 60000 }, () =>
  withUsers(1, 'del-hdiag', async ([u]) => {
    await addData(u, 'u');
    await withHolders([itemOf(u)], async ([first]) => {
      const started = Date.now();
      await assert.rejects(openHolder(itemOf(u)), error => {
        assert.match((error as Error).message, /sqlstates: 55P03/u);
        assert.ok((error as Error).message.includes(first.label), 'names the blocking holder');
        assert.match((error as Error).message, /psql: connected/u);
        return true;
      });
      assert.ok(Date.now() - started < 8000, 'failed fast');
    });
  }));

test('D20.7: an operator deletion of a newer generation held open', { timeout: 240000 }, () =>
  withUsers(2, 'del-d207', async ([a, b], stack) => {
    const newer = (user: TestUser, g2: string) =>
      `UPDATE public.account_deletion_requests SET state='pending', request_id=${id(g2)} WHERE user_id=${id(user.id)}; SELECT private.delete_own_account(${id(user.id)},${id(g2)});`;
    // (a) the newer deletion commits within the budget
    await withParked(stack, a, async (run, park) => {
      const g1 = messagesFor(a.id)[0].request!;
      await withHolders([newer(a, crypto.randomUUID())], async ([holder]) => {
        park.release();
        await awaitBlocked({ holderPid: holder.pid, rpc: 'pf_deletion_fence_own', settled: run.settled });
        await holder.commit();
        assert.deepEqual(pair(await run.reply), [200, 'deleted']);
      }, () => [run.reply]);
      await waitFor(() => messagesFor(a.id).some(message => message.kind === 'account_deleted'), 'the account_deleted message');
      assert.equal(outcomesOf(a, g1).length, 0, 'no outcome for g1');
      assert.equal(park.retries(), 0);
    });
    // (b) the newer deletion is held until the reply has arrived
    await withParked(stack, b, async (run, park) => {
      const g1 = messagesFor(b.id)[0].request!;
      await withHolders([newer(b, crypto.randomUUID())], async ([holder]) => {
        park.release();
        const reply = await run.reply; // FENCE_OWN's 5 s lock timeout
        assert.deepEqual(pair(reply), [503, 'unknown']);
        await holder.rollback();
      }, () => [run.reply]);
      // A bounded absence check: the outcome (if any) is sent in the background right after the reply, so 500 ms is a fixed look-back window, not a wait for something to happen.
      await new Promise(resolve => setTimeout(resolve, 500));
      assert.equal(outcomesOf(b, g1).length, 0, 'no outcome');
      const row = requestRow(b.id)!;
      assert.deepEqual([row.state, row.request_id], ['pending', g1]);
      assert.equal(park.retries(), 0);
    });
  }));

test("D20.8a: a ticket request waits for a fence's uncommitted first row, then is issued; the fence returned no generation", { timeout: 120000 }, () =>
  withUsers(1, 'del-d208a', async ([u], stack) => {
    setAdmission(false);
    const main = await mainToken(u);
    assert.equal(requestRow(u.id), null);
    let settled = false;
    let reply: Promise<Reply> | undefined;
    await withHolders([''], async ([fence]) => {
      fence.send(fenceSql(u));
      await waitFor(() => fenceValue(fence) !== null, 'the fence result');
      assert.equal(fenceValue(fence), '', 'an empty fence result (no generation: the row is new)');
      reply = call('/ticket', { token: main, stack }).finally(() => { settled = true; });
      reply.catch(() => undefined);
      await awaitBlocked({ holderPid: fence.pid, rpc: 'pf_deletion_issue_ticket', settled: () => settled });
      await fence.commit();
      assert.deepEqual(pair(await reply), [200, 'ticket']);
    }, () => (reply ? [reply] : []));
  }));

test('D20.9: paused draining fences a pending row and every entry answers maintenance until resume', { timeout: 120000 }, () =>
  withUsers(1, 'del-d209', async ([u], stack) => {
    const token = await freshToken(stack, u);
    const main = await mainToken(u);
    sql(`INSERT INTO public.account_deletion_requests(user_id,state,request_id,started_at) VALUES(${id(u.id)},'pending',gen_random_uuid(),now());`);
    const pending = requestRow(u.id)!.request_id;
    setAdmission(true);
    const fence = await fenceOf(u, stack);
    assert.deepEqual([fence.error, fence.data], [null, pending]);
    assert.deepEqual(pair(await call('/ticket', { token: main, stack })), [503, 'maintenance']);
    assert.deepEqual(pair(await call('/request', { token, body: { ticket: crypto.randomUUID() }, stack })), [503, 'maintenance']);
    const claim = await stack.admin.rpc('pf_deletion_call_claim', { p_user: u.id });
    assert.equal(claim.error, null);
    assert.equal(claim.data[0].kind, 'acquired');
    const callId = claim.data[0].call_id as string;
    try {
      const refused = await stack.admin.rpc('pf_delete_own_account', { p_user: u.id, p_request: fence.data, p_call: callId });
      assert.equal(refused.error?.message, 'PF_DELETION_PAUSED');
    } finally {
      const released = await stack.admin.rpc('pf_deletion_call_release', { p_user: u.id, p_call: callId });
      assert.deepEqual([released.error, released.data], [null, 'released']);
    }
    setAdmission(false);
    assert.deepEqual(pair(await call('/ticket', { token: main, stack })), [200, 'ticket']);
  }));

// ---------------------------------------------------------------- D21 and D22: eligibility at commit, and the pause barrier
const moveUnchanged = async (stack: Stack, v: TestUser, vBefore: string, u: TestUser) => {
  const vAfter = parse(await graphOf(stack, v));
  const vWas = parse(vBefore);
  assert.deepEqual([vAfter.profile, vAfter.households, vAfter.items, vAfter.shopping], [vWas.profile, vWas.households, vWas.items, vWas.shopping]);
  assert.equal(sql(`SELECT household_id FROM public.pantry_household_members WHERE user_id=${id(v.id)};`), u.household, "V's membership row now names H");
};

test('D21: a delayed dispatch meets an eligibility change at commit (same generation): 409 with the code, not_committed, the other user intact', { timeout: 240000 }, async () => {
  await withUsers(2, 'del-d21a', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    const [uBefore, vBefore] = [await graphOf(stack, u), await graphOf(stack, v)];
    try {
      await withParked(stack, u, async (run, park) => {
        // Inside the park only the holder open and the timer run (the 4000 ms bound leaves no room for more).
        const arrived = messagesFor(u.id)[0].at;
        await withHolders([memberMove(v, u.household)], async ([holder]) => {
          await new Promise(resolve => setTimeout(resolve, Math.max(0, arrived + 3000 - Date.now())));
          park.release();
          await blockedDelete(holder, run);
          await holder.commit();
          assert.deepEqual(pair(await run.reply), [409, 'extra_members']);
        }, () => [run.reply]);
        assert.equal(park.retries(), 0);
      });
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(requestRow(u.id)!.state, 'fenced');
      assert.equal(await graphOf(stack, u), uBefore, 'nothing of the user is deleted');
      await moveUnchanged(stack, v, vBefore, u);
    } finally {
      sql(memberMove(v, v.household));
    }
  });
  await withUsers(2, 'del-d21b', async ([u, v], stack) => {
    await addData(u, 'u'); await addData(v, 'v');
    try {
      await withParked(stack, u, async (run, park) => {
        sql(memberMove(v, u.household)); // committed while the intent is parked
        park.release();
        assert.deepEqual(pair(await run.reply), [409, 'extra_members'], 'pre-dispatch: the change committed before the dispatch is refused with the same code');
        assert.equal(park.retries(), 0);
      });
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(requestRow(u.id)!.state, 'fenced');
    } finally {
      sql(memberMove(v, v.household));
    }
  });
});

test('D21 private core: a pending generation of any age is re-checked at commit', { timeout: 120000 }, () =>
  withUsers(2, 'del-d21core', async ([u, v], stack) => {
    await addData(u, 'u');
    const before = await graphOf(stack, u);
    setAdmission(false); // with admission paused the core raises PAUSED before the eligibility check
    sql(`INSERT INTO public.account_deletion_requests(user_id,state,request_id,started_at) VALUES(${id(u.id)},'pending',gen_random_uuid(),clock_timestamp() - interval '2 days');`);
    const g = requestRow(u.id)!.request_id;
    try {
      await withHolders([memberMove(v, u.household), ['', { verbosity: 'verbose' }]], async ([graph, core]) => {
        core.send(`SELECT private.delete_own_account(${id(u.id)},${id(g)});`);
        await awaitHolderBlocked(graph.pid, core);
        await graph.commit();
        await assert.rejects(core.commit());
        assert.deepEqual(core.sqlstates(), ['P0001']);
        assert.match(core.errors(), /PF_DELETION_INELIGIBLE/u);
      });
      assert.equal(await graphOf(stack, u), before, 'nothing is deleted');
      assert.equal(await userExists(stack, u.id), true);
      const row = requestRow(u.id)!;
      assert.deepEqual([row.state, row.request_id], ['pending', g]);
    } finally {
      sql(memberMove(v, v.household));
    }
  }));

const PAUSE = 'UPDATE public.account_deletion_admission SET paused=true WHERE id=1;';

test('D22a: a pause waits for an admission parked after its barrier read; the admitted generation then fails PAUSED and is fenced', { timeout: 120000 }, () =>
  withUsers(1, 'del-d22a', async ([u], stack) => {
    await addData(u, 'u');
    const { token, ticket } = await prepareDelete(stack, u);
    const before = await graphOf(stack, u);
    const park = parkAtSink(u.id);
    let settled = false;
    let reply: Promise<Reply> | undefined;
    try {
      await withHolders([`SELECT 1 FROM public.account_deletion_requests WHERE user_id=${id(u.id)} FOR UPDATE;`, ''], async ([row, pause]) => {
        reply = call('/request', { token, body: { ticket }, stack }).finally(() => { settled = true; });
        reply.catch(() => undefined);
        const admitPid = await awaitBlocked({ holderPid: row.pid, rpc: 'pf_deletion_admit', settled: () => settled });
        pause.send(PAUSE);
        await awaitHolderBlocked(admitPid, pause);
        await row.commit();
        const early = reply.then(answer => { throw new Error(`the call answered before the intent was held: ${answer.status} ${answer.code}`); });
        early.catch(() => undefined);
        await Promise.race([park.reached, early]);
        await pause.commit();
        park.release();
        assert.deepEqual(pair(await reply), [503, 'maintenance']);
      }, () => (reply ? [reply] : []));
      assert.equal(await userExists(stack, u.id), true);
      assert.equal(await graphOf(stack, u), before, 'byte-equal graph');
      assert.equal(requestRow(u.id)!.state, 'fenced');
      await expectKinds(u, ['intent', 'not_committed']);
      assert.equal(park.retries(), 0);
    } finally {
      try { park.release(); } catch { /* already reported */ }
      sinkAnswers(u.id);
      if (reply) await Promise.allSettled([reply]);
    }
  }));

test('D22b: an admission that reaches the barrier behind an uncommitted pause answers maintenance and changes nothing', { timeout: 120000 }, () =>
  withUsers(1, 'del-d22b', async ([u], stack) => {
    setAdmission(false);
    const token = await freshToken(stack, u);
    const ticket = await ticketFor(stack, await mainToken(u));
    const before = requestRow(u.id);
    let settled = false;
    let reply: Promise<Reply> | undefined;
    await withHolders([PAUSE], async ([pause]) => {
      reply = call('/request', { token, body: { ticket }, stack }).finally(() => { settled = true; });
      reply.catch(() => undefined);
      await awaitBlocked({ holderPid: pause.pid, rpc: 'pf_deletion_admit', settled: () => settled });
      await pause.commit();
      assert.deepEqual(pair(await reply), [503, 'maintenance']);
    }, () => (reply ? [reply] : []));
    assert.deepEqual(requestRow(u.id), before, 'ticket kept, attempts unchanged');
    assert.deepEqual(messagesFor(u.id), [], 'no message is sent');
  }));

test('D22c: a pause waits for a delete in flight; the delete commits first and later calls answer maintenance', { timeout: 120000 }, () =>
  withUsers(3, 'del-d22c', async ([u, second, third], stack) => {
    await addData(u, 'u'); // without a row, itemOf locks nothing and the delete never parks
    const mainSecond = await mainToken(second);
    sql(`INSERT INTO public.account_deletion_requests(user_id,state,request_id,started_at) VALUES(${id(third.id)},'pending',gen_random_uuid(),now());`);
    const pendingThird = requestRow(third.id)!.request_id;
    await lateWrite(stack, u, PAUSE, async (pause, reply) => {
      assert.deepEqual(pair(reply), [200, 'deleted']);
      assert.equal(sql('SELECT paused FROM public.account_deletion_admission WHERE id=1;'), 'f', 'the reply arrived before the pause is committed');
      await pause.commit();
    });
    assert.deepEqual(pair(await call('/ticket', { token: mainSecond, stack })), [503, 'maintenance']);
    const fence = await fenceOf(third, stack);
    assert.deepEqual([fence.error, fence.data], [null, pendingThird]);
    assert.equal(await userExists(stack, u.id), false);
  }));

test('D19b: five requests whose intent the ledger refuses use up the daily limit; the sixth is 429 rate_limited and the account is intact', { timeout: 120000 }, () =>
  withUsers(1, 'del-d19b', async ([u], stack) => {
    await addData(u, 'u');
    setAdmission(false);
    const token = await freshToken(stack, u); // one fresh window (300 s) covers all six rounds
    const main = await mainToken(u);
    const before = await graphOf(stack, u);
    sinkAnswers(u.id, () => 400); // not transient: one intent per round (a 5xx would trigger transport retries)
    try {
      const replies: Array<[number, string | undefined]> = [];
      for (let round = 1; round <= 6; round++) {
        const ticket = await ticketFor(stack, main);
        replies.push(pair(await call('/request', { token, body: { ticket }, stack })) as [number, string | undefined]);
      }
      assert.deepEqual(replies, [...Array(5).fill([503, 'try_later']), [429, 'rate_limited']]);
      assert.equal(requestRow(u.id)!.attempts, 5);
      assert.equal(await userExists(stack, u.id), true);
      assert.equal(await graphOf(stack, u), before, 'the graph is unchanged');
      await waitFor(() => messagesFor(u.id).length >= 10, 'the intent and outcome messages of five refused requests');
      const kinds = messagesFor(u.id).map(message => message.kind);
      assert.equal(kinds.filter(kind => kind === 'intent').length, 5);
      assert.equal(kinds.filter(kind => kind === 'committed').length, 0);
    } finally {
      sinkAnswers(u.id);
    }
  }));
