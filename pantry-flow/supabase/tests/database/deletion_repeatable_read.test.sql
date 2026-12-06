-- The migration's safety proof requires fresh statement snapshots, including claim/Admin paths.
BEGIN ISOLATION LEVEL REPEATABLE READ;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(5);
CREATE TEMP TABLE isolation_fixture AS SELECT gen_random_uuid() AS id;
INSERT INTO auth.users(id,email) SELECT id,id::text||'@isolation.invalid' FROM isolation_fixture;
SELECT throws_ok($q$SELECT public.pf_deletion_call_claim(id) FROM isolation_fixture$q$,
 'P0001','PF_DELETION_UNSUPPORTED_ISOLATION','claim refuses an old-snapshot isolation level');
SELECT throws_ok($q$SELECT public.pf_delete_own_account(id,gen_random_uuid(),gen_random_uuid()) FROM isolation_fixture$q$,
 'P0001','PF_DELETION_UNSUPPORTED_ISOLATION','user deletion refuses before lease lookup');
SELECT throws_ok($q$SELECT private.delete_own_account(id,gen_random_uuid()) FROM isolation_fixture$q$,
 'P0001','PF_DELETION_UNSUPPORTED_ISOLATION','operator deletion refuses before graph work');
SELECT throws_ok($q$DELETE FROM auth.users WHERE id=(SELECT id FROM isolation_fixture)$q$,
 'P0001','PF_DELETION_UNSUPPORTED_ISOLATION','Admin guard refuses unsafe snapshot');
SELECT is((SELECT count(*) FROM auth.users WHERE id=(SELECT id FROM isolation_fixture)),1::bigint,'rejected deletion preserves the fixture');
SELECT * FROM finish();
ROLLBACK;
