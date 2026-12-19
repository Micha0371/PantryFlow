-- One table of the row fingerprint (KAN-67); the script fills in the double-underscore words below.
-- Prints "<table> TAB <json>": count, aggregate md5 and the per-row md5 by key. The per-row map stays
-- in memory (keys are ids); only count and aggregate reach the evidence files.
SELECT '__LABEL__' || E'\t' || (
  SELECT jsonb_build_object(
    'count', count(*),
    'fingerprint', md5(coalesce(string_agg(r.t, '|' ORDER BY r.t), '')),
    'rows', coalesce(jsonb_object_agg(r.k, md5(r.t)), '{}'::jsonb))
  FROM (SELECT (__KEY__)::text AS k, (__ROW__) AS t FROM __TABLE__) r
)::text;
