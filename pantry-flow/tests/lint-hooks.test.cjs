const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ESLint } = require('eslint');

// KAN-143: the two React Hooks rules of the project lint, and the accepted findings in eslint-suppressions.json.
// The Node API applies no suppressions (`applySuppressions` is false by default), so the probes see every message.
const root = path.join(__dirname, '..');
// The probe files do not exist on disk, so the typed lint of app code (KAN-345) is switched off for them.
const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, 'eslint.config.cjs'), overrideConfig: {
  files: ['**/__lint_probe__.tsx'],
  languageOptions: { parserOptions: { projectService: false } },
  rules: { '@typescript-eslint/no-floating-promises': 'off' },
} });
// One probe path per source folder, so an override that turns a rule off for one folder fails too.
const PROBE_DIRS = ['app', 'components', 'hooks', 'lib'];
// Each Hooks message as "rule:severity"; 2 is error. `test:sonar` runs with --quiet, so a warning would not fail it.
const hookRules = async code => {
  const perDir = {};
  for (const dir of PROBE_DIRS) {
    const [result] = await eslint.lintText(code, { filePath: path.join(root, dir, '__lint_probe__.tsx') });
    assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
    perDir[dir] = result.messages.filter(m => m.ruleId?.startsWith('react-hooks/')).map(m => `${m.ruleId}:${m.severity}`);
  }
  for (const dir of PROBE_DIRS) assert.deepEqual(perDir[dir], perDir[PROBE_DIRS[0]], dir);
  return perDir[PROBE_DIRS[0]];
};

test('a conditional hook is reported by rules-of-hooks', async () => {
  const code = `import { useState } from 'react';
export function Probe({ on }: { on: boolean }) {
  if (on) { const [value] = useState(0); return value; }
  return null;
}
`;
  assert.deepEqual(await hookRules(code), ['react-hooks/rules-of-hooks:2']);
});

test('a missing effect dependency is reported by exhaustive-deps', async () => {
  const code = `import { useEffect } from 'react';
export function Probe({ name }: { name: string }) {
  useEffect(() => { String(name); }, []);
  return null;
}
`;
  assert.deepEqual(await hookRules(code), ['react-hooks/exhaustive-deps:2']);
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
