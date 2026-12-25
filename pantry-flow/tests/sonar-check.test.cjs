const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { ESLint } = require('eslint');
const { MAIN_RULES, TEST_RULES } = require('../scripts/sonar-rules.cjs');

// The local Sonar reliability check (KAN-284): SonarCloud's BUG rules via eslint-plugin-sonarjs.
const root = path.join(__dirname, '..');
const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, 'eslint.config.cjs') });
const lint = async (text, filePath) => (await eslint.lintText(text, { filePath: path.join(root, filePath) }))[0].messages;

test('the S5850 regex fixed in 026b331 is flagged', async () => {
  const bad = "const text = 'x';\nString(text).replace(/'(?:[^']|'')*(')|'[^']*$/g, m => m);\n";
  const messages = await lint(bad, 'scripts/sonar-fixture.cjs');
  assert.equal(messages.length, 1, JSON.stringify(messages));
  assert.equal(messages[0].ruleId, 'sonarjs/anchor-precedence');
});

test('the fixed regex passes', async () => {
  const fixed = "const text = 'x';\nString(text).replace(/'(?:(?:[^']|'')*(')|[^']*$)/g, m => m);\n";
  assert.deepEqual(await lint(fixed, 'scripts/sonar-fixture.cjs'), []);
});

test('main-code rules do not apply to test files', async () => {
  const text = 'if (0.1 + 0.2 === 0.3) {}\n';
  const main = await lint(text, 'scripts/x.cjs');
  assert.ok(main.some(m => m.ruleId === 'sonarjs/no-floating-point-equality'), JSON.stringify(main));
  const test = await lint(text, 'tests/x.test.cjs');
  assert.ok(!test.some(m => m.ruleId === 'sonarjs/no-floating-point-equality'), JSON.stringify(test));
});

test('every pinned rule exists in the plugin', () => {
  const { rules } = require('eslint-plugin-sonarjs');
  for (const name of [...MAIN_RULES, ...TEST_RULES]) assert.ok(name in rules, name);
  assert.equal(MAIN_RULES.length, 54);
  assert.equal(TEST_RULES.length, 11);
  assert.deepEqual(MAIN_RULES.filter(name => TEST_RULES.includes(name)), []);
});

// KAN-345: typed, so only app code. The configuration is read rather than probed: a typed lint needs a file on disk.
test('unhandled promises fail the lint in app code, not in tests or scripts', async () => {
  const floating = async filePath => (await eslint.calculateConfigForFile(path.join(root, filePath))).rules['@typescript-eslint/no-floating-promises']?.[0];
  for (const file of ['app/x.tsx', 'components/x.tsx', 'hooks/x.ts', 'lib/x.ts', 'lib/i18n/x.tsx']) assert.equal(await floating(file), 2, file);
  for (const file of ['tests/x.test.cjs', 'tests/components/x.test.tsx', 'scripts/x.ts']) assert.equal(await floating(file), undefined, file);
});

test('test:fast starts with the Sonar check', () => {
  const { scripts } = require('../package.json');
  assert.ok(scripts['test:fast'].startsWith('npm run test:sonar &&'), scripts['test:fast']);
});
