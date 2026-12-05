BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT no_plan();

CREATE TEMP TABLE grant_tables(name text PRIMARY KEY);
INSERT INTO grant_tables VALUES ('profiles'),('pantry_households'),('pantry_household_members'),('pantry_items'),('pantry_shopping_items');
CREATE TEMP TABLE writable_columns(tab text, col text, privilege text, PRIMARY KEY(tab,col,privilege));
INSERT INTO writable_columns
SELECT 'profiles', unnest(ARRAY['name','language']), 'UPDATE'
UNION ALL SELECT 'pantry_items',unnest(ARRAY['household_id','name','status','category','location','created_by']),'INSERT'
UNION ALL SELECT 'pantry_items',unnest(ARRAY['name','status','category','location']),'UPDATE'
UNION ALL SELECT 'pantry_shopping_items',unnest(ARRAY['household_id','pantry_item_id','name','is_checked','created_by','category','note']),'INSERT'
UNION ALL SELECT 'pantry_shopping_items',unnest(ARRAY['pantry_item_id','name','is_checked','category','note']),'UPDATE';
CREATE TEMP TABLE grant_functions(signature text PRIMARY KEY, client_execute boolean);
INSERT INTO grant_functions VALUES
 ('public.handle_new_user()',false),('public.handle_new_profile()',false),
 ('public.set_pantry_item_updated_at()',false),('public.normalize_pantry_item_name()',false),
 ('public.prepare_shopping_item()',false),('public.pantry_trim_item_name(text)',true);

-- Effective privileges include inherited role and PUBLIC grants, independent of RLS.
-- Enumerate every PostgreSQL 17 table privilege, including MAINTAIN.
SELECT is(has_table_privilege(r.role,format('public.%I',t.name),p.privilege),
 CASE WHEN r.role='service_role' THEN true WHEN r.role='anon' THEN false
 ELSE p.privilege='SELECT' OR (p.privilege='DELETE' AND t.name IN ('pantry_items','pantry_shopping_items')) END,
 format('%s %s table %s',r.role,t.name,p.privilege))
FROM grant_tables t CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(privilege)
ORDER BY t.name,r.role,p.privilege;
SELECT is(has_column_privilege(r.role,c.oid,a.attnum,p.privilege),
 CASE WHEN r.role='service_role' THEN true WHEN r.role='anon' THEN false
 ELSE p.privilege='SELECT' OR EXISTS (SELECT 1 FROM writable_columns w WHERE w.tab=t.name AND w.col=a.attname AND w.privilege=p.privilege) END,
 format('%s %s.%s column %s',r.role,t.name,a.attname,p.privilege))
FROM grant_tables t JOIN pg_class c ON c.oid=format('public.%I',t.name)::regclass
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege)
ORDER BY t.name,a.attnum,r.role,p.privilege;

-- Clients must not delegate even their allowed operations to another role.
SELECT ok(NOT has_table_privilege(r.role,format('public.%I',t.name),p.privilege||' WITH GRANT OPTION'),
 format('%s %s cannot grant %s',r.role,t.name,p.privilege))
FROM grant_tables t CROSS JOIN unnest(ARRAY['anon','authenticated']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(privilege);
SELECT ok(NOT has_column_privilege(r.role,c.oid,a.attnum,p.privilege||' WITH GRANT OPTION'),
 format('%s %s.%s cannot grant %s',r.role,t.name,a.attname,p.privilege))
FROM grant_tables t JOIN pg_class c ON c.oid=format('public.%I',t.name)::regclass
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN unnest(ARRAY['anon','authenticated']) r(role)
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege);
SELECT ok(NOT has_function_privilege(r.role,f.signature,'EXECUTE WITH GRANT OPTION'),
 format('%s cannot grant function %s EXECUTE',r.role,f.signature))
FROM grant_functions f CROSS JOIN unnest(ARRAY['anon','authenticated']) r(role);

-- PUBLIC is an ACL pseudo-role, not a login accepted by has_*_privilege.
SELECT is((SELECT count(*) FROM grant_tables t JOIN pg_class c ON c.oid=format('public.%I',t.name)::regclass
 CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) x WHERE x.grantee=0),0::bigint,'PUBLIC has no table ACL');
SELECT is((SELECT count(*) FROM grant_tables t JOIN pg_attribute a ON a.attrelid=format('public.%I',t.name)::regclass AND a.attnum>0 AND NOT a.attisdropped
 CROSS JOIN LATERAL aclexplode(a.attacl) x WHERE x.grantee=0),0::bigint,'PUBLIC has no column ACL');
SELECT is(has_function_privilege(r.role,f.signature,'EXECUTE'),
 r.role='service_role' OR (r.role='authenticated' AND f.client_execute),
 format('%s function %s EXECUTE',r.role,f.signature))
FROM grant_functions f CROSS JOIN unnest(ARRAY['anon','authenticated','service_role']) r(role)
ORDER BY f.signature,r.role;
SELECT is((SELECT count(*) FROM grant_functions f JOIN pg_proc p ON p.oid=f.signature::regprocedure
 CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE x.grantee=0),0::bigint,'PUBLIC has no original-function EXECUTE ACL');

-- Real operations, not just catalog booleans. Keep all fixture identities private
-- to this rollback and include populated foreign data as a negative control.
CREATE TEMP TABLE grant_keys AS SELECT gen_random_uuid() AS alice,gen_random_uuid() AS bob;
INSERT INTO auth.users(id,email)
 SELECT alice,alice::text||'@grants.invalid' FROM grant_keys
 UNION ALL SELECT bob,bob::text||'@grants.invalid' FROM grant_keys;
CREATE TEMP TABLE grant_homes AS SELECT owner_id,id AS household_id FROM public.pantry_households
 WHERE owner_id IN (SELECT alice FROM grant_keys UNION ALL SELECT bob FROM grant_keys);
INSERT INTO public.pantry_items(household_id,name,created_by)
 SELECT household_id,'Grant sentinel',owner_id FROM grant_homes;
INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Grant sentinel',owner_id FROM grant_homes;
GRANT SELECT ON grant_keys,grant_homes,grant_tables,grant_functions TO authenticated,anon;

-- PostgreSQL rejects TEMP-to-permanent foreign keys before checking REFERENCES.
-- An owned permanent probe table isolates the target-table REFERENCES boundary;
-- authenticated probes hold schema USAGE only. ROLLBACK removes all.
CREATE SCHEMA kan200_reference_probe;
CREATE TABLE kan200_reference_probe.child (id uuid);
-- Ownership transfer requires the new owner to hold CREATE on the schema.
-- Remove that temporary setup privilege before any authenticated probe runs.
GRANT USAGE, CREATE ON SCHEMA kan200_reference_probe TO authenticated;
ALTER TABLE kan200_reference_probe.child OWNER TO authenticated;
REVOKE CREATE ON SCHEMA kan200_reference_probe FROM authenticated;

SET LOCAL ROLE anon;
SELECT throws_ok(format('SELECT * FROM public.%I',name),'42501',NULL,'anon SELECT denied: '||name) FROM grant_tables;
SELECT throws_ok(format('INSERT INTO public.%I DEFAULT VALUES',name),'42501',NULL,'anon INSERT denied: '||name) FROM grant_tables;
SELECT throws_ok(format('DELETE FROM public.%I',name),'42501',NULL,'anon DELETE denied: '||name) FROM grant_tables;
SELECT throws_ok(format('TRUNCATE public.%I CASCADE',name),'42501',NULL,'anon TRUNCATE denied: '||name) FROM grant_tables;
SELECT throws_ok('UPDATE public.profiles SET name=''anonymous''','42501',NULL,'anon UPDATE denied');
SELECT throws_ok('SELECT public.pantry_trim_item_name('' x '')','42501',NULL,'anon helper execution denied');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',(SELECT alice::text FROM grant_keys),true);
SELECT throws_ok(format('TRUNCATE public.%I CASCADE',name),'42501',NULL,'authenticated TRUNCATE denied: '||name) FROM grant_tables;
SELECT throws_ok(format('ALTER TABLE kan200_reference_probe.child ADD CONSTRAINT %I FOREIGN KEY (id) REFERENCES public.%I(id)','fk_'||name,name),'42501',NULL,'authenticated REFERENCES denied: '||name) FROM grant_tables;
SELECT throws_ok(format('CREATE TRIGGER forbidden_trigger BEFORE DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_pantry_item_updated_at()',name),'42501',NULL,'authenticated TRIGGER denied: '||name) FROM grant_tables;
SELECT throws_ok(format('SELECT %s',signature),'42501',NULL,'direct trigger execution denied: '||signature) FROM grant_functions WHERE NOT client_execute;
SELECT throws_ok('UPDATE public.profiles SET is_premium=true WHERE id=auth.uid()','42501',NULL,'unused premium cannot be escalated');
SELECT throws_ok('INSERT INTO public.profiles(id) VALUES(auth.uid())','42501',NULL,'client cannot create profile');
SELECT throws_ok('DELETE FROM public.profiles WHERE id=auth.uid()','42501',NULL,'client cannot bypass deletion through profile');
SELECT throws_ok('UPDATE public.pantry_households SET name=''stolen''','42501',NULL,'client cannot mutate households');
SELECT throws_ok('INSERT INTO public.pantry_households(owner_id) VALUES(auth.uid())','42501',NULL,'client cannot create households');
SELECT throws_ok('DELETE FROM public.pantry_households','42501',NULL,'client cannot delete households');
SELECT throws_ok('INSERT INTO public.pantry_household_members(household_id,user_id) SELECT household_id,auth.uid() FROM grant_homes LIMIT 1','42501',NULL,'client cannot create membership');
SELECT throws_ok('UPDATE public.pantry_household_members SET role=''owner''','42501',NULL,'client cannot rewrite membership');
SELECT throws_ok('DELETE FROM public.pantry_household_members','42501',NULL,'client cannot remove membership');
SELECT throws_ok('UPDATE public.pantry_items SET created_by=NULL','42501',NULL,'client cannot rewrite pantry attribution');
SELECT throws_ok('UPDATE public.pantry_shopping_items SET household_id=NULL','42501',NULL,'client cannot rewrite shopping ownership');
SELECT lives_ok('UPDATE public.profiles SET name=''Allowed'',language=''de'' WHERE id=auth.uid()','profile edit remains allowed');
SELECT lives_ok($q$INSERT INTO public.pantry_items(household_id,name,created_by)
 SELECT household_id,'  Allowed pantry  ',auth.uid() FROM grant_homes WHERE owner_id=auth.uid()$q$,'allowed pantry insert invokes trim trigger/check/index');
SELECT lives_ok($q$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category,note)
 SELECT household_id,'  Allowed shopping  ',auth.uid(),'dairy','ok' FROM grant_homes WHERE owner_id=auth.uid()$q$,'allowed shopping insert invokes preparation helper');
SELECT lives_ok('UPDATE public.pantry_items SET status=''low'' WHERE name=''Allowed pantry''','allowed pantry update remains available');
SELECT lives_ok('UPDATE public.pantry_shopping_items SET is_checked=true,note=''updated'' WHERE name=''Allowed shopping''','allowed shopping update remains available');
SELECT lives_ok('DELETE FROM public.pantry_items WHERE name=''Allowed pantry''','allowed pantry delete remains available');
SELECT lives_ok('DELETE FROM public.pantry_shopping_items WHERE name=''Allowed shopping''','allowed shopping delete remains available');
SELECT throws_ok($q$INSERT INTO public.pantry_items(household_id,name,created_by)
 SELECT household_id,'Foreign write',auth.uid() FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)$q$,'42501',NULL,'foreign pantry insert rejected by RLS');
SELECT throws_ok($q$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Foreign write',auth.uid() FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)$q$,'42501',NULL,'foreign shopping insert rejected by RLS');
SELECT is((SELECT count(*) FROM public.profiles WHERE id=(SELECT bob FROM grant_keys)),0::bigint,'foreign profile hidden');
SELECT is((SELECT count(*) FROM public.pantry_households WHERE owner_id=(SELECT bob FROM grant_keys)),0::bigint,'foreign household hidden');
SELECT is((SELECT count(*) FROM public.pantry_household_members WHERE user_id=(SELECT bob FROM grant_keys)),0::bigint,'foreign membership hidden');
SELECT is((SELECT count(*) FROM public.pantry_items WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys))),0::bigint,'foreign pantry read hidden');
SELECT is((SELECT count(*) FROM public.pantry_shopping_items WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys))),0::bigint,'foreign shopping read hidden');
WITH changed AS (UPDATE public.pantry_items SET name='stolen' WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)) RETURNING id)
 SELECT is((SELECT count(*) FROM changed),0::bigint,'foreign pantry update touches zero');
WITH removed AS (DELETE FROM public.pantry_shopping_items WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)) RETURNING id)
 SELECT is((SELECT count(*) FROM removed),0::bigint,'foreign shopping delete touches zero');
RESET ROLE;
SELECT is((SELECT count(*) FROM public.pantry_items WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)) AND name='Grant sentinel'),1::bigint,'foreign pantry sentinel retained');
SELECT is((SELECT count(*) FROM public.pantry_shopping_items WHERE household_id=(SELECT household_id FROM grant_homes WHERE owner_id=(SELECT bob FROM grant_keys)) AND name='Grant sentinel'),1::bigint,'foreign shopping sentinel retained');
SELECT is((SELECT is_premium FROM public.profiles WHERE id=(SELECT alice FROM grant_keys)),false,'denied escalation did not alter premium');
SELECT * FROM finish();
ROLLBACK;
