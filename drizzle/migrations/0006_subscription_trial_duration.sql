-- Give every new shop a full 14-day trial from its exact creation time.
-- Keep all subscription and shop data unchanged.
create or replace function public.create_shop(
  _name text,
  _phone text,
  _city text,
  _sector text,
  _address text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shop uuid;
  v_tz text := 'Africa/Dakar';
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.' using errcode = 'GS403';
  end if;

  if exists (select 1 from public.shop_members m where m.user_id = auth.uid())
     or exists (select 1 from public.shops s where s.owner_id = auth.uid()) then
    raise exception 'Vous disposez déjà d''une boutique.' using errcode = 'GS409';
  end if;

  if _name is null or char_length(btrim(_name)) < 2 then
    raise exception 'Le nom de la boutique est trop court.' using errcode = 'GS422';
  end if;

  insert into public.shops (
    owner_id, name, phone, city, sector, address, timezone, trial_ends_at
  )
  values (
    auth.uid(),
    btrim(_name),
    nullif(btrim(coalesce(_phone, '')), ''),
    nullif(btrim(coalesce(_city, '')), ''),
    nullif(btrim(coalesce(_sector, '')), ''),
    nullif(btrim(coalesce(_address, '')), ''),
    v_tz,
    now() + interval '14 days'
  )
  returning id into v_shop;

  insert into public.shop_members (shop_id, user_id, role)
  values (v_shop, auth.uid(), 'owner');

  return v_shop;
end;
$$;

revoke execute on function public.create_shop(text, text, text, text, text) from public, anon;
grant execute on function public.create_shop(text, text, text, text, text) to authenticated;
