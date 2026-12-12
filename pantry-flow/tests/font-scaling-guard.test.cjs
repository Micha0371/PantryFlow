'use strict';
// KAN-62 standing UI rule, delivered with KAN-270: app code must follow the system font size
// without a cap, so no text may set maxFontSizeMultiplier or turn allowFontScaling off.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const appRoot = path.resolve(__dirname, '..');
const SOURCE_DIRS = ['app', 'components', 'hooks', 'lib'];
const SOURCE_FILE = /\.(ts|tsx|js|jsx)$/;
const FORBIDDEN = [
  [/\bmaxFontSizeMultiplier\b/, 'caps font scaling (maxFontSizeMultiplier)'],
  [/allowFontScaling\s*(=\s*(\{\s*false\s*\}|false\b)|:\s*false)/, 'turns off font scaling (allowFontScaling false)'],
];

function sourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return SOURCE_FILE.test(entry.name) ? [full] : [];
  });
}

// A missing folder would scan nothing and pass vacuously, so the real-tree test checks these.
const missingSourceDirs = root => SOURCE_DIRS.filter(dir => !fs.existsSync(path.join(root, dir)));
const scannedFiles = root => SOURCE_DIRS.flatMap(dir => sourceFiles(path.join(root, dir)));

function fontScalingProblems(root) {
  const problems = [];
  for (const file of scannedFiles(root)) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file).split(path.sep).join('/');
    for (const [pattern, label] of FORBIDDEN) if (pattern.test(text)) problems.push(`${rel}: ${label}`);
  }
  return problems;
}

test('app code never caps or turns off font scaling (KAN-62 standing rule)', () => {
  assert.deepEqual(missingSourceDirs(appRoot), [], 'a scanned folder moved: update SOURCE_DIRS');
  assert.ok(scannedFiles(appRoot).length > 0, 'the guard scanned no files');
  assert.deepEqual(fontScalingProblems(appRoot), []);
});

test('the guard notices missing folders and an empty scan', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-fontscale-empty-'));
  try {
    assert.deepEqual(missingSourceDirs(dir), SOURCE_DIRS);
    assert.equal(scannedFiles(dir).length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the font-scaling guard reports each planted cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-fontscale-'));
  try {
    for (const sub of ['app', 'components', 'hooks', 'lib']) fs.mkdirSync(path.join(dir, sub));
    fs.writeFileSync(path.join(dir, 'components', 'a.tsx'), 'const a = <Text maxFontSizeMultiplier={1.5}>x</Text>;');
    fs.writeFileSync(path.join(dir, 'app', 'b.tsx'), 'const b = <Text allowFontScaling={false}>x</Text>;');
    fs.writeFileSync(path.join(dir, 'lib', 'c.ts'), 'export const c = { allowFontScaling: false };');
    fs.writeFileSync(path.join(dir, 'hooks', 'd.ts'), 'Text.defaultProps.allowFontScaling = false;');
    const problems = fontScalingProblems(dir);
    for (const file of ['components/a.tsx', 'app/b.tsx', 'lib/c.ts', 'hooks/d.ts']) {
      assert.ok(problems.some(p => p.startsWith(`${file}:`)), `${file} not reported`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
