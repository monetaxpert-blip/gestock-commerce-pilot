-- Sauvegarde exacte de l'état d'une boutique avant suspension.
alter table public.shops
  add column if not exists suspended_plan text,
  add column if not exists suspended_trial_ends_at timestamptz,
  add column if not exists suspended_subscription_ends_at timestamptz,
  add column if not exists suspended_at timestamptz;

comment on column public.shops.suspended_plan is 'État du plan avant suspension, restauré sans déduction automatique.';
comment on column public.shops.suspended_trial_ends_at is 'Date de fin d''essai sauvegardée avant suspension.';
comment on column public.shops.suspended_subscription_ends_at is 'Date de fin d''abonnement sauvegardée avant suspension.';
comment on column public.shops.suspended_at is 'Horodatage de la sauvegarde de suspension.';

create or replace function public.bootstrap_platform_admin(_user_id uuid, _reason text default 'Initialisation')
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_inserted uuid;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' or auth.uid() is not null then
    raise exception 'Amorçage réservé au service système.' using errcode = 'GS403';
  end if;
  perform pg_advisory_xact_lock(hashtext('platform_admins'));
  if exists (select 1 from public.platform_admins where revoked_at is null) then
    raise exception 'Un administrateur existe déjà : amorçage refusé.' using errcode = 'GS409';
  end if;
  if not exists (select 1 from auth.users where id = _user_id and email_confirmed_at is not null) then
    raise exception 'Compte introuvable ou e-mail non confirmé.' using errcode = 'GS422';
  end if;
  insert into public.platform_admins (user_id, granted_by, granted_at, revoked_at, revoked_by)
  values (_user_id, null, now(), null, null)
  on conflict (user_id) do nothing
  returning user_id into v_inserted;
  if v_inserted is null then
    return jsonb_build_object('user_id', _user_id, 'status', 'existing_revoked');
  end if;
  insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, after_state)
  values (null, 'admin_bootstrap', _user_id, _reason, jsonb_build_object('admin', true));
  return jsonb_build_object('user_id', _user_id, 'status', 'granted');
end $$;

create or replace function public.admin_set_shop_suspended(_shop_id uuid, _suspended boolean, _reason text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_actor uuid := public._assert_platform_admin();
  v_shop public.shops;
  v_before jsonb;
begin
  if length(btrim(coalesce(_reason,''))) < 3 then
    raise exception 'Motif obligatoire (3 caractères minimum).' using errcode = 'GS422';
  end if;
  select * into v_shop from public.shops where id = _shop_id for update;
  if not found then raise exception 'Boutique introuvable.' using errcode = 'GS404'; end if;

  v_before := jsonb_build_object(
    'plan', v_shop.plan,
    'trial_ends_at', v_shop.trial_ends_at,
    'subscription_ends_at', v_shop.subscription_ends_at
  );

  if _suspended then
    if v_shop.plan = 'suspended' then
      return jsonb_build_object('status', 'unchanged', 'plan', v_shop.plan);
    end if;
    update public.shops set
      suspended_plan = v_shop.plan,
      suspended_trial_ends_at = v_shop.trial_ends_at,
      suspended_subscription_ends_at = v_shop.subscription_ends_at,
      suspended_at = now(),
      plan = 'suspended',
      updated_at = now()
    where id = _shop_id;
    insert into public.platform_admin_actions (actor_id, action, target_user_id, target_shop_id, reason, before_state, after_state)
    values (
      v_actor, 'shop_suspend', v_shop.owner_id, _shop_id, btrim(_reason), v_before,
      jsonb_build_object('plan', 'suspended', 'trial_ends_at', v_shop.trial_ends_at, 'subscription_ends_at', v_shop.subscription_ends_at)
    );
    return jsonb_build_object('status', 'updated', 'plan', 'suspended');
  end if;

  if v_shop.plan <> 'suspended' then
    return jsonb_build_object('status', 'unchanged', 'plan', v_shop.plan);
  end if;

  if v_shop.suspended_at is null
     or v_shop.suspended_plan not in ('trial', 'active')
     or v_shop.suspended_trial_ends_at is null then
    insert into public.platform_admin_actions (actor_id, action, target_user_id, target_shop_id, reason, before_state, after_state)
    values (v_actor, 'shop_reactivation_requires_review', v_shop.owner_id, _shop_id, btrim(_reason), v_before, v_before);
    return jsonb_build_object('status', 'requires_review', 'plan', 'suspended');
  end if;

  update public.shops set
    plan = v_shop.suspended_plan,
    trial_ends_at = v_shop.suspended_trial_ends_at,
    subscription_ends_at = v_shop.suspended_subscription_ends_at,
    suspended_plan = null,
    suspended_trial_ends_at = null,
    suspended_subscription_ends_at = null,
    suspended_at = null,
    updated_at = now()
  where id = _shop_id;

  insert into public.platform_admin_actions (actor_id, action, target_user_id, target_shop_id, reason, before_state, after_state)
  values (
    v_actor, 'shop_reactivate', v_shop.owner_id, _shop_id, btrim(_reason), v_before,
    jsonb_build_object('plan', v_shop.suspended_plan, 'trial_ends_at', v_shop.suspended_trial_ends_at, 'subscription_ends_at', v_shop.suspended_subscription_ends_at)
  );
  return jsonb_build_object('status', 'updated', 'plan', v_shop.suspended_plan);
end $$;

revoke execute on function public.bootstrap_platform_admin(uuid, text), public.admin_set_shop_suspended(uuid, boolean, text) from public, anon;
revoke execute on function public.admin_set_shop_suspended(uuid, boolean, text) from authenticated;
grant execute on function public.admin_set_shop_suspended(uuid, boolean, text) to authenticated;
grant execute on function public.bootstrap_platform_admin(uuid, text) to service_role;

-- Reprise unique : ne jamais réactiver une ligne révoquée existante.
do $$
declare v_id uuid; v_inserted uuid;
begin
  if not exists (select 1 from public.platform_admins where revoked_at is null) then
    select id into v_id from auth.users where lower(email) = 'supportgestock@gmail.com' and email_confirmed_at is not null;
    if v_id is not null then
      insert into public.platform_admins (user_id, granted_by)
      values (v_id, null)
      on conflict (user_id) do nothing
      returning user_id into v_inserted;
      if v_inserted is not null then
        insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, after_state)
        values (null, 'admin_bootstrap', v_id, 'Reprise de l''administrateur existant', jsonb_build_object('admin', true));
      end if;
    end if;
  end if;
end $$;