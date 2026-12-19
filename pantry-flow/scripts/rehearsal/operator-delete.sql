-- Operator-path deletion of one user, the shape of deletionTeardownBody in tests/integration/deletion-teardown.ts:
-- fence first (creates the request row), then one transaction that flips admission, runs the deletion
-- function and restores the flag. __USER__ is a validated UUID literal. A refusal rolls everything back.
SELECT public.pf_deletion_operator_fence('__USER__'::uuid);
BEGIN;
DO $$
DECLARE
 v_user uuid := '__USER__'::uuid;
 v_request uuid := pg_catalog.gen_random_uuid();
 v_paused boolean;
BEGIN
 SELECT paused INTO v_paused FROM public.account_deletion_admission WHERE id=1 FOR UPDATE;
 UPDATE public.account_deletion_admission SET paused=false WHERE id=1;
 UPDATE public.account_deletion_requests SET state='pending',request_id=v_request,
  started_at=pg_catalog.clock_timestamp(),ticket=NULL WHERE user_id=v_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'operator delete: no request row for user'; END IF;
 PERFORM private.delete_own_account(v_user,v_request);
 UPDATE public.account_deletion_admission SET paused=v_paused WHERE id=1;
END $$;
COMMIT;
