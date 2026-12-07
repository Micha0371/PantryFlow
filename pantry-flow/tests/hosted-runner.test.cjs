const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Only what node needs to start (plus the overrides): never the developer's shell or CI environment.
function childEnv(overrides) {
  const env = { PATH: process.env.PATH };
  for (const name of ['SystemRoot', 'TEMP', 'TMP']) if (process.env[name] !== undefined) env[name] = process.env[name];
  return { ...env, ...overrides };
}

test('hosted runner refuses another project and administrative keys before making requests', () => {
  const jwt = `header.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-refusal-'));
  try {
    fs.mkdirSync(path.join(folder, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
    const preload = path.join(folder, 'no-requests.cjs');
    fs.writeFileSync(preload, `global.fetch = async () => { throw Error('Unexpected request'); };`);
    for (const overrides of [
      { EXPO_PUBLIC_SUPABASE_URL: 'https://other-project.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_test' },
      { EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_secret_test' },
      { EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: jwt },
    ]) {
      const result = spawnSync(process.execPath, ['--require', preload, 'scripts/verify-hosted.cjs', '--preflight'], {
        cwd: folder, env: childEnv(overrides), encoding: 'utf8', timeout: 30000,
      });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /unexpected project|Only publishable or legacy anon keys/);
      assert.doesNotMatch(result.stdout + result.stderr, /signature|sb_secret_test/);
      assert.doesNotMatch(result.stdout + result.stderr, /Unexpected request/);
    }
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('confirmation-enabled hosted checks refuse synthetic signup and explain the confirmed-fixture procedure', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-confirmation-'));
  try {
    fs.mkdirSync(path.join(folder, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
    const preload = path.join(folder, 'settings-only.cjs');
    fs.writeFileSync(preload, `global.fetch = async url => {
      if (!url.endsWith('/auth/v1/settings')) throw Error('Unexpected request after confirmation preflight');
      return new Response(JSON.stringify({external:{email:true},mailer_autoconfirm:false,disable_signup:false}));
    };`);
    const result = spawnSync(process.execPath, ['--require', preload, 'scripts/verify-hosted.cjs', '--run', '--create-test-accounts'], {
      cwd: folder, encoding: 'utf8', timeout: 30000,
      env: childEnv({ EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture' }),
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /provision two confirmed disposable accounts/);
    assert.match(result.stderr, /do not disable confirmation/);
    assert.doesNotMatch(result.stdout + result.stderr, /Created disposable user|Unexpected request/);
    assert.equal(fs.existsSync(path.join(folder, '.env.verification.local')), false);
    const report = JSON.parse(fs.readFileSync(path.join(folder, '.verification/hosted-results.json'), 'utf8'));
    assert.deepEqual(report.results, []);
    assert.deepEqual(report.cleanupFailures, []);
  } finally {
    assert.ok(path.resolve(folder).startsWith(path.resolve(os.tmpdir()) + path.sep));
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

// KAN-27: a failure after the run (here: writing the report) is reported, not left as an unhandled rejection.
test('a failure after the run exits 1 with a message instead of an unhandled rejection', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-report-'));
  try {
    fs.mkdirSync(path.join(folder, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
    const preload = path.join(folder, 'no-network-no-report.cjs');
    fs.writeFileSync(preload, `global.fetch = async () => { throw Error('offline'); };
      const fs = require('node:fs'); const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...rest) => {
        if (String(file).endsWith('hosted-results.json')) throw Error('report could not be written');
        return write(file, ...rest);
      };`);
    const result = spawnSync(process.execPath, ['--require', preload, 'scripts/verify-hosted.cjs', '--run'], {
      cwd: folder, encoding: 'utf8', timeout: 30000,
      env: childEnv({ EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture' }),
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /report could not be written/);
    assert.doesNotMatch(result.stderr, /Node\.js v\d+|at .*verify-hosted\.cjs/);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

// KAN-122 review: the sign-in screen maps Auth's invalid_credentials code, which the local
// integration test pins only against the local server. The hosted run checks it too, with the
// API version header supabase-js sends. Fake responses only: no request leaves the machine.
test('the hosted run checks that a wrong password is rejected with invalid_credentials', () => {
  for (const [code, expected] of [['invalid_credentials', 'passed'], ['validation_failed', 'failed']]) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-wrong-password-'));
    try {
      fs.mkdirSync(path.join(folder, 'scripts'));
      fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
      const preload = path.join(folder, 'wrong-password.cjs');
      fs.writeFileSync(preload, `global.fetch = async (url, init = {}) => {
        if (url.endsWith('/auth/v1/settings')) return new Response(JSON.stringify({external:{email:true},mailer_autoconfirm:false,disable_signup:false}));
        const body = JSON.parse(init.body ?? 'null');
        if (url.endsWith('/auth/v1/token?grant_type=password') && body?.password !== 'fixture-password') {
          if (init.headers?.['X-Supabase-Api-Version'] !== '2024-01-01') return new Response(JSON.stringify({error_code:'${code}'}), {status:400});
          return new Response(JSON.stringify({code:'${code}',msg:'Invalid login credentials'}), {status:400});
        }
        throw Error('stop after the wrong-password check');
      };`);
      const result = spawnSync(process.execPath, ['--require', preload, 'scripts/verify-hosted.cjs', '--run'], {
        cwd: folder, encoding: 'utf8', timeout: 30000,
        env: childEnv({ EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture',
          PANTRY_TEST_A_EMAIL: 'pf.verify.a@example.com', PANTRY_TEST_A_PASSWORD: 'fixture-password',
          PANTRY_TEST_B_EMAIL: 'pf.verify.b@example.com', PANTRY_TEST_B_PASSWORD: 'fixture-password' }),
      });
      assert.equal(result.status, 1, 'the fake stops the run after the check');
      assert.doesNotMatch(result.stdout + result.stderr, /fixture-password/);
      const report = JSON.parse(fs.readFileSync(path.join(folder, '.verification/hosted-results.json'), 'utf8'));
      const check = report.results.find(r => /wrong password/.test(r.name));
      assert.ok(check, 'the wrong-password check ran');
      assert.equal(check.status, expected, code);
    } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  }
});

// Task 11b: runChecks against a fake backend. Fake responses only, https fake hosts: no request leaves the machine.
// The fake is serialised into the CLI child's preload as well, so it must not use anything outside itself.
function installFake(options) {
  const rows = { pantry_items: [], pantry_shopping_items: [] };
  let shoppingDeletes = 0; let sequence = 0;
  const reply = (status, data) => new Response(data === undefined ? null : JSON.stringify(data), { status });
  global.fetch = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const route = new URL(url).pathname + new URL(url).search;
    const table = new URL(url).pathname.split('/').pop();
    const body = init.body ? JSON.parse(init.body) : null;
    const authorization = init.headers?.Authorization;
    const user = authorization ? authorization.slice('Bearer tok-'.length) : null;
    if (route === '/auth/v1/settings') return reply(200, { external: { email: true }, mailer_autoconfirm: false, disable_signup: false });
    if (table === 'logout') return reply(204);
    if (route.startsWith('/auth/v1/token')) {
      if (body.password !== 'fixture-password') return reply(400, { code: 'invalid_credentials' });
      const id = body.email.split('@')[0];
      return reply(200, { access_token: `tok-${id}`, refresh_token: `ref-${id}`, user: { id } });
    }
    if (!authorization) {
      if (options.anonymous === 'readable') return reply(200, []);
      if (options.anonymous === 'gateway') return reply(401, { message: 'No API key found in request' });
      return reply(401, { code: '42501', message: 'permission denied' });
    }
    if (table === 'pantry_household_members') return reply(200, [{ household_id: `h-${user}` }]);
    if (table === 'profiles') return reply(200, [{ id: user, name: 'Fixture', language: 'en', is_premium: false }]);
    if (table === 'pantry_items') {
      if (method === 'POST') {
        if (options.setupInsert === '42501') return reply(403, { code: '42501', message: 'permission denied' });
        const row = { id: `item-${++sequence}`, ...body };
        rows.pantry_items.push(row);
        return reply(201, [row]);
      }
      return reply(200, []);
    }
    if (table === 'pantry_shopping_items') {
      if (options.shoppingWrite === '42501' && method !== 'GET') return reply(403, { code: '42501', message: 'permission denied' });
      if (method === 'POST') { const row = { id: `shop-${++sequence}`, ...body }; rows.pantry_shopping_items.push(row); return reply(201, [row]); }
      if (method === 'PATCH') return reply(200, [{ ...rows.pantry_shopping_items[0], ...body }]);
      if (method === 'DELETE') {
        if (options.cleanupFails && ++shoppingDeletes > 1) return reply(500, { code: 'XX000' });
        rows.pantry_shopping_items.length = 0; return reply(200, []);
      }
      return reply(200, rows.pantry_shopping_items);
    }
    return reply(200, []);
  };
}
const fakeAccounts = { A: { email: 'pf.verify.a@example.com', password: 'fixture-password' },
  B: { email: 'pf.verify.b@example.com', password: 'fixture-password' } };

async function withFakeRunner(options, run) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-checks-'));
  const realFetch = global.fetch;
  try {
    fs.mkdirSync(path.join(folder, 'scripts'));
    fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
    installFake(options);
    const { runChecks } = require(path.join(folder, 'scripts/verify-hosted.cjs'));
    return await run(() => runChecks({ url: 'https://fake-project.example.test', key: 'sb_publishable_fixture',
      accounts: fakeAccounts, log: () => {} }));
  } finally {
    global.fetch = realFetch;
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
const named = (outcome, pattern) => outcome.results.find(result => pattern.test(result.name));

test('an anonymous read that answers 200 fails the anonymous check', async () => {
  for (const [anonymous, expected] of [['readable', 'failed'], ['refused', 'passed']]) {
    const outcome = await withFakeRunner({ anonymous }, run => run());
    const check = named(outcome, /anonymous requests are refused by privilege/);
    assert.ok(check, 'the anonymous check ran');
    assert.equal(check.status, expected, anonymous);
  }
});

test('a gateway 401 without 42501 fails the anonymous check', async () => {
  const outcome = await withFakeRunner({ anonymous: 'gateway' }, run => run());
  const check = named(outcome, /anonymous requests are refused by privilege/);
  assert.ok(check, 'the anonymous check ran');
  assert.equal(check.status, 'failed');
  assert.match(check.error, /expected code 42501/);
});

test('a 42501 on an allowlisted shopping write fails the shopping check by name', async () => {
  for (const [shoppingWrite, expected] of [['42501', 'failed'], ['allowed', 'passed']]) {
    const outcome = await withFakeRunner({ shoppingWrite }, run => run());
    const check = named(outcome, /^shopping items: the owner's allowlisted insert, update and delete succeed$/);
    assert.ok(check, 'the shopping check ran');
    assert.equal(check.status, expected, shoppingWrite);
    if (expected === 'failed') assert.match(check.error, /42501 on POST pantry_shopping_items/);
  }
});

test('a 42501 during setup is a named failed check whose error names method and table', async () => {
  const outcome = await withFakeRunner({ setupInsert: '42501' }, run => run());
  const check = named(outcome, /^setup: first insert per household$/);
  assert.equal(check?.status, 'failed');
  assert.match(check.error, /HTTP 403: 42501 on POST pantry_items/);
  assert.equal(outcome.fatal, null, 'a failed check, not fatal');
  assert.equal(outcome.results.length, 3, 'the run ends after the setup check and its cleanup');
});

test('the report lists the shopping ids only when cleanup failed', () => {
  for (const [cleanupFails, expectIds] of [[false, false], [true, true]]) {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-hosted-report-ids-'));
    try {
      fs.mkdirSync(path.join(folder, 'scripts'));
      fs.copyFileSync(path.join(__dirname, '../scripts/verify-hosted.cjs'), path.join(folder, 'scripts/verify-hosted.cjs'));
      const preload = path.join(folder, 'fake-backend.cjs');
      fs.writeFileSync(preload, `(${installFake})(${JSON.stringify({ cleanupFails })});`);
      const result = spawnSync(process.execPath, ['--require', preload, 'scripts/verify-hosted.cjs', '--run'], {
        cwd: folder, encoding: 'utf8', timeout: 30000,
        env: childEnv({ EXPO_PUBLIC_SUPABASE_URL: 'https://oiqteedkfwmcertgxqga.supabase.co', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_fixture',
          PANTRY_TEST_A_EMAIL: fakeAccounts.A.email, PANTRY_TEST_A_PASSWORD: 'fixture-password',
          PANTRY_TEST_B_EMAIL: fakeAccounts.B.email, PANTRY_TEST_B_PASSWORD: 'fixture-password' }),
      });
      const report = JSON.parse(fs.readFileSync(path.join(folder, '.verification/hosted-results.json'), 'utf8'));
      assert.equal(report.cleanupFailures.length > 0, cleanupFails, result.stdout + result.stderr);
      if (expectIds) {
        assert.equal(report.testShoppingIds.length, 1);
        assert.match(report.testShoppingIds[0], /^shop-/);
      } else assert.deepEqual(report.testShoppingIds, []);
    } finally { fs.rmSync(folder, { recursive: true, force: true }); }
  }
});
