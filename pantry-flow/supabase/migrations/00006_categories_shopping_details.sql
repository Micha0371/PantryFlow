-- Package G (KAN-155, KAN-153, KAN-159): three new categories, plus a category
-- and a note on shopping entries. Additive: no existing value is rewritten and
-- the new columns are nullable, so apps 0.1.1 and later keep working.
-- Hosted `db push` runs without the extensions schema on search_path, so this
-- file uses only core functions.
BEGIN;

ALTER TABLE public.pantry_items DROP CONSTRAINT pantry_items_category_valid;
ALTER TABLE public.pantry_items ADD CONSTRAINT pantry_items_category_valid CHECK (category IN (
  'dairy', 'grains', 'produce', 'protein', 'canned', 'frozen',
  'beverages', 'snacks', 'condiments', 'cleaning', 'personal', 'other',
  'meat_deli', 'ready_meals', 'bakery'
));

ALTER TABLE public.pantry_shopping_items
  ADD COLUMN category text,
  ADD COLUMN note text,
  ADD CONSTRAINT shopping_category_valid CHECK (category IS NULL OR category IN (
    'dairy', 'grains', 'produce', 'protein', 'canned', 'frozen',
    'beverages', 'snacks', 'condiments', 'cleaning', 'personal', 'other',
    'meat_deli', 'ready_meals', 'bakery'
  )),
  ADD CONSTRAINT shopping_note_valid CHECK (
    note IS NULL OR (char_length(note) BETWEEN 1 AND 80 AND note ~ '[^[:space:]]')
  );

GRANT INSERT (category, note) ON public.pantry_shopping_items TO authenticated;
GRANT UPDATE (category, note) ON public.pantry_shopping_items TO authenticated;

COMMIT;
