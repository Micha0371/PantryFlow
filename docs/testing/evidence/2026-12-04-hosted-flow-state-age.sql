-- PantryFlow hosted read-only aggregate for OD-B7 (KAN-57, package I-a, task 3; optional).
-- Does Auth's 24 h flow_state cleanup run on hosted? Aggregates only: no ids, no user data.
-- If the oldest row is much older than 24 h, the cleanup is not enabled.
select count(*)                                              as flow_state_rows,
       count(*) filter (where created_at < now() - interval '24 hours') as older_than_24h,
       date_trunc('hour', now() - min(created_at))::text      as oldest_age_hours
from auth.flow_state;
