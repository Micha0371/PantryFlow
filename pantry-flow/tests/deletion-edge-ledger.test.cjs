const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');
const ledger = () => load('supabase/functions/delete-account/ledger.ts');

const MESSAGE = { key: 'intent-fedcbafe-5678-4678-8678-fedcbafedcba', body: '{"kind":"intent"}' };
const CONFIG = { apiKey: 'test-key-not-real', from: 'ledger@example.test', to: 'owner@example.test', url: 'https://ledger.example/emails' };
const respond = (...statuses) => {
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url, init });
    const next = statuses[Math.min(requests.length - 1, statuses.length - 1)];
    if (next instanceof Error) throw next;
    return { status: next };
  };
  return { fetch, requests };
};
const make = (fake, over = {}) => ledger().createLedger({ ...CONFIG, fetch: fake.fetch, sleep: async () => {}, ...over });

test('ledger: a 2xx is accepted on the first attempt with the exact Resend request', async () => {
  const fake = respond(200);
  assert.equal(await make(fake).send(MESSAGE), 'accepted');
  assert.equal(fake.requests.length, 1);
  const { url, init } = fake.requests[0];
  assert.equal(url, CONFIG.url);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Idempotency-Key'], MESSAGE.key);
  assert.equal(init.headers.Authorization, `Bearer ${CONFIG.apiKey}`);
  assert.equal(init.body, JSON.stringify({ from: CONFIG.from, to: [CONFIG.to], subject: MESSAGE.key, text: MESSAGE.body }));
});

test('ledger: network errors, 5xx and 409 retry up to three attempts with byte-identical bodies and the same key', async () => {
  for (const first of [new Error('reset'), 500, 503, 409]) {
    const fake = respond(first, first, 200);
    assert.equal(await make(fake).send(MESSAGE), 'accepted');
    assert.equal(fake.requests.length, 3);
    assert.equal(new Set(fake.requests.map((r) => r.init.body)).size, 1);
    assert.deepEqual([...new Set(fake.requests.map((r) => r.init.headers['Idempotency-Key']))], [MESSAGE.key]);
    const exhausted = respond(first);
    assert.equal(await make(exhausted).send(MESSAGE), 'failed');
    assert.equal(exhausted.requests.length, 3, 'never a fourth attempt');
  }
});

test('ledger: any other 4xx or unexpected status fails at once without retrying', async () => {
  for (const status of [400, 401, 403, 422, 429, 301, 100]) {
    const fake = respond(status, 200);
    assert.equal(await make(fake).send(MESSAGE), 'failed', String(status));
    assert.equal(fake.requests.length, 1, String(status));
  }
});

test('ledger: missing configuration is not accepted and never reaches the network; the default URL is Resend', async () => {
  for (const missing of ['apiKey', 'from', 'to']) {
    const fake = respond(200);
    assert.equal(await make(fake, { [missing]: '' }).send(MESSAGE), 'failed', missing);
    assert.equal(fake.requests.length, 0, missing);
  }
  const fake = respond(200);
  await make(fake, { url: '' }).send(MESSAGE);
  assert.equal(fake.requests[0].url, 'https://api.resend.com/emails');
});

test('ledger: every attempt carries an abort signal and manual redirects, and the response body is cancelled', async () => {
  let cancelled = 0;
  const seen = [];
  const fetch = async (url, init) => { seen.push(init); return { status: seen.length < 2 ? 503 : 200, body: { cancel: async () => { cancelled++; } } }; };
  assert.equal(await ledger().createLedger({ ...CONFIG, fetch, sleep: async () => {} }).send(MESSAGE), 'accepted');
  assert.equal(seen.length, 2);
  for (const init of seen) {
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.redirect, 'manual');
  }
  assert.equal(cancelled, 2);
  // A body that cannot be cancelled never changes the verdict.
  const stubborn = async () => ({ status: 200, body: { cancel: async () => { throw new Error('closed'); } } });
  assert.equal(await ledger().createLedger({ ...CONFIG, fetch: stubborn }).send(MESSAGE), 'accepted');
});

test('ledger: a hung transport, even one that ignores the abort signal, stops at the per-attempt and total budgets', async () => {
  let attempts = 0;
  const hung = () => { attempts++; return new Promise(() => {}); };
  const started = Date.now();
  const result = await ledger().createLedger({ ...CONFIG, fetch: hung, attemptTimeoutMs: 20, totalBudgetMs: 70 }).send(MESSAGE);
  assert.equal(result, 'failed');
  assert.ok(Date.now() - started < 1500, 'bounded by the budget, not by the transport');
  assert.ok(attempts >= 1 && attempts <= 3);
});

test('ledger: the total budget includes backoff and stops further attempts (injected clock)', async () => {
  let clock = 0;
  let attempts = 0;
  const slept = [];
  const fetch = async () => { attempts++; clock += 5000; return { status: 503 }; };
  const result = await ledger().createLedger({ ...CONFIG, fetch, now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } }).send(MESSAGE);
  assert.equal(result, 'failed');
  assert.ok(clock <= 12_000 + 5000, 'never past the budget plus one attempt');
  assert.ok(attempts <= 3);
  // Default constants are the specified ones.
  assert.equal(ledger().ATTEMPT_TIMEOUT_MS, 5000);
  assert.equal(ledger().TOTAL_BUDGET_MS, 12000);
  // Budget exhausted before the first attempt: nothing is sent.
  let sent = 0;
  const none = ledger().createLedger({ ...CONFIG, fetch: async () => { sent++; return { status: 200 }; }, now: (() => { let n = 0; return () => (n++ === 0 ? 0 : 99999); })() });
  assert.equal(await none.send(MESSAGE), 'failed');
  assert.equal(sent, 0);
});

test('ledger: the budget binds each attempt, the backoff and the attempt count (injected clock, recorded timeouts)', async () => {
  const realTimeout = AbortSignal.timeout;
  const limits = [];
  AbortSignal.timeout = (ms) => { limits.push(ms); return realTimeout.call(AbortSignal, ms); };
  try {
    const run = async (advance) => {
      let clock = 0, attempts = 0;
      const slept = [];
      limits.length = 0;
      const fetch = async () => { attempts++; clock += advance; return { status: 503 }; };
      const result = await ledger().createLedger({ ...CONFIG, fetch, now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } }).send(MESSAGE);
      return { result, attempts, slept, limits: [...limits] };
    };
    // 6 s per attempt: the second ends at 12.25 s, so a third attempt is past the 12 s budget.
    assert.deepEqual(await run(6000), { result: 'failed', attempts: 2, slept: [250], limits: [5000, 5000] });
    // Less than the backoff is left (100 ms): no sleep and no second attempt.
    const spent = await run(11900);
    assert.deepEqual([spent.attempts, spent.slept, spent.limits], [1, [], [5000]]);
    // The second attempt is clamped to what is left of the budget (12000 - 8000 - 250).
    const clamped = await run(8000);
    assert.deepEqual([clamped.attempts, clamped.slept, clamped.limits], [2, [250], [5000, 3750]]);
    const tight = await run(7000);
    assert.deepEqual([tight.attempts, tight.slept, tight.limits], [2, [250], [5000, 4750]]);
  } finally { AbortSignal.timeout = realTimeout; }
});
