// prototype, not a function of the app
// Round 4b (2026-12-04) throwaway Edge Function for feasibility checks FV-B4, FV-B6 and FV-B8 of the account-deletion
// specification v0.11.5. It runs only in a disposable local stack (project pf-fv4b-20261204) and is never deployed.
// It reads keys from the function environment but never returns or logs them, and never logs tokens or headers.
//
// Routes (query ?op=):
//   claims     verify the bearer token itself (JWKS via jose, and supabase.auth.getClaims) and return the claims
//   fresh      spec section 3 checks 1-5 on the real request (verify, getUser, identity, body rule, password timestamp)
//   matrix     run checkFresh on crafted claim sets (pure function, fixed "now")
//   signin     password sign-in sent from inside the function (FV-B6); optional forwarded-address headers
//   fence      service-role calls through PostgREST, each timed inside the invocation (FV-B8)
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'npm:jose@6.1.0';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL = '00000000-0000-0000-0000-000000000000';
const SKEW = 60; // seconds of clock tolerance (exp, and future password timestamps)
const WINDOW = 300; // freshness window in seconds

type Amr = { method?: unknown; timestamp?: unknown };
type GetUserResult = { user: { id: string } | null; error: { status?: number; code?: string } | null };
export type Fresh =
  | { ok: true }
  | { ok: false; status: 401; code: 'unauthenticated' | 'not_fresh'; check: number; reason: string };

// Spec v0.11.5 section 3, checks 1, 2, 3 and 5 (check 4, the body rule, is checkBody). Pure: no clock, no I/O.
// claims are the already signature-verified token claims. expectedIss is optional here because locally the function's
// SUPABASE_URL is the internal gateway address while the token's iss is the external URL (observation for the spec).
export function checkFresh(claims: Record<string, unknown>, getUserResult: GetUserResult, nowSeconds: number, expectedIss?: string): Fresh {
  const no = (code: 'unauthenticated' | 'not_fresh', check: number, reason: string): Fresh => ({ ok: false, status: 401, code, check, reason });
  // 1 authenticity (the signature was verified by the caller; here the expected claims)
  if (typeof claims.iss !== 'string' || claims.iss === '' || (expectedIss !== undefined && claims.iss !== expectedIss)) return no('unauthenticated', 1, 'iss');
  if (claims.aud !== 'authenticated') return no('unauthenticated', 1, 'aud');
  if (claims.role !== 'authenticated') return no('unauthenticated', 1, 'role');
  if (typeof claims.exp !== 'number' || !(claims.exp > nowSeconds - SKEW)) return no('unauthenticated', 1, 'exp');
  if (claims.is_anonymous !== false) return no('unauthenticated', 1, 'is_anonymous');
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) return no('unauthenticated', 1, 'sub');
  if (typeof claims.session_id !== 'string' || !UUID.test(claims.session_id) || claims.session_id === NIL) return no('unauthenticated', 1, 'session_id');
  // 2 current session and user (Auth looked both up; a failure is 403 user_not_found / session_not_found)
  if (getUserResult.error || !getUserResult.user) return no('unauthenticated', 2, 'getUser:' + (getUserResult.error?.code ?? 'no_user'));
  // 3 immutable identity
  if (getUserResult.user.id !== claims.sub) return no('unauthenticated', 3, 'sub_mismatch');
  // 5 password method, server-derived time, within the window; iat is never read
  const amr = Array.isArray(claims.amr) ? (claims.amr as Amr[]) : [];
  const ok = amr.some((e) => e && e.method === 'password' && typeof e.timestamp === 'number' && Number.isFinite(e.timestamp)
    && nowSeconds - WINDOW <= e.timestamp && e.timestamp <= nowSeconds + SKEW);
  if (!ok) return no('not_fresh', 5, 'password_timestamp');
  return { ok: true };
}

// Check 4: the body contains only { ticket: <uuid> }
export function checkBody(body: unknown): { ok: true } | { ok: false; status: 400; code: 'unexpected_field' | 'bad_ticket' } {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400, code: 'unexpected_field' };
  const keys = Object.keys(body as object);
  if (keys.some((k) => k !== 'ticket')) return { ok: false, status: 400, code: 'unexpected_field' };
  const t = (body as { ticket?: unknown }).ticket;
  if (typeof t !== 'string' || !UUID.test(t)) return { ok: false, status: 400, code: 'bad_ticket' };
  return { ok: true };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify({ probe: 'fv-probe', version: PROBE_VERSION, ...(body as object) }), { status, headers: { 'Content-Type': 'application/json' } });

const bearer = (req: Request) => (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
const jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
const view = (c: Record<string, unknown>) => ({ iss: c.iss, aud: c.aud, role: c.role, exp: c.exp, iat: c.iat, is_anonymous: c.is_anonymous, sub: c.sub, session_id: c.session_id, amr: c.amr });

async function verifyToken(token: string) {
  try {
    const { payload, protectedHeader } = await jwtVerify(token, jwks, { algorithms: ['ES256'], clockTolerance: SKEW });
    return { ok: true as const, claims: payload as Record<string, unknown>, alg: protectedHeader.alg };
  } catch (e) {
    return { ok: false as const, error: (e as Error).name + ': ' + (e as Error).message };
  }
}

// getUser through the SDK (what a real function would call) AND the raw Auth endpoint, to show how the SDK maps the errors.
// The raw result (status, error_code) feeds checkFresh; the SDK result is reported next to it.
async function getUserOf(token: string): Promise<GetUserResult & { sdk: unknown }> {
  const c = createClient(SUPABASE_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await c.auth.getUser(token);
  const sdk = { userId: data?.user?.id ?? null, error: error ? { name: error.name, status: (error as { status?: number }).status, code: (error as { code?: string }).code, message: error.message } : null };
  const raw = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON, Authorization: 'Bearer ' + token } });
  const rj = await raw.json().catch(() => ({}));
  if (raw.ok) return { user: { id: rj.id }, error: null, sdk };
  return { user: null, error: { status: raw.status, code: rj.error_code ?? rj.code }, sdk };
}

const PROBE_VERSION = 'v4';
Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const op = url.searchParams.get('op') ?? '';
  const t0 = performance.now();
  console.log('PROBE_INVOKED op=' + op); // marker line, counted (never read) to show the gateway refused other requests

  if (op === 'shape') { // what the gateway hands the function: only the shape of the Authorization header, never its value
    const a = req.headers.get('Authorization');
    return json(200, { authorization: a === null ? 'absent' : { scheme: a.split(' ')[0], parts: a.split(' ')[1]?.split('.').length ?? 0, prefix3: a.split(' ')[1]?.slice(0, 3), apikeyHeaderPresent: req.headers.get('apikey') !== null } });
  }

  if (op === 'claims') {
    const token = req.headers.get('x-probe-token') ?? bearer(req); // x-probe-token lets a test hand the function a token the gateway never saw
    const v = await verifyToken(token);
    const gc = await createClient(SUPABASE_URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } }).auth.getClaims(token);
    return json(200, {
      jose: v.ok ? { ok: true, alg: v.alg, claims: view(v.claims) } : { ok: false, error: v.error },
      getClaims: gc.data ? { ok: true, claims: view(gc.data.claims as Record<string, unknown>), headerAlg: gc.data.header?.alg } : { ok: false, error: gc.error?.message },
      supabaseUrlIsInternal: SUPABASE_URL,
    });
  }

  if (op === 'fresh') {
    const token = bearer(req);
    const v = await verifyToken(token);
    if (!v.ok) return json(401, { code: 'unauthenticated', check: 1, reason: 'signature:' + v.error });
    const gu = await getUserOf(token);
    const now = Math.floor(Date.now() / 1000);
    const f = checkFresh(v.claims, gu, now, url.searchParams.get('iss') ?? undefined);
    const claimView = view(v.claims);
    if (!f.ok) return json(401, { code: f.code, check: f.check, reason: f.reason, getUser: gu.error ?? 'ok', sdk: gu.sdk, now, claims: claimView });
    let body: unknown = null;
    try { body = await req.json(); } catch { body = null; }
    const b = checkBody(body);
    if (!b.ok) return json(400, { code: b.code, now });
    return json(200, { code: 'would_proceed', now, getUser: 'ok', claims: claimView });
  }

  if (op === 'matrix') {
    const now = 1_800_000_000;
    const U = '11111111-1111-4111-8111-111111111111', S = '22222222-2222-4222-8222-222222222222';
    const base = (over: Record<string, unknown> = {}) => ({ iss: 'https://x.test/auth/v1', aud: 'authenticated', role: 'authenticated', exp: now + 3600, iat: now - 10, is_anonymous: false, sub: U, session_id: S, amr: [{ method: 'password', timestamp: now - 10 }], ...over });
    const pw = (ts: unknown) => ({ amr: [{ method: 'password', timestamp: ts }] });
    const only = (m: string) => ({ amr: [{ method: m, timestamp: now - 5 }] });
    const okUser: GetUserResult = { user: { id: U }, error: null };
    const gone = (code: string): GetUserResult => ({ user: null, error: { status: 403, code } });
    type Row = [string, Record<string, unknown>, GetUserResult, string, string?];
    const rows: Row[] = [
      ['password ts now-299', base(pw(now - 299)), okUser, 'ok'],
      ['password ts now-300 (boundary, inclusive)', base(pw(now - 300)), okUser, 'ok'],
      ['password ts now-301', base(pw(now - 301)), okUser, 'not_fresh'],
      ['password ts now+59', base(pw(now + 59)), okUser, 'ok'],
      ['password ts now+60 (boundary, inclusive)', base(pw(now + 60)), okUser, 'ok'],
      ['password ts now+61', base(pw(now + 61)), okUser, 'not_fresh'],
      ['amr only recovery', base(only('recovery')), okUser, 'not_fresh'],
      ['amr only otp', base(only('otp')), okUser, 'not_fresh'],
      ['amr only magiclink', base(only('magiclink')), okUser, 'not_fresh'],
      ['amr only token_refresh', base(only('token_refresh')), okUser, 'not_fresh'],
      ['amr only email/signup', base(only('email/signup')), okUser, 'not_fresh'],
      ['amr empty', base({ amr: [] }), okUser, 'not_fresh'],
      ['amr missing', (() => { const c = base(); delete (c as Record<string, unknown>).amr; return c; })(), okUser, 'not_fresh'],
      ['amr password plus a fresh otp entry, password stale', base({ amr: [{ method: 'password', timestamp: now - 3600 }, { method: 'otp', timestamp: now - 1 }] }), okUser, 'not_fresh'],
      ['amr stale password plus fresh password entry (some)', base({ amr: [{ method: 'password', timestamp: now - 3600 }, { method: 'password', timestamp: now - 2 }] }), okUser, 'ok'],
      ['password ts as string', base(pw(String(now - 5))), okUser, 'not_fresh'],
      ['method casing "Password"', base({ amr: [{ method: 'Password', timestamp: now - 5 }] }), okUser, 'not_fresh'],
      ['iat fresh (now-5), password timestamp stale (now-3600)', base({ iat: now - 5, ...pw(now - 3600) }), okUser, 'not_fresh'],
      ['iat stale (now-7200), password timestamp fresh: iat ignored', base({ iat: now - 7200, ...pw(now - 5) }), okUser, 'ok'],
      ['is_anonymous true', base({ is_anonymous: true }), okUser, 'unauthenticated'],
      ['is_anonymous missing', (() => { const c = base(); delete (c as Record<string, unknown>).is_anonymous; return c; })(), okUser, 'unauthenticated'],
      ['sub differs from getUser id', base(), { user: { id: '33333333-3333-4333-8333-333333333333' }, error: null }, 'unauthenticated'],
      ['getUser 403 session_not_found', base(), gone('session_not_found'), 'unauthenticated'],
      ['getUser 403 user_not_found', base(), gone('user_not_found'), 'unauthenticated'],
      ['aud wrong', base({ aud: 'anon' }), okUser, 'unauthenticated'],
      ['role wrong (service_role)', base({ role: 'service_role' }), okUser, 'unauthenticated'],
      ['role anon', base({ role: 'anon' }), okUser, 'unauthenticated'],
      ['exp now+3600', base({ exp: now + 3600 }), okUser, 'ok'],
      ['exp now-59 (inside 60 s tolerance)', base({ exp: now - 59 }), okUser, 'ok'],
      ['exp now-61 (outside tolerance)', base({ exp: now - 61 }), okUser, 'unauthenticated'],
      ['sub not a UUID', base({ sub: 'not-a-uuid' }), { user: { id: 'not-a-uuid' }, error: null }, 'unauthenticated'],
      ['session_id nil UUID', base({ session_id: NIL }), okUser, 'unauthenticated'],
      ['session_id missing', (() => { const c = base(); delete (c as Record<string, unknown>).session_id; return c; })(), okUser, 'unauthenticated'],
      ['iss differs from expected', base({ iss: 'https://other.test/auth/v1' }), okUser, 'unauthenticated', 'https://x.test/auth/v1'],
    ];
    const results = rows.map(([name, claims, gu, expected, iss]) => {
      const r = checkFresh(claims, gu, now, iss);
      const got = r.ok ? 'ok' : r.code;
      return { name, expected, got, pass: got === expected, check: r.ok ? null : r.check, reason: r.ok ? null : r.reason };
    });
    // body rule (check 4)
    const T = '44444444-4444-4444-8444-444444444444';
    const bodies: [string, unknown, string][] = [
      ['{ticket}', { ticket: T }, 'ok'], ['{ticket, user_id}', { ticket: T, user_id: U }, 'unexpected_field'],
      ['{ticket, email}', { ticket: T, email: 'a@b.test' }, 'unexpected_field'], ['{user_id} only', { user_id: U }, 'unexpected_field'],
      ['{ticket, extra: null}', { ticket: T, extra: null }, 'unexpected_field'], ['{} (no ticket)', {}, 'bad_ticket'],
      ['array', [T], 'unexpected_field'], ['null', null, 'unexpected_field'], ['{ticket: 5}', { ticket: 5 }, 'bad_ticket'],
    ];
    const bodyResults = bodies.map(([name, b, expected]) => { const r = checkBody(b); const got = r.ok ? 'ok' : r.code; return { name, expected, got, pass: got === expected }; });
    return json(200, { now, results, bodyResults, allPass: results.every((r) => r.pass) && bodyResults.every((r) => r.pass) });
  }

  if (op === 'signin') {
    // sign-in from inside the function through the internal gateway; optional client-supplied forwarded-address headers
    const email = url.searchParams.get('email')!;
    const password = url.searchParams.get('password') ?? 'fv4b-Local-Pass-1234';
    const h: Record<string, string> = { apikey: ANON, 'Content-Type': 'application/json' };
    for (const [k, v] of url.searchParams) if (k.startsWith('h_')) h[k.slice(2)] = v; // e.g. h_X-Forwarded-For=203.0.113.7
    const n = Number(url.searchParams.get('n') ?? '1');
    const base = url.searchParams.get('base'); // FV-B6 supplementary: a second Auth instance addressed directly (probe only)
    const target = base ? `${base}/token?grant_type=password` : `${SUPABASE_URL}/auth/v1/token?grant_type=password`;
    const outs: unknown[] = [];
    for (let i = 0; i < n; i++) {
      const r = await fetch(target, { method: 'POST', headers: h, body: JSON.stringify({ email, password }) });
      const j = await r.json().catch(() => ({}));
      outs.push({ status: r.status, error_code: j.error_code ?? null, msg: j.msg ?? null, session: j.access_token ? 'issued' : 'none' });
    }
    return json(200, { sent: n, outs });
  }

  if (op === 'fence') {
    const user = url.searchParams.get('user')!;
    const seq = (url.searchParams.get('seq') ?? 'own,all,delete').split(',');
    const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const calls: unknown[] = [];
    const startedAt = new Date().toISOString();
    for (const s of seq) {
      const fn = s === 'own' ? 'pf_deletion_fence_own' : s === 'all' ? 'pf_deletion_fence' : 'pf_delete_own_account';
      const args = s === 'all' ? { p_user: user } : { p_user: user, p_request: crypto.randomUUID() };
      const c0 = performance.now();
      const { data, error, status } = await admin.rpc(fn, args);
      calls.push({ call: s, fn, ms: Math.round(performance.now() - c0), http: status, data: data ?? null,
        error: error ? { code: error.code, message: error.message, details: error.details, hint: error.hint } : null });
    }
    return json(200, { startedAt, endedAt: new Date().toISOString(), calls, totalMsInInvocation: Math.round(performance.now() - t0) });
  }

  return json(404, { code: 'unknown_op' });
});
