-- KAN-56 (H3): the disposable account created in S1, found by creation time (no email in the query).
-- Placeholder: __SINCE__ = the S1 start time (UTC, ISO 8601). Returns the full id: output goes to a scratch file only; the controller prints the row count and an 8-character prefix.
SELECT count(*) OVER () AS n, id::text AS id, created_at::text AS created_at, (email_confirmed_at IS NOT NULL) AS confirmed
FROM auth.users
WHERE created_at >= '__SINCE__'::timestamptz
ORDER BY created_at;
