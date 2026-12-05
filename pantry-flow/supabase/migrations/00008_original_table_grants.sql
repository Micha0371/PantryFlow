-- KAN-200: make the original application boundary explicit; RLS is complementary.
-- Existing migrations and service-role privileges remain unchanged.
BEGIN;

CREATE TEMP TABLE kan200_service_before ON COMMIT DROP AS
SELECT c.oid, p.privilege, has_table_privilege('service_role', c.oid, p.privilege) AS allowed
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p(privilege)
WHERE n.nspname='public' AND c.relname IN
 ('profiles','pantry_households','pantry_household_members','pantry_items','pantry_shopping_items');

CREATE TEMP TABLE kan200_service_columns_before ON COMMIT DROP AS
SELECT c.oid, a.attnum, p.privilege,
 has_column_privilege('service_role',c.oid,a.attnum,p.privilege) AS allowed
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p(privilege)
WHERE n.nspname='public' AND c.relname IN
 ('profiles','pantry_households','pantry_household_members','pantry_items','pantry_shopping_items');
CREATE TEMP TABLE kan200_service_functions_before ON COMMIT DROP AS
SELECT oid, has_function_privilege('service_role',oid,'EXECUTE') AS allowed
FROM pg_proc WHERE oid IN ('public.handle_new_user()'::regprocedure,
 'public.handle_new_profile()'::regprocedure, 'public.set_pantry_item_updated_at()'::regprocedure,
 'public.normalize_pantry_item_name()'::regprocedure, 'public.prepare_shopping_item()'::regprocedure,
 'public.pantry_trim_item_name(text)'::regprocedure);

-- Table REVOKE does not remove independent column grants. Clear both layers,
-- including legacy/default grants, before restoring the small app allowlist.
DO $$
DECLARE tab text; cols text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['profiles','pantry_households','pantry_household_members','pantry_items','pantry_shopping_items'] LOOP
    EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE public.%I FROM PUBLIC, anon, authenticated',tab);
    SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
      FROM pg_attribute WHERE attrelid=format('public.%I',tab)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s), REFERENCES (%1$s) ON TABLE public.%2$I FROM PUBLIC, anon, authenticated',cols,tab);
  END LOOP;
END;
$$;

GRANT SELECT ON public.profiles, public.pantry_households,
 public.pantry_household_members, public.pantry_items, public.pantry_shopping_items TO authenticated;
GRANT UPDATE (name, language) ON public.profiles TO authenticated;
GRANT DELETE ON public.pantry_items, public.pantry_shopping_items TO authenticated;
GRANT INSERT (household_id, name, status, category, location, created_by)
 ON public.pantry_items TO authenticated;
GRANT UPDATE (name, status, category, location) ON public.pantry_items TO authenticated;
GRANT INSERT (household_id, pantry_item_id, name, is_checked, created_by, category, note)
 ON public.pantry_shopping_items TO authenticated;
GRANT UPDATE (pantry_item_id, name, is_checked, category, note)
 ON public.pantry_shopping_items TO authenticated;

-- Trigger execution does not require the caller's EXECUTE grant. The pure trim
-- helper is different: invoker triggers, CHECK constraints and index expressions
-- need it when authenticated clients perform their permitted item writes.
REVOKE EXECUTE ON FUNCTION public.handle_new_user(), public.handle_new_profile(),
 public.set_pantry_item_updated_at(), public.normalize_pantry_item_name(),
 public.prepare_shopping_item() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pantry_trim_item_name(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pantry_trim_item_name(text) TO authenticated;

-- Fail atomically rather than accidentally reduce a deployment-specific service
-- table grant inherited from PUBLIC. No service grant is added or revoked here.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM kan200_service_before
    WHERE allowed IS DISTINCT FROM has_table_privilege('service_role',oid,privilege)) THEN
    RAISE EXCEPTION 'KAN-200 changed effective service_role table privileges';
  END IF;
  IF EXISTS (SELECT 1 FROM kan200_service_columns_before
    WHERE allowed IS DISTINCT FROM has_column_privilege('service_role',oid,attnum,privilege))
    OR EXISTS (SELECT 1 FROM kan200_service_functions_before
    WHERE allowed IS DISTINCT FROM has_function_privilege('service_role',oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'KAN-200 changed effective service_role column/function privileges';
  END IF;
END;
$$;
COMMIT;
