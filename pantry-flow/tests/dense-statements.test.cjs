const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// KAN-277: the deletion and recovery control flow keeps one statement per line, so a review or a coverage report can
// point at the exact statement. A line is dense when two or more statements of ANY kind (ts.isStatement: expression,
// return, throw, if, try, block, declarations, ...) with the same parent node start on it. That covers mixed kinds
// under one parent (an if and a throw in one arrow body) and the then/else of one if. One-line
// `try { a; } catch { b; }` blocks and single-statement closures hold one statement per block and are allowed.

function scan(text) {
  const source = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
  const starts = new Map();
  let statements = 0;
  (function walk(node) {
    if (ts.isStatement(node)) {
      statements += 1;
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      const key = `${line}`;
      const parents = starts.get(key) ?? new Map();
      parents.set(node.parent, (parents.get(node.parent) ?? 0) + 1);
      starts.set(key, parents);
    }
    ts.forEachChild(node, walk);
  })(source);
  const dense = [];
  for (const [line, parents] of starts) {
    if ([...parents.values()].some(count => count >= 2)) dense.push(Number(line));
  }
  return { dense, statements };
}

// Non-vacuous floors: about 80% of each file's statement count under this rule when written (233, 436, 278), so a scan that
// goes blind (a changed parse, a missing walk) fails instead of reporting zero dense lines.
const FILES = [
  ['lib/deletion-session.ts', 186],
  ['lib/password-recovery.ts', 348],
  ['lib/account-deletion.ts', 222],
];

for (const [file, floor] of FILES) {
  test(`${file} has one statement per line`, () => {
    const { dense, statements } = scan(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
    assert.ok(statements >= floor, `${file} yielded only ${statements} statements (floor ${floor}); the scan went blind`);
    assert.deepEqual(dense.map(line => `${file}:${line}`), []);
  });
}

test('the detector flags dense lines and ignores one-statement blocks', () => {
  assert.deepEqual(scan('function f() { a = 1; b = 2; }').dense, [1]);
  assert.deepEqual(scan('if (x) { y(); return; }').dense, [1]);
  assert.deepEqual(scan('if (a) x = null; else y();').dense, [1]);
  assert.deepEqual(scan('try { a(); } catch { b(); }').dense, []);
  assert.deepEqual(scan('const f = () => { if (a) b = null; };').dense, []);
  assert.deepEqual(scan('function f(e) { if (e) return 1; throw e; }').dense, [1]);
  assert.deepEqual(scan('if (a) x = 1; else y = 2;').dense, [1]);
  assert.deepEqual(scan('if (x) return y;').dense, []);
});
