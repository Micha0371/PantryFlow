-- EXPERIMENTAL PROTOTYPE, NOT A MIGRATION (prototype, not a migration).
-- Feasibility verification round 4a (2026-12-04) of the account-deletion spec v0.11.5, applied only to the disposable
-- local stack pf-fv4a-20261204 (ports 58xxx). Kept as evidence only; no secrets.
-- Adapted from the round-3b prototype (2026-11-19-fv3b-deletion-protocol.sql). Changes vs fv3b, nothing else:
--   1. the request table's user FK is explicitly named account_deletion_requests_user_fk (spec 2, v0.11.4);
--   2. ENSURE_ROW wraps its INSERT in BEGIN ... EXCEPTION WHEN foreign_key_violation, reads GET STACKED DIAGNOSTICS
--      (SCHEMA_NAME, TABLE_NAME, CONSTRAINT_NAME) and re-raises P0001 'PF_DELETION_ACCOUNT_GONE' only for
--      public.account_deletion_requests / account_deletion_requests_user_fk; every other error is re-raised unchanged (RAISE;);
--   3. the ISSUE_TICKET IN_PROGRESS window is 5 minutes (owner decision OD-B3; was 2 minutes in v0.11.5 text/fv3b).
-- The test-only probe objects of part 2 (appendix) are applied by a separate step and are NOT part of the protocol.
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE public.account_deletion_requests (
  user_id uuid PRIMARY KEY CONSTRAINT account_deletion_requests_user_fk REFERENCES auth.users(id) ON DELETE CASCADE,
  state text NOT NULL CHECK (state IN ('pending','fenced')),
  request_id uuid NOT NULL,
  started_at timestamptz NOT NULL,
  ticket uuid,
  attempts_window_start timestamptz,
  attempts int
);
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.account_deletion_admission (
  id int PRIMARY KEY CHECK (id = 1),
  paused boolean NOT NULL DEFAULT false
);
ALTER TABLE public.account_deletion_admission ENABLE ROW LEVEL SECURITY;
INSERT INTO public.account_deletion_admission (id, paused) VALUES (1, false);

REVOKE ALL ON public.account_deletion_requests, public.account_deletion_admission FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.account_deletion_requests, public.account_deletion_admission TO service_role;

-- ENSURE_ROW(U): insert-if-missing, then lock the row; returns the values actually present and whether this transaction
-- created the row. A missing user violates the user FK; ONLY that violation (schema, table and constraint name checked via
-- GET STACKED DIAGNOSTICS, never the message text) becomes P0001 PF_DELETION_ACCOUNT_GONE. Everything else is re-raised as is.
CREATE FUNCTION private.ensure_row(p_user uuid, OUT created boolean, OUT request_id uuid, OUT state text,
                                   OUT started_at timestamptz, OUT ticket uuid, OUT attempts int, OUT attempts_window_start timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_ins uuid; v_schema text; v_table text; v_constraint text;
BEGIN
  BEGIN
    INSERT INTO public.account_deletion_requests AS t (user_id, state, request_id, started_at, ticket)
      VALUES (p_user, 'fenced', gen_random_uuid(), now(), NULL)
    ON CONFLICT (user_id) DO NOTHING
    RETURNING t.user_id INTO v_ins;
  EXCEPTION WHEN foreign_key_violation THEN
    GET STACKED DIAGNOSTICS v_schema = SCHEMA_NAME, v_table = TABLE_NAME, v_constraint = CONSTRAINT_NAME;
    IF v_schema = 'public' AND v_table = 'account_deletion_requests' AND v_constraint = 'account_deletion_requests_user_fk' THEN
      RAISE EXCEPTION 'PF_DELETION_ACCOUNT_GONE' USING ERRCODE = 'P0001';
    END IF;
    RAISE;
  END;
  created := (v_ins IS NOT NULL);
  SELECT t.request_id, t.state, t.started_at, t.ticket, t.attempts, t.attempts_window_start
    INTO request_id, state, started_at, ticket, attempts, attempts_window_start
    FROM public.account_deletion_requests t WHERE t.user_id = p_user FOR UPDATE;
END $f$;

-- ISSUE_TICKET: behind the barrier
CREATE FUNCTION private.issue_ticket(p_user uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_paused boolean; r record; v_ticket uuid;
BEGIN
  SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id = 1 FOR SHARE;
  IF v_paused THEN RAISE EXCEPTION 'PF_DELETION_PAUSED'; END IF;
  SELECT * INTO r FROM private.ensure_row(p_user);
  IF r.state = 'pending' AND r.started_at > now() - interval '5 minutes' THEN
    RAISE EXCEPTION 'PF_DELETION_IN_PROGRESS';
  ELSIF r.state = 'pending' THEN
    UPDATE public.account_deletion_requests SET state = 'fenced', request_id = gen_random_uuid(), ticket = NULL WHERE user_id = p_user;
  END IF;
  v_ticket := gen_random_uuid();
  UPDATE public.account_deletion_requests SET ticket = v_ticket WHERE user_id = p_user;
  RETURN v_ticket;
END $f$;

-- ADMIT: behind the barrier
CREATE FUNCTION private.admit(p_user uuid, p_ticket uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_paused boolean; r record; v_req uuid;
BEGIN
  SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id = 1 FOR SHARE;
  IF v_paused THEN RAISE EXCEPTION 'PF_DELETION_PAUSED'; END IF;
  SELECT * INTO r FROM private.ensure_row(p_user);
  IF r.attempts_window_start IS NOT NULL AND r.attempts_window_start > now() - interval '24 hours' AND r.attempts >= 5 THEN
    RAISE EXCEPTION 'PF_DELETION_RATE_LIMITED';
  END IF;
  IF r.state = 'pending' THEN RAISE EXCEPTION 'PF_DELETION_IN_PROGRESS'; END IF;
  IF r.state <> 'fenced' OR r.ticket IS NULL OR p_ticket IS NULL OR r.ticket <> p_ticket THEN
    RAISE EXCEPTION 'PF_DELETION_REAUTHENTICATE';
  END IF;
  v_req := gen_random_uuid();
  UPDATE public.account_deletion_requests SET state = 'pending', request_id = v_req, started_at = now(), ticket = NULL,
    attempts = CASE WHEN attempts_window_start IS NULL OR attempts_window_start <= now() - interval '24 hours' THEN 1 ELSE coalesce(attempts,0) + 1 END,
    attempts_window_start = CASE WHEN attempts_window_start IS NULL OR attempts_window_start <= now() - interval '24 hours' THEN now() ELSE attempts_window_start END
  WHERE user_id = p_user;
  RETURN v_req;
END $f$;

-- FENCE_ALL: does NOT read or wait for the barrier. Returns the previous generation ONLY if the row read under
-- ENSURE_ROW's lock was 'pending'; NULL when ENSURE_ROW created the row or the row was already 'fenced' (v0.11.3).
CREATE FUNCTION private.fence(p_user uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE r record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT * INTO r FROM private.ensure_row(p_user);
  UPDATE public.account_deletion_requests SET state = 'fenced', request_id = gen_random_uuid(), ticket = NULL WHERE user_id = p_user;
  IF r.created OR r.state IS DISTINCT FROM 'pending' THEN RETURN NULL; END IF;
  RETURN r.request_id;
END $f$;

-- FENCE_OWN(U, g): does NOT read the barrier. 'gone' | 'fenced_own' | 'superseded'
CREATE FUNCTION private.fence_own(p_user uuid, p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE r record;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  SELECT request_id, state INTO r FROM public.account_deletion_requests WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF r.request_id = p_request AND r.state = 'pending' THEN
    UPDATE public.account_deletion_requests SET state = 'fenced', request_id = gen_random_uuid(), ticket = NULL WHERE user_id = p_user;
    RETURN 'fenced_own';
  END IF;
  RETURN 'superseded';
END $f$;

-- DELETE (spec 4.2, v0.11.1: no GONE branch)
CREATE FUNCTION private.delete_own_account(p_user uuid, p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_paused boolean; r record; v_h uuid; v_n int; v_hn int; v_ok boolean;
BEGIN
  SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id = 1 FOR SHARE;
  IF v_paused THEN RAISE EXCEPTION 'PF_DELETION_PAUSED'; END IF;
  SELECT state, request_id INTO r FROM public.account_deletion_requests WHERE user_id = p_user FOR UPDATE;
  IF NOT FOUND OR r.state <> 'pending' OR r.request_id <> p_request THEN RAISE EXCEPTION 'PF_DELETION_STALE'; END IF;
  PERFORM 1 FROM auth.users WHERE id = p_user FOR UPDATE;
  PERFORM id FROM public.pantry_households WHERE owner_id = p_user ORDER BY id FOR UPDATE;
  PERFORM id FROM public.pantry_household_members
    WHERE household_id IN (SELECT id FROM public.pantry_households WHERE owner_id = p_user) OR user_id = p_user ORDER BY id FOR UPDATE;
  SELECT count(*) INTO v_n FROM public.pantry_households WHERE owner_id = p_user;
  IF v_n = 0 THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'no_household'; END IF;
  IF v_n > 1 THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'multiple_households'; END IF;
  SELECT id INTO v_h FROM public.pantry_households WHERE owner_id = p_user;
  SELECT count(*) INTO v_hn FROM public.pantry_household_members WHERE household_id = v_h;
  IF v_hn <> 1 THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'extra_members'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.pantry_household_members WHERE household_id = v_h AND user_id = p_user AND role = 'owner') INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'membership_mismatch'; END IF;
  SELECT EXISTS (SELECT 1 FROM public.pantry_household_members WHERE user_id = p_user AND household_id = v_h) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'membership_mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM public.pantry_items WHERE created_by = p_user AND household_id <> v_h)
     OR EXISTS (SELECT 1 FROM public.pantry_shopping_items WHERE created_by = p_user AND household_id <> v_h) THEN
    RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL = 'foreign_attribution';
  END IF;
  PERFORM set_config('pf.deletion_request', p_request::text, true);
  DELETE FROM auth.users WHERE id = p_user;
  RETURN 'deleted';
END $f$;

-- Backstop trigger
CREATE FUNCTION private.pf_guard_account_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE r record;
BEGIN
  SELECT state, request_id INTO r FROM public.account_deletion_requests WHERE user_id = OLD.id;
  IF NOT FOUND THEN RETURN OLD; END IF;
  IF r.state = 'pending' AND current_setting('pf.deletion_request', true) = r.request_id::text THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'PF_DELETION_USE_FUNCTION';
END $f$;
CREATE TRIGGER pf_guard_account_deletion BEFORE DELETE ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.pf_guard_account_deletion();

-- OUTCOME HELPER (spec 5.1 mapping + generation/account outcome rule). Pure function over observed facts.
--   p_event : 'deleted' (g's RPC returned 'deleted') | 'stale' | 'ineligible' | 'paused' | 'other' (timeout, 57014, reset, 5xx, unparsable)
--             | 'replaced' (status/takeover/operator replaced generation p while the row existed)
--             | 'replaced_fk' (ENSURE_ROW hit the FK: the account is gone)
--   p_fence : 'fenced_own' | 'superseded' | 'gone' | 'timeout' | 'none'   (FENCE_OWN result; 'none' = no fence was run)
--   p_lookup: 'gone' | 'exists' | 'error' | 'none'                        (admin.getUserById after the fence)
-- Returns gen ('committed' | 'not_committed' | NULL), acct ('account_deleted' | 'exists' | 'unknown'), http (the response).
CREATE FUNCTION private.pf_outcome(p_event text, p_fence text, p_lookup text,
                                   OUT gen text, OUT acct text, OUT http text)
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $f$
BEGIN
  IF p_event = 'deleted' THEN
    gen := 'committed'; acct := 'account_deleted'; http := '200 deleted';
  ELSIF p_event = 'replaced' THEN
    gen := 'not_committed'; acct := 'exists'; http := 'status';       -- row existed => account existed at that moment
  ELSIF p_event = 'replaced_fk' THEN
    gen := NULL; acct := 'account_deleted'; http := 'status deleted';
  ELSIF p_event = 'stale' THEN                                          -- no fence
    gen := 'not_committed';
    IF p_lookup = 'gone' THEN acct := 'account_deleted'; http := '200 deleted';
    ELSIF p_lookup = 'exists' THEN acct := 'exists'; http := '409 superseded';
    ELSE acct := 'unknown'; http := '503 unknown'; END IF;
  ELSIF p_event IN ('ineligible', 'paused') THEN                        -- FENCE_OWN for hygiene, then lookup
    gen := 'not_committed';
    IF p_fence = 'gone' THEN acct := 'account_deleted'; http := '200 deleted';
    ELSIF p_fence = 'timeout' OR p_lookup IN ('error', 'none') THEN acct := 'unknown'; http := '503 unknown';
    ELSIF p_lookup = 'gone' THEN acct := 'account_deleted'; http := '200 deleted';
    ELSIF p_fence = 'superseded' THEN acct := 'exists'; http := '409 superseded';
    ELSE acct := 'exists'; http := CASE WHEN p_event = 'ineligible' THEN '409 <code>' ELSE '503 maintenance' END; END IF;
  ELSIF p_event = 'other' THEN                                          -- FENCE_OWN, then lookup
    IF p_fence = 'gone' THEN gen := NULL; acct := 'account_deleted'; http := '200 deleted';
    ELSIF p_fence = 'timeout' THEN gen := NULL; acct := 'unknown'; http := '503 unknown';
    ELSE
      gen := 'not_committed';                                           -- g was replaced while the row existed
      IF p_lookup = 'gone' THEN acct := 'account_deleted'; http := '200 deleted';
      ELSIF p_lookup IN ('error', 'none') THEN acct := 'unknown'; http := '503 unknown';
      ELSIF p_fence = 'superseded' THEN acct := 'exists'; http := '409 superseded';
      ELSE acct := 'exists'; http := '500 not_deleted'; END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'pf_outcome: unknown event %', p_event;
  END IF;
END $f$;

-- Public SECURITY INVOKER wrappers
CREATE FUNCTION public.pf_deletion_issue_ticket(p_user uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $f$ SELECT private.issue_ticket(p_user) $f$;
CREATE FUNCTION public.pf_deletion_admit(p_user uuid, p_ticket uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $f$ SELECT private.admit(p_user, p_ticket) $f$;
CREATE FUNCTION public.pf_deletion_fence(p_user uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $f$ SELECT private.fence(p_user) $f$;
CREATE FUNCTION public.pf_deletion_fence_own(p_user uuid, p_request uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $f$ SELECT private.fence_own(p_user, p_request) $f$;
CREATE FUNCTION public.pf_delete_own_account(p_user uuid, p_request uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $f$ SELECT private.delete_own_account(p_user, p_request) $f$;

-- Grants
REVOKE ALL ON FUNCTION private.ensure_row(uuid), private.issue_ticket(uuid), private.admit(uuid,uuid), private.fence(uuid),
  private.fence_own(uuid,uuid), private.delete_own_account(uuid,uuid), private.pf_guard_account_deletion(),
  private.pf_outcome(text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pf_deletion_issue_ticket(uuid), public.pf_deletion_admit(uuid,uuid), public.pf_deletion_fence(uuid),
  public.pf_deletion_fence_own(uuid,uuid), public.pf_delete_own_account(uuid,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT EXECUTE ON FUNCTION private.issue_ticket(uuid), private.admit(uuid,uuid), private.fence(uuid), private.fence_own(uuid,uuid),
  private.delete_own_account(uuid,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pf_deletion_issue_ticket(uuid), public.pf_deletion_admit(uuid,uuid), public.pf_deletion_fence(uuid),
  public.pf_deletion_fence_own(uuid,uuid), public.pf_delete_own_account(uuid,uuid) TO service_role;


-- PART 2 (APPENDIX), TEST-ONLY PROBE OBJECTS, NOT PART OF THE PROTOCOL. Prototype, not a migration. Round 4a, local stack only.
-- Purpose: make the REAL private.ensure_row hit foreign-key violations of OTHER constraints (unrelated tables, same constraint
-- name, constraint name containing the real name) inside its own BEGIN ... EXCEPTION block, and give plain scratch FKs to auth.users
-- for the raw-23503 controls. The probes are inert unless the transaction-local setting pf.fv4a_probe is set by public.fv4a_probe().
CREATE SCHEMA fv4a_scratch;

-- plain scratch FK to auth.users (raw 23503 control, direct insert and RPC)
CREATE TABLE public.fv4a_scratch_fk (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid CONSTRAINT fv4a_scratch_fk_user_fk REFERENCES auth.users(id));
-- (a) same constraint name, different table, same schema
CREATE TABLE public.fv4a_unrelated_a (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid CONSTRAINT account_deletion_requests_user_fk REFERENCES auth.users(id));
-- (b) same table NAME and same constraint name, different schema
CREATE TABLE fv4a_scratch.account_deletion_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid CONSTRAINT account_deletion_requests_user_fk REFERENCES auth.users(id));
-- (c) constraint name that contains the real name as a suffix-extended substring
CREATE TABLE public.fv4a_unrelated_c (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid CONSTRAINT account_deletion_requests_user_fk_scratch REFERENCES auth.users(id));
-- (d) constraint name that contains the real name as a prefix-extended substring
CREATE TABLE public.fv4a_unrelated_d (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid CONSTRAINT pre_account_deletion_requests_user_fk REFERENCES auth.users(id));
-- (e) a SECOND FK on the real table itself, name containing the real name (schema and table match, constraint does not)
ALTER TABLE public.account_deletion_requests ADD COLUMN probe_ref uuid
  CONSTRAINT account_deletion_requests_user_fk_extra REFERENCES auth.users(id);

GRANT ALL ON public.fv4a_scratch_fk, public.fv4a_unrelated_a, fv4a_scratch.account_deletion_requests,
  public.fv4a_unrelated_c, public.fv4a_unrelated_d TO service_role;
GRANT USAGE ON SCHEMA fv4a_scratch TO service_role;

-- BEFORE INSERT: mode 'e' sets a random probe_ref (end-of-statement RI check of the extra FK fails, after user_fk passed)
CREATE FUNCTION private.fv4a_probe_before() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF current_setting('pf.fv4a_probe', true) = 'e' THEN NEW.probe_ref := gen_random_uuid(); END IF;
  RETURN NEW;
END $f$;
CREATE TRIGGER aa_fv4a_probe_before BEFORE INSERT ON public.account_deletion_requests
  FOR EACH ROW EXECUTE FUNCTION private.fv4a_probe_before();

-- AFTER INSERT (named to sort after the RI constraint triggers): inserts into an unrelated table with a nonexistent user
CREATE FUNCTION private.fv4a_probe_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE m text := current_setting('pf.fv4a_probe', true);
BEGIN
  IF m = 'a' THEN INSERT INTO public.fv4a_unrelated_a (user_id) VALUES (gen_random_uuid());
  ELSIF m = 'b' THEN INSERT INTO fv4a_scratch.account_deletion_requests (user_id) VALUES (gen_random_uuid());
  ELSIF m = 'c' THEN INSERT INTO public.fv4a_unrelated_c (user_id) VALUES (gen_random_uuid());
  ELSIF m = 'd' THEN INSERT INTO public.fv4a_unrelated_d (user_id) VALUES (gen_random_uuid());
  END IF;
  RETURN NULL;
END $f$;
CREATE TRIGGER zz_fv4a_probe_after AFTER INSERT ON public.account_deletion_requests
  FOR EACH ROW EXECUTE FUNCTION private.fv4a_probe_after();

-- RPCs. fv4a_probe: set the mode, then call the real wrapper's private implementation (issue | admit | fence).
CREATE FUNCTION public.fv4a_probe(p_user uuid, p_mode text, p_fn text, p_ticket uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $f$
BEGIN
  PERFORM set_config('pf.fv4a_probe', p_mode, true);
  IF p_fn = 'issue' THEN RETURN private.issue_ticket(p_user)::text;
  ELSIF p_fn = 'admit' THEN RETURN private.admit(p_user, p_ticket)::text;
  ELSIF p_fn = 'fence' THEN RETURN coalesce(private.fence(p_user)::text, 'NULL');
  END IF;
  RAISE EXCEPTION 'fv4a_probe: unknown fn %', p_fn;
END $f$;
-- RPC raw controls: insert into a scratch table directly (no ENSURE_ROW involved)
CREATE FUNCTION public.fv4a_scratch_insert(p_user uuid, p_table text) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $f$
BEGIN
  IF p_table = 'scratch_fk' THEN INSERT INTO public.fv4a_scratch_fk (user_id) VALUES (p_user);
  ELSIF p_table = 'a' THEN INSERT INTO public.fv4a_unrelated_a (user_id) VALUES (p_user);
  ELSIF p_table = 'b' THEN INSERT INTO fv4a_scratch.account_deletion_requests (user_id) VALUES (p_user);
  ELSIF p_table = 'c' THEN INSERT INTO public.fv4a_unrelated_c (user_id) VALUES (p_user);
  ELSIF p_table = 'd' THEN INSERT INTO public.fv4a_unrelated_d (user_id) VALUES (p_user);
  ELSE RAISE EXCEPTION 'unknown table %', p_table; END IF;
  RETURN 'inserted';
END $f$;
REVOKE ALL ON FUNCTION public.fv4a_probe(uuid,text,text,uuid), public.fv4a_scratch_insert(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fv4a_probe(uuid,text,text,uuid), public.fv4a_scratch_insert(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION private.fv4a_probe_before(), private.fv4a_probe_after() FROM PUBLIC, anon, authenticated;
