-- PantryFlow hosted read-only catalog read for the deletion design (KAN-57, package I-a, task 3).
-- FV-B3 (auth-schema FKs), FV-B1 / FV-B9 / FV-B10 by privileges, hosted timeouts for FV-B8.
-- Catalog only: no user rows, no keys, no settings outside the named timeout and schema keys.
-- Run: db query --remote=oiqteedkfwmcertgxqga --read-only --workdir <isolated> --file <absolute path> --output-format json
select check_id, item, value from (

  -- FV-B3: every foreign key that references auth.users, auth.sessions or auth.mfa_factors (the second hop:
  -- refresh tokens and AMR claims hang off sessions, challenges off factors), with its ON DELETE action
  select 'FV-B3 fk to ' || con.confrelid::regclass::text as check_id,
         n.nspname || '.' || c.relname || ' (' || con.conname || ')' as item,
         case con.confdeltype when 'c' then 'CASCADE' when 'n' then 'SET NULL' when 'r' then 'RESTRICT'
                              when 'a' then 'NO ACTION' when 'd' then 'SET DEFAULT' end as value
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where con.contype = 'f'
    and con.confrelid in ('auth.users'::regclass, 'auth.sessions'::regclass, 'auth.mfa_factors'::regclass)

  union all
  -- FV-B3: foreign keys on auth.flow_state (expected: none to auth.users)
  select 'FV-B3 fk on auth.flow_state', coalesce(string_agg(con.conname, ', '), 'none'), count(*)::text
  from pg_constraint con
  where con.contype = 'f' and con.conrelid = 'auth.flow_state'::regclass

  union all
  -- Auth schema migration level (parity with local v2.198.0)
  select 'Auth schema migration', 'max(version)', max(version)::text from auth.schema_migrations

  union all
  -- FV-B1: owner of auth.users and the privileges of postgres on it
  select 'FV-B1 owner', 'auth.users', pg_get_userbyid(relowner)::text from pg_class where oid = 'auth.users'::regclass
  union all
  select 'FV-B1 privilege', 'postgres TRIGGER on auth.users', has_table_privilege('postgres', 'auth.users', 'TRIGGER')::text
  union all
  select 'FV-B1 existing trigger', t.tgname, t.tgfoid::regprocedure::text
  from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal

  union all
  -- FV-B9: can a postgres-owned function delete from auth.users
  select 'FV-B9 privilege', 'postgres DELETE on auth.users', has_table_privilege('postgres', 'auth.users', 'DELETE')::text
  union all
  select 'FV-B9 privilege', 'postgres SELECT on auth.users', has_table_privilege('postgres', 'auth.users', 'SELECT')::text
  union all
  select 'FV-B9 privilege', 'postgres USAGE on schema auth', has_schema_privilege('postgres', 'auth', 'USAGE')::text
  union all
  select 'FV-B9 privilege', 'postgres CREATE on database', has_database_privilege('postgres', current_database(), 'CREATE')::text
  union all
  select 'FV-B9 role', 'postgres ' || a.attr, a.val
  from pg_roles r,
       lateral (values ('rolsuper', r.rolsuper::text), ('rolbypassrls', r.rolbypassrls::text),
                       ('member of supabase_auth_admin', pg_has_role('postgres', 'supabase_auth_admin', 'MEMBER')::text)) a(attr, val)
  where r.rolname = 'postgres'
  union all
  select 'FV-B9 schema private', 'exists / owner',
         coalesce((select pg_get_userbyid(nspowner)::text from pg_namespace where nspname = 'private'), 'absent')
  union all
  select 'FV-B9 existing objects', 'public relations or functions named account_deletion% / pf_delet%',
         (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname like 'account_deletion%')::text || ' relations, ' ||
         (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.proname like 'pf_delet%')::text || ' functions'

  union all
  -- FV-B10 and FV-B8: role-level timeouts and exposed-schema setting (only these keys)
  select 'FV-B8/B10 role setting', r.rolname, s.setting
  from pg_roles r, lateral unnest(r.rolconfig) s(setting)
  where r.rolname in ('authenticator', 'anon', 'authenticated', 'service_role', 'postgres')
    and split_part(s.setting, '=', 1) in ('statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout', 'pgrst.db_schemas')
  union all
  select 'FV-B8/B10 database setting', coalesce(pg_get_userbyid(d.setrole)::text, 'all roles'), s.setting
  from pg_db_role_setting d, lateral unnest(d.setconfig) s(setting)
  where d.setdatabase = (select oid from pg_database where datname = current_database())
    and split_part(s.setting, '=', 1) in ('statement_timeout', 'lock_timeout', 'idle_in_transaction_session_timeout', 'pgrst.db_schemas')

  union all
  -- Spec §2 item 4: default privileges in public (why explicit REVOKE from anon/authenticated is required)
  select 'Default privileges in public',
         pg_get_userbyid(d.defaclrole)::text || ' ' ||
           case d.defaclobjtype when 'r' then 'tables' when 'f' then 'functions' when 'S' then 'sequences' else d.defaclobjtype::text end,
         d.defaclacl::text
  from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace
  where n.nspname = 'public'

) r
order by check_id, item;
