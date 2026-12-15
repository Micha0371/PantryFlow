// In-app account deletion: the app state machine of spec section 5.2 plus the OD-2 pre-dispatch marker.
// Pure logic: every native/network boundary is injected, so the module runs unchanged under test.
//
//   signed_in -> confirming -> fresh_auth -> dispatched -> rejected -> signed_in
//                                                       -> deleted -> cleaned_up
//                                                       -> unknown -> reconciling -> deleted | signed_in | unknown
//
// Rules this module keeps (and tests/account-deletion.test.cjs proves):
//  - The delete request is sent at most once per submit and never retried. Only a terminal reconciliation allows a new one.
//  - OD-2: a nonsecret marker is persisted BEFORE the request is sent; if it cannot be saved nothing is sent.
//  - Temporary credentials live in the deletion session's closure only; nothing here stores a token.
//  - Only the status request (200 deleted / 200 not_deleted) is terminal. Offline, 5xx, session_not_found and a plain
//    "the account still answers" are never terminal.
import { boundedWait } from './auth-timeout';
import type { DeletionSessionResult } from './deletion-session';

export const DELETION_MARKER_KEY = 'pf.deletion.unknown';

export type DeletionPhase =
  | 'signed_in' | 'confirming' | 'fresh_auth' | 'dispatched' | 'rejected' | 'unknown' | 'reconciling' | 'deleted' | 'cleaned_up';
// What the user is told after a rejection or a failed attempt; the screens map these to texts.
export type DeletionNotice =
  | { kind: 'rejected'; code: string }
  | { kind: 'not_deleted' }
  | { kind: 'sign_in_failed' }
  | { kind: 'password_rejected' }
  | { kind: 'ticket_failed'; code: string }
  | { kind: 'marker_failed' }
  | { kind: 'not_available'; reason: 'reconcile_first' | 'busy' };
export type DeletionMarker = { user_id: string; request: 'dispatching'; at: string };
export type DeletionGate = 'clear' | 'checking' | 'unknown' | 'reconciling' | 'deleted';
export type FunctionAnswer = { status: number; code: string | null; ticket: string | null };
export type DeletionStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
};
export type DeletionSessionPort = {
  freshSignIn(email: string, password: string): Promise<DeletionSessionResult>;
  revoke(): Promise<DeletionSessionResult>;
  accountDeleted(): void;
};
export type MainSession = { userId: string; accessToken: string };
export type AccountDeletionDeps = {
  storage: DeletionStorage;
  // The main session at call time; null when signed out.
  main(): MainSession | null;
  // One POST to the delete-account function. Rejects on a network failure or timeout.
  call(path: 'ticket' | 'request' | 'status', accessToken: string, body?: { ticket: string }): Promise<FunctionAnswer>;
  createSession(userId: string): DeletionSessionPort;
  // Removes the main client's local session (removeLocalSession); the service tolerates a rejection and does not wait past its bound.
  localSignOut(): Promise<void>;
  // Resets the providers' in-memory household lists and drops late responses (the scope guard).
  resetProviders(): void;
  now(): number;
  // False in a build without in-app deletion: no marker can exist that this build must honour, so none is read (a failed read would
  // otherwise lock a user who never asked for a deletion). Omitted means enabled.
  enabled?(): boolean;
  // Runs the cleanup (the local sign-out and the key removal) under the app's auth lock, up to the service wait: the removal's tail can
  // outlive the lock (removeLocalSession can run longer than boundedWait). Omitted means a pass-through. A wait that
  // ends without running the operation (a rejection) still clears, so the phase never stays at Deleted.
  lock?<T>(op: () => Promise<T>): Promise<T>;
};
export type DeletionSnapshot = { phase: DeletionPhase; notice: DeletionNotice | null; version: number };

const ELIGIBILITY = ['no_household', 'multiple_households', 'extra_members', 'membership_mismatch', 'foreign_attribution'];
// Keys that belong to PantryFlow and go with the account. The language preference ('user_language') stays.
const PANTRYFLOW_KEY = /^(pf\.|pending_language:|sb-)/;

export function parseMarker(raw: string | null): DeletionMarker | null | 'unreadable' {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (value && typeof value === 'object' && typeof value.user_id === 'string' && value.user_id
      && value.request === 'dispatching' && typeof value.at === 'string') {
      return { user_id: value.user_id, request: 'dispatching', at: value.at };
    }
  } catch { /* falls through */ }
  return 'unreadable';
}

type RequestVerdict = { kind: 'deleted' } | { kind: 'rejected'; code: string } | { kind: 'superseded' } | { kind: 'unknown' };
function judgeRequest(answer: FunctionAnswer): RequestVerdict {
  const { status, code } = answer;
  if ((status === 200 && code === 'deleted') || (status === 410 && code === 'already_deleted')) return { kind: 'deleted' };
  if (status === 401 && (code === 'reauthenticate' || code === 'not_fresh' || code === 'unauthenticated')) return { kind: 'rejected', code };
  if (status === 409 && code === 'in_progress') return { kind: 'rejected', code };
  if (status === 409 && code !== null && ELIGIBILITY.includes(code)) return { kind: 'rejected', code: 'ineligible' };
  if (status === 409 && code === 'superseded') return { kind: 'superseded' };
  if (status === 429 && code === 'rate_limited') return { kind: 'rejected', code };
  if (status === 500 && code === 'not_deleted') return { kind: 'rejected', code };
  if (status === 503 && (code === 'try_later' || code === 'maintenance')) return { kind: 'rejected', code };
  // 503 unknown, timeouts, unparsable or unexpected answers: the account may be gone. Reconcile, never read a failure.
  return { kind: 'unknown' };
}

export function createAccountDeletion(deps: AccountDeletionDeps) {
  let phase: DeletionPhase = 'signed_in';
  let notice: DeletionNotice | null = null;
  let version = 0;
  // The user whose marker was last read; the gate says 'checking' for anyone else until resume() has read it.
  let checkedUser: string | null = null;
  let marker: DeletionMarker | null | 'unreadable' = null;
  // The temporary session of the current attempt. Kept in memory while Unknown (spec 5.2).
  let session: DeletionSessionPort | null = null;
  let epoch = 0;
  let reconcileRun: Promise<'deleted' | 'not_deleted' | 'unknown'> | null = null;
  const listeners = new Set<() => void>();

  function set(next: DeletionPhase, nextNotice: DeletionNotice | null = null) {
    phase = next;
    notice = nextNotice;
    version++;
    for (const listener of [...listeners]) listener();
  }
  const markerBinds = (userId: string) => marker === 'unreadable' || (marker !== null && marker.user_id === userId);
  async function readMarker(): Promise<void> {
    try { marker = parseMarker(await deps.storage.getItem(DELETION_MARKER_KEY)); } catch { marker = 'unreadable'; }
  }
  async function clearMarker(): Promise<void> {
    marker = null;
    try { await deps.storage.removeItem(DELETION_MARKER_KEY); } catch { /* the next start reads it and reconciles again */ }
  }
  async function revokeQuietly(): Promise<void> {
    const old = session;
    session = null;
    try { await old?.revoke(); } catch { /* custody stays inside the session object */ }
  }
  // Deleted -> CleanedUp: nothing here may throw; the server already removed the account and its sessions.
  async function cleanUp(): Promise<void> {
    epoch++;
    set('deleted');
    // The local sign-out and the key removal run under the auth lock, so they cannot interleave with another auth operation.
    // `ran` guards the fallback: a lock that ran the operation and then rejected must not run it a second time.
    let ran = false;
    const clear = async (): Promise<void> => {
      ran = true;
      // Bounded: a removal that hangs (a stalled session read, the SDK's sign-out request) would leave Deleted behind for good.
      // Ending the wait loses nothing; the keys below are removed regardless.
      try { await boundedWait(deps.localSignOut()); } catch { /* tolerated: the sessions are already gone server-side */ }
      marker = null;
      try {
        for (const key of await deps.storage.getAllKeys()) {
          if (PANTRYFLOW_KEY.test(key)) { try { await deps.storage.removeItem(key); } catch { /* best effort */ } }
        }
      } catch { /* best effort */ }
      try { await deps.storage.removeItem(DELETION_MARKER_KEY); } catch { /* best effort */ }
    };
    // A lock wait that ended (rejected before running `clear`) must not leave the phase at Deleted: clear without the lock.
    try { await (deps.lock ? deps.lock(clear) : clear()); } catch { if (!ran) await clear(); }
    session = null;
    try { deps.resetProviders(); } catch { /* best effort */ }
    set('cleaned_up');
  }
  async function confirmDeleted(): Promise<void> {
    try { session?.accountDeleted(); } catch { /* cleanup custody is the session's own */ }
    await cleanUp();
  }

  // Reads the marker for the current main user and decides what the app must do. Called on start and after a sign-in.
  async function resume(): Promise<void> {
    const main = deps.main();
    if (!main) return;
    // A different account than the one this state belongs to (two-account switching) or a finished deletion: start clean.
    if ((checkedUser !== null && checkedUser !== main.userId && phase !== 'deleted') || phase === 'cleaned_up') {
      epoch++;
      reconcileRun = null;
      void revokeQuietly();
      set('signed_in');
    }
    if (deps.enabled && !deps.enabled()) marker = null;
    else await readMarker();
    checkedUser = main.userId;
    if (deps.main()?.userId !== main.userId) return;
    if (markerBinds(main.userId) && phase !== 'dispatched' && phase !== 'fresh_auth' && phase !== 'reconciling') {
      set('unknown');
      await reconcile();
    } else set(phase, notice); // publishes checkedUser
  }

  function reconcile(): Promise<'deleted' | 'not_deleted' | 'unknown'> {
    if (reconcileRun) return reconcileRun;
    const main = deps.main();
    if (!main || phase === 'dispatched' || phase === 'fresh_auth' || phase === 'deleted' || phase === 'cleaned_up') return Promise.resolve('unknown');
    const mine = epoch;
    const run = (async (): Promise<'deleted' | 'not_deleted' | 'unknown'> => {
      set('reconciling');
      let answer: FunctionAnswer | null = null;
      try { answer = await deps.call('status', main.accessToken); } catch { answer = null; }
      // Scope guard: another account signed in (or the account was cleaned up) while this was in flight.
      if (mine !== epoch) return 'unknown';
      if (deps.main()?.userId !== main.userId) {
        set('unknown');
        return 'unknown';
      }
      if (answer && answer.status === 200 && answer.code === 'deleted') {
        await confirmDeleted();
        return 'deleted';
      }
      if (answer && answer.status === 200 && answer.code === 'not_deleted') {
        await clearMarker();
        await revokeQuietly();
        set('signed_in', { kind: 'not_deleted' });
        return 'not_deleted';
      }
      // unknown, offline, session_not_found, anything else: stay Unknown. Never a plain "the account answers".
      set('unknown');
      return 'unknown';
    })();
    reconcileRun = run;
    void run.then(() => { if (reconcileRun === run) reconcileRun = null; }, () => { if (reconcileRun === run) reconcileRun = null; });
    return run;
  }

  async function submit(email: string, password: string): Promise<void> {
    const main = deps.main();
    if (phase !== 'confirming' || !main) return;
    const mine = epoch;
    const alive = () => mine === epoch && deps.main()?.userId === main.userId;
    // The session was lost or another account signed in mid-flight: never leave fresh_auth/dispatched behind. With a written marker the
    // outcome is Unknown (the next sign-in of this user reconciles); before it nothing was sent, so the state is clean.
    const abandon = (sent: boolean) => { if (mine === epoch) set(sent ? 'unknown' : 'signed_in'); };
    set('fresh_auth');
    // 1. Ticket first, with the main session.
    let ticket: FunctionAnswer;
    try { ticket = await deps.call('ticket', main.accessToken); } catch {
      if (alive()) set('confirming', { kind: 'ticket_failed', code: 'network' });
      else abandon(false);
      return;
    }
    if (!alive()) {
      abandon(false);
      return;
    }
    if (ticket.status === 410 && ticket.code === 'already_deleted') {
      await confirmDeleted();
      return;
    }
    if (ticket.status !== 200 || !ticket.ticket) {
      set('confirming', { kind: 'ticket_failed', code: ticket.code ?? 'unavailable' });
      return;
    }
    // 2. Fresh sign-in through the isolated session; the same-user assertion lives in createDeletionSession(userId).
    const attempt = deps.createSession(main.userId);
    session = attempt;
    let fresh: DeletionSessionResult;
    try { fresh = await attempt.freshSignIn(email, password); } catch { fresh = { kind: 'cleanup_pending' }; }
    if (!alive()) {
      void attempt.revoke().catch(() => undefined);
      abandon(false);
      return;
    }
    if (fresh.kind !== 'ready') {
      await revokeQuietly();
      set('confirming', fresh.kind === 'rejected' && fresh.reason === 'invalid_credentials' ? { kind: 'password_rejected' } : { kind: 'sign_in_failed' });
      return;
    }
    // 3. OD-2: the marker is persisted BEFORE the request is sent. No marker, no request.
    const written: DeletionMarker = { user_id: main.userId, request: 'dispatching', at: new Date(deps.now()).toISOString() };
    try { await deps.storage.setItem(DELETION_MARKER_KEY, JSON.stringify(written)); } catch {
      await revokeQuietly();
      set('confirming', { kind: 'marker_failed' });
      return;
    }
    marker = written;
    set('dispatched');
    // 4. Exactly one request. A failure to answer is Unknown, never a retry.
    let answer: FunctionAnswer | null;
    try { answer = await deps.call('request', fresh.accessToken, { ticket: ticket.ticket }); } catch { answer = null; }
    if (!alive()) {
      abandon(true);
      return;
    } // the marker stays; this user's next sign-in or start reconciles
    const verdict = answer ? judgeRequest(answer) : { kind: 'unknown' as const };
    if (verdict.kind === 'deleted') {
      await confirmDeleted();
      return;
    }
    if (verdict.kind === 'rejected') {
      await clearMarker();
      set('rejected', { kind: 'rejected', code: verdict.code });
      await revokeQuietly();
      if (mine === epoch && (phase as DeletionPhase) === 'rejected') set('signed_in', { kind: 'rejected', code: verdict.code });
      return;
    }
    set('unknown');
    if (verdict.kind === 'superseded') await reconcile();
  }

  return {
    snapshot(): DeletionSnapshot { return { phase, notice, version }; },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    // What the protected views may show for this user. Anything but 'clear' hides them.
    gateFor(userId: string | null | undefined): DeletionGate {
      if (phase === 'deleted' || phase === 'cleaned_up') return 'deleted';
      if (!userId) return 'clear';
      if (checkedUser !== userId) return 'checking';
      if (phase === 'reconciling') return 'reconciling';
      if (phase === 'unknown' || (markerBinds(userId) && phase !== 'dispatched' && phase !== 'fresh_auth')) return 'unknown';
      return 'clear';
    },
    resume,
    reconcile,
    // Settings, Delete account. A new deletion needs the earlier one to be terminal first.
    open(): boolean {
      const main = deps.main();
      if (!main || phase === 'confirming') return phase === 'confirming';
      if (phase === 'unknown') {
        set(phase, { kind: 'not_available', reason: 'reconcile_first' });
        return false;
      }
      if (phase !== 'signed_in') {
        set(phase, { kind: 'not_available', reason: 'busy' });
        return false;
      }
      if (checkedUser !== main.userId || markerBinds(main.userId)) {
        set(phase, { kind: 'not_available', reason: 'reconcile_first' });
        return false;
      }
      set('confirming');
      return true;
    },
    cancel(): void { if (phase === 'confirming') set('signed_in'); },
    submit,
    // The signed-out "Your account was deleted" screen was shown.
    acknowledge(): void { if (phase === 'cleaned_up') set('signed_in'); },
  };
}
export type AccountDeletion = ReturnType<typeof createAccountDeletion>;
