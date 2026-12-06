import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { appRoot, validateLocalStatus } from './local-stack';
import { deletionTeardownBody, deletionTeardownSql, removeTestUsersDeletionAware, type RunSql } from './deletion-teardown';

test('local test harness rejects hosted targets before creating a client', () => {
  for (const API_URL of ['https://oiqteedkfwmcertgxqga.supabase.co', 'http://example.com:54321', 'http://127.0.0.1:9999']) {
    assert.throws(() => validateLocalStatus({ API_URL, ANON_KEY: 'x', SERVICE_ROLE_KEY: 'y' }), /Refusing/);
  }
  assert.doesNotThrow(() => validateLocalStatus({ API_URL: 'http://127.0.0.1:54321', ANON_KEY: 'x', SERVICE_ROLE_KEY: 'y' }));
});

// Deletion-aware teardown: SQL shape and routing, without a database.
const userId = 'ABCDEFAB-1234-4234-8234-ABCDEFABCDEF';
const fakeAdmin = (calls: string[]) => ({ auth: { admin: { deleteUser: async (id: string) => { calls.push(id); return { error: null }; } } } }) as unknown as SupabaseClient;

test('teardown SQL goes through the protocol and never touches request rows or the trigger', () => {
  const sql = deletionTeardownSql(userId);
  assert.match(sql, /private\.delete_own_account\(v_user,v_request\)/u);
  assert.match(sql, /UPDATE public\.account_deletion_requests SET state='pending'/u);
  assert.match(sql, /SET paused=v_paused/u);
  assert.doesNotMatch(sql, /DELETE FROM public\.account_deletion_requests|DISABLE TRIGGER|TRUNCATE|DROP /iu);
  assert.ok(sql.includes(`'${userId.toLowerCase()}'::uuid`));
  assert.throws(() => deletionTeardownSql(`${userId}'; DROP TABLE x; --`), /UUID/u);
});

test('the pgTAP teardown proof runs the exact helper body', () => {
  const body = deletionTeardownBody(`(SELECT user_id FROM deletion_fixture WHERE label='teardown')`);
  const pgtap = readFileSync(path.join(appRoot, 'supabase/tests/database/account_deletion.test.sql'), 'utf8').replace(/\r\n/gu, '\n');
  assert.ok(pgtap.includes(body), 'update the pgTAP teardown case when the helper body changes');
});

test('teardown routes request-row users through the protocol and others through Auth', async () => {
  const withRow = 'aaaaaaaa-1234-4234-8234-aaaaaaaaaaaa', plain = 'bbbbbbbb-1234-4234-8234-bbbbbbbbbbbb';
  const sqlSeen: string[] = [], deleted: string[] = [];
  const run: RunSql = sql => {
    sqlSeen.push(sql);
    if (sql.includes('to_regclass')) return 't';
    if (sql.startsWith('SELECT EXISTS')) return sql.includes(withRow) ? 't' : 'f';
    return '';
  };
  await removeTestUsersDeletionAware(fakeAdmin(deleted), [{ id: withRow }, { id: plain }], run);
  assert.deepEqual(deleted, [plain]);
  assert.equal(sqlSeen.filter(sql => sql.startsWith('BEGIN;')).length, 1);
  assert.ok(sqlSeen.some(sql => sql.startsWith('BEGIN;') && sql.includes(withRow)));
});

test('teardown skips the request lookup without the deletion schema and reports every failure', async () => {
  const deleted: string[] = [];
  await removeTestUsersDeletionAware(fakeAdmin(deleted), [{ id: userId }], sql => (sql.includes('to_regclass') ? 'f' : assert.fail('no further SQL')));
  assert.deepEqual(deleted, [userId]);
  const run: RunSql = sql => { if (sql.startsWith('BEGIN;')) throw new Error('protocol failed'); return 't'; };
  await assert.rejects(removeTestUsersDeletionAware(fakeAdmin([]), [{ id: userId }, { id: 'cccccccc-1234-4234-8234-cccccccccccc' }], run), AggregateError);
});
