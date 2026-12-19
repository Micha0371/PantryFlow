-- Bad rows and their explicit forward-fixes for the refusal cases (KAN-67 D3). Each bad-row section
-- prints the ids it created or changed (kept in memory); a fix corrects the row, never merges or deletes it.

-- @@ n1-bad
UPDATE public.profiles SET language = 'fr' WHERE id = :'bad'::uuid RETURNING id;
-- @@ n1-fix
UPDATE public.profiles SET language = 'en' WHERE id = :'bad'::uuid;

-- @@ n2-bad
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, 'Saffron', 'in_stock', 'spices', 'pantry', owner_id FROM public.pantry_households WHERE owner_id = :'u1'::uuid RETURNING id;
-- @@ n2-fix
UPDATE public.pantry_items SET category = 'other' WHERE id = :'bad'::uuid;

-- @@ n3a-bad
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, repeat('x', 121), 'in_stock', 'other', 'pantry', owner_id FROM public.pantry_households WHERE owner_id = :'u1'::uuid RETURNING id;
-- @@ n3a-fix
UPDATE public.pantry_items SET name = 'Long name' WHERE id = :'bad'::uuid;

-- @@ n3b-bad
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, '   ', 'in_stock', 'other', 'pantry', owner_id FROM public.pantry_households WHERE owner_id = :'u1'::uuid RETURNING id;
-- @@ n3b-fix
UPDATE public.pantry_items SET name = 'Spaces' WHERE id = :'bad'::uuid;

-- @@ n4-bad
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, ' milk', 'in_stock', 'dairy', 'fridge', owner_id FROM public.pantry_households WHERE owner_id = :'u1'::uuid RETURNING id;
-- @@ n4-fix
UPDATE public.pantry_items SET name = 'Whole milk' WHERE id = :'bad'::uuid;

-- @@ n5-bad
INSERT INTO public.pantry_items (household_id, name, status, category, location, created_by)
SELECT id, 'Rice ', 'in_stock', 'grains', 'pantry', owner_id FROM public.pantry_households WHERE owner_id = :'u2'::uuid RETURNING id;
-- @@ n5-fix
UPDATE public.pantry_items SET name = 'Rice' WHERE id = :'bad'::uuid;

-- @@ n6-precondition
-- 00007 has no row precondition: the multi-member household from 00001 exists and the migration still applies.
SELECT count(*) FROM (SELECT household_id FROM public.pantry_household_members GROUP BY household_id HAVING count(*) > 1) t;
