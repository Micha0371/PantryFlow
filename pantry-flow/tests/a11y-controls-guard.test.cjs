'use strict';
// KAN-63: static guard. Every tappable primitive in app/ and components/ declares an
// accessibilityRole, every TextInput an accessibilityLabel, and no such element hides its
// props behind a spread. Static props only; what TalkBack says is KAN-64.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');

const appRoot = path.resolve(__dirname, '..');
const SOURCE_DIRS = ['app', 'components'];
const NEEDS_ROLE = new Set(['Pressable', 'TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback', 'Switch']);
const NEEDS_LABEL = new Set(['TextInput']);

// Each entry: { file, element, rule, count, reason } (file relative to the app root, forward slashes).
// count is the exact number of matching violations allowed; a different number fails either way.
const ALLOWLIST = [
  { file: 'components/FilterSheet.tsx', element: 'Pressable', rule: 'role', count: 1, reason: 'Modal scrim: accessible={false} and importantForAccessibility="no", so it is hidden from TalkBack; a role would announce a button that has no accessible action (the sheet closes through its own controls and the system back action).' },
  { file: 'components/StatusSelector.tsx', element: 'Pressable', rule: 'role', count: 1, reason: 'Modal scrim: accessible={false} and importantForAccessibility="no", hidden from TalkBack; dismissal is reachable through the menu options and the system back action.' },
  { file: 'components/Input.tsx', element: 'TextInput', rule: 'spread', count: 1, reason: 'Wrapper spreads the caller props, then sets accessibilityLabel={rest.accessibilityLabel ?? label} after the spread, so the field always has a name (PW-A11Y); the label rule is covered by the fixed prop and call sites need no entry.' },
];

function findViolations(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const element = node.tagName.getText(sf);
      const needsRole = NEEDS_ROLE.has(element);
      const needsLabel = NEEDS_LABEL.has(element);
      if (needsRole || needsLabel) {
        const attrs = node.attributes.properties;
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (attrs.some(a => ts.isJsxSpreadAttribute(a))) {
          out.push({ line, element, rule: 'spread' });
        } else {
          const names = new Set(attrs.map(a => a.name.getText(sf)));
          if (needsRole && !names.has('accessibilityRole')) out.push({ line, element, rule: 'role' });
          if (needsLabel && !names.has('accessibilityLabel')) out.push({ line, element, rule: 'label' });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function sourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}
const missingSourceDirs = root => SOURCE_DIRS.filter(dir => !fs.existsSync(path.join(root, dir)));
const scannedFiles = root => SOURCE_DIRS.flatMap(dir => sourceFiles(path.join(root, dir)));

function compareWithAllowlist(violations, allowlist) {
  const unallowed = [];
  const stale = [];
  const key = (a, v) => a.file === v.file && a.element === v.element && a.rule === v.rule;
  for (const entry of allowlist) {
    const matching = violations.filter(v => key(entry, v));
    if (matching.length > entry.count) {
      for (const v of matching.slice(entry.count)) {
        unallowed.push(`${v.file}:${v.line}: <${v.element}> violates rule "${v.rule}" (allowlist permits ${entry.count})`);
      }
    } else if (matching.length < entry.count) {
      stale.push(`stale allowlist entry: ${entry.file} <${entry.element}> ${entry.rule} (count ${entry.count}, found ${matching.length})`);
    }
  }
  for (const v of violations) {
    if (!allowlist.some(a => key(a, v))) unallowed.push(`${v.file}:${v.line}: <${v.element}> violates rule "${v.rule}"`);
  }
  return { unallowed, stale };
}

function treeProblems(root, allowlist) {
  const violations = [];
  for (const file of scannedFiles(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    for (const v of findViolations(fs.readFileSync(file, 'utf8'), rel)) violations.push({ ...v, file: rel });
  }
  const { unallowed, stale } = compareWithAllowlist(violations, allowlist);
  return [...unallowed, ...stale];
}

test('Pressable needs an accessibilityRole', () => {
  assert.deepEqual(findViolations('const a = <Pressable onPress={f}>x</Pressable>;', 'a.tsx').map(v => v.rule), ['role']);
  assert.deepEqual(findViolations('const a = <Pressable accessibilityRole="button" onPress={f}>x</Pressable>;', 'a.tsx'), []);
});

test('Switch needs a role and TextInput a label', () => {
  assert.deepEqual(findViolations('const a = <Switch value={v} />;', 'a.tsx').map(v => v.rule), ['role']);
  assert.deepEqual(findViolations('const a = <TextInput value={v} />;', 'a.tsx').map(v => v.rule), ['label']);
  assert.deepEqual(findViolations("const a = <TextInput accessibilityLabel={t('x')} />;", 'a.tsx'), []);
});

test('every listed touchable needs a role', () => {
  for (const el of ['TouchableOpacity', 'TouchableHighlight', 'TouchableWithoutFeedback']) {
    assert.equal(findViolations(`const a = <${el} onPress={f} />;`, 'a.tsx').length, 1, el);
  }
});

test('a multi-line opening tag is read as a whole', () => {
  const src = 'const a = (\n  <Pressable\n    onPress={f}\n    accessibilityRole="button"\n  >x</Pressable>\n);';
  assert.deepEqual(findViolations(src, 'a.tsx'), []);
});

test('elements inside map callbacks and props are seen', () => {
  const inMap = 'const a = list.map(i => <Pressable key={i} onPress={f} />);';
  assert.equal(findViolations(inMap, 'a.tsx').length, 1);
  const inProp = 'const a = <FlatList ListEmptyComponent={<Pressable onPress={f} />} />;';
  assert.equal(findViolations(inProp, 'a.tsx').length, 1);
});

test('a spread hides the props and is reported', () => {
  assert.deepEqual(findViolations('const a = <Pressable {...rest} />;', 'a.tsx').map(v => v.rule), ['spread']);
});

test('the real tree has no unlisted violation and no stale allowlist entry', () => {
  assert.deepEqual(missingSourceDirs(appRoot), [], 'a scanned folder moved: update SOURCE_DIRS');
  assert.ok(scannedFiles(appRoot).length > 0, 'the guard scanned no files');
  assert.deepEqual(treeProblems(appRoot, ALLOWLIST), []);
});

test('the guard notices missing folders, stale allowlist entries and planted violations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-a11y-guard-'));
  try {
    assert.deepEqual(missingSourceDirs(dir), SOURCE_DIRS);
    for (const sub of SOURCE_DIRS) fs.mkdirSync(path.join(dir, sub));
    fs.writeFileSync(path.join(dir, 'app', 'b.tsx'), 'const b = <Pressable onPress={f} />;');
    assert.equal(treeProblems(dir, []).length, 1);
    const entry = { file: 'app/b.tsx', element: 'Pressable', rule: 'role', count: 1, reason: 'test' };
    assert.deepEqual(treeProblems(dir, [entry]), []);
    assert.equal(treeProblems(dir, [entry, { ...entry, file: 'app/gone.tsx' }]).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

module.exports = { findViolations, compareWithAllowlist };

test('an allowlist entry matches exactly its count, in both directions', () => {
  const entry = { file: 'a.tsx', element: 'Pressable', rule: 'role', count: 1, reason: 'test' };
  const v = line => ({ file: 'a.tsx', line, element: 'Pressable', rule: 'role' });
  assert.deepEqual(module.exports.compareWithAllowlist([v(3)], [entry]), { unallowed: [], stale: [] });
  const more = module.exports.compareWithAllowlist([v(3), v(9)], [entry]);
  assert.equal(more.unallowed.length, 1);
  assert.equal(more.stale.length, 0);
  const fewer = module.exports.compareWithAllowlist([v(3)], [{ ...entry, count: 2 }]);
  assert.equal(fewer.unallowed.length, 0);
  assert.equal(fewer.stale.length, 1);
  const unlisted = module.exports.compareWithAllowlist([v(3)], []);
  assert.equal(unlisted.unallowed.length, 1);
});
