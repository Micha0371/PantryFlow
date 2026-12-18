'use strict';
// FV-B7: does the mail provider's Idempotency-Key replay behave as the deletion ledger relies on? Run by the owner only:
//   node scripts/check-ledger-replay.cjs --env-file <absolute path outside any git checkout>
// The file is the send file of the deploy-gate secrets item in the operator guide
// (docs/release-readiness/2026-12-06-in-app-deletion-operator-guide.md), not the secrets file used for
// `supabase secrets set`: it holds PF_LEDGER_API_KEY, PF_LEDGER_FROM and PF_LEDGER_TO as NAME=value lines (a
// `NAME: value` line never sets NAME, so such a file fails as missing values). This sends three real messages under one
// key and prints status codes and verdicts only: never the key, an address, a message id or a response body (those stay
// in memory).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const providerUrl = 'https://api.resend.com/emails';
const repoRoot = path.resolve(__dirname, '../..');
const PROBE_TEXT = '{"kind":"fvb7_probe"}';
const CHANGED_TEXT = '{"kind":"fvb7_probe_changed"}';
const INVALID = 'invalid_idempotent_request';
const CONCURRENT = 'concurrent_idempotent_requests';
const is2xx = status => status >= 200 && status < 300;

function parseEnv(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/u)) {
    // A leading `export ` is stripped: the same file may be sourced by a shell, and `export PF_LEDGER_URL=...` must still be refused.
    const line = raw.trim().replace(/^export\s+/u, '');
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at < 1) continue;
    values[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/u, '$2');
  }
  return values;
}

function insideRepository(file) {
  const resolve = value => { try { return fs.realpathSync.native(value); } catch { return path.resolve(value); } };
  const relative = path.relative(resolve(repoRoot), resolve(file));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// True when the file sits under any directory that holds a `.git` entry (a directory, or a file in a worktree): any checkout, not only this one.
function insideGitCheckout(file) {
  let dir;
  // Fail closed: a path that cannot be resolved cannot be proven to sit outside a checkout.
  try { dir = path.dirname(fs.realpathSync.native(file)); } catch (error) { throw new Error(`the env file path could not be resolved (${/^[A-Z0-9_]+$/u.test(error?.code) ? error.code : 'error'})`); }
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

// Errors name the variable or the rule, never a value.
function loadConfig(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('--env-file needs an absolute path');
  if (insideRepository(file)) throw new Error('the env file is inside the repository; keep it outside');
  if (insideGitCheckout(file)) throw new Error('the env file is under a git checkout; keep it outside');
  let text;
  // Only the error code is printed: the path is the owner's, not a secret, but the output is status only.
  try { text = fs.readFileSync(file, 'utf8'); } catch (error) { throw new Error(`the env file could not be read (${/^[A-Z0-9_]+$/u.test(error?.code) ? error.code : 'error'})`); }
  // Any assignment form (plain, exported, YAML-style) is refused on the raw text, before parsing.
  if (/^\s*(export\s+)?PF_LEDGER_URL\s*[:=]/mu.test(text)) throw new Error(`PF_LEDGER_URL must not be set; the only URL used is ${providerUrl}`);
  const values = parseEnv(text);
  if ('PF_LEDGER_URL' in values) throw new Error(`PF_LEDGER_URL must not be set; the only URL used is ${providerUrl}`);
  for (const name of ['PF_LEDGER_API_KEY', 'PF_LEDGER_FROM', 'PF_LEDGER_TO']) {
    if (!values[name]) throw new Error(`${name} is missing in the env file`);
  }
  return { apiKey: values.PF_LEDGER_API_KEY, from: values.PF_LEDGER_FROM, to: values.PF_LEDGER_TO };
}

// steps: [first, repeat, changed], each { status, id, name } (id and name read from the body in memory).
function classifyReplay(steps) {
  const [first, repeat, changed] = steps;
  const sameId = typeof first.id === 'string' && first.id !== '' && first.id === repeat.id;
  const problems = [];
  if (!is2xx(first.status)) problems.push('the ledger does not accept');
  if (!is2xx(repeat.status)) problems.push('the repeat was not accepted');
  else if (!sameId) problems.push('the repeat did not return the same message id');
  if (is2xx(changed.status)) problems.push('the key does not bind the payload');
  else if (changed.status !== 409 || changed.name !== INVALID) problems.push(`the changed payload was not answered 409 ${INVALID}`);
  return { ok: problems.length === 0, problems, observed: { first: first.status, repeat: repeat.status, changed: changed.status, sameId } };
}

async function sendOnce(fetchImpl, config, key, text) {
  const body = JSON.stringify({ from: config.from, to: [config.to], subject: key, text });
  let response;
  try {
    response = await fetchImpl(providerUrl, {
      method: 'POST', redirect: 'manual', body,
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
    });
  } catch { return { status: 0 }; }
  let parsed = {};
  try { parsed = JSON.parse(await response.text()); } catch { /* no JSON body */ }
  return { status: response.status, id: typeof parsed?.id === 'string' ? parsed.id : undefined, name: typeof parsed?.name === 'string' ? parsed.name : undefined };
}

async function runReplayCheck({ envFile, fetch: fetchImpl = fetch, log = console.log, sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
  const config = loadConfig(envFile);
  const key = `fvb7-${crypto.randomUUID()}`;
  // A 409 concurrent_idempotent_requests means the first request is still in flight: wait 2 s, repeat once, no verdict.
  const send = async (label, text) => {
    let result = await sendOnce(fetchImpl, config, key, text);
    log(`${label}: ${result.status}`);
    if (result.status === 409 && result.name === CONCURRENT) {
      await sleep(2000);
      result = await sendOnce(fetchImpl, config, key, text);
      log(`${label} (retry): ${result.status}`);
    }
    return result;
  };
  const first = await send('send 1 first', PROBE_TEXT);
  if (!is2xx(first.status)) { log('FAIL: the ledger does not accept'); return 1; }
  const repeat = await send('send 2 repeat', PROBE_TEXT);
  if (!is2xx(repeat.status)) {
    log(repeat.status === 409 && repeat.name === CONCURRENT ? 'no verdict: the repeat was still in flight; run again later' : 'FAIL: the repeat was not accepted');
    return 1;
  }
  const changed = await send('send 3 changed', CHANGED_TEXT);
  const verdict = classifyReplay([first, repeat, changed]);
  if (changed.status === 409 && changed.name === CONCURRENT) log('FAIL: no verdict, the changed send was still in flight after one retry');
  else if (verdict.ok) log('PASS: accepted, same-id repeat and 409 invalid_idempotent_request');
  else for (const problem of verdict.problems) log(`FAIL: ${problem}`);
  return verdict.ok ? 0 : 1;
}

module.exports = { classifyReplay, runReplayCheck, loadConfig, providerUrl };

if (require.main === module) {
  const args = process.argv.slice(2);
  const index = args.indexOf('--env-file');
  if (args.length !== 2 || index !== 0) {
    console.error('Usage: node scripts/check-ledger-replay.cjs --env-file <absolute path outside any git checkout>');
    process.exitCode = 2;
  } else {
    runReplayCheck({ envFile: args[1] }).then(code => { process.exitCode = code; }, error => {
      console.error(`Replay check failed: ${String(error?.message ?? 'error').replace(/[\r\n]+/gu, ' ')}`);
      process.exitCode = 1;
    });
  }
}
