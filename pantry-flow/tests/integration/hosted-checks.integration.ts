import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { localUrl, password, withTestUsers } from './local-stack';

// The hosted authorization suite, run against the local stack only. It must pass on a database
// that carries 00008; the same checks run against hosted later, under the owner's go.
const { runChecks } = require(path.join(__dirname, '../../scripts/verify-hosted.cjs'));

test('the hosted authorization suite passes against a database that carries 00008', async () => {
  assert.equal(new URL(localUrl).hostname, '127.0.0.1', 'this suite runs only against the local stack');
  await withTestUsers(2, 'hosted-checks', async (users, stack) => {
    const [a, b] = users;
    const outcome = await runChecks({ url: localUrl, key: stack.key, log: () => {},
      accounts: { A: { email: a.email, password }, B: { email: b.email, password } } });
    const failed = outcome.results.filter((result: { status: string }) => result.status !== 'passed');
    assert.deepEqual(failed, [], 'every check passed');
    assert.equal(outcome.fatal, null);
    assert.deepEqual(outcome.cleanupFailures, []);
    const names = outcome.results.map((result: { name: string }) => result.name);
    for (const name of ['anonymous requests are refused by privilege, for read and insert',
      "shopping items: the owner's allowlisted insert, update and delete succeed"]) {
      assert.ok(names.includes(name), `check present: ${name}`);
    }
  });
});
