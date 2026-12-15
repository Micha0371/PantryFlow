const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// KAN-277: the deletion and recovery control flow keeps one statement per line, so a review or a coverage report can
// point at the exact statement. A line is dense when two or more statements with the same parent start on it.
// One-line `try { a; } catch { b; }` blocks and single-statement closures hold one statement per block and are allowed.
const LEAF = new Set([
  ts.SyntaxKind.ExpressionStatement, ts.SyntaxKind.ReturnStatement, ts.SyntaxKind.ContinueStatement,
  ts.SyntaxKind.BreakStatement, ts.SyntaxKind.ThrowStatement, ts.SyntaxKind.VariableStatement,
]);

function scan(text) {
  const source = ts.createSourceFile('x.ts', text, ts.ScriptTarget.Latest, true);
  const starts = new Map();
  let statements = 0;
  (function walk(node) {
    if (LEAF.has(node.kind)) {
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

const FILES = ['lib/deletion-session.ts', 'lib/password-recovery.ts', 'lib/account-deletion.ts'];

for (const file of FILES) {
  test(`${file} has one statement per line`, () => {
    const { dense, statements } = scan(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
    assert.ok(statements > 50, `${file} yielded only ${statements} statements; the scan went blind`);
    assert.deepEqual(dense.map(line => `${file}:${line}`), []);
  });
}

test('the detector flags dense lines and ignores one-statement blocks', () => {
  assert.deepEqual(scan('function f() { a = 1; b = 2; }').dense, [1]);
  assert.deepEqual(scan('if (x) { y(); return; }').dense, [1]);
  assert.deepEqual(scan('if (a) x = null; else y();').dense, [1]);
  assert.deepEqual(scan('try { a(); } catch { b(); }').dense, []);
  assert.deepEqual(scan('const f = () => { if (a) b = null; };').dense, []);
});
