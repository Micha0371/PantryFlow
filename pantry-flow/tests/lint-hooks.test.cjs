const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ESLint } = require('eslint');

// KAN-143: the two React Hooks rules of the project lint, and the accepted findings in eslint-suppressions.json.
// The Node API applies no suppressions (`applySuppressions` is false by default), so the probes see every message.
const root = path.join(__dirname, '..');
const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, 'eslint.config.cjs') });
const hookRules = async code => {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, 'components', '__lint_probe__.tsx') });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages.map(m => m.ruleId).filter(id => id?.startsWith('react-hooks/'));
};

test('a conditional hook is reported by rules-of-hooks', async () => {
  const code = `import { useState } from 'react';
export function Probe({ on }: { on: boolean }) {
  if (on) { const [value] = useState(0); return value; }
  return null;
}
`;
  assert.deepEqual(await hookRules(code), ['react-hooks/rules-of-hooks']);
});

test('a missing effect dependency is reported by exhaustive-deps', async () => {
  const code = `import { useEffect } from 'react';
export function Probe({ name }: { name: string }) {
  useEffect(() => { String(name); }, []);
  return null;
}
`;
  assert.deepEqual(await hookRules(code), ['react-hooks/exhaustive-deps']);
});

test('a clean component has no Hooks finding', async () => {
  const code = `import { useEffect, useState } from 'react';
export function Probe({ name }: { name: string }) {
  const [length, setLength] = useState(0);
  useEffect(() => { setLength(name.length); }, [name]);
  return length;
}
`;
  assert.deepEqual(await hookRules(code), []);
});

test('the suppressions hold only exhaustive-deps and match the table in the testing guide', () => {
  const suppressions = JSON.parse(fs.readFileSync(path.join(root, 'eslint-suppressions.json'), 'utf8'));
  const counts = Object.entries(suppressions).map(([file, rules]) => {
    assert.deepEqual(Object.keys(rules), ['react-hooks/exhaustive-deps'], file);
    // ESLint does not report an entry whose file is gone.
    assert.ok(fs.existsSync(path.join(root, file)), `${file} does not exist; prune the suppressions`);
    return `${file} ${rules['react-hooks/exhaustive-deps'].count}`;
  });
  const guide = fs.readFileSync(path.join(root, '..', 'docs', 'testing', 'README.md'), 'utf8');
  const section = guide.split(/^## Lint suppressions\r?$/m)[1]?.split(/^## /m)[0] ?? '';
  const rows = [...section.matchAll(/^\| `([^`]+)` \| (\d+) \|/gm)].map(m => `${m[1]} ${m[2]}`);
  assert.deepEqual(rows.sort(), counts.sort());
});
