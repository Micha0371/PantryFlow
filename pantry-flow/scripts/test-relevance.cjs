'use strict';
// Which changes need the database, isolated and market-research CI jobs (KAN-288). A skipped job counts as
// passing on GitHub, so a wrong "skip" is the costly mistake: only an explicit docs allowlist may skip.
// A path is docs when it starts with docs/, or ends with lowercase .md and is not under pantry-flow/.
// Nothing else is docs. Market-research runs for docs/market-research/, the workflow and this classifier.
// Fail-safe: input with no non-blank paths runs everything (tests=true, market_research=true).
// It requires node: modules only: the CI `changes` job runs it without npm ci.
//   git diff --name-only --no-renames <range> | node scripts/test-relevance.cjs   -> tests=true|false, market_research=true|false
const WORKFLOW = '.github/workflows/pantryflow-tests.yml';
const SELF = 'pantry-flow/scripts/test-relevance.cjs';

function isDocs(file) {
  return file.startsWith('docs/') || (file.endsWith('.md') && !file.startsWith('pantry-flow/'));
}

function classifyScope(files) {
  const paths = files.map(file => file.replace(/\r$/, '').trim()).filter(Boolean);
  if (paths.length === 0) return { tests: true, marketResearch: true, reasons: ['no changed files'] };
  const reasons = paths.filter(file => !isDocs(file));
  const marketResearch = paths.some(file => file.startsWith('docs/market-research/') || file === WORKFLOW || file === SELF);
  return { tests: reasons.length > 0, marketResearch, reasons };
}

module.exports = { classifyScope, isDocs, WORKFLOW, SELF };

if (require.main === module) {
  let input = '';
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => {
    const result = classifyScope(input.split('\n'));
    if (result.tests && result.reasons.length) console.error(`Tests run for: ${result.reasons.join(', ')}`);
    process.stdout.write(`tests=${result.tests}\nmarket_research=${result.marketResearch}\n`);
  });
}
