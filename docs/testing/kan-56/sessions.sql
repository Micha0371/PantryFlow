-- KAN-56 (H3): sessions of one account, ids shortened in SQL (8 characters), no tokens.
-- Placeholder: __USER__ = the account id from account-id.sql (filled in a scratch copy, never committed).
SELECT left(s.id::text, 8) AS sid8, s.created_at::text AS created_at, s.updated_at::text AS updated_at, s.aal::text AS aal,
       (SELECT count(*) FROM auth.refresh_tokens r WHERE r.session_id = s.id AND NOT r.revoked) AS live_refresh_tokens,
       (SELECT coalesce(string_agg(m.authentication_method, ',' ORDER BY m.created_at), '') FROM auth.mfa_amr_claims m WHERE m.session_id = s.id) AS amr
FROM auth.sessions s
WHERE s.user_id = '__USER__'::uuid
ORDER BY s.created_at;
