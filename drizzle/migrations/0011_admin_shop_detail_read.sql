create or replace function public.admin_get_shop(_shop_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._assert_platform_admin();
  return (
    select row_to_json(x) from (
      select s.id, s.name, s.city, s.phone, s.address, s.sector, s.plan,
             s.trial_ends_at, s.subscription_ends_at, s.created_at, s.updated_at,
             s.suspended_at, s.suspended_plan, s.suspended_trial_ends_at,
             s.suspended_subscription_ends_at, s.owner_id, u.email as owner_email
      from public.shops s
      left join auth.users u on u.id = s.owner_id
      where s.id = _shop_id
    ) x
  );
end $$;

revoke execute on function public.admin_get_shop(uuid) from public, anon;
grant execute on function public.admin_get_shop(uuid) to authenticated;