-- Harden manual subscription payment reviews and preserve an immutable decision audit.
create table public.subscription_payment_reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.subscription_requests(id) on delete restrict,
  shop_id uuid not null references public.shops(id) on delete restrict,
  decision text not null check (decision in ('approved','rejected')),
  reviewed_by uuid not null,
  reviewed_at timestamptz not null default now(),
  amount bigint not null,
  currency text not null,
  payment_method text,
  transaction_reference text,
  reason text,
  previous_plan text not null,
  previous_subscription_ends_at timestamptz,
  resulting_plan text not null,
  resulting_subscription_ends_at timestamptz
);

create index subscription_payment_reviews_shop_idx
  on public.subscription_payment_reviews (shop_id, reviewed_at desc);
create index subscription_payment_reviews_request_idx
  on public.subscription_payment_reviews (request_id, reviewed_at desc);

alter table public.subscription_payment_reviews enable row level security;
revoke all on public.subscription_payment_reviews from public, anon, authenticated;
grant select on public.subscription_payment_reviews to authenticated;
grant all on public.subscription_payment_reviews to service_role;

create policy "subscription_payment_reviews_admin_read"
  on public.subscription_payment_reviews
  for select to authenticated
  using ((select public.is_gestock_admin()));

create or replace function public.review_subscription_payment_request(
  _request_id uuid,
  _decision text,
  _reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  s record;
  v_reason text := nullif(btrim(coalesce(_reason,'')),'');
  v_now timestamptz := now();
  v_end timestamptz;
  v_reference text;
begin
  if not public.is_gestock_admin() then
    raise exception 'Accès administrateur refusé.' using errcode = 'GS403';
  end if;
  if _decision is null or _decision not in ('approved','rejected') then
    raise exception 'Décision invalide.' using errcode = 'GS422';
  end if;
  if _decision = 'rejected' and (v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 1000) then
    raise exception 'Un motif de refus de 3 à 1000 caractères est obligatoire.' using errcode = 'GS422';
  end if;

  select * into r
  from public.subscription_requests
  where id = _request_id
  for update;

  if not found then
    raise exception 'Demande introuvable.' using errcode = 'GS404';
  end if;

  if r.status = 'approved' and _decision = 'approved' then
    select subscription_ends_at into v_end
    from public.shops where id = r.shop_id;
    return jsonb_build_object(
      'id',r.id,'status',r.status,'decided_at',r.decided_at,
      'subscription_ends_at',v_end,'idempotent',true
    );
  end if;

  if r.status <> 'pending' then
    raise exception 'Cette demande a déjà été traitée.' using errcode = 'GS409';
  end if;

  select * into s
  from public.shops
  where id = r.shop_id
  for update;

  if not found then
    raise exception 'Boutique introuvable.' using errcode = 'GS404';
  end if;

  if _decision = 'rejected' then
    update public.subscription_requests
      set status = 'rejected',
          rejection_reason = v_reason,
          decided_by = auth.uid(),
          decided_at = v_now
      where id = r.id;

    insert into public.subscription_payment_reviews (
      request_id, shop_id, decision, reviewed_by, reviewed_at,
      amount, currency, payment_method, transaction_reference, reason,
      previous_plan, previous_subscription_ends_at,
      resulting_plan, resulting_subscription_ends_at
    ) values (
      r.id, r.shop_id, 'rejected', auth.uid(), v_now,
      r.amount, r.currency, r.payment_method, r.transaction_reference, v_reason,
      s.plan, s.subscription_ends_at, s.plan, s.subscription_ends_at
    );

    return jsonb_build_object(
      'id',r.id,'status','rejected','decided_at',v_now,
      'subscription_ends_at',s.subscription_ends_at,'idempotent',false
    );
  end if;

  if r.amount <> 9900 or r.currency <> 'XOF' or r.duration_days <> 30 then
    raise exception 'Montant, devise ou durée de demande non conforme.' using errcode = 'GS422';
  end if;
  if r.payment_method is null or r.payment_method not in ('wave','orange_money')
     or nullif(btrim(coalesce(r.transaction_reference,'')),'') is null
     or r.proof_path is null
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'subscription-proofs' and name = r.proof_path
     ) then
    raise exception 'Référence ou preuve de paiement manquante. Validation impossible.' using errcode = 'GS422';
  end if;

  v_reference := lower(btrim(r.transaction_reference));
  perform pg_advisory_xact_lock(hashtextextended(r.payment_method || ':' || v_reference, 0));

  if exists (
    select 1
    from public.subscription_requests other_request
    where other_request.id <> r.id
      and other_request.status = 'approved'
      and other_request.payment_method = r.payment_method
      and lower(btrim(other_request.transaction_reference)) = v_reference
  ) then
    raise exception 'Cette référence de transaction a déjà été utilisée pour un paiement validé.' using errcode = 'GS409';
  end if;

  v_end := (
    case
      when s.plan = 'active'
       and s.subscription_ends_at is not null
       and s.subscription_ends_at > v_now
      then s.subscription_ends_at
      else v_now
    end
  ) + make_interval(days => r.duration_days);

  update public.shops
    set plan = 'active', subscription_ends_at = v_end
    where id = s.id;

  update public.subscription_requests
    set status = 'approved',
        rejection_reason = null,
        decided_by = auth.uid(),
        decided_at = v_now
    where id = r.id;

  insert into public.subscription_payment_reviews (
    request_id, shop_id, decision, reviewed_by, reviewed_at,
    amount, currency, payment_method, transaction_reference, reason,
    previous_plan, previous_subscription_ends_at,
    resulting_plan, resulting_subscription_ends_at
  ) values (
    r.id, r.shop_id, 'approved', auth.uid(), v_now,
    r.amount, r.currency, r.payment_method, r.transaction_reference, null,
    s.plan, s.subscription_ends_at, 'active', v_end
  );

  return jsonb_build_object(
    'id',r.id,'status','approved','decided_at',v_now,
    'subscription_ends_at',v_end,'idempotent',false
  );
end;
$$;

revoke execute on function public.review_subscription_payment_request(uuid,text,text) from public, anon;
grant execute on function public.review_subscription_payment_request(uuid,text,text) to authenticated;


-- Expose a bounded, admin-only read model for the immutable review history.
create or replace function public.list_subscription_payment_reviews(_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_limit integer := least(greatest(coalesce(_limit, 100), 1), 200);
begin
  if not public.is_gestock_admin() then
    raise exception 'Accès administrateur refusé.' using errcode = 'GS403';
  end if;

  select coalesce(jsonb_agg(to_jsonb(history_row) order by history_row.reviewed_at desc), '[]'::jsonb)
    into v_result
  from (
    select
      review.id,
      review.request_id,
      review.shop_id,
      shop.name as shop_name,
      review.decision,
      review.reviewed_at,
      review.amount,
      review.currency,
      review.payment_method,
      review.transaction_reference,
      review.reason,
      review.previous_plan,
      review.previous_subscription_ends_at,
      review.resulting_plan,
      review.resulting_subscription_ends_at
    from public.subscription_payment_reviews review
    join public.shops shop on shop.id = review.shop_id
    order by review.reviewed_at desc
    limit v_limit
  ) history_row;

  return v_result;
end;
$$;

revoke execute on function public.list_subscription_payment_reviews(integer) from public, anon;
grant execute on function public.list_subscription_payment_reviews(integer) to authenticated;
