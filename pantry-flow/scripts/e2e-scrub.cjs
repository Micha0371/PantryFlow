// KAN-302: removes the one-time link codes of the e2e fixture accounts from the runner's Android log and Maestro's
// debug output before CI uploads .verification/maestro (artifact android-e2e-diagnostics). Pure text rules plus one
// file walk; no app code, so it can be unit-tested without a device.
const fs = require('node:fs');
const path = require('node:path');

const REDACTED = '[redacted]';
// What a file that still looks unscrubbed after the sweep is replaced with: the upload runs even when the run fails.
const WITHHELD = '[withheld by scripts/e2e-scrub.cjs: this file still looked like it carried a link code after scrubbing]\n';
// Values of these auth-link parameters carry no secret and keep the diagnostics readable; every other value is redacted.
const KEEP = new Set(['error', 'error_code', 'error_description', 'type']);
// The app's own links (production and test scheme): the whole query and fragment, up to a space, quote or backslash.
const AUTH_LINK = /(pantryflow(?:test)?:\/\/[^\s"'<>?#\\]*)([?#][^\s"'<>\\]*)/gi;
const LINK_PARAM = /([?&#])([^=&#]+)=([^&#]*)/g;
const NAMES = 'code|token|token_hash|access_token|refresh_token|provider_token|provider_refresh_token';
// Code and token parameters of any link, also URL-encoded (%3F ? / %26 & / %23 # before the name, %3D for =) or JSON-escaped (& &, # #, ? ?, = =).
const SEPARATOR = String.raw`(?:[?&#]|%3F|%26|%23|\\u0026|\\u0023|\\u003F)`;
const EQUALS = String.raw`(?:=|%3D|\\u003D)`;
const SECRET_PARAM = new RegExp(String.raw`(${SEPARATOR}(?:${NAMES})${EQUALS})(?:(?!%2[036])[^&#\s"'<>\\])+`, 'gi');
// Bounded segments keep the scan linear on long runs of base64-like text.
const JWT = /eyJ[\w-]{1,4096}\.[\w-]{1,4096}\.[\w-]{0,4096}/g;

function scrubText(text) {
  return text
    .replace(AUTH_LINK, (_, base, tail) => base + tail.replace(LINK_PARAM, (all, sep, name, value) => (KEEP.has(name.toLowerCase()) || value === '' ? all : `${sep}${name}=${REDACTED}`)))
    .replace(SECRET_PARAM, `$1${REDACTED}`)
    .replace(JWT, '[redacted-jwt]');
}

// Broader than the scrub rules, so a log form they do not know still shows: a line that names an auth link and holds a
// UUID-shaped value (the form of a PKCE code), a code/token parameter with an unredacted value, or the start of a JWT.
const AUTH_MENTION = /pantryflow(?:test)?(?::|%3A)(?:\/\/|%2F%2F)auth/i;
const CODE_VALUE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
const OPEN_PARAM = new RegExp(String.raw`${SEPARATOR}(?:${NAMES})${EQUALS}(?!\[redacted\])[^&#\s"'<>\\]`, 'i');
const JWT_START = /eyJ[\w-]{1,4096}\.[\w-]{1,4096}\./;

// The number of lines that still look like they carry a code or token.
function findUnscrubbed(text) {
  return text.split(/\r?\n/).filter(line => (AUTH_MENTION.test(line) && CODE_VALUE.test(line)) || OPEN_PARAM.test(line) || JWT_START.test(line)).length;
}

// Screenshots and other binaries are left alone; Maestro writes its logs as .json, .log and .txt (also rotated, .log.1), the runner junit .xml.
const TEXT_FILE = /\.(?:json|log|txt|xml|html|ya?ml)(?:\.\d+)?$/i;

// Scrubs every text file under dir in place (a file is rewritten only when it changes) and re-scans it. A file that
// still looks unscrubbed gets WITHHELD as its content; one that cannot be processed is removed, or overwritten with WITHHELD
// if it cannot be removed either. `io` is node:fs; tests pass a stub to reach the error path.
// Returns how many files the scrub changed and, per problem file, its path relative to dir with the line count or the error code.
function scrubTree(dir, io = fs) {
  const result = { changed: 0, leftovers: [] };
  if (!io.existsSync(dir)) return result;
  const walk = current => {
    for (const entry of io.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!entry.isFile() || !TEXT_FILE.test(entry.name)) continue;
      const file = path.relative(dir, full).split(path.sep).join('/');
      try {
        const text = io.readFileSync(full, 'utf8');
        const scrubbed = scrubText(text);
        if (scrubbed !== text) { io.writeFileSync(full, scrubbed); result.changed++; }
        const count = findUnscrubbed(scrubbed);
        if (count) { io.writeFileSync(full, WITHHELD); result.leftovers.push({ file, count }); }
      } catch (error) {
        try { io.rmSync(full, { force: true }); } catch { try { io.writeFileSync(full, WITHHELD); } catch { /* the run still fails on the report below */ } }
        result.leftovers.push({ file, error: error.code || 'error' });
      }
    }
  };
  walk(dir);
  return result;
}

module.exports = { scrubText, findUnscrubbed, scrubTree, WITHHELD };
