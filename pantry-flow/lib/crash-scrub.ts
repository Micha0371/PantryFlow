// KAN-104: what may leave the phone in a crash or error report. Owner decisions 2026-11-29: errors only,
// no pantry or shopping contents, e-mail addresses, names, tokens, keys or URLs with data. Server-side
// scrubbing and "do not store IP addresses" are also on in the Sentry project; this is the client side.
// Native (Java/Kotlin/NDK) crash reports are built by the native SDK and do not pass through beforeSend;
// their payload is inspected separately (KAN-104 verification).

type Dict = Record<string, unknown>;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const SUPABASE_KEY = /\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+/g;
// Postgres quotes the offending values in constraint errors: Key (columns)=(values).
const DB_KEY_VALUES = /Key \([^)]*(?:\([^)]*\))*[^)]*\)=\([^)]*\)/g;
// A URL in free text keeps scheme, host and path only: a password-recovery link carries its one-time code in the query, a callback
// its tokens in the fragment (final review C5).
const URL_WITH_DATA = /\b([a-z][a-z0-9+.-]*:\/\/[^\s?#"'<>]*)[?#][^\s"'<>]*/gi;
// A secret named in text, as `password=...`, `"password":"..."`, `access_token=...` or `code=...`. The name is kept, the value is not.
// A password value runs to the end of its field, spaces included (a passphrase), and prefixed names such as `current_password` count
// too (red-team RT-4).
const NAMED_PASSWORD = /\b([a-z_]*pass(?:word|phrase))(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\r\n,&;}"']+)/gi;
const NAMED_SECRET = /\b([a-z_]*(?:access_token|refresh_token|token_hash|token|secret))(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,&;}"']+)/gi;
const NAMED_CODE = /\b(code=)[^\s&;,}"']+/gi;
// `"code":"..."` or `{ code: '...' }` (RT-4): a PKCE auth code is a UUID. An error code (a snake_case word or a short number) is kept,
// because it is what a report is for; any other value is not. `error_code` is not matched (no word boundary before `code`).
const QUOTED_CODE = /(\bcode["']?\s*:\s*)(["'])([^"']*)\2/gi;
const READABLE_CODE = /^(?:[a-z][a-z0-9_]{0,63}|\d{1,5})$/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function scrubText(text: string): string {
  return text
    .replace(DB_KEY_VALUES, 'Key ([redacted])')
    .replace(URL_WITH_DATA, '$1')
    .replace(NAMED_PASSWORD, '$1$2[redacted]')
    .replace(NAMED_SECRET, '$1$2[redacted]')
    .replace(NAMED_CODE, '$1[redacted]')
    .replace(QUOTED_CODE, (match, name: string, quote: string, value: string) => (READABLE_CODE.test(value) ? match : `${name}${quote}[redacted]${quote}`))
    .replace(JWT, '[jwt]')
    .replace(SUPABASE_KEY, '[key]')
    .replace(EMAIL, '[email]');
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
  if (typeof out.message === 'string') out.message = scrubText(out.message).replace(UUID, ':id');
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
  else if (out.message && typeof out.message === 'object') {
    const message = { ...(out.message as Dict) };
    for (const key of ['message', 'formatted']) {
      if (typeof message[key] === 'string') message[key] = scrubText(message[key] as string);
    }
    out.message = message;
  }
  const exception = out.exception as { values?: Dict[] } | undefined;
  if (exception?.values) {
    out.exception = {
      ...exception,
      values: exception.values.map(value => (typeof value.value === 'string' ? { ...value, value: scrubText(value.value) } : value)),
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
