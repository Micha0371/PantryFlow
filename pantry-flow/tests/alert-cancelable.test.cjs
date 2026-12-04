const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// KAN-204 (UX-57): Android Back must close every dialog; React Native ignores Back unless cancelable is set.
const root = path.join(__dirname, '..');
const sourceFiles = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
  const rel = path.posix.join(dir, entry.name);
  if (entry.isDirectory()) return sourceFiles(rel);
  return /\.(ts|tsx)$/.test(entry.name) ? [rel] : [];
});

// The text with every comment and the inside of every string blanked to spaces (newlines and length are kept, so
// positions and line numbers still match). A comment or a text can then neither satisfy the check nor hide a call.
function blanked(text) {
  let out = ''; let quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]; const next = text[i + 1];
    const blank = ch => (ch === '\n' ? '\n' : ' ');
    if (quote) {
      if (c === '\\') { out += blank(c) + blank(next ?? ''); i++; } else if (c === quote) { quote = null; out += c; } else out += blank(c);
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') out += blank(text[i++]);
      i--;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2); const stop = end === -1 ? text.length : end + 2;
      for (; i < stop; i++) out += blank(text[i]);
      i--;
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}

// The source of one call, from "Alert.alert(" to its balanced closing parenthesis, in blanked text.
function callSource(text, start) {
  let depth = 0;
  for (let i = text.indexOf('(', start); i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

// Line numbers of the Alert.alert calls in `source` that lack cancelable: true.
function offendersIn(source) {
  const text = blanked(source); const found = []; let calls = 0;
  for (const match of text.matchAll(/\bAlert\.alert\(/g)) {
    calls++;
    if (!/\bcancelable:\s*true\b/.test(callSource(text, match.index))) found.push(text.slice(0, match.index).split('\n').length);
  }
  return { calls, found };
}

test('the scan ignores comments and strings: they cannot satisfy cancelable, and a commented-out call is not a call', () => {
  assert.deepEqual(offendersIn("Alert.alert('t', 'm', [], { cancelable: true });").found, []);
  assert.deepEqual(offendersIn("Alert.alert('t', 'm', []); // cancelable: true").found, [1]);
  assert.deepEqual(offendersIn("Alert.alert('t', 'cancelable: true', []);").found, [1]);
  assert.deepEqual(offendersIn("Alert.alert('t', 'm', [ /* cancelable: true */ ]);").found, [1]);
  assert.deepEqual(offendersIn("Alert.alert('t', 'm', [], {\n  // cancelable: true,\n});").found, [1]);
  assert.deepEqual(offendersIn("// Alert.alert('t')\nconst s = 'Alert.alert(';").calls, 0);
  assert.deepEqual(offendersIn("Alert.alert('a)', 'b', [], { cancelable: true });\nAlert.alert('c');").found, [2]);
});

test('every Alert.alert call in app/, components/, hooks/ passes cancelable: true', () => {
  const offenders = []; let calls = 0;
  for (const file of ['app', 'components', 'hooks'].flatMap(sourceFiles)) {
    const result = offendersIn(fs.readFileSync(path.join(root, file), 'utf8'));
    calls += result.calls;
    offenders.push(...result.found.map(line => `${file}:${line}`));
  }
  assert.ok(calls >= 10, `the scan found only ${calls} Alert.alert calls: is it looking in the right place?`);
  assert.deepEqual(offenders, [], `Alert.alert without cancelable: true (Android Back is ignored):\n${offenders.join('\n')}`);
});
