const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { scrubText, findUnscrubbed, scrubTree, WITHHELD } = require('../scripts/e2e-scrub.cjs');

// KAN-302: line shapes from a real local run (2026-11-09/23, .verification/maestro), values replaced by made-up ones.
const CODE = '0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0';
const link = `pantryflowtest://auth/callback?code=${CODE}`;
const SHAPES = {
  commandsJson: `        "link" : "${link}",`,
  maestroOpening: `18:53:34.070 [ INFO] maestro.Maestro.openLink: Opening link ${link} for app: com.pantryflow.test with autoVerify config as false`,
  maestroRunning: `18:53:48.107 [ INFO] maestro.cli.runner.CliConsoleListener.onCommandStart: Open ${link} RUNNING`,
  logcatThreadtime: `11-23 14:48:42.300  1234  1234 I adbd    : adbd service requested 'shell,v2,raw:am start -a android.intent.action.VIEW -d "${link}"'`,
  deviceLogcat: `11-23 14:48:42.300 I/adbd    ( 1234): adbd service requested 'shell,v2,raw:am start -a android.intent.action.VIEW -d "${link}"'`,
};
const REDACTED = 'pantryflowtest://auth/callback?code=[redacted]';

test('each real line shape loses the link code and keeps the rest of the line', () => {
  for (const [name, line] of Object.entries(SHAPES)) {
    const scrubbed = scrubText(line);
    assert.ok(!scrubbed.includes(CODE), name);
    assert.equal(scrubbed, line.replace(link, REDACTED), name);
  }
});

test('the reset link and the production scheme are scrubbed the same way', () => {
  assert.equal(scrubText(`Opening link pantryflowtest://auth/reset?code=${CODE} for app`), 'Opening link pantryflowtest://auth/reset?code=[redacted] for app');
  assert.equal(scrubText(`"link" : "pantryflow://auth/callback?code=${CODE}"`), '"link" : "pantryflow://auth/callback?code=[redacted]"');
});

test('the expired link keeps its error fields, an unknown auth-link parameter is redacted', () => {
  const expired = 'pantryflowtest://auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid&sb=x7y8z9';
  assert.equal(scrubText(`Opening link ${expired} for app`),
    'Opening link pantryflowtest://auth/callback?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid&sb=[redacted] for app');
});

test('fragments with session tokens are scrubbed', () => {
  assert.equal(scrubText('pantryflow://auth/callback#access_token=abc.def.ghi&refresh_token=r3fr3sh&type=recovery'),
    'pantryflow://auth/callback#access_token=[redacted]&refresh_token=[redacted]&type=recovery');
});

test('code and token parameters of other links are scrubbed, also URL-encoded', () => {
  assert.equal(scrubText('GET http://127.0.0.1:54321/auth/v1/verify?token=abcdef123456&type=recovery&redirect_to=x'),
    'GET http://127.0.0.1:54321/auth/v1/verify?token=[redacted]&type=recovery&redirect_to=x');
  assert.equal(scrubText('?token_hash=0a1b2c3d4e5f'), '?token_hash=[redacted]');
  const encoded = `redirect=pantryflowtest%3A%2F%2Fauth%2Fcallback%3Fcode%3D${CODE}%26x%3D1`;
  assert.ok(!scrubText(encoded).includes(CODE));
  assert.equal(scrubText(encoded), 'redirect=pantryflowtest%3A%2F%2Fauth%2Fcallback%3Fcode%3D[redacted]%26x%3D1');
});

test('review fixes: JSON-escaped separators, upper case names and unsigned JWTs are scrubbed', () => {
  assert.equal(scrubText(`"pantryflowtest://auth/callback?a=1\\u0026code=${CODE}"`), '"pantryflowtest://auth/callback?a=[redacted]\\u0026code=[redacted]"');
  assert.equal(scrubText(`GET /verify?Code=${CODE}&TOKEN=abcdef123456`), 'GET /verify?Code=[redacted]&TOKEN=[redacted]');
  assert.equal(scrubText('bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJhYmMifQ. end'), 'bearer [redacted-jwt] end');
});

test('a long word next to an auth link without a code is no leftover', () => {
  assert.equal(findUnscrubbed(`Open pantryflowtest://auth/callback RUNNING session ${'a'.repeat(40)}`), 0);
});

test('JWT-shaped strings are scrubbed', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhYmMifQ.c2lnbmF0dXJlLXZhbHVl';
  assert.equal(scrubText(`Authorization: Bearer ${jwt} end`), 'Authorization: Bearer [redacted-jwt] end');
});

test('Android noise with code= stays unchanged', () => {
  for (const line of [
    '11-09 22:04:55.330 I/resolv  (  123): doQuery: rcode=0, ancount=1',
    'uid 10153 (BAL_ALLOW_PERMISSION) result code=0',
    'enable_preemptive_decode=false',
    'Open pantryflowtest://settings RUNNING',
    '        "link" : "pantryflowtest://add-item",',
  ]) assert.equal(scrubText(line), line);
});

test('scrubbing is idempotent', () => {
  const all = Object.values(SHAPES).join('\n');
  assert.equal(scrubText(scrubText(all)), scrubText(all));
});

test('findUnscrubbed counts leftover codes and is zero after scrubbing', () => {
  const all = Object.values(SHAPES).join('\n');
  assert.equal(findUnscrubbed(all), Object.keys(SHAPES).length);
  assert.equal(findUnscrubbed(scrubText(all)), 0);
  assert.equal(findUnscrubbed('doQuery: rcode=0 result code=0'), 0);
  // A form the scrub patterns do not know still shows up (here a code value after a space instead of '=').
  assert.equal(findUnscrubbed(`pantryflowtest://auth/callback?code ${CODE}`), 1);
});

test('scrubTree rewrites the text files of a debug tree in place, leaves binaries alone and reports leftovers', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-scrub-'));
  try {
    const flowDir = path.join(dir, 'recovery-reset', '.maestro', 'tests', '2026-12-18_190000', 'Password recovery', 'logs');
    fs.mkdirSync(flowDir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'android-logcat.txt'), `${SHAPES.logcatThreadtime}\n`);
    fs.writeFileSync(path.join(flowDir, '..', 'commands.json'), `${SHAPES.commandsJson}\n`);
    fs.writeFileSync(path.join(flowDir, 'maestro.log'), `${SHAPES.maestroOpening}\n`);
    fs.writeFileSync(path.join(flowDir, 'device-logcat.txt'), `${SHAPES.deviceLogcat}\n`);
    fs.writeFileSync(path.join(flowDir, 'maestro.log.1'), `${SHAPES.maestroRunning}\n`);
    fs.writeFileSync(path.join(dir, 'recovery-reset.xml'), `<failure>Open ${link} FAILED</failure>`);
    const png = Buffer.from(`\x89PNG ${link}`, 'latin1');
    fs.writeFileSync(path.join(flowDir, 'screenshot.png'), png);
    fs.writeFileSync(path.join(dir, 'clean.log'), 'nothing here\n');
    const before = fs.statSync(path.join(dir, 'clean.log')).mtimeMs;

    const result = scrubTree(dir);
    assert.equal(result.changed, 6);
    assert.deepEqual(result.leftovers, []);
    for (const file of ['android-logcat.txt', 'recovery-reset.xml']) assert.ok(!fs.readFileSync(path.join(dir, file), 'utf8').includes(CODE), file);
    for (const file of ['../commands.json', 'maestro.log', 'maestro.log.1', 'device-logcat.txt']) assert.ok(!fs.readFileSync(path.join(flowDir, file), 'utf8').includes(CODE), file);
    assert.deepEqual(fs.readFileSync(path.join(flowDir, 'screenshot.png')), png);
    assert.equal(fs.statSync(path.join(dir, 'clean.log')).mtimeMs, before);

    fs.writeFileSync(path.join(dir, 'odd.log'), `pantryflowtest://auth/callback?code ${CODE}\n`);
    const second = scrubTree(dir);
    assert.equal(second.changed, 0);
    // Leftovers name the file and the count, never the value, and the file's content is withheld so the upload cannot carry it.
    assert.deepEqual(second.leftovers, [{ file: 'odd.log', count: 1 }]);
    assert.equal(fs.readFileSync(path.join(dir, 'odd.log'), 'utf8'), WITHHELD);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scrubTree on a missing directory changes nothing', () => {
  assert.deepEqual(scrubTree(path.join(os.tmpdir(), 'pf-e2e-scrub-missing-dir-never-created')), { changed: 0, leftovers: [] });
});

test('a file that can be neither read nor removed is overwritten with the withheld text and reported by error code', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-e2e-scrub-'));
  try {
    fs.writeFileSync(path.join(dir, 'maestro.log'), `${SHAPES.maestroOpening}\n`);
    const busy = Object.assign(new Error('resource busy'), { code: 'EBUSY' });
    const io = { ...fs, readFileSync: () => { throw busy; }, rmSync: () => { throw busy; } };
    assert.deepEqual(scrubTree(dir, io), { changed: 0, leftovers: [{ file: 'maestro.log', error: 'EBUSY' }] });
    assert.equal(fs.readFileSync(path.join(dir, 'maestro.log'), 'utf8'), WITHHELD);
    // A read failure with a working remove deletes the file.
    const removed = scrubTree(dir, { ...fs, readFileSync: () => { throw busy; } });
    assert.deepEqual(removed.leftovers, [{ file: 'maestro.log', error: 'EBUSY' }]);
    assert.equal(fs.existsSync(path.join(dir, 'maestro.log')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
