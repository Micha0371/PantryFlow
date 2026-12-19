'use strict';
// A local stand-in for the deletion ledger mail provider, for the e2e deletion flows (KAN-74). The served delete-account function
// posts its intent / outcome / account-deleted messages to scripts/run-edge-local.cjs's PF_LEDGER_URL (port 54326); this sink
// answers 200 and appends one line per message to .verification/edge/ledger-sink.jsonl. Only the message key, kind, user id,
// request id and arrival time are kept: no header, address or body text. Local stack only; holds dummy values.
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const defaultBindHost = '127.0.0.1';
const ledgerFile = path.join(__dirname, '..', '.verification/edge/ledger-sink.jsonl');

// Pure: the record kept for one posted message, or null when it is not a ledger message.
function recordOf(rawBody, now = Date.now()) {
  try {
    const envelope = JSON.parse(rawBody);
    const payload = JSON.parse(envelope.text);
    if (typeof envelope.subject !== 'string' || typeof payload.user_id !== 'string' || typeof payload.kind !== 'string') return null;
    return { at: now, key: envelope.subject, kind: payload.kind, user: payload.user_id, request: payload.request_id ?? null };
  } catch { return null; }
}

// Pure: a bind address must be one concrete IPv4 address. The wildcard (0.0.0.0, ::, empty) would expose the sink on every interface.
function assertBindHost(bindHost) {
  if (typeof bindHost !== 'string' || !net.isIPv4(bindHost) || bindHost === '0.0.0.0') {
    throw new TypeError('The ledger sink needs one concrete IPv4 bind address, never a wildcard');
  }
  return bindHost;
}

// Starts the sink on `port`, listening on `bindHost` only (KAN-219; default loopback, so a caller without Docker needs nothing).
// Where the edge container is told to post is a separate matter (sinkHost in scripts/run-edge-local.cjs): on Linux the caller passes
// the stack network gateway from sinkBindHost. Resolves with { port, host, close }.
async function startLedgerSink(port, file = ledgerFile, bindHost = defaultBindHost) {
  assertBindHost(bindHost);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const record = recordOf(Buffer.concat(chunks).toString('utf8'));
    if (!record) { response.writeHead(400).end('{}'); return; }
    fs.appendFileSync(file, `${JSON.stringify(record)}\n`);
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'local-sink' }));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, bindHost, () => resolve({
      port: server.address().port,
      host: server.address().address,
      close: () => new Promise(done => { server.closeAllConnections(); server.close(() => done()); }),
    }));
  });
}

// The recorded messages, oldest first; an absent file is an empty ledger.
function readLedger(file = ledgerFile) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; }
}

// Run as a forked child (scripts/run-e2e.cjs): the runner blocks its own event loop in spawnSync for every Maestro flow, so the sink
// must live in its own process. Port from PANTRY_E2E_SINK_PORT (0 = ephemeral), optional file from PANTRY_E2E_SINK_FILE, optional bind
// address from PANTRY_E2E_SINK_BIND (unset = loopback; the runner sets it from sinkBindHost); one ready message over IPC.
if (require.main === module && process.send) {
  startLedgerSink(Number(process.env.PANTRY_E2E_SINK_PORT ?? 0), process.env.PANTRY_E2E_SINK_FILE || ledgerFile, process.env.PANTRY_E2E_SINK_BIND || undefined).then(sink => {
    const stop = () => sink.close().then(() => process.exit(0));
    process.on('SIGTERM', stop);
    process.on('disconnect', stop);
    process.send({ ready: true, port: sink.port });
  }, error => { console.error(error.message); process.exit(1); });
}

module.exports = { ledgerFile, recordOf, startLedgerSink, readLedger, assertBindHost };
