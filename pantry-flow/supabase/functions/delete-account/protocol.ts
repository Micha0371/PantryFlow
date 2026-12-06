// Pure deletion evidence algebra (spec sections 5.1 and 7). The adapter supplies trusted
// RPC/fence/lookup observations; this module neither dispatches nor retries a deletion.
export type GenerationProof = 'committed' | 'not_committed' | null;
export type EligibilityCode = 'no_household' | 'multiple_households' | 'extra_members' | 'membership_mismatch' | 'foreign_attribution';
export type Lookup = 'exists' | 'gone' | 'error';
export type OwnFence = 'fenced_own' | 'superseded' | 'gone' | 'failed';
export type DeleteRpc =
  | { kind: 'deleted' }
  | { kind: 'definitive'; reason: 'stale' | 'paused' | 'other' }
  | { kind: 'definitive'; reason: 'ineligible'; eligibility: EligibilityCode }
  | { kind: 'unknown' };
export type AccountResult =
  | { status: 200; code: 'deleted' | 'not_deleted' }
  | { status: 409; code: 'superseded' | EligibilityCode }
  | { status: 500; code: 'not_deleted' }
  | { status: 503; code: 'unknown' | 'maintenance' | 'try_later' };
export type Resolution = { generation: GenerationProof; account: AccountResult; accountDeleted: boolean };
export type RpcEnvelope = { data?: unknown; error?: unknown };
const eligibilityCodes: readonly string[] = ['no_household', 'multiple_households', 'extra_members', 'membership_mismatch', 'foreign_attribution'];
function isEligibility(value: unknown): value is EligibilityCode {
  return typeof value === 'string' && eligibilityCodes.includes(value);
}
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

// Only the documented RPC envelope is a success. Data+error contradictions and bare
// strings are not evidence. Any genuine P0001 from g's one RPC proves its rollback,
// even when its message is unknown; arbitrary provider text is never reflected.
export function classifyDeleteRpc(envelope: unknown): DeleteRpc {
  const value = object(envelope);
  if (value.error === null && value.data === 'deleted') return { kind: 'deleted' };
  if (value.data !== null) return { kind: 'unknown' };
  const error = object(value.error);
  if (error.code !== 'P0001') return { kind: 'unknown' };
  if (error.message === 'PF_DELETION_STALE') return { kind: 'definitive', reason: 'stale' };
  if (error.message === 'PF_DELETION_PAUSED') return { kind: 'definitive', reason: 'paused' };
  if (error.message === 'PF_DELETION_INELIGIBLE' && isEligibility(error.details)) {
    return { kind: 'definitive', reason: 'ineligible', eligibility: error.details };
  }
  return { kind: 'definitive', reason: 'other' };
}
export function classifyOwnFence(envelope: unknown): OwnFence {
  const value = object(envelope);
  return value.error === null && (value.data === 'fenced_own' || value.data === 'superseded' || value.data === 'gone')
    ? value.data : 'failed';
}
export function mergeGeneration(previous: GenerationProof, observation: GenerationProof): GenerationProof {
  for (const proof of [previous, observation]) {
    if (proof !== null && proof !== 'committed' && proof !== 'not_committed') throw new Error('Invalid generation evidence');
  }
  if (previous !== null && observation !== null && previous !== observation) throw new Error('Contradictory generation evidence');
  return observation ?? previous;
}
function unknown(): AccountResult { return { status: 503, code: 'unknown' }; }
function deleted(): AccountResult { return { status: 200, code: 'deleted' }; }
function afterFence(fence: OwnFence, lookup: Lookup, ownResponse: AccountResult): AccountResult {
  if ((fence !== 'fenced_own' && fence !== 'superseded' && fence !== 'gone') || (lookup !== 'exists' && lookup !== 'gone')) return unknown();
  if (lookup === 'gone') return deleted();
  if (fence === 'fenced_own') return ownResponse;
  if (fence === 'superseded') return { status: 409, code: 'superseded' };
  // Missing request row plus a present user is inconsistent with an admitted g.
  // Never upgrade that to account-level not_deleted or attribute a commit.
  return unknown();
}
function finish(generation: GenerationProof, account: AccountResult): Resolution {
  return { generation, account, accountDeleted: account.status === 200 && account.code === 'deleted' };
}
export function resolveDelete(input: {
  rpc: DeleteRpc; fence?: OwnFence; lookup?: Lookup; priorGeneration?: GenerationProof;
}): Resolution {
  const { rpc } = input;
  const prior = input.priorGeneration ?? null;
  if (rpc.kind === 'deleted') return finish(mergeGeneration(prior, 'committed'), deleted());
  const fence = input.fence ?? 'failed', lookup = input.lookup ?? 'error';
  let generation = mergeGeneration(prior, rpc.kind === 'definitive' ? 'not_committed' : null);
  if (rpc.kind === 'definitive' && rpc.reason === 'stale') {
    // STALE never fences: g is already rejected; a positive lookup belongs to a newer g.
    return finish(generation, lookup === 'gone' ? deleted() : lookup === 'exists' ? { status: 409, code: 'superseded' } : unknown());
  }
  if (fence === 'fenced_own' || fence === 'superseded') generation = mergeGeneration(generation, 'not_committed');
  const ownResponse: AccountResult = rpc.kind === 'definitive' && rpc.reason === 'paused'
    ? { status: 503, code: 'maintenance' }
    : rpc.kind === 'definitive' && rpc.reason === 'ineligible' && isEligibility(rpc.eligibility)
      ? { status: 409, code: rpc.eligibility }
      : { status: 500, code: 'not_deleted' };
  return finish(generation, afterFence(fence, lookup, ownResponse));
}
export type PreDispatchRefusal = { kind: 'intent_not_accepted' } | { kind: 'ineligible'; eligibility: EligibilityCode };
export function resolvePreDispatch(input: {
  refusal: PreDispatchRefusal; fence: OwnFence; lookup: Lookup; priorGeneration?: GenerationProof;
}): Resolution {
  // Merely not dispatching supplies no generation evidence under the single rule.
  const proof = input.fence === 'fenced_own' || input.fence === 'superseded' ? 'not_committed' : null;
  const ownResponse: AccountResult = input.refusal.kind === 'intent_not_accepted'
    ? { status: 503, code: 'try_later' } : isEligibility(input.refusal.eligibility)
      ? { status: 409, code: input.refusal.eligibility } : unknown();
  return finish(mergeGeneration(input.priorGeneration ?? null, proof), afterFence(input.fence, input.lookup, ownResponse));
}
export type StatusFence = { kind: 'fenced'; previous: string | null } | { kind: 'account_gone' } | { kind: 'failed' };
// Only this exact ENSURE_ROW translation establishes account absence. A raw FK
// failure, matching text under another SQLSTATE, or data+error contradiction does not.
export function classifyStatusFence(envelope: unknown): StatusFence {
  const value = object(envelope);
  if (value.error === null) {
    if (value.data === null) return { kind: 'fenced', previous: null };
    try { return { kind: 'fenced', previous: canonicalUuid(value.data as string) }; }
    catch { return { kind: 'failed' }; }
  }
  const error = object(value.error);
  return value.data === null && error.code === 'P0001' && error.message === 'PF_DELETION_ACCOUNT_GONE'
    ? { kind: 'account_gone' } : { kind: 'failed' };
}
export function resolveStatus(fence: StatusFence, lookup: Lookup = 'error'): Resolution & { previous: string | null } {
  if (fence.kind === 'account_gone') return { ...finish(null, deleted()), previous: null };
  if (fence.kind !== 'fenced') return { ...finish(null, unknown()), previous: null };
  const previous = fence.previous === null ? null : canonicalUuid(fence.previous);
  const account: AccountResult = lookup === 'gone' ? deleted() : lookup === 'exists' ? { status: 200, code: 'not_deleted' } : unknown();
  return { ...finish(previous === null ? null : 'not_committed', account), previous };
}

// One byte representation for all senders. Transport envelope (from/to/subject) must
// also be fixed by the adapter; this helper does not claim Resend delivery/dedup proof.
export const LEDGER_MAX_ATTEMPTS = 3;
export type LedgerInput = { userId: string; kind: 'account_deleted' }
  | { userId: string; requestId: string; kind: 'intent' | 'committed' | 'not_committed' };
export type LedgerMessage = { key: string; body: string };
function canonicalUuid(value: string): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    || value === '00000000-0000-0000-0000-000000000000') throw new Error('Invalid ledger identity');
  return value.toLowerCase();
}
export function ledgerMessage(input: LedgerInput): LedgerMessage {
  const user = canonicalUuid(input.userId);
  if (input.kind === 'account_deleted') {
    if ('requestId' in input) throw new Error('Account message cannot name a generation');
    return { key: `account-deleted-${user}`, body: JSON.stringify({ user_id: user, kind: 'account_deleted' }) };
  }
  if (input.kind !== 'intent' && input.kind !== 'committed' && input.kind !== 'not_committed') throw new Error('Invalid ledger kind');
  const request = canonicalUuid(input.requestId);
  return { key: `${input.kind === 'intent' ? 'intent' : 'outcome'}-${request}`,
    body: JSON.stringify({ user_id: user, request_id: request, kind: input.kind }) };
}
export function operatorOutcomeMessage(userId: string, requestId: string, kind: 'committed' | 'not_committed', n: number): LedgerMessage {
  if (!Number.isSafeInteger(n) || n < 1) throw new Error('Invalid operator resolution number');
  if (kind !== 'committed' && kind !== 'not_committed') throw new Error('Invalid operator outcome');
  const message = ledgerMessage({ userId, requestId, kind });
  return { key: `${message.key}-op-${n}`, body: message.body };
}
