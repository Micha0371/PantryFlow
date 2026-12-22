'use strict';
// Which mandatory fields a PR description lacks (docs/process/risk-tiers.md, "Mandatory PR description
// fields", and the B1 line of experiment B1). It checks that each is there and not empty, never whether it is true.
// Problems name the field only: echoing body text would let a description inject workflow commands.
// It requires node: modules only: the CI `pr-description` job runs it without npm ci.
//   node scripts/pr-description.cjs < body.md   -> exit 0, or ::error:: lines and exit 1

const SECTIONS = ['Why and what changes', 'Behavior and coverage', 'Validation', 'Checks not run', 'Reviews', 'Residual risks'];

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t](.*))?$/;
// List and quote markers: a comment after them still starts the line.
const MARKERS_ONLY = /^[\s>*+-]*(?:\d{1,9}[.)])?$/;
const UTC_TIME = /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(:\d\d)?Z(?![A-Za-z0-9])/;
const OPEN_PRS = '; open PRs at opening:';

// The end of the inline code span that starts at `from`, or just past the backtick run when nothing closes it.
function codeSpanEnd(line, from) {
  let open = from;
  while (line[open] === '`') open += 1;
  const length = open - from;
  let at = open;
  while (at < line.length) {
    if (line[at] !== '`') { at += 1; continue; }
    let end = at;
    while (line[end] === '`') end += 1;
    if (end - at === length) return end;
    at = end;
  }
  return open;
}

// Removes HTML comments from one line. A `<!--` inside an inline code span is text, as GitHub renders it.
// So is one after other text that nothing closes in its paragraph (`closesLater`); at the start of a line it hides
// the rest, also in a list or quote (stricter than GitHub, never a false pass). Plain index searches, so no input can make this backtrack.
function stripLine(line, inComment, closesLater) {
  let text = '';
  let at = 0;
  let open = inComment;
  while (at < line.length) {
    if (open) {
      const close = line.indexOf('-->', at);
      if (close < 0) break;
      at = close + 3;
      open = false;
    } else if (line.startsWith('<!--', at) && (MARKERS_ONLY.test(text.trimEnd()) || line.includes('-->', at + 2) || closesLater)) {
      // `<!-->` is a whole comment, so the closing search may reuse the opening dashes.
      at += 2;
      open = true;
    } else {
      const end = line[at] === '`' ? codeSpanEnd(line, at) : at + 1;
      text += line.slice(at, end);
      at = end;
    }
  }
  return { text, inComment: open };
}

// For each line: does a later line of the same paragraph contain `-->`?
function commentClosesBelow(rawLines) {
  const closes = new Array(rawLines.length).fill(false);
  for (let i = rawLines.length - 2; i >= 0; i -= 1) {
    const next = rawLines[i + 1];
    const ends = next.trim() === '' || HEADING.test(next) || openingFence(next) !== null;
    closes[i] = !ends && (next.includes('-->') || closes[i + 1]);
  }
  return closes;
}

function openingFence(line) {
  const match = FENCE.exec(line);
  if (!match || (match[1].startsWith('`') && match[2].includes('`'))) return null;
  return match[1];
}

function closesFence(line, fence) {
  const match = FENCE.exec(line);
  return Boolean(match) && match[1].startsWith(fence) && match[2].trim() === '';
}

// The lines GitHub renders, each marked as fenced code or not. An unterminated comment hides the rest.
function visibleLines(body) {
  const lines = [];
  let fence = null;
  let inComment = false;
  const rawLines = body.replaceAll('\r\n', '\n').split('\n');
  const closing = commentClosesBelow(rawLines);
  for (const [index, raw] of rawLines.entries()) {
    if (fence) {
      if (closesFence(raw, fence)) fence = null;
      else lines.push({ text: raw, fenced: true });
      continue;
    }
    fence = inComment ? null : openingFence(raw);
    if (fence) continue;
    const stripped = stripLine(raw, inComment, closing[index]);
    inComment = stripped.inComment;
    lines.push({ text: stripped.text, fenced: false });
  }
  return lines;
}

// What follows `B1:` on a line that starts with it (after a list dash, bold or backticks), else null.
function admission(line) {
  const start = line.trimStart().replace(/^[-*+][ \t]+/, '').replace(/^[*_`]+/, '');
  const match = /^B1[*_`]{0,3}:/.exec(start);
  return match ? start.slice(match[0].length) : null;
}

function isRealTime(minutes, seconds) {
  const written = `${minutes}${seconds || ':00'}`;
  const date = new Date(`${written}Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(written);
}

function isAdmitted(rest) {
  const ready = rest.replace(/^[*_`]*[ \t]+/, '');
  if (!ready.startsWith('ready ')) return false;
  const after = ready.slice('ready '.length).replace(/^[ \t*_`]+/, '');
  const time = UTC_TIME.exec(after);
  if (!time || !isRealTime(time[1], time[2])) return false;
  const at = after.indexOf(OPEN_PRS, time[0].length);
  return at >= 0 && after.slice(at + OPEN_PRS.length).replace(/[*_`.]/g, '').trim() !== '';
}

function headingOf(line) {
  const match = line.fenced ? null : HEADING.exec(line.text);
  return match ? { level: match[1].length, title: (match[2] || '').trim().toLowerCase() } : null;
}

function isNamed(title, section) {
  const name = section.toLowerCase();
  return title.startsWith(name) && !/^\w/.test(title.slice(name.length));
}

// The footer tools append to a description (an attribution, a session link) would otherwise fill the last section.
const FOOTER = [/^(?:🤖 |_)?Generated (?:with|by) \[Claude Code\]\(/u, /^https:\/\/claude\.ai\/code\/\S+$/];

function isContent(line) {
  const text = line.text.trim();
  if (text === '' || line.fenced) return text !== '';
  // Letters or digits in any script: a bare list marker, checkbox or rule says nothing.
  if (!/[\p{L}\p{N}]/u.test(text.replace(/^(?:[-*+]|\d{1,9}[.)])(?:[ \t]+\[[ xX]\])?/, ''))) return false;
  return admission(text) === null && !FOOTER.some(pattern => pattern.test(text));
}

// 'missing', 'empty' or null. A section runs to the next heading of the same or a higher level.
function sectionState(lines, section) {
  let level = 0;
  let found = false;
  for (const line of lines) {
    const heading = headingOf(line);
    if (heading) {
      if (level && heading.level <= level) level = 0;
      if (!level && heading.level >= 2 && heading.level <= 4 && isNamed(heading.title, section)) {
        level = heading.level;
        found = true;
      }
    } else if (level && isContent(line)) {
      return null;
    }
  }
  return found ? 'empty' : 'missing';
}

function checkDescription(body) {
  const lines = visibleLines(body);
  const problems = [];
  for (const section of SECTIONS) {
    const state = sectionState(lines, section);
    if (state === 'missing') problems.push(`PR description: the section "${section}" is missing`);
    if (state === 'empty') problems.push(`PR description: the section "${section}" is empty`);
  }
  const admissions = lines.filter(line => !line.fenced).map(line => admission(line.text)).filter(rest => rest !== null);
  if (admissions.length === 0) problems.push('PR description: the B1 line is missing');
  else if (!admissions.some(isAdmitted))
    problems.push(`PR description: the B1 line is malformed (expected "B1: ready YYYY-MM-DDTHH:MMZ${OPEN_PRS} ...")`);
  return problems;
}

module.exports = { checkDescription, SECTIONS };

if (require.main === module) {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { input += chunk; });
  process.stdin.on('end', () => {
    const problems = checkDescription(input);
    for (const problem of problems) process.stdout.write(`::error::${problem}\n`);
    if (problems.length === 0) process.stdout.write('OK: every mandatory PR description field is filled in\n');
    else process.exitCode = 1;
  });
}
