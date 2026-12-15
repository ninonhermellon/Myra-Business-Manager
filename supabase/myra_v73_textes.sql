-- V73 : textes générés par la base sans émojis ni « · » (titres de notifications, notes, libellés)
-- Aucune donnée modifiée : seules les fonctions qui écrivent ces textes sont remplacées. Droits inchangés (CREATE OR REPLACE).
begin;
CREATE OR REPLACE FUNCTION private.myra_daily_customer_messages()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.message_settings%rowtype; c record; v_code text; v_n_b int := 0; v_n_i int := 0; v_today date := (now() at time zone 'Africa/Brazzaville')::date; v_pending int;
begin
  select * into s from public.message_settings limit 1;
  if coalesce((s.enabled->>'birthday')::boolean, true) then
    for c in select * from public.customers where birth_date is not null and extract(month from birth_date) = extract(month from v_today) and extract(day from birth_date) = extract(day from v_today)
               and length(regexp_replace(coalesce(phone, ''), '\D', '', 'g')) >= 8
               and not exists (select 1 from public.customer_messages m where m.customer_id = customers.id and m.kind = 'birthday' and m.created_at > now() - interval '300 days') loop
      v_code := 'ANNIV-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      insert into public.promo_campaigns (name, code, description, discount_type, discount_value, min_order_amount, max_uses, starts_at, ends_at, is_active, show_on_shop)
      values ('Anniversaire de ' || c.full_name, v_code, 'Code personnel offert pour l’anniversaire du client.', 'percent', s.birthday_discount, 0, 1, now(), now() + make_interval(days => s.birthday_valid_days), true, false);
      if private.myra_enqueue_message('birthday', c.id, c.phone, jsonb_build_object('code', v_code, 'remise', trim(to_char(s.birthday_discount, 'FM990.##')), 'jours', s.birthday_valid_days), 'customer', c.id) is not null then v_n_b := v_n_b + 1; end if;
    end loop;
  end if;
  if coalesce((s.enabled->>'inactive')::boolean, true) then
    for c in select cu.* from public.customers cu
               join lateral (select max(sale_date) last from public.sales where customer_id = cu.id and status in ('confirmed','partially_paid','paid')) l on true
              where l.last is not null and l.last::date = v_today - s.inactive_days
                and length(regexp_replace(coalesce(cu.phone, ''), '\D', '', 'g')) >= 8
                and not exists (select 1 from public.customer_messages m where m.customer_id = cu.id and m.kind = 'inactive' and m.created_at > now() - interval '60 days') loop
      if private.myra_enqueue_message('inactive', c.id, c.phone, jsonb_build_object('jours', s.inactive_days), 'customer', c.id) is not null then v_n_i := v_n_i + 1; end if;
    end loop;
  end if;
  select count(*) into v_pending from public.customer_messages where status = 'pending';
  if s.mode = 'manual' and v_pending > 0 then
    perform private.myra_push('orders', 'Messages clients à envoyer', v_pending || ' message(s) prêt(s) : envoi en un toucher sur WhatsApp.', './#/message_queue', 'msg-queue', null);
  end if;
  return jsonb_build_object('birthday', v_n_b, 'inactive', v_n_i, 'pending', v_pending);
end $function$;

CREATE OR REPLACE FUNCTION private.myra_daily_summary_push()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d jsonb := private.myra_daily_summary((now() at time zone 'Africa/Brazzaville')::date);
begin
  perform private.myra_push('summary', 'Résumé du jour : ' || private.myra_fcfa((d->>'revenue')::numeric),
    (d->>'sales_count') || ' vente(s), encaissé ' || private.myra_fcfa((d->>'cash_in')::numeric)
    || E'\n' || (d->>'to_deliver_tomorrow') || ' commande(s) à livrer demain'
    || case when jsonb_array_length(d->'out_of_stock') > 0 then E'\nRuptures : ' || (select string_agg(value #>> '{}', ', ') from jsonb_array_elements(d->'out_of_stock')) else '' end
    || case when (d->>'unpaid_total')::numeric > 0 then E'\nImpayés : ' || private.myra_fcfa((d->>'unpaid_total')::numeric) else '' end,
    './#/daily_summary', 'summary-' || (d->>'date'), null);
end $function$;

CREATE OR REPLACE FUNCTION private.myra_deadline_reminders()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare d record; v_list text := ''; n int := 0;
begin
  for d in select * from public.admin_deadlines where status = 'open' and due_date <= current_date + remind_days and (last_reminded_on is null or last_reminded_on < current_date) order by due_date loop
    v_list := v_list || case when n < 3 then case when n > 0 then ', ' else '' end || d.title || ' (' || to_char(d.due_date, 'DD/MM') || ')' else '' end; n := n + 1;
    update public.admin_deadlines set last_reminded_on = current_date where id = d.id;
  end loop;
  select n + count(*) into n from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and (c.end_date = current_date + 30 or c.end_date = current_date + 7 or c.trial_end = current_date + 7);
  select n + count(*) into n from public.equipment where is_active and next_maintenance = current_date + 3;
  if n > 0 then perform private.myra_push('team', 'Échéances à surveiller', coalesce(nullif(v_list, ''), n || ' échéance(s) proche(s)'), './#/deadlines', 'deadlines-' || current_date, null); end if;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_equipment_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.equipment%rowtype; v_cat uuid; v_exp uuid;
begin
  select * into e from public.equipment where id = new.equipment_id;
  if new.cost > 0 and new.create_expense and new.expense_id is null then
    select id into v_cat from public.expense_categories
     where name ilike case when e.kind = 'vehicle' then 'transport%' else 'matériel%' end order by sort_order limit 1;
    insert into public.expenses (expense_number, category_id, expense_date, description, amount, payment_method, payee, notes, created_by)
    values ('EQP-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)), v_cat, new.event_date,
            left(e.name || ', ' || case new.kind when 'fuel' then 'carburant' when 'maintenance' then 'entretien' when 'repair' then 'réparation'
              when 'breakdown' then 'panne' when 'inspection' then 'contrôle' else 'frais' end || coalesce(', ' || new.description, ''), 200),
            new.cost, 'cash', null, 'Saisi depuis Équipements', new.created_by)
    returning id into v_exp;
    update public.equipment_events set expense_id = v_exp where id = new.id;
  end if;
  if new.odometer is not null then update public.equipment set odometer = greatest(coalesce(odometer, 0), new.odometer) where id = e.id; end if;
  if new.kind in ('maintenance','inspection') and e.maintenance_every_days is not null then
    update public.equipment set next_maintenance = new.event_date + e.maintenance_every_days where id = e.id;
  end if;
  if new.kind = 'breakdown' then
    perform private.myra_push('stock', 'Panne : ' || e.name, coalesce(new.description, 'Panne signalée'), './#/equipment', 'eqp-' || e.id, new.created_by);
  end if;
  return null;
exception when others then raise warning 'Équipement : %', sqlerrm; return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_hygiene_reminders(p_moment text DEFAULT 'morning'::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_missing int; v_todo int;
begin
  select count(*) into v_missing from public.equipment e where e.is_active and e.check_temperature
     and not exists (select 1 from public.temperature_logs t where t.equipment_id = e.id and (t.taken_at at time zone 'Africa/Brazzaville')::date = (now() at time zone 'Africa/Brazzaville')::date);
  if v_missing > 0 then
    perform private.myra_push('stock', 'Relevés de températures', v_missing || ' appareil(s) à contrôler aujourd’hui.', './#/hygiene', 'temp-day', null);
  end if;
  if p_moment = 'evening' then
    select count(*) into v_todo from public.cleaning_tasks c where c.is_active and c.frequency = 'daily'
       and not exists (select 1 from public.cleaning_logs l where l.task_id = c.id and l.done_on = (now() at time zone 'Africa/Brazzaville')::date);
    if v_todo > 0 then perform private.myra_push('stock', 'Nettoyage du jour', v_todo || ' tâche(s) pas encore cochée(s).', './#/hygiene', 'clean-day', null); end if;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_journal_base(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(entry_date date, journal text, piece text, account text, label text, debit numeric, credit numeric, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cs public.company_settings%rowtype; v_rate numeric := 0; v_from date := coalesce(p_from, '2000-01-01'); v_to date := coalesce(p_to, '2999-12-31');
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.'; end if;
  select * into cs from public.company_settings order by created_at limit 1;
  if coalesce(cs.vat_registered, false) then v_rate := cs.vat_rate / 100 * (1 + coalesce(cs.vat_extra_rate, 0) / 100); end if;
  return query
  with sales as (
    select s.id, (s.sale_date at time zone 'Africa/Brazzaville')::date d, coalesce(s.invoice_number, s.sale_number) pc, s.total, 0::numeric ship,
           coalesce(c.full_name, 'Client comptant') who
      from public.sales s left join public.customers c on c.id = s.customer_id
     where s.status in ('confirmed','partially_paid','paid') and (s.sale_date at time zone 'Africa/Brazzaville')::date between v_from and v_to),
  lines as (
    select d, 'VT'::text j, pc, '411'::text acc, 'Facture ' || pc || ', ' || who lbl, total dr, 0::numeric cr, 'sale:' || id src from sales
    union all select d, 'VT', pc, '702', 'Ventes, ' || pc, 0, round((total - ship) / (1 + v_rate)), 'sale:' || id from sales where total - ship > 0
    union all select d, 'VT', pc, '706', 'Livraison, ' || pc, 0, round(ship / (1 + v_rate)), 'sale:' || id from sales where ship > 0
    union all select d, 'VT', pc, '4431', 'TVA, ' || pc, 0, total - round((total - ship) / (1 + v_rate)) - round(ship / (1 + v_rate)), 'sale:' || id from sales where v_rate > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '702', 'Avoir ' || r.return_number, round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '4431', 'TVA avoir ' || r.return_number, r.items_total - round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where v_rate > 0 and (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '411', 'Avoir ' || r.return_number, 0, r.items_total, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '602', 'Achat ' || po.order_number || coalesce(', ' || sp.name, ''), po.total, 0, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '401', 'Fournisseur ' || coalesce(sp.name, ''), 0, po.total, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (ps.month + interval '1 month' - interval '1 day')::date, 'OD', 'PAIE-' || to_char(ps.month, 'YYYYMM'), x.acc, x.lbl || ', ' || e.full_name, x.dr, x.cr, 'payslip:' || ps.id
      from public.payslips ps join public.employees e on e.id = ps.employee_id
      cross join lateral (values ('661', 'Salaire brut', ps.gross, 0::numeric), ('664', 'Charges patronales', ps.employer_charges, 0), ('431', 'CNSS', 0, ps.cnss_employee + ps.employer_charges),
                                 ('447', 'ITS', 0, ps.its), ('421', 'Avances', 0, ps.advances), ('422', 'Net à payer', 0, ps.net), ('471', 'Autres retenues', 0, ps.other_deductions)) x(acc, lbl, dr, cr)
     where ps.status in ('validated','paid') and (x.dr <> 0 or x.cr <> 0) and (ps.month + interval '1 month' - interval '1 day')::date between v_from and v_to
    union all select (t.transaction_date at time zone 'Africa/Brazzaville')::date, case a.account_type when 'cash' then 'CA' else 'BQ' end, left(coalesce(t.source_type, '') || '-' || substr(t.id::text, 1, 8), 30),
           coalesce(a.ledger_code, '571'), left(coalesce(t.description, t.source_type), 200), case when t.direction = 'in' then t.amount else 0 end, case when t.direction = 'out' then t.amount else 0 end, 'cash:' || t.id
      from public.cash_transactions t join public.cash_accounts a on a.id = t.cash_account_id where (t.transaction_date at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (t.transaction_date at time zone 'Africa/Brazzaville')::date, case a.account_type when 'cash' then 'CA' else 'BQ' end, left(coalesce(t.source_type, '') || '-' || substr(t.id::text, 1, 8), 30),
           cp.acc, left(coalesce(t.description, t.source_type), 200), case when t.direction = 'out' then cp.amt else 0 end, case when t.direction = 'in' then cp.amt else 0 end, 'cash:' || t.id
      from public.cash_transactions t join public.cash_accounts a on a.id = t.cash_account_id
      cross join lateral (
        select x.acc, x.amt from (
          select case
              when t.source_type = 'payment' and t.direction = 'in' then '411'
              when t.source_type in ('payment','payment_out') and t.direction = 'out' then '401'
              when t.source_type = 'refund' then '411'
              when t.source_type = 'payment_link' then '4191'
              when t.source_type in ('contribution','withdrawal') then '104'
              when t.source_type = 'transfer' then '585'
              when t.source_type = 'adjustment' then case when t.direction = 'in' then '758' else '658' end
              when t.source_type = 'expense' and exists (select 1 from public.payslips ps where ps.expense_id = t.source_id) then '422'
              when t.source_type = 'expense' then coalesce((select c.ledger_code from public.expenses ex join public.expense_categories c on c.id = ex.category_id where ex.id = t.source_id), '658')
              else '471' end acc,
            t.amount - case when t.source_type = 'expense' then coalesce((select least(ex.vat_amount, t.amount) from public.expenses ex where ex.id = t.source_id), 0) else 0 end amt
          union all
          select '4452', coalesce((select least(ex.vat_amount, t.amount) from public.expenses ex where ex.id = t.source_id), 0) where t.source_type = 'expense'
        ) x where x.amt > 0) cp
     where (t.transaction_date at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, coalesce(a.ledger_code, '571'), 'Solde d’ouverture, ' || a.name, a.opening_balance, 0, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, '104', 'Solde d’ouverture, ' || a.name, 0, a.opening_balance, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select me.entry_date, me.journal, coalesce(me.piece, 'OD-' || substr(me.id::text, 1, 8)), l->>'account', me.label, coalesce((l->>'debit')::numeric, 0), coalesce((l->>'credit')::numeric, 0), 'manual:' || me.id
      from public.accounting_entries me cross join lateral jsonb_array_elements(me.lines) l where me.entry_date between v_from and v_to
  )
  select l.d, l.j, l.pc, l.acc, l.lbl, round(l.dr, 2), round(l.cr, 2), l.src from lines l where l.dr <> 0 or l.cr <> 0 order by l.d, l.j, l.pc, l.cr;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_monthly_report_job()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m date := (date_trunc('month', now() at time zone 'Africa/Brazzaville') - interval '1 month')::date; r jsonb;
begin
  r := private.myra_build_monthly_report(m);
  perform private.myra_push('sales', 'Rapport de ' || to_char(m, 'MM/YYYY') || ' prêt',
    'CA ' || private.myra_fcfa((r->>'revenue')::numeric) || ', résultat ' || private.myra_fcfa((r->>'net_result')::numeric) || ', pertes ' || private.myra_fcfa((r->>'losses')::numeric),
    './#/report', 'report-' || m, null);
end $function$;

CREATE OR REPLACE FUNCTION private.myra_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')));
begin
  insert into public.profiles (id, full_name, email, role, is_active)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Nouveau membre'), 120), new.email,
          case when (new.raw_app_meta_data->>'myra_role') in ('admin','manager','sales','stock_manager','accountant','employee','driver') then new.raw_app_meta_data->>'myra_role' else 'employee' end,
          coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false))
  on conflict (id) do nothing;
  if not coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false) then
    perform private.myra_push('team', 'Nouveau compte à activer', coalesce(v_name, '') || ', ' || coalesce(new.email, '') || E'\nUtilisateurs', './#/users', 'team-' || new.id, null);
  end if;
  return new;
exception when others then
  raise warning 'Fiche d''équipe non créée : %', sqlerrm; return new;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_payment_out_cash()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.direction = 'outgoing' then
    if tg_op = 'UPDATE' and new.amount is not distinct from old.amount and new.payment_method is not distinct from old.payment_method and new.direction = old.direction then return null; end if;
    perform private.myra_cash_unpost('payment_out', old.id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.direction = 'outgoing' then
    perform private.myra_cash_post_out('payment_out', new.id, private.myra_cash_account_for(null, new.payment_method), new.amount, new.payment_date,
      'Paiement fournisseur' || coalesce(', réf. ' || nullif(new.reference, ''), ''), coalesce(new.received_by, auth.uid()));
  end if;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_push_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o record; v_items text;
begin
  select co.order_number, co.total, co.delivery_zone, co.delivery_address, co.source, co.created_by, c.full_name
    into o from public.customer_orders co left join public.customers c on c.id = co.customer_id where co.id = new.id;
  if not found then return null; end if;
  select string_agg(trim(to_char(i.quantity, 'FM999990.##')) || ' × ' || i.product_name, ', ') into v_items
    from (select * from public.customer_order_items where order_id = new.id limit 4) i;
  perform private.myra_push('orders',
    case when o.source = 'web' then 'Nouvelle commande en ligne' else 'Nouvelle commande' end,
    concat_ws(', ', coalesce(o.full_name, 'Client'), private.myra_fcfa(o.total), nullif(coalesce(o.delivery_zone, o.delivery_address), ''))
      || case when v_items is not null then E'\n' || v_items else '' end,
    './#/commandes', 'order-' || new.id, coalesce(o.created_by, auth.uid()));
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_push_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s record;
begin
  if new.direction <> 'incoming' or new.sale_id is null then return null; end if;
  select sale_number, created_at, (select full_name from public.customers c where c.id = sales.customer_id) as name into s from public.sales where id = new.sale_id;
  if not found or s.created_at > now() - interval '5 minutes' then return null; end if;
  perform private.myra_push('payments', 'Paiement reçu',
    concat_ws(', ', private.myra_fcfa(new.amount), coalesce(s.name, 'Client'), s.sale_number,
      case new.payment_method when 'cash' then 'Espèces' when 'mtn_momo' then 'MTN MoMo' when 'airtel_money' then 'Airtel Money' when 'bank_transfer' then 'Virement' when 'card' then 'Carte' else null end),
    './#/sales', 'payment-' || new.id, coalesce(new.received_by, auth.uid()));
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_push_sale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text;
begin
  if new.status not in ('confirmed', 'partially_paid', 'paid') then return null; end if;
  if tg_op = 'UPDATE' and old.status <> 'draft' then return null; end if;
  select full_name into v_name from public.customers where id = new.customer_id;
  perform private.myra_push('sales', 'Nouvelle vente',
    concat_ws(', ', new.sale_number, coalesce(v_name, 'Client comptant'), private.myra_fcfa(new.total)),
    './#/sales', 'sale-' || new.id, coalesce(new.created_by, auth.uid()));
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_push_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not new.is_active or coalesce(new.min_stock, 0) <= 0 then return null; end if;
  if not (old.stock_quantity > new.min_stock and new.stock_quantity <= new.min_stock) then return null; end if;
  perform private.myra_push('stock', case when new.stock_quantity <= 0 then 'Rupture de stock' else 'Stock bas' end,
    new.name || ' : ' || trim(to_char(greatest(new.stock_quantity, 0), 'FM999990.##')) || coalesce(' ' || new.unit, '') || ' restant(s) (seuil ' || trim(to_char(new.min_stock, 'FM999990.##')) || ')',
    './#/products', 'stock-' || new.id, null);
  return null;
end $function$;

CREATE OR REPLACE FUNCTION private.myra_temperature_check()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.equipment%rowtype;
begin
  select * into e from public.equipment where id = new.equipment_id;
  new.is_ok := (e.temp_min is null or new.reading >= e.temp_min) and (e.temp_max is null or new.reading <= e.temp_max);
  if not new.is_ok and tg_op = 'INSERT' then
    perform private.myra_push('stock', 'Température anormale : ' || e.name,
      replace(new.reading::text, '.', ',') || ' °C (attendu ' || coalesce(replace(e.temp_min::text, '.', ','), '…') || ' à ' || coalesce(replace(e.temp_max::text, '.', ','), '…') || ' °C)',
      './#/hygiene', 'temp-' || e.id, new.taken_by);
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.assign_driver(p_order uuid, p_driver uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_staff_role() not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  if p_driver is not null and not exists (select 1 from public.profiles where id = p_driver and is_active) then raise exception 'Livreur introuvable.'; end if;
  update public.customer_orders set driver_id = p_driver, delivery_driver = (select full_name from public.profiles where id = p_driver), updated_at = now() where id = p_order;
  if not found then raise exception 'Commande introuvable.'; end if;
  if p_driver is not null and p_driver <> auth.uid() then
    perform private.myra_push('orders', 'Nouvelle livraison', (select order_number || coalesce(', ' || delivery_zone, '') from public.customer_orders where id = p_order), './#/deliveries', 'drv-' || p_order, auth.uid());
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.close_cash(p_date date, p_counted jsonb, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_exp jsonb; v_methods jsonb; v_et numeric := 0; v_ct numeric := 0; k text; v_row public.cash_closings%rowtype; v_name text;
begin
  if private.current_staff_role() is null then raise exception 'Accès refusé.'; end if;
  if p_date is null or p_date > (now() at time zone 'Africa/Brazzaville')::date or p_date < (now() at time zone 'Africa/Brazzaville')::date - 7 then raise exception 'Date de clôture invalide (7 derniers jours).'; end if;
  if exists (select 1 from public.cash_closings where closing_date = p_date and user_id = auth.uid() and status = 'validated') then raise exception 'Cette caisse a déjà été validée par la direction.'; end if;
  if p_counted is null or jsonb_typeof(p_counted) <> 'object' then raise exception 'Montants comptés invalides.'; end if;
  for k in select jsonb_object_keys(p_counted) loop
    if k not in ('cash','mtn_momo','airtel_money','bank_transfer','card','other') or jsonb_typeof(p_counted->k) <> 'number' or (p_counted->>k)::numeric < 0 then raise exception 'Montant compté invalide (%).', k; end if;
    v_ct := v_ct + (p_counted->>k)::numeric;
  end loop;
  v_exp := public.get_cash_expected(p_date, auth.uid()); v_methods := v_exp->'methods';
  select coalesce(sum(value::numeric), 0) into v_et from jsonb_each_text(v_methods);
  v_et := v_et + coalesce((v_exp->>'delivery_cash')::numeric, 0);
  insert into public.cash_closings (closing_date, user_id, expected, counted, expected_total, counted_total, difference, sales_count, notes)
  values (p_date, auth.uid(), v_methods || jsonb_build_object('delivery_cash', coalesce((v_exp->>'delivery_cash')::numeric, 0)), p_counted, v_et, v_ct, v_ct - v_et, (v_exp->>'sales_count')::int, nullif(left(trim(coalesce(p_notes, '')), 500), ''))
  on conflict (closing_date, user_id) do update set expected = excluded.expected, counted = excluded.counted, expected_total = excluded.expected_total,
     counted_total = excluded.counted_total, difference = excluded.difference, sales_count = excluded.sales_count, notes = excluded.notes, created_at = now()
  returning * into v_row;
  select full_name into v_name from public.profiles where id = auth.uid();
  perform private.myra_push('payments', case when abs(v_row.difference) < 1 then 'Caisse clôturée' else 'Écart de caisse' end,
     coalesce(v_name, '') || ', ' || to_char(p_date, 'DD/MM') || ', compté ' || private.myra_fcfa(v_ct) ||
     case when abs(v_row.difference) < 1 then ' (juste)' else ', écart ' || case when v_row.difference > 0 then 'en plus de ' else 'en moins de ' end || private.myra_fcfa(abs(v_row.difference)) end,
     './#/cash_closing', 'cash-' || v_row.id, auth.uid());
  return to_jsonb(v_row);
end $function$;

CREATE OR REPLACE FUNCTION public.create_sale_return(p_sale uuid, p_items jsonb, p_reason text, p_refund numeric DEFAULT 0, p_method text DEFAULT 'cash'::text, p_restock boolean DEFAULT true, p_notes text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.sales%rowtype; v_id uuid := gen_random_uuid(); v_num text; v_item jsonb; v_qty numeric; v_sold numeric; v_ret numeric; v_price numeric; v_name text; v_total numeric := 0; v_lines int := 0; v_refunded numeric; v_acc uuid; v_cost numeric;
begin
  if private.current_staff_role() not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  select * into s from public.sales where id = p_sale for update;
  if not found or s.status not in ('confirmed','partially_paid','paid') then raise exception 'Vente introuvable ou non confirmée.'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Indiquez le motif du retour.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Choisissez au moins un produit retourné.'; end if;
  v_num := 'RET-' || to_char(now() at time zone 'Africa/Brazzaville', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
  insert into public.sale_returns (id, return_number, sale_id, customer_id, reason, restock, notes, created_by)
  values (v_id, v_num, s.id, s.customer_id, left(trim(p_reason), 300), coalesce(p_restock, true), nullif(left(trim(coalesce(p_notes, '')), 500), ''), auth.uid());
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::numeric, 0); if v_qty <= 0 then continue; end if;
    select sum(si.quantity), round(sum(si.line_total) / nullif(sum(si.quantity), 0), 2), max(p.name) into v_sold, v_price, v_name
      from public.sale_items si join public.products p on p.id = si.product_id where si.sale_id = s.id and si.product_id = (v_item->>'product_id')::uuid;
    if v_sold is null then raise exception 'Ce produit ne fait pas partie de la vente.'; end if;
    select coalesce(sum(ri.quantity), 0) into v_ret from public.sale_return_items ri join public.sale_returns r on r.id = ri.return_id where r.sale_id = s.id and ri.product_id = (v_item->>'product_id')::uuid and r.id <> v_id;
    if v_qty > v_sold - v_ret then raise exception 'Quantité retournée trop élevée pour % (vendu : %, déjà retourné : %).', v_name, v_sold, v_ret; end if;
    v_cost := coalesce(private.myra_unit_cost((v_item->>'product_id')::uuid), 0);
    insert into public.sale_return_items (return_id, product_id, product_name, quantity, unit_price, line_total, unit_cost)
    values (v_id, (v_item->>'product_id')::uuid, v_name, v_qty, v_price, round(v_price * v_qty, 2), v_cost);
    v_total := v_total + round(v_price * v_qty, 2); v_lines := v_lines + 1;
    if coalesce(p_restock, true) then
      update public.products set stock_quantity = stock_quantity + v_qty, updated_at = now() where id = (v_item->>'product_id')::uuid;
      insert into public.product_movements (product_id, movement_type, quantity, unit_cost, reference_type, reference_id, notes, created_by)
      values ((v_item->>'product_id')::uuid, 'return', v_qty, v_cost, 'return', v_id, 'Retour client ' || v_num || ' (vente ' || s.sale_number || ')', auth.uid());
    end if;
  end loop;
  if v_lines = 0 then raise exception 'Choisissez au moins un produit retourné.'; end if;
  select coalesce(sum(refund_amount), 0) into v_refunded from public.sale_returns where sale_id = s.id and id <> v_id;
  if coalesce(p_refund, 0) < 0 or coalesce(p_refund, 0) > least(v_total, s.amount_paid - v_refunded) + 0.01 then
    raise exception 'Remboursement maximum : % FCFA (valeur retournée et montant encaissé).', greatest(0, least(v_total, s.amount_paid - v_refunded));
  end if;
  if coalesce(p_refund, 0) > 0 and coalesce(p_method, 'cash') <> 'voucher' then
    v_acc := private.myra_cash_account_for(null, p_method);
    perform private.myra_cash_post_out('refund', v_id, v_acc, p_refund, now(), 'Remboursement ' || v_num || ' (vente ' || s.sale_number || ')', auth.uid());
  end if;
  update public.sale_returns set items_total = v_total, refund_amount = coalesce(p_refund, 0), refund_method = case when coalesce(p_refund, 0) > 0 then coalesce(p_method, 'cash') end, cash_account_id = v_acc where id = v_id;
  perform private.myra_push('sales', 'Retour client ' || v_num, s.sale_number || ', ' || left(trim(p_reason), 80) || case when coalesce(p_refund, 0) > 0 then ', remboursé ' || private.myra_fcfa(p_refund) else '' end, './#/returns', 'ret-' || v_id, auth.uid());
  return jsonb_build_object('id', v_id, 'return_number', v_num, 'items_total', v_total, 'refund', coalesce(p_refund, 0), 'lines', v_lines);
end $function$;

CREATE OR REPLACE FUNCTION public.get_upcoming_deadlines(p_days integer DEFAULT 60)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_to date := current_date + greatest(1, least(p_days, 365));
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant','stock_manager') then raise exception 'Accès refusé.'; end if;
  return coalesce((select jsonb_agg(x order by x->>'due') from (
    select jsonb_build_object('source', 'deadline', 'id', id, 'title', title, 'category', category, 'due', due_date, 'amount', amount, 'recurrence', recurrence) x
      from public.admin_deadlines where status = 'open' and due_date <= v_to
    union all
    select jsonb_build_object('source', 'contract', 'id', c.id, 'title', 'Fin de contrat ' || upper(c.kind) || ', ' || e.full_name, 'category', 'contract', 'due', c.end_date)
      from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and c.end_date between current_date - 7 and v_to
    union all
    select jsonb_build_object('source', 'trial', 'id', c.id, 'title', 'Fin de période d’essai, ' || e.full_name, 'category', 'contract', 'due', c.trial_end)
      from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and c.trial_end between current_date - 7 and v_to
    union all
    select jsonb_build_object('source', 'equipment', 'id', id, 'title', 'Entretien, ' || name, 'category', case when kind = 'vehicle' then 'vehicle' else 'other' end, 'due', next_maintenance)
      from public.equipment where is_active and next_maintenance <= v_to
    union all
    select jsonb_build_object('source', 'payslips', 'id', null, 'title', 'Salaires de ' || to_char(month, 'MM/YYYY') || ' à payer (' || count(*) || ')', 'category', 'social', 'due', (month + interval '1 month')::date + 4, 'amount', sum(net))
      from public.payslips where status <> 'paid' and month < date_trunc('month', current_date) group by month
  ) t), '[]'::jsonb);
end $function$;

CREATE OR REPLACE FUNCTION public.myra_sync_offline_payment(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    concat_ws(', ', nullif(left(trim(coalesce(p->>'notes', '')), 500), ''),
      'Encaissement hors connexion du ' || to_char(v_when at time zone 'Africa/Brazzaville', 'DD/MM/YYYY à HH24:MI')));
  v_dated := private.myra_offline_date_payment(nullif(v_pay->>'payment_id', '')::uuid, v_when);
  return v_pay || jsonb_build_object('sale_number', v_sale.sale_number, 'requested', v_requested, 'recorded', v_amount,
    'capped', v_amount < v_requested, 'payment_dated', v_dated);
end $function$;

CREATE OR REPLACE FUNCTION public.place_public_order(p_name text, p_phone text, p_whatsapp text, p_address text, p_zone text, p_delivery_date date, p_notes text, p_items jsonb, p_promo_code text DEFAULT NULL::text, p_payment_method text DEFAULT NULL::text, p_payment_reference text DEFAULT NULL::text, p_payer_phone text DEFAULT NULL::text, p_subscription text DEFAULT NULL::text, p_cart_token uuid DEFAULT NULL::uuid, p_fulfillment text DEFAULT 'delivery'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_wa text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
  v_name text := left(trim(coalesce(p_name, '')), 120);
  v_customer uuid; v_order uuid; v_number text; v_sub numeric(14,2) := 0; v_item jsonb; v_prod record; v_qty numeric; v_lines int := 0;
  v_shop public.shop_settings%rowtype; v_promo record; v_disc numeric(14,2) := 0;
  v_q record; v_fee numeric(14,2) := 0; v_zone_name text := nullif(left(trim(coalesce(p_zone, '')), 80), ''); v_fee_todo boolean := false;
  v_mode text := coalesce(nullif(p_fulfillment, ''), 'delivery'); v_addr text := left(trim(coalesce(p_address, '')), 300);
  v_pay text := coalesce(nullif(p_payment_method, ''), 'cash_on_delivery'); v_ref text := nullif(left(regexp_replace(coalesce(p_payment_reference, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
  v_payer text := nullif(regexp_replace(coalesce(p_payer_phone, ''), '\D', '', 'g'), ''); v_status text := 'unpaid'; v_online boolean := false; v_items_json jsonb := '[]'; v_sub_id uuid;
begin
  select * into v_shop from public.shop_settings limit 1;
  if found and not v_shop.is_open then raise exception 'La boutique est momentanément fermée. Contactez-nous sur WhatsApp.'; end if;
  if v_mode not in ('delivery','pickup') then raise exception 'Choisissez la livraison ou le retrait.'; end if;
  if v_mode = 'pickup' and not coalesce(v_shop.pickup_enabled, true) then raise exception 'Le retrait sur place n''est pas disponible : choisissez la livraison.'; end if;
  if length(v_name) < 2 then raise exception 'Indiquez votre nom.'; end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then raise exception 'Numéro de téléphone invalide.'; end if;
  if v_wa is not null and (length(v_wa) < 8 or length(v_wa) > 15) then raise exception 'Numéro WhatsApp invalide.'; end if;
  if v_mode = 'delivery' and length(v_addr) < 3 then raise exception 'Indiquez votre adresse de livraison.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Votre panier est vide.'; end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Trop d''articles dans une seule commande.'; end if;
  if p_delivery_date is not null and (p_delivery_date < current_date or p_delivery_date > current_date + 60) then raise exception 'Date de livraison invalide.'; end if;
  if p_subscription is not null and p_subscription not in ('weekly','biweekly','monthly') then raise exception 'Fréquence d''abonnement invalide.'; end if;
  if v_pay not in ('cash_on_delivery','mtn_momo','airtel_money','card') then raise exception 'Mode de paiement invalide.'; end if;
  if v_pay = 'cash_on_delivery' and not coalesce(v_shop.accept_cash_on_delivery, true) then raise exception 'Le paiement à la livraison n''est pas disponible : payez par Mobile Money.'; end if;
  if v_ref = 'SASPAY' then
    -- V54 : paiement en ligne SasPay, confirmé plus tard par la fonction serveur (jamais par le navigateur)
    if not (coalesce(v_shop.saspay_enabled, false) and v_pay = any(coalesce(v_shop.saspay_methods, '{}'::text[]))) then raise exception 'Le paiement en ligne n''est pas disponible pour ce moyen de paiement.'; end if;
    v_online := true; v_ref := null; v_payer := null;
  elsif v_pay not in ('cash_on_delivery','card') then
    if v_ref is null or length(v_ref) < 4 then raise exception 'Indiquez la référence (ID de transaction) reçue par SMS après le paiement.'; end if;
    if v_payer is not null and (length(v_payer) < 8 or length(v_payer) > 15) then raise exception 'Numéro Mobile Money invalide.'; end if;
    if exists (select 1 from public.customer_orders o where o.payment_reference = v_ref and o.payment_method = v_pay and o.payment_status <> 'refused') then raise exception 'Cette référence de paiement a déjà été utilisée.'; end if;
    v_status := 'to_verify';
  end if;
  -- Frais de livraison : calculés ici selon le quartier
  if v_mode = 'pickup' then
    v_zone_name := 'Retrait sur place'; v_fee := 0;
    if length(v_addr) < 3 then v_addr := null; end if;
  elsif exists (select 1 from public.delivery_zones where is_active) then
    select * into v_q from private.myra_delivery_quote(v_zone_name);
    if v_q.zone_id is not null then
      v_zone_name := v_q.area || case when v_q.area <> v_q.zone_name then ', ' || v_q.zone_name else '' end; v_fee := v_q.fee;
    elsif private.myra_norm(v_zone_name) like 'autre%' and length(private.myra_norm(v_zone_name)) > 7 then
      v_fee := 0; v_fee_todo := true;  -- quartier hors liste : frais confirmés par téléphone
    else
      raise exception 'Choisissez votre quartier de livraison.';
    end if;
  end if;
  if (select count(*) from public.customer_orders o where o.source = 'web' and o.created_at > now() - interval '1 hour'
        and regexp_replace(coalesce((select c.phone from public.customers c where c.id = o.customer_id), ''), '\D', '', 'g') = v_phone) >= 3 then
    raise exception 'Vous avez déjà passé plusieurs commandes récemment. Nous vous contactons très vite.';
  end if;
  if (select count(*) from public.customer_orders o where o.source = 'web' and o.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Trop de commandes en ce moment, réessayez dans quelques minutes ou écrivez-nous sur WhatsApp.';
  end if;

  select c.id into v_customer from public.customers c where regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = v_phone order by c.created_at limit 1;
  if v_customer is null then
    insert into public.customers (full_name, phone, address, notes)
    values (v_name, p_phone, v_addr, 'Client créé depuis la boutique en ligne' || case when v_wa is not null and v_wa <> v_phone then ', WhatsApp : ' || p_whatsapp else '' end)
    returning id into v_customer;
  end if;

  v_number := 'WEB-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.customer_orders (order_number, customer_id, order_date, requested_delivery_at, delivery_address, delivery_zone, delivery_fee, subtotal, discount, total, status, notes, source, customer_whatsapp,
                                      payment_method, payment_reference, payer_phone, payment_status, fulfillment)
  values (v_number, v_customer, now(), p_delivery_date::timestamptz, v_addr, v_zone_name, 0, 0, 0, 0, 'draft',
          concat_ws(E'\n', 'Commande passée sur la boutique en ligne par ' || v_name,
                    case when v_mode = 'pickup' then 'Le client vient récupérer sa commande' end,
                    case when v_fee_todo then 'Quartier hors zones : frais de livraison à confirmer avec le client' end,
                    nullif(left(trim(coalesce(p_notes, '')), 500), '')), 'web', coalesce(v_wa, v_phone),
          v_pay, v_ref, v_payer, v_status, v_mode)
  returning id into v_order;

  for v_item in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item->'quantity') is distinct from 'number' then raise exception 'Quantité invalide.'; end if;
    v_qty := round(coalesce((v_item->>'quantity')::numeric, 0));
    if v_qty < 1 or v_qty > 500 then raise exception 'Quantité invalide.'; end if;
    if coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Un produit de votre panier n''est plus disponible. Actualisez la page.'; end if;
    select p.id, p.name, p.unit, p.sale_price into v_prod from public.products p where p.id = (v_item->>'product_id')::uuid and p.is_active and p.sale_price > 0;
    if not found then raise exception 'Un produit de votre panier n''est plus disponible. Actualisez la page.'; end if;
    insert into public.customer_order_items (order_id, product_id, product_name, unit, quantity, unit_price, line_total)
    values (v_order, v_prod.id, v_prod.name, v_prod.unit, v_qty, v_prod.sale_price, round(v_prod.sale_price * v_qty, 2));
    v_sub := v_sub + round(v_prod.sale_price * v_qty, 2); v_lines := v_lines + 1;
    v_items_json := v_items_json || jsonb_build_array(jsonb_build_object('product_id', v_prod.id, 'quantity', v_qty));
  end loop;
  if v_shop.min_order > 0 and v_sub < v_shop.min_order then raise exception 'Le minimum de commande est de % FCFA.', v_shop.min_order; end if;
  if v_shop.free_delivery_from is not null and v_sub >= v_shop.free_delivery_from then v_fee := 0; end if;

  if nullif(trim(coalesce(p_promo_code, '')), '') is not null then
    select * into v_promo from private.myra_promo_discount(p_promo_code, v_sub);
    v_disc := v_promo.discount;
    update public.promo_campaigns set uses_count = uses_count + 1, updated_at = now() where id = v_promo.promo_id;
    update public.customer_orders set notes = concat_ws(E'\n', notes, 'Code promo ' || upper(trim(p_promo_code)) || ' (' || v_promo.promo_name || ') : remise de ' || private.myra_fcfa(v_disc)) where id = v_order;
  end if;
  update public.customer_orders set subtotal = v_sub, discount = v_disc, delivery_fee = v_fee, total = v_sub - v_disc,
    notes = concat_ws(E'\n', notes,
      case when v_online then 'Paiement en ligne SasPay (' || case v_pay when 'mtn_momo' then 'MTN MoMo' when 'airtel_money' then 'Airtel Money' else 'carte' end || ') en attente : la commande passe « payée » automatiquement après vérification.' else
      case v_pay when 'mtn_momo' then 'Paiement MTN MoMo à vérifier, réf. ' || v_ref || coalesce(', payé depuis le ' || v_payer, '')
                 when 'airtel_money' then 'Paiement Airtel Money à vérifier, réf. ' || v_ref || coalesce(', payé depuis le ' || v_payer, '')
                 when 'card' then 'Paiement par carte bancaire en cours (validé automatiquement)'
                 else case when v_mode = 'pickup' then 'Paiement au retrait' else 'Paiement à la livraison' end end end,
      case when p_subscription is not null then 'Demande d''abonnement : ' || case p_subscription when 'weekly' then 'chaque semaine' when 'biweekly' then 'toutes les 2 semaines' else 'chaque mois' end end)
   where id = v_order;

  if p_subscription is not null then
    insert into public.recurring_orders (customer_id, label, frequency, next_date, items, delivery_zone, delivery_address, delivery_fee, is_active, notes)
    values (v_customer, 'Abonnement boutique, ' || v_name, p_subscription,
            coalesce(p_delivery_date, current_date) + case p_subscription when 'weekly' then 7 when 'biweekly' then 14 else 30 end,
            v_items_json, v_zone_name, v_addr, v_fee, false, 'Demande depuis la boutique en ligne (' || v_number || ') : à valider.')
    returning id into v_sub_id;
  end if;
  if p_cart_token is not null then
    update public.shop_carts set status = 'converted', converted_order_id = v_order, updated_at = now() where token = p_cart_token and status = 'open';
  end if;
  if v_status = 'to_verify' then
    perform private.myra_push('payments', 'Paiement ' || case v_pay when 'mtn_momo' then 'MTN MoMo' else 'Airtel Money' end || ' à vérifier',
      v_number || ', ' || private.myra_fcfa(v_sub - v_disc) || ', réf. ' || v_ref, './#/commandes', 'pay-' || v_order, null);
  end if;
  return jsonb_build_object('order_number', v_number, 'subtotal', v_sub, 'discount', v_disc, 'delivery_fee', v_fee, 'total', v_sub - v_disc, 'delivery_to_driver', v_fee > 0, 'online', v_online, 'lines', v_lines,
                            'payment_method', v_pay, 'payment_status', v_status, 'subscription', v_sub_id is not null,
                            'fulfillment', v_mode, 'zone', v_zone_name, 'fee_to_confirm', v_fee_todo);
end $function$;

CREATE OR REPLACE FUNCTION public.reconcile_cash_account(p_account uuid, p_actual numeric, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_bal numeric; v_diff numeric; v_id uuid := gen_random_uuid(); v_name text;
begin
  if private.current_staff_role() not in ('owner','admin','accountant') then raise exception 'Réservé au propriétaire, aux administrateurs et à la comptabilité.'; end if;
  if p_actual is null or abs(p_actual) > 1000000000 then raise exception 'Solde réel invalide.'; end if;
  select current_balance, name into v_bal, v_name from public.cash_accounts where id = p_account for update;
  if not found then raise exception 'Compte introuvable.'; end if;
  v_diff := round(p_actual - v_bal, 2);
  if v_diff > 0 then perform private.myra_cash_post_in('adjustment', v_id, p_account, v_diff, now(), 'Rapprochement : écart positif' || coalesce(', ' || nullif(trim(p_note), ''), ''), auth.uid());
  elsif v_diff < 0 then perform private.myra_cash_post_out('adjustment', v_id, p_account, -v_diff, now(), 'Rapprochement : écart négatif' || coalesce(', ' || nullif(trim(p_note), ''), ''), auth.uid()); end if;
  insert into public.cash_reconciliations (cash_account_id, expected_balance, actual_balance, difference, notes, created_by)
  values (p_account, v_bal, p_actual, v_diff, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid());
  return jsonb_build_object('account', v_name, 'expected', v_bal, 'actual', p_actual, 'difference', v_diff);
end $function$;

CREATE OR REPLACE FUNCTION public.request_leave(p_employee uuid, p_kind text, p_start date, p_end date, p_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_role text := private.current_staff_role(); v_id uuid; v_days numeric; v_name text;
begin
  if v_role is null then raise exception 'Accès refusé.'; end if;
  if v_role not in ('owner','admin','manager') and not exists (select 1 from public.employees where id = p_employee and profile_id = auth.uid()) then
    raise exception 'Vous ne pouvez demander un congé que pour vous-même.';
  end if;
  if p_end < p_start or p_end > p_start + 120 then raise exception 'Dates invalides.'; end if;
  select count(*) into v_days from generate_series(p_start, p_end, interval '1 day') d where extract(isodow from d) <> 7;
  insert into public.leave_requests (employee_id, kind, start_date, end_date, days, reason) values (p_employee, p_kind, p_start, p_end, v_days, nullif(trim(coalesce(p_reason, '')), ''))
  returning id into v_id;
  select full_name into v_name from public.employees where id = p_employee;
  perform private.myra_push('team', 'Demande de congé', coalesce(v_name, '') || ', ' || 'du ' || to_char(p_start, 'DD/MM') || ' au ' || to_char(p_end, 'DD/MM') || ' (' || v_days || ' j)', './#/leaves', 'leave-' || v_id, auth.uid());
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION public.saspay_apply(p_id text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.saspay_payments%rowtype; o public.customer_orders%rowtype;
  v_service boolean := coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role';
  v_status text := upper(coalesce(nullif(p->>'status', ''), 'PENDING'));
  v_tx uuid := case when coalesce(p->>'transaction_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p->>'transaction_id')::uuid end;
  v_method text; v_label text; v_ref text; v_req numeric; v_cur text; v_review text; v_dup boolean; v_link text;
begin
  if not v_service then raise exception 'Accès refusé.'; end if;
  if v_status not in ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED') then raise exception 'Statut invalide.'; end if;
  select * into r from public.saspay_payments where id = p_id for update;
  if not found then raise exception 'Paiement introuvable.'; end if;
  if r.status in ('SUCCESS','REVIEW') then return jsonb_build_object('status', r.status, 'already', true); end if;
  v_dup := v_tx is not null and exists (select 1 from public.saspay_payments x where x.transaction_id = v_tx and x.id <> p_id);

  v_method := case when p->>'method' in ('mtn_momo','airtel_money','card') then p->>'method' else r.method_requested end;
  v_label := case v_method when 'mtn_momo' then 'MTN MoMo' when 'airtel_money' then 'Airtel Money' else 'carte' end;
  v_req := nullif(p->>'requested_amount', '')::numeric; v_cur := upper(nullif(p->>'currency', ''));
  update public.saspay_payments set
      transaction_id = case when v_dup then transaction_id else coalesce(v_tx, transaction_id) end,
      transaction_reference = coalesce(left(nullif(p->>'transaction_reference', ''), 80), transaction_reference),
      external_reference = coalesce(left(nullif(p->>'external_reference', ''), 120), external_reference),
      network_code = coalesce(left(nullif(p->>'network_code', ''), 40), network_code), network_name = coalesce(left(nullif(p->>'network_name', ''), 80), network_name),
      method = case when p ? 'method' then v_method else method end,
      paid_currency = coalesce(v_cur, paid_currency), requested_amount = coalesce(v_req, requested_amount),
      charged = coalesce(nullif(p->>'charged', '')::numeric, charged), net_amount = coalesce(nullif(p->>'net_amount', '')::numeric, net_amount),
      fees = coalesce(nullif(p->>'fees', '')::numeric, fees),
      status_detail = coalesce(left(nullif(p->>'detail', ''), 300), status_detail),
      raw = coalesce(raw, '{}'::jsonb) || coalesce(p->'raw', '{}'::jsonb),
      last_checked_at = now(), checks = checks + 1, updated_at = now()
   where id = p_id;

  if v_status <> 'SUCCESS' then
    update public.saspay_payments set status = v_status where id = p_id and status is distinct from v_status;
    return jsonb_build_object('status', v_status);
  end if;

  -- Paiement confirmé par SasPay : contrôles avant de valider quoi que ce soit
  v_ref := coalesce(nullif(left(p->>'transaction_reference', 80), ''), v_tx::text, r.id);
  if v_tx is null then
    v_review := 'Paiement annoncé sans identifiant de transaction : à vérifier dans SasPay.';
  elsif v_dup then
    v_review := 'Transaction déjà rattachée à un autre paiement : à vérifier dans SasPay.';
  elsif not ((v_cur = r.currency and coalesce(v_req, 0) + 0.5 >= r.amount) or coalesce((p->>'session_paid')::boolean, false)) then
    v_review := format('Montant ou devise différents de l''attendu (%s %s reçus pour %s %s) : à vérifier dans SasPay.', coalesce(v_req::text, '?'), coalesce(v_cur, '?'), r.amount, r.currency);
  end if;
  if v_review is null and r.order_id is not null then
    select * into o from public.customer_orders where id = r.order_id for update;
    if not found then v_review := 'Commande introuvable : paiement à rattacher à la main.';
    elsif o.payment_status = 'paid' then v_review := 'Commande déjà payée : ce second paiement est à rembourser ou à affecter.';
    elsif o.status in ('cancelled','converted') then v_review := 'Commande annulée ou déjà facturée : paiement à affecter à la main.';
    elsif round(o.total) > r.amount + 0.5 then v_review := 'Le montant de la commande a changé depuis le paiement : à vérifier.';
    end if;
  elsif v_review is null and r.link_id is not null then
    select status into v_link from public.payment_links where id = r.link_id for update;
    if v_link is null then v_review := 'Lien de paiement introuvable : paiement à rattacher à la main.';
    elsif v_link = 'paid' then v_review := 'Lien déjà payé : ce second paiement est à rembourser ou à affecter.';
    elsif v_link = 'cancelled' then v_review := 'Lien annulé avant le paiement : paiement à affecter à la main.';
    end if;
  end if;
  if v_review is not null then
    update public.saspay_payments set status = 'REVIEW', status_detail = v_review, paid_at = coalesce(nullif(p->>'paid_at', '')::timestamptz, now()) where id = p_id;
    perform private.myra_push('payments', 'Paiement en ligne à vérifier', left(coalesce((select order_number from public.customer_orders where id = r.order_id), (select label from public.payment_links where id = r.link_id), r.id) || ', ' || private.myra_fcfa(r.amount) || ', ' || v_review, 500), './#/saspay', 'saspay-' || r.id, null);
    return jsonb_build_object('status', 'REVIEW');
  end if;

  if r.order_id is not null then
    update public.customer_orders set payment_status = 'paid', payment_method = v_method, payment_reference = v_ref,
           payment_verified_at = now(), payment_verified_by = null, updated_at = now(),
           notes = concat_ws(E'\n', notes, 'Payé en ligne par ' || v_label || ' via SasPay (transaction ' || v_ref || ')')
     where id = r.order_id;
  elsif r.link_id is not null then
    perform public.settle_payment_link(r.link_id, v_method, v_ref);
  end if;
  update public.saspay_payments set status = 'SUCCESS', status_detail = 'Paiement confirmé par SasPay.', paid_at = coalesce(nullif(p->>'paid_at', '')::timestamptz, now()), settled_at = now() where id = p_id;
  perform private.myra_push('payments', 'Paiement en ligne reçu',
    coalesce((select order_number from public.customer_orders where id = r.order_id), (select label from public.payment_links where id = r.link_id), r.id) || ', ' || private.myra_fcfa(r.amount) || ', ' || v_label || ' (SasPay)',
    './#/saspay', 'saspay-' || r.id, null);
  return jsonb_build_object('status', 'SUCCESS');
end $function$;

CREATE OR REPLACE FUNCTION public.set_payslips_status(p_month date, p_status text, p_account uuid DEFAULT NULL::uuid, p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_m date := date_trunc('month', p_month)::date; p record; v_cat uuid; v_exp uuid; n int := 0;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') then raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur ou au comptable.'; end if;
  if p_status not in ('draft','validated','paid') then raise exception 'Statut invalide.'; end if;
  select id into v_cat from public.expense_categories where name ilike 'salaire%' order by sort_order limit 1;
  for p in select ps.*, e.full_name from public.payslips ps join public.employees e on e.id = ps.employee_id
            where ps.month = v_m and (p_ids is null or ps.id = any(p_ids)) and ps.status <> 'paid' loop
    if p_status = 'paid' then
      if p.net > 0 then
        insert into public.expenses (expense_number, category_id, expense_date, description, amount, payment_method, cash_account_id, payee, notes, created_by)
        values ('SAL-' || to_char(v_m, 'YYYYMM') || '-' || upper(substr(replace(p.id::text, '-', ''), 1, 6)), v_cat, current_date, 'Salaire ' || to_char(v_m, 'MM/YYYY') || ', ' || p.full_name,
                p.net, case when (select account_type from public.cash_accounts where id = p_account) = 'mobile_money' then 'mtn_momo' when (select account_type from public.cash_accounts where id = p_account) = 'bank' then 'bank_transfer' else 'cash' end,
                p_account, p.full_name, 'Bulletin de paie', auth.uid())
        returning id into v_exp;
      end if;
      update public.payslips set status = 'paid', paid_at = now(), expense_id = v_exp, updated_at = now() where id = p.id;
    else
      update public.payslips set status = p_status, updated_at = now() where id = p.id;
    end if;
    n := n + 1; v_exp := null;
  end loop;
  return n;
end $function$;

CREATE OR REPLACE FUNCTION public.settle_payment_link(p_link uuid, p_method text, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.payment_links%rowtype; s public.sales%rowtype; v_role text := private.current_staff_role();
  v_service boolean := coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role'; v_acc uuid; v_pay uuid; v_amt numeric;
begin
  if not v_service and coalesce(v_role, '') not in ('owner','admin','manager','accountant','sales') then raise exception 'Accès refusé.'; end if;
  if p_method not in ('cash','mtn_momo','airtel_money','card','bank_transfer') then raise exception 'Mode de paiement invalide.'; end if;
  select * into l from public.payment_links where id = p_link for update; if not found then raise exception 'Lien introuvable.'; end if;
  if l.status = 'paid' then return jsonb_build_object('status', 'paid', 'already', true); end if;
  if l.status = 'cancelled' then raise exception 'Lien annulé.'; end if;
  v_acc := private.myra_cash_account_for(null, p_method);
  if l.sale_id is not null then
    select * into s from public.sales where id = l.sale_id for update;
    v_amt := least(l.amount, s.total - s.amount_paid);
    if v_amt > 0 and s.status in ('confirmed','partially_paid') then
      insert into public.payments (sale_id, payment_date, amount, payment_method, direction, reference, notes, received_by, idempotency_key)
      values (s.id, now(), v_amt, p_method, 'incoming', coalesce(p_reference, l.reference), 'Lien de paiement « ' || l.label || ' »', case when exists (select 1 from public.profiles where id = auth.uid()) then auth.uid() end, gen_random_uuid())
      returning id into v_pay;
      perform private.myra_cash_post_in('payment', v_pay, v_acc, v_amt, now(), 'Encaissement de la vente ' || s.sale_number || ' (lien de paiement)', auth.uid());
      update public.sales set amount_paid = amount_paid + v_amt, status = case when amount_paid + v_amt >= total then 'paid' else 'partially_paid' end, updated_at = now() where id = s.id;
    end if;
  elsif l.order_id is not null then
    update public.customer_orders set payment_status = 'paid', payment_method = case when p_method in ('mtn_momo','airtel_money','card') then p_method else payment_method end,
           payment_reference = coalesce(p_reference, l.reference, payment_reference), payment_verified_at = now(), payment_verified_by = case when exists (select 1 from public.profiles where id = auth.uid()) then auth.uid() end,
           notes = concat_ws(E'\n', notes, 'Payé par lien de paiement (' || p_method || coalesce(', réf. ' || coalesce(p_reference, l.reference), '') || ')'), updated_at = now()
     where id = l.order_id;
  else
    perform private.myra_cash_post_in('payment_link', l.id, v_acc, l.amount, now(), 'Lien de paiement : ' || l.label, auth.uid());
  end if;
  update public.payment_links set status = 'paid', method = p_method, reference = coalesce(p_reference, reference), paid_at = now() where id = l.id;
  perform private.myra_push('payments', 'Paiement reçu', l.label || ', ' || private.myra_fcfa(l.amount), './#/payment_links', 'link-' || l.id, auth.uid());
  return jsonb_build_object('status', 'paid');
end $function$;

CREATE OR REPLACE FUNCTION public.submit_payment_link_reference(p_token text, p_method text, p_reference text, p_payer text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare l public.payment_links%rowtype; v_ref text := nullif(left(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
begin
  select * into l from public.payment_links where token = p_token for update; if not found then raise exception 'Lien de paiement introuvable.'; end if;
  if l.status = 'paid' then return jsonb_build_object('status', 'paid'); end if;
  if l.status = 'cancelled' or l.expires_at < now() then raise exception 'Ce lien de paiement n’est plus valable : contactez-nous.'; end if;
  if p_method not in ('mtn_momo','airtel_money') then raise exception 'Mode de paiement invalide.'; end if;
  if v_ref is null or length(v_ref) < 4 then raise exception 'Indiquez la référence (ID de transaction) reçue par SMS.'; end if;
  if exists (select 1 from public.payment_links where reference = v_ref and id <> l.id and status in ('to_verify','paid')) then raise exception 'Cette référence a déjà été utilisée.'; end if;
  update public.payment_links set status = 'to_verify', method = p_method, reference = v_ref, payer = nullif(regexp_replace(coalesce(p_payer, ''), '\D', '', 'g'), '') where id = l.id;
  perform private.myra_push('payments', 'Paiement par lien à vérifier', l.label || ', ' || private.myra_fcfa(l.amount) || ', réf. ' || v_ref, './#/payment_links', 'link-' || l.id, null);
  return jsonb_build_object('status', 'to_verify');
end $function$;

CREATE OR REPLACE FUNCTION public.submit_product_review(p_product_id uuid, p_name text, p_phone text, p_details jsonb, p_comment text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); v_name text := left(trim(coalesce(p_name, '')), 80);
  v_prod record; v_cust uuid; v_verified boolean := false; v_id uuid;
  v_p smallint := private.myra_rating(p_details, 'product'); v_s smallint := private.myra_rating(p_details, 'shop');
  v_v smallint := private.myra_rating(p_details, 'service'); v_d smallint := private.myra_rating(p_details, 'delivery'); v_a smallint := private.myra_rating(p_details, 'after_sales'); v_r integer;
begin
  select id, name into v_prod from public.products where id = p_product_id and is_active;
  if not found then raise exception 'Produit introuvable.'; end if;
  if length(v_name) < 2 then raise exception 'Indiquez votre prénom.'; end if;
  if length(v_phone) < 8 or length(v_phone) > 15 then raise exception 'Numéro de téléphone invalide.'; end if;
  if v_p is null then raise exception 'Notez au moins le produit.'; end if;
  select round(avg(x)) into v_r from unnest(array[v_p, v_s, v_v, v_d, v_a]) x;
  if exists (select 1 from public.product_reviews where product_id = p_product_id and right(phone_digits, 8) = right(v_phone, 8) and created_at > now() - interval '30 days') then
    raise exception 'Vous avez déjà donné votre avis sur ce produit ce mois-ci. Merci !';
  end if;
  if (select count(*) from public.product_reviews where created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Trop d''avis en ce moment, réessayez un peu plus tard.';
  end if;
  select c.id into v_cust from public.customers c where right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(v_phone, 8) order by c.created_at limit 1;
  if v_cust is not null then
    v_verified := exists (select 1 from public.customer_order_items i join public.customer_orders o on o.id = i.order_id where o.customer_id = v_cust and i.product_id = p_product_id and o.status <> 'cancelled')
               or exists (select 1 from public.sale_items si join public.sales s on s.id = si.sale_id where s.customer_id = v_cust and si.product_id = p_product_id and s.status in ('confirmed','partially_paid','paid'));
  end if;
  insert into public.product_reviews (product_id, customer_id, author_name, phone_digits, verified, rating, rating_product, rating_shop, rating_service, rating_delivery, rating_after_sales, comment)
  values (p_product_id, v_cust, v_name, v_phone, v_verified, v_r, v_p, v_s, v_v, v_d, v_a, nullif(left(trim(coalesce(p_comment, '')), 1000), ''))
  returning id into v_id;
  perform private.myra_push('reviews', 'Avis boutique : ' || v_r || '/5', v_name || ', ' || v_prod.name || coalesce(' : « ' || left(nullif(trim(p_comment), ''), 140) || ' »', ''), './#/reviews', 'preview-' || v_id, null);
  return jsonb_build_object('id', v_id, 'verified', v_verified, 'rating', v_r);
end $function$;

CREATE OR REPLACE FUNCTION public.update_delivery(p_order uuid, p_action text, p_cash numeric DEFAULT NULL::numeric, p_proof text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    perform private.myra_push('orders', 'Commande livrée', o.order_number || case when coalesce(p_cash, 0) > 0 then ', encaissé ' || private.myra_fcfa(p_cash) else '' end, './#/deliveries', 'dlv-' || p_order, auth.uid());
  elsif p_action = 'failed' then
    update public.customer_orders set status = 'ready', delivery_note = concat_ws(E'\n', delivery_note, 'Échec ' || to_char(now() at time zone 'Africa/Brazzaville', 'DD/MM HH24:MI') || ' : ' || coalesce(nullif(trim(p_note), ''), 'client absent')), updated_at = now() where id = p_order;
    perform private.myra_push('orders', 'Livraison non effectuée', o.order_number || ', ' || coalesce(nullif(trim(p_note), ''), 'client absent'), './#/deliveries', 'dlv-' || p_order, auth.uid());
  else raise exception 'Action inconnue.'; end if;
  return (select jsonb_build_object('status', status, 'delivered_at', delivered_at) from public.customer_orders where id = p_order);
end $function$;

CREATE OR REPLACE FUNCTION public.verify_order_payment(p_order uuid, p_ok boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_staff_role() not in ('owner','admin','manager','accountant','sales') then raise exception 'Accès refusé.'; end if;
  update public.customer_orders set payment_status = case when p_ok then 'paid' else 'refused' end, payment_verified_by = auth.uid(), payment_verified_at = now(), updated_at = now(),
     notes = concat_ws(E'\n', notes, case when p_ok then 'Paiement vérifié' else 'Paiement introuvable (à régler à la livraison)' end)
   where id = p_order and payment_method in ('mtn_momo','airtel_money');
  if not found then raise exception 'Commande introuvable ou sans paiement Mobile Money.'; end if;
end $function$;
commit;
