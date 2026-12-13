-- Test local de la V50 (ventes et encaissements hors connexion). À lancer sur une COPIE de la base locale
-- où la V49 est appliquée :
--   createdb -T v49test v50test && psql -d v50test -f supabase/myra_v49_frais_livraison.sql
--   psql -d v50test -f supabase/tests/test_v50_local.sql
-- Tout se passe dans une transaction annulée à la fin. Chaque ligne se termine par t (réussi) ou f (échec).
\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
begin;
insert into public.cash_accounts (id, name, account_type, opening_balance, current_balance, is_active)
select 'cccccccc-5000-0000-0000-000000000001', 'Caisse principale', 'cash', 0, 0, true
where not exists (select 1 from public.cash_accounts where name = 'Caisse principale');
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-5000-0000-0000-000000000001', 'Saka-saka', 'barquette', 3000, 1200, 10, true);
insert into public.customers (id, full_name, phone) values ('dddddddd-5000-0000-0000-000000000001', 'Client Hors Ligne', '+242060000050');
insert into auth.users (id) values ('22222222-5000-0000-0000-000000000002') on conflict do nothing;
insert into public.profiles (id, full_name, role, is_active) values ('22222222-5000-0000-0000-000000000002', 'Livreur test', 'driver', true) on conflict (id) do nothing;

-- Migration deux fois : elle doit être rejouable
\i supabase/myra_v50_hors_ligne.sql
\i supabase/myra_v50_hors_ligne.sql

create temp table r (k text, v jsonb);
grant all on r to authenticated;
create temp view caisse as select current_balance from public.cash_accounts where name = 'Caisse principale';
grant select on caisse to authenticated;
select 'solde de départ', current_balance from caisse;
create temp table b as select current_balance as bal from caisse;
grant select on b to authenticated;

set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

-- 1. Vente comptant saisie hors connexion il y a 3 heures
insert into r select 'v1', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000001', 'sale_number', 'VTE-T5000-1', 'customer_id', 'dddddddd-5000-0000-0000-000000000001',
    'sale_date', (now() - interval '3 hours')::text, 'discount', 0, 'shipping_fee', 1500, 'notes', 'Livraison Bacongo'),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":2,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'cash', 'amount', 6000, 'idempotency_key', 'aaaaaaaa-5000-0000-0000-000000000001'));
select '1a. vente payée, total 6 000 (livraison hors total)', v->>'status' || ' / ' || (v->>'total'), v->>'status' = 'paid' and (v->>'total')::numeric = 6000 and (v->>'created')::boolean from r where k = 'v1';
select '1b. stock déduit (10 → 8)', stock_quantity, stock_quantity = 8 from public.products where id = 'bbbbbbbb-5000-0000-0000-000000000001';
select '1c. encaissement daté de l''heure de la vente', to_char(payment_date, 'HH24:MI'), abs(extract(epoch from (payment_date - (now() - interval '3 hours')))) < 120 from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000001';
select '1d. mouvement de caisse daté pareil', to_char(transaction_date, 'HH24:MI'), abs(extract(epoch from (transaction_date - (now() - interval '3 hours')))) < 120 from public.cash_transactions where source_id = (select id from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000001');
select '1e. vente datée de la saisie, note « hors connexion »', to_char(sale_date, 'HH24:MI'), abs(extract(epoch from (sale_date - (now() - interval '3 hours')))) < 120 and notes like '%hors connexion%' and notes like 'Livraison Bacongo%' from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000001';

-- 2. Même envoi répété (réponse perdue pendant une coupure) : rien n'est compté deux fois
insert into r select 'v1bis', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000001', 'sale_number', 'VTE-T5000-1', 'sale_date', (now() - interval '3 hours')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":2,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'cash', 'amount', 6000, 'idempotency_key', 'aaaaaaaa-5000-0000-0000-000000000001'));
select '2a. renvoi : pas de nouvelle vente', (v->>'created'), not (v->>'created')::boolean and v->>'status' = 'paid' from r where k = 'v1bis';
select '2b. renvoi : un seul encaissement, stock inchangé', (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000001') || ' / ' || stock_quantity,
  (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000001') = 1 and stock_quantity = 8 from public.products where id = 'bbbbbbbb-5000-0000-0000-000000000001';
select '2c. caisse +6 000 une seule fois', c.current_balance - b.bal, c.current_balance - b.bal = 6000 from caisse c, b;

-- 3. Stock insuffisant : la vente reste en brouillon, le motif est renvoyé, rien n'est encaissé
insert into r select 'v3', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000003', 'sale_number', 'VTE-T5000-3', 'sale_date', (now() - interval '1 hour')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":50,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'mtn_momo', 'amount', 150000, 'idempotency_key', 'aaaaaaaa-5000-0000-0000-000000000003'));
select '3a. brouillon + motif « Stock insuffisant »', v->>'status' || ' · ' || left(v->>'confirm_error', 40), v->>'status' = 'draft' and v->>'confirm_error' like 'Stock insuffisant%' and v->>'payment_error' is not null from r where k = 'v3';
select '3b. aucun encaissement, stock inchangé', (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000003') || ' / ' || stock_quantity,
  (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000003') = 0 and stock_quantity = 8 from public.products where id = 'bbbbbbbb-5000-0000-0000-000000000001';
reset role;
update public.products set stock_quantity = 100 where id = 'bbbbbbbb-5000-0000-0000-000000000001';
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
insert into r select 'v3bis', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000003', 'sale_date', (now() - interval '1 hour')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":50,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'mtn_momo', 'amount', 150000, 'idempotency_key', 'aaaaaaaa-5000-0000-0000-000000000003'));
select '3c. après réassort, « Réessayer » confirme et encaisse une fois', v->>'status' || ' / ' || (v->>'amount_paid'), v->>'status' = 'paid' and (v->>'amount_paid')::numeric = 150000
  and (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000003') = 1 and (select count(*) from public.sale_items where sale_id = 'aaaaaaaa-5000-0000-0000-000000000003') = 1 from r where k = 'v3bis';

-- 4. Vente à crédit hors connexion, puis encaissements hors connexion
insert into r select 'v4', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000004', 'sale_number', 'VTE-T5000-4', 'customer_id', 'dddddddd-5000-0000-0000-000000000001', 'sale_date', now()::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":2,"unit_price":3000}]'::jsonb, null);
select '4a. crédit : confirmée, rien encaissé', v->>'status' || ' / ' || (v->>'amount_paid'), v->>'status' = 'confirmed' and (v->>'amount_paid')::numeric = 0 from r where k = 'v4';
insert into r select 'p1', public.myra_sync_offline_payment(jsonb_build_object('idempotency_key', 'ffffffff-5000-0000-0000-000000000001', 'sale_id', 'aaaaaaaa-5000-0000-0000-000000000004', 'amount', 2000, 'method', 'cash', 'paid_at', (now() - interval '30 minutes')::text, 'notes', 'Acompte'));
select '4b. acompte 2 000 : partiellement payée, daté de la saisie', (select status || ' / ' || amount_paid from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000004'),
  (select status = 'partially_paid' and amount_paid = 2000 from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000004') and (v->>'payment_dated')::boolean from r where k = 'p1';
insert into r select 'p1bis', public.myra_sync_offline_payment(jsonb_build_object('idempotency_key', 'ffffffff-5000-0000-0000-000000000001', 'sale_id', 'aaaaaaaa-5000-0000-0000-000000000004', 'amount', 2000, 'method', 'cash'));
select '4c. renvoi du même acompte : ignoré', v->>'duplicate_request', (v->>'duplicate_request')::boolean and (select amount_paid = 2000 from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000004') from r where k = 'p1bis';
insert into r select 'p2', public.myra_sync_offline_payment(jsonb_build_object('idempotency_key', 'ffffffff-5000-0000-0000-000000000002', 'sale_id', 'aaaaaaaa-5000-0000-0000-000000000004', 'amount', 10000, 'method', 'cash'));
select '4d. montant trop élevé : limité au solde (4 000), signalé', (v->>'recorded') || ' / ' || (v->>'capped'), (v->>'recorded')::numeric = 4000 and (v->>'capped')::boolean
  and (select status = 'paid' from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000004') from r where k = 'p2';
insert into r select 'p3', public.myra_sync_offline_payment(jsonb_build_object('idempotency_key', 'ffffffff-5000-0000-0000-000000000003', 'sale_id', 'aaaaaaaa-5000-0000-0000-000000000004', 'amount', 500, 'method', 'cash'));
select '4e. vente déjà soldée : rien enregistré', v->>'reason', (v->>'skipped')::boolean and (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000004') = 2 from r where k = 'p3';

-- 5. Caisse déjà clôturée le jour de la vente : l'encaissement n'est pas antidaté dans ce jour
reset role;
insert into public.cash_closings (closing_date, user_id, expected, counted, expected_total, counted_total, difference, sales_count, status)
values (((now() - interval '2 days') at time zone 'Africa/Brazzaville')::date, '11111111-1111-1111-1111-111111111111', '{}', '{}', 0, 0, 0, 0, 'validated');
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
insert into r select 'v5', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000005', 'sale_date', (now() - interval '2 days')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'cash', 'amount', 3000));
select '5. jour clôturé : encaissement daté de l''envoi', (v->>'payment_dated'), not (v->>'payment_dated')::boolean
  and (select payment_date > now() - interval '5 minutes' from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000005') from r where k = 'v5';

-- 6. Dates hors bornes : futur → maintenant ; plus de 7 jours → 7 jours
insert into r select 'v6', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000006', 'sale_date', (now() + interval '3 days')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb, null);
insert into r select 'v7', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000007', 'sale_date', (now() - interval '40 days')::text),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb, null);
select '6. dates bornées (pas de futur, 7 jours au plus)',
  (select sale_date <= now() from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000006') and
  (select sale_date between now() - interval '7 days 1 minute' and now() - interval '6 days 23 hours' from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000007'), true;

-- 7. Numéro déjà utilisé par une autre vente : un nouveau numéro est attribué
insert into r select 'v8', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000008', 'sale_number', 'VTE-T5000-1'),
  '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb, null);
select '7. numéro en double remplacé', v->>'sale_number', v->>'sale_number' <> 'VTE-T5000-1' and v->>'sale_number' like 'VTE-%' from r where k = 'v8';

-- 8. Caisse rapide : identifiant de l'appareil, double envoi sans double vente
insert into r select 'pos1', public.pos_checkout('[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":3}]'::jsonb, null, 0, 'cash', 10000, null, 'aaaaaaaa-5000-0000-0000-000000000009');
insert into r select 'pos2', public.pos_checkout('[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":3}]'::jsonb, null, 0, 'cash', 10000, null, 'aaaaaaaa-5000-0000-0000-000000000009');
select '8a. caisse rapide : 9 000 payés, monnaie 1 000', (v->>'paid') || ' / ' || (v->>'change'), (v->>'paid')::numeric = 9000 and (v->>'change')::numeric = 1000 from r where k = 'pos1';
select '8b. second envoi : même vente, signalé en double', v->>'duplicate_request', (v->>'duplicate_request')::boolean and v->>'sale_number' = (select v->>'sale_number' from r where k = 'pos1')
  and (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000009') = 1 from r where k = 'pos2';
insert into r select 'pos3', public.myra_sync_offline_sale(
  jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-000000000009'), '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":3,"unit_price":3000}]'::jsonb,
  jsonb_build_object('method', 'cash', 'amount', 9000, 'idempotency_key', 'aaaaaaaa-5000-0000-0000-000000000009'));
select '8c. coupure pendant l''encaissement puis envoi hors ligne : aucun doublon', (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000009'),
  (select count(*) from public.payments where sale_id = 'aaaaaaaa-5000-0000-0000-000000000009') = 1 and (select count(*) from public.sales where id = 'aaaaaaaa-5000-0000-0000-000000000009') = 1 from r where k = 'pos3';
insert into r select 'pos4', public.pos_checkout(p_items => '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1}]'::jsonb, p_method => 'cash');
select '8d. appel à l''ancienne (sans identifiant) toujours accepté', v->>'paid', (v->>'paid')::numeric = 3000 from r where k = 'pos4';

-- 9. Client inexistant (créé hors ligne mais pas encore envoyé) : refus complet, rien de créé
do $$ begin
  perform public.myra_sync_offline_sale(jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-00000000000a', 'customer_id', 'dddddddd-5000-0000-0000-0000000000ff'),
    '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb, null);
  insert into r values ('v9', '"accepté"');
exception when others then insert into r values ('v9', to_jsonb(sqlerrm)); end $$;
select '9. client absent : refusé, aucune vente partielle', v #>> '{}', v #>> '{}' <> 'accepté' and not exists (select 1 from public.sales where id = 'aaaaaaaa-5000-0000-0000-00000000000a') from r where k = 'v9';

-- 10. Droits : un livreur ne peut pas envoyer de vente ; anonyme sans accès
select set_config('request.jwt.claim.sub', '22222222-5000-0000-0000-000000000002', true);
do $$ begin
  perform public.myra_sync_offline_sale(jsonb_build_object('id', 'aaaaaaaa-5000-0000-0000-00000000000b'), '[{"product_id":"bbbbbbbb-5000-0000-0000-000000000001","quantity":1,"unit_price":3000}]'::jsonb, null);
  insert into r values ('v10', '"accepté"');
exception when others then insert into r values ('v10', to_jsonb(sqlerrm)); end $$;
select '10a. livreur refusé', left(v #>> '{}', 30), v #>> '{}' like 'Accès refusé%' from r where k = 'v10';
reset role;
select '10b. anonyme sans droit d''exécution', has_function_privilege('anon', 'public.myra_sync_offline_sale(jsonb,jsonb,jsonb)', 'execute') or has_function_privilege('anon', 'public.myra_sync_offline_payment(jsonb)', 'execute'),
  not (has_function_privilege('anon', 'public.myra_sync_offline_sale(jsonb,jsonb,jsonb)', 'execute') or has_function_privilege('anon', 'public.myra_sync_offline_payment(jsonb)', 'execute'))
  and has_function_privilege('authenticated', 'public.myra_sync_offline_sale(jsonb,jsonb,jsonb)', 'execute');
select '10c. une seule version de pos_checkout', count(*), count(*) = 1 from pg_proc where proname = 'pos_checkout';

rollback;
