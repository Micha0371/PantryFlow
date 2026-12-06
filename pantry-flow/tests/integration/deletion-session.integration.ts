import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeletionSession, type DeletionSessionOptions } from '../../lib/deletion-session';
import { localUrl, password, withTestUsers, type TestUser } from './local-stack';

// Real local Auth; no deletion request is created, so ordinary exact-user fixture
// cleanup is valid. These prove session custody, not the destructive protocol.
const decodeClaims: DeletionSessionOptions['decodeClaims'] = token =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>(yes => { resolve = yes; });
  return { promise, resolve };
}
// A test deadline must also release its callback/finally; node:test timeout alone
// does not settle a stalled promise. Errors deliberately omit URLs/bodies/credentials.
async function within<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} watchdog expired`)), ms);
    })]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}
const authFetch: typeof fetch = (input, init) => within((async () => {
  // No test-created abort signal, especially for rotation. Buffer the actual Auth
  // body under the same real watchdog so clone().json() cannot stall independently.
  const response = await fetch(input, init);
  const body = await response.arrayBuffer();
  return new Response(response.status === 204 ? null : body, {
    status: response.status, statusText: response.statusText, headers: response.headers,
  });
})(), 8000, 'Raw Auth transport');
async function sessionGone(key: string, access: string) {
  const response = await fetch(`${localUrl}/auth/v1/user`, {
    headers: { apikey: key, Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 403);
  const body = await response.json();
  assert.equal(body.error_code ?? body.code, 'session_not_found');
}
async function mainStillWorks(user: TestUser) {
  await within((async () => {
    const current = await user.client.auth.getUser();
    assert.equal(current.error, null);
    assert.equal(current.data.user?.id, user.id);
    const profile = await user.client.from('profiles').select('id').eq('id', user.id).single();
    assert.equal(profile.error, null);
    assert.equal(profile.data?.id, user.id);
  })(), 8000, 'Main-session control');
}

test('deletion fresh session uses real Auth and local logout preserves the main session', { timeout: 45000 }, () =>
  withTestUsers(1, 'del-session', async ([user], stack) => {
    const session = createDeletionSession({ baseUrl: localUrl, anonKey: stack.key, userId: user.id, fetch: authFetch, decodeClaims });
    const fresh = await session.freshSignIn(user.email, password);
    assert.equal(fresh.kind, 'ready');
    if (fresh.kind !== 'ready') throw new Error('Temporary session unavailable');
    const main = (await user.client.auth.getSession()).data.session;
    assert.ok(main);
    assert.notEqual(decodeClaims(fresh.accessToken).session_id, decodeClaims(main.access_token).session_id);
    await mainStillWorks(user);
    assert.equal((await session.revoke()).kind, 'proven');
    await sessionGone(stack.key, fresh.accessToken);
    await mainStillWorks(user);
  }));

test('wrong-account real sign-in is rejected and only its temporary session is revoked', { timeout: 45000 }, () =>
  withTestUsers(2, 'del-foreign', async ([user, foreign], stack) => {
    let temporaryAccess = '';
    const transport: typeof fetch = async (input, init) => {
      const response = await authFetch(input, init);
      if (String(input).includes('grant_type=password') && response.status === 200) {
        temporaryAccess = (await response.clone().json()).access_token;
      }
      return response;
    };
    const session = createDeletionSession({ baseUrl: localUrl, anonKey: stack.key, userId: user.id, fetch: transport, decodeClaims });
    assert.equal((await session.freshSignIn(foreign.email, password)).kind, 'rejected');
    assert.ok(temporaryAccess, 'real Auth created the isolated foreign session');
    assert.equal((await session.revoke()).kind, 'proven');
    await sessionGone(stack.key, temporaryAccess);
    await mainStillWorks(user);
    await mainStillWorks(foreign);
  }));

test('real refresh rotation held past repeated caller deadlines finishes with one local logout', { timeout: 45000 }, () =>
  withTestUsers(1, 'del-rotation', async ([user], stack) => {
    const rotationArrived = signal(), releaseRotation = signal();
    const timers = new Map<number, () => void>();
    let timerId = 0, clock = Date.now(), refreshCalls = 0, logoutCalls = 0;
    let rotatedAccess = '', initialRefresh = '', rotatedRefresh = '';
    const transport: typeof fetch = async (input, init) => {
      const isRefresh = String(input).includes('grant_type=refresh_token');
      if (isRefresh) {
        refreshCalls++; // Count dispatch, including requests whose response never arrives.
        assert.equal(init?.signal, undefined, 'production service never aborts a rotating request');
      }
      if (String(input).includes('/logout?scope=local')) logoutCalls++;
      const response = await authFetch(input, init);
      if (String(input).includes('grant_type=password') && response.status === 200) {
        const body = await response.clone().json();
        initialRefresh = body.refresh_token;
        clock = Number(decodeClaims(body.access_token).exp) * 1000 - 30000;
      }
      if (String(input).includes('grant_type=refresh_token')) {
        assert.equal(response.status, 200);
        const body = await response.clone().json();
        rotatedAccess = body.access_token;
        rotatedRefresh = body.refresh_token;
        rotationArrived.resolve();
        await releaseRotation.promise;
      }
      return response;
    };
    const session = createDeletionSession({ baseUrl: localUrl, anonKey: stack.key, userId: user.id,
      fetch: transport, decodeClaims, now: () => clock,
      setTimer: callback => { const id = ++timerId; timers.set(id, callback); return id as unknown as ReturnType<typeof setTimeout>; },
      clearTimer: id => { timers.delete(id as unknown as number); },
    });
    try {
      assert.equal((await session.freshSignIn(user.email, password)).kind, 'ready');
      const first = session.revoke();
      await within(rotationArrived.promise, 10000, 'Rotation arrival');
      assert.ok(initialRefresh && rotatedRefresh && initialRefresh !== rotatedRefresh, 'Auth really rotated the refresh token');
      const expire = () => { for (const [id, callback] of [...timers]) { timers.delete(id); callback(); } };
      expire();
      assert.equal((await first).kind, 'cleanup_pending');
      for (let i = 0; i < 2; i++) {
        const retry = session.revoke();
        expire();
        assert.equal((await retry).kind, 'cleanup_pending');
      }
      assert.equal(refreshCalls, 1);
      assert.equal(logoutCalls, 0);
      await mainStillWorks(user); // A held deletion cleanup does not hold the main client's lock.
      const final = session.revoke();
      releaseRotation.resolve();
      assert.equal((await within(final, 18000, 'Final cleanup')).kind, 'proven');
      assert.equal(refreshCalls, 1);
      assert.equal(logoutCalls, 1);
      await sessionGone(stack.key, rotatedAccess);
      await mainStillWorks(user);
    } finally {
      releaseRotation.resolve();
      // Settle the one driver before exact-ID fixture cleanup. If the probe already
      // failed, preserve that error; fixture deletion is the final session backstop.
      await within(session.revoke(), 18000, 'Cleanup settlement').catch(() => undefined);
    }
  }));


test('real wrong password rejects fresh authentication without phantom session cleanup', { timeout: 45000 }, () =>
  withTestUsers(1, 'del-wrong-password', async ([user], stack) => {
    let logoutCalls = 0, refreshCalls = 0;
    const transport: typeof fetch = (input, init) => {
      if (String(input).includes('/logout?scope=local')) logoutCalls++;
      if (String(input).includes('grant_type=refresh_token')) refreshCalls++;
      return authFetch(input, init);
    };
    const session = createDeletionSession({ baseUrl: localUrl, anonKey: stack.key, userId: user.id,
      fetch: transport, decodeClaims });
    assert.equal((await session.freshSignIn(user.email, `${password}-incorrect`)).kind, 'rejected');
    assert.equal(session.state(), 'proven');
    assert.equal((await session.revoke()).kind, 'proven');
    assert.equal(logoutCalls, 0);
    assert.equal(refreshCalls, 0);
    await mainStillWorks(user);
  }));
