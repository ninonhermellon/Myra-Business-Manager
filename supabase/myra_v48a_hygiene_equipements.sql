-- LSM Business Manager V48 (A) — Hygiène & sécurité alimentaire, équipements (frigos, congélateurs, motos…), pertes.
-- Ré-exécutable sans risque.

-- =====================================================================
-- 1. Fiche produit : composition, allergènes, conservation
-- =====================================================================
alter table public.products add column if not exists ingredients text;
alter table public.products add column if not exists allergens text;            -- liste séparée par des virgules (ex. « arachides, poisson »)
alter table public.products add column if not exists storage_instructions text;
alter table public.products add column if not exists shelf_life_days integer check (shelf_life_days is null or shelf_life_days between 1 and 3650);

-- =====================================================================
-- 2. Équipements (frigos, congélateurs, motos de livraison, matériel de cuisine)
-- =====================================================================
create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  kind text not null default 'other' check (kind in ('fridge','freezer','vehicle','kitchen','other')),
  identifier text,                                     -- plaque, n° de série
  location text,
  check_temperature boolean not null default false,
  temp_min numeric(5,1), temp_max numeric(5,1),
  purchase_date date, purchase_cost numeric(14,2) check (purchase_cost is null or purchase_cost >= 0),
  maintenance_every_days integer check (maintenance_every_days is null or maintenance_every_days between 1 and 3650),
  next_maintenance date,
  odometer numeric(12,1),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);
create table if not exists public.equipment_events (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  kind text not null check (kind in ('maintenance','repair','breakdown','fuel','inspection','other')),
  event_date date not null default current_date,
  cost numeric(14,2) not null default 0 check (cost >= 0),
  odometer numeric(12,1),
  description text,
  create_expense boolean not null default true,
  expense_id uuid references public.expenses(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists equipment_events_equipment_idx on public.equipment_events (equipment_id, event_date desc);
create index if not exists equipment_events_expense_idx on public.equipment_events (expense_id);
create index if not exists equipment_events_created_by_idx on public.equipment_events (created_by);

-- Coût enregistré → dépense automatique (donc sortie de caisse) ; entretien → prochaine échéance ; panne → alerte
create or replace function private.myra_equipment_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.equipment%rowtype; v_cat uuid; v_exp uuid;
begin
  select * into e from public.equipment where id = new.equipment_id;
  if new.cost > 0 and new.create_expense and new.expense_id is null then
    select id into v_cat from public.expense_categories
     where name ilike case when e.kind = 'vehicle' then 'transport%' else 'matériel%' end order by sort_order limit 1;
    insert into public.expenses (expense_number, category_id, expense_date, description, amount, payment_method, payee, notes, created_by)
    values ('EQP-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)), v_cat, new.event_date,
            left(e.name || ' · ' || case new.kind when 'fuel' then 'carburant' when 'maintenance' then 'entretien' when 'repair' then 'réparation'
              when 'breakdown' then 'panne' when 'inspection' then 'contrôle' else 'frais' end || coalesce(' · ' || new.description, ''), 200),
            new.cost, 'cash', null, 'Saisi depuis Équipements', new.created_by)
    returning id into v_exp;
    update public.equipment_events set expense_id = v_exp where id = new.id;
  end if;
  if new.odometer is not null then update public.equipment set odometer = greatest(coalesce(odometer, 0), new.odometer) where id = e.id; end if;
  if new.kind in ('maintenance','inspection') and e.maintenance_every_days is not null then
    update public.equipment set next_maintenance = new.event_date + e.maintenance_every_days where id = e.id;
  end if;
  if new.kind = 'breakdown' then
    perform private.myra_push('stock', '🛠️ Panne : ' || e.name, coalesce(new.description, 'Panne signalée'), './#/equipment', 'eqp-' || e.id, new.created_by);
  end if;
  return null;
exception when others then raise warning 'Équipement : %', sqlerrm; return null;
end $$;
drop trigger if exists trg_myra_equipment_event on public.equipment_events;
create trigger trg_myra_equipment_event after insert on public.equipment_events for each row execute function private.myra_equipment_event();

-- =====================================================================
-- 3. Relevés de températures
-- =====================================================================
create table if not exists public.temperature_logs (
  id uuid primary key default gen_random_uuid(),
  equipment_id uuid not null references public.equipment(id) on delete cascade,
  reading numeric(5,1) not null check (reading between -60 and 120),
  taken_at timestamptz not null default now(),
  is_ok boolean,
  corrective_action text,
  taken_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists temperature_logs_equipment_idx on public.temperature_logs (equipment_id, taken_at desc);
create index if not exists temperature_logs_taken_by_idx on public.temperature_logs (taken_by);

create or replace function private.myra_temperature_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.equipment%rowtype;
begin
  select * into e from public.equipment where id = new.equipment_id;
  new.is_ok := (e.temp_min is null or new.reading >= e.temp_min) and (e.temp_max is null or new.reading <= e.temp_max);
  if not new.is_ok and tg_op = 'INSERT' then
    perform private.myra_push('stock', '🌡️ Température anormale : ' || e.name,
      replace(new.reading::text, '.', ',') || ' °C (attendu ' || coalesce(replace(e.temp_min::text, '.', ','), '…') || ' à ' || coalesce(replace(e.temp_max::text, '.', ','), '…') || ' °C)',
      './#/hygiene', 'temp-' || e.id, new.taken_by);
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_temperature_check on public.temperature_logs;
create trigger trg_myra_temperature_check before insert or update of reading on public.temperature_logs for each row execute function private.myra_temperature_check();

-- =====================================================================
-- 4. Plan de nettoyage
-- =====================================================================
create table if not exists public.cleaning_tasks (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  zone text,
  frequency text not null default 'daily' check (frequency in ('daily','weekly','monthly')),
  instructions text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.cleaning_logs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.cleaning_tasks(id) on delete cascade,
  done_on date not null default current_date,
  done_at timestamptz not null default now(),
  note text,
  done_by uuid default auth.uid() references auth.users(id) on delete set null,
  unique (task_id, done_on)
);
create index if not exists cleaning_logs_done_by_idx on public.cleaning_logs (done_by);
insert into public.cleaning_tasks (name, zone, frequency, instructions, sort_order)
select * from (values
  ('Plans de travail et ustensiles', 'Cuisine', 'daily', 'Laver, rincer, désinfecter après chaque production.', 1),
  ('Sols de la cuisine', 'Cuisine', 'daily', 'Balayer puis laver au détergent désinfectant.', 2),
  ('Poubelles', 'Cuisine', 'daily', 'Vider, laver les bacs, changer les sacs.', 3),
  ('Lavabos et savon pour les mains', 'Cuisine', 'daily', 'Vérifier savon, essuie-mains, propreté.', 4),
  ('Intérieur des réfrigérateurs', 'Stockage', 'weekly', 'Vider, jeter les produits périmés, nettoyer et désinfecter.', 5),
  ('Étagères et stock sec', 'Stockage', 'weekly', 'Dépoussiérer, contrôler les dates, ranger (premier entré, premier sorti).', 6),
  ('Fours, réchauds et hottes', 'Cuisine', 'weekly', 'Dégraisser.', 7),
  ('Dégivrage des congélateurs', 'Stockage', 'monthly', 'Transférer les produits au froid, dégivrer, nettoyer.', 8),
  ('Caissons de livraison des motos', 'Livraison', 'weekly', 'Laver et désinfecter les caissons isothermes.', 9)
) v(name, zone, frequency, instructions, sort_order)
where not exists (select 1 from public.cleaning_tasks);

-- =====================================================================
-- 5. Rappel de lot
-- =====================================================================
create table if not exists public.lot_recalls (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null references public.product_lots(id) on delete cascade,
  reason text not null,
  status text not null default 'open' check (status in ('open','closed')),
  notes text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists lot_recalls_lot_idx on public.lot_recalls (lot_id);
create index if not exists lot_recalls_created_by_idx on public.lot_recalls (created_by);
create table if not exists public.lot_recall_contacts (
  id uuid primary key default gen_random_uuid(),
  recall_id uuid not null references public.lot_recalls(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  contacted_at timestamptz not null default now(),
  contacted_by uuid default auth.uid() references auth.users(id) on delete set null,
  unique (recall_id, customer_id)
);
create index if not exists lot_recall_contacts_customer_idx on public.lot_recall_contacts (customer_id);
create index if not exists lot_recall_contacts_by_idx on public.lot_recall_contacts (contacted_by);

-- Clients ayant probablement reçu un lot : achats du produit entre la fabrication du lot et la fabrication du lot suivant
-- (ou sa date limite), par vente ou par commande livrée.
create or replace function public.get_lot_customers(p_lot uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.product_lots%rowtype; v_end date;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','stock_manager','sales') then raise exception 'Accès refusé.'; end if;
  select * into l from public.product_lots where id = p_lot; if not found then raise exception 'Lot introuvable.'; end if;
  select min(production_date) - 1 into v_end from public.product_lots where product_id = l.product_id and production_date > l.production_date;
  v_end := coalesce(v_end, l.expiry_date, l.production_date + 120);
  return jsonb_build_object('lot', to_jsonb(l), 'product', (select name from public.products where id = l.product_id), 'from', l.production_date, 'to', v_end,
    'customers', coalesce((select jsonb_agg(x order by x->>'last' desc) from (
      select jsonb_build_object('id', c.id, 'name', c.full_name, 'phone', c.phone, 'quantity', sum(t.q), 'last', max(t.d),
             'contacted', exists (select 1 from public.lot_recall_contacts rc join public.lot_recalls r on r.id = rc.recall_id where r.lot_id = l.id and rc.customer_id = c.id)) x
        from (select s.customer_id cid, si.quantity q, s.sale_date::date d from public.sale_items si join public.sales s on s.id = si.sale_id
               where si.product_id = l.product_id and s.status in ('confirmed','partially_paid','paid') and s.sale_date::date between l.production_date and v_end
              union all
              select o.customer_id, i.quantity, coalesce(o.delivered_at, o.order_date)::date from public.customer_order_items i join public.customer_orders o on o.id = i.order_id
               where i.product_id = l.product_id and o.status in ('out_for_delivery','delivered') and o.converted_sale_id is null
                 and coalesce(o.delivered_at, o.order_date)::date between l.production_date and v_end) t
        join public.customers c on c.id = t.cid group by c.id) s), '[]'::jsonb));
end $$;
revoke all on function public.get_lot_customers(uuid) from public, anon;
grant execute on function public.get_lot_customers(uuid) to authenticated;

-- =====================================================================
-- 6. Pertes et gaspillage (périmé, cassé, abîmé, dégustation, vol…)
-- =====================================================================
alter table public.product_movements add column if not exists loss_reason text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'product_movements_loss_reason_check') then
    alter table public.product_movements add constraint product_movements_loss_reason_check
      check (loss_reason is null or loss_reason in ('expired','damaged','spoiled','tasting','theft','recall','other'));
  end if;
end $$;
create index if not exists product_movements_loss_idx on public.product_movements (created_at) where loss_reason is not null;

create or replace function public.declare_loss(p_product uuid, p_quantity numeric, p_reason text, p_lot uuid default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role text := private.current_staff_role(); p public.products%rowtype; v_cost numeric; v_id uuid;
begin
  if coalesce(v_role, '') not in ('owner','admin','manager','stock_manager','employee') then raise exception 'Accès refusé.'; end if;
  if p_reason not in ('expired','damaged','spoiled','tasting','theft','recall','other') then raise exception 'Motif de perte invalide.'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'Quantité invalide.'; end if;
  select * into p from public.products where id = p_product for update; if not found then raise exception 'Produit introuvable.'; end if;
  if p.stock_quantity < p_quantity then raise exception 'Stock insuffisant : % disponible(s).', p.stock_quantity; end if;
  v_cost := coalesce(private.myra_unit_cost(p.id), p.cost_price, 0);
  update public.products set stock_quantity = stock_quantity - p_quantity, updated_at = now() where id = p.id;
  if p_lot is not null then update public.product_lots set quantity_remaining = greatest(0, quantity_remaining - p_quantity) where id = p_lot and product_id = p.id; end if;
  insert into public.product_movements (product_id, movement_type, quantity, unit_cost, reference_type, reference_id, notes, created_by, loss_reason)
  values (p.id, 'adjustment_out', p_quantity, greatest(0, v_cost), 'loss', p_lot, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid(), p_reason)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'value', round(p_quantity * greatest(0, v_cost)), 'stock', p.stock_quantity - p_quantity);
end $$;
revoke all on function public.declare_loss(uuid, numeric, text, uuid, text) from public, anon;
grant execute on function public.declare_loss(uuid, numeric, text, uuid, text) to authenticated;

-- =====================================================================
-- 7. Rappels quotidiens (relevés de températures, nettoyage)
-- =====================================================================
create or replace function private.myra_hygiene_reminders(p_moment text default 'morning') returns void
language plpgsql security definer set search_path = '' as $$
declare v_missing int; v_todo int;
begin
  select count(*) into v_missing from public.equipment e where e.is_active and e.check_temperature
     and not exists (select 1 from public.temperature_logs t where t.equipment_id = e.id and (t.taken_at at time zone 'Africa/Brazzaville')::date = (now() at time zone 'Africa/Brazzaville')::date);
  if v_missing > 0 then
    perform private.myra_push('stock', '🌡️ Relevés de températures', v_missing || ' appareil(s) à contrôler aujourd’hui.', './#/hygiene', 'temp-day', null);
  end if;
  if p_moment = 'evening' then
    select count(*) into v_todo from public.cleaning_tasks c where c.is_active and c.frequency = 'daily'
       and not exists (select 1 from public.cleaning_logs l where l.task_id = c.id and l.done_on = (now() at time zone 'Africa/Brazzaville')::date);
    if v_todo > 0 then perform private.myra_push('stock', '🧽 Nettoyage du jour', v_todo || ' tâche(s) pas encore cochée(s).', './#/hygiene', 'clean-day', null); end if;
  end if;
end $$;
revoke all on function private.myra_hygiene_reminders(text) from public, anon, authenticated;

-- =====================================================================
-- 8. Droits d'accès
-- =====================================================================
do $$ begin
  perform private.myra_v29_policies('equipment', array['owner','admin','manager','stock_manager','accountant','employee','driver'], array['owner','admin','manager','stock_manager']);
  perform private.myra_v29_policies('equipment_events', array['owner','admin','manager','stock_manager','accountant','employee','driver'], array['owner','admin','manager','stock_manager','driver','employee']);
  perform private.myra_v29_policies('temperature_logs', array['owner','admin','manager','stock_manager','employee'], array['owner','admin','manager','stock_manager','employee']);
  perform private.myra_v29_policies('cleaning_tasks', array['owner','admin','manager','stock_manager','employee'], array['owner','admin','manager']);
  perform private.myra_v29_policies('cleaning_logs', array['owner','admin','manager','stock_manager','employee'], array['owner','admin','manager','stock_manager','employee']);
  perform private.myra_v29_policies('lot_recalls', array['owner','admin','manager','stock_manager','sales'], array['owner','admin','manager','stock_manager']);
  perform private.myra_v29_policies('lot_recall_contacts', array['owner','admin','manager','stock_manager','sales'], array['owner','admin','manager','stock_manager','sales']);
end $$;
revoke all on public.equipment, public.equipment_events, public.temperature_logs, public.cleaning_tasks, public.cleaning_logs, public.lot_recalls, public.lot_recall_contacts from anon;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('myra-hygiene-matin', 'myra-hygiene-soir');
    perform cron.schedule('myra-hygiene-matin', '0 9 * * *', 'select private.myra_hygiene_reminders(''morning'')');    -- 10 h à Brazzaville
    perform cron.schedule('myra-hygiene-soir', '30 16 * * *', 'select private.myra_hygiene_reminders(''evening'')');  -- 17 h 30
  end if;
end $$;
