// Local test-only transport: real Auth/PostgREST with controllable pantry faults.
// No production imports, hosted URLs, tokens, or database bypass.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
// Port overrides exist only for the proxy's own unit test; e2e runs use the defaults.
const listenPort = Number(process.env.PANTRY_PROXY_PORT ?? 54329);
const upstreamPort = Number(process.env.PANTRY_PROXY_UPSTREAM_PORT ?? 54321);
// The one fixture action the proxy can run, fixed here: no part of it comes from a request.
// PANTRY_PROXY_FIXTURE_SCRIPT replaces the script only in the proxy's own unit test, which also sets
// PANTRY_PROXY_PORT; an e2e run (default port) always runs the fixed fixture script.
const root = path.join(__dirname, '..');
const outsideWriteArgs = process.env.PANTRY_PROXY_PORT !== undefined && process.env.PANTRY_PROXY_FIXTURE_SCRIPT
  ? [process.env.PANTRY_PROXY_FIXTURE_SCRIPT, 'outside-write']
  : [path.join(root, 'node_modules/tsx/dist/cli.mjs'), path.join(root, 'scripts/e2e-fixtures.ts'), 'outside-write'];
let failReads = false;
let failShoppingReads = false;
let delayWrites = false;
let pendingWrites = 0;
let writeStarted = false;

const json = (res, status, value) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Runs the fixture's outside-write once and resolves with its exit code.
const runOutsideWrite = () => new Promise(resolve => {
  const child = spawn(process.execPath, outsideWriteArgs, { cwd: root, stdio: 'inherit' });
  child.once('error', () => resolve(1));
  child.once('exit', code => resolve(code ?? 1));
});

// /__test/* switches faults on and off, reports the delayed-write state and runs the outside write.
async function control(req, res) {
  if (req.url === '/__test/fail-reads') failReads = true;
  else if (req.url === '/__test/fail-shopping-reads') failShoppingReads = true;
  else if (req.url === '/__test/restore') { failReads = false; failShoppingReads = false; delayWrites = false; }
  else if (req.url === '/__test/delay-write') { delayWrites = true; writeStarted = false; }
  else if (req.url === '/__test/wait-write') await sleep(500);
  else if (req.url === '/__test/outside-write') {
    // A page in the phone's browser could fire a GET or a cross-origin form post at this port:
    // only a POST without an Origin header (Maestro's HTTP client sends none) runs the fixture.
    req.resume();
    if (req.method !== 'POST') return json(res, 405, { outsideWrite: 'POST only' });
    if (req.headers.origin !== undefined) return json(res, 403, { outsideWrite: 'browser requests refused' });
    // Answers only after the fixture finished: Maestro's next step must see the row.
    const code = await runOutsideWrite();
    if (code !== 0) return json(res, 500, { outsideWrite: `failed (exit ${code})` });
  }
  json(res, 200, { pendingWrites, writeStarted });
}

// The message for an active read fault on this request, if any.
function readFault(req) {
  if (req.method !== 'GET') return null;
  if (failReads && req.url.startsWith('/rest/v1/pantry_items')) return 'Intentional local pantry read failure';
  if (failShoppingReads && req.url.startsWith('/rest/v1/pantry_shopping_items')) return 'Intentional local shopping read failure';
  return null;
}

// Signup and resend must carry S256 PKCE, as the native app sends it.
function lacksPkce(req, body) {
  if (!req.url.startsWith('/auth/v1/signup') && !req.url.startsWith('/auth/v1/resend')) return false;
  let payload;
  try { payload = JSON.parse(body.toString()); } catch { payload = {}; }
  return payload.code_challenge_method !== 's256';
}

// Request log for device performance runs (KAN-332, KAN-111): off unless PANTRY_PROXY_LOG names a file, so e2e runs
// never write it. One JSON line per forwarded request: start time, duration, method, path, status and bytes.
// The query keeps its parameter names but only the values of KEPT_PARAMS; no headers, bodies or tokens are logged.
const logFile = process.env.PANTRY_PROXY_LOG;
let logFailed = false;
const KEPT_PARAMS = new Set(['offset', 'limit', 'select', 'grant_type']);
function loggedPath(url) {
  const parsed = new URL(url, 'https://parse.invalid');
  const query = [...parsed.searchParams.keys()].map(key => (KEPT_PARAMS.has(key) ? `${key}=${parsed.searchParams.get(key)}` : `${key}=~`));
  return query.length ? `${parsed.pathname}?${query.join('&')}` : parsed.pathname;
}
function logRequest(req, arrived, status, requestBytes, responseBytes) {
  if (!logFile) return;
  const line = { start: new Date(arrived.wall).toISOString(), ms: Number(process.hrtime.bigint() - arrived.hr) / 1e6,
    method: req.method, path: loggedPath(req.url), status, requestBytes, responseBytes };
  // A log that cannot be written must not take the proxy down mid-run: report it once and carry on.
  try { fs.appendFileSync(logFile, `${JSON.stringify(line)}\n`); } catch (error) {
    if (!logFailed) console.error(`Request log not written: ${error.message}`);
    logFailed = true;
  }
}

function forward(req, res, body, delayed, arrived) {
  const upstream = http.request({ hostname: '127.0.0.1', port: upstreamPort, path: req.url, method: req.method,
    headers: { ...req.headers, host: `127.0.0.1:${upstreamPort}` } }, response => {
    res.writeHead(response.statusCode, response.headers);
    let responseBytes = 0;
    response.on('data', chunk => { responseBytes += chunk.length; });
    response.pipe(res);
    response.on('end', () => {
      if (delayed) pendingWrites--;
      logRequest(req, arrived, response.statusCode, body.length, responseBytes);
    });
  });
  upstream.on('error', () => { res.writeHead(502); res.end('Local Supabase unavailable'); logRequest(req, arrived, 502, body.length, 0); });
  upstream.end(body);
}

const server = http.createServer(async (req, res) => {
  if (req.url.startsWith('/__test/')) return control(req, res);
  const arrived = { wall: Date.now(), hr: process.hrtime.bigint() };
  const fault = readFault(req);
  if (fault) return json(res, 503, { message: fault });
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  if (lacksPkce(req, body)) return json(res, 400, { message: 'Native confirmation test requires S256 PKCE' });
  const delayed = delayWrites && req.url.startsWith('/rest/v1/pantry_items') && req.method === 'PATCH';
  // 12 s: long enough to leave the screen mid-save, well under the 20 s data timeout (KAN-127).
  if (delayed) { writeStarted = true; pendingWrites++; await sleep(12000); }
  forward(req, res, body, delayed, arrived);
});
server.listen(listenPort, '127.0.0.1', () => process.send?.({ ready: true, port: server.address().port }));
process.on('SIGTERM', () => server.close(() => process.exit()));
