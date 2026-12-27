// Local Sonar reliability check (KAN-284). The rule lists and their source are in scripts/sonar-rules.cjs.
const sonarjs = require('eslint-plugin-sonarjs');
const reactHooks = require('eslint-plugin-react-hooks');
const tsParser = require('@typescript-eslint/parser');
const tsPlugin = require('@typescript-eslint/eslint-plugin');
const globals = require('globals');
const { MAIN_RULES, TEST_RULES } = require('./scripts/sonar-rules.cjs');

const asErrors = names => Object.fromEntries(names.map(name => [`sonarjs/${name}`, 'error']));
const sourceGlobals = { ...globals.node, ...globals.browser, ...globals.jest };
const EXT = '{js,cjs,mjs,ts,tsx,cts,mts}';
const TEST_FILES = [`tests/**/*.${EXT}`, `**/*.test.${EXT}`];
const HOOK_FILES = [`**/*.${EXT}`];
const APP_CODE = ['app', 'components', 'hooks', 'lib'].map(dir => `${dir}/**/*.{ts,tsx}`);

module.exports = [
  // lib/database.types.ts is generated (npm run db:types); it mirrors the Sonar exclusion in .sonarcloud.properties (KAN-346).
  { ignores: ['lib/database.types.ts', 'node_modules/**', '.verification/**', 'android/**', 'ios/**', '.expo/**', 'dist/**', 'coverage/**'] },
  // Sonar ignores eslint comments, so the local check does too.
  { linterOptions: { noInlineConfig: true } },
  { files: ['**/*.{js,cjs,mjs}'], languageOptions: { sourceType: 'commonjs', globals: sourceGlobals } },
  {
    files: ['**/*.{ts,tsx,cts,mts}'],
    languageOptions: { parser: tsParser, parserOptions: { ecmaFeatures: { jsx: true } }, globals: sourceGlobals },
  },
  { files: ['.maestro/**/*.js'], languageOptions: { globals: { http: 'readonly', output: 'writable', json: 'readonly', maestro: 'readonly' } } },
  { files: [`**/*.${EXT}`], ignores: TEST_FILES, plugins: { sonarjs }, rules: asErrors(MAIN_RULES) },
  { files: TEST_FILES, plugins: { sonarjs }, rules: asErrors(TEST_RULES) },
  // Untyped mode: no-reference-error needs type information for TypeScript files.
  { files: ['**/*.{ts,tsx,cts,mts}'], rules: { 'sonarjs/no-reference-error': 'off' } },
  // KAN-143: only the two classic Hooks rules. Accepted exhaustive-deps findings are counted per file in
  // eslint-suppressions.json (reasons: docs/testing/README.md, "Lint suppressions").
  {
    files: HOOK_FILES,
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  // KAN-345: no unhandled promises in app code. The rule needs type information, so these files are linted typed
  // (tsconfig.json); tests and scripts stay untyped.
  {
    files: APP_CODE,
    ignores: TEST_FILES,
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: __dirname } },
    plugins: { '@typescript-eslint': tsPlugin },
    rules: { '@typescript-eslint/no-floating-promises': 'error' },
  },
];
