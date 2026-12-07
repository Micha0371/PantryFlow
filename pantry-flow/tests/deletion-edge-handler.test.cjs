const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const handler = () => load('supabase/functions/delete-account/handler.ts');

const NOW = Date.UTC(2026, 11, 5, 12, 0, 0);
const S = NOW / 1000;
const ISS = 'https://project.example/auth/v1';
const U = 'abcdefab-1234-4234-8234-abcdefabcdef';
const G = 'fedcbafe-5678-4678-8678-fedcbafedcba';
const P = '11111111-2222-4333-8444-555555555555';
const CALL = '99999999-8888-4777-8666-555555555555';
const TICKET = '12121212-3434-4545-8656-787878787878';
const SESSION = '0a0a0a0a-0b0b-4c0c-8d0d-0e0e0e0e0e0e';
const JWT = 'aaa.bbb.ccc';
const SECRET_EMAIL = 'someone@example.test';
const claims = (over = {}) => ({
  iss: ISS, aud: 'authenticated', role: 'authenticated', exp: S + 3600, is_anonymous: false, sub: U, session_id: SESSION,
  email: SECRET_EMAIL, amr: [{ method: 'password', timestamp: S - 10 }], ...over,
});
const ok = (data) => ({ data, error: null });
const fail = (message, details = null, code = 'P0001') => ({ data: null, error: { code, message, details } });
const intentKey = `intent-${G}`, outcomeKey = `outcome-${G}`, accountKey = `account-deleted-${U}`;

// A scripted world: every dependency is recorded, nothing is shared between tests.
function world({ script = {}, claimsOver, getUser, lookup = 'exists', ledger = () => 'accepted', now = () => NOW } = {}) {
  const w = { calls: [], sent: [], logs: [], lookups: 0, events: [], bg: [] };
  const defaults = {
    pf_deletion_call_claim: () => ok([{ kind: 'acquired', call_id: CALL, expires_at: 'x' }]),
    pf_deletion_call_release: () => ok('released'),
    pf_deletion_issue_ticket: () => ok([{ ticket: TICKET, previous: null }]),
    pf_deletion_admit: () => ok(G),
    pf_deletion_eligibility: () => ok(null),
    pf_delete_own_account: () => ok('deleted'),
    pf_deletion_fence: () => ok(null),
    pf_deletion_fence_own: () => ok('fenced_own'),
  };
  w.deps = {
    issuer: ISS, now,
    verifyToken: async () => claims(claimsOver),
    getUser: getUser ?? (async () => ({ id: U })),
    rpc: async (name, args) => {
      w.calls.push({ name, args }); w.events.push(name);
      const v = Object.hasOwn(script, name) ? script[name] : defaults[name];
      const r = typeof v === 'function' ? v(args, w) : v;
      if (r instanceof Error) throw r;
      return r;
    },
    getUserById: async () => { w.lookups++; const r = typeof lookup === 'function' ? lookup(w) : lookup; if (r instanceof Error) throw r; return r; },
    background: (promise) => { w.events.push('background'); w.bg.push(promise); },
    ledger: { send: async (m) => { w.sent.push(m); w.events.push('send:' + m.key); const r = ledger(m, w); if (r instanceof Error) throw r; return r; } },
    log: (fields) => w.logs.push(fields),
  };
  w.names = () => w.calls.map((c) => c.name);
  w.count = (name) => w.calls.filter((c) => c.name === name).length;
  w.keys = () => w.sent.map((m) => m.key);
  return w;
}
const post = (path, { body, auth = `Bearer ${JWT}`, method = 'POST' } = {}) => new Request(`http://edge.local${path}`, {
  method, headers: auth === null ? {} : { Authorization: auth }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
});
const call = async (w, path, init) => {
  const response = await handler().handle(post(path, init), w.deps);
  // The response is complete here; background work (post-decision ledger sends) settles afterwards.
  w.atResponse = { sent: w.sent.length, events: [...w.events] };
  await Promise.all(w.bg);
  return { status: response.status, body: await response.json() };
};
const expectReq = (w, status, code, init = { body: { ticket: TICKET } }) => call(w, '/delete-account/request', init).then((r) => {
  assert.deepEqual([r.status, r.body.code], [status, code]); return r;
});

test('routing: only POST /ticket, /request and /status exist, and unknown routes touch nothing', async () => {
  for (const [path, method] of [['/delete-account', 'POST'], ['/delete-account/other', 'POST'], ['/delete-account/ticket/x', 'POST'],
    ['/delete-account/ticket', 'GET'], ['/delete-account/request', 'PUT'], ['/delete-account/status', 'DELETE']]) {
    const w = world();
    const r = await call(w, path, { method, body: method === 'POST' ? {} : undefined });
    assert.deepEqual([r.status, r.body], [404, { code: 'not_found' }], `${method} ${path}`);
    assert.deepEqual(w.calls, []);
  }
  // Both the gateway-prefixed and the bare path are served.
  assert.equal((await call(world(), '/ticket', { body: {} })).status, 200);
  assert.equal((await call(world(), '/delete-account/ticket', { body: {} })).status, 200);
});

test('D01/D02: an unauthenticated or stale caller reaches no RPC, no ledger and no lookup', async () => {
  for (const [path, init, code] of [
    ['/ticket', { auth: null }, 'unauthenticated'], ['/status', { auth: 'bearer aaa.bbb.ccc' }, 'unauthenticated'],
    ['/request', { auth: 'Basic aaa.bbb.ccc', body: { ticket: TICKET } }, 'unauthenticated'],
  ]) {
    const w = world();
    const r = await call(w, path, init);
    assert.deepEqual([r.status, r.body.code], [401, code]);
    assert.deepEqual([w.calls, w.sent, w.lookups], [[], [], 0]);
  }
  const stale = world({ claimsOver: { amr: [{ method: 'password', timestamp: S - 301 }] } });
  await expectReq(stale, 401, 'not_fresh');
  assert.deepEqual([stale.calls, stale.sent], [[], []]);
  // Ticket and status need no fresh password: a stale session still works.
  assert.equal((await call(world({ claimsOver: { amr: [] } }), '/ticket', { body: {} })).status, 200);
  assert.equal((await call(world({ claimsOver: { amr: [] } }), '/status')).status, 200);
});

test('D04: any body field other than ticket is refused before the gate is claimed', async () => {
  for (const extra of [{ ticket: TICKET, user_id: U }, { ticket: TICKET, email: SECRET_EMAIL }, { user_id: U }, { ticket: TICKET, ticket2: 'x' }]) {
    const w = world();
    await expectReq(w, 400, 'unexpected_field', { body: extra });
    assert.deepEqual(w.calls, []);
  }
  for (const body of [{ user_id: U }, { ticket: TICKET }]) {
    for (const path of ['/ticket', '/status']) {
      const w = world();
      const r = await call(w, path, { body });
      assert.deepEqual([r.status, r.body.code], [400, 'unexpected_field'], path);
      assert.deepEqual(w.calls, []);
    }
  }
  for (const body of ['', '{}']) assert.equal((await call(world(), '/ticket', { body })).status, 200);
  for (const body of [undefined, '', 'not json', '[]', '"x"', 'null', '{"ticket":7}', '{"ticket":"nope"}', '{}']) {
    const w = world();
    await expectReq(w, 400, 'bad_request', { body });
    assert.deepEqual(w.calls, []);
  }
});

test('gate: busy, stale, errored or unreadable claims are try_later and never reach another RPC', async () => {
  for (const [name, claim] of [
    ['busy', ok([{ kind: 'busy', call_id: null }])], ['empty', ok([])], ['null data', ok(null)], ['unknown kind', ok([{ kind: 'x', call_id: CALL }])],
    ['acquired without id', ok([{ kind: 'acquired', call_id: null }])], ['db error', fail('PF_DELETION_CALL_BUSY')],
    ['transport', new Error('reset')], ['error with data', { data: [{ kind: 'acquired', call_id: CALL }], error: { code: '57014' } }],
  ]) {
    for (const [path, init] of [['/ticket', { body: {} }], ['/status'], ['/request', { body: { ticket: TICKET } }]]) {
      const w = world({ script: { pf_deletion_call_claim: claim } });
      const r = await call(w, path, init);
      assert.deepEqual([r.status, r.body], [503, { code: 'try_later' }], `${name} ${path}`);
      assert.deepEqual(w.names(), ['pf_deletion_call_claim'], `${name} ${path}`);
      assert.deepEqual(w.sent, []);
    }
  }
});

test('gate: the claim comes first and only the own call id is released, even when the work throws', async () => {
  const w = world();
  await expectReq(w, 200, 'deleted');
  assert.equal(w.names()[0], 'pf_deletion_call_claim');
  assert.deepEqual(w.calls.at(-1), { name: 'pf_deletion_call_release', args: { p_user: U, p_call: CALL } });
  for (const c of w.calls.slice(1, -1)) {
    assert.equal(c.args.p_call === undefined || c.args.p_call === CALL, true, c.name);
    assert.equal(c.args.p_user, U);
  }
  // An unexpected exception inside the work still releases and answers 500.
  const broken = world({ script: { pf_deletion_fence: () => ok(P) }, lookup: () => { throw new TypeError('boom'); } });
  broken.deps.ledger = { send: () => { throw new TypeError('sync boom'); } };
  const r = await call(broken, '/status');
  assert.equal(r.status, 503);
  assert.equal(broken.count('pf_deletion_call_release'), 1);
  const crashed = world();
  crashed.deps.getUserById = () => { throw new TypeError('x'); };
  crashed.deps.ledger = { send: () => { throw new TypeError('x'); } };
  const c = await call(crashed, '/request', { body: { ticket: TICKET } });
  assert.equal(c.status, 503);
  assert.equal(crashed.count('pf_deletion_call_release'), 1);
});

test('gate: a failed release is logged by code only and never changes the answer', async () => {
  for (const release of [fail('x', null, '57014'), new Error('down'), ok('busy'), ok(null)]) {
    const w = world({ script: { pf_deletion_call_release: release } });
    const r = await call(w, '/ticket', { body: {} });
    assert.deepEqual([r.status, r.body], [200, { code: 'ticket', ticket: TICKET }]);
    assert.ok(w.logs.some((l) => l.code === 'release_failed'));
    assert.deepEqual(w.logs.at(-1).code, 'ticket');
  }
  // 'stale' is the normal result after a successful delete (the trigger removes the slot).
  const w = world({ script: { pf_deletion_call_release: ok('stale') } });
  await expectReq(w, 200, 'deleted');
  assert.equal(w.logs.some((l) => l.code === 'release_failed'), false);
});

test('gate: account_gone is already_deleted for ticket and request, deleted for status', async () => {
  const gone = { pf_deletion_call_claim: ok([{ kind: 'account_gone', call_id: null }]) };
  for (const [path, init] of [['/ticket', { body: {} }], ['/request', { body: { ticket: TICKET } }]]) {
    const w = world({ script: gone });
    const r = await call(w, path, init);
    assert.deepEqual([r.status, r.body.code], [410, 'already_deleted']);
    assert.deepEqual(w.names(), ['pf_deletion_call_claim']);
  }
  const w = world({ script: gone });
  const r = await call(w, '/status');
  assert.deepEqual([r.status, r.body.code], [200, 'deleted']);
  assert.deepEqual(w.keys(), [accountKey]);
});

test('/ticket returns the ticket or the mapped admission error', async () => {
  const w = world();
  assert.deepEqual(await call(w, '/ticket', { body: {} }), { status: 200, body: { code: 'ticket', ticket: TICKET } });
  assert.deepEqual(w.calls[1], { name: 'pf_deletion_issue_ticket', args: { p_user: U, p_call: CALL } });
  for (const [message, status, code] of [['PF_DELETION_IN_PROGRESS', 409, 'in_progress'], ['PF_DELETION_PAUSED', 503, 'maintenance'],
    ['PF_DELETION_ACCOUNT_GONE', 410, 'already_deleted'], ['PF_DELETION_CALL_BUSY', 503, 'try_later'], ['something else', 503, 'try_later']]) {
    const r = await call(world({ script: { pf_deletion_issue_ticket: fail(message) } }), '/ticket', { body: {} });
    assert.deepEqual([r.status, r.body.code], [status, code], message);
  }
  for (const bad of [ok('not-a-uuid'), ok(null), new Error('x'), fail('x', null, '57014'), { data: TICKET, error: { code: 'P0001' } }]) {
    assert.deepEqual((await call(world({ script: { pf_deletion_issue_ticket: bad } }), '/ticket', { body: {} })).body, { code: 'try_later' });
  }
});

test('admission errors map to their responses and dispatch nothing', async () => {
  for (const [message, status, code] of [['PF_DELETION_RATE_LIMITED', 429, 'rate_limited'], ['PF_DELETION_IN_PROGRESS', 409, 'in_progress'],
    ['PF_DELETION_REAUTHENTICATE', 401, 'reauthenticate'], ['PF_DELETION_PAUSED', 503, 'maintenance'],
    ['PF_DELETION_ACCOUNT_GONE', 410, 'already_deleted'], ['PF_DELETION_CALL_STALE', 503, 'try_later'], ['unknown', 503, 'try_later']]) {
    const w = world({ script: { pf_deletion_admit: fail(message) } });
    await expectReq(w, status, code);
    assert.equal(w.count('pf_delete_own_account'), 0);
    assert.deepEqual(w.sent, [], 'no generation exists, so no ledger message');
    assert.equal(w.count('pf_deletion_fence_own'), 0);
  }
  for (const bad of [ok('nope'), ok(null), new Error('x'), fail('x', null, '57014')]) {
    const w = world({ script: { pf_deletion_admit: bad } });
    await expectReq(w, 503, 'try_later');
    assert.equal(w.count('pf_delete_own_account'), 0);
  }
  const w = world();
  await call(w, '/request', { body: { ticket: TICKET.toUpperCase() } });
  assert.deepEqual(w.calls[1], { name: 'pf_deletion_admit', args: { p_user: U, p_ticket: TICKET, p_call: CALL } });
});

test('D19: the intent is accepted before the one destructive RPC, and its refusal fences instead of dispatching', async () => {
  const order = [];
  const w = world({
    ledger: (m) => { order.push(`ledger:${m.key}`); return 'accepted'; },
    script: {
      pf_deletion_admit: () => { order.push('admit'); return ok(G); },
      pf_deletion_eligibility: () => { order.push('eligibility'); return ok(null); },
      pf_delete_own_account: () => { order.push('delete'); return ok('deleted'); },
    },
  });
  await expectReq(w, 200, 'deleted');
  assert.deepEqual(order, ['admit', `ledger:${intentKey}`, 'eligibility', 'delete', `ledger:${outcomeKey}`, `ledger:${accountKey}`]);
  assert.deepEqual(w.sent[0], { key: intentKey, body: JSON.stringify({ user_id: U, request_id: G, kind: 'intent' }) });
  assert.deepEqual(w.sent[1], { key: outcomeKey, body: JSON.stringify({ user_id: U, request_id: G, kind: 'committed' }) });
  assert.deepEqual(w.sent[2], { key: accountKey, body: JSON.stringify({ user_id: U, kind: 'account_deleted' }) });
  assert.deepEqual(w.calls.find((c) => c.name === 'pf_delete_own_account').args, { p_user: U, p_request: G, p_call: CALL });

  // Not accepted (failed or thrown): fence g, answer from the pre-dispatch table, never dispatch.
  for (const refuse of [() => 'failed', () => new Error('network')]) {
    for (const [fence, lookup, status, code, generationOutcome, accountDeleted] of [
      ['fenced_own', 'exists', 503, 'try_later', true, false], ['superseded', 'exists', 409, 'superseded', true, false],
      ['gone', 'exists', 503, 'unknown', false, false], ['fenced_own', 'gone', 200, 'deleted', true, true],
      ['fenced_own', 'error', 503, 'unknown', true, false], ['failed', 'exists', 503, 'unknown', false, false],
    ]) {
      const x = world({ ledger: (m) => m.key === intentKey ? refuse() : 'failed', lookup,
        script: { pf_deletion_fence_own: fence === 'failed' ? fail('x', null, '55P03') : ok(fence) } });
      const r = await expectReq(x, status, code);
      assert.equal(x.count('pf_delete_own_account'), 0, 'nothing is dispatched without an intent');
      assert.equal(x.count('pf_deletion_eligibility'), 0);
      assert.deepEqual(x.calls.find((c) => c.name === 'pf_deletion_fence_own').args, { p_user: U, p_request: G });
      assert.deepEqual(x.keys().slice(1), [...(generationOutcome ? [outcomeKey] : []), ...(accountDeleted ? [accountKey] : [])], `${fence}/${lookup}`);
      assert.equal(r.body.ticket, undefined);
    }
  }
  // The not_committed body is the one the intent paired with.
  const n = world({ ledger: (m) => m.key === intentKey ? 'failed' : 'accepted' });
  await expectReq(n, 503, 'try_later');
  assert.equal(n.sent[1].body, JSON.stringify({ user_id: U, request_id: G, kind: 'not_committed' }));
});

test('missing ledger configuration is a refused intent: nothing is dispatched', async () => {
  const { createLedger } = load('supabase/functions/delete-account/ledger.ts');
  const w = world();
  w.deps.ledger = createLedger({ fetch: async () => { throw new Error('must not be called'); } });
  await expectReq(w, 503, 'try_later');
  assert.equal(w.count('pf_delete_own_account'), 0);
});

test('eligibility pre-check: each code refuses with 409 after fencing g, an unreadable answer is try_later', async () => {
  for (const code of ['no_household', 'multiple_households', 'extra_members', 'membership_mismatch', 'foreign_attribution']) {
    const w = world({ script: { pf_deletion_eligibility: ok(code) } });
    await expectReq(w, 409, code);
    assert.equal(w.count('pf_delete_own_account'), 0);
    assert.equal(w.count('pf_deletion_fence_own'), 1);
    assert.deepEqual(w.keys(), [intentKey, outcomeKey]);
    assert.equal(JSON.parse(w.sent[1].body).kind, 'not_committed');
  }
  for (const bad of [ok('invented_code'), ok(7), fail('PF_DELETION_CALL_STALE'), new Error('x')]) {
    const w = world({ script: { pf_deletion_eligibility: bad } });
    await expectReq(w, 503, 'try_later');
    assert.equal(w.count('pf_delete_own_account'), 0);
    assert.equal(w.count('pf_deletion_fence_own'), 1);
  }
  // Ineligible plus superseded or gone follows the same pre-dispatch table.
  const superseded = world({ script: { pf_deletion_eligibility: ok('extra_members'), pf_deletion_fence_own: ok('superseded') } });
  await expectReq(superseded, 409, 'superseded');
  const gone = world({ script: { pf_deletion_eligibility: ok('extra_members'), pf_deletion_fence_own: ok('gone') }, lookup: 'gone' });
  await expectReq(gone, 200, 'deleted');
  assert.deepEqual(gone.keys(), [intentKey, accountKey]);
});

// The section 5.1 mapping table, row by row, through handle() and fake deps.
const rpcRows = {
  deleted: ok('deleted'),
  stale: fail('PF_DELETION_STALE'),
  paused: fail('PF_DELETION_PAUSED'),
  ineligible: fail('PF_DELETION_INELIGIBLE', 'extra_members'),
  timeout: fail('canceling statement', null, '57014'),
  reset: new Error('ECONNRESET'),
  unparsable: { data: 'garbage', error: null },
  callBusy: fail('PF_DELETION_CALL_BUSY'),
};
const ownFence = { fenced_own: ok('fenced_own'), superseded: ok('superseded'), gone: ok('gone'), failed: fail('lock timeout', null, '55P03') };
const definitive = (rpc) => {
  const own = rpc === 'paused' ? [503, 'maintenance'] : [409, 'extra_members'];
  return [
    [rpc, 'fenced_own', 'exists', ...own, 'not_committed', false], [rpc, 'fenced_own', 'gone', 200, 'deleted', 'not_committed', true],
    [rpc, 'fenced_own', 'error', 503, 'unknown', 'not_committed', false], [rpc, 'superseded', 'exists', 409, 'superseded', 'not_committed', false],
    [rpc, 'superseded', 'gone', 200, 'deleted', 'not_committed', true], [rpc, 'superseded', 'error', 503, 'unknown', 'not_committed', false],
    [rpc, 'gone', 'exists', 503, 'unknown', 'not_committed', false], [rpc, 'gone', 'gone', 200, 'deleted', 'not_committed', true],
    [rpc, 'failed', 'exists', 503, 'unknown', 'not_committed', false], [rpc, 'failed', 'gone', 503, 'unknown', 'not_committed', false],
  ];
};
// Ambiguous results: generation evidence only from a fence that returned fenced_own or superseded.
const ambiguous = (rpc, proofWhenFenceFailed) => [
  [rpc, 'fenced_own', 'exists', 500, 'not_deleted', 'not_committed', false], [rpc, 'fenced_own', 'gone', 200, 'deleted', 'not_committed', true],
  [rpc, 'fenced_own', 'error', 503, 'unknown', 'not_committed', false], [rpc, 'superseded', 'exists', 409, 'superseded', 'not_committed', false],
  [rpc, 'superseded', 'gone', 200, 'deleted', 'not_committed', true], [rpc, 'superseded', 'error', 503, 'unknown', 'not_committed', false],
  [rpc, 'gone', 'exists', 503, 'unknown', proofWhenFenceFailed, false], [rpc, 'gone', 'gone', 200, 'deleted', proofWhenFenceFailed, true],
  [rpc, 'gone', 'error', 503, 'unknown', proofWhenFenceFailed, false], [rpc, 'failed', 'exists', 503, 'unknown', proofWhenFenceFailed, false],
  [rpc, 'failed', 'gone', 503, 'unknown', proofWhenFenceFailed, false], [rpc, 'failed', 'error', 503, 'unknown', proofWhenFenceFailed, false],
];
const mapping = [
  // [rpc, fence, lookup, status, code, generation outcome, account_deleted]
  ['deleted', null, null, 200, 'deleted', 'committed', true],
  ['stale', null, 'gone', 200, 'deleted', 'not_committed', true],
  ['stale', null, 'exists', 409, 'superseded', 'not_committed', false],
  ['stale', null, 'error', 503, 'unknown', 'not_committed', false],
  ...definitive('paused'), ...definitive('ineligible'),
  // A genuine P0001 of the single RPC proves its rollback even for unknown messages (CALL_BUSY).
  ...ambiguous('timeout', null), ...ambiguous('reset', null), ...ambiguous('unparsable', null), ...ambiguous('callBusy', 'not_committed'),
];
test('mapping table: every RPC result x fence x lookup row answers and records exactly the specified outcomes', async () => {
  assert.ok(mapping.length >= 70);
  for (const [rpc, fence, lookup, status, code, generation, accountDeleted] of mapping) {
    const label = `${rpc}/${fence}/${lookup}`;
    const w = world({ lookup: lookup ?? 'error', script: { pf_delete_own_account: rpcRows[rpc], ...(fence ? { pf_deletion_fence_own: ownFence[fence] } : {}) } });
    const r = await expectReq(w, status, code);
    assert.equal(w.count('pf_delete_own_account'), 1, `${label}: exactly one dispatch`);
    const expectedFences = rpc === 'deleted' || rpc === 'stale' ? 0 : 1;
    assert.equal(w.count('pf_deletion_fence_own'), expectedFences, `${label}: fence`);
    assert.deepEqual(w.keys(), [intentKey, ...(generation ? [outcomeKey] : []), ...(accountDeleted ? [accountKey] : [])], label);
    if (generation) assert.equal(JSON.parse(w.sent[1].body).kind, generation, label);
    assert.deepEqual(Object.keys(r.body), ['code'], 'no provider text or ids are reflected');
    assert.equal(w.count('pf_deletion_call_release'), 1);
  }
});

test('mapping detail: a ledger failure after the decision changes nothing, and fence precedes lookup', async () => {
  const failing = world({ ledger: (m) => m.key === intentKey ? 'accepted' : new Error('resend down') });
  await expectReq(failing, 200, 'deleted');
  assert.equal(failing.sent.length, 3, 'every outcome message was still attempted');
  const rejected = world({ ledger: (m) => m.key === intentKey ? 'accepted' : 'failed' });
  await expectReq(rejected, 200, 'deleted');
  const order = [];
  const w = world({ script: { pf_delete_own_account: fail('x', null, '57014'), pf_deletion_fence_own: () => { order.push('fence'); return ok('fenced_own'); } },
    lookup: () => { order.push('lookup'); return 'exists'; } });
  await expectReq(w, 500, 'not_deleted');
  assert.deepEqual(order, ['fence', 'lookup']);
});

test('dispatch counter: no result, fence or lookup combination dispatches more than once per invocation', async () => {
  let dispatched = 0;
  for (const rpc of Object.keys(rpcRows)) {
    for (const fence of Object.keys(ownFence)) {
      for (const lookup of ['exists', 'gone', 'error']) {
        const w = world({ lookup, script: {
          pf_delete_own_account: () => { dispatched++; return rpcRows[rpc]; }, pf_deletion_fence_own: ownFence[fence] } });
        await call(w, '/request', { body: { ticket: TICKET } });
        assert.ok(w.count('pf_delete_own_account') <= 1);
      }
    }
  }
  assert.equal(dispatched, Object.keys(rpcRows).length * 4 * 3);
});

test('/status: FENCE_ALL, then lookup, then the resolver, then ledger messages', async () => {
  const order = [];
  const w = world({ lookup: () => { order.push('lookup'); return 'exists'; },
    script: { pf_deletion_fence: () => { order.push('fence'); return ok(P); } } });
  assert.deepEqual(await call(w, '/status'), { status: 200, body: { code: 'not_deleted' } });
  assert.deepEqual(order, ['fence', 'lookup']);
  assert.deepEqual(w.calls[1], { name: 'pf_deletion_fence', args: { p_user: U, p_call: CALL } });
  assert.deepEqual(w.sent, [{ key: `outcome-${P}`, body: JSON.stringify({ user_id: U, request_id: P, kind: 'not_committed' }) }]);

  for (const [fence, lookup, status, code, keys] of [
    [ok(null), 'exists', 200, 'not_deleted', []], [ok(null), 'gone', 200, 'deleted', [accountKey]], [ok(null), 'error', 503, 'unknown', []],
    [ok(P), 'gone', 200, 'deleted', [`outcome-${P}`, accountKey]], [ok(P), 'error', 503, 'unknown', [`outcome-${P}`]],
    [fail('PF_DELETION_ACCOUNT_GONE'), 'error', 200, 'deleted', [accountKey]],
    [fail('insert violates', null, '23503'), 'gone', 503, 'unknown', []], [fail('PF_DELETION_ACCOUNT_GONE', null, '23503'), 'gone', 503, 'unknown', []],
    [fail('canceling', null, '57014'), 'gone', 503, 'unknown', []], [ok('not-a-uuid'), 'gone', 503, 'unknown', []], [new Error('x'), 'gone', 503, 'unknown', []],
    [{ data: P, error: { code: 'P0001' } }, 'gone', 503, 'unknown', []],
  ]) {
    const x = world({ lookup, script: { pf_deletion_fence: fence } });
    const r = await call(x, '/status');
    assert.deepEqual([r.status, r.body], [status, { code }], JSON.stringify(fence));
    assert.deepEqual(x.keys(), keys, JSON.stringify(fence));
    assert.equal(x.count('pf_delete_own_account') + x.count('pf_deletion_admit'), 0);
  }
  // A fence blocked by the gate is not proof of anything.
  for (const message of ['PF_DELETION_CALL_BUSY', 'PF_DELETION_CALL_STALE']) {
    const x = world({ lookup: 'gone', script: { pf_deletion_fence: fail(message) } });
    assert.deepEqual(await call(x, '/status'), { status: 503, body: { code: 'try_later' } });
    assert.deepEqual(x.sent, []);
  }
});

test('/status: Auth user_not_found means deleted without touching the database; other getUser failures are 401', async () => {
  const w = world({ getUser: async () => 'user_not_found' });
  assert.deepEqual(await call(w, '/status'), { status: 200, body: { code: 'deleted' } });
  assert.deepEqual([w.calls, w.sent, w.lookups], [[], [], 0], 'the ledger outcome is left to the operator');
  for (const getUser of [async () => null, async () => { throw new Error('x'); }]) {
    const x = world({ getUser });
    assert.deepEqual(await call(x, '/status'), { status: 401, body: { code: 'unauthenticated' } });
    assert.deepEqual(x.calls, []);
  }
  for (const [path, init] of [['/ticket', { body: {} }], ['/request', { body: { ticket: TICKET } }]]) {
    const x = world({ getUser: async () => 'user_not_found' });
    assert.deepEqual((await call(x, path, init)).status, 401);
    assert.deepEqual(x.calls, []);
  }
});

test('logging: only request_id, code and ms are logged, and no token, email, user id or ticket text is', async () => {
  const seen = [];
  for (const [path, init, script] of [
    ['/ticket', { body: {} }, {}], ['/status', {}, {}], ['/request', { body: { ticket: TICKET } }, {}],
    ['/request', { body: { ticket: TICKET } }, { pf_delete_own_account: fail('boom with ' + SECRET_EMAIL + ' ' + JWT, SECRET_EMAIL) }],
    ['/request', { auth: `Bearer ${JWT}`, body: { email: SECRET_EMAIL } }, {}],
    ['/ticket', { auth: 'Bearer secret.token.value' }, {}],
  ]) {
    let tick = 0;
    const w = world({ script, now: () => NOW + 5 * tick++ });
    await call(w, path, init);
    seen.push(...w.logs);
    assert.ok(w.logs.length >= 1);
    for (const entry of w.logs) {
      assert.ok(Object.keys(entry).every((k) => ['request_id', 'code', 'ms'].includes(k)), JSON.stringify(entry));
      assert.equal(typeof entry.code, 'string');
      assert.equal(Number.isFinite(entry.ms), true);
    }
  }
  const text = JSON.stringify(seen);
  for (const secret of [JWT, 'secret.token.value', SECRET_EMAIL, U, TICKET, CALL, 'Bearer']) assert.equal(text.includes(secret), false, secret);
  assert.ok(seen.some((l) => l.request_id === G), 'request_id is the generation, once admitted');
  const early = world();
  await call(early, '/ticket', { body: {} });
  assert.equal(Object.hasOwn(early.logs.at(-1), 'request_id'), false);
});

test('refuseConfig: answers 503 try_later and logs exactly the config code with ms 0, never a key', async () => {
  const { refuseConfig } = handler();
  for (const problem of ['missing', 'not_secret_key']) {
    const logs = [];
    const response = refuseConfig(problem, entry => logs.push(entry));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Content-Type'), 'application/json');
    assert.deepEqual(await response.json(), { code: 'try_later' });
    assert.deepEqual(logs, [{ code: 'config_' + problem, ms: 0 }]);
    assert.equal(JSON.stringify(logs).includes('sb_secret_'), false);
  }
});

test('responses never reflect provider text, headers or ids', async () => {
  const w = world({ script: { pf_delete_own_account: fail('relation "secret_table" does not exist ' + SECRET_EMAIL, 'detail') } });
  const r = await call(w, '/request', { body: { ticket: TICKET } });
  assert.equal(JSON.stringify(r).includes('secret_table'), false);
  assert.equal(JSON.stringify(r).includes(SECRET_EMAIL), false);
});

test('F1: post-decision ledger sends run in background after the slot is released, off the response path', async () => {
  // Outcome sends block on a gate that opens only after the response was returned: a handler that
  // awaited them (instead of handing them to background) would never produce a response.
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  const w = world({ ledger: (m) => (m.key === intentKey ? 'accepted' : gate.then(() => 'accepted')) });
  const response = await handler().handle(post('/request', { body: { ticket: TICKET } }), w.deps);
  assert.equal(response.status, 200);
  assert.deepEqual(w.events.filter((e) => e.startsWith('send:')).slice(0, 1), [`send:${intentKey}`]);
  assert.equal(w.bg.length, 1);
  open();
  await Promise.all(w.bg);
  assert.deepEqual(w.keys(), [intentKey, outcomeKey, accountKey]);
  const release = w.events.indexOf('pf_deletion_call_release');
  assert.ok(release > w.events.indexOf('pf_delete_own_account'));
  assert.ok(w.events.indexOf(`send:${outcomeKey}`) > release, 'outcome after release');
  assert.ok(w.events.indexOf(`send:${accountKey}`) > release, 'account_deleted after release');
  assert.ok(w.events.indexOf('background') > release);
  // Every deferred path goes through background: status, refused intent, ineligible, takeover.
  const status = world({ script: { pf_deletion_fence: ok(P) } });
  await call(status, '/status');
  assert.ok(status.events.indexOf(`send:outcome-${P}`) > status.events.indexOf('pf_deletion_call_release'));
  const refused = world({ ledger: () => 'failed' });
  await expectReq(refused, 503, 'try_later');
  assert.ok(refused.events.indexOf(`send:${outcomeKey}`) > refused.events.indexOf('pf_deletion_call_release'));
  // A failing hand-off or a rejecting ledger never changes the response.
  const broken = world();
  broken.deps.background = () => { throw new Error('no runtime'); };
  await expectReq(broken, 200, 'deleted');
});

test('F2: a takeover sends exactly one not_committed for the replaced generation; null previous sends nothing', async () => {
  const w = world({ script: { pf_deletion_issue_ticket: ok([{ ticket: TICKET, previous: P }]) } });
  assert.deepEqual(await call(w, '/ticket', { body: {} }), { status: 200, body: { code: 'ticket', ticket: TICKET } });
  assert.deepEqual(w.sent, [{ key: `outcome-${P}`, body: JSON.stringify({ user_id: U, request_id: P, kind: 'not_committed' }) }]);
  assert.ok(w.events.indexOf('send:outcome-' + P) > w.events.indexOf('pf_deletion_call_release'));
  for (const previous of [null, undefined, 'not-a-uuid', 7]) {
    const x = world({ script: { pf_deletion_issue_ticket: ok([{ ticket: TICKET, previous }]) } });
    assert.equal((await call(x, '/ticket', { body: {} })).status, 200);
    assert.deepEqual(x.sent, []);
  }
  for (const bad of [ok([]), ok({ ticket: TICKET, previous: null }), ok(TICKET), ok([{ ticket: 'x', previous: P }])]) {
    const x = world({ script: { pf_deletion_issue_ticket: bad } });
    assert.deepEqual((await call(x, '/ticket', { body: {} })).body, { code: 'try_later' });
    assert.deepEqual(x.sent, [], 'no ticket, no outcome');
  }
});

test('F3: an unexpected error after the destructive RPC is 503 unknown, never a failure code; before it stays 500', async () => {
  const hostile = { get data() { throw new TypeError('after dispatch'); }, error: null };
  const w = world({ script: { pf_delete_own_account: hostile } });
  const r = await expectReq(w, 503, 'unknown');
  assert.equal(w.count('pf_delete_own_account'), 1);
  assert.equal(w.count('pf_deletion_call_release'), 1);
  assert.deepEqual(r.body, { code: 'unknown' });
  // Same after a throwing resolver input from the fence.
  const fence = world({ script: { pf_delete_own_account: fail('x', null, '57014'), pf_deletion_fence_own: { get data() { throw new TypeError('x'); }, error: null } } });
  await expectReq(fence, 503, 'unknown');
  assert.equal(fence.count('pf_delete_own_account'), 1);
  // Before dispatch an unexpected error is a plain internal error and nothing was dispatched.
  const early = world({ script: { pf_deletion_eligibility: { get data() { throw new TypeError('before dispatch'); }, error: null } } });
  await expectReq(early, 500, 'internal');
  assert.equal(early.count('pf_delete_own_account'), 0);
});
