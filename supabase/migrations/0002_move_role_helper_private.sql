-- Keep the role helper out of the public API (Supabase security advisor).
create schema if not exists private;
alter function public.current_role_is(public.app_role[]) set schema private;
revoke all on function private.current_role_is(public.app_role[]) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.current_role_is(public.app_role[]) to authenticated;
