'use strict';
// Hosted account-deletion checks (KAN-59). The owner runs this against the hosted project under named
// goes; it is never run by the test suite against hosted (the tests inject a fake fetch).
//   --accounts <LETTERS> [--ids]   credentials, one sign-in, one household and one membership; never calls the function
//   --signing <LETTER>             JWKS and token algorithm; creates and ends one session
//   --paused-smoke [<LETTER>]      paused-project smoke: /ticket only, never /status or /request (bare = S)
//   --rpc-denied <LETTER>          the nine pf_deletion_* RPCs and the private schema are denied (all-zero UUIDs only)
//   --window-delete <LETTER>       C, D or E only: deletes the account, then the old token must read and write nothing
//   --window-mapping <LETTER>      C, D or E only: ends after /status, never deletes
// Public (publishable or anon) key only; any other project URL or a secret key is refused. Output is
// PASS/FAIL lines with status codes and a fixed list of codes; never a token, key, email or body.
// It never creates accounts and never calls or wraps any account-creation flag.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXPECTED_URL = 'https://oiqteedkfwmcertgxqga.supabase.co';
const ZERO = '00000000-0000-0000-0000-000000000000';
const FUNCTION_ROUTE = '/functions/v1/delete-account';
const SIGNING_ALGS = ['ES256', 'RS256', 'EdDSA'];
const DISPOSABLE = ['C', 'D', 'E'];
const REFUSED_FOR_FUNCTION_MODES = ['A', 'B', 'N'];
// Only these codes are ever printed; any other body code is shown as `other`, a missing one as `none`.
const KNOWN_CODES = new Set(['ticket', 'deleted', 'not_deleted', 'maintenance', 'try_later', 'unknown', 'reauthenticate',
  'unauthenticated', 'not_fresh', 'rate_limited', 'in_progress', 'already_deleted', 'superseded', 'unexpected_field',
  'bad_request', 'not_found', 'internal', 'no_household', 'multiple_households', 'extra_members', 'membership_mismatch',
  'foreign_attribution', 'invalid_credentials', 'user_not_found', 'session_not_found', 'refresh_token_not_found',
  'refresh_token_already_used', 'bad_jwt', 'no_authorization', 'validation_failed', 'over_request_rate_limit',
  '42501', 'PGRST106', 'PGRST202', 'PGRST301', 'PGRST302']);
const RPCS = [
  ['pf_deletion_call_claim', ['p_user']],
  ['pf_deletion_call_release', ['p_user', 'p_call']],
  ['pf_deletion_issue_ticket', ['p_user', 'p_call']],
  ['pf_deletion_admit', ['p_user', 'p_ticket', 'p_call']],
  ['pf_delete_own_account', ['p_user', 'p_request', 'p_call']],
  ['pf_deletion_fence', ['p_user', 'p_call']],
  ['pf_deletion_fence_own', ['p_user', 'p_request']],
  ['pf_deletion_operator_fence', ['p_user']],
  ['pf_deletion_eligibility', ['p_user', 'p_call']],
];

const JWT_SHAPE = /eyJ[\w-]*\.[\w-]+\.[\w-]*/g;
const EMAIL_SHAPE = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
const KEY_SHAPE = /sb_(?:secret|publishable)_[\w-]+/g;
// Last line of defence: nothing token-, key- or email-shaped leaves through the output channel.
function scrub(text) {
  return String(text).replace(JWT_SHAPE, '[withheld]').replace(KEY_SHAPE, '[withheld]').replace(EMAIL_SHAPE, '[withheld]');
}
const knownCode = code => (typeof code !== 'string' ? 'none' : KNOWN_CODES.has(code) ? code : 'other');
const is2xx = status => status >= 200 && status < 300;
// The five app tables the old access token of a deleted account must read as empty, and the two it must not write.
const STALE_READ_TABLES = ['profiles', 'pantry_households', 'pantry_household_members', 'pantry_items', 'pantry_shopping_items'];
const STALE_WRITE_TABLES = ['pantry_items', 'pantry_shopping_items'];
const verdict = ok => (ok ? 'PASS' : 'FAIL');

// ----- classifiers (pure) -----

// replies: [no Authorization, anon key as bearer, tampered token, authenticated /ticket], each { status, code }.
function classifySmoke(replies) {
  const problems = [];
  const at = index => replies?.[index] ?? {};
  if (at(0).status !== 401) problems.push(`no Authorization answered ${at(0).status ?? 'nothing'}, expected 401`);
  if (at(1).status !== 401) problems.push(`the anon key as bearer answered ${at(1).status ?? 'nothing'}, expected 401`);
  if (at(2).status !== 401) problems.push(`the tampered token answered ${at(2).status ?? 'nothing'}, expected 401`);
  const ticket = at(3);
  if (!(ticket.status === 503 && ticket.code === 'maintenance')) {
    if (ticket.status === 401) {
      problems.push('401 on the authenticated ticket: a token-verification mismatch, a refused service secret key, or a gateway refusal (no function log line for the call)');
    } else if (ticket.status === 503 && ticket.code === 'try_later') {
      problems.push('503 try_later on the ticket: a missing or non-sb_secret_ service key (function log config_*), a grant fault, or a secret key the gateway refuses on PostgREST');
    } else if (ticket.status === 200) {
      problems.push('200 on the ticket: the project is not paused and a ticket was issued');
    } else {
      problems.push(`the authenticated ticket answered ${ticket.status ?? 'nothing'} ${ticket.code ?? 'none'}, expected 503 maintenance`);
    }
  }
  return { ok: problems.length === 0, problems };
}

// steps: [/ticket, fresh sign-in, /request, old token /ticket, refresh, password sign-in, stale-token reads and writes],
// each { status, code }; the last is { ok, problem }.
function classifyWindow(steps) {
  const problems = [];
  const at = index => steps?.[index];
  const expect = (index, name, pass) => {
    const step = at(index);
    if (!step) problems.push(`${name}: not run`);
    else if (!pass(step)) problems.push(`${name}: answered ${step.status} ${step.code ?? 'none'}`);
  };
  expect(0, 'ticket', s => s.status === 200 && s.code === 'ticket');
  expect(1, 'fresh sign-in', s => s.status === 200);
  expect(2, 'request', s => s.status === 200 && s.code === 'deleted');
  expect(3, 'old token ticket', s => s.status === 401);
  expect(4, 'refresh', s => s.status >= 400);
  expect(5, 'password sign-in', s => s.status === 400 && s.code === 'invalid_credentials');
  if (!at(6)) problems.push('stale token: not run');
  else if (at(6).ok !== true) problems.push(`stale token: ${at(6).problem ?? 'failed'}`);
  return { ok: problems.length === 0, problems };
}

// steps: [wrong ticket, body field, apikey only, /status], each { status, code }.
function classifyMapping(steps) {
  const problems = [];
  const check = (index, name, status, code) => {
    const step = steps?.[index];
    if (!step) problems.push(`${name}: not run`);
    else if (step.status !== status || (code !== undefined && step.code !== code)) problems.push(`${name}: answered ${step.status} ${step.code ?? 'none'}`);
  };
  check(0, 'wrong ticket', 401, 'reauthenticate');
  check(1, 'body field', 400);
  check(2, 'apikey only', 401);
  check(3, 'status', 200, 'not_deleted');
  return { ok: problems.length === 0, problems };
}

// rows: [{ letter, credentials, signedIn, memberships, households, signedOut }].
function classifyAccounts(rows) {
  const problems = [];
  for (const row of rows ?? []) {
    const why = !row.credentials ? 'credentials missing'
      : !row.signedIn ? 'sign-in failed'
        : row.memberships !== 1 ? `${row.memberships} memberships, expected 1`
          : row.households !== 1 ? `${row.households} households, expected 1`
            : row.signedOut === false ? 'sign-out failed' : null;
    if (why) problems.push(`${row.letter}: ${why}`);
  }
  return { ok: problems.length === 0, problems };
}

// input: { keys: [{ alg, kid }], header: { alg, kid }, iss }.
function classifySigning(input) {
  const problems = [];
  const keys = Array.isArray(input?.keys) ? input.keys : [];
  const header = input?.header ?? {};
  if (!keys.some(key => SIGNING_ALGS.includes(key.alg))) problems.push('the JWKS holds no ES256, RS256 or EdDSA key');
  if (!SIGNING_ALGS.includes(header.alg)) problems.push(`the token algorithm is ${safeToken(header.alg)}, expected ES256, RS256 or EdDSA`);
  if (typeof header.kid !== 'string' || !keys.some(key => key.kid === header.kid)) problems.push('the token kid is not in the JWKS');
  return { ok: problems.length === 0, problems, alg: safeToken(header.alg), iss: safeIssuer(input?.iss) };
}
function safeToken(value) { return typeof value === 'string' && /^[A-Za-z0-9_-]{1,16}$/.test(value) ? value : 'other'; }
function safeIssuer(value) { return typeof value === 'string' && /^https:\/\/[\w.-]+(?::\d+)?(?:\/[\w./-]*)?$/.test(value) ? value : 'other'; }

// One denied reply: { role: 'anon'|'authenticated', kind: 'rpc'|'schema', status, code }. Returns a problem or null.
function deniedProblem(reply) {
  const { status, code } = reply;
  if (is2xx(status)) return 'answered 2xx: the call was allowed';
  if (status === 401 && code !== '42501') return 'gateway refused the key';
  if (status === 404 && code === 'PGRST202') return 'signature mismatch';
  const [want, wantCode] = reply.kind === 'schema' ? [406, 'PGRST106'] : [reply.role === 'anon' ? 401 : 403, '42501'];
  return status === want && code === wantCode ? null : `answered ${status} ${code ?? 'none'}, expected ${want} ${wantCode}`;
}
function classifyDenied(replies) {
  const problems = [];
  for (const reply of replies ?? []) {
    const problem = deniedProblem(reply);
    if (problem) problems.push(`${reply.role} ${reply.name ?? reply.kind}: ${problem}`);
  }
  return { ok: problems.length === 0, problems };
}

// ----- plumbing -----

function readEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .filter(line => line.trim() && !line.trim().startsWith('#') && line.includes('='))
    .map(line => { const at = line.indexOf('='); return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^['"]|['"]$/g, '')]; }));
}
function loadEnv() {
  const root = path.resolve(__dirname, '..');
  return { ...readEnvFile(path.join(root, '.env')), ...readEnvFile(path.join(root, '.env.verification.local')), ...process.env };
}

function b64urlJson(part) {
  try { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); } catch { return null; }
}
// Decodes the signature, flips the lowest bit of its last byte and re-encodes it.
function tamper(token) {
  const parts = String(token).split('.');
  const signature = Buffer.from(parts[2] ?? '', 'base64url');
  if (parts.length !== 3 || signature.length === 0) throw new Error('not a signed token');
  signature[signature.length - 1] ^= 1;
  return `${parts[0]}.${parts[1]}.${signature.toString('base64url')}`;
}

function keyProblem(key) {
  if (typeof key !== 'string' || key === '') return 'no public key configured';
  if (key.startsWith('sb_secret_')) return 'refusing a secret key';
  if (key.startsWith('sb_publishable_')) return null;
  const role = b64urlJson(key.split('.')[1] ?? '')?.role;
  return role === 'anon' ? null : 'only a publishable or anon key is allowed';
}

function parseArgs(argv) {
  const modes = ['--accounts', '--signing', '--paused-smoke', '--rpc-denied', '--window-delete', '--window-mapping'];
  const found = argv.filter(arg => modes.includes(arg));
  if (found.length !== 1) throw new Error('give exactly one of ' + modes.join(', '));
  const mode = found[0];
  const rest = argv.filter(arg => arg !== '--ids');
  const index = rest.indexOf(mode);
  const next = rest[index + 1];
  const ids = argv.includes('--ids');
  if (ids && mode !== '--accounts') throw new Error('--ids belongs to --accounts');
  const operand = next !== undefined && !next.startsWith('--') ? next : undefined;
  if (rest.length > index + (operand === undefined ? 1 : 2) || index !== 0) throw new Error('unexpected arguments');
  if (mode === '--accounts') {
    if (!operand || !/^[A-Z]+$/.test(operand)) throw new Error('--accounts takes uppercase letters');
    const letters = [...operand];
    if (new Set(letters).size !== letters.length) throw new Error('--accounts letters repeat');
    return { mode, letters, ids };
  }
  const letter = operand ?? (mode === '--paused-smoke' ? 'S' : undefined);
  if (!letter || !/^[A-Z]$/.test(letter)) throw new Error(`${mode} takes one uppercase letter`);
  if (mode === '--window-delete' || mode === '--window-mapping') {
    if (!DISPOSABLE.includes(letter)) throw new Error(`${mode} accepts only ${DISPOSABLE.join(', ')}`);
  } else if (REFUSED_FOR_FUNCTION_MODES.includes(letter)) {
    throw new Error(`${mode} refuses ${REFUSED_FOR_FUNCTION_MODES.join(', ')}`);
  }
  return { mode, letter, ids };
}

const credentialNames = letter => (letter === 'A' || letter === 'B'
  ? [`PANTRY_TEST_${letter}_EMAIL`, `PANTRY_TEST_${letter}_PASSWORD`]
  : [`PANTRY_DELETE_${letter}_EMAIL`, `PANTRY_DELETE_${letter}_PASSWORD`]);

// deps: { fetch, env, out(line), now() }. Returns the exit code: 0 pass, 1 fail, 2 refused or misused.
async function run(argv, deps) {
  const { env } = deps;
  const now = deps.now ?? Date.now;
  const doFetch = deps.fetch ?? fetch;
  const emit = line => deps.out(scrub(line));
  let args;
  try { args = parseArgs(argv); } catch (error) { emit(`REFUSED: ${error.message}`); return 2; }
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/$/, '');
  if (url !== EXPECTED_URL) { emit('REFUSED: unexpected project URL'); return 2; }
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  const problem = keyProblem(key);
  if (problem) { emit(`REFUSED: ${problem}`); return 2; }

  // `headers` are exactly what is sent; apikey and Authorization are chosen per call.
  async function http(route, { method = 'POST', token, apikey = true, body, headers = {}, apiVersion } = {}) {
    const started = now();
    let status = 0;
    let data = null;
    try {
      const response = await doFetch(url + route, {
        method, signal: AbortSignal.timeout(20000),
        headers: { ...(apikey ? { apikey: key } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(apiVersion ? { 'X-Supabase-Api-Version': apiVersion } : {}), ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      status = response.status;
      const text = await response.text();
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    } catch { status = 0; }
    // Same precedence as the app (lib/auth-lifecycle.ts): a string error_code, else a string code. GoTrue's
    // numeric `code` (the HTTP status) is never a code.
    const raw = data && typeof data === 'object' ? (typeof data.error_code === 'string' ? data.error_code : data.code) : undefined;
    return { status, code: knownCode(raw), data, ms: now() - started };
  }
  const signIn = (letter) => {
    const [emailName, passwordName] = credentialNames(letter);
    return http('/auth/v1/token?grant_type=password', { apiVersion: '2024-01-01',
      body: { email: env[emailName], password: env[passwordName] } });
  };
  const hasCredentials = letter => credentialNames(letter).every(name => typeof env[name] === 'string' && env[name] !== '');
  const signOut = token => http('/auth/v1/logout?scope=local', { token });
  const reply = ({ status, code }) => ({ status, code });
  const ticketCall = (token, route, body) => http(`${FUNCTION_ROUTE}/${route}`, { token, body });
  // One line per call: `<PASS|FAIL> <step>: <status> <code>`, plus ms for function calls.
  function report(step, result, ok, withMs) {
    emit(`${verdict(ok)} ${step}: ${result.status} ${result.code}${withMs ? ` ms=${result.ms}` : ''}`);
    return ok;
  }
  const summary = (name, result) => {
    for (const text of result.problems) emit(`FAIL ${name}: ${text}`);
    if (result.ok) emit(`PASS ${name}: all calls as expected`);
    return result.ok ? 0 : 1;
  };
  const userOf = login => (typeof login.data?.user?.id === 'string' ? login.data.user.id : null);

  if (args.mode === '--accounts') return accounts();
  if (args.mode === '--signing') return signing();
  if (args.mode === '--paused-smoke') return pausedSmoke();
  if (args.mode === '--rpc-denied') return rpcDenied();
  return args.mode === '--window-delete' ? windowDelete() : windowMapping();

  async function accounts() {
    const rows = [];
    for (const letter of args.letters) {
      const row = { letter, credentials: hasCredentials(letter), signedIn: false, memberships: 0, households: 0 };
      let id = null;
      if (row.credentials) {
        const login = await signIn(letter);
        const token = login.data?.access_token;
        row.signedIn = is2xx(login.status) && typeof token === 'string';
        if (row.signedIn) {
          id = userOf(login);
          const members = await http(`/rest/v1/pantry_household_members?user_id=eq.${id}&select=household_id`, { method: 'GET', token });
          const households = await http('/rest/v1/pantry_households?select=id', { method: 'GET', token });
          row.memberships = Array.isArray(members.data) ? members.data.length : -1;
          row.households = Array.isArray(households.data) ? households.data.length : -1;
          row.signedOut = is2xx((await signOut(token)).status);
        }
      }
      rows.push(row);
      const result = classifyAccounts([row]);
      emit(result.ok ? `PASS ${letter}${args.ids && id ? ` id=${id}` : ''}` : `FAIL ${result.problems[0]}`);
    }
    return classifyAccounts(rows).ok ? 0 : 1;
  }

  async function signing() {
    const { letter } = args;
    if (!hasCredentials(letter)) { emit(`FAIL ${letter}: credentials missing`); return 1; }
    const jwks = await http('/auth/v1/.well-known/jwks.json', { method: 'GET' });
    const settings = await http('/auth/v1/settings', { method: 'GET' });
    const login = await signIn(letter);
    const token = login.data?.access_token;
    if (!is2xx(login.status) || typeof token !== 'string') { emit(`FAIL sign-in: ${login.status} ${login.code}`); return 1; }
    const parts = token.split('.');
    const result = classifySigning({ keys: Array.isArray(jwks.data?.keys) ? jwks.data.keys : [],
      header: b64urlJson(parts[0]) ?? {}, iss: b64urlJson(parts[1])?.iss });
    await signOut(token);
    if (!result.ok) { for (const text of result.problems) emit(`FAIL signing: ${text}`); return 1; }
    const anonymous = settings.data?.external?.anonymous_users;
    emit(`alg=${result.alg}`);
    emit(`iss=${result.iss}`);
    emit(`anonymous_sign_ins=${typeof anonymous === 'boolean' ? anonymous : 'unknown'}`);
    return 0;
  }

  async function pausedSmoke() {
    const login = await signIn(args.letter);
    const token = login.data?.access_token;
    if (!is2xx(login.status) || typeof token !== 'string') { emit(`FAIL sign-in: ${login.status} ${login.code}`); return 1; }
    try {
      // Only /ticket is ever called: /status would write a request row and /request could delete.
      const none = await http(`${FUNCTION_ROUTE}/ticket`, { apikey: false, body: undefined });
      const anon = await ticketCall(key, 'ticket');
      const bad = await ticketCall(tamper(token), 'ticket');
      const real = await ticketCall(token, 'ticket');
      report('no-authorization', none, none.status === 401, true);
      report('anon-bearer', anon, anon.status === 401, true);
      report('tampered-token', bad, bad.status === 401, true);
      report('authenticated-ticket', real, real.status === 503 && real.code === 'maintenance', true);
      return summary('paused-smoke', classifySmoke([reply(none), reply(anon), reply(bad), reply(real)]));
    } finally { await signOut(token); }
  }

  async function rpcDenied() {
    const login = await signIn(args.letter);
    const token = login.data?.access_token;
    if (!is2xx(login.status) || typeof token !== 'string') { emit(`FAIL sign-in: ${login.status} ${login.code}`); return 1; }
    const replies = [];
    try {
      const cases = [];
      for (const role of ['anon', 'authenticated']) {
        for (const [name, names] of RPCS) cases.push({ role, kind: 'rpc', name, body: Object.fromEntries(names.map(arg => [arg, ZERO])) });
        cases.push({ role, kind: 'schema', name: 'deletion_fence_all', body: { p_user: ZERO } });
      }
      for (const item of cases) {
        const result = await http(`/rest/v1/rpc/${item.name}`, { token: item.role === 'authenticated' ? token : undefined, body: item.body,
          headers: item.kind === 'schema' ? { 'Accept-Profile': 'private', 'Content-Profile': 'private' } : {} });
        const entry = { role: item.role, kind: item.kind, name: item.name, status: result.status, code: result.code };
        replies.push(entry);
        const ok = deniedProblem(entry) === null;
        report(`${item.role}-${item.name}`, result, ok, false);
        if (is2xx(result.status)) break; // a wrongly allowed call ends the run at once
      }
      return summary('rpc-denied', classifyDenied(replies));
    } finally { await signOut(token); }
  }

  async function windowDelete() {
    const first = await signIn(args.letter);
    const token = first.data?.access_token;
    if (!is2xx(first.status) || typeof token !== 'string') { emit(`FAIL sign-in: ${first.status} ${first.code}`); return 1; }
    const userId = userOf(first);
    emit(`user=${userId}`);
    const steps = [];
    const sessions = [token];
    let deletedNow = false;
    try {
      const ticket = await ticketCall(token, 'ticket');
      steps.push(reply(ticket));
      if (!report('ticket', ticket, ticket.status === 200 && ticket.code === 'ticket', true)) return summary('window-delete', classifyWindow(steps));
      const fresh = await signIn(args.letter);
      steps.push(reply(fresh));
      const freshToken = fresh.data?.access_token;
      if (!report('fresh-sign-in', fresh, is2xx(fresh.status) && typeof freshToken === 'string', false)) return summary('window-delete', classifyWindow(steps));
      sessions.push(freshToken);
      // The household is read before the deletion so the stale-token insert can aim at it afterwards.
      const members = await http(`/rest/v1/pantry_household_members?user_id=eq.${userId}&select=household_id`, { method: 'GET', token });
      const household = typeof members.data?.[0]?.household_id === 'string' ? members.data[0].household_id : null;
      const request = await ticketCall(freshToken, 'request', { ticket: ticket.data?.ticket });
      steps.push(reply(request));
      deletedNow = request.status === 200 && request.code === 'deleted';
      if (!report('request', request, deletedNow, true)) return summary('window-delete', classifyWindow(steps));
      const old = await ticketCall(token, 'ticket');
      steps.push(reply(old));
      report('old-token-ticket', old, old.status === 401, true);
      const refresh = await http('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: first.data?.refresh_token } });
      steps.push(reply(refresh));
      report('refresh', refresh, refresh.status >= 400, false);
      const again = await signIn(args.letter);
      steps.push(reply(again));
      report('password-sign-in', again, again.status === 400 && again.code === 'invalid_credentials', false);
      steps.push(await staleToken(token, userId, household));
      return summary('window-delete', classifyWindow(steps));
    } finally {
      // A deleted account's sessions are gone; every other ending signs the sessions out.
      if (!deletedNow) for (const session of sessions) await signOut(session);
    }
  }

  // The T1 oracle of deletion-edge.integration.ts (D12) against the hosted project: the old access token of the
  // deleted account reads nothing (no error, empty) from the five app tables, and an insert is refused by the RLS
  // policy (42501 with a row-level-security message). Only table names and verdicts are printed, never the token.
  async function staleToken(token, userId, household) {
    const problems = [];
    for (const table of STALE_READ_TABLES) {
      const read = await http(`/rest/v1/${table}?select=*`, { method: 'GET', token });
      const ok = is2xx(read.status) && Array.isArray(read.data) && read.data.length === 0;
      emit(`${verdict(ok)} stale-token-read ${table}`);
      if (!ok) problems.push(`read ${table}`);
    }
    // An insert aimed at no real household is refused by RLS for a live user too, so it would prove nothing.
    if (typeof household !== 'string') {
      emit('FAIL stale-token-household');
      problems.push('household not read');
      return { ok: false, problem: problems.join(', ') };
    }
    for (const table of STALE_WRITE_TABLES) {
      const write = await http(`/rest/v1/${table}`, { token, body: { household_id: household, created_by: userId, name: `stale-token-${table}` } });
      const ok = !is2xx(write.status) && write.status !== 0 && write.code === '42501' && /row-level security/i.test(String(write.data?.message ?? ''));
      emit(`${verdict(ok)} stale-token-insert ${table}`);
      if (!ok) problems.push(`insert ${table}`);
    }
    return { ok: problems.length === 0, problem: problems.join(', ') };
  }

  async function windowMapping() {
    const login = await signIn(args.letter);
    const token = login.data?.access_token;
    if (!is2xx(login.status) || typeof token !== 'string') { emit(`FAIL sign-in: ${login.status} ${login.code}`); return 1; }
    emit(`user=${userOf(login)}`);
    let code;
    try {
      // A freshly signed-in token with a ticket nobody issued: refused, nothing deleted. No /ticket is called.
      const wrong = await ticketCall(token, 'request', { ticket: crypto.randomUUID() });
      const field = await ticketCall(token, 'ticket', { extra: 1 });
      const keyOnly = await http(`${FUNCTION_ROUTE}/ticket`, {});
      const status = await ticketCall(token, 'status');
      report('wrong-ticket', wrong, wrong.status === 401 && wrong.code === 'reauthenticate', true);
      report('body-field', field, field.status === 400, true);
      report('apikey-only', keyOnly, keyOnly.status === 401, true);
      report('status', status, status.status === 200 && status.code === 'not_deleted', true);
      code = summary('window-mapping', classifyMapping([reply(wrong), reply(field), reply(keyOnly), reply(status)]));
    } finally { await signOut(token); }
    emit(`LEFT IN PLACE ${args.letter}: holds a request row; clean up with --window-delete ${args.letter}`);
    return code;
  }
}

module.exports = { classifySmoke, classifyWindow, classifyMapping, classifyAccounts, classifySigning, classifyDenied, run, tamper, ZERO, RPCS };

if (require.main === module) {
  run(process.argv.slice(2), { fetch, env: loadEnv(), out: line => console.log(line), now: Date.now })
    .then(code => { process.exitCode = code; })
    .catch(() => { console.log('FAIL: unexpected error; output withheld'); process.exitCode = 1; });
}
