// KAN-104: what may leave the phone in a crash or error report. Owner decisions 2026-11-29: errors only,
// no pantry or shopping contents, e-mail addresses, names, tokens, keys or URLs with data. Server-side
// scrubbing and "do not store IP addresses" are also on in the Sentry project; this is the client side.
// Native (Java/Kotlin/NDK) crash reports are built by the native SDK and do not pass through beforeSend;
// their payload is inspected separately (KAN-104 verification).

type Dict = Record<string, unknown>;

// The local part is bounded (64, the RFC limit): unbounded, a long run of letters made this quadratic (about 10 s at 100 KB).
const EMAIL = /[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// KAN-347: the same address as a URL query carries it, `%40` for the `@`, also encoded again (`%2540`). Local part bounded as above.
// An encoded domain (`m%C3%BCller.de`) is not matched: letting `%` into the domain made a run of `a%40` quadratic (final review).
const ENCODED_EMAIL = /[A-Z0-9._%+-]{1,64}%(?:25)*40[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SUPABASE_KEY = /\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+/g;
// Postgres quotes the offending values in constraint errors: Key (columns)=(values).
const DB_KEY_VALUES = /Key \([^)]*(?:\([^)]*\))*[^)]*\)=\([^)]*\)/g;
// A URL in free text keeps scheme, host and path only: a password-recovery link carries its one-time code in the query, a callback
// its tokens in the fragment (final review C5).
// The scheme is bounded (32) so a long dotted run (`a.a.a.`) is not scanned again from every position (re-review: about 4 s on 100 KB).
const URL_WITH_DATA = /\b([a-z][a-z0-9+.-]{0,31}:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;
// A secret named in text, as `password=...`, `"password":"..."`, `access_token=...` or `code=...`. The name is kept, the value is not.
// A password value runs to the end of its field, spaces included (a passphrase), and prefixed names such as `current_password` count
// too, and so do suffixed ones such as `password_confirmation` (red-team RT-4, branch review S2). `auth_code` and `code_verifier`
// are auth-js's own PKCE exchange fields.
// A quoted value runs to its closing quote, escaped quotes included (TQ-2): `"a\"b"`, `'it\'s'`, and JSON escaped inside a string,
// `\"x y\"` (an escaped quote inside it, `\\\"`, does not end it). The separator may carry that escaping too (`\"password\":\"...\"`).
// A quote that never closes (a message cut at a length limit) runs to the end of the line. An unquoted value runs to the end of its
// field, quotes and backslashes included (re-review: `password: abc\"def` left `\"def`); over-redaction is the safe side.
// Names are bounded (32 characters around the keyword) so a long run of letters is not scanned again from every position.
const SEPARATOR = String.raw`(\\?["']?\s*[:=]\s*)`;
const QUOTED_VALUE = String.raw`\\"(?:\\\\\\"|(?!\\").)*\\"|"(?:[^"\\\r\n]|\\.)*"|'(?:[^'\\\r\n]|\\.)*'|\\?["'][^\r\n]*`;
const NAMED_PASSWORD = new RegExp(String.raw`\b([a-z_]{0,32}pass(?:word|phrase)[a-z_]{0,32})${SEPARATOR}(${QUOTED_VALUE}|[^\r\n,&;}]+)`, 'gi');
const NAMED_SECRET = new RegExp(String.raw`\b([a-z_]{0,32}(?:access_token|refresh_token|token_hash|token|secret|auth_code|code_verifier))${SEPARATOR}(${QUOTED_VALUE}|[^\s,&;}]+)`, 'gi');
const NAMED_CODE = /\b(code=)[^\s&;,}"']+/gi;
// `"code":"..."` or `{ code: '...' }` (RT-4): a PKCE auth code is a UUID. An error code (a snake_case word, or a short code such as
// `23505`, `42P01` or `PGRST116`) is kept,
// because it is what a report is for; any other value is not. `error_code` is not matched (no word boundary before `code`).
const QUOTED_CODE = /(\bcode\\?["']?\s*:\s*)(\\?["'])((?:[^"'\\\r\n]|\\.)*?)\2/gi;
// A number of up to 5 digits, or up to 8 letters and digits with at least one letter: a 6-digit one-time code is not kept.
const READABLE_CODE = /^(?:[a-z][a-z0-9_]{0,63}|\d{1,5}|(?=[0-9a-z]*[a-z])[0-9a-z]{1,8})$/i;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// KAN-347: a path without a scheme in a breadcrumb message (`to /x?email=...`): a `/` at the start or after a space, quote or `(`, then
// its query or fragment up to the next space (a quote inside a query does not end it). The path stops at a quote or `(`, so each one
// starts at most one scan (linear on a long run of `(/`).
const PATH_WITH_DATA = /(^|[\s"'(])(\/[^\s?#"'<>(]*)[?#]\S*/g;

// Text is cut before any pattern runs: it bounds every pattern's worst case on long input (the re-review measured seconds on 100 KB
// for `a://` runs and nested `Key (((`), and a crash report needs no more than this.
const MAX_TEXT = 8192;

export function scrubText(text: string): string {
  return (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)} [truncated]` : text)
    .replace(DB_KEY_VALUES, 'Key ([redacted])')
    .replace(URL_WITH_DATA, '$1')
    .replace(NAMED_PASSWORD, '$1$2[redacted]')
    .replace(NAMED_SECRET, '$1$2[redacted]')
    .replace(NAMED_CODE, '$1[redacted]')
    .replace(QUOTED_CODE, (match, name: string, quote: string, value: string) => (READABLE_CODE.test(value) ? match : `${name}${quote}[redacted]${quote}`))
    .replace(JWT, '[jwt]')
    .replace(SUPABASE_KEY, '[key]')
    .replace(EMAIL, '[email]')
    .replace(ENCODED_EMAIL, '[email]');
}

// Origin and path only; query and fragment can hold item names and filters. Item ids become :id.
export function scrubUrl(url: string | undefined): string | undefined {
  if (url === undefined) return undefined;
  return url.split(/[?#]/)[0].replace(UUID, ':id');
}

// Only these breadcrumb categories are kept: console, HTTP, touch and other UI breadcrumbs can carry
// item names, typed text or request details.
const KEPT_BREADCRUMBS = new Set(['navigation', 'app.lifecycle', 'device.orientation', 'sentry.event']);

export function scrubBreadcrumb<T extends Dict>(breadcrumb: T): T | null {
  const category = typeof breadcrumb.category === 'string' ? breadcrumb.category : '';
  if (!KEPT_BREADCRUMBS.has(category)) return null;
  const out: Dict = { ...breadcrumb };
  // KAN-347: a path in the message loses its query and fragment, as data.from and data.to do.
  if (typeof out.message === 'string') out.message = scrubText(out.message).replace(PATH_WITH_DATA, '$1$2').replace(UUID, ':id');
  if (out.data && typeof out.data === 'object') {
    const data = out.data as Dict;
    const kept: Dict = {};
    for (const key of ['from', 'to']) {
      if (typeof data[key] === 'string') kept[key] = scrubUrl(data[key] as string);
    }
    out.data = kept;
  }
  return out as T;
}

// The texts of an object-shaped message or a logentry are scrubbed; params are dropped whole, because their values can be
// objects (KAN-290, owner decision 2026-12-13: over-redaction is the safe side). Other keys are kept; the input is not changed.
function scrubMessageObject(value: Dict): Dict {
  const out: Dict = { ...value };
  for (const key of ['message', 'formatted']) {
    if (typeof out[key] === 'string') out[key] = scrubText(out[key] as string);
  }
  delete out.params;
  return out;
}

const KEPT_CONTEXTS = ['app', 'device', 'os', 'runtime'];

export function scrubEvent<T extends Dict>(event: T): T {
  const out: Dict = { ...event };
  delete out.user;
  delete out.extra;
  delete out.server_name;
  if (out.request && typeof out.request === 'object') {
    const url = scrubUrl((out.request as Dict).url as string | undefined);
    out.request = url === undefined ? {} : { url };
  }
  if (typeof out.message === 'string') out.message = scrubText(out.message);
  else if (out.message && typeof out.message === 'object') out.message = scrubMessageObject(out.message as Dict);
  if (out.logentry && typeof out.logentry === 'object') out.logentry = scrubMessageObject(out.logentry as Dict);
  const exception = out.exception as { values?: Dict[] } | undefined;
  if (exception?.values) {
    out.exception = {
      ...exception,
      // A parameterize message is a String object holding the interpolated text (KAN-290 final review): scrub it, as a primitive.
      values: exception.values.map(value => (typeof value.value === 'string' || value.value instanceof String ? { ...value, value: scrubText(String(value.value)) } : value)),
    };
  }
  if (out.contexts && typeof out.contexts === 'object') {
    const contexts = out.contexts as Dict;
    out.contexts = Object.fromEntries(KEPT_CONTEXTS.filter(key => key in contexts).map(key => [key, contexts[key]]));
  }
  if (Array.isArray(out.breadcrumbs)) {
    out.breadcrumbs = (out.breadcrumbs as Dict[]).map(b => scrubBreadcrumb(b)).filter(b => b !== null);
  }
  return out as T;
}
