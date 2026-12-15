// Temporary account-deletion credentials live ONLY in this operation's closure. No SDK, storage,
// shared auth lock, diagnostics or main-session publication. Inject the raw Auth transport.
export type DeletionSessionResult =
  | { kind: 'ready'; accessToken: string }
  // reason is set only when Auth definitively refused the password itself (400 invalid_credentials).
  | { kind: 'rejected'; reason?: 'invalid_credentials' }
  | { kind: 'cleanup_pending' }
  | { kind: 'proven' }
  | { kind: 'deleted' };
export type DeletionSessionOptions = {
  baseUrl: string;
  anonKey: string;
  userId: string;
  fetch: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  // Decode only; this does NOT establish server-side deletion authority. Auth verifies fresh
  // identity via /user below; the deletion endpoint must independently verify every JWT claim.
  decodeClaims: (token: string) => { sub?: unknown; session_id?: unknown; exp?: unknown };
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
};
type Credentials = { access: string; refresh: string; user: string; session: string; exp: number; refreshSpent: boolean };
type Raw = { status: number; body: Record<string, unknown> };
const PENDING = { kind: 'cleanup_pending' } as const;
const PROVEN = { kind: 'proven' } as const;
const DELETED = { kind: 'deleted' } as const;
const REJECTED = { kind: 'rejected' } as const;
const WRONG_PASSWORD = { kind: 'rejected', reason: 'invalid_credentials' } as const;
const uuid = (value: unknown): value is string => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  && value !== '00000000-0000-0000-0000-000000000000';
const record = (value: unknown): Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : {};

export function createDeletionSession(options: DeletionSessionOptions) {
  // Snapshot caller-owned configuration once; later mutation cannot retarget this operation.
  const { userId, anonKey, fetch: transport, decodeClaims } = options;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? 20000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || !uuid(userId)) throw new Error('Invalid deletion-session configuration');
  const base = options.baseUrl.replace(/\/$/, '');
  const later = options.setTimer ?? setTimeout;
  const cancel = options.clearTimer ?? clearTimeout;
  let credentials: Credentials | null = null;

  let refresh: Promise<void> | null = null;
  let cleanup: Promise<DeletionSessionResult> | null = null;
  let attempted = false;
  let uiActive = true;
  let identityChecked = false;
  let cleanupWanted = false;
  let terminal: 'proven' | null = null;
  let targetDeleted = false;
  // Only an unresolved password grant can still introduce unknown foreign credentials.
  // A stalled /user lookup cannot acquire new credentials and must not hold terminal cleanup.
  let grantUnresolved = false;

  function result(): DeletionSessionResult {
    if (targetDeleted) return credentials || grantUnresolved ? PENDING : DELETED;
    return terminal === 'proven' ? PROVEN : PENDING;
  }
  function complete() { return terminal === 'proven' || (targetDeleted && !credentials && !grantUnresolved); }
  async function bounded<T>(work: Promise<T>, fallback: T, onTimeout?: () => void): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([work, new Promise<T>(resolve => {
        timer = later(() => {
          onTimeout?.();
          resolve(fallback);
        }, timeoutMs);
      })]);
    } finally { if (timer !== undefined) cancel(timer); }
  }
  async function raw(path: string, method: 'GET' | 'POST', access?: string, payload?: object, signal?: AbortSignal): Promise<Raw> {
    const response = await transport(`${base}/auth/v1/${path}`, {
      method,
      ...(signal ? { signal } : {}),
      headers: { apikey: anonKey, ...(access ? { Authorization: `Bearer ${access}` } : {}),
        ...(payload ? { 'Content-Type': 'application/json' } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      // In particular, do NOT abort a possibly rotated refresh or replay its old token.
    });
    if (response.status === 204) return { status: 204, body: {} };
    return { status: response.status, body: record(await response.json()) };
  }
  function readCredentials(body: Record<string, unknown>): Credentials | null {
    try {
      if (typeof body.access_token !== 'string' || !body.access_token || typeof body.refresh_token !== 'string' || !body.refresh_token) return null;
      const claims = decodeClaims(body.access_token);
      if (!uuid(claims.sub) || !uuid(claims.session_id) || typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)) return null;
      if (record(body.user).id !== claims.sub) return null;
      return { access: body.access_token, refresh: body.refresh_token, user: claims.sub,
        session: claims.session_id, exp: claims.exp, refreshSpent: false };
    } catch { return null; }
  }
  function prove() {
    terminal = 'proven';
    credentials = null;
    uiActive = false;
  }
  function scheduleCleanup() {
    // Always consume errors; late provider answers never publish to the UI/main client.
    if (!complete() && cleanupWanted) void revoke().catch(() => undefined);
  }
  function startRefresh(owned: Credentials): Promise<void> {
    if (refresh) return refresh;
    if (owned.refreshSpent || complete() || credentials !== owned) return Promise.resolve();
    owned.refreshSpent = true; // An ambiguous answer must never replay a potentially rotated token.
    const work = (async () => {
      try {
        const answer = await raw('token?grant_type=refresh_token', 'POST', undefined, { refresh_token: owned.refresh });
        if (complete() || credentials !== owned) return;
        const code = answer.body.error_code ?? answer.body.code;
        if (answer.status === 400 && code === 'refresh_token_not_found') {
          prove();
          return;
        }
        if (answer.status !== 200) return;
        const next = readCredentials(answer.body);
        if (!next || next.user !== owned.user || next.session !== owned.session) return;
        credentials = next;
      } catch { /* No diagnostic may contain provider bodies or credentials. Custody remains pending. */ }
    })();
    refresh = work;
    void work.then(() => {
      if (refresh === work) refresh = null;
      // If no underlying cleanup driver remains, finish only cleanup work; never publish credentials.
      if (!cleanup) scheduleCleanup();
    });
    return work;
  }
  async function logout(owned: Credentials): Promise<'proven' | 'expired' | 'pending'> {
    // Local logout is idempotent and can be aborted/retried. Its body has its own bound,
    // unlike a rotating refresh, which must retain its single unabortable driver.
    const controller = new AbortController();
    const work = (async (): Promise<'proven' | 'expired' | 'pending'> => {
      try {
        const answer = await raw('logout?scope=local', 'POST', owned.access, undefined, controller.signal);
        if (complete() || credentials !== owned) return 'pending';
        const code = answer.body.error_code ?? answer.body.code;
        if (answer.status === 204 || (answer.status === 403 && code === 'session_not_found')) {
          prove();
          return 'proven';
        }
        if (answer.status === 403 && code === 'bad_jwt' && owned.exp * 1000 <= now()) return 'expired';
      } catch { /* No response/body content is diagnostic output. */ }
      return 'pending';
    })();
    // An ignored abort may still return valid evidence later, but cannot hold a retry hostage.
    return bounded(work, 'pending', () => controller.abort());
  }
  async function revokeWork(): Promise<DeletionSessionResult> {
    if (complete()) return result();
    if (!credentials) return PENDING; // Sign-in may still have created a server session; retain its continuation.
    let refreshed = false;
    if (refresh || credentials.exp * 1000 - now() < 60000) {
      const owned = credentials;
      if (refresh || !owned.refreshSpent) {
        await (refresh ?? startRefresh(owned));
        refreshed = true;
      }
      if (complete()) return result();
      // Failed/ambiguous refresh: never use a spent token for another refresh. An unexpired
      // access token can still prove a raw local logout, otherwise leave explicit pending.
      if (credentials === owned && owned.exp * 1000 <= now()) return PENDING;
    }
    const owned = credentials;
    if (!owned || complete()) return result();
    const outcome = await logout(owned);
    if (complete()) return result();
    if (outcome === 'expired' && !refreshed && !owned.refreshSpent && credentials === owned) {
      await startRefresh(owned);
      if (complete()) return result();
      if (credentials && credentials !== owned) await logout(credentials);
    }
    return result();
  }
  function revoke(): Promise<DeletionSessionResult> {
    uiActive = false;
    cleanupWanted = true;
    if (complete()) return Promise.resolve(result());
    if (!cleanup) {
      // Track the underlying driver, not a caller's deadline. A stalled rotating refresh
      // therefore has exactly one continuation even after many bounded callers time out.
      const work = revokeWork();
      cleanup = work;
      void work.then(() => { if (cleanup === work) cleanup = null; });
    }
    return bounded(cleanup, PENDING).then(value => targetDeleted || complete() ? result() : value);
  }
  async function freshSignIn(email: string, password: string): Promise<DeletionSessionResult> {
    if (attempted || !uiActive || targetDeleted || terminal) return REJECTED;
    attempted = true;
    grantUnresolved = true;
    const work = (async (): Promise<DeletionSessionResult> => {
      try {
        const answer = await raw('token?grant_type=password', 'POST', undefined, { email, password });
        if (answer.status !== 200) {
          if (answer.status >= 400 && answer.status < 500) {
            // A definitive Auth refusal created no temporary session. Preserve rejection
            // feedback while allowing the lifecycle to finish without a phantom cleanup.
            grantUnresolved = false;
            prove();
            const refusal = answer.body.error_code ?? answer.body.code;
            return answer.status === 400 && refusal === 'invalid_credentials' ? WRONG_PASSWORD : REJECTED;
          }
          // Server/proxy failure can hide a created session; never call that a definite refusal.
          uiActive = false;
          cleanupWanted = true;
          return PENDING;
        }
        const owned = readCredentials(answer.body);
        if (!owned) {
          cleanupWanted = true;
          uiActive = false;
          return PENDING;
        }
        grantUnresolved = false;
        // Deleting U proves only U's sessions absent. A late V session still needs local logout.
        if (targetDeleted && owned.user === userId) return result();
        credentials = owned; // Cleanup custody begins BEFORE the current-user lookup.
        if (!uiActive || cleanupWanted) {
          scheduleCleanup();
          return PENDING;
        }
        const current = await raw('user', 'GET', owned.access);
        if (complete()) return result();
        if (current.status !== 200 || current.body.id !== owned.user || owned.user !== userId || owned.exp * 1000 <= now()) {
          uiActive = false;
          cleanupWanted = true;
          scheduleCleanup();
          return REJECTED;
        }
        if (!uiActive || cleanupWanted) {
          scheduleCleanup();
          return PENDING;
        }
        identityChecked = true;
        return { kind: 'ready', accessToken: owned.access };
      } catch {
        uiActive = false;
        cleanupWanted = true;
        scheduleCleanup();
        return PENDING;
      }
    })();

    const answer = await bounded(work, PENDING);
    if (answer.kind === 'cleanup_pending') {
      uiActive = false;
      cleanupWanted = true;
      scheduleCleanup();
    }
    return targetDeleted ? result() : answer.kind === 'rejected' ? answer : complete() ? result() : answer;
  }
  return {
    freshSignIn,
    revoke,
    // Cancelling/unmounting affects dispatch/UI authority, NEVER token cleanup custody.
    invalidateUI() {
      uiActive = false;
      cleanupWanted = true;
      scheduleCleanup();
    },
    // Only the lifecycle's authoritative account-deleted proof may call this, never a timeout.
    accountDeleted() {
      targetDeleted = true;
      uiActive = false;
      cleanupWanted = true;
      if (credentials?.user === userId) credentials = null;
      // Foreign credentials, including a late password response, remain cleanup-only custody.
      scheduleCleanup();
    },
    state(): 'idle' | 'ready' | 'cleanup_pending' | 'proven' | 'deleted' {
      if (targetDeleted) return result().kind as 'deleted' | 'cleanup_pending';
      if (terminal) return terminal;
      if (identityChecked && credentials && uiActive && !cleanupWanted) return 'ready';
      return attempted || cleanupWanted ? 'cleanup_pending' : 'idle';
    },
  };
}
