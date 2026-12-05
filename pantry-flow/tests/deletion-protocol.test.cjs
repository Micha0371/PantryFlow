const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const protocol = () => load('supabase/functions/delete-account/protocol.ts');
const U = 'ABCDEFAB-1234-4234-8234-ABCDEFABCDEF';
const G = 'FEDCBAFE-5678-4678-8678-FEDCBAFEDCBA';
const u = U.toLowerCase(), g = G.toLowerCase();
const error = (code, message, details = null) => ({ data: null, error: { code, message, details } });

// Expected values below are the specification's two independent layers, not a
// second implementation of the classifier or a replay of another test's state.
test('only the exact successful own RPC envelope proves committed', () => {
  const p = protocol();
  assert.deepEqual(p.classifyDeleteRpc({ data: 'deleted', error: null }), { kind: 'deleted' });
  assert.deepEqual(p.resolveDelete({ rpc: p.classifyDeleteRpc({ data: 'deleted', error: null }) }), {
    generation: 'committed', account: { status: 200, code: 'deleted' }, accountDeleted: true,
  });
  for (const raw of ['deleted', null, {}, { data: 'deleted' }, { data: 'ok', error: null },
    { data: 'deleted', error: { code: 'P0001', message: 'PF_DELETION_STALE' } }]) {
    assert.deepEqual(p.classifyDeleteRpc(raw), { kind: 'unknown' });
  }
});

test('every P0001 own-RPC rejection keeps not_committed after failed fence and lookup', () => {
  const p = protocol();
  for (const message of ['PF_DELETION_STALE', 'PF_DELETION_PAUSED', 'PF_DELETION_INELIGIBLE',
    'PF_DELETION_CALL_BUSY', 'PF_DELETION_CALL_STALE', 'PF_DELETION_UNSUPPORTED_ISOLATION',
    'unknown server exception']) {
    const result = p.resolveDelete({ rpc: p.classifyDeleteRpc(error('P0001', message)), fence: 'failed', lookup: 'error' });
    assert.deepEqual(result, { generation: 'not_committed', account: { status: 503, code: 'unknown' }, accountDeleted: false });
  }
});

test('timeouts, raw FK errors, misleading prefix text and unparsable responses never prove rollback or deletion', () => {
  const p = protocol();
  for (const code of ['57014', '55P03', '23503', 'XX001', undefined]) {
    const rpc = p.classifyDeleteRpc(error(code, 'PF_DELETION_ACCOUNT_GONE', 'sensitive provider detail'));
    assert.deepEqual(rpc, { kind: 'unknown' });
    assert.deepEqual(p.resolveDelete({ rpc, fence: 'failed', lookup: 'gone' }), {
      generation: null, account: { status: 503, code: 'unknown' }, accountDeleted: false,
    });
  }
});

test('ambiguous RPC matrix attributes only generations replaced while their row existed', () => {
  const p = protocol();
  const cases = [
    ['fenced_own', 'exists', 'not_committed', 500, 'not_deleted', false],
    ['fenced_own', 'gone', 'not_committed', 200, 'deleted', true],
    ['fenced_own', 'error', 'not_committed', 503, 'unknown', false],
    ['superseded', 'exists', 'not_committed', 409, 'superseded', false],
    ['superseded', 'gone', 'not_committed', 200, 'deleted', true],
    ['superseded', 'error', 'not_committed', 503, 'unknown', false],
    ['gone', 'exists', null, 503, 'unknown', false],
    ['gone', 'gone', null, 200, 'deleted', true],
    ['gone', 'error', null, 503, 'unknown', false],
    ['failed', 'exists', null, 503, 'unknown', false],
    ['failed', 'gone', null, 503, 'unknown', false],
    ['failed', 'error', null, 503, 'unknown', false],
  ];
  for (const [fence, lookup, generation, status, code, accountDeleted] of cases) {
    assert.deepEqual(p.resolveDelete({ rpc: { kind: 'unknown' }, fence, lookup }), {
      generation, account: { status, code }, accountDeleted,
    }, `${fence}/${lookup}`);
  }
});

test('definitive STALE uses lookup without fencing and never says account not_deleted', () => {
  const p = protocol(), rpc = p.classifyDeleteRpc(error('P0001', 'PF_DELETION_STALE'));
  for (const [lookup, status, code, accountDeleted] of [
    ['exists', 409, 'superseded', false], ['gone', 200, 'deleted', true], ['error', 503, 'unknown', false],
  ]) {
    assert.deepEqual(p.resolveDelete({ rpc, fence: 'fenced_own', lookup }), {
      generation: 'not_committed', account: { status, code }, accountDeleted,
    });
  }
});

test('PAUSED and every eligible refusal retain their specified response only after own fence plus positive lookup', () => {
  const p = protocol();
  assert.deepEqual(p.resolveDelete({ rpc: p.classifyDeleteRpc(error('P0001', 'PF_DELETION_PAUSED')), fence: 'fenced_own', lookup: 'exists' }), {
    generation: 'not_committed', account: { status: 503, code: 'maintenance' }, accountDeleted: false,
  });
  for (const detail of ['no_household', 'multiple_households', 'extra_members', 'membership_mismatch', 'foreign_attribution']) {
    const rpc = p.classifyDeleteRpc(error('P0001', 'PF_DELETION_INELIGIBLE', detail));
    assert.deepEqual(p.resolveDelete({ rpc, fence: 'fenced_own', lookup: 'exists' }).account, { status: 409, code: detail });
    assert.deepEqual(p.resolveDelete({ rpc, fence: 'superseded', lookup: 'exists' }).account, { status: 409, code: 'superseded' });
    assert.deepEqual(p.resolveDelete({ rpc, fence: 'fenced_own', lookup: 'gone' }).account, { status: 200, code: 'deleted' });
  }
});

test('unrecognized provider eligibility details are never reflected in app responses', () => {
  const p = protocol(), secret = 'synthetic@example.test Bearer synthetic-token';
  const rpc = p.classifyDeleteRpc(error('P0001', 'PF_DELETION_INELIGIBLE', secret));
  assert.deepEqual(rpc, { kind: 'definitive', reason: 'other' });
  const result = p.resolveDelete({ rpc, fence: 'fenced_own', lookup: 'exists' });
  assert.deepEqual(result.account, { status: 500, code: 'not_deleted' });
  assert.ok(!JSON.stringify(result).includes(secret));
  assert.deepEqual(p.resolvePreDispatch({ refusal: { kind: 'ineligible', eligibility: secret }, fence: 'fenced_own', lookup: 'exists' }).account,
    { status: 503, code: 'unknown' });
});

test('generation proof is monotonic across later lookup and fence failures; contradictions fail closed', () => {
  const p = protocol();
  assert.equal(p.mergeGeneration('not_committed', null), 'not_committed');
  assert.equal(p.mergeGeneration('committed', null), 'committed');
  assert.equal(p.mergeGeneration(null, 'not_committed'), 'not_committed');
  assert.throws(() => p.mergeGeneration('committed', 'not_committed'), /Contradictory/);
  assert.throws(() => p.resolveDelete({ rpc: { kind: 'deleted' }, priorGeneration: 'not_committed' }), /Contradictory/);
  assert.throws(() => p.mergeGeneration('superseded', null), /Invalid/);
  assert.deepEqual(p.resolveDelete({ rpc: { kind: 'unknown' }, fence: 'failed', lookup: 'error', priorGeneration: 'not_committed' }), {
    generation: 'not_committed', account: { status: 503, code: 'unknown' }, accountDeleted: false,
  });
});

test('no dispatch or failed intent alone is not generation proof; predispatch uses the same fence safety', () => {
  const p = protocol();
  for (const refusal of [{ kind: 'intent_not_accepted' }, { kind: 'ineligible', eligibility: 'extra_members' }]) {
    assert.deepEqual(p.resolvePreDispatch({ refusal, fence: 'failed', lookup: 'exists' }), {
      generation: null, account: { status: 503, code: 'unknown' }, accountDeleted: false,
    });
    assert.deepEqual(p.resolvePreDispatch({ refusal, fence: 'gone', lookup: 'gone' }), {
      generation: null, account: { status: 200, code: 'deleted' }, accountDeleted: true,
    });
    assert.deepEqual(p.resolvePreDispatch({ refusal, fence: 'superseded', lookup: 'error' }), {
      generation: 'not_committed', account: { status: 503, code: 'unknown' }, accountDeleted: false,
    });
  }
  assert.deepEqual(p.resolvePreDispatch({ refusal: { kind: 'intent_not_accepted' }, fence: 'fenced_own', lookup: 'exists' }).account,
    { status: 503, code: 'try_later' });
  assert.deepEqual(p.resolvePreDispatch({ refusal: { kind: 'ineligible', eligibility: 'extra_members' }, fence: 'fenced_own', lookup: 'exists' }).account,
    { status: 409, code: 'extra_members' });
});

test('fence classifiers deny malformed and contradictory success envelopes', () => {
  const p = protocol();
  for (const value of ['fenced_own', 'superseded', 'gone']) assert.equal(p.classifyOwnFence({ data: value, error: null }), value);
  for (const value of ['fenced_own', {}, { data: 'fenced_own' }, error('P0001', 'fenced_own'),
    { data: 'superseded', error: { code: '55P03' } }]) assert.equal(p.classifyOwnFence(value), 'failed');
  assert.deepEqual(p.resolveDelete({ rpc: { kind: 'unknown' }, fence: 'unrecognized', lookup: 'gone' }).account, { status: 503, code: 'unknown' });
  assert.deepEqual(p.resolveDelete({ rpc: { kind: 'unknown' }, fence: 'fenced_own', lookup: 'unrecognized' }).account, { status: 503, code: 'unknown' });
});

test('status translation recognizes exact account-gone exception and never matches raw FK message text', () => {
  const p = protocol();
  assert.deepEqual(p.classifyStatusFence(error('P0001', 'PF_DELETION_ACCOUNT_GONE')), { kind: 'account_gone' });
  for (const raw of [error('23503', 'PF_DELETION_ACCOUNT_GONE'), error('P0001', 'PF_DELETION_ACCOUNT_GONE_suffix'),
    { data: G, error: { code: 'P0001', message: 'PF_DELETION_ACCOUNT_GONE' } }, { data: 'not-a-uuid', error: null }]) {
    assert.deepEqual(p.classifyStatusFence(raw), { kind: 'failed' });
  }
  assert.deepEqual(p.classifyStatusFence({ data: G, error: null }), { kind: 'fenced', previous: g });
  assert.deepEqual(p.classifyStatusFence({ data: null, error: null }), { kind: 'fenced', previous: null });
});

test('status previous generation keeps proof despite lookup failure; placeholders never emit a generation outcome', () => {
  const p = protocol();
  assert.deepEqual(p.resolveStatus({ kind: 'fenced', previous: G }, 'error'), {
    previous: g, generation: 'not_committed', account: { status: 503, code: 'unknown' }, accountDeleted: false,
  });
  assert.deepEqual(p.resolveStatus({ kind: 'fenced', previous: null }, 'exists'), {
    previous: null, generation: null, account: { status: 200, code: 'not_deleted' }, accountDeleted: false,
  });
  assert.deepEqual(p.resolveStatus({ kind: 'account_gone' }), {
    previous: null, generation: null, account: { status: 200, code: 'deleted' }, accountDeleted: true,
  });
  assert.deepEqual(p.resolveStatus({ kind: 'failed' }, 'gone'), {
    previous: null, generation: null, account: { status: 503, code: 'unknown' }, accountDeleted: false,
  });
});

test('canonical ledger bytes and exact keys ignore input order, case and sender-specific extras', () => {
  const p = protocol();
  const one = p.ledgerMessage({ userId: U, requestId: G, kind: 'intent', timestamp: 'must not be emitted' });
  const two = p.ledgerMessage({ kind: 'intent', requestId: g, userId: u });
  assert.deepEqual(one, two);
  assert.equal(one.key, `intent-${g}`);
  assert.equal(one.body, `{"user_id":"${u}","request_id":"${g}","kind":"intent"}`);
  assert.equal(p.LEDGER_MAX_ATTEMPTS, 3);
  const account = p.ledgerMessage({ userId: U, kind: 'account_deleted' });
  assert.equal(account.key, `account-deleted-${u}`);
  assert.equal(account.body, `{"user_id":"${u}","kind":"account_deleted"}`);
  assert.deepEqual(Object.keys(JSON.parse(account.body)), ['user_id', 'kind']);
});

test('competing stale-handler and status resolvers produce byte-identical not_committed outcomes', () => {
  const p = protocol();
  const own = p.resolveDelete({ rpc: p.classifyDeleteRpc(error('P0001', 'PF_DELETION_STALE')), lookup: 'gone' });
  const status = p.resolveStatus({ kind: 'fenced', previous: G }, 'error');
  assert.equal(own.generation, 'not_committed');
  assert.equal(status.generation, 'not_committed');
  assert.deepEqual(p.ledgerMessage({ userId: U, requestId: G, kind: own.generation }),
    p.ledgerMessage({ requestId: status.previous, kind: status.generation, userId: u }));
  assert.equal(p.ledgerMessage({ userId: U, requestId: G, kind: own.generation }).key, `outcome-${g}`);
});

test('ambiguous-then-gone produces account evidence without falsely attributing committed or not_committed', () => {
  const p = protocol();
  const uncertain = p.resolveDelete({ rpc: { kind: 'unknown' }, fence: 'gone', lookup: 'gone' });
  assert.equal(uncertain.generation, null);
  assert.equal(uncertain.accountDeleted, true);
  const definitive = p.resolveDelete({ rpc: p.classifyDeleteRpc(error('P0001', 'PF_DELETION_STALE')), lookup: 'gone' });
  assert.equal(definitive.generation, 'not_committed');
  assert.equal(definitive.accountDeleted, true);
});

test('later operator outcome suffix is explicit, bounded and never changes payload bytes', () => {
  const p = protocol();
  const normal = p.ledgerMessage({ userId: U, requestId: G, kind: 'not_committed' });
  assert.deepEqual(p.operatorOutcomeMessage(U, G, 'not_committed', 2), { key: `outcome-${g}-op-2`, body: normal.body });
  for (const n of [undefined, 0, -1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => p.operatorOutcomeMessage(U, G, 'not_committed', n), /Invalid/);
  }
  assert.throws(() => p.operatorOutcomeMessage(U, G, 'superseded', 1), /Invalid/);
});

test('ledger rejects non-UUID targets, generation-free outcomes and account messages naming a generation', () => {
  const p = protocol();
  for (const userId of ['', 'synthetic@example.test', '00000000-0000-0000-0000-000000000000']) {
    assert.throws(() => p.ledgerMessage({ userId, requestId: G, kind: 'intent' }), /Invalid ledger identity/);
  }
  assert.throws(() => p.ledgerMessage({ userId: U, kind: 'committed' }), /Invalid ledger identity/);
  assert.throws(() => p.ledgerMessage({ userId: U, requestId: G, kind: 'account_deleted' }), /cannot name a generation/);
  assert.throws(() => p.ledgerMessage({ userId: U, requestId: G, kind: 'superseded' }), /Invalid ledger kind/);
});
