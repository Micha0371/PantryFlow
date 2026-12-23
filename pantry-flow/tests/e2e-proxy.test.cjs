const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { fork } = require('node:child_process');

// Drives the real test proxy against a stub upstream on free ports, so a running
// local stack on 54321/54329 is never touched.
async function start({ upstreamUp = true, fixtureScript, withPort = true, spawnLog, logFile } = {}) {
  const seen = [];
  const upstream = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const upstreamPort = upstream.address().port;
  // An upstream that drops every connection stands in for an unreachable one,
  // without relying on a closed port staying free (KAN-86).
  if (!upstreamUp) upstream.on('connection', socket => socket.destroy());
  // Without PANTRY_PROXY_PORT the proxy would take the e2e port; the preload moves it to a free one.
  const env = { ...process.env, PANTRY_PROXY_UPSTREAM_PORT: String(upstreamPort),
    ...(fixtureScript ? { PANTRY_PROXY_FIXTURE_SCRIPT: fixtureScript } : {}) };
  if (withPort) env.PANTRY_PROXY_PORT = '0'; else delete env.PANTRY_PROXY_PORT;
  if (spawnLog) env.PROXY_TEST_SPAWN_LOG = spawnLog;
  // The request log is written only when a test asks for it, never from an inherited shell variable.
  if (logFile) env.PANTRY_PROXY_LOG = logFile; else delete env.PANTRY_PROXY_LOG;
  const proxy = fork(path.join(__dirname, '../scripts/e2e-proxy.cjs'), [], {
    execArgv: withPort ? [] : ['-r', path.join(__dirname, 'fixtures/free-port-preload.cjs')],
    env,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const port = await new Promise((resolve, reject) => {
    proxy.once('message', message => resolve(message.port));
    proxy.once('exit', code => reject(Error(`proxy exited ${code}`)));
  });
  const send = (method, url, body, headers) => new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: url, method, headers }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end(method === 'GET' ? undefined : body ?? '{}');
  });
  const call = async (method, url) => (await send(method, url)).status;
  const stop = () => { proxy.kill(); upstream.close(); };
  return { call, send, seen, stop };
}

const shopping = '/rest/v1/pantry_shopping_items?select=*';
const pantry = '/rest/v1/pantry_items?select=*';

test('the shopping read fault fails only shopping reads until restore', async () => {
  const { call, seen, stop } = await start();
  try {
    assert.equal(await call('GET', '/__test/fail-shopping-reads'), 200);
    assert.equal(await call('GET', shopping), 503);
    assert.equal(await call('GET', pantry), 200);
    assert.equal(await call('POST', shopping), 200);
    assert.equal(await call('PATCH', shopping), 200);
    assert.equal(await call('GET', '/__test/restore'), 200);
    assert.equal(await call('GET', shopping), 200);
    assert.deepEqual(seen, [`GET ${pantry}`, `POST ${shopping}`, `PATCH ${shopping}`, `GET ${shopping}`]);
  } finally { stop(); }
});

test('the pantry read fault still leaves shopping reads alone', async () => {
  const { call, stop } = await start();
  try {
    await call('GET', '/__test/fail-reads');
    assert.equal(await call('GET', pantry), 503);
    assert.equal(await call('GET', shopping), 200);
    await call('GET', '/__test/restore');
    assert.equal(await call('GET', pantry), 200);
  } finally { stop(); }
});

// KAN-27: pins the control, PKCE, delayed-write and upstream-failure paths before splitting the handler.
test('control endpoints answer with the write state', async () => {
  const { send, stop } = await start();
  try {
    assert.deepEqual(await send('GET', '/__test/restore'), { status: 200, body: '{"pendingWrites":0,"writeStarted":false}' });
  } finally { stop(); }
});

test('signup and resend without S256 PKCE are refused and not forwarded', async () => {
  const { send, seen, stop } = await start();
  try {
    for (const url of ['/auth/v1/signup', '/auth/v1/resend']) {
      for (const body of ['{}', 'not json', '{"code_challenge_method":"plain"}']) {
        const reply = await send('POST', url, body);
        assert.equal(reply.status, 400);
        assert.match(reply.body, /requires S256 PKCE/);
      }
      assert.equal((await send('POST', url, '{"code_challenge_method":"s256"}')).status, 200);
    }
    assert.deepEqual(seen, ['POST /auth/v1/signup', 'POST /auth/v1/resend']);
  } finally { stop(); }
});

// KAN-74: the in-app deletion calls the Edge function through the proxy; it must reach the gateway untouched (path, method, headers, body).
test('functions/v1 requests are forwarded with their method, path, headers and body', async () => {
  const { send, seen, stop } = await start();
  try {
    const reply = await send('POST', '/functions/v1/delete-account/ticket', '{"x":1}', { Authorization: 'Bearer t', apikey: 'k', 'Content-Type': 'application/json' });
    assert.equal(reply.status, 200);
    assert.deepEqual(seen, ['POST /functions/v1/delete-account/ticket']);
  } finally { stop(); }
});

test('a delayed pantry write is held and reported, and other writes pass', async () => {
  const { call, send, seen, stop } = await start();
  try {
    await call('GET', '/__test/delay-write');
    assert.equal(await call('PATCH', shopping), 200);
    assert.equal(await call('POST', pantry), 200);
    send('PATCH', pantry).catch(() => {});
    let state = { writeStarted: false };
    for (let i = 0; i < 40 && !state.writeStarted; i++) state = JSON.parse((await send('GET', '/__test/wait-write')).body);
    assert.deepEqual(state, { pendingWrites: 1, writeStarted: true });
    assert.deepEqual(seen, [`PATCH ${shopping}`, `POST ${pantry}`]);
  } finally { stop(); }
});

test('an upstream that drops the connection answers 502', async () => {
  const { send, stop } = await start({ upstreamUp: false });
  try {
    assert.deepEqual(await send('GET', pantry), { status: 502, body: 'Local Supabase unavailable' });
  } finally { stop(); }
});

// KAN-127: data requests end after 20 s without an answer. The delayed write models a slow save
// that still answers (slice-1-1's abandoned-save check leaves the screen while it is pending), so
// it must answer well before that timeout; a longer delay would turn it into an unconfirmed write.
test('the delayed write answers well before the app\'s data timeout', () => {
  const fs = require('node:fs');
  const { load } = require('./helpers.cjs');
  const { DATA_REQUEST_TIMEOUT_MS } = load('lib/auth-timeout.ts');
  const source = fs.readFileSync(path.join(__dirname, '../scripts/e2e-proxy.cjs'), 'utf8');
  const delays = [...source.matchAll(/if \(delayed\) \{[^}]*await sleep\((\d+)\)/g)].map(m => Number(m[1]));
  assert.equal(delays.length, 1, 'exactly one delayed-write sleep in the proxy');
  assert.ok(delays[0] <= DATA_REQUEST_TIMEOUT_MS - 5000, `delay ${delays[0]} ms leaves under 5 s before the ${DATA_REQUEST_TIMEOUT_MS} ms data timeout`);
  assert.ok(delays[0] >= 10000, `delay ${delays[0]} ms is too short for the flow to leave the screen while the save is pending`);
});

// KAN-135: the one fixed fixture action behind /__test/outside-write. A stand-in script records its
// arguments, so the proxy never reaches a real stack here.
function stand(exitCode) {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proxy-outside-'));
  const script = path.join(dir, 'fixture.cjs');
  fs.writeFileSync(script, `require('node:fs').writeFileSync(${JSON.stringify(path.join(dir, 'args.json'))}, JSON.stringify(process.argv.slice(2))); process.exit(${exitCode});`);
  return { script, args: () => JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8')), done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('outside-write answers 200 only after the fixture command finished, with fixed arguments and no upstream traffic', async () => {
  const fixture = stand(0);
  const { send, seen, stop } = await start({ fixtureScript: fixture.script });
  try {
    assert.equal((await send('POST', '/__test/outside-write?name=Evil&cmd=x')).status, 200);
    assert.equal(require('node:fs').existsSync(path.join(path.dirname(fixture.script), 'args.json')), false, 'only the exact path runs it');
    const reply = await send('POST', '/__test/outside-write');
    assert.equal(reply.status, 200);
    assert.deepEqual(fixture.args(), ['outside-write'], 'the request cannot add arguments');
    assert.deepEqual(seen, []);
  } finally { stop(); fixture.done(); }
});

test('outside-write answers 500 when the fixture command fails', async () => {
  const fixture = stand(3);
  const { send, stop } = await start({ fixtureScript: fixture.script });
  try {
    const reply = await send('POST', '/__test/outside-write');
    assert.equal(reply.status, 500);
    assert.match(reply.body, /failed \(exit 3\)/);
  } finally { stop(); fixture.done(); }
});

test('outside-write accepts POST only and refuses a request that carries an Origin header (final review)', async () => {
  const fixture = stand(0);
  const { send, stop } = await start({ fixtureScript: fixture.script });
  const ran = () => require('node:fs').existsSync(path.join(path.dirname(fixture.script), 'args.json'));
  try {
    for (const method of ['GET', 'PUT', 'PATCH']) assert.equal((await send(method, '/__test/outside-write')).status, 405, method);
    assert.equal(ran(), false, 'a wrong method runs nothing');
    assert.equal((await send('POST', '/__test/outside-write', '{}', { Origin: 'http://evil.example' })).status, 403);
    assert.equal(ran(), false, 'a browser request runs nothing');
    assert.equal((await send('POST', '/__test/outside-write')).status, 200);
    assert.equal(ran(), true);
  } finally { stop(); fixture.done(); }
});

test('the fixture script override is honoured only together with PANTRY_PROXY_PORT (final review)', async () => {
  const withPort = stand(0);
  const first = await start({ fixtureScript: withPort.script });
  try {
    assert.equal((await first.send('POST', '/__test/outside-write')).status, 200);
    assert.deepEqual(withPort.args(), ['outside-write'], 'with the port set the stand-in runs');
  } finally { first.stop(); withPort.done(); }
  const withoutPort = stand(0);
  const log = path.join(path.dirname(withoutPort.script), 'spawned.json');
  const second = await start({ fixtureScript: withoutPort.script, withPort: false, spawnLog: log });
  try {
    assert.equal((await second.send('POST', '/__test/outside-write')).status, 200);
    const args = JSON.parse(require('node:fs').readFileSync(log, 'utf8'));
    assert.ok(!args.includes(withoutPort.script), 'the override is ignored without the port');
    assert.match(args[0], /tsx[\\/]dist[\\/]cli\.mjs$/);
    assert.match(args[1], /e2e-fixtures\.ts$/);
    assert.equal(args[2], 'outside-write');
  } finally { second.stop(); withoutPort.done(); }
});

test('the proxy source runs exactly one fixed fixture command', () => {
  const source = require('node:fs').readFileSync(path.join(__dirname, '../scripts/e2e-proxy.cjs'), 'utf8');
  assert.equal([...source.matchAll(/spawn\(/g)].length, 1);
  assert.equal([...source.matchAll(/'outside-write'/g)].length, 2, 'the fixed command appears only in its two argument lists');
});

// KAN-332: the request log for device performance runs keeps timing, sizes and the request shape, never secrets.
test('the request log records one line per forwarded request without query values, headers or bodies', async () => {
  const fs = require('node:fs');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'proxy-log-'));
  const logFile = path.join(dir, 'requests.jsonl');
  const { send, stop } = await start({ logFile });
  try {
    await send('GET', '/rest/v1/pantry_items?select=*&household_id=eq.hh-secret-id&offset=200&limit=200');
    await send('POST', '/auth/v1/token?grant_type=password', '{"password":"pw-secret-value"}', { Authorization: 'Bearer tok-secret-value' });
    await send('GET', '/__test/restore');
    const text = fs.readFileSync(logFile, 'utf8');
    for (const secret of ['hh-secret-id', 'pw-secret-value', 'tok-secret-value']) assert.ok(!text.includes(secret), `the log must not contain ${secret}`);
    const lines = text.trim().split('\n').map(line => JSON.parse(line));
    assert.equal(lines.length, 2, 'control requests are not logged');
    assert.equal(lines[0].path, '/rest/v1/pantry_items?select=*&household_id=~&offset=200&limit=200');
    assert.equal(lines[1].path, '/auth/v1/token?grant_type=password');
    assert.deepEqual(lines.map(line => [line.method, line.status, line.responseBytes]), [['GET', 200, 2], ['POST', 200, 2]]);
    assert.equal(lines[1].requestBytes, Buffer.byteLength('{"password":"pw-secret-value"}'));
    for (const line of lines) {
      assert.ok(Number.isFinite(line.ms) && line.ms >= 0, 'duration in milliseconds');
      assert.ok(!Number.isNaN(Date.parse(line.start)), 'start is an ISO time');
    }
  } finally { stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a request log that cannot be written leaves the proxy answering (review finding)', async () => {
  const fs = require('node:fs');
  // A directory as the log path makes every append fail.
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'proxy-badlog-'));
  const { call, stop } = await start({ logFile: dir });
  try {
    assert.equal(await call('GET', pantry), 200);
    assert.equal(await call('GET', shopping), 200, 'the proxy still answers after a failed log write');
  } finally { stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
