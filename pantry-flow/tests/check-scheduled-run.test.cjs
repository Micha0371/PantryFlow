const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluate, main } = require('../scripts/check-scheduled-run.cjs');

// KAN-337: pure evaluation and the fetch wiring, with inline fixtures and an injected fetch: no network.

const NOW = Date.parse('2026-12-23T12:00:00Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const ago = ms => new Date(NOW - ms).toISOString();
const active = { state: 'active' };
const runs = (...items) => ({ workflow_runs: items });
const run = (createdAt, extra = {}) => ({ created_at: createdAt, html_url: 'https://example.test/run/1', status: 'completed', conclusion: 'success', ...extra });
const check = (workflow, runList) => evaluate({ workflow, runs: runList, now: NOW });

test('a fresh successful run passes', () => {
  assert.equal(check(active, runs(run(ago(10 * 60 * MINUTE)))).code, 0);
});

test('a run 8 days minus a minute old passes', () => {
  assert.equal(check(active, runs(run(ago(8 * DAY - MINUTE)))).code, 0);
});

test('a run 8 days plus a minute old fails with exit 1', () => {
  const result = check(active, runs(run(ago(8 * DAY + MINUTE))));
  assert.equal(result.code, 1);
  assert.match(result.message, /older than 8 days/);
});

test('no scheduled run fails with exit 1', () => {
  const result = check(active, runs());
  assert.equal(result.code, 1);
  assert.match(result.message, /No scheduled run/);
});

test('a cancelled newest run fails with exit 1 even when it is recent', () => {
  const result = check(active, runs(run(ago(MINUTE), { conclusion: 'cancelled' })));
  assert.equal(result.code, 1);
  assert.match(result.message, /cancelled/);
});

test('a workflow disabled for inactivity fails with exit 1, even with a recent run', () => {
  const result = check({ state: 'disabled_inactivity' }, runs(run(ago(MINUTE))));
  assert.equal(result.code, 1);
  assert.match(result.message, /disabled_inactivity/);
});

test('a still-running newest run within 8 days passes', () => {
  assert.equal(check(active, runs(run(ago(MINUTE), { status: 'in_progress', conclusion: null }))).code, 0);
});

test('a red newest run still passes: that is the alert job\'s signal, not this check', () => {
  assert.equal(check(active, runs(run(ago(MINUTE), { conclusion: 'failure' }))).code, 0);
});

test('a malformed body is exit 2, never a pass', () => {
  const cases = [[null, runs()], [{}, runs()], [active, null], [active, {}], [active, { workflow_runs: 'x' }], [active, runs(run('not a date'))], [active, runs({})]];
  for (const [workflow, list] of cases) assert.equal(check(workflow, list).code, 2, JSON.stringify([workflow, list]));
});

const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const fetchFor = (workflowBody, runsBody, calls = []) => async (url, options) => {
  calls.push({ url, options });
  return url.includes('/runs?') ? runsBody : workflowBody;
};

test('main fetches both endpoints without credentials, with the right query, headers and timeout, and returns exit 0', async () => {
  const calls = [];
  const lines = [];
  const code = await main({ fetch: fetchFor(response(active), response(runs(run(ago(MINUTE)))), calls), now: NOW, log: line => lines.push(line) });
  assert.equal(code, 0);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/api\.github\.com\/repos\/Micha0371\/PantryFlow\/actions\/workflows\/pantryflow-tests\.yml\?_=\d+$/);
  assert.match(calls[1].url, /\/runs\?event=schedule&branch=main&per_page=5&_=\d+$/);
  for (const { options } of calls) {
    assert.equal(options.headers.Accept, 'application/vnd.github+json');
    assert.ok(options.headers['User-Agent']);
    assert.deepEqual(Object.keys(options.headers).sort(), ['Accept', 'User-Agent']);
    assert.ok(options.signal instanceof AbortSignal);
  }
  assert.equal(lines.length, 1);
});

test('main maps an HTTP error to exit 2', async () => {
  const lines = [];
  // The error responses carry a healthy-looking body, so only the status check can make this exit 2.
  const code = await main({ fetch: fetchFor(response(active, 403), response(runs(run(ago(MINUTE)))), []), now: NOW, log: line => lines.push(line) });
  assert.equal(code, 2);
  assert.match(lines[0], /Could not check: HTTP 403/);
  const second = await main({ fetch: fetchFor(response(active), response(runs(run(ago(MINUTE))), 500)), now: NOW, log: () => {} });
  assert.equal(second, 2);
});

test('main maps a thrown fetch to exit 2', async () => {
  const lines = [];
  const code = await main({ fetch: async () => { throw new Error('network down'); }, now: NOW, log: line => lines.push(line) });
  assert.equal(code, 2);
  assert.match(lines[0], /Could not check: network down/);
});

test('main maps a malformed body to exit 2 and an inactive workflow to exit 1', async () => {
  const bad = await main({ fetch: fetchFor(response(active), response({})), now: NOW, log: () => {} });
  assert.equal(bad, 2);
  const off = await main({ fetch: fetchFor(response({ state: 'disabled_manually' }), response(runs())), now: NOW, log: () => {} });
  assert.equal(off, 1);
});
