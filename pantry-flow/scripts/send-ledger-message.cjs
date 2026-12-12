'use strict';
// Owner-run ledger send. Run by the owner only, never by an agent: with --apply it reads a secret file and sends real mail.
//   node scripts/send-ledger-message.cjs --kind intent|committed|not_committed|account_deleted --user <uuid>
//        [--request <uuid>] [--op <n>] [--apply --env-file <absolute path outside any git checkout>]
// Without --apply it prints the key and body only: no env file is read and no network call is made.
// With --apply it makes one send() call of the function's own createLedger (up to three HTTP attempts) and prints the
// status of each attempt and a verdict. The file is the send file of the deploy-gate secrets item in the operator guide
// (docs/release-readiness/2026-12-06-in-app-deletion-operator-guide.md), not the secrets file used for
// `supabase secrets set`: it holds PF_LEDGER_API_KEY, PF_LEDGER_FROM and PF_LEDGER_TO as NAME=value lines (a
// `NAME: value` line never sets NAME, so such a file fails as missing values). Output never carries the API key or an
// address.
// Limit: it cannot check that the file's from/to equal the hosted secrets (a mismatch shows as a 409 within 24 h, or a
// second mail later).
const nodeFs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const repoRoot = path.resolve(__dirname, '../..');
const functionDir = path.resolve(__dirname, '..', 'supabase', 'functions', 'delete-account');
const KINDS = ['intent', 'committed', 'not_committed', 'account_deleted'];
const OUTCOME_KINDS = ['committed', 'not_committed'];
const VALUE_FLAGS = ['--kind', '--user', '--request', '--op', '--env-file'];
const FLAGS = [...VALUE_FLAGS, '--apply'];
const USAGE = 'Usage: node scripts/send-ledger-message.cjs --kind intent|committed|not_committed|account_deleted --user <uuid> [--request <uuid>] [--op <n>] [--apply --env-file <absolute path outside any git checkout>]';
const CONFLICT = 'key already used with a different payload, or still in flight';

// An error that the caller maps to the usage exit code.
class UsageError extends Error {}

// Compile the function's own TypeScript, as tests/helpers.cjs does, resolving its relative .ts imports.
function loadSource(file, cache = new Map()) {
  if (cache.has(file)) return cache.get(file).exports;
  const code = ts.transpileModule(nodeFs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: file,
  }).outputText;
  const mod = new Module(file, module);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  cache.set(file, mod);
  mod.require = name => {
    if (!name.startsWith('.')) return require(name);
    const target = path.resolve(path.dirname(file), name);
    const source = ['', '.ts'].map(ext => target + ext).find(candidate => candidate.endsWith('.ts') && nodeFs.existsSync(candidate));
    return source ? loadSource(source, cache) : require(target);
  };
  mod._compile(code, file);
  return mod.exports;
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (!FLAGS.includes(flag)) throw new UsageError('unknown argument');
    if (Object.hasOwn(args, flag)) throw new UsageError(`${flag} given twice`);
    if (flag === '--apply') { args[flag] = true; continue; }
    const value = argv[++i];
    if (typeof value !== 'string' || value.startsWith('--')) throw new UsageError(`${flag} needs a value`);
    args[flag] = value;
  }
  return args;
}

function buildMessage(args, protocol) {
  const kind = args['--kind'];
  if (!KINDS.includes(kind)) throw new UsageError('--kind must be one of ' + KINDS.join(', '));
  if (!args['--user']) throw new UsageError('--user is required');
  const op = args['--op'];
  if (op !== undefined && !OUTCOME_KINDS.includes(kind)) throw new UsageError('--op is only for committed and not_committed');
  if (kind === 'account_deleted') {
    if (args['--request'] !== undefined) throw new UsageError('--request is not allowed with account_deleted');
  } else if (args['--request'] === undefined) throw new UsageError(`--request is required with ${kind}`);
  try {
    if (op !== undefined) {
      if (!/^[1-9][0-9]*$/u.test(op) || !Number.isSafeInteger(Number(op))) throw new Error('bad op');
      return protocol.operatorOutcomeMessage(args['--user'], args['--request'], kind, Number(op));
    }
    return kind === 'account_deleted'
      ? protocol.ledgerMessage({ userId: args['--user'], kind })
      : protocol.ledgerMessage({ userId: args['--user'], requestId: args['--request'], kind });
  } catch { throw new UsageError('invalid --user, --request or --op (lower-case or upper-case UUIDs, not all zero; --op an integer of 1 or more)'); }
}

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

const realpath = (fs, value) => (fs.realpathSync.native ?? fs.realpathSync)(value);

function insideRepository(fs, file) {
  const resolve = value => { try { return realpath(fs, value); } catch { return path.resolve(value); } };
  const relative = path.relative(resolve(repoRoot), resolve(file));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// True when the file sits under any directory that holds a `.git` entry (a directory, or a file in a worktree): any checkout, not only this one.
function insideGitCheckout(fs, file) {
  let dir;
  // Fail closed: a path that cannot be resolved cannot be proven to sit outside a checkout.
  try { dir = path.dirname(realpath(fs, file)); } catch (error) { throw new UsageError(`the env file path could not be resolved (${/^[A-Z0-9_]+$/u.test(error?.code) ? error.code : 'error'})`); }
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

function checkEnvPath(fs, file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new UsageError('--apply needs --env-file with an absolute path');
  if (insideRepository(fs, file)) throw new UsageError('the env file is inside the repository; keep it outside');
  if (insideGitCheckout(fs, file)) throw new UsageError('the env file is under a git checkout; keep it outside');
}

// Errors name the variable or the rule, never a value.
function loadConfig(fs, file) {
  let text;
  // Only the error code is printed: the path is the owner's, not a secret, but the output is status only.
  try { text = fs.readFileSync(file, 'utf8'); } catch (error) { throw new Error(`the env file could not be read (${/^[A-Z0-9_]+$/u.test(error?.code) ? error.code : 'error'})`); }
  // Any assignment form (plain, exported, YAML-style) is refused on the raw text, before parsing.
  if (/^\s*(export\s+)?PF_LEDGER_URL\s*[:=]/mu.test(text)) throw new Error('PF_LEDGER_URL must not be set; the only URL used is the function default');
  const values = parseEnv(text);
  if ('PF_LEDGER_URL' in values) throw new Error('PF_LEDGER_URL must not be set; the only URL used is the function default');
  for (const name of ['PF_LEDGER_API_KEY', 'PF_LEDGER_FROM', 'PF_LEDGER_TO']) {
    if (!values[name]) throw new Error(`${name} is missing in the env file`);
  }
  return { apiKey: values.PF_LEDGER_API_KEY, from: values.PF_LEDGER_FROM, to: values.PF_LEDGER_TO };
}

async function run({ argv, fs = nodeFs, fetch: fetchImpl = fetch, log = console.log, sleep } = {}) {
  try {
    const args = parseArgs(argv);
    const protocol = loadSource(path.join(functionDir, 'protocol.ts'));
    const message = buildMessage(args, protocol);
    if (args['--env-file'] !== undefined && !args['--apply']) throw new UsageError('--env-file is only used with --apply');
    if (args['--apply']) checkEnvPath(fs, args['--env-file']);
    log(`key: ${message.key}`);
    log(`body: ${message.body}`);
    if (!args['--apply']) {
      log('dry run: nothing sent. Add --apply --env-file <file outside any git checkout> to send.');
      return 0;
    }
    const config = loadConfig(fs, args['--env-file']);
    const { createLedger } = loadSource(path.join(functionDir, 'ledger.ts'));
    const statuses = [];
    const recording = async (url, init) => {
      try { const response = await fetchImpl(url, init); statuses.push(response.status); return response; } catch (error) { statuses.push(0); throw error; }
    };
    const ledger = createLedger({ fetch: recording, ...config, ...(sleep ? { sleep } : {}) });
    const outcome = await ledger.send(message);
    statuses.forEach((status, i) => log(`attempt ${i + 1}: ${status}`));
    if (outcome === 'accepted') { log('verdict: accepted'); return 0; }
    const last = statuses[statuses.length - 1];
    log(last === 409 ? `verdict: not accepted, ${CONFLICT}` : `verdict: not accepted (last status ${last ?? 'none'})`);
    return 1;
  } catch (error) {
    log(`${error instanceof UsageError ? 'Refused' : 'Failed'}: ${String(error?.message ?? 'error').replace(/[\r\n]+/gu, ' ')}`);
    if (error instanceof UsageError) log(USAGE);
    return error instanceof UsageError ? 2 : 1;
  }
}

module.exports = { run, FLAGS };

if (require.main === module) {
  run({ argv: process.argv.slice(2) }).then(code => { process.exitCode = code; }).catch(() => {
    console.error('send-ledger-message failed: unexpected error; output withheld.');
    process.exitCode = 1;
  });
}
