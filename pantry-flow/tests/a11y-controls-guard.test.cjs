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

// KAN-313: screen titles are headings. Every <Text> styled with styles.title / styles.confirmTitle
// (as the value or inside an array) declares accessibilityRole="header", unless its nearest JSX
// parent element already does (FilterSheet: the title sits inside a header View).
const TITLE_STYLES = new Set(['styles.title', 'styles.confirmTitle']);

// Exact number of title Texts per file (file relative to the app root). A removed title, a renamed
// style or a file missing from this table fails the tree test instead of silently matching nothing.
const TITLE_COUNTS = {
  'app/(auth)/confirm-email.tsx': 1,
  'app/(auth)/forgot-password.tsx': 1,
  'app/(auth)/login.tsx': 1,
  'app/(auth)/register.tsx': 2,
  'app/account-deleted.tsx': 1,
  'app/add-item.tsx': 1,
  'app/auth/callback.tsx': 1,
  'app/auth/reset.tsx': 2,
  'app/change-password.tsx': 1,
  'app/delete-account.tsx': 3,
  'app/edit-item/[id].tsx': 1,
  'app/shopping-item/[id].tsx': 1,
  'components/EmptyState.tsx': 1,
  'components/FilterSheet.tsx': 1,
  'components/ScreenErrorBoundary.tsx': 1,
};

function hasHeaderRole(opening, sf) {
  return opening.attributes.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(sf) === 'accessibilityRole'
    && a.initializer && ts.isStringLiteral(a.initializer) && a.initializer.text === 'header');
}

function usesTitleStyle(opening, sf) {
  const style = opening.attributes.properties.find(a => ts.isJsxAttribute(a) && a.name.getText(sf) === 'style');
  if (!style || !style.initializer || !ts.isJsxExpression(style.initializer) || !style.initializer.expression) return false;
  const expr = style.initializer.expression;
  const parts = ts.isArrayLiteralExpression(expr) ? expr.elements : [expr];
  return parts.some(p => TITLE_STYLES.has(p.getText(sf)));
}

// Returns one entry per title Text: { line, ok } where ok means it is (or sits under) a header.
function findTitleTexts(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out = [];
  const visit = node => {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(sf) === 'Text' && usesTitleStyle(node, sf)) {
      const parent = node.parent.parent;
      const parentHeader = parent && ts.isJsxElement(parent) && hasHeaderRole(parent.openingElement, sf);
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      out.push({ line, ok: hasHeaderRole(node, sf) || Boolean(parentHeader) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function titleProblems(root, counts) {
  const problems = [];
  const seen = new Set();
  for (const file of scannedFiles(root)) {
    const rel = path.relative(root, file).split(path.sep).join('/');
    const titles = findTitleTexts(fs.readFileSync(file, 'utf8'), rel);
    const expected = counts[rel] ?? 0;
    if (titles.length > 0) seen.add(rel);
    if (titles.length !== expected) problems.push(`${rel}: found ${titles.length} title Text(s), expected ${expected}`);
    for (const t of titles) if (!t.ok) problems.push(`${rel}:${t.line}: title <Text> lacks accessibilityRole="header"`);
  }
  for (const rel of Object.keys(counts)) {
    if (!seen.has(rel)) problems.push(`${rel}: listed in TITLE_COUNTS but no title Text found`);
  }
  return problems;
}

test('a title Text needs accessibilityRole="header"', () => {
  assert.deepEqual(findTitleTexts('const a = <Text style={styles.title}>x</Text>;', 'a.tsx').map(t => t.ok), [false]);
  assert.deepEqual(findTitleTexts('const a = <Text style={styles.confirmTitle}>x</Text>;', 'a.tsx').map(t => t.ok), [false]);
  assert.deepEqual(findTitleTexts('const a = <Text style={[styles.x, styles.title]}>x</Text>;', 'a.tsx').map(t => t.ok), [false]);
  assert.deepEqual(findTitleTexts('const a = <Text style={styles.title} accessibilityRole="header">x</Text>;', 'a.tsx').map(t => t.ok), [true]);
  assert.deepEqual(findTitleTexts('const a = <Text style={styles.title} accessibilityRole="text">x</Text>;', 'a.tsx').map(t => t.ok), [false]);
  assert.deepEqual(findTitleTexts('const a = <Text style={styles.body}>x</Text>;', 'a.tsx'), []);
});

test('a title inside a header parent is accepted', () => {
  const ok = 'const a = <View accessibilityRole="header"><Text style={styles.title}>x</Text></View>;';
  assert.deepEqual(findTitleTexts(ok, 'a.tsx').map(t => t.ok), [true]);
  const bad = 'const a = <View><Text style={styles.title}>x</Text></View>;';
  assert.deepEqual(findTitleTexts(bad, 'a.tsx').map(t => t.ok), [false]);
});

test('every screen title in the real tree is a heading, with exact counts per file', () => {
  assert.deepEqual(titleProblems(appRoot, TITLE_COUNTS), []);
});

test('the title guard notices lost roles, removed titles and unlisted titles', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-a11y-title-'));
  try {
    for (const sub of SOURCE_DIRS) fs.mkdirSync(path.join(dir, sub));
    const file = path.join(dir, 'app', 'c.tsx');
    fs.writeFileSync(file, 'const c = <Text style={styles.title}>x</Text>;');
    assert.equal(titleProblems(dir, { 'app/c.tsx': 1 }).length, 1);
    fs.writeFileSync(file, 'const c = <Text style={styles.title} accessibilityRole="header">x</Text>;');
    assert.deepEqual(titleProblems(dir, { 'app/c.tsx': 1 }), []);
    assert.equal(titleProblems(dir, {}).length, 1);
    assert.equal(titleProblems(dir, { 'app/c.tsx': 2 }).length, 1);
    assert.equal(titleProblems(dir, { 'app/c.tsx': 1, 'app/gone.tsx': 1 }).length, 1);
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
