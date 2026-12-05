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
