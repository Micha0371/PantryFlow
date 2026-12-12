const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const KEY = 'sb_secret_fixture_not_a_real_key';
const config = () => load('supabase/functions/delete-account/config.ts');

test('serviceKeyProblem: empty is missing, anything but an sb_secret_ key is not_secret_key, a secret key is fine', () => {
  const { serviceKeyProblem } = config();
  assert.equal(serviceKeyProblem(''), 'missing');
  assert.equal(serviceKeyProblem('eyJhbGciOi.payload.signature'), 'not_secret_key');
  assert.equal(serviceKeyProblem('sb_publishable_fixture_not_a_real_key'), 'not_secret_key');
  assert.equal(serviceKeyProblem(KEY), null);
});

// A stand-in for the Deno global: env values and a recorder of what index.ts serves.
const fakeDeno = (values, served) => ({ env: { get: name => values[name] }, serve: handler => { served.push(handler); } });

// Loads the real index.ts in Node with stubbed siblings; the caller has already installed the Deno stand-in.
function loadIndex(served) {
  const adapterCalls = [];
  load('supabase/functions/delete-account/index.ts', {
    './adapter.ts': { createAdapter: env => { adapterCalls.push(env); return {}; } },
    './ledger.ts': { createLedger: () => ({ send: async () => 'accepted' }) },
  });
  assert.equal(served.length, 1, 'index.ts serves exactly once');
  return adapterCalls;
}

async function refusedRequest(handler) {
  const lines = [];
  const original = console.log;
  console.log = line => { lines.push(line); };
  let response;
  try { response = await handler(new Request('https://function.example/delete-account/ticket', { method: 'POST' })); } finally { console.log = original; }
  return { response, logs: lines.map(line => JSON.parse(line)), text: lines.join('\n') };
}

test('index.ts serves only the config refusal when the service key is missing or not a secret key', async t => {
  const previous = globalThis.Deno;
  t.after(() => { globalThis.Deno = previous; });
  const cases = [
    ['config_missing', { SUPABASE_URL: 'https://project.example' }],
    ['config_missing', { SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: '' }],
    ['config_not_secret_key', { SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: 'eyJhbGciOi.payload.signature' }],
    ['config_not_secret_key', { SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: 'sb_publishable_fixture_not_a_real_key' }],
    // The platform's legacy service-role key alone is never read.
    ['config_missing', { SUPABASE_URL: 'https://project.example', SUPABASE_SERVICE_ROLE_KEY: 'eyJhbGciOi.payload.signature' }],
  ];
  for (const [code, values] of cases) {
    const served = [];
    globalThis.Deno = fakeDeno(values, served);
    const adapterCalls = loadIndex(served);
    assert.equal(adapterCalls.length, 0, 'createAdapter is not called');
    const { response, logs, text } = await refusedRequest(served[0]);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { code: 'try_later' });
    assert.deepEqual(logs, [{ code, ms: 0 }]);
    for (const value of Object.values(values)) if (value.startsWith('eyJ') || value.startsWith('sb_')) assert.equal(text.includes(value), false);
  }
});

test('index.ts builds the adapter once with the secret key when PF_SERVICE_SECRET_KEY is a secret key', t => {
  const previous = globalThis.Deno;
  t.after(() => { globalThis.Deno = previous; });
  const served = [];
  globalThis.Deno = fakeDeno({
    SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: KEY, PF_PUBLIC_AUTH_ISSUER: 'https://project.example/auth/v1',
  }, served);
  const adapterCalls = loadIndex(served);
  assert.equal(adapterCalls.length, 1);
  assert.deepEqual(adapterCalls[0], { url: 'https://project.example', serviceKey: KEY, issuer: 'https://project.example/auth/v1' });
});

test('index.ts trims the service key: trailing whitespace or a newline reaches the adapter trimmed, an all-whitespace key is refused', async t => {
  const previous = globalThis.Deno;
  t.after(() => { globalThis.Deno = previous; });
  for (const padded of [`${KEY} `, `${KEY}\n`, `\t${KEY}\r\n`]) {
    const served = [];
    globalThis.Deno = fakeDeno({ SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: padded, PF_PUBLIC_AUTH_ISSUER: 'https://project.example/auth/v1' }, served);
    const adapterCalls = loadIndex(served);
    assert.equal(adapterCalls.length, 1);
    // The exact trimmed key is what apikeyOnlyFetch compares against Fetch's whitespace-stripped Bearer header.
    assert.equal(adapterCalls[0].serviceKey, KEY);
  }
  for (const blank of [' ', '\n', ' \t\r\n ']) {
    const served = [];
    globalThis.Deno = fakeDeno({ SUPABASE_URL: 'https://project.example', PF_SERVICE_SECRET_KEY: blank }, served);
    const adapterCalls = loadIndex(served);
    assert.equal(adapterCalls.length, 0);
    const { response, logs } = await refusedRequest(served[0]);
    assert.equal(response.status, 503);
    assert.deepEqual(logs, [{ code: 'config_missing', ms: 0 }]);
  }
});
