const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { fork } = require('node:child_process');

// KAN-127 phone check (DATA-TO-PHONE): the phone-session proxy forwards to the local stack like the
// e2e proxy, but can leave data requests unanswered. Driven here against a stub upstream on free
// ports, so a running local stack on 54321/54329 is never touched.
const BOUND_MS = 10000; // only keeps a broken proxy from hanging a test; a slow answer is simply waited for

async function start() {
  const seen = [];
  const upstream = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    req.resume();
    req.on('end', () => {
      // Headers the app reads, plus two it must never get through this proxy.
      res.writeHead(req.method === 'POST' ? 201 : 200, { 'Content-Type': 'application/json', 'Content-Range': '0-0/1',
        'X-Supabase-Api-Version': '2024-01-01', Location: 'https://elsewhere.example/', 'Set-Cookie': 'session=x' });
      res.end('[]');
    });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const proxy = fork(path.join(__dirname, '../scripts/phone-fault-proxy.cjs'), [], {
    env: { ...process.env, PANTRY_PROXY_PORT: '0', PANTRY_PROXY_UPSTREAM_PORT: String(upstream.address().port) },
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  // A proxy that fails to start must end the test with a named failure, not keep the stub open.
  const port = await new Promise((resolve, reject) => {
    proxy.once('message', message => resolve(message.port));
    proxy.once('exit', code => reject(Error(`proxy exited ${code}`)));
  }).catch(error => { upstream.close(); throw error; });
  const open = new Set();
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  // Starts a request; `outcome` resolves with the answer, or with 'closed' when the proxy drops the connection; `settled` says whether either happened yet.
  const begin = (method, url) => {
    const request = { settled: false };
    request.outcome = new Promise(resolve => {
      const req = http.request({ hostname: '127.0.0.1', port, path: url, method, agent: false }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => { request.settled = true; resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }); });
      });
      req.on('error', () => { request.settled = true; resolve('closed'); });
      req.on('close', () => open.delete(req));
      open.add(req);
      // Like supabase-js: a body only on POST and PATCH (Node's parser refuses a DELETE with one).
      req.end(method === 'POST' || method === 'PATCH' ? '{}' : undefined);
    });
    return request;
  };
  // A request the proxy answers (or drops): a slow answer is waited for, never taken for a held request.
  const send = async (method, url) => {
    let timer;
    const bound = new Promise((_, reject) => { timer = setTimeout(() => reject(Error(`${method} ${url}: no answer within ${BOUND_MS} ms`)), BOUND_MS); });
    try { return await Promise.race([begin(method, url).outcome, bound]); } finally { clearTimeout(timer); }
  };
  const state = async () => JSON.parse((await send('GET', '/__test/state')).body);
  // Polls the proxy's own state (bounded) until `ready(state)` holds.
  const until = async (what, ready) => {
    for (const deadline = Date.now() + BOUND_MS; Date.now() < deadline; await sleep(10)) { const current = await state(); if (ready(current)) return current; }
    throw Error(`the proxy state never showed: ${what}`);
  };
  const recorded = current => current.swallowedWrites.length + current.swallowedFunctions.length;
  // A request the proxy must leave unanswered. Held is observed in the proxy's state (and, for a swallow, the stack's recorded answer),
  // not assumed after a timer: the request is held once the state says so, and must still be unanswered then.
  const hold = async (method, url, { swallowed = false } = {}) => {
    const before = await state();
    const request = begin(method, url);
    await until(`${method} ${url} held`, current => current.held > before.held && (!swallowed || recorded(current) > recorded(before)));
    assert.equal(request.settled, false, `${method} ${url} was answered`);
    return 'no answer';
  };
  const stop = () => { for (const req of open) req.destroy(); proxy.kill(); upstream.close(); };
  // A request kept open until the proxy answers, drops it, or `ms` pass.
  const watch = (url, ms = 2000) => {
    let req;
    const outcome = new Promise(resolve => {
      req = http.request({ hostname: '127.0.0.1', port, path: url, method: 'GET', agent: false }, () => resolve('answered'));
      req.on('error', () => resolve('dropped'));
      req.end();
    });
    open.add(req);
    return { result: () => Promise.race([outcome, new Promise(resolve => setTimeout(() => resolve('still open'), ms))]) };
  };
  return { send, hold, until, state, watch, seen, stop };
}

const pantryRead = '/rest/v1/pantry_items?select=*';
const pantryWrite = '/rest/v1/pantry_items';
const shoppingWrite = '/rest/v1/pantry_shopping_items';
const authCall = '/auth/v1/user';

test('without a fault, every request is forwarded and answered', async () => {
  const p = await start();
  try {
    assert.equal((await p.send('GET', pantryRead)).status, 200);
    assert.equal((await p.send('POST', pantryWrite)).status, 201);
    assert.equal((await p.send('GET', authCall)).status, 200);
    assert.deepEqual(p.seen, [`GET ${pantryRead}`, `POST ${pantryWrite}`, `GET ${authCall}`]);
  } finally { p.stop(); }
});

test('hang-reads leaves data reads unanswered, still answers writes and Auth, and restore drops the held reads', async () => {
  const p = await start();
  try {
    assert.equal((await p.send('GET', '/__test/hang-reads')).status, 200);
    assert.equal(await p.hold('GET', pantryRead), 'no answer', 'a data read gets no answer');
    assert.equal((await p.send('POST', shoppingWrite)).status, 201, 'writes are still answered');
    assert.equal((await p.send('GET', authCall)).status, 200, 'Auth is still answered');
    assert.deepEqual(p.seen, [`POST ${shoppingWrite}`, `GET ${authCall}`], 'the held read never reached the stack');
    const watched = p.watch(pantryRead);
    const during = await p.until('the read and the watched read held', current => current.held >= 2);
    assert.equal(during.hangReads, true);
    assert.equal(during.held, 2);
    assert.equal((await p.send('GET', '/__test/restore')).status, 200);
    assert.equal(await watched.result(), 'dropped', 'restore drops a held request instead of leaving it open');
    const after = await p.state();
    assert.equal(after.hangReads, false);
    assert.equal(after.held, 0, 'restore drops the held requests');
    assert.equal((await p.send('GET', pantryRead)).status, 200, 'reads are answered again');
  } finally { p.stop(); }
});

test('hang-reads?table= leaves only that table\'s reads unanswered', async () => {
  const p = await start();
  try {
    assert.equal((await p.send('GET', '/__test/hang-reads?table=pantry_items')).status, 200);
    assert.equal(await p.hold('GET', pantryRead), 'no answer', 'the named table\'s read gets no answer');
    const household = '/rest/v1/pantry_household_members?select=household_id';
    assert.equal((await p.send('GET', household)).status, 200, 'another table\'s read is answered');
    assert.equal((await p.send('GET', '/rest/v1/pantry_items_archive?select=*')).status, 200, 'a table that only starts with the name is answered');
    assert.equal((await p.state()).hangReads, 'pantry_items');
  } finally { p.stop(); }
});

test('hang-writes leaves data writes unanswered and unsent, still answers reads', async () => {
  const p = await start();
  try {
    await p.send('GET', '/__test/hang-writes');
    assert.equal(await p.hold('POST', pantryWrite), 'no answer');
    assert.equal(await p.hold('PATCH', pantryWrite), 'no answer');
    assert.equal(await p.hold('DELETE', shoppingWrite), 'no answer');
    assert.equal((await p.send('GET', pantryRead)).status, 200, 'reads are still answered');
    assert.deepEqual(p.seen, [`GET ${pantryRead}`], 'no held write reached the stack, so none was committed');
    const s = await p.state();
    assert.equal(s.held, 3);
    assert.deepEqual(s.swallowedWrites, []);
  } finally { p.stop(); }
});

test('swallow-writes sends the write to the stack but never answers the app, and records the stack\'s status', async () => {
  const p = await start();
  try {
    await p.send('GET', '/__test/swallow-writes');
    assert.equal(await p.hold('POST', shoppingWrite, { swallowed: true }), 'no answer', 'the app gets no answer');
    assert.deepEqual(p.seen, [`POST ${shoppingWrite}`], 'the write reached the stack');
    const s = await p.state();
    assert.deepEqual(s.swallowedWrites, [{ method: 'POST', table: 'pantry_shopping_items', status: 201 }], 'the stack answered 201: committed');
    assert.equal(s.held, 1);
    assert.equal(s.hangWrites, false);
    assert.equal((await p.send('GET', pantryRead)).status, 200, 'reads are still answered');
  } finally { p.stop(); }
});

test('hang-reads combined with swallow-writes: the write commits, and the re-read after it gets no answer', async () => {
  const p = await start();
  try {
    await p.send('GET', '/__test/swallow-writes');
    await p.send('GET', '/__test/hang-reads');
    assert.equal(await p.hold('POST', pantryWrite, { swallowed: true }), 'no answer');
    assert.equal(await p.hold('GET', pantryRead), 'no answer');
    assert.deepEqual(p.seen, [`POST ${pantryWrite}`]);
    const s = await p.state();
    assert.equal(s.hangReads, true);
    assert.equal(s.swallowWrites, true);
    assert.equal(s.held, 2);
  } finally { p.stop(); }
});

test('an unknown control is refused and changes nothing', async () => {
  const p = await start();
  try {
    assert.equal((await p.send('GET', '/__test/hang-everything')).status, 404);
    const s = await p.state();
    assert.equal(s.hangReads || s.hangWrites || s.swallowWrites, false);
    assert.equal((await p.send('GET', pantryRead)).status, 200);
  } finally { p.stop(); }
});

// Hardening after SonarCloud (#89): the proxy forwards only Auth and data paths, and passes back only
// the response headers the app reads; never a redirect or a cookie from upstream.
test('only Auth, data and function paths are forwarded; any other path or a ".." segment is refused before the stack', async () => {
  const p = await start();
  try {
    for (const url of ['/storage/v1/object/x', '/functions/v1/..%2fx', '/functions/v1/../x', '/functions/v2/x', '/', '/rest/v1/../admin', '/auth/v1/..%2fadmin', '/rest/v2/pantry_items']) {
      assert.equal((await p.send('GET', url)).status, 404, url);
    }
    assert.deepEqual(p.seen, [], 'nothing refused reached the stack');
    assert.equal((await p.send('GET', pantryRead)).status, 200);
    assert.equal((await p.send('GET', authCall)).status, 200);
  } finally { p.stop(); }
});

test('only the listed response headers are passed back, never Location or Set-Cookie', async () => {
  const p = await start();
  try {
    const answer = await p.send('GET', pantryRead);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers['content-type'], 'application/json');
    assert.equal(answer.headers['content-range'], '0-0/1');
    assert.equal(answer.headers['x-supabase-api-version'], '2024-01-01');
    assert.equal(answer.headers.location, undefined);
    assert.equal(answer.headers['set-cookie'], undefined);
  } finally { p.stop(); }
});

const ticketCall = '/functions/v1/delete-account/ticket';

test('function calls are forwarded', async () => {
  const p = await start();
  try {
    const answer = await p.send('POST', ticketCall);
    assert.equal(answer.status, 201);
    assert.deepEqual(p.seen, [`POST ${ticketCall}`]);
    assert.deepEqual((await p.state()).swallowedFunctions, [], 'nothing is swallowed without the switch');
  } finally { p.stop(); }
});

test('swallow-function delivers the call upstream and leaves the client unanswered', async () => {
  const p = await start();
  try {
    await p.send('GET', '/__test/swallow-function');
    assert.equal(await p.hold('POST', ticketCall, { swallowed: true }), 'no answer', 'the app gets no answer');
    assert.deepEqual(p.seen, [`POST ${ticketCall}`], 'the call reached the stack');
    const s = await p.state();
    assert.deepEqual(s.swallowedFunctions, [{ method: 'POST', function: 'delete-account/ticket', status: 201 }]);
    assert.equal(s.swallowFunction, true);
    assert.equal(s.held, 1);
    assert.equal((await p.send('GET', pantryRead)).status, 200, 'data reads are still answered');
    assert.equal((await p.send('POST', shoppingWrite)).status, 201, 'data writes are still answered');
  } finally { p.stop(); }
});

const requestCall = '/functions/v1/delete-account/request';

// KAN-271 (TEST-10): the app calls delete-account/ticket before delete-account/request, so the phone
// checks P4a, P4b and P6 need the request alone swallowed while the ticket is answered.
test('swallow-function?function= swallows only the named route; other function calls are answered', async () => {
  const p = await start();
  try {
    assert.equal((await p.send('GET', '/__test/swallow-function?function=delete-account/request')).status, 200);
    assert.equal((await p.send('POST', ticketCall)).status, 201, 'the ticket is answered');
    assert.equal((await p.send('POST', '/functions/v1/delete-account/request-other')).status, 201, 'a route that only starts with the name is answered');
    assert.equal((await p.send('POST', `${ticketCall}?function=delete-account/request`)).status, 201, 'a query on another route does not match');
    assert.equal(await p.hold('POST', `${requestCall}?x=1`, { swallowed: true }), 'no answer', 'the named route gets no answer');
    assert.deepEqual(p.seen, [`POST ${ticketCall}`, 'POST /functions/v1/delete-account/request-other',
      `POST ${ticketCall}?function=delete-account/request`, `POST ${requestCall}?x=1`], 'every call reached the stack');
    const s = await p.state();
    assert.equal(s.swallowFunction, 'delete-account/request');
    assert.deepEqual(s.swallowedFunctions, [{ method: 'POST', function: 'delete-account/request', status: 201 }], 'only the named route is recorded');
    assert.equal(s.held, 1);
    assert.equal((await p.send('GET', pantryRead)).status, 200, 'data reads are still answered');
  } finally { p.stop(); }
});

test('restore answers function calls again', async () => {
  const p = await start();
  try {
    await p.send('GET', '/__test/swallow-function');
    assert.equal(await p.hold('POST', ticketCall, { swallowed: true }), 'no answer');
    await p.send('GET', '/__test/restore');
    const s = await p.state();
    assert.equal(s.swallowFunction, false);
    assert.deepEqual(s.swallowedFunctions, []);
    assert.equal((await p.send('POST', ticketCall)).status, 201);
  } finally { p.stop(); }
});
