// Pure orchestrator for the delete-account function (spec section 5.1). Every effect is
// injected through Deps; nothing here touches Deno, the network or the environment.
import { authenticate, type AuthDeps, type AuthLevel } from './auth.ts';
import {
  classifyDeleteRpc, classifyOwnFence, classifyStatusFence, ledgerMessage, resolveDelete, resolvePreDispatch, resolveStatus,
  type AccountResult, type EligibilityCode, type Lookup, type OwnFence, type Resolution, type RpcEnvelope,
} from './protocol.ts';
import type { LedgerMessage } from './protocol.ts';
import type { ServiceKeyProblem } from './config.ts';

export type Deps = AuthDeps & {
  rpc(name: string, args: Record<string, unknown>): Promise<RpcEnvelope>;
  getUserById(id: string): Promise<Lookup>;
  ledger: { send(message: LedgerMessage): Promise<'accepted' | 'failed'> };
  // Post-decision ledger sends run here, after the call slot is released and off the response path
  // (EdgeRuntime.waitUntil in production; otherwise the implementation awaits).
  background(promise: Promise<unknown>): void | Promise<void>;
  // Only these three fields are ever logged: never headers, tokens, emails or bodies (spec section 3).
  log(fields: { request_id?: string; code: string; ms: number }): void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ELIGIBILITY: readonly string[] = ['no_household', 'multiple_households', 'extra_members', 'membership_mismatch', 'foreign_attribution'] satisfies EligibilityCode[];
const ROUTE = /^(?:\/delete-account)?\/(ticket|request|status)\/?$/;

type Reply = { status: number; body: Record<string, unknown> };
const reply = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({ status, body: { code, ...extra } });
const asAccount = (account: AccountResult): Reply => reply(account.status, account.code);
const errorMessage = (envelope: RpcEnvelope): string | undefined => {
  const error = envelope.error as { code?: unknown; message?: unknown } | null | undefined;
  return error && error.code === 'P0001' && typeof error.message === 'string' ? error.message : undefined;
};
const isGateError = (message: string | undefined) => message === 'PF_DELETION_CALL_BUSY' || message === 'PF_DELETION_CALL_STALE';
const uuidData = (envelope: RpcEnvelope): string | null =>
  envelope.error === null && typeof envelope.data === 'string' && UUID.test(envelope.data) ? envelope.data.toLowerCase() : null;

const ADMISSION: Record<string, Reply> = {
  PF_DELETION_RATE_LIMITED: reply(429, 'rate_limited'),
  PF_DELETION_IN_PROGRESS: reply(409, 'in_progress'),
  PF_DELETION_REAUTHENTICATE: reply(401, 'reauthenticate'),
  PF_DELETION_PAUSED: reply(503, 'maintenance'),
  PF_DELETION_ACCOUNT_GONE: reply(410, 'already_deleted'),
};
const TRY_LATER = reply(503, 'try_later');

// The entry point serves only this when the service key is unusable: the cause is logged as a code, never the key.
export function refuseConfig(problem: ServiceKeyProblem, log: Deps['log']): Response {
  log({ code: 'config_' + problem, ms: 0 });
  return new Response(JSON.stringify(TRY_LATER.body), { status: TRY_LATER.status, headers: { 'Content-Type': 'application/json' } });
}

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  const text = (await request.text()).trim();
  if (text === '') return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

export async function handle(request: Request, deps: Deps): Promise<Response> {
  const started = deps.now();
  const state: { requestId?: string; dispatched?: boolean; code: string } = { code: 'internal' };
  let result: Reply;
  try {
    result = await route(request, deps, state);
  } catch {
    // After the destructive RPC was sent the account may be gone: the app must reconcile, never read a failure.
    result = state.dispatched ? reply(503, 'unknown') : reply(500, 'internal');
  }
  state.code = String(result.body.code);
  deps.log({ ...(state.requestId ? { request_id: state.requestId } : {}), code: state.code, ms: deps.now() - started });
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { 'Content-Type': 'application/json' } });
}

type State = { requestId?: string; dispatched?: boolean };
// Outer wrapper: queued ledger messages are flushed only after work() (and so the slot release) finished.
async function route(request: Request, deps: Deps, state: State): Promise<Reply> {
  const deferred: LedgerMessage[] = [];
  try {
    return await work(request, deps, state, deferred);
  } finally {
    if (deferred.length > 0) {
      try {
        await deps.background((async () => {
          for (const message of deferred) {
            try { await deps.ledger.send(message); } catch { /* unresolved intent is the operator's */ }
          }
        })());
      } catch { /* a failed hand-off never changes the response */ }
    }
  }
}

async function work(request: Request, deps: Deps, state: State, deferred: LedgerMessage[]): Promise<Reply> {
  const match = request.method === 'POST' ? ROUTE.exec(new URL(request.url).pathname) : null;
  if (match === null) return reply(404, 'not_found');
  const path = match[1] as 'ticket' | 'request' | 'status';
  const level: AuthLevel = path === 'request' ? 'fresh' : 'session';
  const auth = await authenticate(request.headers.get('Authorization'), level, deps, { allowGone: path === 'status' });
  if (auth.kind === 'denied') return reply(auth.status, auth.code);
  // Auth `user_not_found` means deleted; the ledger outcome is left to the operator (spec 5.1 status).
  if (auth.kind === 'gone') return reply(200, 'deleted');

  const body = await readBody(request);
  if (body === null) return reply(400, 'bad_request');
  const keys = Object.keys(body);
  let ticket = '';
  if (path === 'request') {
    if (keys.some((key) => key !== 'ticket')) return reply(400, 'unexpected_field');
    if (typeof body.ticket !== 'string' || !UUID.test(body.ticket)) return reply(400, 'bad_request');
    ticket = body.ticket.toLowerCase();
  } else if (keys.length > 0) {
    return reply(400, 'unexpected_field');
  }
  const userId = auth.userId;
  const rpc = async (name: string, args: Record<string, unknown>): Promise<RpcEnvelope> => {
    try { return await deps.rpc(name, args); } catch { return { data: null, error: { code: 'transport' } }; }
  };
  const lookup = async (): Promise<Lookup> => {
    try { return await deps.getUserById(userId); } catch { return 'error'; }
  };
  // Ledger failures after the response decision never change the response; the intent stays unresolved (spec 7).
  const sendAll = async (build: () => LedgerMessage[]) => {
    try { deferred.push(...build()); } catch { /* an unbuildable message is skipped */ }
  };
  const outcomes = (resolution: Resolution, generation: string | null): LedgerMessage[] => {
    const messages: LedgerMessage[] = [];
    if (generation !== null && (resolution.generation === 'committed' || resolution.generation === 'not_committed')) {
      messages.push(ledgerMessage({ userId, requestId: generation, kind: resolution.generation }));
    }
    if (resolution.accountDeleted) messages.push(ledgerMessage({ userId, kind: 'account_deleted' }));
    return messages;
  };

  // Gate: claim before any blocking RPC; release only our own call id; busy/stale/unavailable is never proof.
  const claim = await rpc('pf_deletion_call_claim', { p_user: userId });
  const row = Array.isArray(claim.data) ? claim.data[0] as { kind?: unknown; call_id?: unknown } | undefined : undefined;
  if (claim.error !== null || !row) return TRY_LATER;
  if (row.kind === 'account_gone') {
    if (path === 'status') { await sendAll(() => [ledgerMessage({ userId, kind: 'account_deleted' })]); return reply(200, 'deleted'); }
    return ADMISSION.PF_DELETION_ACCOUNT_GONE;
  }
  if (row.kind !== 'acquired' || typeof row.call_id !== 'string' || !UUID.test(row.call_id)) return TRY_LATER;
  const callId = row.call_id;
  try {
    if (path === 'ticket') return await issueTicket(rpc, sendAll, userId, callId);
    if (path === 'status') return await status(rpc, lookup, sendAll, outcomes, userId, callId);
    return await deleteRequest({ rpc, lookup, sendAll, outcomes, deps, state, userId, callId, ticket });
  } finally {
    const released = await rpc('pf_deletion_call_release', { p_user: userId, p_call: callId });
    // 'stale' is normal after a successful delete (the trigger removes the slot); anything else is worth a signal.
    if (released.error !== null || (released.data !== 'released' && released.data !== 'stale')) {
      deps.log({ code: 'release_failed', ms: 0 });
    }
  }
}

type Rpc = (name: string, args: Record<string, unknown>) => Promise<RpcEnvelope>;
type SendAll = (build: () => LedgerMessage[]) => Promise<void>;
type Outcomes = (resolution: Resolution, generation: string | null) => LedgerMessage[];

async function issueTicket(rpc: Rpc, sendAll: SendAll, userId: string, callId: string): Promise<Reply> {
  const envelope = await rpc('pf_deletion_issue_ticket', { p_user: userId, p_call: callId });
  // RETURNS TABLE(ticket, previous): previous is the pending generation this takeover replaced (not_committed).
  const row = envelope.error === null && Array.isArray(envelope.data) ? envelope.data[0] as { ticket?: unknown; previous?: unknown } | undefined : undefined;
  const ticket = row && typeof row.ticket === 'string' && UUID.test(row.ticket) ? row.ticket.toLowerCase() : null;
  if (ticket !== null) {
    if (typeof row?.previous === 'string' && UUID.test(row.previous)) {
      const previous = row.previous;
      await sendAll(() => [ledgerMessage({ userId, requestId: previous, kind: 'not_committed' })]);
    }
    return reply(200, 'ticket', { ticket });
  }
  return ADMISSION[errorMessage(envelope) ?? ''] ?? TRY_LATER;
}

async function status(rpc: Rpc, lookup: () => Promise<Lookup>, sendAll: SendAll, outcomes: Outcomes, userId: string, callId: string): Promise<Reply> {
  const envelope = await rpc('pf_deletion_fence', { p_user: userId, p_call: callId });
  if (isGateError(errorMessage(envelope))) return TRY_LATER;
  const fence = classifyStatusFence(envelope);
  const resolved = resolveStatus(fence, fence.kind === 'fenced' ? await lookup() : 'error');
  // `previous` was replaced while its row existed (not_committed); a null previous has no outcome.
  await sendAll(() => outcomes(resolved, resolved.previous));
  return asAccount(resolved.account);
}

async function deleteRequest(c: {
  rpc: Rpc; lookup: () => Promise<Lookup>; sendAll: SendAll; outcomes: Outcomes; deps: Deps;
  state: State; userId: string; callId: string; ticket: string;
}): Promise<Reply> {
  const { rpc, userId, callId, deps } = c;
  // 1. Atomic admission.
  const admitted = await rpc('pf_deletion_admit', { p_user: userId, p_ticket: c.ticket, p_call: callId });
  const g = uuidData(admitted);
  if (g === null) return ADMISSION[errorMessage(admitted) ?? ''] ?? TRY_LATER;
  c.state.requestId = g;
  const fenceOwn = async (): Promise<OwnFence> => classifyOwnFence(await rpc('pf_deletion_fence_own', { p_user: userId, p_request: g }));
  // Both pre-dispatch refusals fence g, look up, and answer from the same resolver.
  const refuse = async (refusal: Parameters<typeof resolvePreDispatch>[0]['refusal']): Promise<Reply> => {
    const fence = await fenceOwn();
    const resolved = resolvePreDispatch({ refusal, fence, lookup: await c.lookup() });
    await c.sendAll(() => c.outcomes(resolved, g));
    return asAccount(resolved.account);
  };

  // 2. Intent before dispatch: no accepted intent, no deletion.
  let intent: 'accepted' | 'failed' = 'failed';
  try { intent = await deps.ledger.send(ledgerMessage({ userId, requestId: g, kind: 'intent' })); } catch { intent = 'failed'; }
  if (intent !== 'accepted') return refuse({ kind: 'intent_not_accepted' });

  // 3. Eligibility pre-check. An unreadable answer is treated as "not now" and nothing is dispatched.
  const eligibility = await rpc('pf_deletion_eligibility', { p_user: userId, p_call: callId });
  if (eligibility.error !== null || (eligibility.data !== null && typeof eligibility.data !== 'string')) {
    return refuse({ kind: 'intent_not_accepted' });
  }
  if (eligibility.data !== null) {
    return ELIGIBILITY.includes(eligibility.data)
      ? refuse({ kind: 'ineligible', eligibility: eligibility.data as EligibilityCode })
      : refuse({ kind: 'intent_not_accepted' });
  }

  // 4. Exactly one destructive RPC; no retry on any path.
  c.state.dispatched = true; // from here on an unexpected error cannot claim "nothing happened"
  const sent = await rpc('pf_delete_own_account', { p_user: userId, p_request: g, p_call: callId });
  const delivered = classifyDeleteRpc(sent);

  // 5. Map the result: STALE and a committed delete fence nothing; everything else fences g first.
  let resolved: Resolution;
  if (delivered.kind === 'deleted') {
    resolved = resolveDelete({ rpc: delivered });
  } else if (delivered.kind === 'definitive' && delivered.reason === 'stale') {
    resolved = resolveDelete({ rpc: delivered, lookup: await c.lookup() });
  } else {
    const fence = await fenceOwn();
    resolved = resolveDelete({ rpc: delivered, fence, lookup: await c.lookup() });
  }
  // 6. Outcome and account_deleted after the decision; their failure cannot change it.
  await c.sendAll(() => c.outcomes(resolved, g));
  return asAccount(resolved.account);
}
