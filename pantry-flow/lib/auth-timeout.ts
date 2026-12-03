// React Native's Android HTTP client has no timeouts (OkHttpClientProvider: 0), so a request
// whose connection opens but never answers never ends.
// - Requests the user starts from a form (sign-in, sign-up, resending the confirmation email)
//   end after AUTH_FORM_TIMEOUT_MS, so the screen can show the connection message (KAN-122).
// - Data requests (PostgREST, /rest/v1/) end after DATA_REQUEST_TIMEOUT_MS (KAN-127). An ended
//   read shows the screen's load error; an ended write has an unknown outcome, because the
//   server may have committed it, and the caller re-reads instead of assuming it failed.
// The wait for the session that precedes a data request (a token refresh at cold start or on
// resume) happens before any fetch, so the request timeout cannot see it: boundedWait ends the
// WAIT after DATA_REQUEST_TIMEOUT_MS (KAN-137) without aborting the refresh request itself.
// - The recovery password update (PUT /auth/v1/user) ends after DATA_REQUEST_TIMEOUT_MS, the deadline of lib/password-recovery.ts.
// Token refresh, the confirmation-link (PKCE) exchange and sign-out are excluded on purpose:
// aborting a refresh the server already rotated would replay the old refresh token and can
// revoke the session.
export const AUTH_FORM_TIMEOUT_MS = 15000;
export const DATA_REQUEST_TIMEOUT_MS = 20000;
export const SESSION_WAIT_TIMEOUT = 'PF_SESSION_WAIT_TIMEOUT';

const FORM_REQUESTS = [/\/auth\/v1\/token\?(.*&)?grant_type=password(&|$)/, /\/auth\/v1\/signup(\?|$)/, /\/auth\/v1\/resend(\?|$)/, /\/auth\/v1\/recover(\?|$)/];
const DATA_REQUESTS = /\/rest\/v1\//;
// The password update (PUT /auth/v1/user) is ended at the same deadline as the recovery screen's own wait. A request that only
// stopped being awaited would still be answered later, and auth-js saves the session from that answer: the recovery session that
// FinalSignOut had already removed would come back. An aborted request is never saved (final review finding A).
const USER_UPDATE = /\/auth\/v1\/user(\?|$)/;

function requestUrl(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function timeoutFor(url: string, method: string, formMs: number, dataMs: number, updateMs: number): number | null {
  if (method === 'PUT' && USER_UPDATE.test(url)) return updateMs;
  if (FORM_REQUESTS.some(pattern => pattern.test(url))) return formMs;
  if (DATA_REQUESTS.test(url)) return dataMs;
  return null;
}

export function withRequestTimeouts(
  fetcher: typeof fetch,
  { formMs = AUTH_FORM_TIMEOUT_MS, dataMs = DATA_REQUEST_TIMEOUT_MS, updateMs = DATA_REQUEST_TIMEOUT_MS }: { formMs?: number; dataMs?: number; updateMs?: number } = {},
): typeof fetch {
  return async (input, init) => {
    const ms = timeoutFor(requestUrl(input), (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase(), formMs, dataMs, updateMs);
    if (init?.signal || ms === null) return fetcher(input, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      return await fetcher(input, { ...init, signal: controller.signal });
    } catch (error) {
      // expo/fetch, the phone's global fetch since Expo 58, rejects an aborted request with a plain
      // FetchError. postgrest-js retries a GET on any rejection except an AbortError, so each of four
      // attempts waited the full timeout: about 90 s instead of 20 (phone check 2026-11-28). A request
      // this timeout ended therefore rejects as the AbortError it is; other failures pass unchanged.
      if (controller.signal.aborted) throw Object.assign(new Error('The request timed out.', { cause: error }), { name: 'AbortError' });
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };
}

// Ends a wait that never answers: rejects as an AbortError after `ms`. The work is not cancelled,
// so a late answer is dropped here and callers' own stale-result checks stay in charge. A timer
// left running after an answer would keep a test or the app's event loop busy, so it is cleared.
export function boundedWait<T>(work: PromiseLike<T>, ms: number = DATA_REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('The wait timed out.'), { name: 'AbortError' })), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

// The wait for the session that every data request makes first, bounded on its own: the request
// that follows keeps its own timeout (and a paginated read keeps one per page), and nothing after
// a timed-out wait is started. An error answer is not a hang; the read then fails on its own.
export async function awaitSession(client: { auth: { getSession(): PromiseLike<unknown> } }, ms: number = DATA_REQUEST_TIMEOUT_MS): Promise<void> {
  await boundedWait(client.auth.getSession(), ms);
}

// The same wait before a write (KAN-161). A write that waited forever left its screen on its busy
// state. The write has not started when the wait ends, so this is a confirmed "not sent" failure:
// it is coded, which keeps it out of isUncodedFailure (no unconfirmed message, no forced re-read),
// and the screen's own error text for a failed write applies. Other rejections pass unchanged.
export async function awaitSessionBeforeWrite(client: { auth: { getSession(): PromiseLike<unknown> } }, ms: number = DATA_REQUEST_TIMEOUT_MS): Promise<void> {
  try {
    await awaitSession(client, ms);
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw Object.assign(new Error('The session wait timed out before the write.'), { code: SESSION_WAIT_TIMEOUT });
    }
    throw error;
  }
}

export function isSessionWaitTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && (error as { code: unknown }).code === SESSION_WAIT_TIMEOUT;
}
