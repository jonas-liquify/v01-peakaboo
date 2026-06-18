-- Restrict direct RPC access to security-definer helper functions.
-- Without this, are_friends() is callable via /rest/v1/rpc/are_friends by the anon role,
-- which would expose the friendship graph to anyone holding the publishable key.
revoke execute on function public.are_friends(uuid, uuid) from public, anon, authenticated;
grant execute on function public.are_friends(uuid, uuid) to service_role;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- The on_auth_user_created trigger still runs handle_new_user; trigger execution
-- is not subject to the EXECUTE privilege check.
