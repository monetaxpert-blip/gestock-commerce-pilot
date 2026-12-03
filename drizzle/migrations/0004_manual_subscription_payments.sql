alter table public.subscription_requests
  add column payment_method text,
  add column transaction_reference text,
  add column amount bigint not null default 9900,
  add column currency text not null default 'XOF',
  add column duration_days integer not null default 30,
  add column proof_path text,
  add column proof_mime text,
  add column proof_size bigint,
  add column decided_by uuid,
  add column decided_at timestamptz,
  add column rejection_reason text,
  add column updated_at timestamptz not null default now();

alter table public.subscription_requests drop constraint subscription_requests_status_check;
alter table public.subscription_requests
  add constraint subscription_requests_status_check check (status in ('pending','approved','rejected')),
  add constraint subscription_requests_method_check check (payment_method is null or payment_method in ('wave','orange_money')),
  add constraint subscription_requests_amount_check check (amount = 9900 and currency = 'XOF' and duration_days = 30),
  add constraint subscription_requests_proof_size_check check (proof_size is null or (proof_size > 0 and proof_size <= 5242880)),
  add constraint subscription_requests_rejection_reason_check check (status <> 'rejected' or nullif(btrim(coalesce(rejection_reason,'')),'') is not null);

create unique index subscription_requests_one_pending_per_shop on public.subscription_requests (shop_id) where status = 'pending';
create index subscription_requests_shop_created_idx on public.subscription_requests (shop_id, created_at desc);
create index subscription_requests_status_created_idx on public.subscription_requests (status, created_at desc);
create index subscription_requests_decided_by_idx on public.subscription_requests (decided_by);

drop trigger if exists subscription_requests_touch on public.subscription_requests;
create trigger subscription_requests_touch before update on public.subscription_requests for each row execute function public.touch_updated_at();

revoke insert on public.subscription_requests from authenticated;
revoke insert (shop_id, contact_phone, message) on public.subscription_requests from authenticated;
drop policy if exists subreq_insert_member on public.subscription_requests;
drop policy if exists subreq_select_member on public.subscription_requests;

create or replace function public.is_gestock_admin()
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from auth.users u
    where u.id = (select auth.uid())
      and u.email = 'progestock@gmail.com'
      and u.email_confirmed_at is not null
  )
$$;

revoke execute on function public.is_gestock_admin() from public, anon;
grant execute on function public.is_gestock_admin() to authenticated, service_role;

create policy "subreq_select_owner_or_admin" on public.subscription_requests
for select to authenticated
using (
  exists (select 1 from public.shops s where s.id = shop_id and s.owner_id = (select auth.uid()))
  or (select public.is_gestock_admin())
);

create or replace function public.create_subscription_payment_request(
  _request_id uuid,
  _shop uuid,
  _method text,
  _reference text,
  _contact_phone text,
  _proof_path text,
  _proof_mime text,
  _proof_size bigint
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_shop record;
  v_reference text := nullif(btrim(coalesce(_reference,'')),'');
  v_phone text := nullif(btrim(coalesce(_contact_phone,'')),'');
  v_extension text := lower(coalesce(substring(_proof_path from '\.([^.]+)$'),''));
begin
  if auth.uid() is null then raise exception 'Connexion requise.' using errcode = 'GS401'; end if;
  select * into v_shop from public.shops where id = _shop and owner_id = auth.uid();
  if not found then raise exception 'Boutique introuvable ou accès refusé.' using errcode = 'GS403'; end if;
  if _method not in ('wave','orange_money') then raise exception 'Choisissez Wave ou Orange Money.' using errcode = 'GS422'; end if;
  if v_reference is null or char_length(v_reference) < 3 or char_length(v_reference) > 100 then
    raise exception 'La référence de transaction doit contenir entre 3 et 100 caractères.' using errcode = 'GS422';
  end if;
  if _proof_mime not in ('image/jpeg','image/png','image/webp','application/pdf') then
    raise exception 'La preuve doit être une image JPEG, PNG, WebP ou un PDF.' using errcode = 'GS422';
  end if;
  if _proof_size is null or _proof_size <= 0 or _proof_size > 5242880 then
    raise exception 'La preuve ne doit pas dépasser 5 Mo.' using errcode = 'GS422';
  end if;
  if _proof_path is null or not _proof_path like (_shop::text || '/' || _request_id::text || '/%')
     or _proof_path like '%..%' or char_length(_proof_path) > 500 then
    raise exception 'Le chemin de la preuve est invalide.' using errcode = 'GS422';
  end if;
  if (_proof_mime = 'application/pdf' and v_extension <> 'pdf')
     or (_proof_mime = 'image/jpeg' and v_extension not in ('jpg','jpeg'))
     or (_proof_mime = 'image/png' and v_extension <> 'png')
     or (_proof_mime = 'image/webp' and v_extension <> 'webp') then
    raise exception 'L’extension du fichier ne correspond pas à son format.' using errcode = 'GS422';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'subscription-proofs' and name = _proof_path) then
    raise exception 'La preuve est introuvable. Téléversez-la à nouveau.' using errcode = 'GS422';
  end if;
  if exists (select 1 from public.subscription_requests where shop_id = _shop and status = 'pending') then
    raise exception 'Une demande est déjà en attente pour cette boutique.' using errcode = 'GS409';
  end if;

  insert into public.subscription_requests (
    id, shop_id, requested_by, contact_phone, message, status,
    payment_method, transaction_reference, amount, currency, duration_days,
    proof_path, proof_mime, proof_size
  ) values (
    _request_id, _shop, auth.uid(),
    coalesce(v_phone, nullif(btrim(coalesce(v_shop.phone,'')),''), 'Non renseigné'),
    null, 'pending', _method, v_reference, 9900, 'XOF', 30,
    _proof_path, _proof_mime, _proof_size
  );
  return _request_id;
exception
  when unique_violation then
    raise exception 'Une demande est déjà en attente pour cette boutique.' using errcode = 'GS409';
end $$;

revoke execute on function public.create_subscription_payment_request(uuid,uuid,text,text,text,text,text,bigint) from public, anon;
grant execute on function public.create_subscription_payment_request(uuid,uuid,text,text,text,text,text,bigint) to authenticated;

create or replace function public.list_subscription_payment_requests(_status text default 'all')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_result jsonb;
begin
  if not public.is_gestock_admin() then raise exception 'Accès administrateur refusé.' using errcode = 'GS403'; end if;
  if _status not in ('all','pending','approved','rejected') then raise exception 'Filtre invalide.' using errcode = 'GS422'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'shop_id', r.shop_id,
    'shop_name', s.name,
    'shop_phone', s.phone,
    'requested_by', r.requested_by,
    'requester_name', p.full_name,
    'requester_email', u.email,
    'contact_phone', r.contact_phone,
    'payment_method', r.payment_method,
    'transaction_reference', r.transaction_reference,
    'amount', r.amount,
    'currency', r.currency,
    'duration_days', r.duration_days,
    'proof_path', r.proof_path,
    'proof_mime', r.proof_mime,
    'proof_size', r.proof_size,
    'status', r.status,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'decided_by', r.decided_by,
    'decider_email', du.email,
    'decided_at', r.decided_at,
    'rejection_reason', r.rejection_reason,
    'subscription_ends_at', s.subscription_ends_at
  ) order by r.created_at desc), '[]'::jsonb)
  into v_result
  from (
    select * from public.subscription_requests
    where _status = 'all' or status = _status
    order by created_at desc limit 500
  ) r
  join public.shops s on s.id = r.shop_id
  left join public.profiles p on p.id = r.requested_by
  left join auth.users u on u.id = r.requested_by
  left join auth.users du on du.id = r.decided_by;
  return v_result;
end $$;

revoke execute on function public.list_subscription_payment_requests(text) from public, anon;
grant execute on function public.list_subscription_payment_requests(text) to authenticated;

create or replace function public.review_subscription_payment_request(
  _request_id uuid,
  _decision text,
  _reason text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  s record;
  v_reason text := nullif(btrim(coalesce(_reason,'')),'');
  v_now timestamptz := now();
  v_end timestamptz;
begin
  if not public.is_gestock_admin() then raise exception 'Accès administrateur refusé.' using errcode = 'GS403'; end if;
  if _decision not in ('approved','rejected') then raise exception 'Décision invalide.' using errcode = 'GS422'; end if;
  if _decision = 'rejected' and (v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 1000) then
    raise exception 'Un motif de refus de 3 à 1000 caractères est obligatoire.' using errcode = 'GS422';
  end if;

  select * into r from public.subscription_requests where id = _request_id for update;
  if not found then raise exception 'Demande introuvable.' using errcode = 'GS404'; end if;

  if r.status = 'approved' and _decision = 'approved' then
    select subscription_ends_at into v_end from public.shops where id = r.shop_id;
    return jsonb_build_object('id',r.id,'status',r.status,'decided_at',r.decided_at,'subscription_ends_at',v_end,'idempotent',true);
  end if;
  if r.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée.' using errcode = 'GS409';
  end if;

  select * into s from public.shops where id = r.shop_id for update;
  if not found then raise exception 'Boutique introuvable.' using errcode = 'GS404'; end if;

  if _decision = 'rejected' then
    update public.subscription_requests
      set status = 'rejected', rejection_reason = v_reason,
          decided_by = auth.uid(), decided_at = v_now
      where id = r.id;
    return jsonb_build_object('id',r.id,'status','rejected','decided_at',v_now,'subscription_ends_at',s.subscription_ends_at,'idempotent',false);
  end if;

  v_end := (case when s.plan = 'active' and s.subscription_ends_at is not null and s.subscription_ends_at > v_now
                 then s.subscription_ends_at else v_now end) + interval '30 days';
  update public.shops
    set plan = 'active', subscription_ends_at = v_end
    where id = s.id;
  update public.subscription_requests
    set status = 'approved', rejection_reason = null,
        decided_by = auth.uid(), decided_at = v_now
    where id = r.id;

  return jsonb_build_object('id',r.id,'status','approved','decided_at',v_now,'subscription_ends_at',v_end,'idempotent',false);
end $$;

revoke execute on function public.review_subscription_payment_request(uuid,text,text) from public, anon;
grant execute on function public.review_subscription_payment_request(uuid,text,text) to authenticated;

create policy "subscription_proofs_select_owner_or_admin" on storage.objects
for select to authenticated
using (
  bucket_id = 'subscription-proofs' and (
    exists (select 1 from public.shops s where s.owner_id = (select auth.uid()) and storage.objects.name like s.id::text || '/%')
    or (select public.is_gestock_admin())
  )
);

create policy "subscription_proofs_insert_owner" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'subscription-proofs' and
  exists (select 1 from public.shops s where s.owner_id = (select auth.uid()) and storage.objects.name like s.id::text || '/%')
);