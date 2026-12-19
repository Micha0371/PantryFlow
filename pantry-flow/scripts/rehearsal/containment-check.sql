-- Read-only check after the containment step (operator guide section 5, step 4). Run it with psql against the same
-- project: psql -v ON_ERROR_STOP=1 -v selected='{uuid,uuid}' -f <this file>. It changes nothing.
-- Expected: sessions, refresh_tokens, one_time_tokens, flow_state and oauth_authorizations are 0; selected_present
-- equals selected_banned; selected_missing is empty (a selected UUID that is not in auth.users is listed, and is no
-- error by itself: it may be an account deleted before the recovery point); paused is t.
SELECT
  (SELECT count(*) FROM auth.sessions) AS sessions,
  (SELECT count(*) FROM auth.refresh_tokens) AS refresh_tokens,
  (SELECT count(*) FROM auth.one_time_tokens) AS one_time_tokens,
  (SELECT count(*) FROM auth.flow_state) AS flow_state,
  (SELECT count(*) FROM auth.oauth_authorizations) AS oauth_authorizations,
  cardinality(:'selected'::uuid[]) AS selected_total,
  (SELECT count(*) FROM auth.users WHERE id = ANY(:'selected'::uuid[])) AS selected_present,
  (SELECT count(*) FROM auth.users WHERE id = ANY(:'selected'::uuid[]) AND banned_until > now()) AS selected_banned,
  (SELECT paused FROM public.account_deletion_admission WHERE id = 1) AS paused,
  (SELECT coalesce(string_agg(s::text, ',' ORDER BY s), '') FROM unnest(:'selected'::uuid[]) AS s WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = s)) AS selected_missing;
