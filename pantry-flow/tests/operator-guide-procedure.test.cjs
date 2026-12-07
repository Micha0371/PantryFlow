const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Operator guide section 7 step 5 and the pgTAP helper pg_temp.deletion_operator_sql hold the same DO block.
// The guide fills two placeholders by hand, the helper through format(%L); everything else must be equal.
const guidePath = path.resolve(__dirname, '..', '..', 'docs', 'release-readiness', '2026-12-06-in-app-deletion-operator-guide.md');
const pgtapPath = path.resolve(__dirname, '..', 'supabase', 'tests', 'database', 'account_deletion.test.sql');
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

function guideBlock(text) {
  const start = text.indexOf('## 7. External deletion request');
  assert.ok(start >= 0, 'guide section 7 exists');
  const section = text.slice(start);
  const lines = section.split('\n');
  const from = lines.findIndex(line => /^\s*DO \$\$$/.test(line));
  assert.ok(from >= 0, 'guide section 7 has a DO block');
  const to = lines.findIndex((line, i) => i > from && /^\s*END \$\$;$/.test(line));
  assert.ok(to > from, 'guide DO block ends');
  const indent = /^\s*/.exec(lines[from])[0].length;
  return lines.slice(from, to + 1).map(line => line.slice(indent)).join('\n');
}

function helperBlock(text) {
  const match = /format\(\$op\$(DO \$\$\n[\s\S]*?\nEND \$\$;)\$op\$,/.exec(text);
  assert.ok(match, 'pgTAP helper pg_temp.deletion_operator_sql has a DO block');
  return match[1];
}

test("the operator guide's procedure equals the pgTAP helper's text", () => {
  const guide = guideBlock(read(guidePath));
  const helper = helperBlock(read(pgtapPath));
  assert.equal((guide.match(/'<user id>'::uuid|'<g>'::uuid/g) || []).length, 2, 'guide has exactly the two placeholders');
  assert.equal((helper.match(/%L::uuid/g) || []).length, 2, 'helper has exactly the two placeholders');
  const normalize = text => text.replace(/'<user id>'::uuid|'<g>'::uuid|%L::uuid/g, '<X>');
  assert.equal(normalize(guide), normalize(helper));
  assert.match(guide, /FOR UPDATE/);
});
