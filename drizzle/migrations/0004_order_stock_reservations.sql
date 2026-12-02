-- Protect stock committed to active orders from concurrent or direct sales.
-- Only confirmed and prepared orders reserve stock, matching public.article_stock.

create or replace function public._assert_order_stock_available(
  _shop uuid, _lines jsonb, _exclude_order uuid
) returns void
language plpgsql security definer set search_path = public as $$
declare r record; a record; v_reserved numeric; v_available numeric; v_label text; v_allow_negative boolean;
begin
  select coalesce((select s.allow_negative_stock from public.shops s where s.id = _shop), false)
    into v_allow_negative;

  if _lines is null or jsonb_typeof(_lines) <> 'array' then
    raise exception 'Lignes de stock invalides.' using errcode = 'GS422';
  end if;

  -- Aggregate duplicate article lines and lock rows in a stable order.
  for r in
    select (item.value->>'article_id')::uuid as article_id,
           sum((item.value->>'base_quantity')::numeric) as requested
      from jsonb_array_elements(_lines) as item(value)
     group by (item.value->>'article_id')::uuid
     order by (item.value->>'article_id')::uuid
  loop
    select ar.id, ar.stock_qty, ar.variant_name, p.is_stocked, p.name as product_name
      into a
      from public.articles ar
      join public.products p on p.id = ar.product_id
     where ar.id = r.article_id and ar.shop_id = _shop
     for update of ar;

    if not found then raise exception 'Article introuvable.' using errcode = 'GS404'; end if;
    if not a.is_stocked then continue; end if;

    select coalesce(sum(ol.base_quantity), 0)
      into v_reserved
      from public.order_lines ol
      join public.orders o on o.id = ol.order_id and o.shop_id = ol.shop_id
     where ol.shop_id = _shop
       and ol.article_id = r.article_id
       and o.status in ('confirmee', 'preparee')
       and (_exclude_order is null or o.id <> _exclude_order);

    v_available := a.stock_qty - v_reserved;
    -- Negative stock is allowed only when it does not consume quantity committed to active orders.
    if (not v_allow_negative or v_reserved > 0) and v_available < r.requested then
      v_label := a.product_name
        || case when coalesce(a.variant_name, '') <> '' then ' (' || a.variant_name || ')' else '' end;
      raise exception
        'Stock disponible insuffisant pour « % » : % en stock, % déjà réservé(s), % disponible(s), % demandé(s).',
        v_label, trim_scale(a.stock_qty), trim_scale(v_reserved),
        trim_scale(v_available), trim_scale(r.requested)
        using errcode = 'GS409';
    end if;
  end loop;
end
$$;

-- A normal sale cannot consume active-order reservations. Delivery excludes its own order.
create or replace function public._insert_sale(
  _shop uuid, _key uuid, _customer uuid, _tier text, _order uuid,
  _global_discount bigint, _resolved jsonb, _note text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_sid uuid; v_num text; v_n int; i int; l jsonb;
  v_n1_total bigint := 0; v_gross bigint := 0; v_ldisc bigint := 0;
  v_shares bigint[]; v_largest int := 0; v_largest_val bigint := -1;
  v_alloc bigint := 0; v_n1 bigint; v_net bigint; v_ucost numeric;
  v_lcost bigint; v_cost bigint := 0; v_net_total bigint := 0;
  v_unreliable boolean := false; v_stocked boolean;
begin
  perform public._assert_order_stock_available(_shop, _resolved, _order);

  v_n := jsonb_array_length(_resolved);
  for i in 0 .. v_n - 1 loop
    l := _resolved->i;
    v_n1 := (l->>'line_gross')::bigint - (l->>'line_discount')::bigint;
    v_n1_total := v_n1_total + v_n1;
    v_gross := v_gross + (l->>'line_gross')::bigint;
    v_ldisc := v_ldisc + (l->>'line_discount')::bigint;
    if v_n1 > v_largest_val then v_largest_val := v_n1; v_largest := i; end if;
  end loop;

  if _global_discount < 0 or _global_discount > v_n1_total then
    raise exception 'La remise globale dépasse le montant de la vente.' using errcode = 'GS422';
  end if;

  v_shares := array_fill(0::bigint, array[v_n]);
  if _global_discount > 0 and v_n1_total > 0 then
    for i in 0 .. v_n - 1 loop
      l := _resolved->i;
      v_n1 := (l->>'line_gross')::bigint - (l->>'line_discount')::bigint;
      v_shares[i + 1] := round(_global_discount::numeric * v_n1 / v_n1_total);
      v_alloc := v_alloc + v_shares[i + 1];
    end loop;
    v_shares[v_largest + 1] := v_shares[v_largest + 1] + (_global_discount - v_alloc);
  end if;

  v_num := public._next_number(_shop, 'V');
  insert into public.sales (shop_id, number, customer_id, order_id, price_tier, note, operation_key, created_by)
  values (_shop, v_num, _customer, _order, coalesce(_tier, 'retail'),
          nullif(btrim(coalesce(_note,'')), ''), _key, auth.uid())
  returning id into v_sid;

  for i in 0 .. v_n - 1 loop
    l := _resolved->i;
    v_n1 := (l->>'line_gross')::bigint - (l->>'line_discount')::bigint;
    v_net := v_n1 - v_shares[i + 1];

    select p.is_stocked into v_stocked
      from public.articles ar join public.products p on p.id = ar.product_id
     where ar.id = (l->>'article_id')::uuid and ar.shop_id = _shop;

    v_ucost := public._apply_movement(
      _shop, (l->>'article_id')::uuid, -((l->>'base_quantity')::numeric),
      null, 'sale', false, null, null, 'sale', v_sid, v_num, null
    );
    v_lcost := round((l->>'base_quantity')::numeric * v_ucost);
    if v_stocked and v_ucost = 0 then v_unreliable := true; end if;

    insert into public.sale_lines (
      shop_id, sale_id, article_id, product_name, variant_name, packaging_id, packaging_name, factor,
      quantity, base_quantity, unit_price, line_gross, line_discount, global_discount_share,
      line_net, unit_cost, line_cost, line_margin
    ) values (
      _shop, v_sid, (l->>'article_id')::uuid, l->>'product_name', coalesce(l->>'variant_name',''),
      nullif(l->>'packaging_id','')::uuid, l->>'packaging_name', (l->>'factor')::numeric,
      (l->>'quantity')::numeric, (l->>'base_quantity')::numeric, (l->>'unit_price')::bigint,
      (l->>'line_gross')::bigint, (l->>'line_discount')::bigint, v_shares[i + 1],
      v_net, v_ucost, v_lcost, v_net - v_lcost
    );

    v_cost := v_cost + v_lcost;
    v_net_total := v_net_total + v_net;
  end loop;

  update public.sales
     set subtotal = v_gross, discount_total = v_ldisc + _global_discount,
         total = v_net_total, cost_total = v_cost, margin = v_net_total - v_cost,
         amount_due = v_net_total, has_unreliable_margin = v_unreliable
   where id = v_sid;
  return v_sid;
end
$$;

-- Draft orders remain unreserved until they are confirmed.
create or replace function public.create_order(
  _shop uuid, _operation_key uuid, _customer_id uuid, _price_tier text,
  _expected_date date, _note text, _lines jsonb, _deposit jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_existing uuid; v_order uuid; v_resolved jsonb; l jsonb;
  v_total bigint := 0; v_tier text;
begin
  perform public._assert_can_write(_shop);
  if _operation_key is null then raise exception 'Clé d''opération manquante.' using errcode = 'GS422'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_operation_key::text, 0));

  select o.id into v_existing from public.orders o
   where o.shop_id = _shop and o.operation_key = _operation_key;
  if found then return v_existing; end if;

  if _customer_id is null or not exists (
    select 1 from public.customers c where c.id = _customer_id and c.shop_id = _shop
  ) then raise exception 'Choisissez un client pour la commande.' using errcode = 'GS422'; end if;

  v_tier := coalesce(_price_tier, 'retail');
  if v_tier not in ('retail','semi','wholesale') then raise exception 'Niveau de prix invalide.' using errcode = 'GS422'; end if;
  if _expected_date is not null and _expected_date < (now() at time zone public._shop_tz(_shop))::date then
    raise exception 'La date prévue ne peut pas être dans le passé.' using errcode = 'GS422';
  end if;

  v_resolved := public._resolve_lines(_shop, v_tier, _lines);

  insert into public.orders (
    shop_id, number, customer_id, price_tier, expected_date, note, operation_key, created_by
  ) values (
    _shop, public._next_number(_shop, 'CMD'), _customer_id, v_tier, _expected_date,
    nullif(btrim(coalesce(_note,'')), ''), _operation_key, auth.uid()
  ) returning id into v_order;

  for l in select * from jsonb_array_elements(v_resolved) loop
    insert into public.order_lines (
      shop_id, order_id, article_id, product_name, variant_name, packaging_id, packaging_name,
      factor, quantity, base_quantity, unit_price, line_gross, line_discount, line_total
    ) values (
      _shop, v_order, (l->>'article_id')::uuid, l->>'product_name', coalesce(l->>'variant_name',''),
      nullif(l->>'packaging_id','')::uuid, l->>'packaging_name', (l->>'factor')::numeric,
      (l->>'quantity')::numeric, (l->>'base_quantity')::numeric, (l->>'unit_price')::bigint,
      (l->>'line_gross')::bigint, (l->>'line_discount')::bigint,
      (l->>'line_gross')::bigint - (l->>'line_discount')::bigint
    );
    v_total := v_total + (l->>'line_gross')::bigint - (l->>'line_discount')::bigint;
  end loop;

  update public.orders set total = v_total where id = v_order;
  if _deposit is not null and jsonb_typeof(_deposit) = 'object'
     and coalesce(nullif(_deposit->>'amount','')::bigint, 0) > 0 then
    perform public._add_payments(
      _shop, null, v_order, _customer_id, jsonb_build_array(_deposit), 'deposit', v_total
    );
    perform public._refresh_order(v_order);
  end if;
  return v_order;
end
$$;

-- Pending orders remain editable without reserving stock.
create or replace function public.edit_order(
  _shop uuid, _order uuid, _customer_id uuid, _price_tier text,
  _expected_date date, _note text, _lines jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare
  o record; resolved jsonb; l jsonb; v_total bigint := 0;
begin
  perform public._assert_can_write(_shop);
  select * into o from public.orders where id = _order and shop_id = _shop for update;
  if not found then raise exception 'Commande introuvable.' using errcode = 'GS404'; end if;
  if o.status <> 'en_attente' then
    raise exception 'Seules les commandes en attente peuvent être modifiées.' using errcode = 'GS422';
  end if;
  if o.deposit_total > 0 then
    raise exception 'Une commande avec acompte ne peut pas être modifiée.' using errcode = 'GS422';
  end if;
  if _customer_id is null or not exists (
    select 1 from public.customers where id = _customer_id and shop_id = _shop
  ) then raise exception 'Choisissez un client valide.' using errcode = 'GS422'; end if;
  if _price_tier not in ('retail','semi','wholesale') then
    raise exception 'Tarif invalide.' using errcode = 'GS422';
  end if;
  if _expected_date is not null and _expected_date < (now() at time zone public._shop_tz(_shop))::date then
    raise exception 'La date prévue ne peut pas être dans le passé.' using errcode = 'GS422';
  end if;

  resolved := public._resolve_lines(_shop, _price_tier, _lines);

  delete from public.order_lines where order_id = _order;
  for l in select * from jsonb_array_elements(resolved) loop
    insert into public.order_lines (
      shop_id, order_id, article_id, product_name, variant_name, packaging_id, packaging_name,
      factor, quantity, base_quantity, unit_price, line_gross, line_discount, line_total
    ) values (
      _shop, _order, (l->>'article_id')::uuid, l->>'product_name', coalesce(l->>'variant_name',''),
      nullif(l->>'packaging_id','')::uuid, l->>'packaging_name', (l->>'factor')::numeric,
      (l->>'quantity')::numeric, (l->>'base_quantity')::numeric, (l->>'unit_price')::bigint,
      (l->>'line_gross')::bigint, (l->>'line_discount')::bigint,
      (l->>'line_gross')::bigint - (l->>'line_discount')::bigint
    );
    v_total := v_total + (l->>'line_gross')::bigint - (l->>'line_discount')::bigint;
  end loop;

  update public.orders set customer_id = _customer_id, price_tier = _price_tier,
    expected_date = _expected_date, note = nullif(btrim(coalesce(_note,'')), ''),
    total = v_total, updated_at = now()
   where id = _order;
  perform public._refresh_order(_order);
end
$$;

revoke all on function public._assert_order_stock_available(uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public._assert_order_stock_available(uuid, jsonb, uuid) to service_role;


-- Confirmation is the moment a pending order starts reserving stock.
-- The helper locks all affected article rows in stable order, serializing this
-- transition against direct sales and other order confirmations.
create or replace function public.set_order_status(_shop uuid, _order uuid, _status text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  o record;
  v_lines jsonb;
begin
  perform public._assert_can_write(_shop);
  select * into o from public.orders od
   where od.id = _order and od.shop_id = _shop
   for update;
  if not found then raise exception 'Commande introuvable.' using errcode = 'GS404'; end if;
  if o.status = _status then return; end if;

  if not (
    (o.status = 'en_attente' and _status = 'confirmee')
    or (o.status = 'confirmee' and _status = 'preparee')
    or (o.status = 'preparee' and _status = 'confirmee')
  ) then
    raise exception 'Changement de statut impossible depuis ce statut.' using errcode = 'GS422';
  end if;

  if _status = 'confirmee' then
    select coalesce(
      jsonb_agg(jsonb_build_object('article_id', ol.article_id, 'base_quantity', ol.base_quantity)
                order by ol.article_id),
      '[]'::jsonb
    )
      into v_lines
      from public.order_lines ol
     where ol.order_id = _order and ol.shop_id = _shop;
    perform public._assert_order_stock_available(_shop, v_lines, _order);
  end if;

  update public.orders
     set status = _status,
         updated_at = now(),
         confirmed_at = case when _status = 'confirmee' then coalesce(confirmed_at, now()) else confirmed_at end,
         prepared_at = case when _status = 'preparee' then now() else prepared_at end
   where id = _order;
end
$$;
