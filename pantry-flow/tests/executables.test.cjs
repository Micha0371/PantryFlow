const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { dockerExecutable, taskkillExecutable, DOCKER_CANDIDATES } = require('../scripts/executables.cjs');

function tempFiles(t, names) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-exe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return names.map(name => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '');
    return file;
  });
}

test('the first existing candidate wins', t => {
  const [first, second] = tempFiles(t, ['a', 'b']);
  assert.equal(dockerExecutable([path.join(path.dirname(first), 'missing'), first, second]), first);
});

test('no existing candidate throws an error naming the candidates', () => {
  const candidates = [path.join(os.tmpdir(), 'pf-none-1'), path.join(os.tmpdir(), 'pf-none-2')];
  assert.throws(() => dockerExecutable(candidates), error => candidates.every(c => error.message.includes(c)));
});

test('the default list starts with the Linux runner path and taskkill is fixed', () => {
  assert.equal(DOCKER_CANDIDATES[0], '/usr/bin/docker');
  assert.equal(taskkillExecutable(), String.raw`C:\Windows\System32\taskkill.exe`);
});
