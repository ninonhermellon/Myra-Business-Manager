-- LSM Business Manager V56 — Suivi GPS des livraisons en temps réel (100 % gratuit)
--
-- Carte : Leaflet (logiciel libre, hébergé avec l'application, aucun compte) + fonds de carte OpenStreetMap
--         (gratuit, attribution affichée). Temps réel : Supabase (Realtime + fonctions SQL), compris dans l'offre gratuite.
--         Aucune clé d'API, aucun service payant. Google Maps reste utilisé seulement par lien (navigation GPS du livreur),
--         ce qui est gratuit.
--
-- Ce que fait cette migration (rejouable, additive, aucune donnée supprimée) :
--   1. driver_locations : vitesse et cap (direction) du livreur, en plus de la position existante (V48).
--   2. driver_location_points : historique du trajet (trace), rempli automatiquement par un déclencheur :
--      au plus un point toutes les 5 s, et à l'arrêt (moins de 10 m) un point par minute. Conservé 30 jours.
--   3. push_driver_position : envoi de la position par le téléphone du livreur (membre actif de l'équipe, position au
--      Congo, précision suffisante, cadence limitée). update_driver_location (V48) reste inchangée et continue de
--      fonctionner pour les téléphones qui n'ont pas encore la nouvelle version.
--   4. get_live_map : « Carte en direct » de la direction (livreurs, traces, commandes à livrer, boutique).
--   5. get_public_tracking : suivi du client (numéro de commande + téléphone, même contrôle que get_public_order).
--      Le client voit la position du livreur seulement pendant que SA commande est « En route » et que le livreur
--      partage sa position (mise à jour de moins de 20 min). Jamais la trace : elle montrerait les autres clients.
--   6. shop_settings : position de la boutique (point de départ sur les cartes de l'équipe ; montrée au client
--      seulement pour un retrait sur place, dont l'adresse lui est déjà communiquée).
--   7. Droits (RLS) — modification justifiée : la lecture de driver_locations était ouverte à tous les livreurs
--      (chacun voyait la position des autres). Avec le temps réel, chaque livreur recevrait en direct les positions
--      de ses collègues. Nouvelle règle : direction (propriétaire, administrateur, gérant, vendeur) = toutes les
--      positions ; tout autre membre de l'équipe = seulement la sienne. L'écriture (propriétaire, administrateur)
--      ne change pas. Aucun écran ne lisait cette table directement (tout passe par des fonctions).
--   8. Temps réel : driver_locations est ajoutée à la publication supabase_realtime (les règles RLS ci-dessus
--      s'appliquent aussi aux messages temps réel).
--   9. pg_cron : chaque nuit, effacement des points de plus de 30 jours et arrêt du partage oublié (> 6 h sans
--      nouvelle position).
--
-- Remarque : si myra_v48b_messages_paiements_gps.sql est rejouée un jour, rejouez ensuite ce fichier
-- (elle recrée l'ancienne règle de lecture plus large).

-- 1. Vitesse et cap ---------------------------------------------------------------------------------------------
alter table public.driver_locations add column if not exists speed numeric(6,2);      -- m/s
alter table public.driver_locations add column if not exists heading numeric(5,1);    -- degrés, 0 = nord

-- 2. Trace du trajet ---------------------------------------------------------------------------------------------
create table if not exists public.driver_location_points (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  lat numeric(9,6) not null,
  lng numeric(9,6) not null,
  accuracy numeric(8,1),
  speed numeric(6,2),
  heading numeric(5,1),
  recorded_at timestamptz not null default now()
);
create index if not exists driver_location_points_profile_idx on public.driver_location_points (profile_id, recorded_at desc);
create index if not exists driver_location_points_recorded_idx on public.driver_location_points (recorded_at);
alter table public.driver_location_points enable row level security;
revoke all on public.driver_location_points from anon, authenticated;
grant select on public.driver_location_points to authenticated;      -- lecture seule ; l'écriture passe par le déclencheur
drop policy if exists driver_location_points_v56_read on public.driver_location_points;
create policy driver_location_points_v56_read on public.driver_location_points for select to authenticated
  using ((select private.current_staff_role()) in ('owner','admin','manager','sales')
         or ((select private.current_staff_role()) is not null and profile_id = (select auth.uid())));

create or replace function private.myra_gps_trail() returns trigger
language plpgsql security definer set search_path = '' as $$
declare l record;
begin
  if not new.sharing then return new; end if;
  if tg_op = 'UPDATE' and old.sharing and new.lat = old.lat and new.lng = old.lng then return new; end if;
  select lat, lng, recorded_at into l from public.driver_location_points
   where profile_id = new.profile_id order by recorded_at desc, id desc limit 1;
  if found and (l.recorded_at > now() - interval '5 seconds'
                or (l.recorded_at > now() - interval '60 seconds' and private.myra_distance_m(l.lat, l.lng, new.lat, new.lng) < 10)) then
    return new;
  end if;
  insert into public.driver_location_points (profile_id, lat, lng, accuracy, speed, heading, recorded_at)
  values (new.profile_id, new.lat, new.lng, new.accuracy, new.speed, new.heading, now());
  return new;
end $$;
revoke all on function private.myra_gps_trail() from public, anon, authenticated;
drop trigger if exists myra_gps_trail on public.driver_locations;
create trigger myra_gps_trail after insert or update of lat, lng, sharing on public.driver_locations
  for each row execute function private.myra_gps_trail();

-- 3. Envoi de position par le livreur ----------------------------------------------------------------------------
create or replace function public.push_driver_position(p_lat numeric, p_lng numeric, p_accuracy numeric default null,
                                                       p_speed numeric default null, p_heading numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_prev timestamptz; v_prev_sharing boolean; v_en_route int;
begin
  if private.current_staff_role() is null then raise exception 'Accès refusé.'; end if;
  if p_lat is null or p_lng is null or p_lat not between -6 and 5 or p_lng not between 10 and 20 then raise exception 'Position hors du Congo.'; end if;
  -- Position trop imprécise (antenne téléphonique au lieu du GPS) : ignorée pour ne pas tromper le client.
  if p_accuracy is not null and p_accuracy > 1500 then return jsonb_build_object('saved', false, 'reason', 'imprecise'); end if;
  select updated_at, sharing into v_prev, v_prev_sharing from public.driver_locations where profile_id = auth.uid();
  if found and v_prev_sharing and v_prev > now() - interval '3 seconds' then return jsonb_build_object('saved', false, 'reason', 'too_soon'); end if;
  insert into public.driver_locations (profile_id, lat, lng, accuracy, speed, heading, sharing, updated_at)
  values (auth.uid(), round(p_lat, 6), round(p_lng, 6),
          case when p_accuracy is not null then round(greatest(p_accuracy, 0), 1) end,
          case when p_speed between 0 and 90 then round(p_speed, 2) end,
          case when p_heading >= 0 and p_heading < 360 then round(p_heading, 1) end,
          true, now())
  on conflict (profile_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy,
    speed = excluded.speed, heading = excluded.heading, sharing = true, updated_at = now();
  select count(*) into v_en_route from public.customer_orders
   where driver_id = auth.uid() and status = 'out_for_delivery' and fulfillment = 'delivery';
  return jsonb_build_object('saved', true, 'at', now(), 'en_route', v_en_route);
end $$;
revoke all on function public.push_driver_position(numeric, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.push_driver_position(numeric, numeric, numeric, numeric, numeric) to authenticated;

-- 6. Position de la boutique (avant les fonctions qui la lisent) ------------------------------------------------
alter table public.shop_settings add column if not exists shop_lat numeric(9,6);
alter table public.shop_settings add column if not exists shop_lng numeric(9,6);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'shop_settings_shop_geo_chk') then
    alter table public.shop_settings add constraint shop_settings_shop_geo_chk
      check ((shop_lat is null and shop_lng is null) or (shop_lat between -6 and 5 and shop_lng between 10 and 20));
  end if;
end $$;

-- 4. Carte en direct (direction) ---------------------------------------------------------------------------------
create or replace function public.get_live_map(p_trail_minutes int default 120)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_role text := private.current_staff_role(); v_min int := least(greatest(coalesce(p_trail_minutes, 120), 0), 720);
begin
  if coalesce(v_role, '') not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  return jsonb_build_object(
    'now', now(),
    'shop', (select case when s.shop_lat is not null then jsonb_build_object('lat', s.shop_lat, 'lng', s.shop_lng,
               'address', coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1))) end
             from public.shop_settings s limit 1),
    'drivers', coalesce((select jsonb_agg(x.j order by x.live desc, x.name) from (
        select coalesce(d.sharing and d.updated_at > now() - interval '20 minutes', false) as live, p.full_name as name,
          jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role, 'phone', p.phone,
            'lat', d.lat, 'lng', d.lng, 'accuracy', d.accuracy, 'speed', d.speed, 'heading', d.heading,
            'sharing', coalesce(d.sharing, false), 'updated_at', d.updated_at,
            'live', coalesce(d.sharing and d.updated_at > now() - interval '20 minutes', false),
            'en_route', (select count(*) from public.customer_orders o where o.driver_id = p.id and o.status = 'out_for_delivery' and o.fulfillment = 'delivery'),
            'trail', case when v_min > 0 and d.updated_at > now() - make_interval(mins => v_min) then coalesce((
                select jsonb_agg(jsonb_build_array(t.lat, t.lng, floor(extract(epoch from t.recorded_at))::bigint) order by t.recorded_at)
                  from (select pt.lat, pt.lng, pt.recorded_at from public.driver_location_points pt
                         where pt.profile_id = p.id and pt.recorded_at > now() - make_interval(mins => v_min)
                         order by pt.recorded_at desc, pt.id desc limit 500) t), '[]'::jsonb) else '[]'::jsonb end) as j
          from public.profiles p left join public.driver_locations d on d.profile_id = p.id
         where p.is_active and (p.role = 'driver' or d.profile_id is not null)) x), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(y.j order by y.k) from (
        select case o.status when 'out_for_delivery' then '1' when 'ready' then '2' when 'processing' then '3' else '4' end
                 || coalesce(to_char(o.requested_delivery_at, 'YYYYMMDDHH24MI'), '999999999999') as k,
          jsonb_build_object('id', o.id, 'number', o.order_number, 'status', o.status, 'customer', c.full_name, 'phone', c.phone,
            'address', o.delivery_address, 'zone', o.delivery_zone, 'lat', o.delivery_lat, 'lng', o.delivery_lng,
            'driver_id', o.driver_id, 'requested', o.requested_delivery_at, 'out_at', o.out_for_delivery_at) as j
          from public.customer_orders o left join public.customers c on c.id = o.customer_id
         where o.fulfillment = 'delivery' and o.status in ('confirmed','processing','ready','out_for_delivery')
         order by 1 limit 300) y), '[]'::jsonb));
end $$;
revoke all on function public.get_live_map(int) from public, anon;
grant execute on function public.get_live_map(int) to authenticated;

-- 5. Suivi du client ---------------------------------------------------------------------------------------------
create or replace function public.get_public_tracking(p_number text, p_phone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare o record; v_digits text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8);
        v_driver jsonb; v_dist int;
begin
  if length(v_digits) < 8 or length(trim(coalesce(p_number, ''))) < 4 then raise exception 'Indiquez le numéro de commande et votre téléphone.'; end if;
  select co.order_number, co.status, co.fulfillment, co.driver_id, co.delivery_lat, co.delivery_lng, co.out_for_delivery_at, c.phone as cphone
    into o from public.customer_orders co left join public.customers c on c.id = co.customer_id
   where upper(co.order_number) = upper(trim(p_number));
  if not found or right(regexp_replace(coalesce(o.cphone, ''), '\D', '', 'g'), 8) <> v_digits then
    raise exception 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.';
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
      -- Estimation : distance à vol d'oiseau × 1,35 (détours) à 18 km/h de moyenne en ville.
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
end $$;
revoke all on function public.get_public_tracking(text, text) from public;
grant execute on function public.get_public_tracking(text, text) to anon, authenticated;

-- 7. Lecture des positions : direction = toutes, autres membres = la leur ---------------------------------------
drop policy if exists driver_locations_v29_read on public.driver_locations;
drop policy if exists driver_locations_v56_read on public.driver_locations;
create policy driver_locations_v56_read on public.driver_locations for select to authenticated
  using ((select private.current_staff_role()) in ('owner','admin','manager','sales')
         or ((select private.current_staff_role()) is not null and profile_id = (select auth.uid())));

-- 8. Temps réel ----------------------------------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'driver_locations') then
    alter publication supabase_realtime add table public.driver_locations;
  end if;
end $$;

-- 9. Ménage de nuit ----------------------------------------------------------------------------------------------
create or replace function private.myra_gps_housekeeping() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.driver_location_points where recorded_at < now() - interval '30 days';
  update public.driver_locations set sharing = false where sharing and updated_at < now() - interval '6 hours';
end $$;
revoke all on function private.myra_gps_housekeeping() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'myra-gps-menage') then perform cron.unschedule('myra-gps-menage'); end if;
    perform cron.schedule('myra-gps-menage', '40 2 * * *', 'select private.myra_gps_housekeeping()');   -- 3 h 40 à Brazzaville
  end if;
end $$;
