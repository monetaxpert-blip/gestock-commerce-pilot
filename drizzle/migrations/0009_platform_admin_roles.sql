-- Rôles administrateurs plateforme par UUID + journal d'actions. Réexécutable.
create table if not exists public.platform_admins (
  user_id uuid primary key,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid
);
create table if not exists public.platform_admin_actions (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  action text not null,
  target_user_id uuid,
  target_shop_id uuid,
  reason text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);

-- Refuser une table existante incompatible au lieu de la masquer.
do $$
declare r record; v_type text; v_null text;
begin
  for r in select * from (values
    ('platform_admins','user_id','uuid','NO'),('platform_admins','granted_by','uuid','YES'),
    ('platform_admins','granted_at','timestamp with time zone','NO'),('platform_admins','revoked_at','timestamp with time zone','YES'),
    ('platform_admins','revoked_by','uuid','YES'),
    ('platform_admin_actions','id','uuid','NO'),('platform_admin_actions','actor_id','uuid','YES'),
    ('platform_admin_actions','action','text','NO'),('platform_admin_actions','target_user_id','uuid','YES'),
    ('platform_admin_actions','target_shop_id','uuid','YES'),('platform_admin_actions','reason','text','YES'),
    ('platform_admin_actions','before_state','jsonb','YES'),('platform_admin_actions','after_state','jsonb','YES'),
    ('platform_admin_actions','created_at','timestamp with time zone','NO')) as t(tbl,col,typ,nul)
  loop
    select data_type, is_nullable into v_type, v_null from information_schema.columns
     where table_schema='public' and table_name=r.tbl and column_name=r.col;
    if v_type is null then raise exception 'Schéma incompatible : %.% manquante', r.tbl, r.col; end if;
    if v_type <> r.typ or v_null <> r.nul then
      raise exception 'Schéma incompatible : %.% est % (nullable %), attendu % (nullable %)', r.tbl, r.col, v_type, v_null, r.typ, r.nul;
    end if;
  end loop;
end $$;

create index if not exists platform_admin_actions_created_idx on public.platform_admin_actions (created_at desc);

revoke all on public.platform_admins, public.platform_admin_actions from anon, authenticated;
grant select on public.platform_admins, public.platform_admin_actions to authenticated;
grant all on public.platform_admins, public.platform_admin_actions to service_role;
alter table public.platform_admins enable row level security;
alter table public.platform_admin_actions enable row level security;

create or replace function public.is_platform_admin(_user_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.platform_admins a join auth.users u on u.id = a.user_id
    where a.user_id = _user_id and a.revoked_at is null and u.email_confirmed_at is not null
  )
$$;

-- Les politiques et fonctions existantes appellent is_gestock_admin() : on la rebranche sur les rôles, sans e-mail codé.
create or replace function public.is_gestock_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_platform_admin((select auth.uid())) $$;

drop policy if exists platform_admins_select_admin on public.platform_admins;
create policy platform_admins_select_admin on public.platform_admins for select to authenticated using (public.is_gestock_admin());
drop policy if exists platform_admin_actions_select_admin on public.platform_admin_actions;
create policy platform_admin_actions_select_admin on public.platform_admin_actions for select to authenticated using (public.is_gestock_admin());

create or replace function public._assert_platform_admin()
returns uuid language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_platform_admin(auth.uid()) then
    raise exception 'Accès administrateur refusé.' using errcode = 'GS403';
  end if;
  return auth.uid();
end $$;

-- Amorçage : service_role uniquement, seulement s'il n'existe aucun admin actif. Acteur NULL (système).
create or replace function public.bootstrap_platform_admin(_user_id uuid, _reason text default 'Initialisation')
returns jsonb language plpgsql security definer set search_path = public
as $$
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
  on conflict (user_id) do update set granted_by = null, granted_at = now(), revoked_at = null, revoked_by = null;
  insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, after_state)
  values (null, 'admin_bootstrap', _user_id, _reason, jsonb_build_object('admin', true));
  return jsonb_build_object('user_id', _user_id, 'status', 'granted');
end $$;

create or replace function public.grant_platform_admin(_user_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_actor uuid := public._assert_platform_admin(); v_was boolean;
begin
  if length(btrim(coalesce(_reason,''))) < 3 then raise exception 'Motif obligatoire (3 caractères minimum).' using errcode = 'GS422'; end if;
  if not exists (select 1 from auth.users where id = _user_id and email_confirmed_at is not null) then
    raise exception 'Compte introuvable ou e-mail non confirmé.' using errcode = 'GS422';
  end if;
  v_was := public.is_platform_admin(_user_id);
  if v_was then return jsonb_build_object('user_id', _user_id, 'status', 'already_admin'); end if;
  insert into public.platform_admins (user_id, granted_by, granted_at)
  values (_user_id, v_actor, now())
  on conflict (user_id) do update set granted_by = v_actor, granted_at = now(), revoked_at = null, revoked_by = null;
  insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, before_state, after_state)
  values (v_actor, 'admin_grant', _user_id, btrim(_reason), jsonb_build_object('admin', false), jsonb_build_object('admin', true));
  return jsonb_build_object('user_id', _user_id, 'status', 'granted');
end $$;

create or replace function public.revoke_platform_admin(_user_id uuid, _reason text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_actor uuid := public._assert_platform_admin(); v_remaining int;
begin
  if length(btrim(coalesce(_reason,''))) < 3 then raise exception 'Motif obligatoire (3 caractères minimum).' using errcode = 'GS422'; end if;
  perform pg_advisory_xact_lock(hashtext('platform_admins'));
  if not exists (select 1 from public.platform_admins where user_id = _user_id and revoked_at is null) then
    return jsonb_build_object('user_id', _user_id, 'status', 'not_admin');
  end if;
  select count(*) into v_remaining from public.platform_admins a join auth.users u on u.id = a.user_id
   where a.revoked_at is null and u.email_confirmed_at is not null and a.user_id <> _user_id;
  if v_remaining = 0 then
    raise exception 'Impossible de retirer le dernier administrateur actif.' using errcode = 'GS409';
  end if;
  update public.platform_admins set revoked_at = now(), revoked_by = v_actor where user_id = _user_id;
  insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, before_state, after_state)
  values (v_actor, 'admin_revoke', _user_id, btrim(_reason), jsonb_build_object('admin', true), jsonb_build_object('admin', false));
  return jsonb_build_object('user_id', _user_id, 'status', 'revoked');
end $$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._assert_platform_admin();
  return jsonb_build_object(
    'shops', (select count(*) from public.shops),
    'trial_shops', (select count(*) from public.shops where plan = 'trial' and trial_ends_at > now()),
    'active_shops', (select count(*) from public.shops where plan = 'active' and subscription_ends_at > now()),
    'expired_shops', (select count(*) from public.shops where plan <> 'suspended' and coalesce(subscription_ends_at, trial_ends_at) <= now() and not (plan='trial' and trial_ends_at > now())),
    'suspended_shops', (select count(*) from public.shops where plan = 'suspended'),
    'users', (select count(*) from auth.users),
    'pending_requests', (select count(*) from public.subscription_requests where status = 'pending'),
    'admins', (select count(*) from public.platform_admins where revoked_at is null)
  );
end $$;

create or replace function public.admin_list_shops(_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._assert_platform_admin();
  return coalesce((select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
    select s.id, s.name, s.city, s.phone, s.plan, s.trial_ends_at, s.subscription_ends_at, s.created_at,
           s.owner_id, u.email as owner_email
    from public.shops s left join auth.users u on u.id = s.owner_id
    where _search is null or s.name ilike '%' || _search || '%' or u.email ilike '%' || _search || '%'
    order by s.created_at desc limit 500) x), '[]'::jsonb);
end $$;

create or replace function public.admin_list_users(_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._assert_platform_admin();
  return coalesce((select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
    select u.id, u.email, u.created_at, u.email_confirmed_at, u.last_sign_in_at,
           s.id as shop_id, s.name as shop_name,
           public.is_platform_admin(u.id) as is_admin
    from auth.users u left join public.shops s on s.owner_id = u.id
    where _search is null or u.email ilike '%' || _search || '%'
    order by u.created_at desc limit 500) x), '[]'::jsonb);
end $$;

create or replace function public.admin_list_actions(_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public._assert_platform_admin();
  return coalesce((select jsonb_agg(row_to_json(x) order by x.created_at desc) from (
    select a.id, a.action, a.actor_id, ua.email as actor_email, a.target_user_id, ut.email as target_email,
           a.target_shop_id, s.name as target_shop_name, a.reason, a.before_state, a.after_state, a.created_at
    from public.platform_admin_actions a
    left join auth.users ua on ua.id = a.actor_id
    left join auth.users ut on ut.id = a.target_user_id
    left join public.shops s on s.id = a.target_shop_id
    order by a.created_at desc limit least(greatest(coalesce(_limit,200),1),500)) x), '[]'::jsonb);
end $$;

-- Suspension / réactivation d'une boutique, avec motif et état avant/après.
create or replace function public.admin_set_shop_suspended(_shop_id uuid, _suspended boolean, _reason text)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare v_actor uuid := public._assert_platform_admin(); v_shop public.shops; v_new text;
begin
  if length(btrim(coalesce(_reason,''))) < 3 then raise exception 'Motif obligatoire (3 caractères minimum).' using errcode = 'GS422'; end if;
  select * into v_shop from public.shops where id = _shop_id for update;
  if not found then raise exception 'Boutique introuvable.' using errcode = 'GS404'; end if;
  if _suspended then v_new := 'suspended';
  elsif v_shop.plan <> 'suspended' then return jsonb_build_object('status', 'unchanged', 'plan', v_shop.plan);
  elsif v_shop.subscription_ends_at is not null and v_shop.subscription_ends_at > now() then v_new := 'active';
  else v_new := 'trial'; end if;
  if v_new = v_shop.plan then return jsonb_build_object('status', 'unchanged', 'plan', v_shop.plan); end if;
  update public.shops set plan = v_new, updated_at = now() where id = _shop_id;
  insert into public.platform_admin_actions (actor_id, action, target_user_id, target_shop_id, reason, before_state, after_state)
  values (v_actor, case when _suspended then 'shop_suspend' else 'shop_reactivate' end, v_shop.owner_id, _shop_id, btrim(_reason),
    jsonb_build_object('plan', v_shop.plan, 'trial_ends_at', v_shop.trial_ends_at, 'subscription_ends_at', v_shop.subscription_ends_at),
    jsonb_build_object('plan', v_new, 'trial_ends_at', v_shop.trial_ends_at, 'subscription_ends_at', v_shop.subscription_ends_at));
  return jsonb_build_object('status', 'updated', 'plan', v_new);
end $$;

-- Droits minimaux : rien pour anon/public.
revoke execute on function public.is_platform_admin(uuid), public._assert_platform_admin(), public.bootstrap_platform_admin(uuid, text),
  public.grant_platform_admin(uuid, text), public.revoke_platform_admin(uuid, text), public.admin_overview(), public.admin_list_shops(text),
  public.admin_list_users(text), public.admin_list_actions(integer), public.admin_set_shop_suspended(uuid, boolean, text), public.is_gestock_admin()
  from public, anon;
grant execute on function public.is_gestock_admin(), public.grant_platform_admin(uuid, text), public.revoke_platform_admin(uuid, text),
  public.admin_overview(), public.admin_list_shops(text), public.admin_list_users(text), public.admin_list_actions(integer),
  public.admin_set_shop_suspended(uuid, boolean, text), public.is_platform_admin(uuid) to authenticated;
grant execute on function public.bootstrap_platform_admin(uuid, text), public.is_platform_admin(uuid), public.is_gestock_admin() to service_role;
revoke execute on function public._assert_platform_admin() from authenticated;

-- Continuité : reprend l'administrateur actuel (compte confirmé) s'il n'existe encore aucun admin. Acteur NULL = système.
do $$
declare v_id uuid;
begin
  if not exists (select 1 from public.platform_admins where revoked_at is null) then
    select id into v_id from auth.users where lower(email) = 'supportgestock@gmail.com' and email_confirmed_at is not null;
    if v_id is not null then
      insert into public.platform_admins (user_id, granted_by) values (v_id, null) on conflict (user_id) do update set revoked_at = null, revoked_by = null;
      insert into public.platform_admin_actions (actor_id, action, target_user_id, reason, after_state)
      values (null, 'admin_bootstrap', v_id, 'Reprise de l''administrateur existant', jsonb_build_object('admin', true));
    end if;
  end if;
end $$;