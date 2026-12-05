BEGIN;
-- KAN-58: local implementation candidate. Deployment does NOT activate deletion.
-- G2/OD-B7(a): exact transactional cleanup below is not proof against concurrent
-- provider flow creation. Local real-Auth v2.198.0 probe demonstrated a late
-- orphan flow row after exact cleanup (G2). Owner retention disposition and full
-- D27 remain deploy gates; OD-1 adds an hourly orphan purge below (no prevention trigger).
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;

CREATE TABLE public.account_deletion_requests (
 user_id uuid PRIMARY KEY CONSTRAINT account_deletion_requests_user_fk REFERENCES auth.users(id) ON DELETE CASCADE,
 state text NOT NULL CHECK(state IN ('pending','fenced')),
 request_id uuid NOT NULL,
 started_at timestamptz NOT NULL,
 ticket uuid,
 attempts_window_start timestamptz,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5)
);
CREATE TABLE public.account_deletion_admission (
 id integer PRIMARY KEY CHECK(id=1), paused boolean NOT NULL DEFAULT true
);
INSERT INTO public.account_deletion_admission(id,paused) VALUES(1,true);
ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_deletion_admission ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_requests,public.account_deletion_admission FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.account_deletion_requests,public.account_deletion_admission TO service_role;

-- Intentionally no Auth FK: its FK lock could wait before the nonblocking gate.
-- Expiry is logical; a dead handler's expired row remains until release/reclaim
-- or transactional Auth deletion. No client table access or service direct writes.
CREATE TABLE private.account_deletion_call_slots (
 user_id uuid PRIMARY KEY, call_id uuid NOT NULL, expires_at timestamptz NOT NULL
);
ALTER TABLE private.account_deletion_call_slots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.account_deletion_call_slots FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.deletion_require_read_committed() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF pg_catalog.current_setting('transaction_isolation')<>'read committed' THEN
  RAISE EXCEPTION 'PF_DELETION_UNSUPPORTED_ISOLATION';
 END IF;
END $$;
CREATE FUNCTION private.deletion_call_key(p_user uuid) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
 SELECT pg_catalog.hashtextextended('pantryflow/deletion/call/v1/' || p_user::text,0)
$$;
CREATE FUNCTION private.deletion_call_claim(p_user uuid)
RETURNS TABLE(kind text,call_id uuid,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE s private.account_deletion_call_slots%ROWTYPE;
BEGIN
 PERFORM private.deletion_require_read_committed();
 IF p_user IS NULL THEN RAISE EXCEPTION 'PF_DELETION_CALL_STALE'; END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(p_user)) THEN
  RETURN QUERY SELECT 'busy'::text,NULL::uuid,NULL::timestamptz; RETURN;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=p_user) THEN
  RETURN QUERY SELECT 'account_gone'::text,NULL::uuid,NULL::timestamptz; RETURN;
 END IF;
 SELECT * INTO s FROM private.account_deletion_call_slots WHERE user_id=p_user;
 IF s.expires_at>pg_catalog.clock_timestamp() THEN
  RETURN QUERY SELECT 'busy'::text,NULL::uuid,NULL::timestamptz; RETURN;
 END IF;
 INSERT INTO private.account_deletion_call_slots AS slots(user_id,call_id,expires_at)
 VALUES(p_user,pg_catalog.gen_random_uuid(),pg_catalog.clock_timestamp()+interval '60 seconds')
 ON CONFLICT(user_id) DO UPDATE SET call_id=EXCLUDED.call_id,expires_at=EXCLUDED.expires_at
 RETURNING slots.* INTO s;
 RETURN QUERY SELECT 'acquired'::text,s.call_id,s.expires_at;
END $$;
CREATE FUNCTION private.deletion_call_release(p_user uuid,p_call uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.deletion_require_read_committed();
 IF p_user IS NULL THEN RETURN 'stale'; END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(p_user)) THEN RETURN 'busy'; END IF;
 DELETE FROM private.account_deletion_call_slots WHERE user_id=p_user AND call_id=p_call;
 IF FOUND THEN RETURN 'released'; END IF; RETURN 'stale';
END $$;
CREATE FUNCTION private.deletion_require_call(p_user uuid,p_call uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.deletion_require_read_committed();
 IF p_user IS NULL THEN RAISE EXCEPTION 'PF_DELETION_CALL_STALE'; END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(p_user)) THEN RAISE EXCEPTION 'PF_DELETION_CALL_BUSY'; END IF;
 IF NOT EXISTS(SELECT 1 FROM private.account_deletion_call_slots
  WHERE user_id=p_user AND call_id=p_call AND expires_at>pg_catalog.clock_timestamp()) THEN
  RAISE EXCEPTION 'PF_DELETION_CALL_STALE';
 END IF;
END $$;
CREATE FUNCTION private.deletion_barrier() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p boolean;
BEGIN
 PERFORM private.deletion_require_read_committed();
 SELECT paused INTO p FROM public.account_deletion_admission WHERE id=1 FOR SHARE;
 IF p IS DISTINCT FROM false THEN RAISE EXCEPTION 'PF_DELETION_PAUSED'; END IF;
END $$;
CREATE FUNCTION private.deletion_ensure_row(p_user uuid) RETURNS public.account_deletion_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE; s text; t text; c text;
BEGIN
 PERFORM private.deletion_require_read_committed();
 BEGIN
  INSERT INTO public.account_deletion_requests(user_id,state,request_id,started_at)
  VALUES(p_user,'fenced',pg_catalog.gen_random_uuid(),pg_catalog.clock_timestamp()) ON CONFLICT(user_id) DO NOTHING;
 EXCEPTION WHEN foreign_key_violation THEN
  GET STACKED DIAGNOSTICS s=SCHEMA_NAME,t=TABLE_NAME,c=CONSTRAINT_NAME;
  IF s='public' AND t='account_deletion_requests' AND c='account_deletion_requests_user_fk' THEN
   RAISE EXCEPTION 'PF_DELETION_ACCOUNT_GONE';
  END IF;
  RAISE;
 END;
 SELECT * INTO r FROM public.account_deletion_requests WHERE user_id=p_user FOR UPDATE;
 RETURN r;
END $$;
-- previous = the pending generation this takeover replaced while its row existed (spec 5.1: not_committed
-- for it), else NULL. The OUT columns shadow the table columns, so conflicts resolve to the column.
CREATE FUNCTION private.deletion_issue_ticket(p_user uuid,p_call uuid) RETURNS TABLE(ticket uuid,previous uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_column
DECLARE r public.account_deletion_requests%ROWTYPE; result uuid;
BEGIN
 PERFORM private.deletion_require_call(p_user,p_call);
 PERFORM private.deletion_barrier();
 r:=private.deletion_ensure_row(p_user);
 IF r.state='pending' AND r.started_at>pg_catalog.clock_timestamp()-interval '5 minutes' THEN
  RAISE EXCEPTION 'PF_DELETION_IN_PROGRESS';
 END IF;
 UPDATE public.account_deletion_requests SET state='fenced',
  request_id=CASE WHEN r.state='pending' THEN pg_catalog.gen_random_uuid() ELSE request_id END,
  ticket=pg_catalog.gen_random_uuid() WHERE user_id=p_user RETURNING account_deletion_requests.ticket INTO result;
 RETURN QUERY SELECT result,CASE WHEN r.state='pending' THEN r.request_id END;
END $$;
CREATE FUNCTION private.deletion_admit(p_user uuid,p_ticket uuid,p_call uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE; result uuid; fresh_window boolean;
BEGIN
 PERFORM private.deletion_require_call(p_user,p_call);
 PERFORM private.deletion_barrier();
 r:=private.deletion_ensure_row(p_user);
 fresh_window:=r.attempts_window_start IS NULL OR r.attempts_window_start<=pg_catalog.clock_timestamp()-interval '24 hours';
 -- Rate check intentionally precedes pending/ticket checks; refusals change nothing.
 IF NOT fresh_window AND r.attempts>=5 THEN RAISE EXCEPTION 'PF_DELETION_RATE_LIMITED'; END IF;
 IF r.state='pending' THEN RAISE EXCEPTION 'PF_DELETION_IN_PROGRESS'; END IF;
 IF p_ticket IS NULL OR r.ticket IS DISTINCT FROM p_ticket THEN RAISE EXCEPTION 'PF_DELETION_REAUTHENTICATE'; END IF;
 UPDATE public.account_deletion_requests SET state='pending',request_id=pg_catalog.gen_random_uuid(),
  started_at=pg_catalog.clock_timestamp(),ticket=NULL,
  attempts_window_start=CASE WHEN fresh_window THEN pg_catalog.clock_timestamp() ELSE attempts_window_start END,
  attempts=CASE WHEN fresh_window THEN 1 ELSE attempts+1 END
 WHERE user_id=p_user RETURNING request_id INTO result;
 RETURN result;
END $$;
-- Eligibility graph G1-G4 as one read-only function. It takes NO locks: delete_own_account
-- calls it after taking its own, the public wrapper is advisory (a preview, never a gate).
CREATE FUNCTION private.deletion_eligibility(p_user uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h uuid; n bigint;
BEGIN
 SELECT count(*) INTO n FROM public.pantry_households WHERE owner_id=p_user;
 IF n=0 THEN RETURN 'no_household'; END IF;
 IF n<>1 THEN RETURN 'multiple_households'; END IF;
 SELECT id INTO h FROM public.pantry_households WHERE owner_id=p_user;
 SELECT count(*) INTO n FROM public.pantry_household_members WHERE household_id=h;
 IF n>1 THEN RETURN 'extra_members'; END IF;
 IF n<>1 OR NOT EXISTS(SELECT 1 FROM public.pantry_household_members WHERE household_id=h AND user_id=p_user AND role='owner')
  OR NOT EXISTS(SELECT 1 FROM public.pantry_household_members WHERE user_id=p_user AND household_id=h) THEN
  RETURN 'membership_mismatch';
 END IF;
 IF EXISTS(SELECT 1 FROM public.pantry_items WHERE created_by=p_user AND household_id<>h)
  OR EXISTS(SELECT 1 FROM public.pantry_shopping_items WHERE created_by=p_user AND household_id<>h) THEN
  RETURN 'foreign_attribution';
 END IF;
 RETURN NULL;
END $$;

-- OD-1: auth.flow_state has no FK to auth.users, so a provider flow created after the exact
-- cleanup in delete_own_account can orphan a row. Purge those hourly; never touches null-user rows.
CREATE FUNCTION private.purge_orphan_flow_states() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n integer;
BEGIN
 DELETE FROM auth.flow_state f WHERE f.user_id IS NOT NULL
  AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=f.user_id);
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN n;
END $$;

-- Shared FENCE_ALL body: deliberately no barrier, lease or user gate for operator drain.
CREATE FUNCTION private.deletion_fence_all(p_user uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE;
BEGIN
 PERFORM private.deletion_require_read_committed();
 PERFORM pg_catalog.set_config('lock_timeout','5s',true);
 r:=private.deletion_ensure_row(p_user);
 UPDATE public.account_deletion_requests SET state='fenced',request_id=pg_catalog.gen_random_uuid(),ticket=NULL WHERE user_id=p_user;
 IF r.state='pending' THEN RETURN r.request_id; END IF; RETURN NULL;
END $$;
CREATE FUNCTION private.deletion_fence(p_user uuid,p_call uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM private.deletion_require_call(p_user,p_call);
 RETURN private.deletion_fence_all(p_user);
END $$;
CREATE FUNCTION private.deletion_fence_own(p_user uuid,p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE;
BEGIN
 PERFORM private.deletion_require_read_committed();
 IF p_user IS NULL THEN RAISE EXCEPTION 'PF_DELETION_CALL_STALE'; END IF;
 -- Internal reconciliation is exempt from admission/lease refusal. Wait for the
 -- previous transaction under the existing fence deadline; timeout proves nothing.
 PERFORM pg_catalog.set_config('lock_timeout','5s',true);
 PERFORM pg_catalog.pg_advisory_xact_lock(private.deletion_call_key(p_user));
 SELECT * INTO r FROM public.account_deletion_requests WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND THEN RETURN 'gone'; END IF;
 IF r.request_id=p_request AND r.state='pending' THEN
  UPDATE public.account_deletion_requests SET state='fenced',request_id=pg_catalog.gen_random_uuid(),ticket=NULL WHERE user_id=p_user;
  RETURN 'fenced_own';
 END IF;
 RETURN 'superseded';
END $$;
CREATE FUNCTION private.delete_own_account(p_user uuid,p_request uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE; e text;
BEGIN
 -- Operator core has no lease requirement, but shares transaction exclusion.
 PERFORM private.deletion_require_read_committed();
 IF p_user IS NULL THEN RAISE EXCEPTION 'PF_DELETION_STALE'; END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(p_user)) THEN RAISE EXCEPTION 'PF_DELETION_CALL_BUSY'; END IF;
 PERFORM private.deletion_barrier();
 SELECT * INTO r FROM public.account_deletion_requests WHERE user_id=p_user FOR UPDATE;
 IF NOT FOUND OR r.state<>'pending' OR r.request_id IS DISTINCT FROM p_request THEN RAISE EXCEPTION 'PF_DELETION_STALE'; END IF;
 PERFORM id FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PF_DELETION_STALE'; END IF;
 PERFORM id FROM public.pantry_households WHERE owner_id=p_user ORDER BY id FOR UPDATE;
 PERFORM id FROM public.pantry_household_members WHERE user_id=p_user OR household_id IN
  (SELECT id FROM public.pantry_households WHERE owner_id=p_user) ORDER BY id FOR UPDATE;
 -- Fresh statements AFTER the locks, never counts from a pre-lock snapshot.
 e:=private.deletion_eligibility(p_user);
 IF e IS NOT NULL THEN RAISE EXCEPTION 'PF_DELETION_INELIGIBLE' USING DETAIL=e; END IF;
 PERFORM pg_catalog.set_config('pf.deletion_request',p_request::text,true);
 DELETE FROM auth.users WHERE id=p_user;
 -- OD-B7(a), CONDITIONAL: all effects roll back if exact cleanup fails.
 -- Does not claim concurrent provider inserts cannot create a later no-FK row.
 DELETE FROM auth.flow_state WHERE user_id=p_user;
 RETURN 'deleted';
END $$;
CREATE FUNCTION private.guard_account_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.account_deletion_requests%ROWTYPE;
BEGIN
 PERFORM private.deletion_require_read_committed();
 -- MVCC rejection first: never wait for request rows while holding Auth's row lock.
 SELECT * INTO r FROM public.account_deletion_requests WHERE user_id=OLD.id;
 IF FOUND AND (r.state='pending' AND r.request_id::text=pg_catalog.current_setting('pf.deletion_request',true)) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'PF_DELETION_USE_FUNCTION';
 END IF;
 IF NOT pg_catalog.pg_try_advisory_xact_lock(private.deletion_call_key(OLD.id)) THEN RAISE EXCEPTION 'PF_DELETION_CALL_BUSY'; END IF;
 DELETE FROM private.account_deletion_call_slots WHERE user_id=OLD.id;
 RETURN OLD;
END $$;
CREATE TRIGGER pf_guard_account_deletion BEFORE DELETE ON auth.users FOR EACH ROW EXECUTE FUNCTION private.guard_account_deletion();

-- Exact public interface. No client-selectable exemption or obsolete overload.
CREATE FUNCTION public.pf_deletion_call_claim(p_user uuid) RETURNS TABLE(kind text,call_id uuid,expires_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT * FROM private.deletion_call_claim(p_user) $$;
CREATE FUNCTION public.pf_deletion_call_release(p_user uuid,p_call uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_call_release(p_user,p_call) $$;
CREATE FUNCTION public.pf_deletion_issue_ticket(p_user uuid,p_call uuid) RETURNS TABLE(ticket uuid,previous uuid)
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT t.ticket,t.previous FROM private.deletion_issue_ticket(p_user,p_call) t $$;
CREATE FUNCTION public.pf_deletion_admit(p_user uuid,p_ticket uuid,p_call uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_admit(p_user,p_ticket,p_call) $$;
CREATE FUNCTION public.pf_delete_own_account(p_user uuid,p_request uuid,p_call uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_require_call(p_user,p_call); SELECT private.delete_own_account(p_user,p_request) $$;
CREATE FUNCTION public.pf_deletion_fence(p_user uuid,p_call uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_fence(p_user,p_call) $$;
CREATE FUNCTION public.pf_deletion_fence_own(p_user uuid,p_request uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_fence_own(p_user,p_request) $$;
CREATE FUNCTION public.pf_deletion_operator_fence(p_user uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_fence_all(p_user) $$;
CREATE FUNCTION public.pf_deletion_eligibility(p_user uuid,p_call uuid) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.deletion_require_call(p_user,p_call); SELECT private.deletion_eligibility(p_user) $$;

-- Explicit per-object privileges: never inherit Supabase public default grants.
REVOKE ALL ON FUNCTION
 private.deletion_require_read_committed(),private.deletion_call_key(uuid), private.deletion_call_claim(uuid),private.deletion_call_release(uuid,uuid),
 private.deletion_require_call(uuid,uuid),private.deletion_barrier(),private.deletion_ensure_row(uuid),
 private.deletion_issue_ticket(uuid,uuid),private.deletion_admit(uuid,uuid,uuid),
 private.deletion_fence_all(uuid),private.deletion_fence(uuid,uuid),private.deletion_fence_own(uuid,uuid),
 private.delete_own_account(uuid,uuid),private.guard_account_deletion(),private.deletion_eligibility(uuid),private.purge_orphan_flow_states()
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.deletion_require_call(uuid,uuid),private.deletion_call_claim(uuid),private.deletion_call_release(uuid,uuid),
 private.deletion_issue_ticket(uuid,uuid),private.deletion_admit(uuid,uuid,uuid),private.deletion_fence_all(uuid),
 private.deletion_fence(uuid,uuid),private.deletion_fence_own(uuid,uuid),private.delete_own_account(uuid,uuid),private.deletion_eligibility(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pf_deletion_call_claim(uuid),public.pf_deletion_call_release(uuid,uuid),
 public.pf_deletion_issue_ticket(uuid,uuid),public.pf_deletion_admit(uuid,uuid,uuid),public.pf_delete_own_account(uuid,uuid,uuid),
 public.pf_deletion_fence(uuid,uuid),public.pf_deletion_fence_own(uuid,uuid),public.pf_deletion_operator_fence(uuid),public.pf_deletion_eligibility(uuid,uuid)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pf_deletion_call_claim(uuid),public.pf_deletion_call_release(uuid,uuid),
 public.pf_deletion_issue_ticket(uuid,uuid),public.pf_deletion_admit(uuid,uuid,uuid),public.pf_delete_own_account(uuid,uuid,uuid),
 public.pf_deletion_fence(uuid,uuid),public.pf_deletion_fence_own(uuid,uuid),public.pf_deletion_operator_fence(uuid),public.pf_deletion_eligibility(uuid,uuid) TO service_role;

ALTER FUNCTION private.deletion_require_read_committed() OWNER TO postgres;
ALTER FUNCTION private.deletion_call_key(uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_call_claim(uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_call_release(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_require_call(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_barrier() OWNER TO postgres;
ALTER FUNCTION private.deletion_ensure_row(uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_issue_ticket(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_admit(uuid,uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_fence_all(uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_fence(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.deletion_fence_own(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.delete_own_account(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION private.guard_account_deletion() OWNER TO postgres;
ALTER FUNCTION private.deletion_eligibility(uuid) OWNER TO postgres;
ALTER FUNCTION private.purge_orphan_flow_states() OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_call_claim(uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_call_release(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_issue_ticket(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_admit(uuid,uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_delete_own_account(uuid,uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_fence(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_fence_own(uuid,uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_operator_fence(uuid) OWNER TO postgres;
ALTER FUNCTION public.pf_deletion_eligibility(uuid,uuid) OWNER TO postgres;

-- OD-1 schedule: hourly, only where pg_cron exists (the migration must apply without it).
-- Unschedule first so re-running never leaves two jobs. Failure degrades to a warning.
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_available_extensions WHERE name='pg_cron') THEN
  CREATE EXTENSION IF NOT EXISTS pg_cron;
  EXECUTE 'SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname=''pf_purge_orphan_flow_states''';
  EXECUTE 'SELECT cron.schedule(''pf_purge_orphan_flow_states'',''0 * * * *'',''SELECT private.purge_orphan_flow_states()'')';
 END IF;
EXCEPTION WHEN OTHERS THEN
 RAISE WARNING 'pf_purge_orphan_flow_states not scheduled: %',SQLERRM;
END $$;
COMMIT;
