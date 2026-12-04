create or replace function public.is_gestock_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and lower(u.email) = 'supportgestock@gmail.com'
      and u.email_confirmed_at is not null
  )
$$;

revoke execute on function public.is_gestock_admin() from public, anon;
grant execute on function public.is_gestock_admin() to authenticated, service_role;