-- Restore containment (deletion spec section 7, operator guide section 5): the first SQL on a restored copy, one
-- transaction, before any traffic. Nothing issued before the recovery point may survive: every session, refresh
-- token, one-time token and pending auth code goes, every account in the restore selection is banned for 100 years (the shape of the Auth admin ban_duration; 'infinity' made Auth answer 500),
-- and deletion admission stays paused. :selected is a psql array literal of UUIDs (-v selected='{uuid,uuid}').
-- Checked against the Auth schema of the stack: auth.refresh_tokens and auth.mfa_amr_claims reference
-- auth.sessions ON DELETE CASCADE, auth.one_time_tokens references auth.users; auth.flow_state and
-- auth.oauth_authorizations hold codes that can still be exchanged for a session, so they are cleared too.
BEGIN;
DELETE FROM auth.sessions;
DELETE FROM auth.refresh_tokens;
DELETE FROM auth.one_time_tokens;
DELETE FROM auth.flow_state;
DELETE FROM auth.oauth_authorizations;
UPDATE auth.users SET banned_until = now() + interval '100 years' WHERE id = ANY(:'selected'::uuid[]);
UPDATE public.account_deletion_admission SET paused = true WHERE id = 1;
COMMIT;
