-- OD-B7: age profile of all auth.flow_state rows. Aggregates only: counts and timestamps, no ids or codes.
SELECT count(*)::text AS total,
  min(created_at)::text AS oldest,
  max(created_at)::text AS newest,
  count(*) FILTER (WHERE created_at < now() - interval '1 day')::text AS older_than_1d,
  count(*) FILTER (WHERE created_at < now() - interval '7 days')::text AS older_than_7d,
  count(*) FILTER (WHERE auth_code_issued_at IS NOT NULL)::text AS code_issued,
  count(*) FILTER (WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM auth.users))::text AS user_deleted,
  string_agg(DISTINCT authentication_method::text, ',') AS methods,
  now()::text AS read_at
FROM auth.flow_state
