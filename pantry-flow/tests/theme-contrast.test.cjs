const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.cjs');

// KAN-312 (UX-73): the theme pairs reach WCAG 2.x contrast. Text 4.5:1, field boundary 3:1.
const { colors } = load('lib/theme.ts');

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const KEYS = ['in_stock', 'low', 'out'];
const pairs = [
  ['text on bg', () => [colors.text, colors.bg], 4.5],
  ['text on surface', () => [colors.text, colors.surface], 4.5],
  ['textMuted on bg', () => [colors.textMuted, colors.bg], 4.5],
  ['textMuted on surface', () => [colors.textMuted, colors.surface], 4.5],
  ['primaryDark on bg (links)', () => [colors.primaryDark, colors.bg], 4.5],
  ['primaryDark on surface (links)', () => [colors.primaryDark, colors.surface], 4.5],
  ['primaryOn on primaryDark (fills)', () => [colors.primaryOn, colors.primaryDark], 4.5],
  ['mutedOnSurface on surface', () => [colors.mutedOnSurface, colors.surface], 4.5],
  ['danger on bg', () => [colors.danger, colors.bg], 4.5],
  ['danger on surface', () => [colors.danger, colors.surface], 4.5],
  ['dangerOn on danger', () => [colors.dangerOn, colors.danger], 4.5],
  ['fieldBorder against surface', () => [colors.fieldBorder, colors.surface], 3],
  ['fieldBorder against bg', () => [colors.fieldBorder, colors.bg], 3],
  // KAN-319: Shopping tile and List / Tiles switch.
  ['tile text on surface', () => [colors.text, colors.surface], 4.5],
  ['tile checked text (textMuted) on surface', () => [colors.textMuted, colors.surface], 4.5],
  ['tile checkbox icon (primary) on surface', () => [colors.primary, colors.surface], 3],
  ['tile checkbox icon (textMuted) on surface', () => [colors.textMuted, colors.surface], 3],
  ['tile boundary (fieldBorder) on the screen background', () => [colors.fieldBorder, colors.bg], 3],
  ['tile text on the pressed colour (bg)', () => [colors.text, colors.bg], 4.5],
  ['tile note and checked text (textMuted) on the pressed colour (bg)', () => [colors.textMuted, colors.bg], 4.5],
  ['tile checkbox icon (primary) on the pressed colour (bg)', () => [colors.primary, colors.bg], 3],
  ['tile checkbox icon (textMuted) on the pressed colour (bg)', () => [colors.textMuted, colors.bg], 3],
  ['selected segment primaryOn on primaryDark', () => [colors.primaryOn, colors.primaryDark], 4.5],
  ['unselected segment icon on surface', () => [colors.text, colors.surface], 4.5],
  ['unselected segment icon on the pressed colour (bg)', () => [colors.text, colors.bg], 4.5],
  ['segment boundary (fieldBorder) on the screen background', () => [colors.fieldBorder, colors.bg], 3],
  ...[...KEYS, 'unknown'].flatMap(k => [
    [`statusText.${k} on statusBg.${k}`, () => [colors.statusText[k], colors.statusBg[k]], 4.5],
    [`statusText.${k} on surface`, () => [colors.statusText[k], colors.surface], 4.5],
    [`primaryOn on statusText.${k} (selected pill)`, () => [colors.primaryOn, colors.statusText[k]], 4.5],
  ]),
];

for (const [name, get, min] of pairs) {
  test(`contrast: ${name} is at least ${min}:1`, () => {
    const [fg, bg] = get();
    assert.ok(fg && bg, `${name}: a colour token is missing (${fg}, ${bg})`);
    const r = ratio(fg, bg);
    assert.ok(r >= min, `${name} (${fg} on ${bg}) is ${r.toFixed(2)}:1, below ${min}:1`);
  });
}

test('the three status word colours are pairwise different', () => {
  const values = KEYS.map(k => colors.statusText?.[k]);
  assert.ok(values.every(Boolean), 'statusText is missing');
  assert.equal(new Set(values).size, 3);
});

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : p.endsWith('.tsx') ? [p] : [];
  });
}

test('the brand green is not used as a text colour (graphics only)', () => {
  const root = path.join(__dirname, '..');
  const offenders = ['app', 'components'].flatMap(d => sourceFiles(path.join(root, d)))
    .filter(f => /color:\s*colors\.primary\b(?!Dark|On)/.test(fs.readFileSync(f, 'utf8')))
    .map(f => path.relative(root, f));
  assert.deepEqual(offenders, []);
});
