import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { localStack, localUrl, password, createTestUsers, removeTestUsersDeletionAware } from '../tests/integration/local-stack';
import { runLocalSql } from '../tests/integration/deletion-teardown';

// Opt-in, outside CI and outside test:integration (Ruling P-2): the real-time freshness boundary of the
// delete-account function. The function has no clock override, so this waits 305 s of real time.
// Start it with `npm run test:edge-freshness` (holds the run lock, serves the function). Admission stays paused:
// a request that passes authentication and freshness is answered 503 maintenance at admission and creates nothing.
const ticket = '55555555-5555-4555-8555-555555555555';
const claims = (token: string) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { amr: { method: string; timestamp: number }[] };
const stack = localStack();
const request = async (token: string) => {
  const response = await fetch(`${localUrl}/functions/v1/delete-account/request`, {
    method: 'POST', headers: { apikey: stack.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket }), signal: AbortSignal.timeout(60000),
  });
  const body = await response.json() as { code?: string };
  return `${response.status} ${body.code}`;
};

async function main() {
  runLocalSql('UPDATE public.account_deletion_admission SET paused=true WHERE id=1;');
  const [user] = await createTestUsers(stack, 1, 'del-fresh');
  try {
    const client = stack.client();
    const login = await client.auth.signInWithPassword({ email: user.email, password });
    assert.equal(login.error, null);
    const refreshed = await client.auth.refreshSession();
    assert.equal(refreshed.error, null);
    const token = refreshed.data.session!.access_token;
    const stamp = claims(token).amr.find(entry => entry.method === 'password')!.timestamp;
    const early = await request(token);
    console.log(`t+${Math.round(Date.now() / 1000 - stamp)} s (refreshed token): ${early}`);
    assert.equal(early, '503 maintenance', 'fresh: passes authentication and freshness, stops at the paused admission');
    const wait = stamp + 305 - Date.now() / 1000;
    console.log(`waiting ${Math.ceil(wait)} s for the password entry to pass 305 s`);
    await delay(Math.max(0, wait) * 1000);
    const late = await request(token);
    console.log(`t+${Math.round(Date.now() / 1000 - stamp)} s (same token): ${late}`);
    assert.equal(late, '401 not_fresh');
    const again = await client.auth.refreshSession();
    assert.equal(again.error, null);
    const lateRefreshed = await request(again.data.session!.access_token);
    console.log(`t+${Math.round(Date.now() / 1000 - stamp)} s (token refreshed after the window): ${lateRefreshed}`);
    assert.equal(lateRefreshed, '401 not_fresh');
    console.log('FRESHNESS CHECK PASSED');
  } finally {
    await removeTestUsersDeletionAware(stack.admin, [user]);
  }
}
main().catch(error => { console.error(`FRESHNESS CHECK FAILED: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; });
