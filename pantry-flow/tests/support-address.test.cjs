const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');

// KAN-59 (package I-c): the support address and its mailto links are written in one module.
const root = path.join(__dirname, '..');
const ADDRESS = 'contact@mwsoftworks.com';

function sources(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(full));
    else if (/\.(ts|tsx|js|jsx|cjs|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('the support address is written in exactly one source file', () => {
  const holders = [];
  for (const dir of ['app', 'components', 'lib', 'hooks']) {
    for (const file of sources(path.join(root, dir))) {
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes(ADDRESS) || text.includes('mailto:')) holders.push(path.relative(root, file).split(path.sep).join('/'));
    }
  }
  assert.deepEqual(holders, ['lib/support.ts']);
});

test('both support links keep their exact mailto strings', () => {
  const support = load('lib/support.ts');
  assert.equal(support.SUPPORT_EMAIL, ADDRESS);
  assert.equal(support.supportMailto('PantryFlow beta'), 'mailto:contact@mwsoftworks.com?subject=PantryFlow%20beta');
  assert.equal(support.supportMailto('PantryFlow account deletion'), 'mailto:contact@mwsoftworks.com?subject=PantryFlow%20account%20deletion');
});
