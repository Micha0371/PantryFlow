-- Step 11 (B3 re-registration rehearsal, OD-B7): read-only counts for one account. Returns counts,
-- UUIDs and timestamps only; never auth codes, code challenges, provider tokens, emails or item names.
WITH p AS (SELECT '__USER__'::uuid AS u, NULLIF('__HOUSEHOLD__', 'none')::uuid AS h),
hh AS (
  SELECT id FROM public.pantry_households, p WHERE owner_id = p.u
  UNION SELECT household_id FROM public.pantry_household_members, p WHERE user_id = p.u
  UNION SELECT h FROM p WHERE h IS NOT NULL
)
SELECT 'auth.users' AS entity, (SELECT count(*) FROM auth.users, p WHERE id::text = p.u::text)::text AS value
UNION ALL SELECT 'auth.users.email_confirmed', (SELECT count(*) FROM auth.users, p WHERE id::text = p.u::text AND email_confirmed_at IS NOT NULL)::text
UNION ALL SELECT 'auth.users.created_at', (SELECT min(created_at)::text FROM auth.users, p WHERE id::text = p.u::text)
UNION ALL SELECT 'auth.identities', (SELECT count(*) FROM auth.identities, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'auth.sessions', (SELECT count(*) FROM auth.sessions, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'auth.refresh_tokens', (SELECT count(*) FROM auth.refresh_tokens, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'auth.one_time_tokens', (SELECT count(*) FROM auth.one_time_tokens, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'auth.mfa_factors', (SELECT count(*) FROM auth.mfa_factors, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'public.profiles', (SELECT count(*) FROM public.profiles, p WHERE id = p.u)::text
UNION ALL SELECT 'households', (SELECT coalesce(string_agg(id::text, ',' ORDER BY id), '') FROM hh)
UNION ALL SELECT 'public.pantry_households', (SELECT count(*) FROM public.pantry_households WHERE id IN (SELECT id FROM hh))::text
UNION ALL SELECT 'public.pantry_household_members', (SELECT count(*) FROM public.pantry_household_members WHERE household_id IN (SELECT id FROM hh))::text
UNION ALL SELECT 'members.of_user', (SELECT count(*) FROM public.pantry_household_members, p WHERE user_id = p.u)::text
UNION ALL SELECT 'public.pantry_items', (SELECT count(*) FROM public.pantry_items WHERE household_id IN (SELECT id FROM hh))::text
UNION ALL SELECT 'public.pantry_shopping_items', (SELECT count(*) FROM public.pantry_shopping_items WHERE household_id IN (SELECT id FROM hh))::text
UNION ALL SELECT 'auth.flow_state', (SELECT count(*) FROM auth.flow_state, p WHERE user_id::text = p.u::text)::text
UNION ALL SELECT 'auth.flow_state.rows', (SELECT coalesce(string_agg(concat_ws(' ',
    'created=' || created_at::text, 'updated=' || updated_at::text, 'method=' || authentication_method::text,
    'provider=' || provider_type::text, 'code_issued=' || (auth_code_issued_at IS NOT NULL)::text), ' | ' ORDER BY created_at), '')
  FROM auth.flow_state, p WHERE user_id::text = p.u::text)
UNION ALL SELECT 'auth.flow_state.total', (SELECT count(*) FROM auth.flow_state)::text
UNION ALL SELECT 'read_at', now()::text
