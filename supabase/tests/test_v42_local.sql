\set ON_ERROR_STOP 0
\pset format unaligned
\pset tuples_only on
begin;
update public.shop_settings set is_open = true, min_order = 0, free_delivery_from = null, accept_cash_on_delivery = true, pickup_enabled = true;
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-4200-0000-0000-000000000001', 'Marinade 250 g', 'pot', 2500, 900, 20, true);
set local role anon;
select 'livraison Bacongo', public.place_public_order('Grâce Test','06 812 34 51','','Rue 12','bacongo', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":2}]'::jsonb) - 'order_number';
select 'livraison Château d''eau Nord', public.place_public_order('Paul Test','06 812 34 52','','Rue 3','Chateau d eau nord', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb) ->> 'delivery_fee';
select 'livraison Talangaï', public.place_public_order('Rita Test','06 812 34 53','','Rue 4','Talangaï', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb) ->> 'zone';
select 'retrait', public.place_public_order('Marc Test','06 812 34 54','','', '', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb, p_fulfillment => 'pickup') - 'order_number';
select 'autre quartier', public.place_public_order('Léa Test','06 812 34 55','','Rue 9','Autre : Djiri', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb) ->> 'fee_to_confirm';
savepoint a; select 'quartier inconnu', public.place_public_order('Zoé Test','06 812 34 56','','Rue 9','Djiri', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb); rollback to a;
savepoint a; select 'livraison sans adresse', public.place_public_order('Zoé Test','06 812 34 57','','','Bacongo', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb); rollback to a;
reset role;
select 'commandes', string_agg(fulfillment || '|' || coalesce(delivery_zone,'-') || '|' || delivery_fee || '|' || total, ' ; ' order by order_number) from public.customer_orders where order_number like 'WEB-%' and created_at > now() - interval '1 minute';
select 'note retrait', notes like '%récupérer%' and notes like '%Paiement au retrait%' from public.customer_orders where fulfillment = 'pickup' and created_at > now() - interval '1 minute';
update public.shop_settings set free_delivery_from = 4000;
set local role anon;
select 'livraison offerte dès 4000', public.place_public_order('Ines Test','06 812 34 58','','Rue 1','Kombo', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":2}]'::jsonb) ->> 'delivery_fee';
reset role;
update public.shop_settings set pickup_enabled = false;
set local role anon;
savepoint a; select public.place_public_order('Marc Test','06 812 34 59','','', '', null, null, '[{"product_id":"bbbbbbbb-4200-0000-0000-000000000001","quantity":1}]'::jsonb, p_fulfillment => 'pickup'); rollback to a;
select 'catalogue public : zones', jsonb_array_length(public.get_public_catalog()->'zones'), public.get_public_catalog()->'zones'->0->'areas'->>0, public.get_public_catalog()->'shop'->>'pickup';
reset role;
savepoint a; insert into public.delivery_zones (name, fee, neighborhoods) values ('Zone D', 3000, array['Djiri','Bacongo']); rollback to a;
insert into public.delivery_zones (name, fee, neighborhoods) values ('Zone D', 3000, array['Djiri','djiri ','Kintélé']);
select 'zone D sans doublon', array_to_string(neighborhoods, ',') from public.delivery_zones where name = 'Zone D';
select 'Djiri après ajout', fee from private.myra_delivery_quote('DJIRI');
rollback;
