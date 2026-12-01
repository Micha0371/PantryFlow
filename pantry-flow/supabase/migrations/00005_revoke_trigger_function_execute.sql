-- KAN-133 / SEC-07: public.handle_new_user() and public.handle_new_profile()
-- are SECURITY DEFINER trigger functions that still held the default EXECUTE
-- grant for PUBLIC, anon and authenticated, which the Supabase Security Advisor
-- flags as callable through the API. Triggers run as the table owner and need
-- no caller privilege, so revoke it, as 00004 does for prepare_shopping_item().
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_profile() FROM PUBLIC, anon, authenticated;
