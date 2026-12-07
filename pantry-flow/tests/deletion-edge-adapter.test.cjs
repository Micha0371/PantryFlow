const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers.cjs');

const KEY = 'sb_secret_fixture_not_a_real_key';
const JWT = 'aaa.bbb.ccc';
const U = 'abcdefab-1234-4234-8234-abcdefabcdef';
const URL_BASE = 'https://project.example';
const loadAdapter = () => load('supabase/functions/delete-account/adapter.ts', {
  'npm:@supabase/supabase-js@2.119.0': require('@supabase/supabase-js'),
  'npm:jose@6.2.16': { createRemoteJWKSet: () => null, jwtVerify: async () => ({ payload: {} }) },
});
const PIN_MESSAGE = 'the function pins 2.119.0; on an app bump, re-check the wrapper tests and decide whether the function pin moves (tier H)';
const assertPinned = () => assert.equal(require('@supabase/supabase-js/package.json').version, '2.119.0', PIN_MESSAGE);

// A recording fetch: each call keeps its URL and its normalised headers.
function recorder() {
  const calls = [];
  const base = async (input, init) => {
    const request = input instanceof Request;
    calls.push({ url: request ? input.url : String(input), headers: new Headers(init?.headers ?? (request ? input.headers : undefined)), init });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, base };
}
const adapterOn = base => loadAdapter().createAdapter({ url: URL_BASE, serviceKey: KEY, issuer: `${URL_BASE}/auth/v1` }, base);
const only = calls => { assert.equal(calls.length, 1); return calls[0]; };

test('adapter: a service RPC carries the secret key in apikey and no Authorization', async () => {
  assertPinned();
  const { calls, base } = recorder();
  await adapterOn(base).rpc('pf_deletion_eligibility', {});
  const call = only(calls);
  assert.match(call.url, /\/rest\/v1\/rpc\/pf_deletion_eligibility$/u);
  assert.equal(call.headers.get('apikey'), KEY);
  assert.equal(call.headers.has('authorization'), false);
});

test('adapter: the admin lookup carries apikey and no Authorization', async () => {
  assertPinned();
  const { calls, base } = recorder();
  await adapterOn(base).getUserById(U);
  const call = only(calls);
  assert.ok(call.url.endsWith(`/auth/v1/admin/users/${U}`), call.url);
  assert.equal(call.headers.get('apikey'), KEY);
  assert.equal(call.headers.has('authorization'), false);
});

test('adapter: getUser(token) keeps the user bearer beside the service apikey', async () => {
  assertPinned();
  const { calls, base } = recorder();
  await adapterOn(base).getUser(JWT);
  const call = only(calls);
  assert.ok(call.url.endsWith('/auth/v1/user'), call.url);
  assert.equal(call.headers.get('authorization'), `Bearer ${JWT}`);
  assert.equal(call.headers.get('apikey'), KEY);
});

test('apikeyOnlyFetch: strips the key bearer from a Headers object', async () => {
  const { calls, base } = recorder();
  await loadAdapter().apikeyOnlyFetch(KEY, base)(`${URL_BASE}/x`, { headers: new Headers({ apikey: KEY, Authorization: `Bearer ${KEY}` }) });
  const call = only(calls);
  assert.equal(call.headers.has('authorization'), false);
  assert.equal(call.headers.get('apikey'), KEY);
});

test('apikeyOnlyFetch: strips the key bearer from a plain object in any header case', async () => {
  for (const name of ['authorization', 'Authorization', 'AUTHORIZATION']) {
    const { calls, base } = recorder();
    await loadAdapter().apikeyOnlyFetch(KEY, base)(`${URL_BASE}/x`, { headers: { [name]: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' } });
    const call = only(calls);
    assert.equal(call.headers.has('authorization'), false, name);
    assert.equal(call.headers.get('content-type'), 'application/json');
    assert.equal(call.headers.get('apikey'), KEY);
  }
});

test('apikeyOnlyFetch: strips the key bearer from a Request object and keeps method and body', async () => {
  const seen = [];
  const base = async (input, init) => { seen.push({ input, init }); return new Response('{}'); };
  const request = new Request(`${URL_BASE}/x`, { method: 'POST', body: '{"a":1}', headers: { Authorization: `Bearer ${KEY}`, apikey: KEY, 'Content-Type': 'application/json' } });
  await loadAdapter().apikeyOnlyFetch(KEY, base)(request);
  const { input, init } = only(seen);
  const headers = new Headers(init.headers);
  assert.equal(headers.has('authorization'), false);
  assert.equal(headers.get('apikey'), KEY);
  assert.equal(headers.get('content-type'), 'application/json');
  // The request still carries its method and body, on the input itself or in the init.
  const method = init.method ?? input.method;
  assert.equal(method, 'POST');
  const body = init.body ?? await input.clone().text();
  assert.equal(String(body), '{"a":1}');
});

test("apikeyOnlyFetch: leaves another bearer and the caller's init untouched", async () => {
  const seen = [];
  const base = async (input, init) => { seen.push(init); return new Response('{}'); };
  const headers = new Headers({ apikey: KEY, Authorization: `Bearer ${JWT}` });
  const init = { headers, method: 'GET' };
  await loadAdapter().apikeyOnlyFetch(KEY, base)(`${URL_BASE}/x`, init);
  assert.equal(only(seen), init, 'the same init object is passed on');
  assert.equal(headers.get('authorization'), `Bearer ${JWT}`);
  // A stripped call does not mutate the caller's headers either.
  const own = new Headers({ apikey: KEY, Authorization: `Bearer ${KEY}` });
  const ownInit = { headers: own };
  await loadAdapter().apikeyOnlyFetch(KEY, base)(`${URL_BASE}/x`, ownInit);
  assert.equal(own.get('authorization'), `Bearer ${KEY}`);
  assert.equal(ownInit.headers, own);
});

test('apikeyOnlyFetch: a legacy JWT or publishable key is left unchanged', async () => {
  const { apikeyOnlyFetch } = loadAdapter();
  for (const key of ['eyJhbGciOi.payload.signature', 'sb_publishable_fixture_not_a_real_key']) {
    const { calls, base } = recorder();
    const wrapped = apikeyOnlyFetch(key, base);
    assert.equal(wrapped, base, 'the base fetch itself is returned');
    await wrapped(`${URL_BASE}/x`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    assert.equal(only(calls).headers.get('authorization'), `Bearer ${key}`);
  }
});

test('adapter: no recorded request ever carries the key outside apikey', async () => {
  assertPinned();
  // Its own three calls and its own recorder, so it does not depend on the other tests.
  const { calls, base } = recorder();
  const adapter = adapterOn(base);
  await adapter.rpc('pf_deletion_eligibility', {});
  await adapter.getUserById(U);
  await adapter.getUser(JWT);
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.url.includes(KEY), false, call.url);
    assert.equal(call.headers.get('apikey'), KEY);
    for (const [name, value] of call.headers) if (name !== 'apikey') assert.equal(value.includes(KEY), false, `${name} carries the key`);
    assert.equal(String(call.init?.body ?? '').includes(KEY), false);
  }
});
