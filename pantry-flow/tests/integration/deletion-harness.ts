import assert from 'node:assert/strict';
import http from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { sinkPort, sinkBindHost } from '../../scripts/run-edge-local.cjs';
import { recordOf } from '../../scripts/e2e-ledger-sink.cjs';
import { HOLD_BUDGET_MS } from '../../scripts/deletion-race-tools.cjs';
import { localStack, localUrl, password, createTestUsers, removeTestUsersDeletionAware, runThenCleanup, type TestUser } from './local-stack';
import { runLocalSql } from './deletion-teardown';

// Shared by the deletion Edge files (KAN-58 deletion-edge, KAN-59 deletion-races): the ledger sink, the
// function caller and the fixtures. Each file registers before(startSink) and after(stopSink) itself.

export type Stack = ReturnType<typeof localStack>;
export type Sent = {
  at: number; key: string; kind: string; user: string; request?: string; text: string;
  idempotency?: string; authorization?: string; to: unknown; from: unknown; existedAtArrival: boolean | null;
};
export type Reply = { status: number; code: string | undefined; body: Record<string, unknown>; ms: number; headers: Headers };

// ---------------------------------------------------------------- ledger sink (a Resend look-alike)
const sent: Sent[] = [];
// Per-user behaviour: await something, then answer with a status. Keyed by user id, so tests stay independent.
const sinkBehaviour = new Map<string, (message: Sent) => Promise<number> | number>();
// Entries are keyed by the test's own fresh user id, so no test can see another's behaviour. Without a function the entry is removed.
// Test seam for the unit test of the park budget: the behaviour a test registered for a user.
export const sinkBehaviourOf = (user: string) => sinkBehaviour.get(user)!;
export function sinkAnswers(user: string, behaviour?: (message: Sent) => Promise<number> | number) {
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

export async function startSink() {
  sinkAdmin = localStack().admin;
  sink = http.createServer((request, response) => { void onLedgerRequest(request, response); });
  await new Promise<void>((resolve, reject) => {
    sink!.once('error', reject);
    // One address, never the wildcard (KAN-219): loopback on Docker Desktop, the stack network gateway on Linux (throws when none is found).
    sink!.listen(sinkPort, sinkBindHost(), resolve);
  });
}
export async function stopSink() {
  await new Promise<void>(resolve => { if (sink) { sink.closeAllConnections(); sink.close(() => resolve()); } else resolve(); });
}

// ---------------------------------------------------------------- helpers
export const sql = (text: string) => runLocalSql(text);
export const uuidShape = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
export const id = (value: string) => { assert.match(value, uuidShape); return `'${value}'::uuid`; };
export function setAdmission(paused: boolean) { sql(`UPDATE public.account_deletion_admission SET paused=${paused} WHERE id=1;`); }
export const requestRow = (user: string) => JSON.parse(sql(`SELECT coalesce((SELECT row_to_json(r) FROM public.account_deletion_requests r WHERE user_id=${id(user)}),'null'::json);`)) as
  null | { state: string; request_id: string; ticket: string | null; attempts: number };
export const userExists = async (stack: Stack, user: string) => (await stack.admin.auth.admin.getUserById(user)).data.user !== null;
export const messagesFor = (user: string) => sent.filter(message => message.user === user);
export async function waitFor(predicate: () => boolean, what: string, ms = 15000) {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await delay(50);
  }
}

export async function call(route: string, options: { token?: string | null; authorization?: string; apikey?: string | null; body?: unknown; stack: Stack }): Promise<Reply> {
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

export const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as Record<string, unknown>;
// A new password sign-in: a session whose amr entry is as fresh as it gets.
export async function freshToken(stack: Stack, user: TestUser) {
  const login = await stack.client().auth.signInWithPassword({ email: user.email, password });
  assert.equal(login.error, null);
  return login.data.session!.access_token;
}
export const mainToken = async (user: TestUser) => (await user.client.auth.getSession()).data.session!.access_token;

export async function withUsers(count: number, label: string, run: (users: TestUser[], stack: Stack) => Promise<void>) {
  const stack = localStack();
  const users = await createTestUsers(stack, count, label);
  // Tests that open admission always leave it paused, also when they fail midway.
  try { await runThenCleanup(() => run(users, stack), () => removeTestUsersDeletionAware(stack.admin, users)); } finally { setAdmission(true); }
}

// Everything about one user that the deletion contract says stays or goes (spec section 6), read with the admin client.
export async function graphOf(stack: Stack, user: TestUser) {
  const rows = async (table: string, column: string, value: string) => (await stack.admin.from(table).select('*').eq(column, value).order('id', { ascending: true })).data;
  return JSON.stringify({
    profile: (await stack.admin.from('profiles').select('*').eq('id', user.id)).data,
    households: await rows('pantry_households', 'owner_id', user.id),
    members: (await stack.admin.from('pantry_household_members').select('*').eq('user_id', user.id)).data,
    items: await rows('pantry_items', 'household_id', user.household),
    shopping: await rows('pantry_shopping_items', 'household_id', user.household),
  });
}
export async function addData(user: TestUser, label: string) {
  const item = await user.client.from('pantry_items').insert({ household_id: user.household, created_by: user.id, name: `${label} milk` }).select().single();
  assert.equal(item.error, null);
  const shop = await user.client.from('pantry_shopping_items').insert({ household_id: user.household, created_by: user.id, name: `${label} bread` }).select().single();
  assert.equal(shop.error, null);
}

// G1: a second household owned by the user makes the graph ineligible. Restored by the returned function.
export async function breakGraph(stack: Stack, user: TestUser) {
  const extra = await stack.admin.from('pantry_households').insert({ owner_id: user.id }).select('id').single();
  assert.equal(extra.error, null);
  const extraId = extra.data!.id as string;
  return async () => {
    const removed = await stack.admin.from('pantry_households').delete().eq('id', extraId);
    assert.equal(removed.error, null);
  };
}

export const ticketFor = async (stack: Stack, token: string) => {
  const reply = await call('/ticket', { token, stack });
  assert.equal(reply.status, 200, `ticket answered ${reply.status} ${reply.code}`);
  assert.equal(reply.code, 'ticket');
  assert.match(String(reply.body.ticket), uuidShape);
  return String(reply.body.ticket);
};

// Holds the first intent message of one user until release(). The edge function treats a ledger
// call that stays open as in flight, so a held intent must be released within HOLD_BUDGET_MS of its arrival
// (the lease the race tests exercise outlives that). Later intents for the user are counted as retries and answered 200.
export const PARK_REACH_MS = 15000;

type Scheduler = (run: () => void, ms: number) => { unref(): unknown };

export function parkAtSink(user: string, now: () => number = Date.now, schedule: Scheduler = setTimeout, reachSchedule: Scheduler = setTimeout): { reached: Promise<Sent>; release(status?: number): void; retries(): number } {
  let reach!: (message: Sent) => void;
  let giveUp!: (error: Error) => void;
  const reached = new Promise<Sent>((resolve, reject) => { reach = resolve; giveUp = reject; });
  reached.catch(() => undefined); // a caller that never awaits reached must not see an unhandled rejection
  // The intent may never arrive (the function can refuse every call); an unbounded wait would hang the test to its timeout.
  reachSchedule(() => giveUp(new Error(`the intent never reached the sink within ${PARK_REACH_MS} ms`)), PARK_REACH_MS).unref();
  let open!: (status: number) => void;
  const gate = new Promise<number>(resolve => { open = resolve; });
  let arrivedAt: number | null = null;
  let released = false;
  let overran = false;
  let extra = 0;
  sinkAnswers(user, message => {
    if (message.kind !== 'intent') return 200;
    if (arrivedAt !== null) { extra += 1; return 200; }
    arrivedAt = now();
    // A test that fails before release() must not leave the gate closed: the function's ledger call would hang until its own timeout.
    schedule(() => { if (!released) { overran = true; open(200); } }, HOLD_BUDGET_MS).unref();
    reach(message);
    return gate;
  });
  return {
    reached,
    release(status = 200) {
      released = true;
      open(status); // always answer the held call, so no request hangs when the budget check below throws
      if (overran || (arrivedAt !== null && now() - arrivedAt > HOLD_BUDGET_MS)) throw new Error(`sink park exceeded ${HOLD_BUDGET_MS} ms`);
    },
    retries: () => extra,
  };
}

// Fixture: the user's call-slot lease is over, as if the worker holding it had died.
export function expireLease(user: string) {
  sql(`UPDATE private.account_deletion_call_slots SET expires_at = clock_timestamp() - interval '1 second' WHERE user_id=${id(user)};`);
}
