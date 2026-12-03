-- LSM Business Manager V48 (B) — Messages automatiques aux clients, liens de paiement (MTN MoMo, Airtel Money, carte),
-- position GPS du livreur et du client, tournée et coût des livraisons. Ré-exécutable sans risque.

-- =====================================================================
-- 1. Messages automatiques
-- =====================================================================
create table if not exists public.message_settings (
  id boolean primary key default true check (id),
  mode text not null default 'manual' check (mode in ('manual','auto')),     -- manual : envoi en un toucher ; auto : API WhatsApp / SMS
  channel text not null default 'whatsapp' check (channel in ('whatsapp','sms')),
  site_url text not null default 'https://lessaveursdemyra.vercel.app',
  enabled jsonb not null default '{"order_confirmed":true,"order_ready":true,"out_for_delivery":true,"delivered":true,"birthday":true,"inactive":true,"receipt":false,"payment_link":true}',
  inactive_days integer not null default 45 check (inactive_days between 15 and 365),
  birthday_discount numeric(5,2) not null default 10 check (birthday_discount > 0 and birthday_discount <= 50),
  birthday_valid_days integer not null default 14 check (birthday_valid_days between 1 and 60),
  templates jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
insert into public.message_settings (id) values (true) on conflict do nothing;

create or replace function private.myra_msg_template(p_kind text) returns text language sql stable set search_path = '' as $$
  select coalesce(nullif(trim((select templates->>p_kind from public.message_settings limit 1)), ''), case p_kind
    when 'order_confirmed' then 'Bonjour {prenom} ! Votre commande {commande} ({total}) est confirmée. Suivez-la ici : {lien} — Les saveurs de Myra'
    when 'order_ready' then 'Bonjour {prenom}, votre commande {commande} est prête ! Vous pouvez venir la récupérer{adresse}. À très vite — Les saveurs de Myra'
    when 'out_for_delivery' then 'Bonjour {prenom}, votre commande {commande} est en route 🛵 Suivez votre livreur ici : {lien}'
    when 'delivered' then 'Merci {prenom} pour votre commande {commande} ! Votre avis compte beaucoup pour nous (1 minute) : {avis}'
    when 'inactive' then 'Bonjour {prenom}, cela fait un moment ! 😊 Nos marinades faites maison vous attendent : {boutique} — Les saveurs de Myra'
    when 'birthday' then 'Joyeux anniversaire {prenom} ! 🎉 Les saveurs de Myra vous offrent -{remise} % avec le code {code}, valable {jours} jours : {boutique}'
    when 'receipt' then 'Merci {prenom} pour votre achat chez Les saveurs de Myra ! Votre reçu : {lien}'
    when 'payment_link' then 'Bonjour {prenom}, voici le lien pour régler {libelle} ({total}) en toute sécurité : {lien}'
    else '{texte}' end)
$$;

create table if not exists public.customer_messages (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id) on delete cascade,
  phone text not null,
  kind text not null check (kind in ('order_confirmed','order_ready','out_for_delivery','delivered','birthday','inactive','receipt','payment_link','recall','custom')),
  body text not null check (length(body) between 2 and 1000),
  related_type text, related_id uuid,
  status text not null default 'pending' check (status in ('pending','sent','skipped','failed')),
  channel text,
  error text,
  sent_at timestamptz,
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists customer_messages_once_idx on public.customer_messages (kind, related_id) where related_id is not null and kind not in ('birthday','inactive','custom','recall');
create index if not exists customer_messages_pending_idx on public.customer_messages (created_at) where status = 'pending';
create index if not exists customer_messages_customer_idx on public.customer_messages (customer_id, kind, created_at desc);
create index if not exists customer_messages_sent_by_idx on public.customer_messages (sent_by);

create or replace function private.myra_fill(p_text text, p_vars jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare k text; v text; r text := p_text;
begin
  for k, v in select key, value from jsonb_each_text(coalesce(p_vars, '{}'::jsonb)) loop r := replace(r, '{' || k || '}', coalesce(v, '')); end loop;
  return regexp_replace(r, '\{[a-z_]+\}', '', 'g');
end $$;

-- Ajoute un message à la file (une seule fois par événement) ; renvoie son id ou null
create or replace function private.myra_enqueue_message(p_kind text, p_customer uuid, p_phone text, p_vars jsonb, p_related_type text default null, p_related_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.message_settings%rowtype; v_phone text; v_id uuid; v_name text;
begin
  select * into s from public.message_settings limit 1;
  if found and coalesce((s.enabled->>p_kind)::boolean, true) is false then return null; end if;
  v_phone := regexp_replace(coalesce(nullif(p_phone, ''), (select phone from public.customers where id = p_customer), ''), '\D', '', 'g');
  if length(v_phone) < 8 then return null; end if;
  select full_name into v_name from public.customers where id = p_customer;
  insert into public.customer_messages (customer_id, phone, kind, body, related_type, related_id)
  values (p_customer, v_phone, p_kind,
          left(private.myra_fill(private.myra_msg_template(p_kind), jsonb_build_object('prenom', split_part(coalesce(v_name, ''), ' ', 1), 'boutique', coalesce(s.site_url, '') || '/boutique.html') || coalesce(p_vars, '{}')), 1000),
          p_related_type, p_related_id)
  on conflict do nothing returning id into v_id;
  return v_id;
end $$;
revoke all on function private.myra_enqueue_message(text, uuid, text, jsonb, text, uuid) from public, anon, authenticated;

-- Statut de commande → message au client
create or replace function private.myra_order_messages() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_site text := coalesce((select site_url from public.message_settings limit 1), ''); v_tok text; v_addr text; v_vars jsonb;
begin
  if new.status is not distinct from old.status then return null; end if;
  v_vars := jsonb_build_object('commande', new.order_number, 'total', private.myra_fcfa(new.total), 'lien', v_site || '/commande.html?n=' || new.order_number);
  if new.status = 'confirmed' then
    perform private.myra_enqueue_message('order_confirmed', new.customer_id, new.customer_whatsapp, v_vars, 'order', new.id);
  elsif new.status = 'ready' and new.fulfillment = 'pickup' then
    v_addr := (select coalesce(nullif(trim(pickup_address), ''), (select address from public.company_settings order by created_at limit 1)) from public.shop_settings limit 1);
    perform private.myra_enqueue_message('order_ready', new.customer_id, new.customer_whatsapp, v_vars || jsonb_build_object('adresse', coalesce(' : ' || v_addr, '')), 'order', new.id);
  elsif new.status = 'out_for_delivery' then
    perform private.myra_enqueue_message('out_for_delivery', new.customer_id, new.customer_whatsapp, v_vars, 'order', new.id);
  elsif new.status = 'delivered' or (new.status = 'converted' and old.status = 'out_for_delivery') then
    select token into v_tok from public.order_reviews where order_id = new.id limit 1;
    if v_tok is null then insert into public.order_reviews (order_id, customer_id, created_by) values (new.id, new.customer_id, null) returning token into v_tok; end if;
    perform private.myra_enqueue_message('delivered', new.customer_id, new.customer_whatsapp, v_vars || jsonb_build_object('avis', v_site || '/avis.html?t=' || v_tok), 'order', new.id);
  end if;
  return null;
exception when others then raise warning 'Message client non préparé : %', sqlerrm; return null;
end $$;
drop trigger if exists trg_myra_order_messages on public.customer_orders;
create trigger trg_myra_order_messages after update of status on public.customer_orders for each row execute function private.myra_order_messages();

-- Reçu (facultatif, désactivé par défaut) : à chaque encaissement d'une vente avec client
create or replace function private.myra_receipt_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.sales%rowtype;
begin
  if new.direction <> 'incoming' or new.sale_id is null then return null; end if;
  select * into s from public.sales where id = new.sale_id; if s.customer_id is null or s.receipt_token is null then return null; end if;
  perform private.myra_enqueue_message('receipt', s.customer_id, null, jsonb_build_object('lien', coalesce((select site_url from public.message_settings limit 1), '') || '/recu.html?t=' || s.receipt_token,
    'total', private.myra_fcfa(s.total), 'commande', s.sale_number), 'payment', new.id);
  return null;
exception when others then return null;
end $$;
drop trigger if exists trg_myra_receipt_message on public.payments;
create trigger trg_myra_receipt_message after insert on public.payments for each row execute function private.myra_receipt_message();

-- Chaque matin : anniversaires (avec code promo personnel) et clients inactifs
create or replace function private.myra_daily_customer_messages() returns jsonb
language plpgsql security definer set search_path = '' as $$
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
    perform private.myra_push('orders', '💬 Messages clients à envoyer', v_pending || ' message(s) prêt(s) : envoi en un toucher sur WhatsApp.', './#/message_queue', 'msg-queue', null);
  end if;
  return jsonb_build_object('birthday', v_n_b, 'inactive', v_n_i, 'pending', v_pending);
end $$;
revoke all on function private.myra_daily_customer_messages() from public, anon, authenticated;

-- Mode automatique : la file est envoyée par la fonction serveur myra-notify (API WhatsApp ou SMS)
create or replace function private.myra_flush_messages() returns void
language plpgsql security definer set search_path = '' as $$
declare c public.push_config%rowtype;
begin
  if coalesce((select mode from public.message_settings limit 1), 'manual') <> 'auto' then return; end if;
  if not exists (select 1 from public.customer_messages where status = 'pending') then return; end if;
  select * into c from public.push_config limit 1; if not found or c.function_url is null then return; end if;
  perform net.http_post(url := replace(c.function_url, 'myra-push', 'myra-notify'), body := jsonb_build_object('action', 'flush'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-myra-hook', c.hook_secret), timeout_milliseconds := 15000);
exception when others then raise warning 'File de messages : %', sqlerrm;
end $$;
revoke all on function private.myra_flush_messages() from public, anon, authenticated;

-- Marquer un message envoyé / ignoré (application)
create or replace function public.mark_customer_message(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  if p_status not in ('sent','skipped','pending') then raise exception 'Statut invalide.'; end if;
  update public.customer_messages set status = p_status, channel = case when p_status = 'sent' then 'whatsapp_manual' else channel end,
         sent_at = case when p_status = 'sent' then now() end, sent_by = case when p_status = 'sent' then auth.uid() end where id = p_id;
end $$;
revoke all on function public.mark_customer_message(uuid, text) from public, anon;
grant execute on function public.mark_customer_message(uuid, text) to authenticated;

-- Message libre ajouté à la file (rappel de lot, information…)
create or replace function public.queue_customer_message(p_customer uuid, p_text text, p_kind text default 'custom', p_phone text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_phone text;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales','stock_manager') then raise exception 'Accès refusé.'; end if;
  if p_kind not in ('custom','recall','payment_link') then raise exception 'Type de message invalide.'; end if;
  v_phone := regexp_replace(coalesce(nullif(p_phone, ''), (select phone from public.customers where id = p_customer), ''), '\D', '', 'g');
  if length(v_phone) < 8 then raise exception 'Numéro de téléphone manquant.'; end if;
  insert into public.customer_messages (customer_id, phone, kind, body) values (p_customer, v_phone, p_kind, left(trim(p_text), 1000)) returning id into v_phone;
  return v_phone::uuid;
end $$;
revoke all on function public.queue_customer_message(uuid, text, text, text) from public, anon;
grant execute on function public.queue_customer_message(uuid, text, text, text) to authenticated;

-- =====================================================================
-- 2. Paiements : liens de paiement, Airtel Money et carte bancaire (si activés)
-- =====================================================================
alter table public.shop_settings add column if not exists airtel_api_enabled boolean not null default false;
alter table public.shop_settings add column if not exists card_payments_enabled boolean not null default false;
alter table public.customer_orders drop constraint if exists customer_orders_payment_method_check;
alter table public.customer_orders add constraint customer_orders_payment_method_check
  check (payment_method is null or payment_method in ('cash_on_delivery','mtn_momo','airtel_money','card'));

create table if not exists public.payment_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  label text not null check (length(trim(label)) between 2 and 160),
  amount numeric(14,2) not null check (amount > 0),
  customer_id uuid references public.customers(id) on delete set null,
  phone text,
  sale_id uuid references public.sales(id) on delete cascade,
  order_id uuid references public.customer_orders(id) on delete cascade,
  status text not null default 'open' check (status in ('open','to_verify','paid','cancelled')),
  method text, reference text, payer text,
  paid_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists payment_links_customer_idx on public.payment_links (customer_id);
create index if not exists payment_links_sale_idx on public.payment_links (sale_id);
create index if not exists payment_links_order_idx on public.payment_links (order_id);
create index if not exists payment_links_created_by_idx on public.payment_links (created_by);

alter table public.momo_requests alter column order_id drop not null;
alter table public.momo_requests add column if not exists link_id uuid references public.payment_links(id) on delete cascade;
create index if not exists momo_requests_link_idx on public.momo_requests (link_id);
create table if not exists public.provider_payments (
  id text primary key,                                           -- référence envoyée à Airtel / à l'agrégateur carte
  provider text not null check (provider in ('airtel','card')),
  link_id uuid references public.payment_links(id) on delete cascade,
  order_id uuid references public.customer_orders(id) on delete cascade,
  amount numeric(14,2) not null, payer text,
  status text not null default 'PENDING',
  raw jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists provider_payments_link_idx on public.provider_payments (link_id);
create index if not exists provider_payments_order_idx on public.provider_payments (order_id);

create or replace function public.create_payment_link(p_label text, p_amount numeric default null, p_sale uuid default null, p_order uuid default null, p_customer uuid default null, p_phone text default null, p_days integer default 7)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_amount numeric := p_amount; v_customer uuid := p_customer; v_phone text := p_phone; s public.sales%rowtype; o public.customer_orders%rowtype; l public.payment_links%rowtype;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales','accountant') then raise exception 'Accès refusé.'; end if;
  if p_sale is not null then
    select * into s from public.sales where id = p_sale; if not found then raise exception 'Vente introuvable.'; end if;
    if s.status not in ('confirmed','partially_paid') then raise exception 'La vente doit être confirmée et non soldée.'; end if;
    v_amount := least(coalesce(v_amount, s.total - s.amount_paid), s.total - s.amount_paid); v_customer := coalesce(v_customer, s.customer_id);
  elsif p_order is not null then
    select * into o from public.customer_orders where id = p_order; if not found then raise exception 'Commande introuvable.'; end if;
    if o.payment_status = 'paid' then raise exception 'Cette commande est déjà payée.'; end if;
    v_amount := coalesce(v_amount, o.total); v_customer := coalesce(v_customer, o.customer_id); v_phone := coalesce(v_phone, o.customer_whatsapp);
  end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Montant invalide.'; end if;
  v_phone := coalesce(v_phone, (select phone from public.customers where id = v_customer));
  insert into public.payment_links (label, amount, customer_id, phone, sale_id, order_id, expires_at)
  values (left(trim(p_label), 160), round(v_amount), v_customer, v_phone, p_sale, p_order, now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 60))))
  returning * into l;
  return jsonb_build_object('id', l.id, 'token', l.token, 'amount', l.amount, 'phone', l.phone, 'customer_id', l.customer_id);
end $$;
revoke all on function public.create_payment_link(text, numeric, uuid, uuid, uuid, text, integer) from public, anon;
grant execute on function public.create_payment_link(text, numeric, uuid, uuid, uuid, text, integer) to authenticated;

-- Page publique pay.html
create or replace function public.get_payment_link(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare l public.payment_links%rowtype; sh public.shop_settings%rowtype;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{32}$' then raise exception 'Lien de paiement invalide.'; end if;
  select * into l from public.payment_links where token = p_token; if not found then raise exception 'Lien de paiement introuvable.'; end if;
  select * into sh from public.shop_settings limit 1;
  return jsonb_build_object('label', l.label, 'amount', l.amount, 'status', case when l.status = 'open' and l.expires_at < now() then 'expired' else l.status end,
    'expires_at', l.expires_at, 'paid_at', l.paid_at, 'method', l.method,
    'customer', split_part(coalesce((select full_name from public.customers where id = l.customer_id), ''), ' ', 1),
    'reference', coalesce((select sale_number from public.sales where id = l.sale_id), (select order_number from public.customer_orders where id = l.order_id)),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone) from public.company_settings cs order by cs.created_at limit 1),
    'momo', jsonb_build_object('code', sh.momo_code, 'name', sh.momo_name, 'number', sh.momo_number, 'api', coalesce(sh.momo_api_enabled, false)),
    'airtel', jsonb_build_object('code', sh.airtel_code, 'api', coalesce(sh.airtel_api_enabled, false)),
    'card', coalesce(sh.card_payments_enabled, false), 'whatsapp', sh.whatsapp);
end $$;
revoke all on function public.get_payment_link(text) from public;
grant execute on function public.get_payment_link(text) to anon, authenticated;

-- Le client a payé au code marchand : il envoie la référence, l'équipe vérifie
create or replace function public.submit_payment_link_reference(p_token text, p_method text, p_reference text, p_payer text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.payment_links%rowtype; v_ref text := nullif(left(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
begin
  select * into l from public.payment_links where token = p_token for update; if not found then raise exception 'Lien de paiement introuvable.'; end if;
  if l.status = 'paid' then return jsonb_build_object('status', 'paid'); end if;
  if l.status = 'cancelled' or l.expires_at < now() then raise exception 'Ce lien de paiement n’est plus valable : contactez-nous.'; end if;
  if p_method not in ('mtn_momo','airtel_money') then raise exception 'Mode de paiement invalide.'; end if;
  if v_ref is null or length(v_ref) < 4 then raise exception 'Indiquez la référence (ID de transaction) reçue par SMS.'; end if;
  if exists (select 1 from public.payment_links where reference = v_ref and id <> l.id and status in ('to_verify','paid')) then raise exception 'Cette référence a déjà été utilisée.'; end if;
  update public.payment_links set status = 'to_verify', method = p_method, reference = v_ref, payer = nullif(regexp_replace(coalesce(p_payer, ''), '\D', '', 'g'), '') where id = l.id;
  perform private.myra_push('payments', '📱 Paiement par lien à vérifier', l.label || ' · ' || private.myra_fcfa(l.amount) || ' · réf. ' || v_ref, './#/payment_links', 'link-' || l.id, null);
  return jsonb_build_object('status', 'to_verify');
end $$;
revoke all on function public.submit_payment_link_reference(text, text, text, text) from public;
grant execute on function public.submit_payment_link_reference(text, text, text, text) to anon, authenticated;

-- Encaissement d'un lien : appelé par l'équipe (« Paiement reçu ») ou par les fonctions serveur (MoMo, Airtel, carte)
create or replace function public.settle_payment_link(p_link uuid, p_method text, p_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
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
  perform private.myra_push('payments', '💰 Paiement reçu', l.label || ' · ' || private.myra_fcfa(l.amount), './#/payment_links', 'link-' || l.id, auth.uid());
  return jsonb_build_object('status', 'paid');
end $$;
revoke all on function public.settle_payment_link(uuid, text, text) from public, anon;
grant execute on function public.settle_payment_link(uuid, text, text) to authenticated, service_role;

create or replace function public.get_public_payment_options() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('momo_api', coalesce(momo_api_enabled, false), 'airtel_api', coalesce(airtel_api_enabled, false), 'card', coalesce(card_payments_enabled, false)) from public.shop_settings limit 1
$$;
revoke all on function public.get_public_payment_options() from public;
grant execute on function public.get_public_payment_options() to anon, authenticated;

-- =====================================================================
-- 3. Livraison : position du client, position du livreur, coût des livraisons
-- =====================================================================
alter table public.customer_orders add column if not exists delivery_lat numeric(9,6);
alter table public.customer_orders add column if not exists delivery_lng numeric(9,6);
alter table public.customer_orders add column if not exists delivery_geo_at timestamptz;

-- Le client partage sa position (boutique ou page de suivi)
create or replace function public.set_order_location(p_number text, p_phone text, p_lat numeric, p_lng numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  if p_lat is null or p_lng is null or p_lat not between -6 and 5 or p_lng not between 10 and 20 then raise exception 'Position hors du Congo : réessayez.'; end if;
  select co.id, co.status, c.phone into o from public.customer_orders co left join public.customers c on c.id = co.customer_id where upper(co.order_number) = upper(trim(coalesce(p_number, '')));
  if not found or right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 8) <> right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8) then raise exception 'Commande introuvable.'; end if;
  if o.status in ('delivered','cancelled','converted') then raise exception 'Cette commande est déjà clôturée.'; end if;
  update public.customer_orders set delivery_lat = round(p_lat, 6), delivery_lng = round(p_lng, 6), delivery_geo_at = now() where id = o.id;
  return true;
end $$;
revoke all on function public.set_order_location(text, text, numeric, numeric) from public;
grant execute on function public.set_order_location(text, text, numeric, numeric) to anon, authenticated;

create table if not exists public.driver_locations (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  lat numeric(9,6) not null, lng numeric(9,6) not null, accuracy numeric(8,1),
  sharing boolean not null default true,
  updated_at timestamptz not null default now()
);
do $$ begin perform private.myra_v29_policies('driver_locations', array['owner','admin','manager','sales','driver'], array['owner','admin']); end $$;
revoke all on public.driver_locations from anon;

create or replace function public.update_driver_location(p_lat numeric, p_lng numeric, p_accuracy numeric default null, p_sharing boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.current_staff_role() is null then raise exception 'Accès refusé.'; end if;
  if not p_sharing then update public.driver_locations set sharing = false, updated_at = now() where profile_id = auth.uid(); return; end if;
  if p_lat not between -6 and 5 or p_lng not between 10 and 20 then raise exception 'Position hors du Congo.'; end if;
  insert into public.driver_locations (profile_id, lat, lng, accuracy, sharing, updated_at) values (auth.uid(), round(p_lat, 6), round(p_lng, 6), p_accuracy, true, now())
  on conflict (profile_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy, sharing = true, updated_at = now();
end $$;
revoke all on function public.update_driver_location(numeric, numeric, numeric, boolean) from public, anon;
grant execute on function public.update_driver_location(numeric, numeric, numeric, boolean) to authenticated;

create or replace function private.myra_distance_m(a_lat numeric, a_lng numeric, b_lat numeric, b_lng numeric) returns integer
language sql immutable set search_path = '' as $$
  select case when a_lat is null or b_lat is null then null else round(6371000 * 2 * asin(sqrt(power(sin(radians((b_lat - a_lat)::float8) / 2), 2)
    + cos(radians(a_lat::float8)) * cos(radians(b_lat::float8)) * power(sin(radians((b_lng - a_lng)::float8) / 2), 2))))::int end
$$;

-- Coût réel des livraisons d'une période
create or replace function public.get_delivery_costs(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_n int; v_fees numeric; v_exp numeric; v_eqp numeric; v_staff numeric; v_months numeric;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  select count(*), coalesce(sum(delivery_fee), 0) into v_n, v_fees from public.customer_orders
   where fulfillment = 'delivery' and status in ('delivered','converted') and coalesce(delivered_at, updated_at)::date between p_from and p_to and (delivered_at is not null or delivery_fee > 0);
  select coalesce(sum(e.amount), 0) into v_exp from public.expenses e join public.expense_categories c on c.id = e.category_id
   where c.name ilike 'transport%' and e.expense_date between p_from and p_to and not exists (select 1 from public.equipment_events ev where ev.expense_id = e.id);
  select coalesce(sum(ev.cost), 0) into v_eqp from public.equipment_events ev join public.equipment q on q.id = ev.equipment_id where q.kind = 'vehicle' and ev.event_date between p_from and p_to;
  v_months := greatest(1, round((p_to - p_from + 1) / 30.4));
  select coalesce(sum(monthly_salary), 0) * v_months into v_staff from public.employees where is_active and job_title ilike '%livr%';
  return jsonb_build_object('deliveries', v_n, 'fees', v_fees, 'transport_expenses', v_exp, 'vehicle_costs', v_eqp, 'driver_salaries', v_staff,
    'total_cost', v_exp + v_eqp + v_staff, 'cost_per_delivery', case when v_n > 0 then round((v_exp + v_eqp + v_staff) / v_n) end,
    'fee_per_delivery', case when v_n > 0 then round(v_fees / v_n) end, 'margin', v_fees - (v_exp + v_eqp + v_staff),
    'by_vehicle', coalesce((select jsonb_agg(jsonb_build_object('name', q.name, 'fuel', (select coalesce(sum(cost), 0) from public.equipment_events where equipment_id = q.id and kind = 'fuel' and event_date between p_from and p_to),
       'other', (select coalesce(sum(cost), 0) from public.equipment_events where equipment_id = q.id and kind <> 'fuel' and event_date between p_from and p_to), 'odometer', q.odometer) order by q.name)
       from public.equipment q where q.kind = 'vehicle' and q.is_active), '[]'::jsonb));
end $$;
revoke all on function public.get_delivery_costs(date, date) from public, anon;
grant execute on function public.get_delivery_costs(date, date) to authenticated;

-- =====================================================================
-- 4. Droits, tâches programmées
-- =====================================================================
do $$ begin
  perform private.myra_v29_policies('message_settings', array['owner','admin','manager','sales'], array['owner','admin','manager']);
  perform private.myra_v29_policies('customer_messages', array['owner','admin','manager','sales'], array['owner','admin','manager']);
  perform private.myra_v29_policies('payment_links', array['owner','admin','manager','sales','accountant'], array['owner','admin','manager']);
  perform private.myra_v29_policies('provider_payments', array['owner','admin','manager','accountant'], array['owner','admin']);
end $$;
revoke insert, update, delete on public.provider_payments from authenticated;
revoke all on public.message_settings, public.customer_messages, public.payment_links, public.provider_payments from anon;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('myra-messages-matin', 'myra-messages-envoi');
    perform cron.schedule('myra-messages-matin', '0 8 * * *', 'select private.myra_daily_customer_messages()');   -- 9 h à Brazzaville
    perform cron.schedule('myra-messages-envoi', '*/10 6-20 * * *', 'select private.myra_flush_messages()');      -- toutes les 10 min (mode automatique)
  end if;
end $$;

-- =====================================================================
-- 5. Fonctions publiques mises à jour
-- =====================================================================
-- Catalogue : composition, allergènes, conservation ; moyens de paiement en ligne disponibles
create or replace function public.get_public_catalog()
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'shop', (select jsonb_build_object('open', s.is_open, 'headline', s.headline, 'intro', s.intro, 'delivery', s.delivery_info, 'min_order', s.min_order, 'whatsapp', s.whatsapp,
              'hero_image', s.hero_image_url, 'announcement', s.announcement, 'hours', s.hours, 'facebook', s.facebook_url, 'instagram', s.instagram_url, 'tiktok', s.tiktok_url,
              'momo_code', s.momo_code, 'momo_number', s.momo_number, 'momo_name', s.momo_name, 'momo_instructions', s.momo_instructions, 'airtel_code', s.airtel_code,
              'cash_on_delivery', s.accept_cash_on_delivery, 'free_delivery_from', s.free_delivery_from, 'airtel_api', coalesce(s.airtel_api_enabled, false), 'card', coalesce(s.card_payments_enabled, false),
              'pickup', s.pickup_enabled, 'pickup_address', coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1))) from public.shop_settings s limit 1),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone, 'email', cs.email, 'address', cs.address, 'currency', coalesce(cs.currency_label, 'FCFA')) from public.company_settings cs order by cs.created_at limit 1),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('name', z.name, 'fee', z.fee, 'delay', z.delay, 'color', z.color, 'areas', to_jsonb(z.neighborhoods)) order by z.sort_order, z.name) from public.delivery_zones z where z.is_active), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
                              'image', (select p.image_url from public.products p where p.category_id = c.id and p.is_active and p.image_url is not null order by p.stock_quantity desc limit 1),
                              'count', (select count(*) from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)) order by c.name)
                            from public.product_categories c where exists (select 1 from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description, 'unit', p.unit, 'price', p.sale_price, 'image', p.image_url, 'images', to_jsonb(case when cardinality(p.images) > 0 then p.images else array_remove(array[p.image_url], null) end), 'ingredients', p.ingredients, 'allergens', p.allergens, 'storage', p.storage_instructions,
        'category_id', p.category_id, 'available', p.stock_quantity > 0, 'is_new', p.created_at > now() - interval '45 days',
        'rating', (private.myra_product_rating(p.id)->>'rating')::numeric, 'reviews', (private.myra_product_rating(p.id)->>'reviews')::int,
        'bundle', case when p.is_bundle then (select jsonb_agg(jsonb_build_object('name', c.name, 'quantity', bi.quantity, 'unit', c.unit) order by c.name)
                                                from public.product_bundle_items bi join public.products c on c.id = bi.component_id where bi.bundle_id = p.id) end,
        'value', case when p.is_bundle then (select sum(c.sale_price * bi.quantity) from public.product_bundle_items bi join public.products c on c.id = bi.component_id where bi.bundle_id = p.id) end
      ) order by p.is_bundle desc, (p.stock_quantity > 0) desc, p.name) from public.products p where p.is_active and p.sale_price > 0), '[]'::jsonb),
    'popular', coalesce((select jsonb_agg(x.product_id order by x.q desc) from (
        select t.product_id, sum(t.q) q from (
          select si.product_id, si.quantity q from public.sale_items si join public.sales s on s.id = si.sale_id
            where s.status in ('confirmed','partially_paid','paid') and s.sale_date > now() - interval '90 days'
          union all
          select i.product_id, i.quantity from public.customer_order_items i join public.customer_orders o on o.id = i.order_id
            where o.status not in ('cancelled','converted') and o.created_at > now() - interval '90 days') t
        join public.products p on p.id = t.product_id and p.is_active and p.sale_price > 0
        group by t.product_id order by sum(t.q) desc limit 8) x), '[]'::jsonb),
    'promos', coalesce((select jsonb_agg(jsonb_build_object('name', pc.name, 'code', pc.code, 'description', pc.description, 'type', pc.discount_type,
                          'value', pc.discount_value, 'min_order', pc.min_order_amount, 'ends_at', pc.ends_at) order by pc.ends_at nulls last)
                        from public.promo_campaigns pc
                        where pc.show_on_shop and pc.is_active and (pc.starts_at is null or pc.starts_at <= now()) and (pc.ends_at is null or pc.ends_at > now())
                          and (pc.max_uses is null or pc.uses_count < pc.max_uses)), '[]'::jsonb)
  );
$function$;

-- Suivi de commande : position du livreur (si partagée depuis moins de 20 min) et distance jusqu'au client
create or replace function public.get_public_order(p_number text, p_phone text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare o record; v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8); v_sale_status text; v_paid numeric;
begin
  if length(v_digits) < 8 or length(trim(coalesce(p_number, ''))) < 4 then raise exception 'Indiquez le numéro de commande et votre téléphone.'; end if;
  select co.*, c.full_name, c.phone as cphone into o from public.customer_orders co left join public.customers c on c.id = co.customer_id
   where upper(co.order_number) = upper(trim(p_number));
  if not found or right(regexp_replace(coalesce(o.cphone, ''), '\D', '', 'g'), 8) <> v_digits then
    raise exception 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.';
  end if;
  if o.converted_sale_id is not null then select status, amount_paid into v_sale_status, v_paid from public.sales where id = o.converted_sale_id; end if;
  return jsonb_build_object(
    'number', o.order_number, 'status', o.status, 'created_at', o.created_at, 'updated_at', o.updated_at, 'order_date', o.order_date,
    'requested_delivery_at', o.requested_delivery_at, 'delivery_zone', o.delivery_zone, 'delivery_address', o.delivery_address, 'fulfillment', o.fulfillment, 'geo', o.delivery_lat is not null,
    'driver', case when o.status = 'out_for_delivery' then (select jsonb_build_object('lat', d.lat, 'lng', d.lng, 'updated_at', d.updated_at,
        'name', split_part(coalesce((select full_name from public.profiles where id = d.profile_id), ''), ' ', 1),
        'distance_m', private.myra_distance_m(d.lat, d.lng, o.delivery_lat, o.delivery_lng))
      from public.driver_locations d where d.profile_id = o.driver_id and d.sharing and d.updated_at > now() - interval '20 minutes') end,
    'pickup_address', case when o.fulfillment = 'pickup' then (select coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1)) from public.shop_settings s limit 1) end,
    'customer', split_part(coalesce(o.full_name, ''), ' ', 1),
    'subtotal', o.subtotal, 'discount', o.discount, 'delivery_fee', o.delivery_fee, 'total', o.total,
    'sale_status', v_sale_status, 'paid', v_paid,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'unit', i.unit, 'quantity', i.quantity, 'price', i.unit_price, 'total', i.line_total,
                        'image', (select p.image_url from public.products p where p.id = i.product_id))) from public.customer_order_items i where i.order_id = o.id), '[]'::jsonb),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone, 'currency', coalesce(cs.currency_label, 'FCFA')) from public.company_settings cs order by cs.created_at limit 1),
    'whatsapp', (select s2.whatsapp from public.shop_settings s2 limit 1));
end $function$;

-- Écran livreur : coordonnées du client pour l'itinéraire et la tournée
create or replace function public.get_deliveries(p_scope text default 'mine'::text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_role text := private.current_staff_role(); v_all boolean;
begin
  if v_role is null then raise exception 'Accès refusé.'; end if;
  v_all := p_scope = 'all' and v_role in ('owner','admin','manager','sales','employee');
  return coalesce((select jsonb_agg(x order by x->>'sort') from (
    select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'total', o.total, 'delivery_fee', o.delivery_fee,
      'address', o.delivery_address, 'zone', o.delivery_zone, 'lat', o.delivery_lat, 'lng', o.delivery_lng, 'fulfillment', o.fulfillment, 'requested', o.requested_delivery_at, 'notes', o.notes,
      'customer', c.full_name, 'phone', c.phone, 'whatsapp', o.customer_whatsapp,
      'payment_method', o.payment_method, 'payment_status', o.payment_status,
      'to_collect', case when o.payment_status = 'paid' then 0 else o.total end,
      'driver_id', o.driver_id, 'driver', (select full_name from public.profiles where id = o.driver_id),
      'delivered_at', o.delivered_at, 'cash_collected', o.cash_collected, 'proof', o.delivery_proof_url, 'delivery_note', o.delivery_note,
      'items', (select string_agg(i.quantity::int || ' × ' || i.product_name, ', ' order by i.product_name) from public.customer_order_items i where i.order_id = o.id),
      'sort', case o.status when 'out_for_delivery' then '1' when 'ready' then '2' when 'processing' then '3' when 'confirmed' then '4' else '9' end || coalesce(to_char(o.requested_delivery_at, 'YYYYMMDD'), '99999999')) x
      from public.customer_orders o left join public.customers c on c.id = o.customer_id
     where o.fulfillment = 'delivery'
       and (o.status in ('confirmed','processing','ready','out_for_delivery')
            or (o.delivered_at is not null and o.delivered_at > now() - interval '1 day'))
       and (v_all or o.driver_id = auth.uid())
     limit 200) t), '[]'::jsonb);
end $function$;

-- Commande en ligne : paiement par carte bancaire accepté (si activé)
create or replace function public.place_public_order(p_name text, p_phone text, p_whatsapp text, p_address text, p_zone text, p_delivery_date date, p_notes text, p_items jsonb,
  p_promo_code text default null, p_payment_method text default null, p_payment_reference text default null, p_payer_phone text default null,
  p_subscription text default null, p_cart_token uuid default null, p_fulfillment text default 'delivery')
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_wa text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '\D', '', 'g'), '');
  v_name text := left(trim(coalesce(p_name, '')), 120);
  v_customer uuid; v_order uuid; v_number text; v_sub numeric(14,2) := 0; v_item jsonb; v_prod record; v_qty numeric; v_lines int := 0;
  v_shop public.shop_settings%rowtype; v_promo record; v_disc numeric(14,2) := 0;
  v_q record; v_fee numeric(14,2) := 0; v_zone_name text := nullif(left(trim(coalesce(p_zone, '')), 80), ''); v_fee_todo boolean := false;
  v_mode text := coalesce(nullif(p_fulfillment, ''), 'delivery'); v_addr text := left(trim(coalesce(p_address, '')), 300);
  v_pay text := coalesce(nullif(p_payment_method, ''), 'cash_on_delivery'); v_ref text := nullif(left(regexp_replace(coalesce(p_payment_reference, ''), '[^A-Za-z0-9._-]', '', 'g'), 40), '');
  v_payer text := nullif(regexp_replace(coalesce(p_payer_phone, ''), '\D', '', 'g'), ''); v_status text := 'unpaid'; v_items_json jsonb := '[]'; v_sub_id uuid;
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
  if v_pay = 'card' and not coalesce(v_shop.card_payments_enabled, false) then raise exception 'Le paiement par carte n''est pas disponible.'; end if;
  if v_pay = 'cash_on_delivery' and not coalesce(v_shop.accept_cash_on_delivery, true) then raise exception 'Le paiement à la livraison n''est pas disponible : payez par Mobile Money.'; end if;
  if v_pay = 'mtn_momo' and coalesce(v_shop.momo_code, '') = '' then raise exception 'Le paiement MTN MoMo n''est pas disponible.'; end if;
  if v_pay = 'airtel_money' and coalesce(v_shop.airtel_code, '') = '' then raise exception 'Le paiement Airtel Money n''est pas disponible.'; end if;
  if v_pay not in ('cash_on_delivery','card') then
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
      v_zone_name := v_q.area || case when v_q.area <> v_q.zone_name then ' · ' || v_q.zone_name else '' end; v_fee := v_q.fee;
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
    values (v_name, p_phone, v_addr, 'Client créé depuis la boutique en ligne' || case when v_wa is not null and v_wa <> v_phone then ' · WhatsApp : ' || p_whatsapp else '' end)
    returning id into v_customer;
  end if;

  v_number := 'WEB-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.customer_orders (order_number, customer_id, order_date, requested_delivery_at, delivery_address, delivery_zone, delivery_fee, subtotal, discount, total, status, notes, source, customer_whatsapp,
                                      payment_method, payment_reference, payer_phone, payment_status, fulfillment)
  values (v_number, v_customer, now(), p_delivery_date::timestamptz, v_addr, v_zone_name, 0, 0, 0, 0, 'draft',
          concat_ws(E'\n', 'Commande passée sur la boutique en ligne par ' || v_name,
                    case when v_mode = 'pickup' then '🏪 Le client vient récupérer sa commande' end,
                    case when v_fee_todo then '⚠ Quartier hors zones : frais de livraison à confirmer avec le client' end,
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
    update public.customer_orders set notes = concat_ws(E'\n', notes, 'Code promo ' || upper(trim(p_promo_code)) || ' (' || v_promo.promo_name || ') : − ' || private.myra_fcfa(v_disc)) where id = v_order;
  end if;
  update public.customer_orders set subtotal = v_sub, discount = v_disc, delivery_fee = v_fee, total = v_sub - v_disc + v_fee,
    notes = concat_ws(E'\n', notes,
      case v_pay when 'mtn_momo' then 'Paiement MTN MoMo à vérifier · réf. ' || v_ref || coalesce(' · payé depuis le ' || v_payer, '')
                 when 'airtel_money' then 'Paiement Airtel Money à vérifier · réf. ' || v_ref || coalesce(' · payé depuis le ' || v_payer, '')
                 when 'card' then 'Paiement par carte bancaire en cours (validé automatiquement)'
                 else case when v_mode = 'pickup' then 'Paiement au retrait' else 'Paiement à la livraison' end end,
      case when p_subscription is not null then 'Demande d''abonnement : ' || case p_subscription when 'weekly' then 'chaque semaine' when 'biweekly' then 'toutes les 2 semaines' else 'chaque mois' end end)
   where id = v_order;

  if p_subscription is not null then
    insert into public.recurring_orders (customer_id, label, frequency, next_date, items, delivery_zone, delivery_address, delivery_fee, is_active, notes)
    values (v_customer, 'Abonnement boutique · ' || v_name, p_subscription,
            coalesce(p_delivery_date, current_date) + case p_subscription when 'weekly' then 7 when 'biweekly' then 14 else 30 end,
            v_items_json, v_zone_name, v_addr, v_fee, false, 'Demande depuis la boutique en ligne (' || v_number || ') : à valider.')
    returning id into v_sub_id;
  end if;
  if p_cart_token is not null then
    update public.shop_carts set status = 'converted', converted_order_id = v_order, updated_at = now() where token = p_cart_token and status = 'open';
  end if;
  if v_status = 'to_verify' then
    perform private.myra_push('payments', '📱 Paiement ' || case v_pay when 'mtn_momo' then 'MTN MoMo' else 'Airtel Money' end || ' à vérifier',
      v_number || ' · ' || private.myra_fcfa(v_sub - v_disc + v_fee) || ' · réf. ' || v_ref, './#/commandes', 'pay-' || v_order, null);
  end if;
  return jsonb_build_object('order_number', v_number, 'subtotal', v_sub, 'discount', v_disc, 'delivery_fee', v_fee, 'total', v_sub - v_disc + v_fee, 'lines', v_lines,
                            'payment_method', v_pay, 'payment_status', v_status, 'subscription', v_sub_id is not null,
                            'fulfillment', v_mode, 'zone', v_zone_name, 'fee_to_confirm', v_fee_todo);
end $function$;
revoke all on function public.place_public_order(text, text, text, text, text, date, text, jsonb, text, text, text, text, text, uuid, text) from public;
grant execute on function public.place_public_order(text, text, text, text, text, date, text, jsonb, text, text, text, text, text, uuid, text) to anon, authenticated;
