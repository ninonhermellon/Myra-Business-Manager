\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
begin;
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-4800-0000-0000-000000000001', 'Marinade 500 g', 'pot', 1500, 600, 20, true);
insert into public.customers (id, full_name, phone, birth_date) values ('aaaaaaaa-4800-0000-0000-000000000001', 'Awa Nkounkou', '061112233', (now() at time zone 'Africa/Brazzaville')::date - interval '30 years');
insert into public.product_lots (id, product_id, lot_number, production_date, expiry_date, quantity_initial, quantity_remaining) values ('cccccccc-4800-0000-0000-000000000001', 'bbbbbbbb-4800-0000-0000-000000000001', 'L48-01', current_date - 10, current_date + 60, 20, 20);
update public.cash_accounts set is_active = true where name = 'Caisse principale';
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
-- Équipements
insert into public.equipment (id, name, kind, check_temperature, temp_min, temp_max, maintenance_every_days) values ('dddddddd-4800-0000-0000-000000000001', 'Frigo cuisine', 'fridge', true, 0, 4, null), ('dddddddd-4800-0000-0000-000000000002', 'Moto 1', 'vehicle', false, null, null, 90);
insert into public.equipment_events (equipment_id, kind, cost, description, odometer) values ('dddddddd-4800-0000-0000-000000000002', 'fuel', 5000, 'Plein', 1200);
select 'plein → dépense auto', (select count(*) from public.expenses e join public.equipment_events ev on ev.expense_id = e.id where e.amount = 5000), (select odometer from public.equipment where id = 'dddddddd-4800-0000-0000-000000000002');
insert into public.equipment_events (equipment_id, kind, cost, description) values ('dddddddd-4800-0000-0000-000000000002', 'maintenance', 0, 'Vidange');
select 'entretien → prochaine échéance', next_maintenance = current_date + 90 from public.equipment where id = 'dddddddd-4800-0000-0000-000000000002';
insert into public.temperature_logs (equipment_id, reading) values ('dddddddd-4800-0000-0000-000000000001', 3), ('dddddddd-4800-0000-0000-000000000001', 9.5);
select 'températures (ok, anormale)', string_agg(is_ok::text, ',' order by reading) from public.temperature_logs where equipment_id = 'dddddddd-4800-0000-0000-000000000001';
insert into public.cleaning_logs (task_id) select id from public.cleaning_tasks order by sort_order limit 1;
savepoint a; insert into public.cleaning_logs (task_id) select id from public.cleaning_tasks order by sort_order limit 1; rollback to a;
select 'tâches de nettoyage', count(*) from public.cleaning_tasks;
-- Pertes
select 'perte déclarée (valeur)', public.declare_loss('bbbbbbbb-4800-0000-0000-000000000001', 2, 'expired', 'cccccccc-4800-0000-0000-000000000001', 'Date dépassée')->>'value';
select 'stock et lot après perte', (select stock_quantity from public.products where id = 'bbbbbbbb-4800-0000-0000-000000000001'), (select quantity_remaining from public.product_lots where id = 'cccccccc-4800-0000-0000-000000000001'), (select loss_reason from public.product_movements where reference_type = 'loss' limit 1);
savepoint a; select public.declare_loss('bbbbbbbb-4800-0000-0000-000000000001', 200, 'damaged'); rollback to a;
-- Vente + rappel de lot
insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, total, amount_paid, receipt_token) values ('eeeeeeee-4800-0000-0000-000000000001', 'VTE-T48-1', 'aaaaaaaa-4800-0000-0000-000000000001', now() - interval '2 days', 'confirmed', 3000, 0, 3000, 0, 'feedfeedfeedfeedfeedfeedfeedfeed');
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4800-0000-0000-000000000001', 'bbbbbbbb-4800-0000-0000-000000000001', 2, 1500, 0, 3000);
select 'rappel de lot : clients', jsonb_array_length(public.get_lot_customers('cccccccc-4800-0000-0000-000000000001')->'customers'), public.get_lot_customers('cccccccc-4800-0000-0000-000000000001')->'customers'->0->>'name';
-- Liens de paiement
select 'lien sur vente (reste)', public.create_payment_link('Vente VTE-T48-1', null, 'eeeeeeee-4800-0000-0000-000000000001')->>'amount';
select 'encaissement du lien', public.settle_payment_link((select id from public.payment_links where sale_id = 'eeeeeeee-4800-0000-0000-000000000001'), 'mtn_momo', 'MP123')->>'status';
select 'vente soldée + paiement + caisse MoMo', (select status || ' ' || amount_paid from public.sales where id = 'eeeeeeee-4800-0000-0000-000000000001'), (select count(*) from public.payments where sale_id = 'eeeeeeee-4800-0000-0000-000000000001'), (select string_agg(a.name, ',') from public.cash_transactions t join public.cash_accounts a on a.id = t.cash_account_id where t.source_type = 'payment' and t.description like '%VTE-T48-1%');
select 'reçu en file ? (désactivé par défaut)', count(*) from public.customer_messages where kind = 'receipt';
select 'lien libre (acompte)', public.create_payment_link('Acompte traiteur', 25000, null, null, 'aaaaaaaa-4800-0000-0000-000000000001')->>'amount';
select token as acompte from public.payment_links where label = 'Acompte traiteur' \gset
reset role;
set local role anon;
select 'page publique du lien', public.get_payment_link(:'acompte')->>'amount';
select 'référence envoyée', public.submit_payment_link_reference(:'acompte', 'mtn_momo', 'MP2611.1', '061112233')->>'status';
savepoint a; select public.settle_payment_link('00000000-0000-0000-0000-000000000000', 'mtn_momo'); rollback to a;
reset role;
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select 'statut après référence', status from public.payment_links where label = 'Acompte traiteur';
select 'acompte encaissé', public.settle_payment_link((select id from public.payment_links where label = 'Acompte traiteur'), 'mtn_momo')->>'status';
select 'acompte en caisse', count(*) from public.cash_transactions where source_type = 'payment_link';
-- Commande → messages
insert into public.customer_orders (id, order_number, customer_id, order_date, status, subtotal, discount, delivery_fee, total, customer_whatsapp, fulfillment) values ('ffffffff-4800-0000-0000-000000000001', 'WEB-20261203-T48ABC', 'aaaaaaaa-4800-0000-0000-000000000001', now(), 'draft', 3000, 0, 1000, 4000, '061112233', 'delivery');
update public.customer_orders set status = 'confirmed' where id = 'ffffffff-4800-0000-0000-000000000001';
update public.customer_orders set status = 'out_for_delivery', driver_id = '11111111-1111-1111-1111-111111111111' where id = 'ffffffff-4800-0000-0000-000000000001';
update public.customer_orders set status = 'confirmed' where id = 'ffffffff-4800-0000-0000-000000000001';
update public.customer_orders set status = 'out_for_delivery' where id = 'ffffffff-4800-0000-0000-000000000001';
select 'messages de la commande (sans doublon)', string_agg(kind, ',' order by created_at) from public.customer_messages where related_id = 'ffffffff-4800-0000-0000-000000000001';
select 'texte', body from public.customer_messages where kind = 'out_for_delivery' and related_id = 'ffffffff-4800-0000-0000-000000000001';
-- GPS
select public.update_driver_location(-4.2634, 15.2429, 12);
reset role;
set local role anon;
select 'position client', public.set_order_location('WEB-20261203-T48ABC', '06 111 22 33', -4.2700, 15.2500);
savepoint a; select public.set_order_location('WEB-20261203-T48ABC', '0699999999', -4.27, 15.25); rollback to a;
select 'suivi : livreur à', (public.get_public_order('WEB-20261203-T48ABC', '061112233')->'driver'->>'distance_m')::int between 900 and 1200;
reset role;
update public.customer_orders set status = 'delivered', delivered_at = now() where id = 'ffffffff-4800-0000-0000-000000000001';
select 'message livrée avec lien d’avis', body like '%avis.html?t=%' from public.customer_messages where kind = 'delivered';
-- Anniversaire
select 'messages du matin', private.myra_daily_customer_messages();
select 'code anniversaire créé', count(*) from public.promo_campaigns where code like 'ANNIV-%' and max_uses = 1;
select 'message anniversaire', body from public.customer_messages where kind = 'birthday';
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select 'coût des livraisons', public.get_delivery_costs(current_date - 30, current_date) - 'by_vehicle';
select 'marquer envoyé', public.mark_customer_message((select id from public.customer_messages where kind = 'birthday' limit 1), 'sent'), (select status from public.customer_messages where kind = 'birthday' limit 1);
rollback;
