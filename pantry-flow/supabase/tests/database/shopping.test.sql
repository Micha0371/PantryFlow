BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(79);

-- Fixture ids and expected error codes, defined once (KAN-27).
CREATE TEMP TABLE shopping_keys AS SELECT gen_random_uuid() AS alice,gen_random_uuid() AS bob,gen_random_uuid() AS outsider,
 '23505'::text AS duplicate,'42501'::text AS denied;
GRANT SELECT ON shopping_keys TO authenticated, anon;
INSERT INTO auth.users(id,email)
 SELECT alice,'pgtap.shopping.a@example.com' FROM shopping_keys
 UNION ALL SELECT bob,'pgtap.shopping.b@example.com' FROM shopping_keys;
CREATE TEMP TABLE shopping_homes AS SELECT owner_id,id AS household_id
 FROM public.pantry_households WHERE owner_id IN
 (SELECT alice FROM shopping_keys UNION ALL SELECT bob FROM shopping_keys);
INSERT INTO public.pantry_items(household_id,name,status,created_by)
 SELECT household_id,'Pantry milk','low',owner_id FROM shopping_homes;
CREATE TEMP TABLE shopping_links AS SELECT h.*,p.id AS pantry_id
 FROM shopping_homes h JOIN public.pantry_items p USING(household_id);
GRANT SELECT ON shopping_links TO authenticated;

-- Unrelated populated household, including the same name as the retention probe.
-- Snapshot all owned rows before testing; nothing below may alter this household.
INSERT INTO auth.users(id,email) SELECT outsider,'pgtap.shopping.foreign@example.com' FROM shopping_keys;
UPDATE public.profiles SET is_premium=true WHERE id=(SELECT outsider FROM shopping_keys);
CREATE TEMP TABLE foreign_home AS SELECT id FROM public.pantry_households
 WHERE owner_id=(SELECT outsider FROM shopping_keys);
INSERT INTO public.pantry_items(household_id,name,created_by)
 SELECT id,'Milk',(SELECT outsider FROM shopping_keys) FROM foreign_home;
INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT id,'Milk',(SELECT outsider FROM shopping_keys) FROM foreign_home;
CREATE TEMP TABLE foreign_snapshot AS SELECT
 (SELECT to_jsonb(p) FROM public.profiles p WHERE id=(SELECT outsider FROM shopping_keys)) AS profile,
 (SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=(SELECT id FROM foreign_home)) AS home,
 (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.user_id) FROM public.pantry_household_members m WHERE household_id=(SELECT id FROM foreign_home)) AS members,
 (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pantry_items p WHERE household_id=(SELECT id FROM foreign_home)) AS pantry,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM public.pantry_shopping_items s WHERE household_id=(SELECT id FROM foreign_home)) AS shopping;


SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',(SELECT alice::text FROM shopping_keys),true);
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,pantry_item_id,name,created_by)
 SELECT household_id,pantry_id,'  Milk  ',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'member creates linked item');
SELECT is((SELECT name FROM public.pantry_shopping_items),'Milk','name is trimmed');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'milk',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,(SELECT duplicate FROM shopping_keys),NULL,'manual and linked names share open namespace');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'   ',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'23514',NULL,'blank rejected');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,repeat('x',121),owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'23514',NULL,'overlong rejected');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,NULL,owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'23502',NULL,'null name rejected');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Milk  Fridge',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'double internal space remains distinct');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Milk Fridge',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'single internal space remains distinct');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET name='milk' WHERE name='Milk Fridge'$$,(SELECT duplicate FROM shopping_keys),NULL,'duplicate rename rejected');
SELECT lives_ok($$UPDATE public.pantry_shopping_items SET is_checked=true WHERE name='Milk'$$,'complete succeeds');
SELECT ok((SELECT completed_at IS NOT NULL FROM public.pantry_shopping_items WHERE name='Milk'),'completion timestamp set');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'milk',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'completed name can be added again');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET is_checked=false WHERE name='Milk'$$,(SELECT duplicate FROM shopping_keys),NULL,'reopen into duplicate rejected');
SELECT ok((SELECT is_checked AND completed_at IS NOT NULL FROM public.pantry_shopping_items WHERE name='Milk'),'failed reopen preserves completion');
SELECT lives_ok($$DELETE FROM public.pantry_shopping_items WHERE name='milk'$$,'explicit delete succeeds');
SELECT lives_ok($$UPDATE public.pantry_shopping_items SET is_checked=false WHERE name='Milk'$$,'reopen after conflict removal succeeds');
SELECT ok((SELECT completed_at IS NULL FROM public.pantry_shopping_items WHERE name='Milk'),'reopen clears completion time');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,pantry_item_id,name,created_by)
 SELECT a.household_id,b.pantry_id,'Foreign link',auth.uid() FROM shopping_links a,shopping_links b
 WHERE a.owner_id=auth.uid() AND b.owner_id<>auth.uid()$$,'23503',NULL,'cross-household pantry link rejected');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Foreign home',auth.uid() FROM shopping_links WHERE owner_id<>auth.uid()$$,(SELECT denied FROM shopping_keys),NULL,'foreign household insert denied');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Forged',(SELECT bob FROM shopping_keys) FROM shopping_links WHERE owner_id=auth.uid()$$,(SELECT denied FROM shopping_keys),NULL,'forged creator denied');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Null author',NULL FROM shopping_links WHERE owner_id=auth.uid()$$,(SELECT denied FROM shopping_keys),NULL,'null creator denied on creation');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET household_id=(SELECT bob FROM shopping_keys)$$,(SELECT denied FROM shopping_keys),NULL,'household immutable');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET created_by=auth.uid()$$,(SELECT denied FROM shopping_keys),NULL,'creator immutable');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET created_at=now()$$,(SELECT denied FROM shopping_keys),NULL,'creation time immutable');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET updated_at=now()$$,(SELECT denied FROM shopping_keys),NULL,'update time server managed');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET completed_at=now()$$,(SELECT denied FROM shopping_keys),NULL,'completion time server managed');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET id=gen_random_uuid()$$,(SELECT denied FROM shopping_keys),NULL,'identity immutable');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,completed_at)
 SELECT household_id,'Forged time',auth.uid(),now() FROM shopping_links WHERE owner_id=auth.uid()$$,(SELECT denied FROM shopping_keys),NULL,'inserted completion timestamp denied');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET is_checked=NULL$$,'23502',NULL,'null completion flag denied');
SELECT is((SELECT status FROM public.pantry_items WHERE created_by=auth.uid()),'low','shopping operations do not change pantry state');
SELECT lives_ok($$DELETE FROM public.pantry_items WHERE created_by=auth.uid()$$,'pantry deletion succeeds');
SELECT ok((SELECT pantry_item_id IS NULL FROM public.pantry_shopping_items WHERE name='Milk'),'pantry deletion clears only link');
SELECT is((SELECT name FROM public.pantry_shopping_items WHERE name='Milk'),'Milk','independent name retained');
SELECT ok((SELECT household_id IS NOT NULL FROM public.pantry_shopping_items WHERE name='Milk'),'shopping household retained');

-- Package G: category and note on shopping entries (KAN-153, KAN-159).
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat dairy',owner_id,'dairy' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category dairy accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat meat_deli',owner_id,'meat_deli' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category meat_deli accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat protein',owner_id,'protein' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category protein accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat produce',owner_id,'produce' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category produce accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat bakery',owner_id,'bakery' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category bakery accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat grains',owner_id,'grains' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category grains accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat canned',owner_id,'canned' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category canned accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat frozen',owner_id,'frozen' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category frozen accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat ready_meals',owner_id,'ready_meals' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category ready_meals accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat beverages',owner_id,'beverages' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category beverages accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat snacks',owner_id,'snacks' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category snacks accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat condiments',owner_id,'condiments' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category condiments accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat cleaning',owner_id,'cleaning' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category cleaning accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat personal',owner_id,'personal' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category personal accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat other',owner_id,'other' FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category other accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat null',owner_id,NULL FROM shopping_links WHERE owner_id=auth.uid()$$,'shopping category NULL accepted');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,category)
 SELECT household_id,'Cat bread',owner_id,'bread' FROM shopping_links WHERE owner_id=auth.uid()$$,'23514',NULL,'shopping category bread refused');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET category='bread' WHERE name='Cat null'$$,'23514',NULL,'shopping category update to bread refused');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,note)
 SELECT household_id,'Note one',owner_id,'x' FROM shopping_links WHERE owner_id=auth.uid()$$,'one character note accepted');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,note)
 SELECT household_id,'Note max',owner_id,repeat('y',80) FROM shopping_links WHERE owner_id=auth.uid()$$,'80 character note accepted');
SELECT lives_ok($$UPDATE public.pantry_shopping_items SET note=NULL WHERE name='Note one'$$,'NULL note accepted');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET note='' WHERE name='Note max'$$,'23514',NULL,'empty note refused');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET note='   ' WHERE name='Note max'$$,'23514',NULL,'blank note refused');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET note=repeat('z',81) WHERE name='Note max'$$,'23514',NULL,'81 character note refused');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,note)
 SELECT household_id,'Note emoji',owner_id,repeat(chr(127822),80) FROM shopping_links WHERE owner_id=auth.uid()$$,'80 multibyte code points accepted (counted in code points, not bytes)');
SELECT throws_ok($$UPDATE public.pantry_shopping_items SET note=repeat(chr(127822),81) WHERE name='Note emoji'$$,'23514',NULL,'81 multibyte code points refused');
SELECT ok(has_column_privilege('authenticated','public.pantry_shopping_items','category','INSERT')
 AND has_column_privilege('authenticated','public.pantry_shopping_items','note','INSERT')
 AND has_column_privilege('authenticated','public.pantry_shopping_items','category','UPDATE')
 AND has_column_privilege('authenticated','public.pantry_shopping_items','note','UPDATE'),'category and note are insertable and updatable');
SELECT ok(NOT has_column_privilege('authenticated','public.pantry_shopping_items','created_by','UPDATE')
 AND NOT has_column_privilege('authenticated','public.pantry_shopping_items','household_id','UPDATE')
 AND NOT has_column_privilege('anon','public.pantry_shopping_items','note','SELECT'),'other column grants stay as before');
DELETE FROM public.pantry_shopping_items WHERE name LIKE 'Cat %' OR name LIKE 'Note %';
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by,note)
 SELECT household_id,'Alice noted',owner_id,'keep' FROM shopping_links WHERE owner_id=auth.uid()$$,'fixture row with note for the foreign check');

RESET ROLE;
SET LOCAL ROLE anon;
SELECT throws_ok($$SELECT * FROM public.pantry_shopping_items$$,(SELECT denied FROM shopping_keys),NULL,'anonymous reads denied');
SELECT throws_ok($$INSERT INTO public.pantry_shopping_items(name) VALUES('Anon')$$,(SELECT denied FROM shopping_keys),NULL,'anonymous insert denied');
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub',(SELECT bob::text FROM shopping_keys),true);
SELECT is((SELECT count(*) FROM public.pantry_shopping_items),0::bigint,'foreign shopping invisible');
WITH changed AS (UPDATE public.pantry_shopping_items SET name='Stolen' RETURNING id)
 SELECT is((SELECT count(*) FROM changed),0::bigint,'foreign update touches zero');
WITH noted AS (UPDATE public.pantry_shopping_items SET note='Stolen note' RETURNING id)
 SELECT is((SELECT count(*) FROM noted),0::bigint,'foreign note update touches zero');
WITH removed AS (DELETE FROM public.pantry_shopping_items RETURNING id)
 SELECT is((SELECT count(*) FROM removed),0::bigint,'foreign delete touches zero');
SELECT lives_ok($$INSERT INTO public.pantry_shopping_items(household_id,name,created_by)
 SELECT household_id,'Milk',owner_id FROM shopping_links WHERE owner_id=auth.uid()$$,'different household may use same name');
RESET ROLE;
SELECT is((SELECT note FROM public.pantry_shopping_items WHERE name='Alice noted' AND household_id IN (SELECT household_id FROM shopping_homes)),'keep','foreign note update left the note');
DELETE FROM public.pantry_shopping_items WHERE name='Alice noted' AND household_id IN (SELECT household_id FROM shopping_homes);
UPDATE public.pantry_shopping_items SET created_by=(SELECT bob FROM shopping_keys)
 WHERE created_by=(SELECT alice FROM shopping_keys) AND name='Milk';
DELETE FROM auth.users WHERE id=(SELECT bob FROM shopping_keys);
SELECT ok((SELECT created_by IS NULL FROM public.pantry_shopping_items WHERE name='Milk' AND household_id IN (SELECT household_id FROM shopping_homes WHERE owner_id=(SELECT alice FROM shopping_keys))),'author deletion preserves shared item with null attribution');
SELECT is((SELECT count(*) FROM public.pantry_shopping_items WHERE household_id IN (SELECT household_id FROM shopping_homes)),3::bigint,'owner deletion removes only its household items');
DELETE FROM public.pantry_households WHERE owner_id=(SELECT alice FROM shopping_keys);
SELECT is((SELECT count(*) FROM public.pantry_shopping_items WHERE household_id IN (SELECT household_id FROM shopping_homes)),0::bigint,'household deletion cascades shopping items');
SELECT is((SELECT to_jsonb(p) FROM public.profiles p WHERE id=(SELECT outsider FROM shopping_keys)),(SELECT profile FROM foreign_snapshot),'unrelated profile unchanged');
SELECT is((SELECT to_jsonb(h) FROM public.pantry_households h WHERE id=(SELECT id FROM foreign_home)),(SELECT home FROM foreign_snapshot),'unrelated household unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.user_id) FROM public.pantry_household_members m WHERE household_id=(SELECT id FROM foreign_home)),(SELECT members FROM foreign_snapshot),'unrelated membership unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pantry_items p WHERE household_id=(SELECT id FROM foreign_home)),(SELECT pantry FROM foreign_snapshot),'unrelated pantry unchanged');
SELECT is((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM public.pantry_shopping_items s WHERE household_id=(SELECT id FROM foreign_home)),(SELECT shopping FROM foreign_snapshot),'unrelated shopping unchanged');
SELECT * FROM finish();
ROLLBACK;
