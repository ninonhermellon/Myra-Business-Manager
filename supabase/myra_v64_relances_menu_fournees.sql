-- =====================================================================================
-- LSM Business Manager, V63 (migration myra_v64_relances_menu_fournees)
--   1. Relance des ventes à crédit : date promise, retard, notification à l'équipe,
--      message WhatsApp prêt avec lien de paiement, liens fermés quand la vente est réglée.
--   2. Menu personnalisé : préférences de menu de chaque utilisateur (ses écrans épinglés).
--   3. Précommandes par fournée : fournées planifiées, réservations (équipe et boutique),
--      places restantes, « fournée prête » qui prévient chaque client.
--
-- Migration ADDITIVE : nouvelles colonnes, tables et fonctions. Aucune donnée supprimée,
-- aucune politique RLS existante modifiée. Les seules mises à jour de données :
--   - message_settings.enabled reçoit les clés « unpaid » et « preorder_ready » (sans toucher aux autres) ;
--   - role_permissions : la page « preorders » est ajoutée aux rôles gérant, vente et gestion de stock.
-- Les ventes déjà enregistrées ne reçoivent PAS de date promise : aucune relance automatique
-- ne part pour elles (la date peut être ajoutée à la main depuis la fiche de la vente).
-- =====================================================================================

-- ---------------------------------------------------------------- 1. Relance des ventes à crédit
alter table public.sales add column if not exists payment_due_date date;
comment on column public.sales.payment_due_date is 'V63 : date à laquelle le client a promis de payer (relance ensuite).';
create index if not exists sales_open_due_idx on public.sales (payment_due_date) where status in ('confirmed','partially_paid');

alter table public.message_settings add column if not exists unpaid_default_days integer not null default 7;
alter table public.message_settings add column if not exists unpaid_repeat_days integer not null default 7;
alter table public.message_settings add column if not exists unpaid_max integer not null default 3;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'message_settings_unpaid_check') then
    alter table public.message_settings add constraint message_settings_unpaid_check
      check (unpaid_default_days between 0 and 90 and unpaid_repeat_days between 2 and 60 and unpaid_max between 1 and 10);
  end if;
end $$;
-- Nouvelles clés activées par défaut ; les réglages existants restent prioritaires (à droite de ||).
update public.message_settings set enabled = jsonb_build_object('unpaid', true, 'preorder_ready', true) || coalesce(enabled, '{}'::jsonb)
 where not (coalesce(enabled, '{}'::jsonb) ? 'unpaid') or not (coalesce(enabled, '{}'::jsonb) ? 'preorder_ready');

-- Types de messages : + relance d'impayé, + précommande prête (livraison)
alter table public.customer_messages drop constraint if exists customer_messages_kind_check;
alter table public.customer_messages add constraint customer_messages_kind_check check (kind = any (array[
  'order_confirmed','order_ready','out_for_delivery','delivered','birthday','inactive','receipt','payment_link','recall','custom','unpaid','preorder_ready']::text[]));
-- Une relance d'impayé peut être répétée pour la même vente (le nombre maximal est contrôlé par la fonction)
drop index if exists public.customer_messages_once_idx;
create unique index customer_messages_once_idx on public.customer_messages (kind, related_id)
  where related_id is not null and kind <> all (array['birthday','inactive','custom','recall','unpaid']::text[]);

-- Modèles de messages : identiques + 2 nouveaux
-- Textes par défaut alignés sur ceux affichés dans « Messages automatiques » (règle V62 : ni tiret long ni émoji)
create or replace function private.myra_msg_template(p_kind text)
 returns text language sql stable set search_path to ''
as $function$
  select coalesce(nullif(trim((select templates->>p_kind from public.message_settings limit 1)), ''), case p_kind
    when 'order_confirmed' then 'Bonjour {prenom} ! Votre commande {commande} ({total}) est confirmée. Suivez-la ici : {lien}. Les saveurs de Myra'
    when 'order_ready' then 'Bonjour {prenom}, votre commande {commande} est prête ! Vous pouvez venir la récupérer{adresse}. À très vite, Les saveurs de Myra'
    when 'out_for_delivery' then 'Bonjour {prenom}, votre commande {commande} est en route. Suivez votre livreur ici : {lien}'
    when 'delivered' then 'Merci {prenom} pour votre commande {commande} ! Votre avis compte beaucoup pour nous (1 minute) : {avis}'
    when 'inactive' then 'Bonjour {prenom}, cela fait un moment ! Nos marinades faites maison vous attendent : {boutique}. Les saveurs de Myra'
    when 'birthday' then 'Joyeux anniversaire {prenom} ! Les saveurs de Myra vous offrent -{remise} % avec le code {code}, valable {jours} jours : {boutique}'
    when 'receipt' then 'Merci {prenom} pour votre achat chez Les saveurs de Myra ! Votre reçu : {lien}'
    when 'payment_link' then 'Bonjour {prenom}, voici le lien pour régler {libelle} ({total}) en toute sécurité : {lien}'
    when 'unpaid' then 'Bonjour {prenom}, petit rappel : il reste {total} à régler pour votre achat {commande} (paiement prévu le {date}). Vous pouvez payer ici en toute sécurité : {lien}. Merci pour votre confiance, Les saveurs de Myra'
    when 'preorder_ready' then 'Bonjour {prenom}, bonne nouvelle : votre précommande {commande} est prête ! Nous vous la livrons très vite. Suivez-la ici : {lien}. Les saveurs de Myra'
    else '{texte}' end)
$function$;

-- Date promise par défaut pour toute nouvelle vente : délai du client, sinon délai des réglages (7 jours)
create or replace function private.myra_sale_due_date()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.payment_due_date is null then
    new.payment_due_date := (coalesce(new.sale_date, now()) at time zone 'Africa/Brazzaville')::date
      + greatest(0, coalesce((select c.payment_terms_days from public.customers c where c.id = new.customer_id),
                             (select s.unpaid_default_days from public.message_settings s limit 1), 7));
  end if;
  return new;
end $function$;
drop trigger if exists trg_myra_sale_due_date on public.sales;
create trigger trg_myra_sale_due_date before insert on public.sales for each row execute function private.myra_sale_due_date();

-- Liens de paiement d'une vente : un lien ouvert qui demande plus que le reste à payer est fermé
-- (vente réglée, annulée, ou paiement partiel reçu entre-temps) : le client ne peut pas payer deux fois.
-- Le lien en cours d'encaissement par settle_payment_link est ensuite marqué « payé » par cette fonction
-- avec son montant d'origine ; un paiement SasPay arrivant sur un lien fermé part « à vérifier ».
create or replace function private.myra_sale_links_sync()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
declare v_rest numeric := round(new.total - new.amount_paid); v_closed boolean := new.status not in ('confirmed','partially_paid') or round(new.total - new.amount_paid) <= 0;
begin
  update public.payment_links set status = 'cancelled'
   where sale_id = new.id and status = 'open' and (v_closed or amount > v_rest);
  -- Une relance pas encore envoyée annonce un montant devenu faux : elle est écartée (une nouvelle sera préparée si besoin)
  update public.customer_messages set status = 'skipped', error = case when v_closed then 'Vente réglée ou annulée' else 'Paiement reçu : montant à jour dans la prochaine relance' end
   where kind = 'unpaid' and related_id = new.id and status = 'pending';
  return null;
exception when others then raise warning 'Liens de paiement non mis à jour : %', sqlerrm; return null;
end $function$;
drop trigger if exists trg_myra_sale_links_sync on public.sales;
create trigger trg_myra_sale_links_sync after update of amount_paid, status on public.sales for each row
  when (old.amount_paid is distinct from new.amount_paid or old.status is distinct from new.status)
  execute function private.myra_sale_links_sync();

-- Lien de paiement du reste à payer : réutilise le lien ouvert du bon montant, sinon en crée un (10 jours)
create or replace function private.myra_sale_link(p_sale uuid)
 returns public.payment_links language plpgsql security definer set search_path to ''
as $function$
declare s public.sales%rowtype; l public.payment_links%rowtype; v_rest numeric;
begin
  select * into s from public.sales where id = p_sale;
  if not found then raise exception 'Vente introuvable.'; end if;
  v_rest := round(s.total - s.amount_paid);
  if v_rest <= 0 or s.status not in ('confirmed','partially_paid') then raise exception 'Cette vente est déjà réglée.'; end if;
  select * into l from public.payment_links
   where sale_id = p_sale and status = 'open' and amount = v_rest and expires_at > now() + interval '2 days'
   order by created_at desc limit 1;
  if found then return l; end if;
  update public.payment_links set status = 'cancelled' where sale_id = p_sale and status = 'open' and amount > v_rest;
  insert into public.payment_links (label, amount, customer_id, phone, sale_id, expires_at, created_by)
  values ('Vente ' || s.sale_number, v_rest, s.customer_id, (select phone from public.customers where id = s.customer_id), s.id, now() + interval '10 days', auth.uid())
  returning * into l;
  return l;
end $function$;

-- Ventes à encaisser (écran Crédit clients, fiche de la vente)
create or replace function public.get_credit_sales()
 returns table (id uuid, sale_number text, sale_date timestamptz, customer_id uuid, customer_name text, phone text,
                total numeric, amount_paid numeric, remaining numeric, due_date date, days_late integer,
                reminders integer, last_reminder_at timestamptz, pending_reminder boolean, to_verify boolean)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
declare v_today date := (now() at time zone 'Africa/Brazzaville')::date;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales','accountant') then raise exception 'Accès refusé.'; end if;
  return query
  select s.id, s.sale_number, s.sale_date, s.customer_id, c.full_name, c.phone, s.total, s.amount_paid, s.total - s.amount_paid,
         s.payment_due_date, case when s.payment_due_date is null then null else (v_today - s.payment_due_date)::int end,
         coalesce(m.n, 0)::int, m.last_at, coalesce(m.pending, false),
         exists (select 1 from public.payment_links l where l.sale_id = s.id and l.status = 'to_verify')
    from public.sales s
    left join public.customers c on c.id = s.customer_id
    left join lateral (select count(*) n, max(coalesce(x.sent_at, x.created_at)) last_at, bool_or(x.status = 'pending') pending
                         from public.customer_messages x where x.kind = 'unpaid' and x.related_id = s.id and x.status in ('pending','sent')) m on true
   where s.status in ('confirmed','partially_paid') and s.total - s.amount_paid > 0
   order by s.payment_due_date nulls last, s.sale_date;
end $function$;

-- Changer (ou retirer) la date promise d'une vente
create or replace function public.set_sale_due_date(p_sale uuid, p_date date)
 returns date language plpgsql security definer set search_path to ''
as $function$
declare s public.sales%rowtype;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales','accountant') then raise exception 'Accès refusé.'; end if;
  select * into s from public.sales where id = p_sale for update;
  if not found then raise exception 'Vente introuvable.'; end if;
  if s.status not in ('draft','confirmed','partially_paid') then raise exception 'Cette vente est déjà réglée ou annulée.'; end if;
  if p_date is not null and (p_date < (s.sale_date at time zone 'Africa/Brazzaville')::date or p_date > (now() at time zone 'Africa/Brazzaville')::date + 366) then
    raise exception 'Date invalide : choisissez une date entre le jour de la vente et dans un an au plus.';
  end if;
  update public.sales set payment_due_date = p_date, updated_at = now() where id = p_sale;
  update public.customer_messages set status = 'skipped', error = 'Date de paiement modifiée'
   where kind = 'unpaid' and related_id = p_sale and status = 'pending';
  return p_date;
end $function$;

-- Relance manuelle : prépare le message WhatsApp (avec lien de paiement du reste) et la note dans l'historique
create or replace function public.prepare_unpaid_reminder(p_sale uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare s public.sales%rowtype; c public.customers%rowtype; l public.payment_links%rowtype; v_site text; v_body text; v_phone text; v_id uuid; v_url text;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales','accountant') then raise exception 'Accès refusé.'; end if;
  select * into s from public.sales where id = p_sale for update;
  if not found then raise exception 'Vente introuvable.'; end if;
  if s.status not in ('confirmed','partially_paid') or s.total - s.amount_paid <= 0 then raise exception 'Cette vente est déjà réglée.'; end if;
  if exists (select 1 from public.payment_links where sale_id = p_sale and status = 'to_verify') then
    raise exception 'Un paiement de ce client attend votre vérification (Liens de paiement) : vérifiez-le avant de relancer.';
  end if;
  select * into c from public.customers where id = s.customer_id;
  v_phone := regexp_replace(coalesce(c.phone, ''), '\D', '', 'g');
  if length(v_phone) < 8 then raise exception 'Numéro de téléphone du client manquant : ajoutez-le dans sa fiche.'; end if;
  l := private.myra_sale_link(p_sale);
  v_site := coalesce((select site_url from public.message_settings limit 1), '');
  v_url := v_site || '/pay.html?t=' || l.token;
  v_body := left(private.myra_fill(private.myra_msg_template('unpaid'), jsonb_build_object(
      'prenom', split_part(coalesce(c.full_name, ''), ' ', 1), 'boutique', v_site || '/boutique.html',
      'total', private.myra_fcfa(s.total - s.amount_paid), 'commande', s.sale_number,
      'date', to_char(coalesce(s.payment_due_date, (now() at time zone 'Africa/Brazzaville')::date), 'DD/MM/YYYY'), 'lien', v_url)), 1000);
  update public.customer_messages set status = 'skipped', error = 'Remplacée par une relance envoyée à la main'
   where kind = 'unpaid' and related_id = p_sale and status = 'pending';
  insert into public.customer_messages (customer_id, phone, kind, body, related_type, related_id, status, channel, sent_at, sent_by)
  values (c.id, v_phone, 'unpaid', v_body, 'sale', s.id, 'sent', 'whatsapp', now(), auth.uid()) returning id into v_id;
  return jsonb_build_object('phone', v_phone, 'text', v_body, 'url', v_url, 'amount', s.total - s.amount_paid, 'message_id', v_id);
end $function$;

-- Chaque matin : relances préparées (envoi en un toucher, ou automatique si l'API est configurée) + notification à l'équipe
create or replace function private.myra_unpaid_reminders()
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare s public.message_settings%rowtype; r record; l public.payment_links%rowtype; v_today date := (now() at time zone 'Africa/Brazzaville')::date;
        v_n int := 0; v_due int; v_late int; v_sum numeric; v_list text; v_site text; v_skip int;
begin
  select * into s from public.message_settings limit 1;
  v_site := coalesce(s.site_url, '');
  -- Ménage : relances en attente devenues inutiles (vente réglée entre-temps)
  update public.customer_messages m set status = 'skipped', error = 'Vente réglée ou annulée'
   where m.kind = 'unpaid' and m.status = 'pending' and m.related_id is not null
     and not exists (select 1 from public.sales x where x.id = m.related_id and x.status in ('confirmed','partially_paid') and x.total - x.amount_paid > 0);
  get diagnostics v_skip = row_count;
  if coalesce((s.enabled->>'unpaid')::boolean, true) then
    for r in
      select sa.id, sa.sale_number, sa.customer_id, sa.total - sa.amount_paid rest, sa.payment_due_date, c.phone
        from public.sales sa join public.customers c on c.id = sa.customer_id
       where sa.status in ('confirmed','partially_paid') and sa.total - sa.amount_paid > 0
         and sa.payment_due_date is not null and sa.payment_due_date <= v_today
         and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 8
         and not exists (select 1 from public.payment_links pl where pl.sale_id = sa.id and pl.status = 'to_verify')
         and not exists (select 1 from public.customer_messages m where m.kind = 'unpaid' and m.related_id = sa.id and m.status = 'pending')
         and (select count(*) from public.customer_messages m where m.kind = 'unpaid' and m.related_id = sa.id and m.status in ('pending','sent')) < coalesce(s.unpaid_max, 3)
         and not exists (select 1 from public.customer_messages m where m.kind = 'unpaid' and m.related_id = sa.id and m.status = 'sent'
                            and coalesce(m.sent_at, m.created_at) > now() - make_interval(days => coalesce(s.unpaid_repeat_days, 7)))
       order by sa.payment_due_date
    loop
      begin
        l := private.myra_sale_link(r.id);
        if private.myra_enqueue_message('unpaid', r.customer_id, r.phone, jsonb_build_object(
             'total', private.myra_fcfa(r.rest), 'commande', r.sale_number, 'date', to_char(r.payment_due_date, 'DD/MM/YYYY'),
             'lien', v_site || '/pay.html?t=' || l.token), 'sale', r.id) is not null then v_n := v_n + 1; end if;
      exception when others then raise warning 'Relance non préparée pour % : %', r.sale_number, sqlerrm;
      end;
    end loop;
  end if;
  -- Notification à l'équipe : le jour de l'échéance, et chaque lundi pour les retards
  select count(*) filter (where sa.payment_due_date = v_today), count(*) filter (where sa.payment_due_date < v_today),
         coalesce(sum(sa.total - sa.amount_paid) filter (where sa.payment_due_date <= v_today), 0)
    into v_due, v_late, v_sum
    from public.sales sa where sa.status in ('confirmed','partially_paid') and sa.total - sa.amount_paid > 0 and sa.payment_due_date is not null;
  if v_due > 0 or (v_late > 0 and extract(isodow from v_today) = 1) then
    select string_agg(x.t, ', ') into v_list from (
      select sa.sale_number || coalesce(' ' || split_part(c.full_name, ' ', 1), '') || ' (' || private.myra_fcfa(sa.total - sa.amount_paid) || ')' t
        from public.sales sa left join public.customers c on c.id = sa.customer_id
       where sa.status in ('confirmed','partially_paid') and sa.total - sa.amount_paid > 0 and sa.payment_due_date <= v_today
       order by sa.payment_due_date, sa.sale_date limit 3) x;
    perform private.myra_push('payments', 'Ventes à crédit à encaisser',
      case when v_due > 0 then v_due || ' échéance(s) aujourd''hui' else '' end
      || case when v_due > 0 and v_late > 0 then ', ' else '' end
      || case when v_late > 0 then v_late || ' en retard' else '' end
      || ' : ' || private.myra_fcfa(v_sum) || ' à encaisser. '  || coalesce(v_list, ''),
      './#/credit', 'credit-' || v_today, null);
  end if;
  return jsonb_build_object('reminders', v_n, 'due_today', v_due, 'late', v_late, 'cleaned', v_skip);
end $function$;

-- ---------------------------------------------------------------- 2. Menu personnalisé
create table if not exists public.user_ui_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  menu jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_ui_prefs_menu_object check (jsonb_typeof(menu) = 'object' and pg_column_size(menu) < 8000)
);
comment on table public.user_ui_prefs is 'V63 : préférences d''affichage de chaque utilisateur (écrans épinglés du menu…). Chacun ne voit et ne modifie que sa ligne.';
alter table public.user_ui_prefs enable row level security;
drop policy if exists user_ui_prefs_own_select on public.user_ui_prefs;
drop policy if exists user_ui_prefs_own_insert on public.user_ui_prefs;
drop policy if exists user_ui_prefs_own_update on public.user_ui_prefs;
create policy user_ui_prefs_own_select on public.user_ui_prefs for select to authenticated using (user_id = (select auth.uid()));
create policy user_ui_prefs_own_insert on public.user_ui_prefs for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_ui_prefs_own_update on public.user_ui_prefs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.user_ui_prefs from anon;
grant select, insert, update on public.user_ui_prefs to authenticated;

-- ---------------------------------------------------------------- 3. Précommandes par fournée
create table if not exists public.preorder_batches (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 120),
  ready_date date not null,
  closes_at timestamptz,
  status text not null default 'open' check (status in ('open','closed','ready','cancelled')),
  show_on_shop boolean not null default true,
  notes text check (notes is null or length(notes) <= 1000),
  ready_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.preorder_batches is 'V63 : fournées planifiées sur lesquelles les clients réservent (précommandes).';
create table if not exists public.preorder_batch_items (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.preorder_batches(id) on delete cascade,
  product_id uuid not null references public.products(id),
  capacity numeric check (capacity is null or capacity > 0),
  created_at timestamptz not null default now(),
  unique (batch_id, product_id)
);
create index if not exists preorder_batch_items_product_idx on public.preorder_batch_items (product_id);
alter table public.customer_orders add column if not exists preorder_batch_id uuid references public.preorder_batches(id) on delete set null;
create index if not exists customer_orders_preorder_batch_idx on public.customer_orders (preorder_batch_id) where preorder_batch_id is not null;

alter table public.preorder_batches enable row level security;
alter table public.preorder_batch_items enable row level security;
drop policy if exists preorder_batches_staff_read on public.preorder_batches;
drop policy if exists preorder_batch_items_staff_read on public.preorder_batch_items;
create policy preorder_batches_staff_read on public.preorder_batches for select to authenticated
  using ((select private.current_staff_role()) = any (array['owner','admin','manager','sales','stock_manager','accountant']));
create policy preorder_batch_items_staff_read on public.preorder_batch_items for select to authenticated
  using ((select private.current_staff_role()) = any (array['owner','admin','manager','sales','stock_manager','accountant']));
-- Écritures uniquement par les fonctions ci-dessous (contrôles de rôle et de places)
revoke all on public.preorder_batches, public.preorder_batch_items from anon;
revoke insert, update, delete on public.preorder_batches, public.preorder_batch_items from authenticated;
grant select on public.preorder_batches, public.preorder_batch_items to authenticated;

-- Contrôle des places : null si la commande tient dans la fournée, sinon la raison
create or replace function private.myra_preorder_fits(p_batch uuid, p_order uuid)
 returns text language plpgsql stable security definer set search_path to ''
as $function$
declare r record;
begin
  if not exists (select 1 from public.customer_order_items where order_id = p_order) then return 'La commande ne contient aucun article.'; end if;
  for r in
    select i.product_id, max(i.product_name) pname, sum(i.quantity) q, bi.id bi_id, bi.capacity,
           coalesce((select sum(oi.quantity) from public.customer_order_items oi join public.customer_orders o on o.id = oi.order_id
                      where o.preorder_batch_id = p_batch and o.id <> p_order and o.status <> 'cancelled' and oi.product_id = i.product_id), 0) reserved
      from public.customer_order_items i
      left join public.preorder_batch_items bi on bi.batch_id = p_batch and bi.product_id = i.product_id
     where i.order_id = p_order group by i.product_id, bi.id, bi.capacity
  loop
    if r.bi_id is null then return 'Le produit « ' || coalesce(r.pname, '?') || ' » ne fait pas partie de cette fournée.'; end if;
    if r.capacity is not null and r.reserved + r.q > r.capacity then
      return 'Plus assez de place pour « ' || coalesce(r.pname, '?') || ' » : il reste ' || greatest(0, r.capacity - r.reserved)::numeric(14,0) || ' sur ' || r.capacity::numeric(14,0) || '.';
    end if;
  end loop;
  return null;
end $function$;

-- Créer ou modifier une fournée (produits et quantités maximales)
create or replace function public.save_preorder_batch(p_id uuid, p_title text, p_ready_date date, p_closes_at timestamptz, p_show boolean, p_notes text, p_items jsonb)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
declare v_id uuid := p_id; b public.preorder_batches%rowtype; it jsonb; v_pid uuid; v_cap numeric; v_res numeric; v_keep uuid[] := '{}'; v_name text;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','stock_manager') then raise exception 'Accès refusé : réservé à la direction et à la production.'; end if;
  if length(trim(coalesce(p_title, ''))) < 2 then raise exception 'Donnez un nom à la fournée (ex. Fournée du samedi).'; end if;
  if p_ready_date is null then raise exception 'Indiquez la date à laquelle la fournée sera prête.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Ajoutez au moins un produit à la fournée.'; end if;
  if jsonb_array_length(p_items) > 20 then raise exception 'Vingt produits au plus par fournée.'; end if;
  if p_closes_at is not null and (p_closes_at at time zone 'Africa/Brazzaville')::date > p_ready_date then raise exception 'La fin des réservations doit être avant la date de la fournée.'; end if;
  if v_id is null then
    if p_ready_date < (now() at time zone 'Africa/Brazzaville')::date or p_ready_date > (now() at time zone 'Africa/Brazzaville')::date + 120 then
      raise exception 'Date de fournée invalide : entre aujourd''hui et dans 4 mois.';
    end if;
    insert into public.preorder_batches (title, ready_date, closes_at, show_on_shop, notes)
    values (left(trim(p_title), 120), p_ready_date, p_closes_at, coalesce(p_show, true), nullif(left(trim(coalesce(p_notes, '')), 1000), ''))
    returning id into v_id;
  else
    select * into b from public.preorder_batches where id = v_id for update;
    if not found then raise exception 'Fournée introuvable.'; end if;
    if b.status in ('ready','cancelled') then raise exception 'Cette fournée est terminée ou annulée : elle ne peut plus être modifiée.'; end if;
    update public.preorder_batches set title = left(trim(p_title), 120), ready_date = p_ready_date, closes_at = p_closes_at, show_on_shop = coalesce(p_show, true),
           notes = nullif(left(trim(coalesce(p_notes, '')), 1000), ''), updated_at = now() where id = v_id;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if coalesce(it->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Produit invalide.'; end if;
    v_pid := (it->>'product_id')::uuid;
    v_cap := nullif(it->>'capacity', '')::numeric;
    if v_cap is not null and v_cap <= 0 then v_cap := null; end if;
    select name into v_name from public.products where id = v_pid and is_active;
    if v_name is null then raise exception 'Un produit choisi n''existe plus ou n''est pas disponible.'; end if;
    select coalesce(sum(oi.quantity), 0) into v_res from public.customer_order_items oi join public.customer_orders o on o.id = oi.order_id
     where o.preorder_batch_id = v_id and o.status <> 'cancelled' and oi.product_id = v_pid;
    if v_cap is not null and v_cap < v_res then raise exception 'Impossible : % déjà réservé(s) pour « % ».', v_res::numeric(14,0), v_name; end if;
    insert into public.preorder_batch_items (batch_id, product_id, capacity) values (v_id, v_pid, v_cap)
    on conflict (batch_id, product_id) do update set capacity = excluded.capacity;
    v_keep := v_keep || v_pid;
  end loop;
  if exists (select 1 from public.preorder_batch_items bi where bi.batch_id = v_id and not (bi.product_id = any (v_keep))
               and exists (select 1 from public.customer_order_items oi join public.customer_orders o on o.id = oi.order_id
                            where o.preorder_batch_id = v_id and o.status <> 'cancelled' and oi.product_id = bi.product_id)) then
    raise exception 'Un produit retiré a déjà des réservations : gardez-le dans la fournée.';
  end if;
  delete from public.preorder_batch_items where batch_id = v_id and not (product_id = any (v_keep));
  return v_id;
end $function$;

-- Ouvrir / fermer les réservations, ou annuler une fournée sans réservation
create or replace function public.set_preorder_batch_status(p_id uuid, p_status text)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare b public.preorder_batches%rowtype;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','stock_manager') then raise exception 'Accès refusé : réservé à la direction et à la production.'; end if;
  if p_status not in ('open','closed','cancelled') then raise exception 'Statut invalide.'; end if;
  select * into b from public.preorder_batches where id = p_id for update;
  if not found then raise exception 'Fournée introuvable.'; end if;
  if b.status in ('ready','cancelled') then raise exception 'Cette fournée est terminée ou annulée.'; end if;
  if p_status = 'cancelled' and exists (select 1 from public.customer_orders where preorder_batch_id = p_id and status <> 'cancelled') then
    raise exception 'Des réservations sont rattachées à cette fournée : annulez-les ou déplacez-les avant d''annuler la fournée.';
  end if;
  update public.preorder_batches set status = p_status, updated_at = now() where id = p_id;
  return p_status;
end $function$;

-- Rattacher une commande à une fournée (équipe) ; p_batch null = la détacher
create or replace function public.attach_order_to_preorder(p_order uuid, p_batch uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare o public.customer_orders%rowtype; b public.preorder_batches%rowtype; v_why text;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  select * into o from public.customer_orders where id = p_order for update;
  if not found then raise exception 'Commande introuvable.'; end if;
  if p_batch is null then
    update public.customer_orders set preorder_batch_id = null, updated_at = now() where id = p_order;
    return jsonb_build_object('attached', false);
  end if;
  if o.status in ('cancelled','delivered','converted') then raise exception 'Cette commande est terminée ou annulée.'; end if;
  select * into b from public.preorder_batches where id = p_batch for update;
  if not found then raise exception 'Fournée introuvable.'; end if;
  if b.status not in ('open','closed') then raise exception 'Cette fournée est terminée ou annulée.'; end if;
  v_why := private.myra_preorder_fits(p_batch, p_order);
  if v_why is not null then raise exception '%', v_why; end if;
  update public.customer_orders set preorder_batch_id = p_batch,
         requested_delivery_at = ((b.ready_date + time '12:00') at time zone 'Africa/Brazzaville'),
         notes = case when coalesce(notes, '') like '%Précommande : %' then notes
                      else concat_ws(E'\n', notes, 'Précommande : ' || b.title || ' (prête le ' || to_char(b.ready_date, 'DD/MM/YYYY') || ')') end,
         updated_at = now()
   where id = p_order;
  return jsonb_build_object('attached', true, 'title', b.title, 'ready_date', b.ready_date);
end $function$;

-- Boutique : fournées ouvertes et places restantes
create or replace function public.get_public_preorders()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'ready_date', b.ready_date, 'closes_at', b.closes_at, 'notes', b.notes,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'unit', p.unit, 'price', p.sale_price, 'image', p.image_url,
                 'remaining', case when bi.capacity is null then null else greatest(0, bi.capacity - coalesce((
                     select sum(oi.quantity) from public.customer_order_items oi join public.customer_orders o on o.id = oi.order_id
                      where o.preorder_batch_id = b.id and o.status <> 'cancelled' and oi.product_id = p.id), 0)) end) order by p.name), '[]'::jsonb)
               from public.preorder_batch_items bi join public.products p on p.id = bi.product_id and p.is_active and p.sale_price > 0
              where bi.batch_id = b.id)) order by b.ready_date), '[]'::jsonb)
    from public.preorder_batches b
   where b.status = 'open' and b.show_on_shop
     and b.ready_date >= (now() at time zone 'Africa/Brazzaville')::date and b.ready_date <= current_date + 60
     and (b.closes_at is null or b.closes_at > now())
$function$;

-- Boutique : rattacher la commande qui vient d'être passée à la fournée choisie (numéro + téléphone du client)
create or replace function public.attach_public_preorder(p_number text, p_phone text, p_batch uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare o public.customer_orders%rowtype; b public.preorder_batches%rowtype; v_phone text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8); v_why text;
begin
  -- Même règle que le suivi de commande : les 8 derniers chiffres du téléphone (avec ou sans +242)
  if length(v_phone) < 8 then raise exception 'Numéro de téléphone invalide.'; end if;
  select * into o from public.customer_orders where order_number = upper(trim(coalesce(p_number, ''))) for update;
  if not found or o.source <> 'web' or o.created_at < now() - interval '30 minutes'
     or not (v_phone in (right(regexp_replace(coalesce((select phone from public.customers where id = o.customer_id), ''), '\D', '', 'g'), 8),
                         right(regexp_replace(coalesce(o.customer_whatsapp, ''), '\D', '', 'g'), 8))) then
    raise exception 'Commande introuvable.';
  end if;
  if o.preorder_batch_id is not null then return jsonb_build_object('attached', o.preorder_batch_id = p_batch); end if;
  if o.status <> 'draft' then raise exception 'Commande déjà prise en charge.'; end if;
  select * into b from public.preorder_batches where id = p_batch for update;
  if not found or b.status <> 'open' or not b.show_on_shop or (b.closes_at is not null and b.closes_at <= now()) then
    update public.customer_orders set notes = concat_ws(E'\n', notes, 'À vérifier : précommande demandée sur une fournée fermée, date à confirmer avec le client.') where id = o.id;
    return jsonb_build_object('attached', false, 'message', 'Les réservations de cette fournée sont closes : nous vous confirmons la date par téléphone.');
  end if;
  v_why := private.myra_preorder_fits(p_batch, o.id);
  if v_why is not null then
    update public.customer_orders set notes = concat_ws(E'\n', notes, 'À vérifier : précommande demandée pour « ' || b.title || ' ». ' || v_why || ' Date à confirmer avec le client.') where id = o.id;
    return jsonb_build_object('attached', false, 'message', v_why || ' Nous vous confirmons la date par téléphone.');
  end if;
  update public.customer_orders set preorder_batch_id = b.id,
         requested_delivery_at = ((b.ready_date + time '12:00') at time zone 'Africa/Brazzaville'),
         notes = concat_ws(E'\n', notes, 'Précommande : ' || b.title || ' (prête le ' || to_char(b.ready_date, 'DD/MM/YYYY') || ')'), updated_at = now()
   where id = o.id;
  return jsonb_build_object('attached', true, 'title', b.title, 'ready_date', b.ready_date);
end $function$;

-- Écran Fournées : fournées, places, réservations
create or replace function public.get_preorder_batches(p_all boolean default false)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare v_role text := coalesce(private.current_staff_role(), ''); v_people boolean;
begin
  if v_role not in ('owner','admin','manager','sales','stock_manager') then raise exception 'Accès refusé.'; end if;
  v_people := v_role in ('owner','admin','manager','sales');   -- la production voit les quantités, pas les coordonnées des clients
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'ready_date', b.ready_date, 'closes_at', b.closes_at, 'status', b.status,
      'show_on_shop', b.show_on_shop, 'notes', b.notes, 'ready_at', b.ready_at, 'created_at', b.created_at,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', p.id, 'name', p.name, 'unit', p.unit, 'price', p.sale_price, 'stock', p.stock_quantity,
                   'capacity', bi.capacity,
                   'reserved', coalesce((select sum(oi.quantity) from public.customer_order_items oi join public.customer_orders o on o.id = oi.order_id
                                          where o.preorder_batch_id = b.id and o.status <> 'cancelled' and oi.product_id = p.id), 0)) order by p.name), '[]'::jsonb)
                 from public.preorder_batch_items bi join public.products p on p.id = bi.product_id where bi.batch_id = b.id),
      'orders_count', (select count(*) from public.customer_orders o where o.preorder_batch_id = b.id and o.status <> 'cancelled'),
      'orders', case when v_people then (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status,
                   'payment_status', o.payment_status, 'fulfillment', o.fulfillment, 'total', o.total, 'source', o.source,
                   'customer', c.full_name, 'phone', coalesce(c.phone, o.customer_whatsapp),
                   'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', oi.product_id, 'name', oi.product_name, 'quantity', oi.quantity)), '[]'::jsonb)
                               from public.customer_order_items oi where oi.order_id = o.id)) order by o.created_at), '[]'::jsonb)
                 from public.customer_orders o left join public.customers c on c.id = o.customer_id
                where o.preorder_batch_id = b.id and o.status <> 'cancelled') else '[]'::jsonb end
    ) order by case when b.status in ('open','closed') then 0 else 1 end, b.ready_date)
    from public.preorder_batches b
   where p_all or b.status in ('open','closed') or b.ready_date >= (now() at time zone 'Africa/Brazzaville')::date - 14), '[]'::jsonb);
end $function$;

-- Fournée prête : chaque réservation confirmée passe « prête » et le client est prévenu
-- (retrait : message « commande prête » habituel ; livraison : message « précommande prête »).
create or replace function public.mark_preorder_batch_ready(p_batch uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare b public.preorder_batches%rowtype; o record; v_n int := 0; v_msg int := 0; v_drafts int; v_site text := coalesce((select site_url from public.message_settings limit 1), '');
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','stock_manager') then raise exception 'Accès refusé : réservé à la direction et à la production.'; end if;
  select * into b from public.preorder_batches where id = p_batch for update;
  if not found then raise exception 'Fournée introuvable.'; end if;
  if b.status not in ('open','closed') then raise exception 'Cette fournée est déjà prête ou annulée.'; end if;
  for o in select * from public.customer_orders where preorder_batch_id = p_batch and status in ('confirmed','processing') order by created_at for update loop
    update public.customer_orders set status = 'ready', updated_at = now() where id = o.id;   -- retrait : message habituel (déclencheur)
    if o.fulfillment = 'delivery' then
      if private.myra_enqueue_message('preorder_ready', o.customer_id, o.customer_whatsapp,
           jsonb_build_object('commande', o.order_number, 'total', private.myra_fcfa(o.total), 'lien', v_site || '/commande.html?n=' || o.order_number), 'order', o.id) is not null then
        v_msg := v_msg + 1;
      end if;
    else
      v_msg := v_msg + 1;
    end if;
    v_n := v_n + 1;
  end loop;
  select count(*) into v_drafts from public.customer_orders where preorder_batch_id = p_batch and status = 'draft';
  update public.preorder_batches set status = 'ready', ready_at = now(), updated_at = now() where id = p_batch;
  return jsonb_build_object('ready', v_n, 'messages', v_msg, 'drafts', v_drafts);
end $function$;

-- ---------------------------------------------------------------- Droits d'exécution
revoke all on function private.myra_sale_due_date() from public;
revoke all on function private.myra_sale_links_sync() from public;
revoke all on function private.myra_sale_link(uuid) from public;
revoke all on function private.myra_unpaid_reminders() from public;
revoke all on function private.myra_preorder_fits(uuid, uuid) from public;
revoke all on function public.get_credit_sales() from public, anon;
revoke all on function public.set_sale_due_date(uuid, date) from public, anon;
revoke all on function public.prepare_unpaid_reminder(uuid) from public, anon;
revoke all on function public.save_preorder_batch(uuid, text, date, timestamptz, boolean, text, jsonb) from public, anon;
revoke all on function public.set_preorder_batch_status(uuid, text) from public, anon;
revoke all on function public.attach_order_to_preorder(uuid, uuid) from public, anon;
revoke all on function public.get_preorder_batches(boolean) from public, anon;
revoke all on function public.mark_preorder_batch_ready(uuid) from public, anon;
grant execute on function public.get_credit_sales(), public.set_sale_due_date(uuid, date), public.prepare_unpaid_reminder(uuid),
  public.save_preorder_batch(uuid, text, date, timestamptz, boolean, text, jsonb), public.set_preorder_batch_status(uuid, text),
  public.attach_order_to_preorder(uuid, uuid), public.get_preorder_batches(boolean), public.mark_preorder_batch_ready(uuid) to authenticated;
grant execute on function public.get_public_preorders(), public.attach_public_preorder(text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------- Page « Précommandes » pour les rôles concernés
update public.role_permissions set pages = array_append(pages, 'preorders')
 where role in ('manager','sales','stock_manager') and not ('preorders' = any (coalesce(pages, '{}')));

-- ---------------------------------------------------------------- Tâche planifiée (8 h 45 à Brazzaville, avant les messages du matin)
select cron.schedule('myra-relances-credit', '45 7 * * *', 'select private.myra_unpaid_reminders()');
