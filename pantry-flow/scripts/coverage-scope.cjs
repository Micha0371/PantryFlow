'use strict';
// The files measured by `npm run test:coverage`. No braces, so c8, Jest and fs.globSync read the globs alike.
const fs = require('node:fs');

const JEST_GLOBS = [
  'app/**/*.ts', 'app/**/*.tsx',
  'lib/**/*.ts', 'lib/**/*.tsx',
  'components/**/*.ts', 'components/**/*.tsx',
  'hooks/**/*.ts', 'hooks/**/*.tsx',
];
const NODE_GLOBS = [...JEST_GLOBS, 'supabase/functions/**/*.ts'];

// Sorted, de-duplicated paths relative to root, always with "/".
function scopeFiles(root, globs) {
  const found = new Set();
  for (const glob of globs) {
    for (const file of fs.globSync(glob, { cwd: root })) found.add(file.replaceAll('\\', '/'));
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

module.exports = { NODE_GLOBS, JEST_GLOBS, scopeFiles };
