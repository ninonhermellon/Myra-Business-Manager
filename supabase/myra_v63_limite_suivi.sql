-- V63 : limite d'essais sur le suivi public d'une commande (numéro + 8 derniers chiffres du téléphone).
-- Au plus 5 essais ratés par commande et 20 par adresse réseau en 15 minutes ; au-delà : « Trop d'essais ».
-- Un essai raté renvoie {"error": "..."} au lieu d'une erreur, pour que l'essai reste compté.
-- Aucune donnée existante n'est modifiée.
create table if not exists private.public_lookup_attempts (
  id bigserial primary key,
  order_key text not null,
  ip text not null default '',
  at timestamptz not null default now()
);
create index if not exists public_lookup_attempts_order_at on private.public_lookup_attempts (order_key, at);
create index if not exists public_lookup_attempts_ip_at on private.public_lookup_attempts (ip, at);
revoke all on private.public_lookup_attempts from public, anon, authenticated;

create or replace function private.myra_client_ip() returns text language sql stable set search_path to '' as $$
  select coalesce(trim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1)), '')
$$;

create or replace function private.myra_lookup_blocked(p_number text) returns boolean language sql stable security definer set search_path to '' as $$
  select (select count(*) from private.public_lookup_attempts a where a.order_key = upper(trim(coalesce(p_number, ''))) and a.at > now() - interval '15 minutes') >= 5
      or (private.myra_client_ip() <> '' and (select count(*) from private.public_lookup_attempts a where a.ip = private.myra_client_ip() and a.at > now() - interval '15 minutes') >= 20)
$$;

create or replace function private.myra_lookup_failed(p_number text) returns void language plpgsql security definer set search_path to '' as $$
begin
  insert into private.public_lookup_attempts (order_key, ip) values (upper(trim(coalesce(p_number, ''))), private.myra_client_ip());
  delete from private.public_lookup_attempts where at < now() - interval '1 day';
end $$;
revoke all on function private.myra_lookup_failed(text), private.myra_lookup_blocked(text), private.myra_client_ip() from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_order(p_number text, p_phone text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
declare o record; v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8); v_sale_status text; v_paid numeric;
begin
  if length(v_digits) < 8 or length(trim(coalesce(p_number, ''))) < 4 then raise exception 'Indiquez le numéro de commande et votre téléphone.'; end if;
  if private.myra_lookup_blocked(p_number) then raise exception 'Trop d’essais. Réessayez dans 15 minutes.'; end if;
  select co.*, c.full_name, c.phone as cphone into o from public.customer_orders co left join public.customers c on c.id = co.customer_id
   where upper(co.order_number) = upper(trim(p_number));
  if not found or right(regexp_replace(coalesce(o.cphone, ''), '\D', '', 'g'), 8) <> v_digits then
    perform private.myra_lookup_failed(p_number);
    return jsonb_build_object('error', 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.');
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

CREATE OR REPLACE FUNCTION public.get_public_tracking(p_number text, p_phone text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
declare o record; v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8);
        v_driver jsonb; v_dist int;
begin
  if length(v_digits) < 8 or length(trim(coalesce(p_number, ''))) < 4 then raise exception 'Indiquez le numéro de commande et votre téléphone.'; end if;
  if private.myra_lookup_blocked(p_number) then raise exception 'Trop d’essais. Réessayez dans 15 minutes.'; end if;
  select co.order_number, co.status, co.fulfillment, co.driver_id, co.delivery_lat, co.delivery_lng, co.out_for_delivery_at, c.phone as cphone
    into o from public.customer_orders co left join public.customers c on c.id = co.customer_id
   where upper(co.order_number) = upper(trim(p_number));
  if not found or right(regexp_replace(coalesce(o.cphone, ''), '\D', '', 'g'), 8) <> v_digits then
    perform private.myra_lookup_failed(p_number);
    return jsonb_build_object('error', 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.');
  end if;
  if o.status = 'out_for_delivery' and o.fulfillment = 'delivery' and o.driver_id is not null then
    select jsonb_build_object('lat', dl.lat, 'lng', dl.lng, 'accuracy', dl.accuracy, 'heading', dl.heading, 'speed', dl.speed,
             'updated_at', dl.updated_at, 'age_s', greatest(0, floor(extract(epoch from now() - dl.updated_at)))::int,
             'name', split_part(coalesce(pr.full_name, ''), ' ', 1)),
           private.myra_distance_m(dl.lat, dl.lng, o.delivery_lat, o.delivery_lng)
      into v_driver, v_dist
      from public.driver_locations dl left join public.profiles pr on pr.id = dl.profile_id
     where dl.profile_id = o.driver_id and dl.sharing and dl.updated_at > now() - interval '20 minutes';
    if v_driver is not null then
      v_driver := v_driver || jsonb_build_object('distance_m', v_dist,
        'eta_min', case when v_dist is not null then greatest(1, ceil(v_dist * 1.35 / 5.0 / 60.0))::int end);
    end if;
  end if;
  return jsonb_build_object(
    'number', o.order_number, 'status', o.status, 'fulfillment', o.fulfillment, 'now', now(), 'out_at', o.out_for_delivery_at,
    'destination', case when o.fulfillment = 'delivery' and o.delivery_lat is not null then jsonb_build_object('lat', o.delivery_lat, 'lng', o.delivery_lng) end,
    'shop', case when o.fulfillment = 'pickup' then (select case when s.shop_lat is not null then jsonb_build_object('lat', s.shop_lat, 'lng', s.shop_lng) end from public.shop_settings s limit 1) end,
    'driver', v_driver,
    'poll_after', case when o.status = 'out_for_delivery' then 10 when o.status in ('delivered','cancelled','converted') then 0 else 60 end);
end $function$;

CREATE OR REPLACE FUNCTION public.get_public_order_payment(p_number text, p_phone text)
 RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO ''
AS $function$
declare r jsonb;
begin
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 8 then return null; end if;
  if private.myra_lookup_blocked(p_number) then raise exception 'Trop d’essais. Réessayez dans 15 minutes.'; end if;
  select jsonb_build_object('method', o.payment_method, 'status', o.payment_status, 'delivery_fee', o.delivery_fee, 'zone', o.delivery_zone,
           'saspay', (select case when coalesce(s.saspay_enabled, false) then to_jsonb(s.saspay_methods) else '[]'::jsonb end from public.shop_settings s limit 1),
           'online', (select jsonb_build_object('status', sp.status, 'method', coalesce(sp.method, sp.method_requested), 'at', sp.created_at)
                        from public.saspay_payments sp where sp.order_id = o.id order by sp.created_at desc limit 1))
    into r
    from public.customer_orders o join public.customers c on c.id = o.customer_id
   where o.order_number = upper(trim(p_number))
     and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8)
   limit 1;
  if r is null then perform private.myra_lookup_failed(p_number); end if;
  return r;
end $function$;

CREATE OR REPLACE FUNCTION public.set_order_location(p_number text, p_phone text, p_lat numeric, p_lng numeric)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare o record;
begin
  if p_lat is null or p_lng is null or p_lat not between -6 and 5 or p_lng not between 10 and 20 then raise exception 'Position hors du Congo : réessayez.'; end if;
  if private.myra_lookup_blocked(p_number) then raise exception 'Trop d’essais. Réessayez dans 15 minutes.'; end if;
  select co.id, co.status, c.phone into o from public.customer_orders co left join public.customers c on c.id = co.customer_id where upper(co.order_number) = upper(trim(coalesce(p_number, '')));
  if not found or right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 8) <> right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8) then
    perform private.myra_lookup_failed(p_number);
    return false;
  end if;
  if o.status in ('delivered','cancelled','converted') then raise exception 'Cette commande est déjà clôturée.'; end if;
  update public.customer_orders set delivery_lat = round(p_lat, 6), delivery_lng = round(p_lng, 6), delivery_geo_at = now() where id = o.id;
  return true;
end $function$;
