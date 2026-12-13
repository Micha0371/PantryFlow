// SonarCloud's JavaScript/TypeScript reliability (BUG) rules, mapped to eslint-plugin-sonarjs.
const SOURCE = 'SonarCloud public API, organization micha0371, types=BUG, languages js+ts, retrieved 2026-12-13, mapped to eslint-plugin-sonarjs 4.2.3';

// Rules Sonar applies to main code.
const MAIN_RULES = [
  'no-extra-arguments', 'useless-string-operation', 'no-parameter-reassignment', 'no-floating-point-equality',
  'bitwise-operators', 'no-function-declaration-in-block', 'for-in', 'no-identical-expressions',
  'constructor-for-side-effects', 'no-identical-conditions', 'no-useless-increment', 'no-globals-shadowing',
  'no-ignored-return', 'for-loop-increment-sign', 'null-dereference', 'no-built-in-override',
  'no-empty-character-class', 'non-existent-operator', 'no-alphabetical-sort', 'new-operator-misuse',
  'no-delete-var', 'different-types-comparison', 'updated-const-var', 'generator-without-yield',
  'comma-or-logical-or-case', 'no-use-of-empty-return-value', 'in-operator-type-error',
  'array-callback-without-return', 'no-reference-error', 'no-all-duplicated-branches',
  'no-collection-size-mischeck', 'no-unthrown-error', 'no-element-overwrite', 'no-empty-collection',
  'no-useless-intersection', 'no-try-promise', 'table-header', 'table-header-reference',
  'empty-string-repetition', 'anchor-precedence', 'no-invalid-regexp', 'unicode-aware-regex',
  'no-misleading-character-class', 'no-empty-alternatives', 'no-control-regex', 'existing-groups',
  'stateful-regex', 'jsx-no-leaked-render', 'no-hook-setter-in-body', 'no-useless-react-setstate',
  'no-literal-call', 'reduce-initial-value', 'no-debounce-throttle-in-render',
  'no-mutate-reactive-state-in-updated-hook',
];

// Rules Sonar applies to test code.
const TEST_RULES = [
  'no-incompatible-assertion-types', 'no-same-argument-assert', 'disabled-timeout', 'no-exclusive-tests',
  'async-test-assertions', 'synchronous-suite-callback', 'no-debug-commands-in-ui-tests',
  'no-mixed-completion-style', 'no-empty-parameterized-test-dataset', 'synchronous-exception-assertions',
  'testing-library-prefer-query-by-disappearance',
];

module.exports = { SOURCE, MAIN_RULES, TEST_RULES };
