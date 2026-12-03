-- Test local de la V49 (frais de livraison hors caisse). À lancer sur une COPIE de la base locale :
--   createdb -T v30 v49test && psql -d v49test -f supabase/tests/test_v49_local.sql
-- Tout se passe dans une transaction annulée à la fin.
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
begin;
-- Fidélité comme en production (la base locale n'a qu'une table simplifiée)
drop table if exists public.loyalty_accounts cascade;
create table public.loyalty_accounts (id uuid primary key default gen_random_uuid(), customer_id uuid unique not null, points_balance bigint not null default 0 check (points_balance >= 0),
  lifetime_points_earned bigint not null default 0 check (lifetime_points_earned >= 0), amount_carry numeric(14,2) not null default 0 check (amount_carry >= 0 and amount_carry < 1000), created_at timestamptz default now(), updated_at timestamptz default now());
create table public.loyalty_transactions (id uuid primary key default gen_random_uuid(), customer_id uuid not null, payment_id uuid, sale_id uuid, transaction_type text not null check (transaction_type in ('earn','redeem','adjustment')),
  points bigint not null, amount_basis numeric, description text, created_at timestamptz default now());
create or replace function public.award_loyalty_points_from_payment() returns trigger language plpgsql security definer set search_path to '' as $$
declare v_customer_id uuid; v_sale_status text; v_old_carry numeric(14,2); v_new_carry numeric(14,2); v_points bigint;
begin
  if new.direction <> 'incoming' or new.sale_id is null or new.amount <= 0 then return new; end if;
  select s.customer_id, s.status into v_customer_id, v_sale_status from public.sales s where s.id = new.sale_id;
  if v_customer_id is null or v_sale_status in ('draft','cancelled') then return new; end if;
  insert into public.loyalty_accounts(customer_id) values (v_customer_id) on conflict (customer_id) do nothing;
  select amount_carry into v_old_carry from public.loyalty_accounts where customer_id = v_customer_id for update;
  v_points := floor((coalesce(v_old_carry,0) + new.amount) / 1000); v_new_carry := mod(coalesce(v_old_carry,0) + new.amount, 1000);
  update public.loyalty_accounts set points_balance = points_balance + v_points, lifetime_points_earned = lifetime_points_earned + v_points, amount_carry = v_new_carry where customer_id = v_customer_id;
  if v_points > 0 then insert into public.loyalty_transactions(customer_id,payment_id,sale_id,transaction_type,points,amount_basis,description) values (v_customer_id,new.id,new.sale_id,'earn',v_points,new.amount,'Points gagnés'); end if;
  return new;
end $$;
create trigger trg_award_loyalty_points_from_payment after insert on public.payments for each row execute function public.award_loyalty_points_from_payment();
do $$ begin if not exists (select 1 from pg_trigger where tgname = 'trg_validate_sale_before_confirmation') then
  create trigger trg_validate_sale_before_confirmation before update on public.sales for each row execute function public.validate_sale_before_confirmation(); end if; end $$;

-- Données « avant V49 » : une vente livrée dont le total et l'encaissement incluent 1 500 FCFA de livraison
insert into public.cash_accounts (id, name, account_type, opening_balance, current_balance, is_active) values ('cccccccc-4900-0000-0000-000000000001', 'Caisse principale', 'cash', 0, 0, true);
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-4900-0000-0000-000000000001', 'Poulet DG', 'plat', 3000, 1200, 50, true);
insert into public.customers (id, full_name, phone) values ('dddddddd-4900-0000-0000-000000000001', 'Awa Test', '+242060000001');
insert into public.loyalty_accounts (customer_id, points_balance, lifetime_points_earned, amount_carry) values ('dddddddd-4900-0000-0000-000000000001', 0, 0, 0);
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4900-0000-0000-000000000001', 'VTE-T4900-1', 'dddddddd-4900-0000-0000-000000000001', now(), 'draft', 6000, 0, 1500, 7500, 0);
reset role;
alter table public.sales disable trigger user;
update public.sales set total = 7500 where id = 'eeeeeeee-4900-0000-0000-000000000001';
alter table public.sales enable trigger user;
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4900-0000-0000-000000000001', 'bbbbbbbb-4900-0000-0000-000000000001', 2, 3000, 0, 6000);
alter table public.sales disable trigger user;
update public.sales set status = 'confirmed' where id = 'eeeeeeee-4900-0000-0000-000000000001';
alter table public.sales enable trigger user;
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select 'avant : encaissement 7 500', (public.register_sale_payment('eeeeeeee-4900-0000-0000-000000000001', 'cccccccc-4900-0000-0000-000000000001', 7500, 'cash', gen_random_uuid()))->>'amount_paid';
reset role;
select 'avant : caisse / points / reste', current_balance, (select points_balance || ' pts, reste ' || amount_carry from public.loyalty_accounts where customer_id = 'dddddddd-4900-0000-0000-000000000001') from public.cash_accounts where id = 'cccccccc-4900-0000-0000-000000000001';
insert into public.customer_orders (id, order_number, customer_id, order_date, delivery_fee, subtotal, discount, total, status, fulfillment, delivery_address)
values ('aaaaaaaa-4900-0000-0000-000000000001', 'CMD-T4900-1', 'dddddddd-4900-0000-0000-000000000001', now(), 1000, 3000, 0, 4000, 'confirmed', 'delivery', 'Moungali');
insert into public.customer_order_items (order_id, product_id, product_name, unit, quantity, unit_price, line_total) values ('aaaaaaaa-4900-0000-0000-000000000001', 'bbbbbbbb-4900-0000-0000-000000000001', 'Poulet DG', 'plat', 1, 3000, 3000);

-- Migration (deux fois : elle doit être idempotente)
\i supabase/myra_v49_frais_livraison.sql
\i supabase/myra_v49_frais_livraison.sql

select '1. vente corrigée : total / encaissé / statut', total || ' / ' || amount_paid || ' / ' || status, total = 6000 and amount_paid = 6000 and status = 'paid' from public.sales where id = 'eeeeeeee-4900-0000-0000-000000000001';
select '2. paiement ramené à 6 000', amount, amount = 6000 from public.payments where sale_id = 'eeeeeeee-4900-0000-0000-000000000001';
select '3. mouvement de caisse 6 000', amount, amount = 6000 from public.cash_transactions where source_id = (select id from public.payments where sale_id = 'eeeeeeee-4900-0000-0000-000000000001');
select '4. caisse : 1 500 retirés une seule fois', current_balance, current_balance = 6000 from public.cash_accounts where id = 'cccccccc-4900-0000-0000-000000000001';
select '5. fidélité : 7 → 6 points, reste 0', points_balance || ' / ' || lifetime_points_earned || ' / ' || amount_carry, points_balance = 6 and lifetime_points_earned = 6 and amount_carry = 0 from public.loyalty_accounts where customer_id = 'dddddddd-4900-0000-0000-000000000001';
select '6. fidélité : une seule correction −1', count(*), sum(points), count(*) = 1 and sum(points) = -1 from public.loyalty_transactions where transaction_type = 'adjustment';
select '7. sauvegarde', count(*), bool_and(old_total = 7500 and new_total = 6000 and payment_old_amount = 7500 and loyalty_done and loyalty_points_removed = 1) from private.myra_v49_shipping_fix;
select '8. commande : total hors livraison', total, total = 3000 from public.customer_orders where id = 'aaaaaaaa-4900-0000-0000-000000000001';
select '9. ancienne règle remplacée', string_agg(conname, ','), bool_and(conname <> 'customer_orders_total_consistency') from pg_constraint where conrelid = 'public.customer_orders'::regclass and conname like 'customer_orders_total_%' and conname <> 'customer_orders_total_check';
select '10. outil temporaire supprimé', to_regprocedure('private.myra_v49_patch(regprocedure,text,text)') is null;

set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
-- Nouvelle vente envoyée par une ANCIENNE version (total = produits + livraison) : ramenée au prix des produits
insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4900-0000-0000-000000000002', 'VTE-T4900-2', 'dddddddd-4900-0000-0000-000000000001', now(), 'draft', 3000, 0, 2000, 5000, 0);
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4900-0000-0000-000000000002', 'bbbbbbbb-4900-0000-0000-000000000001', 1, 3000, 0, 3000);
select '11. ancienne version : total ramené à 3 000', total, total = 3000 from public.sales where id = 'eeeeeeee-4900-0000-0000-000000000002';
update public.sales set status = 'confirmed' where id = 'eeeeeeee-4900-0000-0000-000000000002';
select '12. ancienne version : paiement 5 000 → 3 000 encaissés', (public.register_sale_payment('eeeeeeee-4900-0000-0000-000000000002', 'cccccccc-4900-0000-0000-000000000001', 5000, 'cash', gen_random_uuid()))->>'amount_paid' = '3000.00';
select '13. caisse : +3 000 seulement', current_balance, current_balance = 9000 from public.cash_accounts where id = 'cccccccc-4900-0000-0000-000000000001';
-- Nouvelle vente normale (nouvelle version) : total = produits, livraison à part
insert into public.sales (id, sale_number, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4900-0000-0000-000000000003', 'VTE-T4900-3', now(), 'draft', 3000, 500, 1000, 2500, 0);
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4900-0000-0000-000000000003', 'bbbbbbbb-4900-0000-0000-000000000001', 1, 3000, 0, 3000);
update public.sales set status = 'confirmed' where id = 'eeeeeeee-4900-0000-0000-000000000003';
select '14. vente avec remise et livraison confirmée', status, total = 2500 from public.sales where id = 'eeeeeeee-4900-0000-0000-000000000003';
savepoint a;
select '15. paiement au-delà du prix des produits refusé'; select public.register_sale_payment('eeeeeeee-4900-0000-0000-000000000003', 'cccccccc-4900-0000-0000-000000000001', 3000, 'cash', gen_random_uuid());
rollback to a;
-- Total incohérent refusé à la confirmation
insert into public.sales (id, sale_number, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4900-0000-0000-000000000004', 'VTE-T4900-4', now(), 'draft', 3000, 0, 0, 3700, 0);
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4900-0000-0000-000000000004', 'bbbbbbbb-4900-0000-0000-000000000001', 1, 3000, 0, 3000);
savepoint b;
select '16. total incohérent refusé'; update public.sales set status = 'confirmed' where id = 'eeeeeeee-4900-0000-0000-000000000004';
rollback to b;
-- Commande → vente : prix des produits, livraison en information
select public.convert_customer_order_to_sale('aaaaaaaa-4900-0000-0000-000000000001') is not null;
select '17. conversion : total 3 000, livraison 1 000 notée', total || ' / ' || shipping_fee, total = 3000 and shipping_fee = 1000 and notes like '%payés directement au livreur%' from public.sales where order_id = 'aaaaaaaa-4900-0000-0000-000000000001';
-- Commande saisie avec l'ancienne formule : ramenée au prix des produits
insert into public.customer_orders (id, order_number, order_date, delivery_fee, subtotal, discount, total, status, fulfillment) values ('aaaaaaaa-4900-0000-0000-000000000002', 'CMD-T4900-2', now(), 1500, 6000, 1000, 6500, 'confirmed', 'delivery');
select '18. ancienne formule de commande corrigée', total, total = 5000 from public.customer_orders where id = 'aaaaaaaa-4900-0000-0000-000000000002';
savepoint c;
select '19. total de commande faux refusé'; insert into public.customer_orders (id, order_number, order_date, delivery_fee, subtotal, discount, total, status, fulfillment) values (gen_random_uuid(), 'CMD-T4900-X', now(), 0, 6000, 0, 6100, 'confirmed', 'delivery');
rollback to c;
-- Livreur : il ne remet que le prix des produits
savepoint d;
select '20. livreur : 6 500 refusés (livraison incluse)'; select public.update_delivery('aaaaaaaa-4900-0000-0000-000000000002', 'delivered', 6500);
rollback to d;
select '21. livreur : 5 000 acceptés', public.update_delivery('aaaaaaaa-4900-0000-0000-000000000002', 'delivered', 5000)->>'status' = 'delivered';
select '22. coût des livraisons : plus de « gain »', public.get_delivery_costs(current_date - 1, current_date + 1) ->> 'margin' is null,
       (public.get_delivery_costs(current_date - 1, current_date + 1) ->> 'deliveries')::int >= 3, public.get_delivery_costs(current_date - 1, current_date + 1) ->> 'fees';
select '23. comptabilité : aucun produit 706 Livraison', count(*) = 0 from public.get_accounting_journal(current_date - 1, current_date + 1) where account = '706';
select '24. comptabilité : vente 1 au compte 702 = 6 000', sum(credit) = 6000 from public.get_accounting_journal(current_date - 1, current_date + 1) where account = '702' and source = 'sale:eeeeeeee-4900-0000-0000-000000000001';
select '25. comptabilité équilibrée', sum(debit) = sum(credit) from public.get_accounting_journal(current_date - 1, current_date + 1);
reset role;
update public.sales set receipt_token = 'abcdefabcdefabcdefabcdefabcdef12' where id = 'eeeeeeee-4900-0000-0000-000000000001';
select '26. reçu en ligne : livraison à part', public.get_public_receipt('abcdefabcdefabcdefabcdefabcdef12') ->> 'shipping', (public.get_public_receipt('abcdefabcdefabcdefabcdefabcdef12') ->> 'total')::numeric = 6000;
select '27. rapport du mois : CA sans livraison, livraisons comptées', private.myra_build_monthly_report(date_trunc('month', now())::date) is not null;
select '27b.', (data->>'revenue')::numeric, (data->>'deliveries')::int, (data->>'delivery_fees')::numeric from public.monthly_reports where month = date_trunc('month', now())::date;
select '28. boutique : total sans livraison', position('total = v_sub - v_disc,' in prosrc) > 0 and position('v_sub - v_disc + v_fee' in prosrc) = 0 from pg_proc where proname = 'place_public_order';
select '29. message client : livraison à régler au livreur', position('à régler au livreur' in prosrc) > 0 from pg_proc where proname = 'myra_order_messages';
select '30. abonnements : total sans livraison', position('total = v_sub where' in prosrc) > 0 from pg_proc where proname = 'generate_due_recurring_orders';
rollback;
