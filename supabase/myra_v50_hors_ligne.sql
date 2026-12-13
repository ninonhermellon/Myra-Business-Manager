-- LSM Business Manager — V50 : travailler avec ou sans Internet
-- Ventes, caisse rapide et encaissements saisis hors connexion, puis envoyés au retour d'Internet.
-- Chaque envoi est idempotent : une vente ou un encaissement renvoyé deux fois n'est jamais compté deux fois.
-- Rejouable sans risque. N'efface ni ne modifie aucune donnée existante.

-- 1. Heure de la saisie hors connexion, bornée : jamais dans le futur, au plus 7 jours en arrière
create or replace function private.myra_offline_when(p_value text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare v timestamptz;
begin
  begin v := nullif(trim(coalesce(p_value, '')), '')::timestamptz; exception when others then v := null; end;
  if v is null or v > now() then return now(); end if;
  if v < now() - interval '7 days' then return now() - interval '7 days'; end if;
  return v;
end $$;

-- 2. Date l'encaissement à l'heure réelle de la vente (pour « Encaissé aujourd'hui » et la caisse du jour),
--    sauf si la caisse de ce jour a déjà été clôturée : il reste alors daté du jour de l'envoi.
create or replace function private.myra_offline_date_payment(p_payment_id uuid, p_when timestamptz)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_payment_id is null or p_when is null or p_when > now() - interval '2 minutes' then return false; end if;
  if exists (select 1 from public.cash_closings c where c.closing_date = (p_when at time zone 'Africa/Brazzaville')::date) then return false; end if;
  update public.payments set payment_date = p_when where id = p_payment_id and direction = 'incoming';
  update public.cash_transactions set transaction_date = p_when where source_type = 'payment' and source_id = p_payment_id;
  return true;
end $$;

revoke all on function private.myra_offline_when(text) from public;
revoke all on function private.myra_offline_date_payment(uuid, timestamptz) from public;

-- 3. Vente saisie hors connexion (formulaire « Nouvelle vente » ou caisse rapide)
--    Crée la vente avec l'identifiant choisi par l'appareil, confirme (stock), puis encaisse.
--    Si la vente existe déjà (envoi répété), reprend là où elle s'était arrêtée.
--    Si le stock manque, la vente reste en brouillon et l'appareil affiche le motif : rien n'est perdu.
create or replace function public.myra_sync_offline_sale(p_sale jsonb, p_items jsonb, p_payment jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_staff_role();
  v_id uuid; v_sale public.sales%rowtype; v_num text; v_when timestamptz; v_created boolean := false;
  v_item jsonb; v_qty numeric; v_price numeric; v_prod uuid; v_sub numeric := 0; v_disc numeric; v_ship numeric; v_n integer := 0;
  v_confirm_err text; v_pay_err text; v_pay jsonb; v_key uuid; v_amount numeric; v_method text; v_account uuid; v_dated boolean := false;
begin
  if v_role is null or v_role not in ('owner', 'admin', 'manager', 'sales') then
    raise exception 'Accès refusé : la vente est réservée à l''équipe de vente et à la direction.';
  end if;
  begin v_id := nullif(p_sale->>'id', '')::uuid; exception when others then v_id := null; end;
  if v_id is null then raise exception 'Vente hors connexion sans identifiant.'; end if;
  v_when := private.myra_offline_when(p_sale->>'sale_date');

  select * into v_sale from public.sales where id = v_id for update;
  if not found then
    if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
      raise exception 'Vente hors connexion sans article.';
    end if;
    v_num := nullif(left(trim(coalesce(p_sale->>'sale_number', '')), 40), '');
    if v_num is null or exists (select 1 from public.sales where sale_number = v_num) then
      v_num := 'VTE-' || to_char(v_when at time zone 'Africa/Brazzaville', 'YYYYMMDD') || '-' || upper(substr(replace(v_id::text, '-', ''), 1, 6));
      if exists (select 1 from public.sales where sale_number = v_num) then
        v_num := v_num || '-' || upper(substr(md5(clock_timestamp()::text), 1, 3));
      end if;
    end if;
    v_disc := greatest(0, coalesce(nullif(p_sale->>'discount', '')::numeric, 0));
    v_ship := greatest(0, coalesce(nullif(p_sale->>'shipping_fee', '')::numeric, 0));
    insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid, notes, created_by, location_id)
    values (v_id, v_num, nullif(p_sale->>'customer_id', '')::uuid, v_when, 'draft', 0, 0, v_ship, 0, 0,
      concat_ws(E'\n', nullif(left(trim(coalesce(p_sale->>'notes', '')), 2000), ''),
        'Vente saisie hors connexion le ' || to_char(v_when at time zone 'Africa/Brazzaville', 'DD/MM/YYYY à HH24:MI')
        || ', envoyée le ' || to_char(now() at time zone 'Africa/Brazzaville', 'DD/MM/YYYY à HH24:MI') || '.'),
      auth.uid(), nullif(p_sale->>'location_id', '')::uuid);
    v_created := true;
    select * into v_sale from public.sales where id = v_id;
  end if;

  -- Articles : ajoutés si la vente n'en a pas encore (première création, ou reprise après une coupure)
  if v_sale.status = 'draft' and not exists (select 1 from public.sale_items where sale_id = v_id)
     and p_items is not null and jsonb_typeof(p_items) = 'array' then
    for v_item in select * from jsonb_array_elements(p_items) loop
      v_qty := coalesce(nullif(v_item->>'quantity', '')::numeric, 0);
      v_price := greatest(0, coalesce(nullif(v_item->>'unit_price', '')::numeric, 0));
      v_prod := nullif(v_item->>'product_id', '')::uuid;
      if v_qty <= 0 or v_prod is null then continue; end if;
      insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total)
      values (v_id, v_prod, v_qty, v_price, 0, round(v_qty * v_price, 2));
      v_sub := v_sub + round(v_qty * v_price, 2); v_n := v_n + 1;
    end loop;
    if v_n = 0 then raise exception 'Vente hors connexion sans article valide.'; end if;
    v_disc := least(greatest(0, coalesce(nullif(p_sale->>'discount', '')::numeric, v_sale.discount, 0)), v_sub);
    update public.sales set subtotal = v_sub, discount = v_disc, total = v_sub - v_disc, updated_at = now() where id = v_id;
    select * into v_sale from public.sales where id = v_id;
  end if;

  -- Confirmation : déduit le stock. En cas de refus (stock insuffisant…), la vente reste en brouillon.
  if v_sale.status = 'draft' then
    begin
      perform public.confirm_sale(v_id);
    exception when others then
      v_confirm_err := sqlerrm;
    end;
    select * into v_sale from public.sales where id = v_id;
  end if;

  -- Encaissement : une seule fois grâce à la clé d'idempotence, jamais au-delà du solde
  if p_payment is not null and jsonb_typeof(p_payment) = 'object' then
    begin v_key := nullif(p_payment->>'idempotency_key', '')::uuid; exception when others then v_key := null; end;
    v_key := coalesce(v_key, v_id);
    if exists (select 1 from public.payments where idempotency_key = v_key) then
      null;
    elsif v_sale.status in ('confirmed', 'partially_paid') then
      v_amount := least(coalesce(nullif(p_payment->>'amount', '')::numeric, 0), v_sale.total - v_sale.amount_paid);
      v_method := coalesce(nullif(p_payment->>'method', ''), 'cash');
      begin v_account := nullif(p_payment->>'cash_account_id', '')::uuid; exception when others then v_account := null; end;
      v_account := coalesce(v_account, private.myra_cash_account_for(null, v_method));
      if v_amount > 0 then
        begin
          v_pay := public.register_sale_payment(v_id, v_account, v_amount, v_method, v_key, nullif(p_payment->>'reference', ''),
            'Encaissement hors connexion du ' || to_char(v_when at time zone 'Africa/Brazzaville', 'DD/MM/YYYY à HH24:MI'));
          v_dated := private.myra_offline_date_payment(nullif(v_pay->>'payment_id', '')::uuid, v_when);
        exception when others then
          v_pay_err := sqlerrm;
        end;
      end if;
    elsif v_sale.status = 'draft' then
      v_pay_err := 'Encaissement en attente : la vente doit d''abord être confirmée.';
    end if;
    select * into v_sale from public.sales where id = v_id;
  end if;

  return jsonb_build_object(
    'sale_id', v_id, 'sale_number', v_sale.sale_number, 'status', v_sale.status,
    'total', v_sale.total, 'amount_paid', v_sale.amount_paid, 'remaining', v_sale.total - v_sale.amount_paid,
    'created', v_created, 'confirm_error', v_confirm_err, 'payment_error', v_pay_err,
    'payment_dated', v_dated, 'receipt_token', v_sale.receipt_token);
end $$;

-- 4. Encaissement saisi hors connexion sur une vente existante (crédit client)
create or replace function public.myra_sync_offline_payment(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := private.current_staff_role();
  v_key uuid; v_sale_id uuid; v_sale public.sales%rowtype; v_when timestamptz; v_requested numeric; v_amount numeric;
  v_method text; v_account uuid; v_pay jsonb; v_existing uuid; v_dated boolean := false;
begin
  if v_role is null or v_role not in ('owner', 'admin', 'manager', 'sales', 'accountant') then
    raise exception 'Accès refusé : encaissement réservé à l''équipe autorisée.';
  end if;
  begin v_key := nullif(p->>'idempotency_key', '')::uuid; v_sale_id := nullif(p->>'sale_id', '')::uuid; exception when others then v_key := null; end;
  if v_key is null or v_sale_id is null then raise exception 'Encaissement hors connexion incomplet.'; end if;
  select id into v_existing from public.payments where idempotency_key = v_key;
  if v_existing is not null then
    select * into v_sale from public.sales where id = v_sale_id;
    return jsonb_build_object('success', true, 'duplicate_request', true, 'payment_id', v_existing, 'sale_number', v_sale.sale_number,
      'remaining_balance', v_sale.total - v_sale.amount_paid);
  end if;
  select * into v_sale from public.sales where id = v_sale_id;
  if not found then raise exception 'Vente introuvable.'; end if;
  v_when := private.myra_offline_when(p->>'paid_at');
  v_requested := coalesce(nullif(p->>'amount', '')::numeric, 0);
  if v_requested <= 0 then raise exception 'Le montant doit être supérieur à zéro.'; end if;
  v_amount := least(v_requested, v_sale.total - v_sale.amount_paid);
  if v_amount <= 0 then
    return jsonb_build_object('success', false, 'skipped', true, 'sale_number', v_sale.sale_number, 'requested', v_requested, 'recorded', 0,
      'remaining_balance', 0, 'reason', 'Vente déjà soldée : aucun encaissement enregistré.');
  end if;
  v_method := coalesce(nullif(p->>'method', ''), 'cash');
  begin v_account := nullif(p->>'cash_account_id', '')::uuid; exception when others then v_account := null; end;
  v_account := coalesce(v_account, private.myra_cash_account_for(null, v_method));
  v_pay := public.register_sale_payment(v_sale_id, v_account, v_amount, v_method, v_key, nullif(left(p->>'reference', 120), ''),
    concat_ws(' · ', nullif(left(trim(coalesce(p->>'notes', '')), 500), ''),
      'Encaissement hors connexion du ' || to_char(v_when at time zone 'Africa/Brazzaville', 'DD/MM/YYYY à HH24:MI')));
  v_dated := private.myra_offline_date_payment(nullif(v_pay->>'payment_id', '')::uuid, v_when);
  return v_pay || jsonb_build_object('sale_number', v_sale.sale_number, 'requested', v_requested, 'recorded', v_amount,
    'capped', v_amount < v_requested, 'payment_dated', v_dated);
end $$;

revoke all on function public.myra_sync_offline_sale(jsonb, jsonb, jsonb) from public, anon;
revoke all on function public.myra_sync_offline_payment(jsonb) from public, anon;
grant execute on function public.myra_sync_offline_sale(jsonb, jsonb, jsonb) to authenticated;
grant execute on function public.myra_sync_offline_payment(jsonb) to authenticated;

-- 5. Caisse rapide : identifiant choisi par l'appareil (p_client_id) pour qu'une coupure en plein
--    encaissement ne crée jamais de double vente. Même calcul qu'avant sinon.
drop function if exists public.pos_checkout(jsonb, uuid, numeric, text, numeric, text);
create or replace function public.pos_checkout(p_items jsonb, p_customer uuid default null, p_discount numeric default 0,
  p_method text default 'cash', p_received numeric default null, p_note text default null, p_client_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid := coalesce(p_client_id, gen_random_uuid()); v_num text; v_item jsonb; v_prod record; v_qty numeric; v_price numeric; v_sub numeric := 0; v_total numeric; v_paid numeric; v_pay jsonb; v_token text; v_existing public.sales%rowtype;
begin
  if private.current_staff_role() not in ('owner','admin','manager','sales') then raise exception 'Accès refusé : la caisse est réservée à la vente et à la direction.'; end if;
  if p_client_id is not null then
    select * into v_existing from public.sales where id = p_client_id;
    if found then
      return jsonb_build_object('id', v_existing.id, 'sale_number', v_existing.sale_number, 'subtotal', v_existing.subtotal, 'discount', v_existing.discount,
        'total', v_existing.total, 'paid', v_existing.amount_paid, 'change', greatest(0, coalesce(p_received, 0) - v_existing.total),
        'remaining', v_existing.total - v_existing.amount_paid, 'receipt_token', v_existing.receipt_token, 'duplicate_request', true);
    end if;
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Le panier est vide.'; end if;
  if p_method not in ('cash','mtn_momo','airtel_money','bank_transfer','card','other','credit') then raise exception 'Mode de paiement invalide.'; end if;
  if p_method = 'credit' and p_customer is null then raise exception 'Choisissez le client pour une vente à crédit.'; end if;
  v_num := 'VTE-' || to_char(now() at time zone 'Africa/Brazzaville', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, total, amount_paid, notes, created_by)
  values (v_id, v_num, p_customer, now(), 'draft', 0, 0, 0, 0, concat_ws(E'\n', 'Caisse rapide', nullif(left(trim(coalesce(p_note, '')), 300), '')), auth.uid());
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::numeric, 0); if v_qty <= 0 then continue; end if;
    select id, name, sale_price into v_prod from public.products where id = (v_item->>'product_id')::uuid and is_active;
    if not found then raise exception 'Produit indisponible.'; end if;
    v_price := coalesce(public.resolve_price(v_prod.id, p_customer, v_qty), v_prod.sale_price);
    insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values (v_id, v_prod.id, v_qty, v_price, 0, round(v_price * v_qty, 2));
    v_sub := v_sub + round(v_price * v_qty, 2);
  end loop;
  if v_sub <= 0 then raise exception 'Le panier est vide.'; end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) >= v_sub then raise exception 'Remise invalide.'; end if;
  v_total := v_sub - coalesce(p_discount, 0);
  update public.sales set subtotal = v_sub, discount = coalesce(p_discount, 0), total = v_total where id = v_id;
  perform public.confirm_sale(v_id);
  v_paid := case when p_method = 'credit' then 0 else least(v_total, coalesce(p_received, v_total)) end;
  if v_paid > 0 then
    v_pay := public.register_sale_payment(v_id, private.myra_cash_account_for(null, p_method), v_paid, p_method, coalesce(p_client_id, gen_random_uuid()), null, 'Caisse rapide');
  end if;
  select receipt_token into v_token from public.sales where id = v_id;
  return jsonb_build_object('id', v_id, 'sale_number', v_num, 'subtotal', v_sub, 'discount', coalesce(p_discount, 0), 'total', v_total, 'paid', v_paid,
    'change', greatest(0, coalesce(p_received, 0) - v_total), 'remaining', v_total - v_paid, 'receipt_token', v_token);
end $$;

revoke all on function public.pos_checkout(jsonb, uuid, numeric, text, numeric, text, uuid) from public, anon;
grant execute on function public.pos_checkout(jsonb, uuid, numeric, text, numeric, text, uuid) to authenticated;

notify pgrst, 'reload schema';
