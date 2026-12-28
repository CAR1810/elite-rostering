-- Phones using the App Store / Google Play app. They share push_subscriptions with the browser version, so
-- everything that asks "does this person have notifications on?" keeps working. endpoint is apns:<token> or
-- fcm:<token>, and the two browser keys are empty. A phone belongs to whoever signed in on it last.
create or replace function public.save_app_device(p_platform text, p_token text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := private.my_profile_id();
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_platform is null or p_platform not in ('apns', 'fcm') or p_token is null or length(p_token) not between 32 and 4096 or p_token !~ '^[A-Za-z0-9_:-]+$' then
    raise exception 'Not a phone token';
  end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, user_agent)
  values (me, p_platform || ':' || p_token, '', '', case p_platform when 'apns' then 'iPhone app' else 'Android app' end)
  on conflict (endpoint) do update set profile_id = excluded.profile_id;
end;
$$;
revoke execute on function public.save_app_device(text, text) from public, anon;
grant execute on function public.save_app_device(text, text) to authenticated;
