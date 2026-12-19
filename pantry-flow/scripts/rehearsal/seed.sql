-- Synthetic seed rows of the KAN-67 rehearsal, one section per migration step. Run as postgres through
-- psql with -v uN=<uuid>; users come from the Auth admin API, so profile, household and owner
-- membership already exist (the signup triggers ran). Names are chosen valid for the migration
-- that follows: no padding and no duplicate within a household before 00003.

-- @@ 00001
-- U6 joins U5's household as a member; its own household goes (its membership cascades).
DELETE FROM public.pantry_households WHERE owner_id = :'u6'::uuid;
INSERT INTO public.pantry_household_members (household_id, user_id, role)
SELECT id, :'u6'::uuid, 'member' FROM public.pantry_households WHERE owner_id = :'u5'::uuid;
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT h.id, v.name, v.status, v.category, v.location, v.author::uuid
FROM (VALUES
  (:'u1', 'Milk',            'in_stock', 'dairy',      'fridge',  :'u1'),
  (:'u1', 'Rice',            'low',      'grains',     'pantry',  :'u1'),
  (:'u1', 'Frozen peas',     'in_stock', 'frozen',     'freezer', :'u1'),
  (:'u1', 'Olive oil',       'out',      'condiments', 'cabinet', :'u1'),
  (:'u2', 'Milk',            'low',      'dairy',      'fridge',  :'u2'),
  (:'u2', 'Bananas',         'in_stock', 'produce',    'counter', :'u2'),
  (:'u2', 'Dish soap',       'out',      'cleaning',   'cabinet', :'u2'),
  (:'u3', 'Pasta',           'in_stock', 'grains',     'pantry',  :'u3'),
  (:'u3', 'Tomato soup',     'low',      'canned',     'pantry',  :'u3'),
  (:'u3', 'Chips',           'in_stock', 'snacks',     'other',   :'u3'),
  (:'u4', 'Eggs',            'in_stock', 'protein',    'fridge',  :'u4'),
  (:'u4', 'Apple juice',     'low',      'beverages',  'fridge',  :'u4'),
  (:'u4', 'Salt',            'in_stock', 'condiments', 'cabinet', :'u4'),
  (:'u4', 'Shampoo',         'out',      'personal',   'other',   :'u4'),
  (:'u4', 'Beans',           'in_stock', 'canned',     'pantry',  :'u4'),
  (:'u5', 'Oats',            'in_stock', 'grains',     'pantry',  :'u5'),
  (:'u5', 'Butter',          'low',      'dairy',      'fridge',  :'u5'),
  (:'u5', 'Chicken',         'in_stock', 'protein',    'freezer', :'u6'),
  (:'u5', 'Coffee',          'out',      'beverages',  'cabinet', :'u6')
) v(owner, name, status, category, location, author)
JOIN public.pantry_households h ON h.owner_id = v.owner::uuid;

-- @@ 00002
-- U7 carries a profile name of exactly 100 characters (from signup metadata); U8 a German profile.
UPDATE public.profiles SET language = 'de' WHERE id = :'u8'::uuid;

-- @@ 00003
-- Interior spaces, mixed case, unicode, and one padded name the new trigger trims.
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT h.id, v.name, v.status, v.category, v.location, h.owner_id
FROM (VALUES
  (:'u1', 'Olive  Oil  Extra Virgin', 'in_stock', 'condiments', 'pantry'),
  (:'u2', 'Crème fraîche',            'low',      'dairy',      'fridge'),
  (:'u4', 'Greek   Yoghurt',          'in_stock', 'dairy',      'fridge'),
  (:'u4', 'kEFIr',                    'out',      'beverages',  'fridge'),
  (:'u2', ' Tea ',                    'in_stock', 'beverages',  'cabinet')
) v(owner, name, status, category, location)
JOIN public.pantry_households h ON h.owner_id = v.owner::uuid;

-- @@ 00004
-- Open, checked (completed_at comes from the trigger), linked and unlinked rows; one open name in two households.
INSERT INTO public.pantry_shopping_items (household_id, pantry_item_id, name, is_checked, created_by)
SELECT h.id, (SELECT i.id FROM public.pantry_items i WHERE i.household_id = h.id AND i.name = v.link),
  v.name, v.checked, h.owner_id
FROM (VALUES
  (:'u1', 'Butter',  false, NULL::text),
  (:'u1', 'Bread',   true,  NULL),
  (:'u1', 'Milk',    false, 'Milk'),
  (:'u1', 'Candles', false, NULL),
  (:'u2', 'Milk',    false, NULL),
  (:'u3', 'Matches', false, NULL),
  (:'u4', 'Eggs',    false, 'Eggs')
) v(owner, name, checked, link)
JOIN public.pantry_households h ON h.owner_id = v.owner::uuid;

-- @@ 00004-link-ids
-- The linked pantry item of U4 and the shopping row that points at it (ids stay in memory).
SELECT i.id || ' ' || s.id FROM public.pantry_items i
JOIN public.pantry_shopping_items s ON s.pantry_item_id = i.id
JOIN public.pantry_households h ON h.id = i.household_id AND h.owner_id = :'u4'::uuid
WHERE i.name = 'Eggs';

-- @@ 00004-u9
-- U9 joins U5's shared household as a member (its own household goes) and authors rows there.
DELETE FROM public.pantry_households WHERE owner_id = :'u9'::uuid;
INSERT INTO public.pantry_household_members (household_id, user_id, role)
SELECT id, :'u9'::uuid, 'member' FROM public.pantry_households WHERE owner_id = :'u5'::uuid;
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, v.name, 'in_stock', 'condiments', 'pantry', :'u9'::uuid
FROM public.pantry_households, (VALUES ('Honey'), ('Jam')) v(name) WHERE owner_id = :'u5'::uuid;
INSERT INTO public.pantry_shopping_items (household_id, name, created_by)
SELECT id, v.name, :'u9'::uuid
FROM public.pantry_households, (VALUES ('Sugar'), ('Flour')) v(name) WHERE owner_id = :'u5'::uuid;

-- @@ 00004-u9-check
-- "account,profile,membership,items,shopping,items with NULL author,shopping with NULL author" for U9's rows.
SELECT (SELECT count(*) FROM auth.users WHERE id = :'u9'::uuid)
  || ',' || (SELECT count(*) FROM public.profiles WHERE id = :'u9'::uuid)
  || ',' || (SELECT count(*) FROM public.pantry_household_members WHERE user_id = :'u9'::uuid)
  || ',' || (SELECT count(*) FROM public.pantry_items WHERE name IN ('Honey', 'Jam'))
  || ',' || (SELECT count(*) FROM public.pantry_shopping_items WHERE name IN ('Sugar', 'Flour'))
  || ',' || (SELECT count(*) FROM public.pantry_items WHERE name IN ('Honey', 'Jam') AND created_by IS NULL)
  || ',' || (SELECT count(*) FROM public.pantry_shopping_items WHERE name IN ('Sugar', 'Flour') AND created_by IS NULL);

-- @@ 00006
INSERT INTO public.pantry_shopping_items (household_id, name, category, note, created_by)
SELECT h.id, v.name, v.category, v.note, h.owner_id
FROM (VALUES
  (:'u1', 'Salmon', 'protein', 'for Friday'),
  (:'u2', 'Rolls',  'bakery',  'fresh')
) v(owner, name, category, note)
JOIN public.pantry_households h ON h.owner_id = v.owner::uuid;
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT h.id, v.name, v.status, v.category, v.location, h.owner_id
FROM (VALUES
  (:'u1', 'Ham',       'in_stock', 'meat_deli',   'fridge'),
  (:'u2', 'Lasagne',   'low',      'ready_meals', 'freezer'),
  (:'u4', 'Sourdough', 'in_stock', 'bakery',      'counter')
) v(owner, name, status, category, location)
JOIN public.pantry_households h ON h.owner_id = v.owner::uuid;

-- @@ 00007-pending
-- U4 as the operator leaves it after the intent (operator guide, section 7).
SELECT public.pf_deletion_operator_fence(:'u4'::uuid);
UPDATE public.account_deletion_requests
SET state = 'pending', request_id = gen_random_uuid(), started_at = clock_timestamp(), ticket = NULL
WHERE user_id = :'u4'::uuid;

-- @@ 00007-cascade-ids
-- "<table> TAB <key>" of every row the deletion of :u removes (keys stay in memory).
SELECT 'auth.users' || E'\t' || id FROM auth.users WHERE id = :'u'::uuid;
SELECT 'public.profiles' || E'\t' || id FROM public.profiles WHERE id = :'u'::uuid;
SELECT 'public.pantry_households' || E'\t' || id FROM public.pantry_households WHERE owner_id = :'u'::uuid;
SELECT 'public.pantry_household_members' || E'\t' || id FROM public.pantry_household_members
WHERE user_id = :'u'::uuid OR household_id IN (SELECT id FROM public.pantry_households WHERE owner_id = :'u'::uuid);
SELECT 'public.pantry_items' || E'\t' || id FROM public.pantry_items
WHERE household_id IN (SELECT id FROM public.pantry_households WHERE owner_id = :'u'::uuid);
SELECT 'public.pantry_shopping_items' || E'\t' || id FROM public.pantry_shopping_items
WHERE household_id IN (SELECT id FROM public.pantry_households WHERE owner_id = :'u'::uuid);
SELECT 'public.account_deletion_requests' || E'\t' || user_id FROM public.account_deletion_requests WHERE user_id = :'u'::uuid;

-- @@ 00007-remaining
-- After the deletion of :u: one count per table for that user's footprint, then the admission flag.
SELECT (SELECT count(*) FROM auth.users WHERE id = :'u'::uuid)
  || ',' || (SELECT count(*) FROM public.profiles WHERE id = :'u'::uuid)
  || ',' || (SELECT count(*) FROM public.pantry_households WHERE owner_id = :'u'::uuid)
  || ',' || (SELECT count(*) FROM public.pantry_household_members WHERE user_id = :'u'::uuid)
  || ',' || (SELECT count(*) FROM public.account_deletion_requests WHERE user_id = :'u'::uuid)
  || ',' || (SELECT paused FROM public.account_deletion_admission WHERE id = 1);
