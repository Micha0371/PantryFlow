import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { dockerExecutable } from '../../scripts/executables.cjs';
import { issuer, sinkPort } from '../../scripts/run-edge-local.cjs';
import { recordOf } from '../../scripts/e2e-ledger-sink.cjs';
import { localStack, localUrl, password, createTestUsers, removeTestUsersDeletionAware, runThenCleanup, type TestUser } from './local-stack';
import { runLocalSql } from './deletion-teardown';

// KAN-58 / D01-D27: the real gateway, Edge runtime, function, Auth and PostgREST. The run script
// (scripts/run-edge-local.cjs, started by run-local-db.cjs) serves the function and re-pauses admission
// at the end. Tests here open admission only for the cases that need it. Fixture users are removed
// by exact id through the deletion-aware teardown, never by pattern.

type Stack = ReturnType<typeof localStack>;
type Sent = {
  at: number; key: string; kind: string; user: string; request?: string; text: string;
  idempotency?: string; authorization?: string; to: unknown; from: unknown; existedAtArrival: boolean | null;
};
type Reply = { status: number; code: string | undefined; body: Record<string, unknown>; ms: number; headers: Headers };

// ---------------------------------------------------------------- ledger sink (a Resend look-alike)
const sent: Sent[] = [];
// Per-user behaviour: await something, then answer with a status. Keyed by user id, so tests stay independent.
const sinkBehaviour = new Map<string, (message: Sent) => Promise<number> | number>();
// Entries are keyed by the test's own fresh user id, so no test can see another's behaviour. Without a function the entry is removed.
function sinkAnswers(user: string, behaviour?: (message: Sent) => Promise<number> | number) {
  // independence-ok: entries are keyed by each test's own fresh user id and removed by that test; no test reads another's
  if (behaviour) sinkBehaviour.set(user, behaviour); else sinkBehaviour.delete(user);
}
let sinkAdmin: Stack['admin'] | undefined;
let sink: http.Server | undefined;

async function onLedgerRequest(request: http.IncomingMessage, response: http.ServerResponse) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  try {
    const raw = Buffer.concat(chunks).toString('utf8');
    const envelope = JSON.parse(raw) as { from: unknown; to: unknown; subject: string; text: string };
    // The e2e runner's sink (scripts/e2e-ledger-sink.cjs) reads the same message through recordOf; sharing it keeps the two from drifting.
    const payload = recordOf(raw);
    if (!payload) throw new Error('not a ledger message');
    // Whether the account still existed when the message arrived: proves intent precedes dispatch.
    let existed: boolean | null = null;
    if (sinkAdmin) {
      const lookup = await sinkAdmin.auth.admin.getUserById(payload.user);
      existed = lookup.error === null && lookup.data.user !== null;
    }
    const message: Sent = {
      at: Date.now(), key: payload.key, kind: payload.kind, user: payload.user, request: payload.request ?? undefined, text: envelope.text,
      idempotency: request.headers['idempotency-key'] as string | undefined, authorization: request.headers.authorization,
      to: envelope.to, from: envelope.from, existedAtArrival: existed,
    };
    sent.push(message);
    const status = await (sinkBehaviour.get(payload.user)?.(message) ?? 200);
    response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'local-sink' }));
  } catch {
    response.writeHead(400).end('{}');
  }
}

before(async () => {
  sinkAdmin = localStack().admin;
  sink = http.createServer((request, response) => { void onLedgerRequest(request, response); });
  await new Promise<void>((resolve, reject) => {
    sink!.once('error', reject);
    // Not loopback: the edge container reaches the host through the Docker gateway address, not 127.0.0.1.
    sink!.listen(sinkPort, '0.0.0.0', resolve);
  });
});
after(async () => {
  await new Promise<void>(resolve => { if (sink) { sink.closeAllConnections(); sink.close(() => resolve()); } else resolve(); });
  setAdmission(true); // the run script also re-pauses; belt and braces
});

// ---------------------------------------------------------------- helpers
const sql = (text: string) => runLocalSql(text);
const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const id = (value: string) => { assert.match(value, uuidShape); return `'${value}'::uuid`; };
function setAdmission(paused: boolean) { sql(`UPDATE public.account_deletion_admission SET paused=${paused} WHERE id=1;`); }
const requestRow = (user: string) => JSON.parse(sql(`SELECT coalesce((SELECT row_to_json(r) FROM public.account_deletion_requests r WHERE user_id=${id(user)}),'null'::json);`)) as
  null | { state: string; request_id: string; ticket: string | null; attempts: number };
const userExists = async (stack: Stack, user: string) => (await stack.admin.auth.admin.getUserById(user)).data.user !== null;
const messagesFor = (user: string) => sent.filter(message => message.user === user);
async function waitFor(predicate: () => boolean, what: string, ms = 15000) {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await delay(50);
  }
}

async function call(route: string, options: { token?: string | null; authorization?: string; apikey?: string | null; body?: unknown; stack: Stack }): Promise<Reply> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.apikey !== null) headers.apikey = options.apikey ?? options.stack.key;
  if (options.authorization !== undefined) headers.Authorization = options.authorization;
  else if (options.token) headers.Authorization = `Bearer ${options.token}`;
  const started = Date.now();
  const response = await fetch(`${localUrl}/functions/v1/delete-account${route}`, {
    method: 'POST', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: AbortSignal.timeout(60000),
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text) as Record<string, unknown>; } catch { /* a non-JSON gateway answer */ }
  return { status: response.status, code: typeof body.code === 'string' ? body.code : undefined, body, ms: Date.now() - started, headers: response.headers };
}

const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as Record<string, unknown>;
// A new password sign-in: a session whose amr entry is as fresh as it gets.
async function freshToken(stack: Stack, user: TestUser) {
  const login = await stack.client().auth.signInWithPassword({ email: user.email, password });
  assert.equal(login.error, null);
  return login.data.session!.access_token;
}
const mainToken = async (user: TestUser) => (await user.client.auth.getSession()).data.session!.access_token;

async function withUsers(count: number, label: string, run: (users: TestUser[], stack: Stack) => Promise<void>) {
  const stack = localStack();
  const users = await createTestUsers(stack, count, label);
  // Tests that open admission always leave it paused, also when they fail midway.
  try { await runThenCleanup(() => run(users, stack), () => removeTestUsersDeletionAware(stack.admin, users)); } finally { setAdmission(true); }
}

// Everything about one user that the deletion contract says stays or goes (spec section 6), read with the admin client.
async function graphOf(stack: Stack, user: TestUser) {
  const rows = async (table: string, column: string, value: string) => (await stack.admin.from(table).select('*').eq(column, value).order('id', { ascending: true })).data;
  return JSON.stringify({
    profile: (await stack.admin.from('profiles').select('*').eq('id', user.id)).data,
    households: await rows('pantry_households', 'owner_id', user.id),
    members: (await stack.admin.from('pantry_household_members').select('*').eq('user_id', user.id)).data,
    items: await rows('pantry_items', 'household_id', user.household),
    shopping: await rows('pantry_shopping_items', 'household_id', user.household),
  });
}
async function addData(user: TestUser, label: string) {
  const item = await user.client.from('pantry_items').insert({ household_id: user.household, created_by: user.id, name: `${label} milk` }).select().single();
  assert.equal(item.error, null);
  const shop = await user.client.from('pantry_shopping_items').insert({ household_id: user.household, created_by: user.id, name: `${label} bread` }).select().single();
  assert.equal(shop.error, null);
}

// G1: a second household owned by the user makes the graph ineligible. Restored by the returned function.
async function breakGraph(stack: Stack, user: TestUser) {
  const extra = await stack.admin.from('pantry_households').insert({ owner_id: user.id }).select('id').single();
  assert.equal(extra.error, null);
  const extraId = extra.data!.id as string;
  return async () => {
    const removed = await stack.admin.from('pantry_households').delete().eq('id', extraId);
    assert.equal(removed.error, null);
  };
}

const ticketFor = async (stack: Stack, token: string) => {
  const reply = await call('/ticket', { token, stack });
  assert.equal(reply.status, 200, `ticket answered ${reply.status} ${reply.code}`);
  assert.equal(reply.code, 'ticket');
  assert.match(String(reply.body.ticket), uuidShape);
  return String(reply.body.ticket);
};

// ---------------------------------------------------------------- tests
test('D18 shapes: real local tokens carry the claims auth.ts requires (iss, aud, role, is_anonymous false, session_id, ES256)', { timeout: 60000 }, () =>
  withUsers(1, 'del-claims', async ([user]) => {
    const token = await mainToken(user);
    const claims = claimsOf(token);
    assert.equal(JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8')).alg, 'ES256');
    assert.equal(claims.iss, issuer, 'the function is configured with the iss local Auth really writes');
    assert.equal(claims.aud, 'authenticated');
    assert.equal(claims.role, 'authenticated');
    assert.equal(claims.is_anonymous, false);
    assert.match(String(claims.session_id), uuidShape);
    assert.ok(Array.isArray(claims.amr) && (claims.amr as { method: string }[]).some(entry => entry.method === 'password'));
  }));

test('D01: missing, malformed and forged Authorization never reach a deletion; nothing is created', { timeout: 90000 }, () =>
  withUsers(1, 'del-d01', async ([user], stack) => {
    const token = await mainToken(user);
    const [head, body, signature] = token.split('.');
    const middle = Math.floor(signature.length / 2);
    const tampered = `${head}.${body}.${signature.slice(0, middle)}${signature[middle] === 'A' ? 'B' : 'A'}${signature.slice(middle + 1)}`;
    const cases: [string, { authorization?: string; apikey?: string | null }][] = [
      ['no header, no apikey', { apikey: null }],
      ['apikey only', {}],
      ['bare JWT without scheme', { authorization: token }],
      ['Basic scheme', { authorization: `Basic ${token}` }],
      ['Token scheme', { authorization: `Token ${token}` }],
      ['empty Bearer', { authorization: 'Bearer ' }],
      ['Bearer without value', { authorization: 'Bearer' }],
      ['two tokens', { authorization: `Bearer ${token} ${token}` }],
      ['extra part', { authorization: `Bearer ${token}.extra` }],
      ['anon key as bearer', { authorization: `Bearer ${stack.key}` }],
      ['tampered signature', { authorization: `Bearer ${tampered}` }],
    ];
    const layers: string[] = [];
    for (const route of ['/ticket', '/status', '/request']) {
      for (const [name, options] of cases) {
        const reply = await call(route, { ...options, stack, body: route === '/request' ? { ticket: '11111111-1111-4111-8111-111111111111' } : undefined });
        assert.equal(reply.status, 401, `${route} ${name} answered ${reply.status}`);
        if (route === '/ticket') layers.push(`${name}=${reply.code ?? '?'}`);
      }
    }
    console.log(`D01 answering layer (code) per case: ${layers.join('; ')}`);
    assert.equal(requestRow(user.id), null, 'no request row came from a refused call');
    assert.ok(await userExists(stack, user.id));
  }));

test('D02/D18: a password session is fresh; recovery and magic-link sessions are 401 not_fresh; a body flag is 400', { timeout: 90000 }, () =>
  withUsers(1, 'del-d18', async ([user], stack) => {
    setAdmission(true);
    // Paused admission answers 503 only AFTER auth and freshness passed, and creates nothing.
    const fresh = await freshToken(stack, user);
    const passed = await call('/request', { token: fresh, body: { ticket: '22222222-2222-4222-8222-222222222222' }, stack });
    assert.deepEqual([passed.status, passed.code], [503, 'maintenance']);
    const flag = await call('/request', { token: fresh, body: { ticket: '22222222-2222-4222-8222-222222222222', fresh: true }, stack });
    assert.deepEqual([flag.status, flag.code], [400, 'unexpected_field']);
    const amrMethods: string[][] = [];
    for (const type of ['recovery', 'magiclink'] as const) {
      const link = await stack.admin.auth.admin.generateLink({ type, email: user.email });
      assert.equal(link.error, null);
      const client = stack.client();
      const verified = await client.auth.verifyOtp({ token_hash: link.data.properties!.hashed_token, type });
      assert.equal(verified.error, null, `${type} session`);
      const token = verified.data.session!.access_token;
      const amr = (claimsOf(token).amr as { method: string }[]).map(entry => entry.method);
      amrMethods.push(amr);
      assert.ok(!amr.includes('password'), `${type} session has no password entry (amr ${amr.join(',')})`);
      const stale = await call('/request', { token, body: { ticket: '22222222-2222-4222-8222-222222222222' }, stack });
      assert.deepEqual([stale.status, stale.code], [401, 'not_fresh'], `${type} session`);
      // Session-level routes accept the same token (authentication is not freshness).
      const ticket = await call('/ticket', { token, stack });
      assert.deepEqual([ticket.status, ticket.code], [503, 'maintenance'], `${type} session reaches /ticket`);
    }
    console.log(`D18 amr methods of the non-password sessions: ${JSON.stringify(amrMethods)}`);
    assert.equal(requestRow(user.id), null);
  }));

test('D05/D12/D19: eligible delete through the function; every section 6 row is gone; ledger order and background sends', { timeout: 120000 }, () =>
  withUsers(2, 'del-d05', async ([own, other], stack) => {
    setAdmission(false);
    await addData(own, 'own');
    await addData(other, 'other');
    // A real PKCE flow row for the user (auth.flow_state has no FK to auth.users).
    const pkce = createClient(localUrl, stack.key, { auth: { flowType: 'pkce', persistSession: false, autoRefreshToken: false } });
    assert.equal((await pkce.auth.resetPasswordForEmail(own.email, { redirectTo: 'pantryflowtest://auth/reset' })).error, null);
    const count = (table: string, column: string, value: string) => Number(sql(`SELECT count(*) FROM ${table} WHERE ${column}=${id(value)};`));
    assert.ok(count('auth.flow_state', 'user_id', own.id) >= 1, 'precondition: the user has a flow_state row');
    const refresh = (await own.client.auth.getSession()).data.session!.refresh_token;
    const otherBefore = await graphOf(stack, other);
    const ownToken = await mainToken(own);
    const email = own.email;

    // Hold the first outcome message for 3 s: the response must not wait for it, and the next message
    // (account_deleted) must still arrive afterwards, i.e. the runtime kept the worker alive (waitUntil).
    sinkAnswers(own.id, async message => { if (message.kind === 'committed') await delay(3000); return 200; });
    const ticket = await ticketFor(stack, ownToken);
    const row = requestRow(own.id)!;
    assert.equal(row.state, 'fenced');
    assert.equal(row.ticket, ticket);
    const deleted = await call('/request', { token: await freshToken(stack, own), body: { ticket }, stack });
    const respondedAt = Date.now();
    assert.deepEqual([deleted.status, deleted.code], [200, 'deleted']);

    // Section 6: the Auth user and everything that hangs off it.
    assert.equal(await userExists(stack, own.id), false);
    const gone = sql(`SELECT json_build_object(
      'users',(SELECT count(*) FROM auth.users WHERE id=${id(own.id)}),
      'identities',(SELECT count(*) FROM auth.identities WHERE user_id=${id(own.id)}),
      'sessions',(SELECT count(*) FROM auth.sessions WHERE user_id=${id(own.id)}),
      'refresh_tokens',(SELECT count(*) FROM auth.refresh_tokens WHERE user_id='${own.id}'),
      'mfa_factors',(SELECT count(*) FROM auth.mfa_factors WHERE user_id=${id(own.id)}),
      'one_time_tokens',(SELECT count(*) FROM auth.one_time_tokens WHERE user_id=${id(own.id)}),
      'flow_state',(SELECT count(*) FROM auth.flow_state WHERE user_id=${id(own.id)}),
      'profiles',(SELECT count(*) FROM public.profiles WHERE id=${id(own.id)}),
      'households',(SELECT count(*) FROM public.pantry_households WHERE owner_id=${id(own.id)}),
      'members',(SELECT count(*) FROM public.pantry_household_members WHERE user_id=${id(own.id)}),
      'items',(SELECT count(*) FROM public.pantry_items WHERE household_id=${id(own.household)}),
      'shopping',(SELECT count(*) FROM public.pantry_shopping_items WHERE household_id=${id(own.household)}),
      'requests',(SELECT count(*) FROM public.account_deletion_requests WHERE user_id=${id(own.id)}),
      'slots',(SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=${id(own.id)}));`);
    assert.deepEqual(JSON.parse(gone), Object.fromEntries(['users', 'identities', 'sessions', 'refresh_tokens', 'mfa_factors', 'one_time_tokens',
      'flow_state', 'profiles', 'households', 'members', 'items', 'shopping', 'requests', 'slots'].map(name => [name, 0])));
    assert.equal(await graphOf(stack, other), otherBefore, 'another account is unchanged, byte for byte');

    // D12: the stale token and refresh token are dead; the function answers from Auth.
    assert.ok((await own.client.auth.refreshSession({ refresh_token: refresh })).error);
    const afterTicket = await call('/ticket', { token: ownToken, stack });
    assert.deepEqual([afterTicket.status, afterTicket.code], [401, 'unauthenticated']);
    const afterStatus = await call('/status', { token: ownToken, stack });
    assert.deepEqual([afterStatus.status, afterStatus.code], [200, 'deleted']);
    const stalePantry = await createClient(localUrl, stack.key, { global: { headers: { Authorization: `Bearer ${ownToken}` } }, auth: { persistSession: false } })
      .from('pantry_items').select('id');
    assert.deepEqual(stalePantry.data ?? [], [], 'an old JWT reads no pantry rows');

    // D19: intent before dispatch (the account still existed when it arrived), then outcome, then account_deleted.
    const messages = () => messagesFor(own.id);
    await waitFor(() => messages().some(message => message.kind === 'account_deleted'), 'the background account_deleted message');
    assert.deepEqual(messages().map(message => message.kind), ['intent', 'committed', 'account_deleted']);
    const [intent, committed, accountDeleted] = messages();
    const generation = row.request_id;
    assert.equal(intent.existedAtArrival, true, 'the intent arrived while the account still existed');
    assert.equal(intent.key, `intent-${intent.request}`);
    assert.equal(committed.key, `outcome-${committed.request}`);
    assert.equal(committed.request, intent.request);
    assert.notEqual(intent.request, generation, 'admission mints a new generation after the ticket');
    assert.equal(accountDeleted.key, `account-deleted-${own.id}`);
    assert.equal(messages().filter(message => message.kind === 'intent').length, 1, 'exactly one intent');
    for (const message of [intent, committed, accountDeleted]) {
      assert.equal(message.idempotency, message.key, 'Idempotency-Key equals the message key');
      assert.equal(message.authorization, 'Bearer local-sink-not-a-real-key');
      assert.deepEqual(message.to, ['ledger-to@local.invalid']);
      assert.equal(message.from, 'ledger-from@local.invalid');
    }
    assert.equal(intent.text, JSON.stringify({ user_id: own.id, request_id: intent.request, kind: 'intent' }));
    assert.equal(accountDeleted.text, JSON.stringify({ user_id: own.id, kind: 'account_deleted' }));
    // EdgeRuntime.waitUntil: the response came back while the delayed outcome was still being answered,
    // and the message queued after it was delivered later.
    assert.ok(respondedAt < accountDeleted.at, 'the response did not wait for the ledger sends');
    assert.ok(accountDeleted.at - committed.at >= 2500, 'account_deleted followed the 3 s delayed outcome, so the worker outlived the response');

    // V01: the function's own log holds codes and durations only.
    const logs = spawnSync(dockerExecutable(), ['logs', '--tail', '2000', 'supabase_edge_runtime_pantryflow-tests'], { encoding: 'utf8' });
    const text = `${logs.stdout}${logs.stderr}`;
    for (const secret of [ownToken, refresh, email, password]) assert.ok(!text.includes(secret), 'no token, email or password in function logs');
    assert.ok(!/authorization/iu.test(text.split('\n').filter(line => line.startsWith('{')).join('\n')));
    sinkAnswers(own.id);
  }));

test('D04: another account cannot be targeted, and one account cannot spend another account\'s ticket', { timeout: 90000 }, () =>
  withUsers(2, 'del-d04', async ([a, b], stack) => {
    setAdmission(false);
    await addData(b, 'victim');
    const before = await graphOf(stack, b);
    const aToken = await freshToken(stack, a);
    const aTicket = await ticketFor(stack, aToken);
    for (const route of ['/request', '/ticket', '/status']) {
      const reply = await call(route, { token: aToken, body: route === '/request' ? { ticket: aTicket, user_id: b.id } : { user_id: b.id }, stack });
      assert.deepEqual([reply.status, reply.code], [400, 'unexpected_field'], route);
    }
    // B presents A's ticket on B's own row: B has no ticket, so admission refuses.
    const bToken = await freshToken(stack, b);
    const crossed = await call('/request', { token: bToken, body: { ticket: aTicket }, stack });
    assert.deepEqual([crossed.status, crossed.code], [401, 'reauthenticate']);
    assert.equal(await graphOf(stack, b), before, 'B is unchanged byte for byte');
    assert.ok(await userExists(stack, b.id));
    assert.equal(requestRow(a.id)!.ticket, aTicket, 'A\'s ticket is still unspent');
  }));

test('D06: an ineligible graph is refused with its code, nothing is deleted, and the generation is not_committed', { timeout: 90000 }, () =>
  withUsers(1, 'del-d06', async ([user], stack) => {
    setAdmission(false);
    await addData(user, 'keep');
    const restore = await breakGraph(stack, user);
    await runThenCleanup(async () => {
      const before = await graphOf(stack, user);
      const ticket = await ticketFor(stack, await mainToken(user));
      const refused = await call('/request', { token: await freshToken(stack, user), body: { ticket }, stack });
      assert.deepEqual([refused.status, refused.code], [409, 'multiple_households']);
      assert.ok(await userExists(stack, user.id));
      assert.equal(await graphOf(stack, user), before, 'all rows unchanged');
      assert.equal(requestRow(user.id)!.state, 'fenced', 'the refused generation is fenced');
      await waitFor(() => messagesFor(user.id).some(message => message.kind === 'not_committed'), 'the not_committed outcome');
      assert.deepEqual(messagesFor(user.id).map(message => message.kind), ['intent', 'not_committed']);
      assert.equal(messagesFor(user.id)[1].request, messagesFor(user.id)[0].request);
    }, restore);
  }));

test('D19: an intent the ledger does not accept means no dispatch: 503 try_later, account intact, no outcome', { timeout: 90000 }, () =>
  withUsers(1, 'del-d19', async ([user], stack) => {
    setAdmission(false);
    sinkAnswers(user.id, () => 500);
    const ticket = await ticketFor(stack, await mainToken(user));
    const refused = await call('/request', { token: await freshToken(stack, user), body: { ticket }, stack });
    assert.deepEqual([refused.status, refused.code], [503, 'try_later']);
    assert.ok(await userExists(stack, user.id));
    assert.equal(requestRow(user.id)!.state, 'fenced');
    await waitFor(() => messagesFor(user.id).some(message => message.kind === 'not_committed'), 'the not_committed outcome');
    const kinds = messagesFor(user.id).map(message => message.kind);
    assert.ok(kinds.filter(kind => kind === 'intent').length >= 1 && kinds.filter(kind => kind === 'intent').length <= 3, 'the intent was retried within its budget');
    assert.ok(!kinds.includes('committed') && !kinds.includes('account_deleted'));
    sinkAnswers(user.id);
  }));

test('D09: a concurrent duplicate meets the call gate; a pending row blocks tickets; an old pending row is taken over', { timeout: 120000 }, () =>
  withUsers(2, 'del-d09', async ([runner, parked], stack) => {
    setAdmission(false);
    // (1) Truly concurrent: the first call holds its slot (the sink holds the intent), the second finds it busy.
    sinkAnswers(runner.id, async message => { if (message.kind === 'intent') await delay(2500); return 200; });
    const ticket = await ticketFor(stack, await mainToken(runner));
    const token = await freshToken(stack, runner);
    const first = call('/request', { token, body: { ticket }, stack });
    await waitFor(() => messagesFor(runner.id).some(message => message.kind === 'intent'), 'the first call to reach the ledger');
    const second = await call('/request', { token, body: { ticket }, stack });
    assert.deepEqual([second.status, second.code], [503, 'try_later'], 'the second call meets the gate, never a second admission');
    const winner = await first;
    assert.deepEqual([winner.status, winner.code], [200, 'deleted']);
    assert.equal(messagesFor(runner.id).filter(message => message.kind === 'intent').length, 1);
    const replay = await call('/request', { token, body: { ticket }, stack });
    assert.equal(replay.status, 401, 'replay after deletion is unauthenticated');
    sinkAnswers(runner.id);

    // (2) A pending generation left by a dead call (fixture: the row is set directly), inside the 5 minute window.
    const parkedToken = await freshToken(stack, parked);
    assert.deepEqual((await call('/status', { token: parkedToken, stack })).code, 'not_deleted'); // creates the fenced row
    const pending = crypto.randomUUID();
    sql(`UPDATE public.account_deletion_requests SET state='pending',request_id=${id(pending)},started_at=clock_timestamp(),ticket=NULL WHERE user_id=${id(parked.id)};`);
    const blocked = await call('/ticket', { token: parkedToken, stack });
    assert.deepEqual([blocked.status, blocked.code], [409, 'in_progress']);
    const noAdmit = await call('/request', { token: parkedToken, body: { ticket: '33333333-3333-4333-8333-333333333333' }, stack });
    assert.deepEqual([noAdmit.status, noAdmit.code], [409, 'in_progress']);
    // (3) Older than 5 minutes: takeover, and the replaced generation is reported not_committed.
    sql(`UPDATE public.account_deletion_requests SET started_at=clock_timestamp()-interval '6 minutes' WHERE user_id=${id(parked.id)};`);
    const takeover = await call('/ticket', { token: parkedToken, stack });
    assert.deepEqual([takeover.status, takeover.code], [200, 'ticket']);
    await waitFor(() => messagesFor(parked.id).some(message => message.kind === 'not_committed'), 'the takeover outcome');
    const outcome = messagesFor(parked.id).find(message => message.kind === 'not_committed')!;
    assert.equal(outcome.request, pending);
    assert.equal(outcome.key, `outcome-${pending}`);
  }));

test('D16/D25: clients cannot touch the request table or the protocol RPCs; service-role RPC shapes are what the adapter reads', { timeout: 90000 }, () =>
  withUsers(1, 'del-d16', async ([user], stack) => {
    const token = await freshToken(stack, user);
    assert.equal((await call('/status', { token, stack })).code, 'not_deleted'); // creates this user's row
    const before = sql('SELECT count(*) FROM public.account_deletion_requests;');
    const table = 'account_deletion_requests';
    const anon = stack.client();
    const authed = user.client;
    for (const [name, client] of [['anon', anon], ['authenticated', authed]] as const) {
      const results = {
        select: await client.from(table).select('*'),
        insert: await client.from(table).insert({ user_id: user.id, state: 'pending', request_id: crypto.randomUUID(), started_at: new Date().toISOString() }),
        update: await client.from(table).update({ state: 'pending' }).eq('user_id', user.id),
        delete: await client.from(table).delete().eq('user_id', user.id),
        admission: await client.from('account_deletion_admission').update({ paused: false }).eq('id', 1),
        rpc: await client.rpc('pf_deletion_issue_ticket', { p_user: user.id, p_call: crypto.randomUUID() }),
      };
      for (const [operation, result] of Object.entries(results)) {
        assert.ok(result.error, `${name} ${operation} must be refused`);
        assert.equal(result.error!.code, '42501', `${name} ${operation} -> ${result.error!.code}`);
      }
    }
    assert.equal(sql('SELECT count(*) FROM public.account_deletion_requests;'), before);
    assert.equal(requestRow(user.id)!.state, 'fenced');

    // Real service-role shapes (the adapter passes the supabase-js envelope through unchanged).
    setAdmission(false);
    const claim = await stack.admin.rpc('pf_deletion_call_claim', { p_user: user.id });
    assert.equal(claim.error, null);
    assert.ok(Array.isArray(claim.data) && claim.data.length === 1);
    assert.equal(claim.data[0].kind, 'acquired');
    assert.match(claim.data[0].call_id, uuidShape);
    const callId = claim.data[0].call_id as string;
    const issued = await stack.admin.rpc('pf_deletion_issue_ticket', { p_user: user.id, p_call: callId });
    assert.equal(issued.error, null);
    assert.ok(Array.isArray(issued.data) && issued.data.length === 1, 'RETURNS TABLE arrives as a one-row array');
    assert.match(issued.data[0].ticket, uuidShape);
    assert.equal(issued.data[0].previous, null);
    const admitted = await stack.admin.rpc('pf_deletion_admit', { p_user: user.id, p_ticket: issued.data[0].ticket, p_call: callId });
    assert.equal(admitted.error, null);
    assert.match(String(admitted.data), uuidShape, 'a scalar uuid arrives as a bare string');
    // Make the graph ineligible AFTER admission: the delete itself raises PF_DELETION_INELIGIBLE with details.
    const restore = await breakGraph(stack, user);
    await runThenCleanup(async () => {
      const refused = await stack.admin.rpc('pf_delete_own_account', { p_user: user.id, p_request: admitted.data, p_call: callId });
      assert.equal(refused.data, null);
      assert.equal(refused.error!.code, 'P0001');
      assert.equal(refused.error!.message, 'PF_DELETION_INELIGIBLE');
      assert.equal(refused.error!.details, 'multiple_households');
      const stale = await stack.admin.rpc('pf_delete_own_account', { p_user: user.id, p_request: crypto.randomUUID(), p_call: callId });
      assert.equal(stale.error!.code, 'P0001');
      assert.equal(stale.error!.message, 'PF_DELETION_STALE');
      const fenced = await stack.admin.rpc('pf_deletion_fence_own', { p_user: user.id, p_request: admitted.data });
      assert.deepEqual([fenced.error, fenced.data], [null, 'fenced_own']);
      const released = await stack.admin.rpc('pf_deletion_call_release', { p_user: user.id, p_call: callId });
      assert.deepEqual([released.error, released.data], [null, 'released']);
    }, restore);
  }));

test('D24: Admin API deletion of a user with a request row is refused with the guard reason; a user without a row is deleted normally', { timeout: 90000 }, () =>
  withUsers(2, 'del-d24', async ([withRow, plain], stack) => {
    assert.equal((await call('/status', { token: await mainToken(withRow), stack })).code, 'not_deleted');
    assert.equal(requestRow(withRow.id)!.state, 'fenced');
    const refused = await stack.rawAdminDelete(withRow.id);
    assert.ok(refused.status >= 400, `raw delete answered ${refused.status}`);
    assert.match(refused.text, /PF_DELETION_USE_FUNCTION/u, 'the raw body carries the guard reason');
    assert.ok((await stack.admin.auth.admin.deleteUser(withRow.id)).error, 'the supabase-js call is refused too');
    assert.ok(await userExists(stack, withRow.id));
    assert.notEqual(requestRow(withRow.id), null);
    // D15: no row, existing semantics.
    assert.equal((await stack.admin.auth.admin.deleteUser(plain.id)).error, null);
    assert.equal(await userExists(stack, plain.id), false);
  }));

test('D26: paused admission maps to 503 maintenance (status still works); reauthenticate and rate_limited map; admission reopens', { timeout: 120000 }, () =>
  withUsers(1, 'del-d26', async ([user], stack) => {
    const token = await freshToken(stack, user);
    setAdmission(true);
    for (const [route, body] of [['/ticket', undefined], ['/request', { ticket: '44444444-4444-4444-8444-444444444444' }]] as const) {
      const reply = await call(route, { token, body, stack });
      assert.deepEqual([reply.status, reply.code], [503, 'maintenance'], route);
    }
    const status = await call('/status', { token, stack });
    assert.deepEqual([status.status, status.code], [200, 'not_deleted'], 'fences work while paused');
    assert.equal(requestRow(user.id)!.state, 'fenced');
    setAdmission(false);
    const open = await call('/ticket', { token, stack });
    assert.deepEqual([open.status, open.code], [200, 'ticket']);
    const wrong = await call('/request', { token, body: { ticket: '44444444-4444-4444-8444-444444444444' }, stack });
    assert.deepEqual([wrong.status, wrong.code], [401, 'reauthenticate']);
    const unknownRoute = await call('/elsewhere', { token, stack });
    assert.equal(unknownRoute.status, 404);

    // RATE_LIMITED: five admissions in 24 h, the sixth is 429. An ineligible graph keeps every attempt non-destructive.
    const restore = await breakGraph(stack, user);
    await runThenCleanup(async () => {
      const codes: string[] = [];
      for (let attempt = 1; attempt <= 6; attempt++) {
        const ticket = await ticketFor(stack, token);
        const reply = await call('/request', { token, body: { ticket }, stack });
        codes.push(`${reply.status}:${reply.code}`);
      }
      assert.deepEqual(codes, [...Array(5).fill('409:multiple_households'), '429:rate_limited']);
      assert.ok(await userExists(stack, user.id));
    }, restore);
  }));

test('D27: parallel /status calls for one user, with that user\'s row held, do not delay another user', { timeout: 120000 }, () =>
  withUsers(2, 'del-d27', async ([noisy, quiet], stack) => {
    const noisyToken = await mainToken(noisy);
    const quietToken = await mainToken(quiet);
    const parallel = 20;
    // Warm both workers and create both rows; take a warm single-call baseline for the quiet user.
    assert.equal((await call('/status', { token: noisyToken, stack })).status, 200);
    assert.equal((await call('/status', { token: quietToken, stack })).status, 200);
    const baseline: number[] = [];
    for (let run = 0; run < 3; run++) baseline.push((await call('/status', { token: quietToken, stack })).ms);

    // A direct session holds the noisy user's request row for ~9 s: their fence RPCs now block in the database.
    const marker = `ib3-d27-hold-${noisy.id}`;
    const holder = spawn(dockerExecutable(), ['exec', '-i', 'supabase_db_pantryflow-tests', 'psql', '-U', 'postgres', '-d', 'postgres', '-X', '-v', 'ON_ERROR_STOP=1'], { stdio: ['pipe', 'ignore', 'ignore'] });
    const holderExit = new Promise<void>(resolve => holder.on('close', () => resolve()));
    holder.stdin.end(`BEGIN;\nSELECT 1 /* ${marker} */ FROM public.account_deletion_requests WHERE user_id=${id(noisy.id)} FOR UPDATE;\nSELECT pg_sleep(9);\nCOMMIT;\n`);
    try {
      const deadline = Date.now() + 15000;
      while (sql(`SELECT count(*) FROM pg_stat_activity WHERE query LIKE '%pg_sleep(9)%' AND wait_event='PgSleep' AND query NOT LIKE '%pg_stat_activity%';`) === '0') {
        assert.ok(Date.now() < deadline, 'the row lock was not taken');
        await delay(100);
      }
      const noisyCalls = Array.from({ length: parallel }, () => call('/status', { token: noisyToken, stack }));
      await delay(300);
      const quietReply = await call('/status', { token: quietToken, stack });
      const noisyReplies = await Promise.all(noisyCalls);
      const tally: Record<string, number> = {};
      for (const reply of noisyReplies) tally[`${reply.status}:${reply.code}`] = (tally[`${reply.status}:${reply.code}`] ?? 0) + 1;
      const slowest = Math.max(...noisyReplies.map(reply => reply.ms));
      const quick = noisyReplies.filter(reply => reply.ms < 3000).length;
        console.log(`D27 measured: quiet baseline [${baseline.join(', ')}] ms, under load ${quietReply.ms} ms; noisy ${JSON.stringify(tally)}, ${quick}/${parallel} under 3 s, slowest ${slowest} ms`);
      assert.deepEqual([quietReply.status, quietReply.code], [200, 'not_deleted']);
      assert.ok(quietReply.ms < 3000 + Math.max(...baseline), `the quiet user waited ${quietReply.ms} ms`);
      assert.ok(quick >= parallel - 1, 'at most the one call that holds the gate waits on the row');
      assert.ok(noisyReplies.every(reply => reply.status === 200 || reply.status === 503), 'noisy calls end in a mapped answer');
    } finally {
      holder.kill();
      await holderExit;
    }
  }));
