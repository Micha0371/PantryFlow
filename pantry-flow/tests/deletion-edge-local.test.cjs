const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { edgeEnvText, sinkHost, issuer } = require('../scripts/run-edge-local.cjs');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('edge env file holds only non-hosted placeholders and the local issuer', () => {
  const text = edgeEnvText({ host: 'host.docker.internal', port: 54326 });
  const entries = Object.fromEntries(text.trim().split('\n').map(line => line.split(/=(.*)/su).slice(0, 2)));
  assert.deepEqual(Object.keys(entries).sort(), ['PF_LEDGER_API_KEY', 'PF_LEDGER_FROM', 'PF_LEDGER_TO', 'PF_LEDGER_URL', 'PF_PUBLIC_AUTH_ISSUER']);
  assert.equal(entries.PF_PUBLIC_AUTH_ISSUER, issuer);
  assert.equal(entries.PF_LEDGER_URL, 'http://host.docker.internal:54326/emails');
  assert.doesNotMatch(text, /resend|re_[A-Za-z0-9]{8}|eyJ|supabase\.co/iu, 'no hosted URL, provider key or JWT');
  assert.match(entries.PF_LEDGER_FROM, /\.invalid$/u);
  assert.match(entries.PF_LEDGER_TO, /\.invalid$/u);
  assert.doesNotMatch(text, /DENO_TLS_CA_STORE/u);
});

test('edge env file adds the system CA store only when a local CA certificate is supplied', () => {
  assert.match(edgeEnvText({ host: 'h', systemStore: true }), /^DENO_TLS_CA_STORE=mozilla,system$/mu);
});

test('the ledger sink host is the Docker Desktop name, the stack gateway on Linux, or an explicit override', () => {
  const never = () => { throw new Error('must not inspect'); };
  assert.equal(sinkHost('win32', {}, never), 'host.docker.internal');
  assert.equal(sinkHost('darwin', {}, never), 'host.docker.internal');
  assert.equal(sinkHost('linux', { PF_EDGE_SINK_HOST: '10.1.2.3' }, never), '10.1.2.3');
  assert.equal(sinkHost('linux', {}, () => ({ stdout: '172.18.0.1 \n' })), '172.18.0.1');
  assert.throws(() => sinkHost('linux', {}, () => ({ stdout: '' })), /PF_EDGE_SINK_HOST/u);
});

test('the Edge integration test is listed in test:integration and wrapped by the serve helper', () => {
  const { scripts } = JSON.parse(read('package.json'));
  assert.ok(scripts['test:integration'].split(/\s+/u).includes('tests/integration/deletion-edge.integration.ts'));
  assert.match(read('scripts/run-local-db.cjs'), /files\.includes\(edgeTest\)\s*\?\s*require\('\.\/run-edge-local\.cjs'\)\.withEdgeFunction/u);
  assert.match(read('supabase/config.toml'), /\[functions\.delete-account\]\s+verify_jwt = true/u);
});
