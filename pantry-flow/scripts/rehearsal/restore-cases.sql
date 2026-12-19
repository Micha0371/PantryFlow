-- SQL shapes of the restore rehearsal (KAN-67 task C). Sections are read with sqlSection; :u is a validated UUID.

-- @@ pending
-- The state of an intent that was sent but whose deletion has not run: fence, then a new pending generation
-- (the operator shape of 00007-pending in seed.sql). Nothing is deleted and no process is killed.
SELECT public.pf_deletion_operator_fence(:'u'::uuid);
UPDATE public.account_deletion_requests
SET state = 'pending', request_id = gen_random_uuid(), started_at = clock_timestamp(), ticket = NULL
WHERE user_id = :'u'::uuid;

-- @@ request
SELECT request_id FROM public.account_deletion_requests WHERE user_id = :'u'::uuid AND state = 'pending';

-- @@ present
SELECT count(*) FROM auth.users WHERE id = :'u'::uuid;

-- @@ own-counts
-- "pantry rows,shopping rows,all pantry rows,all shopping rows" for the households :u belongs to, and in total.
SELECT (SELECT count(*) FROM public.pantry_items WHERE household_id IN (SELECT household_id FROM public.pantry_household_members WHERE user_id = :'u'::uuid))
  || ',' || (SELECT count(*) FROM public.pantry_shopping_items WHERE household_id IN (SELECT household_id FROM public.pantry_household_members WHERE user_id = :'u'::uuid))
  || ',' || (SELECT count(*) FROM public.pantry_items)
  || ',' || (SELECT count(*) FROM public.pantry_shopping_items);

-- @@ own-households
SELECT household_id FROM public.pantry_household_members WHERE user_id = :'u'::uuid;

-- @@ auth-counts
-- "users,identities,sessions,refresh_tokens,one_time_tokens,mfa_amr_claims,flow_state,oauth_authorizations".
SELECT (SELECT count(*) FROM auth.users)
  || ',' || (SELECT count(*) FROM auth.identities)
  || ',' || (SELECT count(*) FROM auth.sessions)
  || ',' || (SELECT count(*) FROM auth.refresh_tokens)
  || ',' || (SELECT count(*) FROM auth.one_time_tokens)
  || ',' || (SELECT count(*) FROM auth.mfa_amr_claims)
  || ',' || (SELECT count(*) FROM auth.flow_state)
  || ',' || (SELECT count(*) FROM auth.oauth_authorizations);

-- @@ banned
-- How many of the given users exist and are banned for good.
SELECT count(*) FILTER (WHERE banned_until > now() + interval '50 years') || ',' || count(*) FROM auth.users WHERE id = ANY(:'ids'::uuid[]);

-- @@ paused
SELECT paused FROM public.account_deletion_admission WHERE id = 1;

-- @@ ledger-exists
SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL;

-- @@ ledger-versions
SELECT coalesce(jsonb_agg(version ORDER BY version), '[]'::jsonb)::text FROM supabase_migrations.schema_migrations;

-- @@ cron-exists
SELECT to_regclass('cron.job') IS NOT NULL;

-- @@ cron-state
SELECT (count(*) = 1) FROM cron.job WHERE jobname = 'pf_purge_orphan_flow_states';

-- @@ cron-schedule
-- Exactly the statements migration 00007 uses (unschedule first, then schedule).
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'pf_purge_orphan_flow_states';
SELECT cron.schedule('pf_purge_orphan_flow_states', '0 * * * *', 'SELECT private.purge_orphan_flow_states()');
