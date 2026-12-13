-- =====================================================================================================
-- LSM Business Manager — V49 : les frais de livraison ne sont JAMAIS encaissés par la boutique
-- -----------------------------------------------------------------------------------------------------
-- Les frais de livraison sont payés par le client directement au livreur (prestataire externe).
-- La boutique n'encaisse que le prix des produits. Désormais :
--   • total d'une vente    = sous-total − remises            (sales.shipping_fee reste une information)
--   • total d'une commande = sous-total − remise             (customer_orders.delivery_fee idem)
--   • encaissements, caisse, « encaissé aujourd'hui », trésorerie, comptabilité, rapport mensuel,
--     liens de paiement, Mobile Money, carte, encaissement du livreur : uniquement le prix des produits.
-- Les données déjà enregistrées sont corrigées (sauvegarde dans private.myra_v49_shipping_fix).
-- Le script peut être relancé sans risque (idempotent).
-- =====================================================================================================

set constraints all immediate;

-- 1. Outil temporaire : remplace un passage précis dans une fonction existante (sans toucher au reste)
create or replace function private.myra_v49_patch(p_fn regprocedure, p_from text, p_to text)
returns void language plpgsql set search_path to '' as $$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_to in v_def) > 0 then return; end if;
  if position(p_from in v_def) = 0 then raise exception 'V49 : passage introuvable dans %', p_fn; end if;
  execute replace(v_def, p_from, p_to);
end $$;

-- 2. Garde-fous : un total qui inclut les frais de livraison est ramené au prix des produits
--    (protège aussi les anciennes versions de l'application encore en cache sur un téléphone)
create or replace function private.myra_sale_total_hors_livraison()
returns trigger language plpgsql set search_path to '' as $$
begin
  if coalesce(new.shipping_fee, 0) > 0 and abs(new.total - (new.subtotal - coalesce(new.discount, 0) + new.shipping_fee)) < 0.01 then
    new.total := new.subtotal - coalesce(new.discount, 0);
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_sale_total_hors_livraison on public.sales;
create trigger trg_myra_sale_total_hors_livraison before insert or update on public.sales
  for each row execute function private.myra_sale_total_hors_livraison();

create or replace function private.myra_order_total_hors_livraison()
returns trigger language plpgsql set search_path to '' as $$
begin
  if coalesce(new.delivery_fee, 0) > 0 and abs(new.total - (new.subtotal - coalesce(new.discount, 0) + new.delivery_fee)) < 0.01 then
    new.total := new.subtotal - coalesce(new.discount, 0);
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_order_total_hors_livraison on public.customer_orders;
create trigger trg_myra_order_total_hors_livraison before insert or update on public.customer_orders
  for each row execute function private.myra_order_total_hors_livraison();

-- La règle « total = produits + livraison » des commandes devient « total = produits »
alter table public.customer_orders drop constraint if exists customer_orders_total_consistency;

-- 3. Confirmation d'une vente : le total doit être le prix des produits (sans la livraison)
create or replace function public.validate_sale_before_confirmation()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_items_subtotal numeric(14,2); v_item_count integer;
begin
  if old.status = 'draft' and new.status in ('confirmed','partially_paid','paid') then
    select coalesce(sum(line_total), 0), count(*) into v_items_subtotal, v_item_count from public.sale_items where sale_id = new.id;
    if v_item_count = 0 then raise exception 'Une vente doit contenir au moins un article.'; end if;
    if new.subtotal <= 0 or new.discount < 0 or new.discount > new.subtotal then raise exception 'Montants de vente invalides.'; end if;
    if abs(v_items_subtotal - new.subtotal) > 0.01 then raise exception 'Le sous-total ne correspond pas aux lignes de vente.'; end if;
    if abs((new.subtotal - new.discount) - new.total) > 0.01 or new.total <= 0 then
      raise exception 'Le total doit être égal au sous-total moins les remises. Les frais de livraison sont payés directement au livreur.';
    end if;
    if new.amount_paid < 0 or new.amount_paid > new.total then raise exception 'Montant déjà encaissé invalide.'; end if;
  end if;
  return new;
end $function$;

-- 4. Commande → vente : la vente reprend le prix des produits ; les frais restent une information
create or replace function public.convert_customer_order_to_sale(p_order_id uuid)
 returns uuid
 language plpgsql
 set search_path to 'public', 'private'
as $function$
declare o public.customer_orders%rowtype; v_sale_id uuid; v_role text;
begin
 v_role:=private.current_staff_role(); if v_role not in ('owner','admin','manager','sales') then raise exception 'Accès refusé'; end if;
 select * into o from public.customer_orders where id=p_order_id for update;
 if not found then raise exception 'Commande introuvable'; end if;
 if o.converted_sale_id is not null then return o.converted_sale_id; end if;
 if o.status in ('cancelled','draft') then raise exception 'Confirmez la commande avant de la convertir en vente'; end if;
 if not exists(select 1 from public.customer_order_items where order_id=o.id) then raise exception 'La commande ne contient aucun article'; end if;
 insert into public.sales(sale_number,customer_id,sale_date,status,subtotal,discount,total,amount_paid,notes,created_by,order_id,shipping_fee)
 values ('VTE-'||to_char(now(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)),o.customer_id,now(),'draft',o.subtotal,o.discount,greatest(0,o.subtotal-o.discount),0,
   concat_ws(E'\n',o.notes,'Commande source : '||o.order_number,'Livraison : '||coalesce(o.delivery_address,''),
     case when coalesce(o.delivery_fee,0)>0 then 'Frais de livraison '||private.myra_fcfa(o.delivery_fee)||' payés directement au livreur (hors caisse)' end),
   auth.uid(),o.id,coalesce(o.delivery_fee,0))
 returning id into v_sale_id;
 insert into public.sale_items(sale_id,product_id,quantity,unit_price,discount,line_total) select v_sale_id,product_id,quantity,unit_price,0,line_total from public.customer_order_items where order_id=o.id;
 update public.customer_orders set status='converted',converted_sale_id=v_sale_id,updated_at=now() where id=o.id;
 return v_sale_id;
end $function$;

-- 5. Commandes récurrentes (abonnements) : total = produits
select private.myra_v49_patch('public.generate_due_recurring_orders()'::regprocedure,
  'r.delivery_address, r.delivery_zone, r.delivery_fee, 0, 0, r.delivery_fee, ''confirmed''',
  'r.delivery_address, r.delivery_zone, r.delivery_fee, 0, 0, 0, ''confirmed''');
select private.myra_v49_patch('public.generate_due_recurring_orders()'::regprocedure,
  'update public.customer_orders set subtotal = v_sub, total = v_sub + r.delivery_fee where id = v_order;',
  'update public.customer_orders set subtotal = v_sub, total = v_sub where id = v_order;');

-- 6. Boutique en ligne : le client paie à la boutique le prix des produits, la livraison au livreur
select private.myra_v49_patch('public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)'::regprocedure,
  'total = v_sub - v_disc + v_fee,', 'total = v_sub - v_disc,');
select private.myra_v49_patch('public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)'::regprocedure,
  'private.myra_fcfa(v_sub - v_disc + v_fee)', 'private.myra_fcfa(v_sub - v_disc)');
select private.myra_v49_patch('public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)'::regprocedure,
  '''total'', v_sub - v_disc + v_fee,', '''total'', v_sub - v_disc, ''delivery_to_driver'', v_fee > 0,');

-- 7. Paiement d'une vente : une ancienne version de l'application qui enverrait « produits + livraison »
--    n'encaisse que le prix des produits
select private.myra_v49_patch('public.register_sale_payment(uuid,uuid,numeric,text,uuid,text,text)'::regprocedure,
  'if p_amount > (v_sale.total - v_sale.amount_paid) then raise exception',
  'if coalesce(v_sale.shipping_fee, 0) > 0 and abs(p_amount - (v_sale.total - v_sale.amount_paid + v_sale.shipping_fee)) < 0.01 then p_amount := v_sale.total - v_sale.amount_paid; end if;
  if p_amount > (v_sale.total - v_sale.amount_paid) then raise exception');

-- 8. Comptabilité : plus de produit « 706 Livraison » ; le chiffre d'affaires est le prix des produits
select private.myra_v49_patch('public.get_accounting_journal(date,date)'::regprocedure,
  'coalesce(s.shipping_fee, 0) ship', '0::numeric ship');

-- 9. Rapport mensuel : chiffre d'affaires = encaissable ; livraisons et frais (payés aux livreurs) comptés
--    aussi pour les ventes livrées directement
select private.myra_v49_patch('private.myra_build_monthly_report(date)'::regprocedure,
  'sum(total - coalesce(shipping_fee, 0))', 'sum(total)');
select private.myra_v49_patch('private.myra_build_monthly_report(date)'::regprocedure,
  '''deliveries'', (select count(*) from public.customer_orders where fulfillment = ''delivery'' and delivered_at >= m and delivered_at < e),',
  '''deliveries'', (select count(*) from public.customer_orders where fulfillment = ''delivery'' and delivered_at >= m and delivered_at < e)
      + (select count(*) from public.sales where order_id is null and coalesce(shipping_fee, 0) > 0 and status in (''confirmed'',''partially_paid'',''paid'') and sale_date >= m and sale_date < e),');
select private.myra_v49_patch('private.myra_build_monthly_report(date)'::regprocedure,
  '''delivery_fees'', (select coalesce(sum(delivery_fee), 0) from public.customer_orders where fulfillment = ''delivery'' and delivered_at >= m and delivered_at < e),',
  '''delivery_fees'', (select coalesce(sum(delivery_fee), 0) from public.customer_orders where fulfillment = ''delivery'' and delivered_at >= m and delivered_at < e)
      + (select coalesce(sum(shipping_fee), 0) from public.sales where order_id is null and coalesce(shipping_fee, 0) > 0 and status in (''confirmed'',''partially_paid'',''paid'') and sale_date >= m and sale_date < e),');

-- 10. Messages au client : « 6 000 FCFA + livraison 1 500 FCFA à régler au livreur »
select private.myra_v49_patch('private.myra_order_messages()'::regprocedure,
  '''total'', private.myra_fcfa(new.total),',
  '''total'', private.myra_fcfa(new.total) || case when coalesce(new.delivery_fee, 0) > 0 then '' + livraison '' || private.myra_fcfa(new.delivery_fee) || '' à régler au livreur'' else '''' end,');

-- 11. Livreur : il ne remet à la boutique que le prix des produits
create or replace function public.update_delivery(p_order uuid, p_action text, p_cash numeric default null::numeric, p_proof text default null::text, p_note text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_role text := private.current_staff_role(); o public.customer_orders%rowtype;
begin
  if v_role is null then raise exception 'Accès refusé.'; end if;
  select * into o from public.customer_orders where id = p_order for update;
  if not found then raise exception 'Commande introuvable.'; end if;
  if o.driver_id is distinct from auth.uid() and v_role not in ('owner','admin','manager','sales') then raise exception 'Cette livraison ne vous est pas attribuée.'; end if;
  if p_proof is not null and p_proof !~ '^deliveries/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$' then raise exception 'Photo invalide.'; end if;
  if p_cash is not null and p_cash < 0 then raise exception 'Montant encaissé invalide.'; end if;
  if p_cash is not null and p_cash > o.total + 0.5 then
    raise exception 'Montant trop élevé : saisissez seulement le prix des produits (%). Les frais de livraison reviennent au livreur.', private.myra_fcfa(o.total);
  end if;
  if p_action = 'start' then
    if o.status not in ('confirmed','processing','ready') then raise exception 'Cette commande ne peut pas partir en livraison.'; end if;
    update public.customer_orders set status = 'out_for_delivery', out_for_delivery_at = now(), driver_id = coalesce(driver_id, auth.uid()), updated_at = now() where id = p_order;
  elsif p_action = 'delivered' then
    if o.status not in ('confirmed','processing','ready','out_for_delivery') then raise exception 'Commande déjà clôturée.'; end if;
    update public.customer_orders set status = 'delivered', delivered_at = now(), driver_id = coalesce(driver_id, auth.uid()), cash_collected = coalesce(p_cash, 0),
       delivery_proof_url = coalesce(p_proof, delivery_proof_url), delivery_note = nullif(left(trim(coalesce(p_note, '')), 500), ''), updated_at = now() where id = p_order;
    perform private.myra_push('orders', '✅ Commande livrée', o.order_number || case when coalesce(p_cash, 0) > 0 then ' · encaissé ' || private.myra_fcfa(p_cash) else '' end, './#/deliveries', 'dlv-' || p_order, auth.uid());
  elsif p_action = 'failed' then
    update public.customer_orders set status = 'ready', delivery_note = concat_ws(E'\n', delivery_note, 'Échec ' || to_char(now() at time zone 'Africa/Brazzaville', 'DD/MM HH24:MI') || ' : ' || coalesce(nullif(trim(p_note), ''), 'client absent')), updated_at = now() where id = p_order;
    perform private.myra_push('orders', '⚠️ Livraison non effectuée', o.order_number || ' · ' || coalesce(nullif(trim(p_note), ''), 'client absent'), './#/deliveries', 'dlv-' || p_order, auth.uid());
  else raise exception 'Action inconnue.'; end if;
  return (select jsonb_build_object('status', status, 'delivered_at', delivered_at) from public.customer_orders where id = p_order);
end $function$;

-- 12. Coût des livraisons : les frais sont payés aux livreurs, ce n'est plus un gain pour la boutique
create or replace function public.get_delivery_costs(p_from date, p_to date)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_n int; v_fees numeric; v_n2 int; v_fees2 numeric; v_exp numeric; v_eqp numeric; v_staff numeric; v_months numeric;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  select count(*), coalesce(sum(delivery_fee), 0) into v_n, v_fees from public.customer_orders
   where fulfillment = 'delivery' and status in ('delivered','converted') and coalesce(delivered_at, updated_at)::date between p_from and p_to and (delivered_at is not null or delivery_fee > 0);
  select count(*), coalesce(sum(shipping_fee), 0) into v_n2, v_fees2 from public.sales
   where order_id is null and coalesce(shipping_fee, 0) > 0 and status in ('confirmed','partially_paid','paid') and (sale_date at time zone 'Africa/Brazzaville')::date between p_from and p_to;
  v_n := v_n + v_n2; v_fees := v_fees + v_fees2;
  select coalesce(sum(e.amount), 0) into v_exp from public.expenses e join public.expense_categories c on c.id = e.category_id
   where c.name ilike 'transport%' and e.expense_date between p_from and p_to and not exists (select 1 from public.equipment_events ev where ev.expense_id = e.id);
  select coalesce(sum(ev.cost), 0) into v_eqp from public.equipment_events ev join public.equipment q on q.id = ev.equipment_id where q.kind = 'vehicle' and ev.event_date between p_from and p_to;
  v_months := greatest(1, round((p_to - p_from + 1) / 30.4));
  select coalesce(sum(monthly_salary), 0) * v_months into v_staff from public.employees where is_active and job_title ilike '%livr%';
  return jsonb_build_object('deliveries', v_n, 'fees', v_fees, 'fees_paid_to_drivers', true, 'transport_expenses', v_exp, 'vehicle_costs', v_eqp, 'driver_salaries', v_staff,
    'total_cost', v_exp + v_eqp + v_staff, 'cost_per_delivery', case when v_n > 0 then round((v_exp + v_eqp + v_staff) / v_n) end,
    'fee_per_delivery', case when v_n > 0 then round(v_fees / v_n) end, 'margin', null,
    'by_vehicle', coalesce((select jsonb_agg(jsonb_build_object('name', q.name, 'fuel', (select coalesce(sum(cost), 0) from public.equipment_events where equipment_id = q.id and kind = 'fuel' and event_date between p_from and p_to),
       'other', (select coalesce(sum(cost), 0) from public.equipment_events where equipment_id = q.id and kind <> 'fuel' and event_date between p_from and p_to), 'odometer', q.odometer) order by q.name)
       from public.equipment q where q.kind = 'vehicle' and q.is_active), '[]'::jsonb));
end $function$;

-- 13. Reçu en ligne : la livraison apparaît à part (« à régler au livreur »)
create or replace function public.get_public_receipt(p_token text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare s public.sales%rowtype;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then raise exception 'Reçu introuvable.'; end if;
  select * into s from public.sales where receipt_token = p_token and status in ('confirmed','partially_paid','paid');
  if not found then raise exception 'Reçu introuvable.'; end if;
  return jsonb_build_object('number', s.sale_number, 'date', s.sale_date, 'status', s.status, 'subtotal', s.subtotal, 'discount', s.discount, 'total', s.total, 'paid', s.amount_paid,
    'remaining', s.total - s.amount_paid, 'shipping', coalesce(s.shipping_fee, 0), 'customer', (select split_part(full_name, ' ', 1) from public.customers where id = s.customer_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'unit', p.unit, 'quantity', si.quantity, 'price', si.unit_price, 'total', si.line_total) order by p.name)
      from public.sale_items si join public.products p on p.id = si.product_id where si.sale_id = s.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('date', payment_date, 'amount', amount, 'method', payment_method) order by payment_date) from public.payments where sale_id = s.id and direction = 'incoming'), '[]'::jsonb),
    'returns', coalesce((select jsonb_agg(jsonb_build_object('number', return_number, 'amount', refund_amount, 'date', created_at)) from public.sale_returns where sale_id = s.id), '[]'::jsonb),
    'company', (select jsonb_build_object('name', company_name, 'phone', phone, 'address', address, 'currency', coalesce(currency_label, 'FCFA')) from public.company_settings order by created_at limit 1));
end $function$;

drop function private.myra_v49_patch(regprocedure, text, text);

-- 14. Correction des données déjà enregistrées (avec sauvegarde de chaque montant modifié)
create table if not exists private.myra_v49_shipping_fix (
  sale_id uuid primary key,
  sale_number text,
  customer_id uuid,
  fee numeric(14,2) not null,
  old_total numeric(14,2) not null,
  new_total numeric(14,2) not null,
  old_paid numeric(14,2) not null,
  new_paid numeric(14,2) not null,
  payment_id uuid,
  payment_old_amount numeric(14,2),
  cash_tx_id uuid,
  cash_account_id uuid,
  loyalty_done boolean not null default false,
  loyalty_points_removed bigint not null default 0,
  fixed_at timestamptz not null default now()
);
revoke all on private.myra_v49_shipping_fix from public;

do $$
declare s record; c record; v_new numeric; v_excess numeric; v_pid uuid; v_pamt numeric; v_tx uuid; v_acct uuid; v_loy boolean; v_carry numeric; v_left numeric; v_delta bigint;
begin
  update public.customer_orders set total = subtotal - discount, updated_at = now()
   where coalesce(delivery_fee, 0) > 0 and abs(total - (subtotal - discount + delivery_fee)) < 0.01;

  for s in select * from public.sales x
            where coalesce(x.shipping_fee, 0) > 0 and abs(x.total - (x.subtotal - x.discount + x.shipping_fee)) < 0.01
              and not exists (select 1 from private.myra_v49_shipping_fix f where f.sale_id = x.id)
            order by x.sale_date for update loop
    v_new := s.subtotal - s.discount;
    v_excess := greatest(0, s.amount_paid - v_new);
    v_pid := null; v_pamt := null; v_tx := null; v_acct := null; v_loy := true;
    if v_excess > 0 then
      select id, amount into v_pid, v_pamt from public.payments
       where sale_id = s.id and direction = 'incoming' and amount > v_excess order by payment_date desc, created_at desc limit 1;
      if v_pid is null then
        raise notice 'V49 : vente % non corrigée (aucun encaissement assez grand pour retirer %)', s.sale_number, v_excess;
        continue;
      end if;
      update public.payments set amount = amount - v_excess,
             notes = concat_ws(E'\n', notes, 'Correction V49 : ' || private.myra_fcfa(v_excess) || ' de frais de livraison retirés (payés au livreur, pas à la boutique).')
       where id = v_pid;
      select id, cash_account_id into v_tx, v_acct from public.cash_transactions
       where source_type = 'payment' and source_id = v_pid and direction = 'in' and amount > v_excess order by created_at limit 1;
      if v_tx is not null then
        update public.cash_transactions set amount = amount - v_excess, description = description || ' (hors frais de livraison)' where id = v_tx;
        update public.cash_accounts set current_balance = current_balance - v_excess where id = v_acct;
      end if;
      if s.customer_id is not null and to_regclass('public.loyalty_transactions') is not null then
        execute 'select not exists (select 1 from public.loyalty_transactions where payment_id = $1)' into v_loy using v_pid;
      end if;
    end if;
    insert into private.myra_v49_shipping_fix (sale_id, sale_number, customer_id, fee, old_total, new_total, old_paid, new_paid, payment_id, payment_old_amount, cash_tx_id, cash_account_id, loyalty_done)
    values (s.id, s.sale_number, s.customer_id, s.shipping_fee, s.total, v_new, s.amount_paid, s.amount_paid - v_excess, v_pid, v_pamt, v_tx, v_acct, v_loy);
    update public.sales set total = v_new, amount_paid = s.amount_paid - v_excess,
           status = case when s.status in ('confirmed','partially_paid','paid')
                         then case when s.amount_paid - v_excess >= v_new then 'paid' when s.amount_paid - v_excess > 0 then 'partially_paid' else 'confirmed' end
                         else s.status end,
           updated_at = now()
     where id = s.id;
  end loop;

  if to_regclass('public.loyalty_accounts') is not null then
    for c in select f.customer_id, sum(f.old_paid - f.new_paid) x, min(f.sale_id::text)::uuid first_sale
               from private.myra_v49_shipping_fix f where not f.loyalty_done and f.customer_id is not null group by f.customer_id loop
      select amount_carry into v_carry from public.loyalty_accounts where customer_id = c.customer_id for update;
      if found then
        v_left := coalesce(v_carry, 0) - c.x;
        v_delta := case when v_left >= 0 then 0 else ceil(-v_left / 1000) end;
        update public.loyalty_accounts
           set points_balance = greatest(0, points_balance - v_delta),
               lifetime_points_earned = greatest(0, lifetime_points_earned - v_delta),
               amount_carry = v_left + 1000 * v_delta, updated_at = now()
         where customer_id = c.customer_id;
        if v_delta > 0 then
          insert into public.loyalty_transactions (customer_id, sale_id, transaction_type, points, amount_basis, description)
          values (c.customer_id, c.first_sale, 'adjustment', -v_delta, -c.x, 'Correction : points retirés sur les frais de livraison (payés au livreur, pas à la boutique)');
        end if;
        update private.myra_v49_shipping_fix set loyalty_points_removed = case when sale_id = c.first_sale then v_delta else 0 end
         where customer_id = c.customer_id and not loyalty_done;
      end if;
      update private.myra_v49_shipping_fix set loyalty_done = true where customer_id = c.customer_id;
    end loop;
  end if;
end $$;

-- 15. Nouvelle règle des commandes, vérifiée sur toutes les lignes après la correction
set constraints all immediate;
alter table public.customer_orders drop constraint if exists customer_orders_total_hors_livraison;
alter table public.customer_orders add constraint customer_orders_total_hors_livraison check (abs(total - (subtotal - discount)) <= 0.01);
