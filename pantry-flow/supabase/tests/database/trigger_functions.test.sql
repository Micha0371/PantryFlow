BEGIN;
CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(6);
SELECT ok(NOT has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE'),
  'anon cannot execute handle_new_user()');
SELECT ok(NOT has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE'),
  'authenticated cannot execute handle_new_user()');
SELECT ok(NOT has_function_privilege('anon', 'public.handle_new_profile()', 'EXECUTE'),
  'anon cannot execute handle_new_profile()');
SELECT ok(NOT has_function_privilege('authenticated', 'public.handle_new_profile()', 'EXECUTE'),
  'authenticated cannot execute handle_new_profile()');
SELECT lives_ok($$INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES ('00000000-0000-0000-0000-0000000000c1', 'pgtap.trigger@example.com', '{"name":"Carol"}'::jsonb)$$,
  'sign-up still works without caller EXECUTE on the trigger functions');
SELECT is((SELECT count(*)::int FROM public.profiles WHERE id = '00000000-0000-0000-0000-0000000000c1'), 1,
  'the sign-up trigger created the profile');
SELECT * FROM finish();
ROLLBACK;
