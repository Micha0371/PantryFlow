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
//   It is sent only inside the send window (openUserUpdateWindow / closeUserUpdateWindow, KAN-197); outside it the PUT is refused before fetch.
// Token refresh, the confirmation-link (PKCE) exchange and sign-out get no request timeout here on purpose:
// aborting a refresh the server already rotated would replay the old refresh token and can
// revoke the session. The WAIT for a session read or refresh is bounded in lib/auth-session.ts
// (SESSION_STALL_MS = DATA_REQUEST_TIMEOUT_MS, KAN-197); the request itself is never aborted.
export const AUTH_FORM_TIMEOUT_MS = 15000;
export const DATA_REQUEST_TIMEOUT_MS = 20000;
export const SESSION_WAIT_TIMEOUT = 'PF_SESSION_WAIT_TIMEOUT';

const FORM_REQUESTS = [/\/auth\/v1\/token\?(.*&)?grant_type=password(&|$)/, /\/auth\/v1\/signup(\?|$)/, /\/auth\/v1\/resend(\?|$)/, /\/auth\/v1\/recover(\?|$)/];
const DATA_REQUESTS = /\/rest\/v1\//;
// The password update (PUT /auth/v1/user) is ended at the same deadline as the recovery screen's own wait, and its body is read under that
// deadline too. A request that only stopped being awaited would still be answered later, and auth-js saves the session from that answer:
// the recovery session that FinalSignOut had already removed would come back. An aborted request is not saved (final review finding A).
// Guaranteed: an answer, headers or body, arriving after this deadline or after the screen's wait ended (abortPendingUserUpdates) is
// dropped, and a request the SDK had not sent yet when the wait ended (its session read stalled) is never sent: the wrapper refuses a
// PUT outside the send window. Not covered: the server's late commit of a request that was sent.
const USER_UPDATE = /\/auth\/v1\/user(\?|$)/;

// Password updates (PUT /auth/v1/user) that are on the wire. The recovery screen's wait can end before a request's own deadline when the
// SDK sent it late (its session read came first), so the screen ends the pending request itself: abortPendingUserUpdates().
const pendingUserUpdates = new Set<AbortController>();
export function abortPendingUserUpdates(): void {
  for (const controller of pendingUserUpdates) controller.abort();
}

// The send window: a PUT /auth/v1/user is sent only between openUserUpdateWindow() and closeUserUpdateWindow(). The recovery screen opens it
// before updateUser and closes it when its wait ends, so an update the SDK reaches after that (its session read was held) is refused here,
// before fetch, and auth-js saves nothing. One flag is enough: updateUser runs under the auth lock, one at a time.
let userUpdateWindowOpen = false;
export function openUserUpdateWindow(): void {
  userUpdateWindowOpen = true;
}
// Closes, then ends the requests still on the wire, in one synchronous block.
export function closeUserUpdateWindow(): void {
  userUpdateWindowOpen = false;
  abortPendingUserUpdates();
}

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
    const url = requestUrl(input);
    const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
    const isUserUpdate = method === 'PUT' && USER_UPDATE.test(url);
    // Refused before the caller-signal early return, so no caller can bypass the window.
    if (isUserUpdate && !userUpdateWindowOpen) throw Object.assign(new Error('The password update window is closed.'), { name: 'AbortError' });
    const ms = timeoutFor(url, method, formMs, dataMs, updateMs);
    if (init?.signal || ms === null) return fetcher(input, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    if (isUserUpdate) pendingUserUpdates.add(controller);
    try {
      const response = await fetcher(input, { ...init, signal: controller.signal });
      if (!isUserUpdate) return response;
      // expo/fetch streams the body: the headers can arrive in time and the body after the deadline. The abort stays armed until the
      // body is read, and the read also races the abort signal, so a stream that ignores the signal loses too.
      const onAbort = new Promise<never>((_, reject) => {
        const fail = () => reject(new Error('The request body timed out.'));
        if (controller.signal.aborted) fail(); else controller.signal.addEventListener('abort', fail, { once: true });
      });
      onAbort.catch(() => {});
      try {
        const buffered = await Promise.race([response.arrayBuffer(), onAbort]);
        const bodiless = buffered.byteLength === 0;
        return new Response(bodiless ? null : buffered, { status: response.status, statusText: response.statusText, headers: response.headers });
      } catch (bodyError) {
        void Promise.resolve(response.body?.cancel()).catch(() => {});
        throw bodyError;
      }
    } catch (error) {
      // expo/fetch, the phone's global fetch since Expo 58, rejects an aborted request with a plain
      // FetchError. postgrest-js retries a GET on any rejection except an AbortError, so each of four
      // attempts waited the full timeout: about 90 s instead of 20 (phone check 2026-11-28). A request
      // this timeout ended therefore rejects as the AbortError it is; other failures pass unchanged.
      if (controller.signal.aborted) throw Object.assign(new Error('The request timed out.', { cause: error }), { name: 'AbortError' });
      throw error;
    } finally {
      clearTimeout(timer);
      pendingUserUpdates.delete(controller);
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
