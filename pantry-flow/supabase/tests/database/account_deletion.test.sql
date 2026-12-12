BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();
-- Generated fixtures, exact snapshots, one transaction; safe on populated databases.
CREATE TEMP TABLE deletion_fixture(label text PRIMARY KEY,user_id uuid NOT NULL DEFAULT gen_random_uuid(),household_id uuid,call_id uuid,ticket uuid,request_id uuid);
INSERT INTO deletion_fixture(label) VALUES('own'),('foreign'),('admin'),('rate'),('teardown');
INSERT INTO auth.users(id,email) SELECT user_id,'pf.test.deletion.'||user_id::text||'@example.com' FROM deletion_fixture;
UPDATE deletion_fixture f SET household_id=h.id FROM public.pantry_households h WHERE h.owner_id=f.user_id;
UPDATE public.profiles SET is_premium=true WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='foreign');
INSERT INTO public.pantry_items(household_id,name,status,created_by)
 SELECT household_id,'Deletion retained control','low',user_id FROM deletion_fixture WHERE label IN ('own','foreign');
INSERT INTO public.pantry_shopping_items(household_id,name,created_by,note)
 SELECT household_id,'Deletion retained control',user_id,'unchanged note' FROM deletion_fixture WHERE label IN ('own','foreign');
CREATE TEMP TABLE deletion_flow(id uuid PRIMARY KEY,user_id uuid);
INSERT INTO deletion_flow SELECT gen_random_uuid(),user_id FROM deletion_fixture WHERE label IN ('own','foreign');
INSERT INTO deletion_flow VALUES(gen_random_uuid(),NULL);
INSERT INTO auth.flow_state(id,user_id,auth_code,provider_type,authentication_method)
 SELECT id,user_id,'pf-test-'||id::text,'email','recovery' FROM deletion_flow;
UPDATE deletion_fixture SET call_id=c.call_id FROM LATERAL public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='foreign')) c WHERE label='foreign';
CREATE TEMP TABLE deletion_foreign_before AS SELECT
 (SELECT to_jsonb(s) FROM private.account_deletion_call_slots s WHERE user_id=f.user_id) AS slot,
 (SELECT to_jsonb(p) FROM public.profiles p WHERE id=f.user_id) AS profile,
 (SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=f.household_id) AS household,
 (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.pantry_household_members m WHERE household_id=f.household_id) AS members,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.pantry_items p WHERE household_id=f.household_id) AS pantry,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM public.pantry_shopping_items s WHERE household_id=f.household_id) AS shopping,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM auth.flow_state s WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS DISTINCT FROM (SELECT user_id FROM deletion_fixture WHERE label='own'))) AS flows
 FROM deletion_fixture f WHERE label='foreign';
ALTER TABLE deletion_foreign_before ALTER COLUMN slot SET NOT NULL,ALTER COLUMN profile SET NOT NULL,ALTER COLUMN household SET NOT NULL,
 ALTER COLUMN members SET NOT NULL,ALTER COLUMN pantry SET NOT NULL,ALTER COLUMN shopping SET NOT NULL,ALTER COLUMN flows SET NOT NULL;

SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'migration remains paused by default');
SELECT is((SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='account_deletion_admission' AND column_name='paused'),'true','barrier replacement defaults paused');
SELECT ok((SELECT relrowsecurity FROM pg_class WHERE oid='private.account_deletion_call_slots'::regclass),'private slots have RLS defense in depth');
UPDATE public.account_deletion_admission SET paused=true WHERE id=1;
UPDATE deletion_fixture f SET call_id=c.call_id FROM LATERAL public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='own')) c WHERE f.label='own';
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket(user_id,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_PAUSED','paused ticket does not enter protocol');
SELECT is((SELECT count(*) FROM public.account_deletion_requests WHERE user_id IN (SELECT user_id FROM deletion_fixture)),0::bigint,'paused ticket creates no request row');
SELECT throws_ok($$SELECT public.pf_deletion_admit(user_id,gen_random_uuid(),call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_PAUSED','paused admission creates no row');
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,gen_random_uuid(),call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_PAUSED','paused deletion fails closed');
SELECT ok(NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname='public' AND p.proname LIKE 'pf_deletion_%' OR n.nspname='public' AND p.proname='pf_delete_own_account' OR n.nspname='private' AND p.proname IN ('delete_own_account','guard_account_deletion','purge_orphan_flow_states') OR n.nspname='private' AND p.proname LIKE 'deletion_%')
 AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))),'all deletion helpers and wrappers deny client execution');
SELECT ok(NOT has_table_privilege('authenticated','public.account_deletion_requests','SELECT') AND NOT has_table_privilege('anon','public.account_deletion_admission','SELECT'),'clients cannot inspect request/barrier tables');
SELECT ok(NOT has_table_privilege('service_role','private.account_deletion_call_slots','UPDATE'),'service cannot directly rewrite slots');
SELECT is((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE 'pf_deletion_%' OR p.proname='pf_delete_own_account') AND p.prosecdef),0::bigint,'all public deletion wrappers use invoker authority');
SELECT is((SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='pf_deletion_issue_ticket' AND p.pronargs=1),0::bigint,'no old lease-free ticket overload');
SELECT ok(has_table_privilege('postgres','auth.flow_state','SELECT') AND has_table_privilege('postgres','auth.flow_state','DELETE'),'function owner can perform exact flow cleanup locally');

CREATE TEMP TABLE deletion_function_matrix(signature text PRIMARY KEY,definer boolean,service_exec boolean);
INSERT INTO deletion_function_matrix VALUES
('private.deletion_require_read_committed()',true,false),
('private.deletion_call_key(uuid)',false,false),
('private.deletion_call_claim(uuid)',true,true),
('private.deletion_call_release(uuid,uuid)',true,true),
('private.deletion_require_call(uuid,uuid)',true,true),
('private.deletion_barrier()',true,false),
('private.deletion_ensure_row(uuid)',true,false),
('private.deletion_issue_ticket(uuid,uuid)',true,true),
('private.deletion_admit(uuid,uuid,uuid)',true,true),
('private.deletion_fence_all(uuid)',true,true),
('private.deletion_fence(uuid,uuid)',true,true),
('private.deletion_fence_own(uuid,uuid)',true,true),
('private.delete_own_account(uuid,uuid)',true,true),
('private.guard_account_deletion()',true,false),
('public.pf_deletion_call_claim(uuid)',false,true),
('public.pf_deletion_call_release(uuid,uuid)',false,true),
('public.pf_deletion_issue_ticket(uuid,uuid)',false,true),
('public.pf_deletion_admit(uuid,uuid,uuid)',false,true),
('public.pf_delete_own_account(uuid,uuid,uuid)',false,true),
('public.pf_deletion_fence(uuid,uuid)',false,true),
('public.pf_deletion_fence_own(uuid,uuid)',false,true),
('public.pf_deletion_operator_fence(uuid)',false,true),
('private.deletion_eligibility(uuid)',true,true),
('private.purge_orphan_flow_states()',true,false),
('public.pf_deletion_eligibility(uuid,uuid)',false,true);
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature)),25::bigint,'all exact deletion signatures exist');
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature) WHERE p.proowner<>'postgres'::regrole),0::bigint,'every function is owned by postgres');
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature) WHERE p.prosecdef IS DISTINCT FROM m.definer),0::bigint,'complete private-definer/public-invoker matrix matches');
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature) WHERE NOT COALESCE('search_path=""'=ANY(p.proconfig),false)),0::bigint,'all functions pin empty search_path');
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature) WHERE has_function_privilege('service_role',p.oid,'EXECUTE') IS DISTINCT FROM m.service_exec),0::bigint,'service execute grants match complete allowlist');
SELECT is((SELECT count(*) FROM deletion_function_matrix m JOIN pg_proc p ON p.oid=to_regprocedure(m.signature),LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE'),0::bigint,'PUBLIC has no inherited execute permission');
SELECT ok(to_regprocedure('private.delete_own_account(uuid,uuid,uuid)') IS NULL AND to_regprocedure('public.pf_delete_own_account(uuid,uuid)') IS NULL,'only operator private two-arg and user public three-arg destructive interfaces exist');
-- Full effective matrix includes inherited grants and every PostgreSQL 17 table
-- operation: RLS does not protect TRUNCATE. Column ACLs are independent of tables.
CREATE TEMP TABLE deletion_table_matrix(signature text PRIMARY KEY,service_allowed boolean);
INSERT INTO deletion_table_matrix VALUES ('public.account_deletion_requests',true),
 ('public.account_deletion_admission',true),('private.account_deletion_call_slots',false);
SELECT is(has_table_privilege(r.role,m.signature,p.privilege),r.role='service_role' AND m.service_allowed,
 format('%s %s table %s',r.role,m.signature,p.privilege))
FROM deletion_table_matrix m CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(privilege);
SELECT is(has_column_privilege(r.role,a.attrelid,a.attnum,p.privilege),r.role='service_role' AND m.service_allowed,
 format('%s %s.%s column %s',r.role,m.signature,a.attname,p.privilege))
FROM deletion_table_matrix m JOIN pg_attribute a ON a.attrelid=m.signature::regclass AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege);
SELECT is((SELECT count(*) FROM deletion_table_matrix m JOIN pg_class c ON c.oid=m.signature::regclass,
 LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x WHERE x.grantee=0),0::bigint,'PUBLIC has no deletion table ACL');
SELECT is((SELECT count(*) FROM deletion_table_matrix m JOIN pg_attribute a ON a.attrelid=m.signature::regclass AND a.attnum>0 AND NOT a.attisdropped,
 LATERAL aclexplode(a.attacl) x WHERE x.grantee=0),0::bigint,'PUBLIC has no deletion column ACL');
SELECT is(has_schema_privilege(r.role,'private',p.privilege),r.role='service_role' AND p.privilege='USAGE',
 format('%s private schema %s',r.role,p.privilege))
FROM unnest(ARRAY['anon','authenticated','service_role']) r(role) CROSS JOIN unnest(ARRAY['USAGE','CREATE']) p(privilege);
SELECT is((SELECT count(*) FROM pg_namespace n,LATERAL aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) x
 WHERE n.nspname='private' AND x.grantee=0),0::bigint,'PUBLIC has no private schema ACL');
SELECT is(ARRAY(SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname='public' AND (p.proname LIKE 'pf_deletion_%' OR p.proname='pf_delete_own_account'))
 OR (n.nspname='private' AND (p.proname LIKE 'deletion_%' OR p.proname IN ('delete_own_account','guard_account_deletion','purge_orphan_flow_states')))
 ORDER BY p.oid::regprocedure::text),
 ARRAY(SELECT signature::regprocedure::text FROM deletion_function_matrix ORDER BY signature::regprocedure::text),
 'exact deletion function inventory contains no extra overload or obsolete service interface');
GRANT SELECT ON deletion_table_matrix TO anon,authenticated;

SET LOCAL ROLE anon;
SELECT throws_ok(format('TRUNCATE TABLE %s CASCADE',signature),'42501',NULL,'anon deletion TRUNCATE denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('SELECT * FROM %s',signature),'42501',NULL,'anon deletion SELECT denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('INSERT INTO %s DEFAULT VALUES',signature),'42501',NULL,'anon deletion INSERT denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('DELETE FROM %s',signature),'42501',NULL,'anon deletion DELETE denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok('UPDATE public.account_deletion_requests SET state=''fenced''','42501',NULL,'anon cannot manufacture generation fencing');
SELECT throws_ok('UPDATE public.account_deletion_admission SET paused=false','42501',NULL,'anon cannot activate deletion');
SELECT throws_ok('UPDATE private.account_deletion_call_slots SET expires_at=clock_timestamp()','42501',NULL,'anon cannot alter call lease');
SELECT throws_ok($$SELECT private.deletion_require_read_committed()$$,'42501',NULL,'anon denied private.deletion_require_read_committed()');
SELECT throws_ok($$SELECT private.deletion_call_key(NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_call_key(uuid)');
SELECT throws_ok($$SELECT private.deletion_call_claim(NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_call_claim(uuid)');
SELECT throws_ok($$SELECT private.deletion_call_release(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_call_release(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_require_call(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_require_call(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_barrier()$$,'42501',NULL,'anon denied private.deletion_barrier()');
SELECT throws_ok($$SELECT private.deletion_ensure_row(NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_ensure_row(uuid)');
SELECT throws_ok($$SELECT private.deletion_issue_ticket(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_issue_ticket(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_admit(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_admit(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_fence_all(NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_fence_all(uuid)');
SELECT throws_ok($$SELECT private.deletion_fence(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_fence(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_fence_own(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_fence_own(uuid,uuid)');
SELECT throws_ok($$SELECT private.delete_own_account(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied private.delete_own_account(uuid,uuid)');
SELECT throws_ok($$SELECT private.guard_account_deletion()$$,'42501',NULL,'anon denied private.guard_account_deletion()');
SELECT throws_ok($$SELECT public.pf_deletion_call_claim(NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_call_claim(uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_call_release(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_call_release(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_issue_ticket(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_admit(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_admit(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_delete_own_account(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_delete_own_account(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_fence(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_fence(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_fence_own(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_fence_own(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_operator_fence(NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_operator_fence(uuid)');
SELECT throws_ok($$SELECT private.deletion_eligibility(NULL::uuid)$$,'42501',NULL,'anon denied private.deletion_eligibility(uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_eligibility(NULL::uuid,NULL::uuid)$$,'42501',NULL,'anon denied public.pf_deletion_eligibility(uuid,uuid)');
SELECT throws_ok($$SELECT private.purge_orphan_flow_states()$$,'42501',NULL,'anon denied private.purge_orphan_flow_states()');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT throws_ok(format('TRUNCATE TABLE %s CASCADE',signature),'42501',NULL,'authenticated deletion TRUNCATE denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('SELECT * FROM %s',signature),'42501',NULL,'authenticated deletion SELECT denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('INSERT INTO %s DEFAULT VALUES',signature),'42501',NULL,'authenticated deletion INSERT denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok(format('DELETE FROM %s',signature),'42501',NULL,'authenticated deletion DELETE denied: '||signature) FROM deletion_table_matrix;
SELECT throws_ok('UPDATE public.account_deletion_requests SET state=''fenced''','42501',NULL,'authenticated cannot manufacture generation fencing');
SELECT throws_ok('UPDATE public.account_deletion_admission SET paused=false','42501',NULL,'authenticated cannot activate deletion');
SELECT throws_ok('UPDATE private.account_deletion_call_slots SET expires_at=clock_timestamp()','42501',NULL,'authenticated cannot alter call lease');
SELECT throws_ok($$SELECT private.deletion_require_read_committed()$$,'42501',NULL,'authenticated denied private.deletion_require_read_committed()');
SELECT throws_ok($$SELECT private.deletion_call_key(NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_call_key(uuid)');
SELECT throws_ok($$SELECT private.deletion_call_claim(NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_call_claim(uuid)');
SELECT throws_ok($$SELECT private.deletion_call_release(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_call_release(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_require_call(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_require_call(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_barrier()$$,'42501',NULL,'authenticated denied private.deletion_barrier()');
SELECT throws_ok($$SELECT private.deletion_ensure_row(NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_ensure_row(uuid)');
SELECT throws_ok($$SELECT private.deletion_issue_ticket(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_issue_ticket(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_admit(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_admit(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_fence_all(NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_fence_all(uuid)');
SELECT throws_ok($$SELECT private.deletion_fence(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_fence(uuid,uuid)');
SELECT throws_ok($$SELECT private.deletion_fence_own(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_fence_own(uuid,uuid)');
SELECT throws_ok($$SELECT private.delete_own_account(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied private.delete_own_account(uuid,uuid)');
SELECT throws_ok($$SELECT private.guard_account_deletion()$$,'42501',NULL,'authenticated denied private.guard_account_deletion()');
SELECT throws_ok($$SELECT public.pf_deletion_call_claim(NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_call_claim(uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_call_release(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_call_release(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_issue_ticket(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_admit(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_admit(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_delete_own_account(NULL::uuid,NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_delete_own_account(uuid,uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_fence(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_fence(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_fence_own(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_fence_own(uuid,uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_operator_fence(NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_operator_fence(uuid)');
SELECT throws_ok($$SELECT private.deletion_eligibility(NULL::uuid)$$,'42501',NULL,'authenticated denied private.deletion_eligibility(uuid)');
SELECT throws_ok($$SELECT public.pf_deletion_eligibility(NULL::uuid,NULL::uuid)$$,'42501',NULL,'authenticated denied public.pf_deletion_eligibility(uuid,uuid)');
SELECT throws_ok($$SELECT private.purge_orphan_flow_states()$$,'42501',NULL,'authenticated denied private.purge_orphan_flow_states()');
RESET ROLE;
GRANT SELECT ON deletion_fixture TO service_role;
SET LOCAL ROLE service_role;
SELECT is((SELECT kind FROM public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='foreign'))),'busy','service-role public wrapper executes private definer through revoked table grants');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket(user_id,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_PAUSED','service role reaches paused protocol rather than ACL denial');
SELECT throws_ok($$SELECT private.delete_own_account(NULL::uuid,NULL::uuid)$$,'P0001','PF_DELETION_STALE','service operator core executes and rejects missing identity');
SELECT throws_ok($$SELECT private.purge_orphan_flow_states()$$,'42501',NULL,'service_role cannot run the orphan purge');
RESET ROLE;

-- Expiry and release are deterministic SQL transitions, not wall-clock sleeps.
CREATE TEMP TABLE deletion_lease_probe(old_call uuid,new_call uuid);
INSERT INTO deletion_lease_probe(old_call) SELECT call_id FROM public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='rate'));
SELECT ok((SELECT old_call IS NOT NULL FROM deletion_lease_probe),'lease probe acquires first call');
UPDATE private.account_deletion_call_slots SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket((SELECT user_id FROM deletion_fixture WHERE label='rate'),(SELECT old_call FROM deletion_lease_probe))$$,'P0001','PF_DELETION_CALL_STALE','expired lease refuses protocol work before paused barrier');
UPDATE deletion_lease_probe SET new_call=c.call_id FROM public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='rate')) c;
SELECT ok((SELECT new_call IS NOT NULL AND new_call<>old_call FROM deletion_lease_probe),'expired lease is replaced with a fresh call identity');
SELECT is(public.pf_deletion_call_release((SELECT user_id FROM deletion_fixture WHERE label='rate'),(SELECT old_call FROM deletion_lease_probe)),'stale','old call cannot release replacement lease');
SELECT is((SELECT call_id FROM private.account_deletion_call_slots WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate')),(SELECT new_call FROM deletion_lease_probe),'stale release preserves replacement identity');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket((SELECT user_id FROM deletion_fixture WHERE label='rate'),(SELECT old_call FROM deletion_lease_probe))$$,'P0001','PF_DELETION_CALL_STALE','replaced lease cannot issue tickets');
SELECT throws_ok($$SELECT public.pf_deletion_admit((SELECT user_id FROM deletion_fixture WHERE label='rate'),gen_random_uuid(),(SELECT old_call FROM deletion_lease_probe))$$,'P0001','PF_DELETION_CALL_STALE','replaced lease cannot admit');
SELECT throws_ok($$SELECT public.pf_delete_own_account((SELECT user_id FROM deletion_fixture WHERE label='rate'),gen_random_uuid(),(SELECT old_call FROM deletion_lease_probe))$$,'P0001','PF_DELETION_CALL_STALE','replaced lease cannot dispatch deletion');
SELECT is(public.pf_deletion_call_release((SELECT user_id FROM deletion_fixture WHERE label='rate'),(SELECT new_call FROM deletion_lease_probe)),'released','current call releases its own lease');
SELECT is((SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate')),0::bigint,'successful release removes exact slot');
SELECT is(public.pf_deletion_call_release((SELECT user_id FROM deletion_fixture WHERE label='rate'),(SELECT new_call FROM deletion_lease_probe)),'stale','releasing twice cannot affect other custody');

-- Temporary helpers are test-only and rolled back with every fixture.
CREATE FUNCTION pg_temp.deletion_start(who text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE f deletion_fixture%ROWTYPE; g uuid;
BEGIN
 SELECT * INTO f FROM deletion_fixture WHERE label=who;
 IF f.call_id IS NULL THEN SELECT call_id INTO f.call_id FROM public.pf_deletion_call_claim(f.user_id); END IF;
 SELECT t.ticket INTO f.ticket FROM public.pf_deletion_issue_ticket(f.user_id,f.call_id) t;
 g:=public.pf_deletion_admit(f.user_id,f.ticket,f.call_id);
 UPDATE deletion_fixture SET call_id=f.call_id,ticket=f.ticket,request_id=g WHERE label=who;
 RETURN g;
END $$;
UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
SELECT lives_ok($$SELECT pg_temp.deletion_start('own')$$,'ticket and admission succeed after local transactional unpause');
SELECT ok((SELECT state='pending' AND ticket IS NULL AND attempts=1 FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),'admission consumes ticket and counts once');
SELECT throws_ok($$SELECT public.pf_deletion_admit(user_id,ticket,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_IN_PROGRESS','pending admission rejects replay');
SELECT throws_ok($$SELECT public.pf_deletion_issue_ticket(user_id,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_IN_PROGRESS','fresh pending generation refuses takeover');
SELECT throws_ok($$DELETE FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='own')$$,'P0001','PF_DELETION_USE_FUNCTION','guarded Admin/SQL deletion cannot bypass function');
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,gen_random_uuid(),call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_STALE','different generation never deletes');
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,request_id,gen_random_uuid()) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_CALL_STALE','wrong lease never reaches delete');
SELECT is(public.pf_deletion_fence_own((SELECT user_id FROM deletion_fixture WHERE label='own'),gen_random_uuid()),'superseded','own fence cannot replace another generation');
SELECT is((SELECT request_id FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),(SELECT request_id FROM deletion_fixture WHERE label='own'),'foreign-generation fence preserves current generation');
SELECT is((SELECT public.pf_deletion_fence_own(user_id,request_id) FROM deletion_fixture WHERE label='own'),'fenced_own','own fence replaces exactly current pending generation');
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,request_id,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_STALE','fenced generation never deletes');
SELECT is((SELECT public.pf_deletion_operator_fence(user_id) FROM deletion_fixture WHERE label='own'),NULL::uuid,'already fenced placeholder emits no previous generation');
SELECT throws_ok($$SELECT public.pf_deletion_admit(user_id,ticket,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_REAUTHENTICATE','fence invalidates old ticket');
SELECT lives_ok($$SELECT pg_temp.deletion_start('own')$$,'a new post-fence ticket admits a new generation');
UPDATE public.account_deletion_requests SET started_at=clock_timestamp()-interval '6 minutes' WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own');
CREATE TEMP TABLE deletion_takeover AS SELECT t.ticket,t.previous,f.request_id AS replaced
 FROM deletion_fixture f,LATERAL public.pf_deletion_issue_ticket(f.user_id,f.call_id) t WHERE f.label='own';
UPDATE deletion_fixture SET ticket=(SELECT ticket FROM deletion_takeover) WHERE label='own';
SELECT ok((SELECT ticket IS NOT NULL FROM deletion_takeover),'old pending generation can be superseded after five minutes');
SELECT is((SELECT previous FROM deletion_takeover),(SELECT replaced FROM deletion_takeover),'takeover reports exactly the replaced pending generation');
SELECT isnt((SELECT previous FROM deletion_takeover),(SELECT request_id FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),'reported generation is no longer the row generation');
SELECT is((SELECT previous FROM public.pf_deletion_issue_ticket((SELECT user_id FROM deletion_fixture WHERE label='own'),(SELECT call_id FROM deletion_fixture WHERE label='own'))),NULL::uuid,'a fenced row reports no previous generation');
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,request_id,call_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_STALE','superseded older generation remains stale');
SELECT lives_ok($$SELECT pg_temp.deletion_start('own')$$,'superseding ticket admits a fresh request');

CREATE FUNCTION pg_temp.deletion_mutate(mode text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f deletion_fixture%ROWTYPE; v deletion_fixture%ROWTYPE;
BEGIN
 SELECT * INTO f FROM deletion_fixture WHERE label='own'; SELECT * INTO v FROM deletion_fixture WHERE label='foreign';
 IF mode='no_household' THEN DELETE FROM public.pantry_households WHERE id=f.household_id;
 ELSIF mode='multiple_households' THEN INSERT INTO public.pantry_households(owner_id) VALUES(f.user_id);
 ELSIF mode='extra_members' THEN UPDATE public.pantry_household_members SET household_id=f.household_id WHERE user_id=v.user_id;
 ELSIF mode='membership_wrong_home' THEN UPDATE public.pantry_household_members SET household_id=v.household_id WHERE user_id=f.user_id;
 ELSIF mode='membership_mismatch' THEN UPDATE public.pantry_household_members SET role='viewer' WHERE user_id=f.user_id;
 ELSIF mode='foreign_pantry' THEN INSERT INTO public.pantry_items(household_id,name,created_by) VALUES(v.household_id,'Foreign author control',f.user_id);
 ELSIF mode='foreign_shopping' THEN INSERT INTO public.pantry_shopping_items(household_id,name,created_by) VALUES(v.household_id,'Foreign author control',f.user_id);
 END IF;
END $$;
CREATE FUNCTION pg_temp.deletion_graph_case(mode text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE f deletion_fixture%ROWTYPE; v deletion_fixture%ROWTYPE; detail text;
BEGIN
 SELECT * INTO f FROM deletion_fixture WHERE label='own'; SELECT * INTO v FROM deletion_fixture WHERE label='foreign';
 BEGIN
  PERFORM pg_temp.deletion_mutate(mode);
  PERFORM public.pf_delete_own_account(f.user_id,f.request_id,f.call_id);
  RAISE EXCEPTION 'UNEXPECTED_DELETION';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'PF_DELETION_INELIGIBLE' THEN RAISE; END IF;
  GET STACKED DIAGNOSTICS detail=PG_EXCEPTION_DETAIL;
  RETURN detail; -- subtransaction rolls graph mutations back, preserving controls
 END;
END $$;
SELECT is(pg_temp.deletion_graph_case('no_household'),'no_household','G1 rejects zero owned households');
SELECT is(pg_temp.deletion_graph_case('multiple_households'),'multiple_households','G1 rejects multiple owned households');
SELECT is(pg_temp.deletion_graph_case('extra_members'),'extra_members','G2 preserves another household member');
SELECT is(pg_temp.deletion_graph_case('membership_wrong_home'),'membership_mismatch','G3 rejects own membership in a different household');
SELECT is(pg_temp.deletion_graph_case('membership_mismatch'),'membership_mismatch','G2 rejects incorrect owner role');
SELECT is(pg_temp.deletion_graph_case('foreign_pantry'),'foreign_attribution','G4 rejects foreign pantry attribution');
SELECT is(pg_temp.deletion_graph_case('foreign_shopping'),'foreign_attribution','G4 rejects foreign shopping attribution');

-- KAN-58 completion: the eligibility function returns the same codes without raising.
CREATE FUNCTION pg_temp.deletion_eligibility_case(mode text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE f deletion_fixture%ROWTYPE; e text;
BEGIN
 SELECT * INTO f FROM deletion_fixture WHERE label='own';
 BEGIN
  PERFORM pg_temp.deletion_mutate(mode);
  e:=private.deletion_eligibility(f.user_id);
  RAISE EXCEPTION 'PF_TEST_ROLLBACK'; -- subtransaction rolls the graph back
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'PF_TEST_ROLLBACK' THEN RAISE; END IF;
 END;
 RETURN e;
END $$;
SELECT is(pg_temp.deletion_eligibility_case('none'),NULL::text,'eligibility is NULL for an eligible graph');
SELECT is(pg_temp.deletion_eligibility_case('no_household'),'no_household','eligibility reports no_household');
SELECT is(pg_temp.deletion_eligibility_case('multiple_households'),'multiple_households','eligibility reports multiple_households');
SELECT is(pg_temp.deletion_eligibility_case('extra_members'),'extra_members','eligibility reports extra_members');
SELECT is(pg_temp.deletion_eligibility_case('membership_wrong_home'),'membership_mismatch','eligibility reports membership in another household');
SELECT is(pg_temp.deletion_eligibility_case('membership_mismatch'),'membership_mismatch','eligibility reports a wrong owner role');
SELECT is(pg_temp.deletion_eligibility_case('foreign_pantry'),'foreign_attribution','eligibility reports foreign pantry attribution');
SELECT is(pg_temp.deletion_eligibility_case('foreign_shopping'),'foreign_attribution','eligibility reports foreign shopping attribution');
SELECT is(private.deletion_eligibility(gen_random_uuid()),'no_household','eligibility of an unknown user is no_household');
SELECT ok((SELECT prosecdef AND prosrc !~* 'for\s+(update|share|no\s+key|key\s+share)' FROM pg_proc WHERE oid='private.deletion_eligibility(uuid)'::regprocedure),'eligibility is a definer function that takes no row locks');

-- Public wrapper: lease gate first, then read-only answer.
CREATE TEMP TABLE deletion_eligibility_before AS SELECT
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY user_id) FROM public.account_deletion_requests r) AS requests,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY user_id) FROM private.account_deletion_call_slots s) AS slots,
 (SELECT to_jsonb(a) FROM public.account_deletion_admission a WHERE id=1) AS admission;
SELECT is((SELECT public.pf_deletion_eligibility(user_id,call_id) FROM deletion_fixture WHERE label='own'),NULL::text,'wrapper returns NULL for an eligible user with a valid call slot');
SELECT throws_ok($$SELECT public.pf_deletion_eligibility(user_id,gen_random_uuid()) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_CALL_STALE','wrapper refuses a call id that is not the current lease');
SELECT throws_ok($$SELECT public.pf_deletion_eligibility(o.user_id,f.call_id) FROM deletion_fixture o,deletion_fixture f WHERE o.label='own' AND f.label='foreign'$$,'P0001','PF_DELETION_CALL_STALE','wrapper refuses another user''s call slot');
SELECT throws_ok($$SELECT public.pf_deletion_eligibility(NULL::uuid,NULL::uuid)$$,'P0001','PF_DELETION_CALL_STALE','wrapper refuses missing identity');
SELECT is((SELECT jsonb_agg(to_jsonb(r) ORDER BY user_id) FROM public.account_deletion_requests r),(SELECT requests FROM deletion_eligibility_before),'wrapper leaves request rows untouched');
SELECT is((SELECT jsonb_agg(to_jsonb(s) ORDER BY user_id) FROM private.account_deletion_call_slots s),(SELECT slots FROM deletion_eligibility_before),'wrapper leaves call slots untouched');
SELECT is((SELECT to_jsonb(a) FROM public.account_deletion_admission a WHERE id=1),(SELECT admission FROM deletion_eligibility_before),'wrapper leaves admission untouched');
SET LOCAL ROLE service_role;
SELECT is((SELECT public.pf_deletion_eligibility(user_id,call_id) FROM deletion_fixture WHERE label='own'),NULL::text,'service role executes the eligibility wrapper');
RESET ROLE;

-- OD-1 orphan purge: only non-null user ids with no Auth user are removed.
CREATE TEMP TABLE deletion_purge(orphan uuid NOT NULL DEFAULT gen_random_uuid());
INSERT INTO deletion_purge DEFAULT VALUES;
INSERT INTO auth.flow_state(id,user_id,auth_code,provider_type,authentication_method)
 SELECT orphan,gen_random_uuid(),'pf-test-'||orphan::text,'email','recovery' FROM deletion_purge;
CREATE FUNCTION pg_temp.deletion_purge_unfiltered() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
 DELETE FROM auth.flow_state WHERE user_id IS NOT NULL; GET DIAGNOSTICS n=ROW_COUNT; RETURN n;
END $$;
-- Runs a purge candidate on the fixture rows, reports whether it kept exactly the right ones, rolls back.
CREATE FUNCTION pg_temp.deletion_purge_probe(candidate text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE good boolean;
BEGIN
 BEGIN
  EXECUTE 'SELECT '||candidate;
  good:=NOT EXISTS(SELECT 1 FROM auth.flow_state WHERE id=(SELECT orphan FROM deletion_purge))
   AND (SELECT count(*) FROM auth.flow_state WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS NOT NULL))=2
   AND EXISTS(SELECT 1 FROM auth.flow_state WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS NULL));
  RAISE EXCEPTION 'PF_TEST_ROLLBACK';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'PF_TEST_ROLLBACK' THEN RAISE; END IF;
 END;
 RETURN good;
END $$;
SELECT ok(pg_temp.deletion_purge_probe('private.purge_orphan_flow_states()'),'purge removes the orphan and keeps living-user and null-user rows');
SELECT ok(NOT pg_temp.deletion_purge_probe('pg_temp.deletion_purge_unfiltered()'),'sensitivity: a purge without the NOT EXISTS filter fails the probe');
CREATE TEMP TABLE deletion_purge_expected AS SELECT count(*) AS n FROM auth.flow_state f
 WHERE f.user_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=f.user_id);
SELECT is(private.purge_orphan_flow_states(),(SELECT n FROM deletion_purge_expected)::integer,'purge returns the number of orphan rows it deleted');
SELECT is((SELECT count(*) FROM auth.flow_state WHERE id=(SELECT orphan FROM deletion_purge)),0::bigint,'orphan flow row is gone');
SELECT is((SELECT count(*) FROM auth.flow_state WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS NOT NULL)),2::bigint,'living-user flow rows survive the purge');
SELECT is((SELECT count(*) FROM auth.flow_state WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS NULL)),1::bigint,'null-user flow row survives the purge');
SELECT is(private.purge_orphan_flow_states(),0::integer,'a second purge finds nothing');
CREATE FUNCTION pg_temp.deletion_purge_scheduled() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
 IF to_regclass('cron.job') IS NULL THEN RETURN true; END IF; -- pg_cron unavailable: the function is what is checked
 EXECUTE $q$SELECT count(*) FROM cron.job WHERE jobname='pf_purge_orphan_flow_states' AND schedule='0 * * * *'
  AND command='SELECT private.purge_orphan_flow_states()'$q$ INTO n;
 RETURN n=1;
END $$;
SELECT ok(pg_temp.deletion_purge_scheduled(),'orphan purge is scheduled exactly once hourly when pg_cron is installed');

-- The sixth admission is rate-limited BEFORE pending/ticket checks; no refusal counts.
SELECT lives_ok($$SELECT pg_temp.deletion_start('rate')$$,'rate fixture starts independently');
DO $$DECLARE f deletion_fixture%ROWTYPE; i int; BEGIN
 FOR i IN 2..5 LOOP
  SELECT * INTO f FROM deletion_fixture WHERE label='rate';
  PERFORM public.pf_deletion_fence_own(f.user_id,f.request_id);
  PERFORM pg_temp.deletion_start('rate');
 END LOOP;
END $$;
SELECT throws_ok($$SELECT public.pf_deletion_admit(user_id,ticket,call_id) FROM deletion_fixture WHERE label='rate'$$,'P0001','PF_DELETION_RATE_LIMITED','limit precedes pending-generation rejection');
SELECT is((SELECT attempts FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate')),5,'refused admission is not counted');
SELECT lives_ok($$SELECT public.pf_deletion_fence_own(user_id,request_id) FROM deletion_fixture WHERE label='rate'$$,'rate limit does not refuse internal fence');
UPDATE deletion_fixture f SET ticket=(SELECT t.ticket FROM public.pf_deletion_issue_ticket(f.user_id,f.call_id) t) WHERE label='rate';
SELECT throws_ok($$SELECT public.pf_deletion_admit(user_id,ticket,call_id) FROM deletion_fixture WHERE label='rate'$$,'P0001','PF_DELETION_RATE_LIMITED','sixth fenced admission also rejects');
SELECT is((SELECT ticket FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate')),(SELECT ticket FROM deletion_fixture WHERE label='rate'),'rate refusal preserves ticket');
UPDATE public.account_deletion_requests SET attempts_window_start=clock_timestamp()-interval '25 hours' WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate');
SELECT lives_ok($$UPDATE deletion_fixture SET request_id=public.pf_deletion_admit(user_id,ticket,call_id) WHERE label='rate'$$,'24-hour window permits next admission');
SELECT is((SELECT attempts FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='rate')),1,'new rate window resets count');
UPDATE public.account_deletion_admission SET paused=true WHERE id=1;
SELECT is((SELECT public.pf_deletion_operator_fence(user_id) FROM deletion_fixture WHERE label='rate'),(SELECT request_id FROM deletion_fixture WHERE label='rate'),'operator drain works while paused and returns pending generation');
SELECT lives_ok($$SELECT public.pf_deletion_fence_own(user_id,request_id) FROM deletion_fixture WHERE label='own'$$,'own fence also works while paused');
UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
SELECT lives_ok($$SELECT pg_temp.deletion_start('own')$$,'final deletion has a current ticket/generation');

-- Exact cleanup failure must roll back Auth deletion, cascades, request and slot.
CREATE FUNCTION pg_temp.deletion_reject_flow_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF OLD.user_id=(SELECT user_id FROM deletion_fixture WHERE label='own') THEN RAISE EXCEPTION USING ERRCODE='XX001',MESSAGE='test cleanup rejected'; END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER pf_test_deletion_cleanup BEFORE DELETE ON auth.flow_state FOR EACH ROW EXECUTE FUNCTION pg_temp.deletion_reject_flow_cleanup();
CREATE TEMP TABLE deletion_own_before AS SELECT
 (SELECT to_jsonb(u) FROM auth.users u WHERE id=f.user_id) AS auth_user,
 (SELECT to_jsonb(p) FROM public.profiles p WHERE id=f.user_id) AS profile,
 (SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=f.household_id) AS household,
 (SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.pantry_household_members m WHERE household_id=f.household_id) AS members,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.pantry_items p WHERE household_id=f.household_id) AS pantry,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM public.pantry_shopping_items s WHERE household_id=f.household_id) AS shopping,
 (SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=f.user_id) AS request,
 (SELECT to_jsonb(s) FROM private.account_deletion_call_slots s WHERE user_id=f.user_id) AS slot
 FROM deletion_fixture f WHERE label='own';
ALTER TABLE deletion_own_before ALTER COLUMN household SET NOT NULL,ALTER COLUMN members SET NOT NULL,ALTER COLUMN pantry SET NOT NULL,ALTER COLUMN shopping SET NOT NULL,ALTER COLUMN auth_user SET NOT NULL,ALTER COLUMN profile SET NOT NULL,ALTER COLUMN request SET NOT NULL,ALTER COLUMN slot SET NOT NULL;
SELECT throws_ok($$SELECT public.pf_delete_own_account(user_id,request_id,call_id) FROM deletion_fixture WHERE label='own'$$,'XX001','test cleanup rejected','flow cleanup failure aborts entire deletion');
SELECT is((SELECT to_jsonb(u) FROM auth.users u WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='own')),(SELECT auth_user FROM deletion_own_before),'cleanup failure restores Auth user');
SELECT is((SELECT to_jsonb(p) FROM public.profiles p WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='own')),(SELECT profile FROM deletion_own_before),'cleanup failure restores cascaded profile');
SELECT is((SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),(SELECT request FROM deletion_own_before),'cleanup failure restores pending request generation');
SELECT is((SELECT to_jsonb(s) FROM private.account_deletion_call_slots s WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),(SELECT slot FROM deletion_own_before),'cleanup failure restores deleted no-FK call slot');
SELECT is((SELECT count(*) FROM auth.flow_state WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),1::bigint,'failed cleanup retains own flow state');

SELECT is((SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=(SELECT household_id FROM deletion_fixture WHERE label='own')),(SELECT household FROM deletion_own_before),'cleanup failure restores household');
SELECT is((SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.pantry_household_members m WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),(SELECT members FROM deletion_own_before),'cleanup failure restores memberships');
SELECT is((SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.pantry_items p WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),(SELECT pantry FROM deletion_own_before),'cleanup failure restores pantry');
SELECT is((SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM public.pantry_shopping_items s WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),(SELECT shopping FROM deletion_own_before),'cleanup failure restores shopping');

DROP TRIGGER pf_test_deletion_cleanup ON auth.flow_state;
SELECT is((SELECT public.pf_delete_own_account(user_id,request_id,call_id) FROM deletion_fixture WHERE label='own'),'deleted','current eligible generation deletes atomically');
SELECT is((SELECT count(*) FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='own')),0::bigint,'Auth user removed');

SELECT is((SELECT count(*) FROM public.profiles WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='own')),0::bigint,'own profile removed');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE id=(SELECT household_id FROM deletion_fixture WHERE label='own')),0::bigint,'own household removed');
SELECT is((SELECT count(*) FROM public.pantry_household_members WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),0::bigint,'own membership removed');
SELECT is((SELECT count(*) FROM public.pantry_items WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),0::bigint,'own pantry removed');
SELECT is((SELECT count(*) FROM public.pantry_shopping_items WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='own')),0::bigint,'own shopping removed');

SELECT is((SELECT count(*) FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),0::bigint,'request row cascades');
SELECT is((SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),0::bigint,'own call slot deleted atomically');
SELECT is((SELECT count(*) FROM auth.flow_state WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='own')),0::bigint,'exact own flow states removed');
SELECT is((SELECT kind FROM public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='own'))),'account_gone','claim creates no state for deleted user');
SELECT is((SELECT public.pf_deletion_fence_own(user_id,request_id) FROM deletion_fixture WHERE label='own'),'gone','own fence missing row never invents committed generation');
SELECT throws_ok($$SELECT public.pf_deletion_operator_fence(user_id) FROM deletion_fixture WHERE label='own'$$,'P0001','PF_DELETION_ACCOUNT_GONE','ensure-row translates only exact user-FK violation');

-- No-request administrative path preserves legacy behavior and clears live slot.
UPDATE deletion_fixture SET call_id=c.call_id FROM LATERAL public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='admin')) c WHERE label='admin';

CREATE FUNCTION pg_temp.deletion_admin_rollback() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE f deletion_fixture%ROWTYPE;
BEGIN
 SELECT * INTO f FROM deletion_fixture WHERE label='admin';
 BEGIN
  DELETE FROM auth.users WHERE id=f.user_id;
  IF EXISTS(SELECT 1 FROM private.account_deletion_call_slots WHERE user_id=f.user_id) THEN RAISE EXCEPTION 'slot remained'; END IF;
  RAISE EXCEPTION 'force admin rollback';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'force admin rollback' THEN RAISE; END IF;
 END;
 RETURN EXISTS(SELECT 1 FROM auth.users WHERE id=f.user_id) AND EXISTS(SELECT 1 FROM private.account_deletion_call_slots WHERE user_id=f.user_id AND call_id=f.call_id);
END $$;
SELECT ok(pg_temp.deletion_admin_rollback(),'aborted Admin deletion restores Auth user and exact slot together');

SELECT lives_ok($$DELETE FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='admin')$$,'never-requested Admin fixture remains deletable');
SELECT is((SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='admin')),0::bigint,'Admin deletion clears its exact slot');
SELECT is((SELECT to_jsonb(s) FROM private.account_deletion_call_slots s WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='foreign')),(SELECT slot FROM deletion_foreign_before),'foreign call slot unchanged');
SELECT is((SELECT to_jsonb(p) FROM public.profiles p WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='foreign')),(SELECT profile FROM deletion_foreign_before),'foreign profile and premium flag unchanged');
SELECT is((SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=(SELECT household_id FROM deletion_fixture WHERE label='foreign')),(SELECT household FROM deletion_foreign_before),'foreign household unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(m) ORDER BY id) FROM public.pantry_household_members m WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='foreign')),(SELECT members FROM deletion_foreign_before),'foreign memberships unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(p) ORDER BY id) FROM public.pantry_items p WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='foreign')),(SELECT pantry FROM deletion_foreign_before),'foreign pantry unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM public.pantry_shopping_items s WHERE household_id=(SELECT household_id FROM deletion_fixture WHERE label='foreign')),(SELECT shopping FROM deletion_foreign_before),'foreign shopping unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(s) ORDER BY id) FROM auth.flow_state s WHERE id IN (SELECT id FROM deletion_flow WHERE user_id IS DISTINCT FROM (SELECT user_id FROM deletion_fixture WHERE label='own'))),(SELECT flows FROM deletion_foreign_before),'foreign and null-user flow rows unchanged');

-- Deletion-aware teardown (tests/integration/deletion-teardown.ts): a leftover request row is removed
-- through the protocol, never by deleting rows or disabling the trigger. The DO body below must equal
-- deletionTeardownBody() verbatim (a node test enforces this).
SELECT lives_ok($$SELECT pg_temp.deletion_start('teardown')$$,'teardown fixture holds a pending request row');
SELECT lives_ok($$SELECT public.pf_deletion_fence_own(user_id,request_id) FROM deletion_fixture WHERE label='teardown'$$,'teardown fixture row is left fenced like a failed attempt');
UPDATE public.account_deletion_admission SET paused=true WHERE id=1;
SELECT throws_ok($$DELETE FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='teardown')$$,'P0001','PF_DELETION_USE_FUNCTION','plain deletion of a user with a request row stays refused');
SELECT lives_ok($teardown$DO $$
DECLARE
 v_user uuid := (SELECT user_id FROM deletion_fixture WHERE label='teardown');
 v_request uuid := pg_catalog.gen_random_uuid();
 v_paused boolean;
BEGIN
 -- Admission is flipped only inside this transaction and restored before it commits.
 SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;
 UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
 UPDATE public.account_deletion_requests SET state='pending',request_id=v_request,
  started_at=pg_catalog.clock_timestamp(),ticket=NULL WHERE user_id=v_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'teardown: no request row for user'; END IF;
 PERFORM private.delete_own_account(v_user,v_request);
 UPDATE public.account_deletion_admission SET paused=v_paused WHERE id=1;
END $$;$teardown$,'teardown protocol deletes the user while deletion stays paused');
SELECT is((SELECT count(*) FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='teardown')),0::bigint,'teardown removed the Auth user');
SELECT is((SELECT count(*) FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='teardown')),0::bigint,'teardown request row went by FK cascade');
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'teardown leaves admission paused');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE id=(SELECT household_id FROM deletion_fixture WHERE label='teardown')),0::bigint,'teardown removed the household');
SELECT is((SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='pf_guard_account_deletion' AND tgenabled='O'),1::bigint,'guard trigger is still enabled');
SELECT throws_ok($$SELECT private.delete_own_account(user_id,gen_random_uuid()) FROM deletion_fixture WHERE label='foreign'$$,'P0001','PF_DELETION_PAUSED','paused admission still blocks ordinary deletion after teardown');

-- Operator deletion on request (operator guide section 7). g is chosen before the transaction (the
-- intent names it); the DO text below is the guide's procedure with both placeholders filled in
-- (a node test, operator-guide-procedure.test.cjs, keeps the guide and this helper in step).
-- Throwaway fixtures only: pf_deletion_operator_fence creates a row for a user that has none.
INSERT INTO deletion_fixture(label) VALUES('op_ok'),('op_inel'),('op_open'),('op_bar'),('op_rem');
INSERT INTO auth.users(id,email) SELECT user_id,'pf.test.deletion.'||user_id::text||'@example.com' FROM deletion_fixture WHERE label LIKE 'op\_%';
UPDATE deletion_fixture f SET household_id=h.id,request_id=gen_random_uuid() FROM public.pantry_households h WHERE h.owner_id=f.user_id AND f.label LIKE 'op\_%';
DO $$BEGIN PERFORM public.pf_deletion_operator_fence(user_id) FROM deletion_fixture WHERE label LIKE 'op\_%'; END $$; -- row while paused, like /status
UPDATE deletion_fixture SET call_id=c.call_id FROM LATERAL public.pf_deletion_call_claim((SELECT user_id FROM deletion_fixture WHERE label='op_ok')) c WHERE label='op_ok'; -- live lease
CREATE FUNCTION pg_temp.deletion_operator_sql(who text) RETURNS text LANGUAGE sql AS $f$
 SELECT format($op$DO $$
DECLARE
 v_user uuid := %L::uuid;
 v_request uuid := %L::uuid;
 v_paused boolean;
BEGIN
 -- Marker first, so step 6 finds this backend while it waits on any lock below.
 PERFORM pg_catalog.set_config('application_name', 'pf-operator-' || v_request::text, true);
 -- Admission is flipped only inside this transaction and restored before it commits.
 SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;
 UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
 UPDATE public.account_deletion_requests SET state='pending',request_id=v_request,
  started_at=pg_catalog.clock_timestamp(),ticket=NULL WHERE user_id=v_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'operator deletion: no request row for user'; END IF;
 PERFORM private.delete_own_account(v_user,v_request);
 UPDATE public.account_deletion_admission SET paused=v_paused WHERE id=1;
 IF (SELECT paused FROM public.account_deletion_admission WHERE id=1) IS DISTINCT FROM v_paused THEN
  RAISE EXCEPTION 'operator deletion: barrier value differs from the value read at the start';
 END IF;
 IF EXISTS (SELECT 1 FROM auth.users WHERE id=v_user) THEN
  RAISE EXCEPTION 'operator deletion: user still exists after the delete';
 END IF;
END $$;$op$,user_id,request_id) FROM deletion_fixture WHERE label=who $f$;
SELECT lives_ok(pg_temp.deletion_operator_sql('op_ok'),'operator deletion while paused commits the deletion and leaves the barrier paused');
-- lives_ok runs the block in a subtransaction that was released, so the is_local marker lasts to the end of this test transaction.
SELECT is(current_setting('application_name'),'pf-operator-'||(SELECT request_id::text FROM deletion_fixture WHERE label='op_ok'),'operator block sets the pf-operator-<g> marker');
SELECT is((SELECT count(*) FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='op_ok')),0::bigint,'operator deletion removed the Auth user');
SELECT is((SELECT count(*) FROM public.account_deletion_requests WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='op_ok')),0::bigint,'operator deletion request row went by FK cascade');
SELECT is((SELECT count(*) FROM private.account_deletion_call_slots WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='op_ok')),0::bigint,'operator deletion needs no lease and clears the live slot');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE id=(SELECT household_id FROM deletion_fixture WHERE label='op_ok')),0::bigint,'operator deletion removed the household');
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'operator deletion leaves admission paused');
SELECT is((SELECT count(*) FROM pg_trigger WHERE tgrelid='auth.users'::regclass AND tgname='pf_guard_account_deletion' AND tgenabled='O'),1::bigint,'guard trigger is still enabled after operator deletion');

INSERT INTO public.pantry_households(owner_id) SELECT user_id FROM deletion_fixture WHERE label='op_inel'; -- multiple_households
CREATE TEMP TABLE deletion_op_before AS SELECT
 (SELECT to_jsonb(u) FROM auth.users u WHERE id=f.user_id) AS auth_user,
 (SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=f.user_id) AS request
 FROM deletion_fixture f WHERE label='op_inel';
ALTER TABLE deletion_op_before ALTER COLUMN auth_user SET NOT NULL,ALTER COLUMN request SET NOT NULL;
SELECT throws_ok(pg_temp.deletion_operator_sql('op_inel'),'P0001','PF_DELETION_INELIGIBLE','operator deletion while paused that fails eligibility rolls back and leaves the barrier paused');
-- throws_ok's subtransaction rolled back the failed block's marker (the earlier op_ok marker is what remains).
SELECT isnt(current_setting('application_name'),'pf-operator-'||(SELECT request_id::text FROM deletion_fixture WHERE label='op_inel'),'failed operator block leaves no pf-operator-<g> marker of its own');
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'failed operator deletion leaves admission paused');
SELECT is((SELECT to_jsonb(u) FROM auth.users u WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='op_inel')),(SELECT auth_user FROM deletion_op_before),'failed operator deletion keeps the Auth user');
SELECT is((SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='op_inel')),(SELECT request FROM deletion_op_before),'failed operator deletion keeps the fenced row, its generation and its counter');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE owner_id=(SELECT user_id FROM deletion_fixture WHERE label='op_inel')),2::bigint,'failed operator deletion keeps both households');

UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
SELECT lives_ok(pg_temp.deletion_operator_sql('op_open'),'operator deletion succeeds when the barrier was open');
SELECT is((SELECT count(*) FROM auth.users WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='op_open')),0::bigint,'operator deletion with an open barrier removed the Auth user');
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),false,'the barrier value is restored to its previous value, also when it was false');
SELECT throws_ok(pg_temp.deletion_operator_sql('op_inel'),'P0001','PF_DELETION_INELIGIBLE','failed operator deletion with an open barrier still rolls back');
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),false,'failed operator deletion leaves an open barrier open');
-- One-file rule (guide section 7 step 5): the file is exactly one top-level DO statement (locally the CLI refuses
-- more than one statement per file; with --remote the file goes as one Management API query, handling of several
-- statements unverified; one DO statement is one transaction on both paths), and the marker and the post-checks live inside the block,
-- so a failed check rolls back the deletion, the barrier flip and the marker together. Each failing case
-- must leave the graph, the request row and the barrier exactly as they were.
CREATE TEMP TABLE deletion_op_snap AS SELECT f.label,
 (SELECT to_jsonb(u) FROM auth.users u WHERE id=f.user_id) AS auth_user,
 (SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=f.user_id) AS request,
 (SELECT count(*) FROM public.pantry_households WHERE owner_id=f.user_id) AS households,
 (SELECT paused FROM public.account_deletion_admission WHERE id=1) AS paused
 FROM deletion_fixture f WHERE label IN ('op_bar','op_rem');
UPDATE public.account_deletion_admission SET paused=true WHERE id=1;
-- Test-only: a restore of the barrier to true is overwritten, so the read-back differs from v_paused.
CREATE FUNCTION pg_temp.op_barrier_drift() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.paused := false; RETURN NEW; END $$;
CREATE TRIGGER op_barrier_drift BEFORE UPDATE ON public.account_deletion_admission FOR EACH ROW WHEN (NEW.paused) EXECUTE FUNCTION pg_temp.op_barrier_drift();
SELECT throws_ok(pg_temp.deletion_operator_sql('op_bar'),'P0001','operator deletion: barrier value differs from the value read at the start','one-file block raises when the barrier read-back differs');
DROP TRIGGER op_barrier_drift ON public.account_deletion_admission;
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'barrier-drift failure rolled the barrier back to paused');
SELECT is((SELECT to_jsonb(u) FROM auth.users u WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='op_bar')),(SELECT auth_user FROM deletion_op_snap WHERE label='op_bar'),'barrier-drift failure keeps the Auth user');
SELECT is((SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='op_bar')),(SELECT request FROM deletion_op_snap WHERE label='op_bar'),'barrier-drift failure keeps the request row and its generation');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE owner_id=(SELECT user_id FROM deletion_fixture WHERE label='op_bar')),(SELECT households FROM deletion_op_snap WHERE label='op_bar'),'barrier-drift failure keeps the household');
-- Test-only: the Auth delete is swallowed, so the user would remain after the delete.
CREATE FUNCTION pg_temp.op_keep_user() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RETURN NULL; END $$;
CREATE TRIGGER zz_op_keep_user BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION pg_temp.op_keep_user();
SELECT throws_ok(pg_temp.deletion_operator_sql('op_rem'),'P0001','operator deletion: user still exists after the delete','one-file block raises when the user would remain');
DROP TRIGGER zz_op_keep_user ON auth.users;
SELECT is((SELECT paused FROM public.account_deletion_admission WHERE id=1),true,'user-remains failure rolled the barrier back to paused');
SELECT is((SELECT to_jsonb(u) FROM auth.users u WHERE id=(SELECT user_id FROM deletion_fixture WHERE label='op_rem')),(SELECT auth_user FROM deletion_op_snap WHERE label='op_rem'),'user-remains failure keeps the Auth user');
SELECT is((SELECT to_jsonb(r) FROM public.account_deletion_requests r WHERE user_id=(SELECT user_id FROM deletion_fixture WHERE label='op_rem')),(SELECT request FROM deletion_op_snap WHERE label='op_rem'),'user-remains failure keeps the request row and its generation');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE owner_id=(SELECT user_id FROM deletion_fixture WHERE label='op_rem')),(SELECT households FROM deletion_op_snap WHERE label='op_rem'),'user-remains failure keeps the household');
UPDATE public.account_deletion_admission SET paused=true WHERE id=1;
SELECT * FROM finish();
ROLLBACK;
-- Real unsupported-isolation acceptance requires separate connections/transactions:
-- BEGIN ISOLATION LEVEL REPEATABLE READ; -- then repeat with SERIALIZABLE
-- SELECT public.pf_delete_own_account(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());
-- Must return SQLSTATE P0001 / PF_DELETION_UNSUPPORTED_ISOLATION BEFORE gate lookup.
-- ROLLBACK; Runtime owner executes these under the shared local-stack lock.
