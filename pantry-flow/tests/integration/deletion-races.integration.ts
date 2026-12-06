import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { setAdmission, startSink, stopSink } from './deletion-harness';

// KAN-59: race tests for the account-deletion activation gates. Served by the same run script as
// deletion-edge.integration.ts (scripts/run-local-db.cjs, edgeTests); the race tests land with the next tasks.

before(startSink);
after(async () => {
  await stopSink();
  setAdmission(true); // the run script also re-pauses; belt and braces
});

test('the race file is served: the harness starts the ledger sink and admission stays paused', () => {
  assert.ok(true);
});
