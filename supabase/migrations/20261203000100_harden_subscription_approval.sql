-- Enforce payment evidence and the fixed subscription offer at the database boundary.
-- Approval must remain impossible even if a caller bypasses the admin interface.
create or replace function public.review_subscription_payment_request(
  _request_id uuid,
  _decision text,
  _reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  r record;
  s record;
  v_reason text := nullif(btrim(coalesce(_reason,'')),'');
  v_now timestamptz := now();
  v_end timestamptz;
begin
  if not public.is_gestock_admin() then
    raise exception 'Accès administrateur refusé.' using errcode = 'GS403';
  end if;

  if _decision not in ('approved','rejected') then
    raise exception 'Décision invalide.' using errcode = 'GS422';
  end if;

  if _decision = 'rejected'
     and (v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 1000) then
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
      'id', r.id, 'status', r.status, 'decided_at', r.decided_at,
      'subscription_ends_at', v_end, 'idempotent', true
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

    return jsonb_build_object(
      'id', r.id, 'status', 'rejected', 'decided_at', v_now,
      'subscription_ends_at', s.subscription_ends_at, 'idempotent', false
    );
  end if;

  -- Re-check every critical payment field on the server immediately before activation.
  if r.payment_method is null or r.payment_method not in ('wave', 'orange_money')
     or nullif(btrim(coalesce(r.transaction_reference, '')), '') is null
     or char_length(r.transaction_reference) < 3
     or char_length(r.transaction_reference) > 100
     or r.amount is distinct from 9900
     or r.currency is distinct from 'XOF'
     or r.duration_days is distinct from 30
     or r.proof_path is null
     or r.proof_mime is null or r.proof_mime not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
     or r.proof_size is null
     or r.proof_size <= 0
     or r.proof_size > 5242880
     or r.proof_path not like (r.shop_id::text || '/' || r.id::text || '/%')
     or r.proof_path like '%..%'
     or not exists (
       select 1 from storage.objects
       where bucket_id = 'subscription-proofs'
         and name = r.proof_path
     ) then
    raise exception 'Validation impossible : référence, montant ou justificatif de paiement invalide.' using errcode = 'GS422';
  end if;

  v_end := (
    case
      when s.plan = 'active'
       and s.subscription_ends_at is not null
       and s.subscription_ends_at > v_now
      then s.subscription_ends_at
      else v_now
    end
  ) + interval '30 days';

  update public.shops
  set plan = 'active',
      subscription_ends_at = v_end
  where id = s.id;

  update public.subscription_requests
  set status = 'approved',
      rejection_reason = null,
      decided_by = auth.uid(),
      decided_at = v_now
  where id = r.id;

  return jsonb_build_object(
    'id', r.id, 'status', 'approved', 'decided_at', v_now,
    'subscription_ends_at', v_end, 'idempotent', false
  );
end
$function$;
