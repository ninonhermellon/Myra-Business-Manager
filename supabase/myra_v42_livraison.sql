-- LSM Business Manager V42 — Frais de livraison calculés automatiquement (zones A / B / C de Brazzaville)
-- et choix « Livraison » ou « Je viens récupérer ma commande » (boutique en ligne et application).
-- Ré-exécutable sans risque.

-- 1. Zones : une ligne par zone, avec la liste de ses quartiers
alter table public.delivery_zones add column if not exists neighborhoods text[] not null default '{}';
alter table public.delivery_zones add column if not exists color text;

-- Comparaison tolérante (majuscules, accents, tirets, apostrophes, espaces) : « chateau d eau sud » = « Château d'eau Sud »
create or replace function private.myra_norm(p text) returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(translate(lower(coalesce(p, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñ''’-_.', 'aaaaaeeeeiiiiooooouuuucn      '), '\s+', ' ', 'g'));
$$;

-- Les anciennes zones (un tarif par quartier, V39) sont remplacées par les zones officielles A, B et C
delete from public.delivery_zones where neighborhoods = '{}' and name not in ('Zone A', 'Zone B', 'Zone C');
insert into public.delivery_zones (name, fee, delay, sort_order, color, neighborhoods) values
  ('Zone A', 1000, 'Le jour même', 1, 'green', array['Makélékélé','Bacongo','Moungali','Poto-Poto','Centre-ville','Ouenzé','Bifouti','Château d''eau Sud','Rond-point Mouhoumi','La Poudrière','Total']),
  ('Zone B', 1500, 'Le jour même', 2, 'orange', array['Kinsoundi','PK','Massina','Talangaï','Mpila','Moukondo','La Base','Mfilou','Mikalou','Petit Chose','Matour','La Tiémé','Kingouari']),
  ('Zone C', 2000, 'Le jour même', 3, 'red', array['Massengo','Kombo','Manianga','Madibou','Makabandilou','Rage','Ngamakosso','Sadelmi','Château d''eau Nord','Lycée','Soprogie'])
on conflict (name) do update set fee = excluded.fee, neighborhoods = excluded.neighborhoods, color = excluded.color, sort_order = excluded.sort_order, is_active = true;

-- Un quartier ne peut appartenir qu'à une seule zone active
create or replace function private.myra_zone_check() returns trigger language plpgsql set search_path = '' as $$
declare v_dup text;
begin
  new.neighborhoods := array(select distinct on (private.myra_norm(x)) trim(x) from unnest(coalesce(new.neighborhoods, '{}')) x where trim(x) <> '' order by private.myra_norm(x));
  if new.is_active then
    select n into v_dup from unnest(new.neighborhoods) n
     where exists (select 1 from public.delivery_zones z, unnest(z.neighborhoods) m where z.id <> new.id and z.name <> new.name and z.is_active and private.myra_norm(m) = private.myra_norm(n)) limit 1;
    if v_dup is not null then raise exception 'Le quartier « % » appartient déjà à une autre zone.', v_dup; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_zone_check on public.delivery_zones;
create trigger trg_myra_zone_check before insert or update on public.delivery_zones for each row execute function private.myra_zone_check();

-- Calcul des frais pour un quartier (ou le nom d'une zone)
create or replace function private.myra_delivery_quote(p_area text)
returns table (zone_id uuid, zone_name text, area text, fee numeric, delay text) language sql stable set search_path = '' as $$
  select z.id, z.name, coalesce((select n from unnest(z.neighborhoods) n where private.myra_norm(n) = private.myra_norm(p_area) limit 1), z.name), z.fee, z.delay
    from public.delivery_zones z
   where z.is_active and private.myra_norm(p_area) <> ''
     and (private.myra_norm(z.name) = private.myra_norm(p_area) or exists (select 1 from unnest(z.neighborhoods) n where private.myra_norm(n) = private.myra_norm(p_area)))
   order by z.sort_order limit 1;
$$;

-- 2. Retrait en boutique
alter table public.customer_orders add column if not exists fulfillment text not null default 'delivery';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_orders_fulfillment_check') then
    alter table public.customer_orders add constraint customer_orders_fulfillment_check check (fulfillment in ('delivery','pickup'));
  end if;
end $$;
alter table public.shop_settings add column if not exists pickup_enabled boolean not null default true;
alter table public.shop_settings add column if not exists pickup_address text;

-- 3. Catalogue public : zones avec leurs quartiers + retrait
create or replace function public.get_public_catalog()
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'shop', (select jsonb_build_object('open', s.is_open, 'headline', s.headline, 'intro', s.intro, 'delivery', s.delivery_info, 'min_order', s.min_order, 'whatsapp', s.whatsapp,
              'hero_image', s.hero_image_url, 'announcement', s.announcement, 'hours', s.hours, 'facebook', s.facebook_url, 'instagram', s.instagram_url, 'tiktok', s.tiktok_url,
              'momo_code', s.momo_code, 'momo_number', s.momo_number, 'momo_name', s.momo_name, 'momo_instructions', s.momo_instructions, 'airtel_code', s.airtel_code,
              'cash_on_delivery', s.accept_cash_on_delivery, 'free_delivery_from', s.free_delivery_from,
              'pickup', s.pickup_enabled, 'pickup_address', coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1))) from public.shop_settings s limit 1),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone, 'email', cs.email, 'address', cs.address, 'currency', coalesce(cs.currency_label, 'FCFA')) from public.company_settings cs order by cs.created_at limit 1),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('name', z.name, 'fee', z.fee, 'delay', z.delay, 'color', z.color, 'areas', to_jsonb(z.neighborhoods)) order by z.sort_order, z.name) from public.delivery_zones z where z.is_active), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
                              'image', (select p.image_url from public.products p where p.category_id = c.id and p.is_active and p.image_url is not null order by p.stock_quantity desc limit 1),
                              'count', (select count(*) from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)) order by c.name)
                            from public.product_categories c where exists (select 1 from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description, 'unit', p.unit, 'price', p.sale_price, 'image', p.image_url,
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

-- 4. Commande en ligne : frais calculés par le serveur (jamais par le navigateur), retrait possible
drop function if exists public.place_public_order(text, text, text, text, text, date, text, jsonb, text, text, text, text, text, uuid);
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
  if v_pay not in ('cash_on_delivery','mtn_momo','airtel_money') then raise exception 'Mode de paiement invalide.'; end if;
  if v_pay = 'cash_on_delivery' and not coalesce(v_shop.accept_cash_on_delivery, true) then raise exception 'Le paiement à la livraison n''est pas disponible : payez par Mobile Money.'; end if;
  if v_pay = 'mtn_momo' and coalesce(v_shop.momo_code, '') = '' then raise exception 'Le paiement MTN MoMo n''est pas disponible.'; end if;
  if v_pay = 'airtel_money' and coalesce(v_shop.airtel_code, '') = '' then raise exception 'Le paiement Airtel Money n''est pas disponible.'; end if;
  if v_pay <> 'cash_on_delivery' then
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

-- 5. Suivi public de commande : mode de remise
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
    'requested_delivery_at', o.requested_delivery_at, 'delivery_zone', o.delivery_zone, 'delivery_address', o.delivery_address, 'fulfillment', o.fulfillment,
    'pickup_address', case when o.fulfillment = 'pickup' then (select coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1)) from public.shop_settings s limit 1) end,
    'customer', split_part(coalesce(o.full_name, ''), ' ', 1),
    'subtotal', o.subtotal, 'discount', o.discount, 'delivery_fee', o.delivery_fee, 'total', o.total,
    'sale_status', v_sale_status, 'paid', v_paid,
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', i.product_name, 'unit', i.unit, 'quantity', i.quantity, 'price', i.unit_price, 'total', i.line_total,
                        'image', (select p.image_url from public.products p where p.id = i.product_id))) from public.customer_order_items i where i.order_id = o.id), '[]'::jsonb),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone, 'currency', coalesce(cs.currency_label, 'FCFA')) from public.company_settings cs order by cs.created_at limit 1),
    'whatsapp', (select s2.whatsapp from public.shop_settings s2 limit 1));
end $function$;

-- 6. Écran livreur : les commandes retirées sur place n'y apparaissent pas
create or replace function public.get_deliveries(p_scope text default 'mine'::text)
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_role text := private.current_staff_role(); v_all boolean;
begin
  if v_role is null then raise exception 'Accès refusé.'; end if;
  v_all := p_scope = 'all' and v_role in ('owner','admin','manager','sales','employee');
  return coalesce((select jsonb_agg(x order by x->>'sort') from (
    select jsonb_build_object('id', o.id, 'order_number', o.order_number, 'status', o.status, 'total', o.total, 'delivery_fee', o.delivery_fee,
      'address', o.delivery_address, 'zone', o.delivery_zone, 'requested', o.requested_delivery_at, 'notes', o.notes,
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
