-- Restore containment (deletion spec section 7, operator guide section 5, step 4): the first SQL on a restored copy, before
-- any traffic. Run it with psql as postgres: -v ON_ERROR_STOP=1 --single-transaction -v selected='{uuid,uuid}' -f <this file>.
-- It has no BEGIN or COMMIT of its own: --single-transaction makes the file all-or-nothing. Nothing issued before the
-- recovery point may survive: every session, refresh token, one-time token and pending auth code goes, every account in
-- the restore selection is banned for 100 years (the shape of the Auth admin ban_duration; 'infinity' made Auth answer
-- 500), and deletion admission stays paused. :selected is a psql array literal of UUIDs; the selection CLI prints it
-- (restore-selection.cjs --format containment). NEVER run it against the production project.
-- Checked against the Auth schema of the stack: auth.refresh_tokens and auth.mfa_amr_claims reference
-- auth.sessions ON DELETE CASCADE, auth.one_time_tokens references auth.users; auth.flow_state and
-- auth.oauth_authorizations hold codes that can still be exchanged for a session, so they are cleared too.
DELETE FROM auth.sessions WHERE true;
DELETE FROM auth.refresh_tokens WHERE true;
DELETE FROM auth.one_time_tokens WHERE true;
DELETE FROM auth.flow_state WHERE true;
DELETE FROM auth.oauth_authorizations WHERE true;
UPDATE auth.users SET banned_until = now() + interval '100 years' WHERE id = ANY(:'selected'::uuid[]);
UPDATE public.account_deletion_admission SET paused = true WHERE id = 1;
