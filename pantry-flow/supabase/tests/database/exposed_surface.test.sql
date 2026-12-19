-- KAN-65: guard over the WHOLE client-reachable surface, not only the objects other tests name.
-- Default privileges give anon/authenticated arwdDxtm on every new table, EXECUTE on every new function
-- and rwU on every new sequence, so a future migration that forgets its REVOKE would pass every
-- per-object test. This file enumerates the effective grants of anon and authenticated (has_*_privilege
-- includes inherited and PUBLIC grants, independent of RLS) and compares them to a written allowlist.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(11);

-- Must equal supabase/config.toml [api] schemas; tests/exposed-surface.test.cjs enforces that.
-- exposed-schemas: public,graphql_public
CREATE TEMP TABLE exposed_schemas AS SELECT unnest(string_to_array('public,graphql_public', ',')) AS name;

-- Entry format: kind|object|role|privilege. Kinds: schema, table (any relation: table, partitioned
-- table, view, materialized view, foreign table), sequence, column, function (functions and procedures).
-- Column privileges already implied by a table-level privilege are folded into that table entry: columns
-- are reported only where has_table_privilege is false for the same privilege.
CREATE TEMP TABLE surface_allowlist(entry text PRIMARY KEY);
INSERT INTO surface_allowlist VALUES
 -- Schema USAGE. PostgREST/GraphQL need USAGE on the exposed schemas; the other schemas carry the
 -- Supabase platform default USAGE for anon and authenticated (no objects there are allowlisted below).
 ('schema|public|anon|USAGE'),('schema|public|authenticated|USAGE'),                       -- PostgREST exposed schema
 ('schema|graphql_public|anon|USAGE'),('schema|graphql_public|authenticated|USAGE'),       -- PostgREST exposed schema (GraphQL entry point)
 ('schema|auth|anon|USAGE'),('schema|auth|authenticated|USAGE'),                           -- Supabase default: auth.uid()/jwt() helpers used by RLS and defaults
 ('schema|extensions|anon|USAGE'),('schema|extensions|authenticated|USAGE'),               -- Supabase default: extension functions (pgcrypto, uuid) callable from SQL
 ('schema|graphql|anon|USAGE'),('schema|graphql|authenticated|USAGE'),                     -- Supabase default: pg_graphql internals behind graphql_public.graphql
 ('schema|realtime|anon|USAGE'),('schema|realtime|authenticated|USAGE'),                   -- Supabase default: Realtime service helpers
 ('schema|storage|anon|USAGE'),('schema|storage|authenticated|USAGE'),                     -- Supabase default: Storage API schema
 ('schema|supabase_functions|anon|USAGE'),('schema|supabase_functions|authenticated|USAGE'), -- Supabase default: database webhook helpers
 -- Table level: authenticated reads the five app tables and deletes list rows; anon holds nothing.
 ('table|public.profiles|authenticated|SELECT'),
 ('table|public.pantry_households|authenticated|SELECT'),
 ('table|public.pantry_household_members|authenticated|SELECT'),
 ('table|public.pantry_items|authenticated|SELECT'),('table|public.pantry_items|authenticated|DELETE'),
 ('table|public.pantry_shopping_items|authenticated|SELECT'),('table|public.pantry_shopping_items|authenticated|DELETE'),
 -- Column level: exactly writable_columns of original_grants.test.sql.
 ('column|public.profiles.name|authenticated|UPDATE'),('column|public.profiles.language|authenticated|UPDATE'),
 ('column|public.pantry_items.household_id|authenticated|INSERT'),('column|public.pantry_items.name|authenticated|INSERT'),
 ('column|public.pantry_items.status|authenticated|INSERT'),('column|public.pantry_items.category|authenticated|INSERT'),
 ('column|public.pantry_items.location|authenticated|INSERT'),('column|public.pantry_items.created_by|authenticated|INSERT'),
 ('column|public.pantry_items.name|authenticated|UPDATE'),('column|public.pantry_items.status|authenticated|UPDATE'),
 ('column|public.pantry_items.category|authenticated|UPDATE'),('column|public.pantry_items.location|authenticated|UPDATE'),
 ('column|public.pantry_shopping_items.household_id|authenticated|INSERT'),('column|public.pantry_shopping_items.pantry_item_id|authenticated|INSERT'),
 ('column|public.pantry_shopping_items.name|authenticated|INSERT'),('column|public.pantry_shopping_items.is_checked|authenticated|INSERT'),
 ('column|public.pantry_shopping_items.created_by|authenticated|INSERT'),('column|public.pantry_shopping_items.category|authenticated|INSERT'),
 ('column|public.pantry_shopping_items.note|authenticated|INSERT'),
 ('column|public.pantry_shopping_items.pantry_item_id|authenticated|UPDATE'),('column|public.pantry_shopping_items.name|authenticated|UPDATE'),
 ('column|public.pantry_shopping_items.is_checked|authenticated|UPDATE'),('column|public.pantry_shopping_items.category|authenticated|UPDATE'),
 ('column|public.pantry_shopping_items.note|authenticated|UPDATE'),
 -- EXECUTE: the one client-callable app helper and the GraphQL entry point (inert locally: pg_graphql is not installed; where it is enabled it serves the same grants and RLS).
 ('function|public.pantry_trim_item_name(text)|authenticated|EXECUTE'),
 ('function|graphql_public.graphql(text, text, jsonb, jsonb)|anon|EXECUTE'),
 ('function|graphql_public.graphql(text, text, jsonb, jsonb)|authenticated|EXECUTE');

-- Every effective privilege of anon/authenticated over the surface, as entries.
CREATE FUNCTION pg_temp.surface() RETURNS SETOF text LANGUAGE sql AS $f$
 WITH roles(r) AS (VALUES ('anon'),('authenticated')),
 rel AS (SELECT c.oid, c.relkind, n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
         WHERE n.nspname IN (SELECT name FROM exposed_schemas))
 SELECT format('schema|%s|%s|%s', n.nspname, r, p) FROM pg_namespace n CROSS JOIN roles CROSS JOIN unnest(ARRAY['USAGE','CREATE']) p
  WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\_toast%' AND n.nspname NOT LIKE 'pg\_temp%'
    AND has_schema_privilege(r, n.oid, p)
 UNION ALL
 SELECT format('table|%s.%s|%s|%s', nspname, relname, r, p) FROM rel CROSS JOIN roles
  CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
  WHERE relkind IN ('r','p','v','m','f') AND has_table_privilege(r, oid, p)
 UNION ALL
 SELECT format('sequence|%s.%s|%s|%s', nspname, relname, r, p) FROM rel CROSS JOIN roles
  CROSS JOIN unnest(ARRAY['USAGE','SELECT','UPDATE']) p
  WHERE relkind = 'S' AND has_sequence_privilege(r, oid, p)
 UNION ALL
 SELECT format('column|%s.%s.%s|%s|%s', nspname, relname, a.attname, r, p) FROM rel
  JOIN pg_attribute a ON a.attrelid = rel.oid AND a.attnum > 0 AND NOT a.attisdropped CROSS JOIN roles
  CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
  WHERE relkind IN ('r','p','v','m','f') AND has_column_privilege(r, rel.oid, a.attnum, p) AND NOT has_table_privilege(r, rel.oid, p)
 UNION ALL
 SELECT format('function|%s.%s(%s)|%s|EXECUTE', n.nspname, pr.proname, pg_catalog.oidvectortypes(pr.proargtypes), r)
  FROM pg_proc pr JOIN pg_namespace n ON n.oid=pr.pronamespace CROSS JOIN roles
  WHERE n.nspname IN (SELECT name FROM exposed_schemas) AND has_function_privilege(r, pr.oid, 'EXECUTE')
$f$;

-- SECURITY DEFINER functions of exposed schemas that a client can execute.
CREATE FUNCTION pg_temp.secdef_exposed() RETURNS SETOF text LANGUAGE sql AS $f$
 SELECT format('%s.%s(%s) %s', n.nspname, p.proname, pg_catalog.oidvectortypes(p.proargtypes), r.r)
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN (VALUES ('anon'),('authenticated')) r(r)
 WHERE n.nspname IN (SELECT name FROM exposed_schemas) AND p.prosecdef AND has_function_privilege(r.r, p.oid, 'EXECUTE')
$f$;

SELECT isnt_empty('SELECT 1 FROM exposed_schemas', 'the exposed schema list is not empty');

-- (a) every actual grant is allowlisted; (b) every allowlist entry is actually granted.
SELECT is(ARRAY(SELECT s FROM pg_temp.surface() s EXCEPT SELECT entry FROM surface_allowlist ORDER BY 1),
          ARRAY[]::text[], 'no client grant outside the allowlist');
SELECT is(ARRAY(SELECT entry FROM surface_allowlist EXCEPT SELECT s FROM pg_temp.surface() s ORDER BY 1),
          ARRAY[]::text[], 'no stale allowlist entry');

SELECT is(ARRAY(SELECT d FROM pg_temp.secdef_exposed() d ORDER BY 1),
  ARRAY[]::text[], 'no SECURITY DEFINER function in an exposed schema is executable by a client');

-- Negative control, after the main comparison so it cannot leak into it: objects created by the default
-- owner without any REVOKE must be reported, proving the detection query can fail.
CREATE TABLE public.zz_surface_control_table(id int);
CREATE FUNCTION public.zz_surface_control_fn() RETURNS int LANGUAGE sql AS 'SELECT 1';
CREATE SEQUENCE public.zz_surface_control_seq;
SELECT is(ARRAY(SELECT DISTINCT split_part(s,'|',1)||'|'||split_part(s,'|',2) FROM
   (SELECT s FROM pg_temp.surface() s EXCEPT SELECT entry FROM surface_allowlist) d(s) ORDER BY 1),
  ARRAY['function|public.zz_surface_control_fn()','sequence|public.zz_surface_control_seq','table|public.zz_surface_control_table'],
  'control: unrevoked table, function and sequence are each reported (inherited default grants)');
SELECT ok((SELECT count(*) FROM pg_temp.surface() s WHERE s LIKE '%zz\_surface\_control%' AND s LIKE '%|anon|%') > 0,
  'control: the inherited default grants reach anon');

-- Column branch: a client with no table-level privilege but a column-level grant must be reported.
CREATE TABLE public.zz_surface_control_cols(id int, secret int);
REVOKE ALL ON public.zz_surface_control_cols FROM anon, authenticated;
GRANT SELECT (id) ON public.zz_surface_control_cols TO authenticated;
SELECT is(ARRAY(SELECT s FROM pg_temp.surface() s WHERE s LIKE '%zz\_surface\_control\_cols%'),
  ARRAY['column|public.zz_surface_control_cols.id|authenticated|SELECT'],
  'control: a column-level grant without a table-level grant is reported (column branch)');
-- Schema branch: a new schema with USAGE for a client must be reported.
CREATE SCHEMA zz_surface_control_schema;
GRANT USAGE ON SCHEMA zz_surface_control_schema TO anon;
SELECT is(ARRAY(SELECT s FROM pg_temp.surface() s WHERE s LIKE '%zz\_surface\_control\_schema%'),
  ARRAY['schema|zz_surface_control_schema|anon|USAGE'],
  'control: a new schema granted to a client is reported (schema branch)');
-- SECURITY DEFINER branch: a client-executable SECURITY DEFINER function must be reported by that assertion's query.
CREATE FUNCTION public.zz_surface_control_definer() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1';
SELECT is(ARRAY(SELECT d FROM pg_temp.secdef_exposed() d ORDER BY 1),
  ARRAY['public.zz_surface_control_definer() anon','public.zz_surface_control_definer() authenticated'],
  'control: a client-executable SECURITY DEFINER function is reported (security definer branch)');

DROP TABLE public.zz_surface_control_cols;
DROP SCHEMA zz_surface_control_schema;
DROP FUNCTION public.zz_surface_control_definer();
DROP TABLE public.zz_surface_control_table;
DROP FUNCTION public.zz_surface_control_fn();
DROP SEQUENCE public.zz_surface_control_seq;
SELECT is(ARRAY(SELECT s FROM pg_temp.surface() s EXCEPT SELECT entry FROM surface_allowlist ORDER BY 1),
          ARRAY[]::text[], 'after dropping the control objects the surface is back to the allowlist');
SELECT is(ARRAY(SELECT entry FROM surface_allowlist EXCEPT SELECT s FROM pg_temp.surface() s ORDER BY 1),
          ARRAY[]::text[], 'after dropping the control objects no allowlist entry is stale');

SELECT * FROM finish();
ROLLBACK;
