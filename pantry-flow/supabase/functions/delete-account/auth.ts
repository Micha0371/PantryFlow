// Token checks for the delete-account function (spec section 3, checks 1-5). Pure: the
// signature verifier and the Auth lookup are injected, so Node tests run this unchanged.
export type Claims = Record<string, unknown>;
// 'user_not_found' is kept apart from other failures only for /status (spec 5.1: it means deleted).
export type GetUserResult = { id: string } | 'user_not_found' | null;
export type AuthDeps = {
  issuer: string;
  verifyToken(token: string): Promise<Claims | null>;
  getUser(token: string): Promise<GetUserResult>;
  now(): number;
};
export type AuthResult =
  | { kind: 'ok'; userId: string; token: string }
  | { kind: 'gone'; userId: string }
  | { kind: 'denied'; status: 401; code: 'unauthenticated' | 'not_fresh' };
export type AuthLevel = 'session' | 'fresh';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NIL = '00000000-0000-0000-0000-000000000000';
const TOLERANCE_S = 60;
const FRESH_WINDOW_S = 300;
// Exactly one space and one compact JWT: anything looser is refused before any lookup.
const BEARER = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/;

const denied = (code: 'unauthenticated' | 'not_fresh'): AuthResult => ({ kind: 'denied', status: 401, code });
const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function bearerToken(header: string | null): string | null {
  const match = header === null ? null : BEARER.exec(header);
  return match ? match[1] : null;
}

// Check 1 (claims part): returns the verified subject, or null.
export function subjectOf(claims: Claims, issuer: string, nowMs: number): string | null {
  const now = nowMs / 1000;
  const { iss, aud, role, exp, is_anonymous, sub, session_id } = claims;
  if (issuer === '' || iss !== issuer || role !== 'authenticated') return null;
  if (!(aud === 'authenticated' || (Array.isArray(aud) && aud.length === 1 && aud[0] === 'authenticated'))) return null;
  if (typeof exp !== 'number' || !Number.isFinite(exp) || exp <= now - TOLERANCE_S) return null;
  if (is_anonymous !== false) return null;
  if (!isUuid(sub) || sub.toLowerCase() === NIL) return null;
  if (!isUuid(session_id) || session_id.toLowerCase() === NIL) return null;
  return sub.toLowerCase();
}

// Check 5: a password entry whose Auth-written timestamp is within [now - 300, now + 60].
export function hasFreshPassword(claims: Claims, nowMs: number): boolean {
  const now = nowMs / 1000;
  const amr = claims.amr;
  if (!Array.isArray(amr)) return false;
  return amr.some((entry) => {
    if (entry === null || typeof entry !== 'object') return false;
    const { method, timestamp } = entry as Record<string, unknown>;
    return method === 'password' && typeof timestamp === 'number' && Number.isFinite(timestamp)
      && timestamp >= now - FRESH_WINDOW_S && timestamp <= now + TOLERANCE_S;
  });
}

export async function authenticate(
  header: string | null, level: AuthLevel, deps: AuthDeps, options: { allowGone?: boolean } = {},
): Promise<AuthResult> {
  const token = bearerToken(header);
  if (token === null) return denied('unauthenticated');
  let claims: Claims | null;
  try { claims = await deps.verifyToken(token); } catch { claims = null; }
  if (claims === null || typeof claims !== 'object') return denied('unauthenticated');
  const sub = subjectOf(claims, deps.issuer, deps.now());
  if (sub === null) return denied('unauthenticated');
  let user: GetUserResult;
  try { user = await deps.getUser(token); } catch { user = null; }
  // Any failure is unauthenticated (check 2); only /status may read user_not_found as deleted.
  if (user === 'user_not_found') return options.allowGone ? { kind: 'gone', userId: sub } : denied('unauthenticated');
  if (user === null || typeof user !== 'object' || typeof user.id !== 'string' || user.id.toLowerCase() !== sub) {
    return denied('unauthenticated');
  }
  if (level === 'fresh' && !hasFreshPassword(claims, deps.now())) return denied('not_fresh');
  return { kind: 'ok', userId: sub, token };
}
