import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  changedPassword, localStack, localUrl, password, removeUserByEmail, runThenCleanup, withTestUsers, type TestUser,
} from './local-stack';
import { installation, requestedRecoveryCode } from './recovery-harness';

// KAN-65 (authorization review, package J): two households, A (actor) and B (bystander), through the real local API:
// PostgREST over HTTP and the real Auth server. Every denial is paired with a positive control on the same path (the same token
// or session does the allowed thing), and B's whole state is snapshotted with the admin client and compared byte-equal after.
// The Edge Function cases (a real deletion beside B) live in deletion-edge.integration.ts, where the function is served.
// Tokens, codes and links are never printed or put into assertion messages.
type Stack = ReturnType<typeof localStack>;

const sessionToken = async (user: TestUser) => {
  const session = await user.client.auth.getSession();
  assert.equal(session.error, null);
  assert.ok(session.data.session, 'the user is signed in');
  return session.data.session.access_token;
};

type Reply = { status: number; body: unknown };
// Raw HTTP: the status and the PostgREST body are the observable. `token: null` is the anon role (apikey only).
async function api(stack: Stack, method: string, path: string, options: { token: string | null; body?: unknown; prefer?: string }): Promise<Reply> {
  const headers: Record<string, string> = { apikey: stack.key, 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.prefer) headers.Prefer = options.prefer;
  const response = await fetch(`${localUrl}/rest/v1/${path}`, {
    method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(20000),
  });
  const text = await response.text();
  let body: unknown = text;
  try { body = text === '' ? null : JSON.parse(text); } catch { /* keep the raw text */ }
  return { status: response.status, body };
}
const codeOf = (reply: Reply) => (reply.body as { code?: string } | null)?.code;

// Everything of one household the account owns or sees, read with the admin client (B itself cannot see every table).
async function snapshot(stack: Stack, user: TestUser) {
  const read = async (table: string, column: string, value: string) => {
    const result = await stack.admin.from(table).select('*').eq(column, value).order('id', { ascending: true });
    assert.equal(result.error, null, `${table} readable by the admin client`);
    return result.data;
  };
  const members = await stack.admin.from('pantry_household_members').select('*').eq('user_id', user.id);
  assert.equal(members.error, null);
  const account = await stack.admin.auth.admin.getUserById(user.id);
  assert.equal(account.error, null);
  return {
    profile: await read('profiles', 'id', user.id),
    household: await read('pantry_households', 'id', user.household),
    members: members.data,
    pantry: await read('pantry_items', 'household_id', user.household),
    shopping: await read('pantry_shopping_items', 'household_id', user.household),
    account: { id: account.data.user?.id, email: account.data.user?.email, metadata: account.data.user?.user_metadata },
  };
}

async function seedHousehold(user: TestUser, label: string) {
  const pantry = await user.client.from('pantry_items').insert({ household_id: user.household, created_by: user.id, name: `${label} pantry` }).select().single();
  assert.equal(pantry.error, null);
  const shopping = await user.client.from('pantry_shopping_items').insert({ household_id: user.household, created_by: user.id, name: `${label} shopping` }).select().single();
  assert.equal(shopping.error, null);
  return { pantry: pantry.data!.id as string, shopping: shopping.data!.id as string };
}

const requestRowsOf = async (stack: Stack, user: TestUser) => {
  const rows = await stack.admin.from('account_deletion_requests').select('user_id').eq('user_id', user.id);
  assert.equal(rows.error, null);
  return rows.data;
};
const admissionPaused = async (stack: Stack) => {
  const row = await stack.admin.from('account_deletion_admission').select('paused').eq('id', 1).single();
  assert.equal(row.error, null);
  return row.data!.paused as boolean;
};

// ---------------------------------------------------------------- L1: the deletion API is refused over HTTP
// PostgREST answers a permission failure (SQLSTATE 42501) with 401 for the anon role and 403 for an authenticated one; the
// status is asserted per role so a change is noticed.
const refusedStatus = { anon: 401, authenticated: 403 } as const;

test('L1: every deletion RPC and table is refused to anon and to another household\'s token over HTTP, and B is unchanged', { timeout: 90000 }, () =>
  withTestUsers(2, 'life-del', async ([a, b], stack) => {
    await seedHousehold(b, 'B');
    const before = await snapshot(stack, b);
    const pausedBefore = await admissionPaused(stack);
    assert.equal(pausedBefore, true, 'the harness keeps deletion admission paused outside the Edge tests');
    const aToken = await sessionToken(a);
    const call = randomUUID();
    // Plausible arguments: the parameter names match the wrappers, so only the privilege can refuse the call.
    const rpcs: [string, Record<string, unknown>][] = [
      ['pf_deletion_call_claim', { p_user: b.id }],
      ['pf_deletion_call_release', { p_user: b.id, p_call: call }],
      ['pf_deletion_issue_ticket', { p_user: b.id, p_call: call }],
      ['pf_deletion_admit', { p_user: b.id, p_ticket: randomUUID(), p_call: call }],
      ['pf_delete_own_account', { p_user: b.id, p_request: randomUUID(), p_call: call }],
      ['pf_deletion_fence', { p_user: b.id, p_call: call }],
      ['pf_deletion_fence_own', { p_user: b.id, p_request: randomUUID() }],
      ['pf_deletion_operator_fence', { p_user: b.id }],
      ['pf_deletion_eligibility', { p_user: b.id, p_call: call }],
    ];
    const tableCalls: [string, string, string, unknown?][] = [];
    for (const table of ['account_deletion_requests', 'account_deletion_admission']) {
      tableCalls.push(['GET', `${table}?select=*`, table]);
      tableCalls.push(['POST', table, table, table === 'account_deletion_admission' ? { id: 2, paused: false } : { user_id: b.id, state: 'pending', request_id: randomUUID() }]);
      tableCalls.push(['PATCH', `${table}?${table === 'account_deletion_admission' ? 'id=eq.1' : `user_id=eq.${b.id}`}`, table, table === 'account_deletion_admission' ? { paused: false } : { state: 'pending' }]);
      tableCalls.push(['DELETE', `${table}?${table === 'account_deletion_admission' ? 'id=eq.1' : `user_id=eq.${b.id}`}`, table]);
    }
    for (const [role, token] of [['anon', null], ['authenticated', aToken]] as const) {
      for (const [name, body] of rpcs) {
        const reply = await api(stack, 'POST', `rpc/${name}`, { token, body });
        assert.equal(reply.status, refusedStatus[role], `${role} rpc/${name} answered ${reply.status}`);
        assert.equal(codeOf(reply), '42501', `${role} rpc/${name} is a permission refusal, not a missing function`);
      }
      for (const [method, path, table, body] of tableCalls) {
        const reply = await api(stack, method, path, { token, body });
        assert.equal(reply.status, refusedStatus[role], `${role} ${method} ${table} answered ${reply.status}`);
        assert.equal(codeOf(reply), '42501', `${role} ${method} ${table} is a permission refusal`);
      }
    }
    // Positive control: the same harness and the same token do succeed on the one allowed RPC, so the refusals above are not a broken request.
    const allowed = await api(stack, 'POST', 'rpc/pantry_trim_item_name', { token: aToken, body: { value: '  milk  ' } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body, 'milk');
    // The allowed RPC is not allowed to anon, which keeps the control honest: anon's refusals come from the privilege, not from the request shape.
    const anonTrim = await api(stack, 'POST', 'rpc/pantry_trim_item_name', { token: null, body: { value: '  milk  ' } });
    assert.equal(anonTrim.status, refusedStatus.anon);
    assert.equal(codeOf(anonTrim), '42501');

    assert.deepEqual(await snapshot(stack, b), before, 'B is unchanged byte for byte');
    assert.deepEqual(await requestRowsOf(stack, b), [], 'B has no deletion request row');
    assert.deepEqual(await requestRowsOf(stack, a), [], 'A has none either: nothing created a row');
    assert.equal(await admissionPaused(stack), true, 'admission is still paused');
  }));

// ---------------------------------------------------------------- L2: preference isolation
test('L2: A cannot change B\'s language over HTTP; A\'s own language persists; is_premium is not settable', { timeout: 60000 }, () =>
  withTestUsers(2, 'life-pref', async ([a, b], stack) => {
    const bSet = await b.client.from('profiles').update({ language: 'en' }).eq('id', b.id).select('language');
    assert.deepEqual(bSet.data, [{ language: 'en' }], 'B starts on en, so a change to de would be visible');
    const before = await snapshot(stack, b);
    const aToken = await sessionToken(a);

    const foreign = await api(stack, 'PATCH', `profiles?id=eq.${b.id}`, { token: aToken, body: { language: 'de' }, prefer: 'return=representation' });
    assert.equal(foreign.status, 200, 'RLS filters the rows; the request itself is valid');
    assert.deepEqual(foreign.body, [], 'no row of B came back, so none was updated');
    assert.deepEqual(await snapshot(stack, b), before, 'B is unchanged byte for byte');
    assert.equal(before.profile![0].language, 'en');

    // Positive control on the same path, same token: A's own row takes the same change.
    const own = await api(stack, 'PATCH', `profiles?id=eq.${a.id}`, { token: aToken, body: { language: 'de' }, prefer: 'return=representation' });
    assert.equal(own.status, 200);
    assert.deepEqual((own.body as { language: string }[]).map(row => row.language), ['de']);
    const aProfile = await stack.admin.from('profiles').select('language').eq('id', a.id).single();
    assert.equal(aProfile.data?.language, 'de', 'A\'s own change persisted');

    // is_premium is outside the column grant: refused with a permission error, and the flag stays false.
    const premium = await api(stack, 'PATCH', `profiles?id=eq.${a.id}`, { token: aToken, body: { is_premium: true }, prefer: 'return=representation' });
    assert.equal(premium.status, refusedStatus.authenticated);
    assert.equal(codeOf(premium), '42501');
    const flags = await stack.admin.from('profiles').select('id,is_premium').in('id', [a.id, b.id]);
    assert.equal(flags.error, null);
    assert.equal(flags.data!.length, 2);
    assert.deepEqual(flags.data!.map(row => row.is_premium), [false, false], 'no is_premium flag changed');
    assert.deepEqual(await snapshot(stack, b), before, 'B is still unchanged');
  }));

// ---------------------------------------------------------------- L3: sign-up metadata
test('L3: a real sign-up cannot set is_premium through its metadata; the name comes from it', { timeout: 60000 }, async () => {
  const stack = localStack();
  const email = `pf.test.life-signup.${randomUUID().slice(0, 8)}@example.com`;
  let id: string | undefined;
  await runThenCleanup(async () => {
    // Local config requires email confirmation, so there is no session; the account and its profile exist at sign-up (as in email-confirmation).
    const signup = await stack.client().auth.signUp({ email, password, options: { data: { name: 'x', is_premium: true } } });
    assert.equal(signup.error, null);
    id = signup.data.user?.id;
    assert.ok(id, 'the sign-up created an account');
    assert.equal((signup.data.user!.user_metadata as { is_premium?: unknown }).is_premium, true, 'the metadata did carry the flag, so the test exercises the path');
    const profile = await stack.admin.from('profiles').select('name,is_premium').eq('id', id).single();
    assert.equal(profile.error, null);
    assert.deepEqual(profile.data, { name: 'x', is_premium: false });
  }, () => removeUserByEmail(stack.admin, email, id));
});

// ---------------------------------------------------------------- L4 / L5: sessions produced by credential flows
type SessionClient = { from: TestUser['client']['from'] };

// Same checks for every session under test: it reads and changes A's own household (control), and nothing of B's.
async function assertConfinedToA(session: SessionClient, a: TestUser, b: TestUser, aRows: { pantry: string }, bRows: { pantry: string; shopping: string }, stack: Stack, before: Awaited<ReturnType<typeof snapshot>>) {
  // Control: the session works and sees A's own rows.
  const ownProfile = await session.from('profiles').select('id').eq('id', a.id);
  assert.deepEqual(ownProfile.data, [{ id: a.id }], 'the session reads A\'s own profile');
  const ownHousehold = await session.from('pantry_households').select('id').eq('id', a.household);
  assert.deepEqual(ownHousehold.data, [{ id: a.household }], 'the session reads A\'s household');
  const ownMembers = await session.from('pantry_household_members').select('user_id').eq('household_id', a.household);
  assert.deepEqual(ownMembers.data, [{ user_id: a.id }]);
  const ownPantry = await session.from('pantry_items').select('id').eq('household_id', a.household);
  assert.deepEqual(ownPantry.data, [{ id: aRows.pantry }], 'the session reads A\'s pantry row');
  const ownShopping = await session.from('pantry_shopping_items').select('id').eq('household_id', a.household);
  assert.equal(ownShopping.data?.length, 1, 'the session reads A\'s shopping row');

  // Denials: B's rows are not visible, and the writes match nothing.
  const reads = [
    await session.from('profiles').select('id').eq('id', b.id),
    await session.from('pantry_households').select('id').eq('id', b.household),
    await session.from('pantry_household_members').select('user_id').eq('household_id', b.household),
    await session.from('pantry_items').select('id').eq('household_id', b.household),
    await session.from('pantry_shopping_items').select('id').eq('household_id', b.household),
  ];
  for (const read of reads) { assert.equal(read.error, null); assert.deepEqual(read.data, [], 'B\'s rows are invisible to the session'); }
  const patch = await session.from('pantry_items').update({ status: 'out' }).eq('id', bRows.pantry).select();
  assert.equal(patch.error, null);
  assert.deepEqual(patch.data, [], 'the update matched no row of B');
  const patchShopping = await session.from('pantry_shopping_items').update({ is_checked: true }).eq('id', bRows.shopping).select();
  assert.deepEqual(patchShopping.data, []);
  const remove = await session.from('pantry_items').delete().eq('id', bRows.pantry).select();
  assert.equal(remove.error, null);
  assert.deepEqual(remove.data, [], 'the delete matched no row of B');
  const profile = await session.from('profiles').update({ language: 'de' }).eq('id', b.id).select();
  assert.deepEqual(profile.data, [], 'B\'s profile matched no update');
  assert.deepEqual(await snapshot(stack, b), before, 'B is unchanged byte for byte');

  // Control on the same write path: A's own row takes the update.
  const own = await session.from('pantry_items').update({ status: 'out' }).eq('id', aRows.pantry).select('status');
  assert.deepEqual(own.data, [{ status: 'out' }], 'the same session changes A\'s own row');
}

test('L4: the recovery session (after the code exchange) reads and changes only A\'s data', { timeout: 120000 }, () =>
  withTestUsers(2, 'life-recovery', async ([a, b], stack) => {
    const aRows = await seedHousehold(a, 'A');
    const bRows = await seedHousehold(b, 'B');
    const before = await snapshot(stack, b);
    // A real recovery: reset mail on the local inbox, the link, the code exchange. The exchanged session is a recovery session.
    const own = installation(stack.key);
    const code = await requestedRecoveryCode(own, a.email);
    assert.equal(await own.app.exchangeRecoveryLink({ code }), 'recovery');
    const session = await own.client.auth.getSession();
    assert.equal(session.data.session?.user.id, a.id, 'the recovery session belongs to A');
    await assertConfinedToA(own.client, a, b, aRows, bRows, stack, before);
  }));

test('L5: the new session after A changed its password reads and changes only A\'s data', { timeout: 90000 }, () =>
  withTestUsers(2, 'life-change', async ([a, b], stack) => {
    const aRows = await seedHousehold(a, 'A');
    const bRows = await seedHousehold(b, 'B');
    const before = await snapshot(stack, b);
    const changed = await a.client.auth.updateUser({ password: changedPassword, current_password: password });
    assert.equal(changed.error, null, 'the password change was accepted');
    assert.ok((await stack.client().auth.signInWithPassword({ email: a.email, password })).error, 'the old password no longer signs in');
    const fresh = stack.client();
    const login = await fresh.auth.signInWithPassword({ email: a.email, password: changedPassword });
    assert.equal(login.error, null, 'the new password signs in');
    assert.equal(login.data.session?.user.id, a.id);
    await assertConfinedToA(fresh, a, b, aRows, bRows, stack, before);
  }));
