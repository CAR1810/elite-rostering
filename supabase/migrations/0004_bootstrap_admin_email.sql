-- Only a named email can become the first admin (stops a stranger claiming admin
-- by signing in before Carl does). Set it with:
--   insert into private.settings (key, value) values ('bootstrap_admin_email', 'name@company.co.uk');
create table private.settings (
  key   text primary key,
  value text not null
);

create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  existing_id uuid;
  boot_email text;
begin
  select id into existing_id from public.profiles
   where lower(email) = lower(new.email) and user_id is null
   limit 1;

  if existing_id is not null then
    update public.profiles set user_id = new.id, updated_at = now() where id = existing_id;
    return new;
  end if;

  select value into boot_email from private.settings where key = 'bootstrap_admin_email';
  if boot_email is not null and lower(boot_email) = lower(new.email)
     and not exists (select 1 from public.profiles where role = 'admin') then
    insert into public.profiles (user_id, role, first_name, last_name, email)
    values (new.id, 'admin', split_part(new.email, '@', 1), '', new.email);
  end if;
  return new;
end;
$$;
