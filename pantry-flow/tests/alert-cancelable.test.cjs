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

// The source of one call, from "Alert.alert(" to its balanced closing parenthesis. Strings are skipped so
// a parenthesis inside a text does not count.
function callSource(text, start) {
  let depth = 0; let quote = null;
  for (let i = text.indexOf('(', start); i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

test('every Alert.alert call in app/, components/, hooks/ passes cancelable: true', () => {
  const offenders = []; let calls = 0;
  for (const file of ['app', 'components', 'hooks'].flatMap(sourceFiles)) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const match of text.matchAll(/\bAlert\.alert\(/g)) {
      calls++;
      if (!/\bcancelable:\s*true\b/.test(callSource(text, match.index))) {
        offenders.push(`${file}:${text.slice(0, match.index).split('\n').length}`);
      }
    }
  }
  assert.ok(calls >= 10, `the scan found only ${calls} Alert.alert calls: is it looking in the right place?`);
  assert.deepEqual(offenders, [], `Alert.alert without cancelable: true (Android Back is ignored):\n${offenders.join('\n')}`);
});
