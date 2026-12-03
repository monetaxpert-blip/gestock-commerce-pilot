-- Update the single authorized GESTOCK administrator account.
create or replace function public.is_gestock_admin()
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $function$
  select exists (
    select 1
    from auth.users u
    where u.id = (select auth.uid())
      and lower(u.email) = 'supportgestock@gmail.com'
      and u.email_confirmed_at is not null
  )
$function$;
