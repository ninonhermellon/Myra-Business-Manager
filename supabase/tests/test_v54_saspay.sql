-- Test de la V54 (paiement en ligne SasPay). À coller APRÈS le contenu de supabase/myra_v54_saspay.sql (exécuté deux fois, pour
-- vérifier qu'elle est rejouable : do $r$ begin execute $sql$ …migration… $sql$; execute $sql$ …$sql$; end $r$), dans une seule requête : la dernière instruction provoque volontairement une erreur qui affiche les
-- résultats et ANNULE TOUT (migration comprise). Rien n'est enregistré, aucune notification n'est envoyée.
create temp table t54 (n serial, ok boolean, label text, detail text) on commit drop;
create or replace function pg_temp.chk(p_ok boolean, p_label text, p_detail text default null) returns void language sql as
  $$ insert into t54 (ok, label, detail) values (coalesce(p_ok, false), p_label, p_detail) $$;

do $$
declare v_prod uuid; v_zone text; r jsonb; v_o1 uuid; v_o2 uuid; v_o3 uuid; v_link uuid; v_tok text; x jsonb; v_cnt int;
begin
  update public.shop_settings set is_open = true, accept_cash_on_delivery = true, pickup_enabled = true, saspay_enabled = false, saspay_methods = '{}';
  select id into v_prod from public.products where is_active and sale_price > 0 order by sale_price limit 1;
  select n into v_zone from public.delivery_zones z, unnest(z.neighborhoods) n where z.is_active and z.fee > 0 limit 1;

  -- 1. SasPay désactivé : la commande « en ligne » est refusée
  begin
    perform public.place_public_order('Test V54', '060054001', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'card', 'SASPAY', null, null, null, 'pickup');
    perform pg_temp.chk(false, 'SasPay désactivé : commande en ligne refusée', 'acceptée');
  exception when others then perform pg_temp.chk(sqlerrm like 'Le paiement en ligne n''est pas disponible%', 'SasPay désactivé : commande en ligne refusée', sqlerrm); end;

  update public.shop_settings set saspay_enabled = true, saspay_methods = array['card','mtn_momo'];
  -- 2. Carte en ligne : commande non payée, sans référence, marquée « en ligne »
  r := public.place_public_order('Test V54 Carte', '060054002', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 2)), null, 'card', 'SASPAY', null, null, null, 'pickup');
  select id into v_o1 from public.customer_orders where order_number = r->>'order_number';
  perform pg_temp.chk(r->>'payment_status' = 'unpaid' and (r->>'online')::boolean and r->>'payment_method' = 'card', 'Carte en ligne : commande « non payée », en ligne', r::text);
  perform pg_temp.chk((select payment_reference is null and payment_status = 'unpaid' and notes like '%Paiement en ligne SasPay (carte) en attente%' from public.customer_orders where id = v_o1), 'Carte en ligne : note « en attente », pas de référence inventée', (select notes from public.customer_orders where id = v_o1));
  -- 3. MTN MoMo en ligne autorisé, Airtel non coché : refusé
  r := public.place_public_order('Test V54 Momo', '060054003', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'mtn_momo', 'SASPAY', '060054003', null, null, 'pickup');
  select id into v_o2 from public.customer_orders where order_number = r->>'order_number';
  perform pg_temp.chk(r->>'payment_status' = 'unpaid' and (select payer_phone is null from public.customer_orders where id = v_o2), 'MTN MoMo en ligne : non payée, pas « à vérifier »', r::text);
  begin
    perform public.place_public_order('Test V54 Airtel', '060054004', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'airtel_money', 'SASPAY', null, null, null, 'pickup');
    perform pg_temp.chk(false, 'Moyen non coché (Airtel) refusé en ligne', 'accepté');
  exception when others then perform pg_temp.chk(sqlerrm like 'Le paiement en ligne n''est pas disponible%', 'Moyen non coché (Airtel) refusé en ligne', sqlerrm); end;
  -- 4. Parcours existants inchangés
  r := public.place_public_order('Test V54 Cash', '060054005', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'cash_on_delivery', null, null, null, null, 'pickup');
  perform pg_temp.chk(r->>'payment_status' = 'unpaid' and not (r->>'online')::boolean, 'Espèces à la livraison : inchangé', r::text);
  r := public.place_public_order('Test V54 Code', '060054006', null, null, null, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'mtn_momo', 'MP2612.0754.TEST01', '060054006', null, null, 'pickup');
  perform pg_temp.chk(r->>'payment_status' = 'to_verify', 'MTN MoMo au code marchand + référence : « à vérifier » (inchangé)', r::text);
  if v_zone is not null then
    r := public.place_public_order('Test V54 Livraison', '060054007', null, 'Rue test', v_zone, null, null, jsonb_build_array(jsonb_build_object('product_id', v_prod, 'quantity', 1)), null, 'cash_on_delivery', null, null, null, null, 'delivery');
    perform pg_temp.chk((r->>'total')::numeric = (r->>'subtotal')::numeric - (r->>'discount')::numeric and (r->>'delivery_fee')::numeric >= 0, 'Total renvoyé à la boutique = produits (livraison à part, règle V49)', r::text);
  end if;

  -- 5. Résultat d'un paiement : seulement avec la clé service
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount, customer_name)
    select 'SPYTEST000000000001', repeat('a', 32), gen_random_uuid(), v_o1, 'card', total, 'Test' from public.customer_orders where id = v_o1;
  perform set_config('request.jwt.claims', '{"role":"authenticated"}', true);
  begin perform public.saspay_apply('SPYTEST000000000001', '{"status":"SUCCESS"}'); perform pg_temp.chk(false, 'saspay_apply refusé sans clé service', 'accepté');
  exception when others then perform pg_temp.chk(sqlerrm = 'Accès refusé.', 'saspay_apply refusé sans clé service', sqlerrm); end;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  x := public.saspay_apply('SPYTEST000000000001', '{"status":"PENDING","detail":"En attente"}');
  perform pg_temp.chk(x->>'status' = 'PENDING' and (select payment_status from public.customer_orders where id = v_o1) = 'unpaid', 'En attente : la commande reste non payée', x::text);
  x := public.saspay_apply('SPYTEST000000000001', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000001', 'transaction_reference', 'TXN-TEST-1', 'currency', 'XAF',
         'requested_amount', (select amount from public.saspay_payments where id = 'SPYTEST000000000001'), 'charged', 3100, 'net_amount', 2950, 'method', 'card', 'network_code', 'card'));
  perform pg_temp.chk(x->>'status' = 'SUCCESS' and (select payment_status = 'paid' and payment_method = 'card' and payment_reference = 'TXN-TEST-1' and notes like '%via SasPay ✔%' from public.customer_orders where id = v_o1), 'Paiement confirmé : commande « payée », référence SasPay', x::text);
  x := public.saspay_apply('SPYTEST000000000001', '{"status":"SUCCESS"}');
  perform pg_temp.chk((x->>'already')::boolean, 'Deuxième confirmation : ignorée (idempotent)', x::text);
  perform pg_temp.chk((select count(*) from public.app_notifications where tag = 'saspay-SPYTEST000000000001') = 1, 'Une seule notification « paiement reçu »', null);
  -- Double paiement de la même commande
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount) select 'SPYTEST000000000002', repeat('b', 32), gen_random_uuid(), v_o1, 'card', total from public.customer_orders where id = v_o1;
  x := public.saspay_apply('SPYTEST000000000002', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000002', 'currency', 'XAF', 'requested_amount', 999999));
  perform pg_temp.chk(x->>'status' = 'REVIEW' and (select status_detail like 'Commande déjà payée%' from public.saspay_payments where id = 'SPYTEST000000000002'), 'Second paiement d''une commande payée : « à vérifier », pas compté', x::text);
  -- Montant insuffisant
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount) select 'SPYTEST000000000003', repeat('c', 32), gen_random_uuid(), v_o2, 'mtn_momo', total from public.customer_orders where id = v_o2;
  x := public.saspay_apply('SPYTEST000000000003', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000003', 'currency', 'XAF', 'requested_amount', 100));
  perform pg_temp.chk(x->>'status' = 'REVIEW' and (select payment_status from public.customer_orders where id = v_o2) = 'unpaid', 'Montant inférieur : « à vérifier », commande non payée', x::text);
  -- Même transaction présentée pour un autre paiement
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount) select 'SPYTEST000000000004', repeat('d', 32), gen_random_uuid(), v_o2, 'mtn_momo', total from public.customer_orders where id = v_o2;
  x := public.saspay_apply('SPYTEST000000000004', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000001', 'currency', 'XAF', 'requested_amount', 999999));
  perform pg_temp.chk(x->>'status' = 'REVIEW' and (select payment_status from public.customer_orders where id = v_o2) = 'unpaid', 'Transaction déjà utilisée : « à vérifier »', x::text);
  -- Carte réglée en dollars : acceptée seulement si SasPay confirme la session payée (montant FCFA de la session)
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount) select 'SPYTEST000000000005', repeat('e', 32), gen_random_uuid(), v_o2, 'card', total from public.customer_orders where id = v_o2;
  x := public.saspay_apply('SPYTEST000000000005', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000005', 'currency', 'USD', 'requested_amount', 2.64, 'session_paid', true, 'method', 'card'));
  perform pg_temp.chk(x->>'status' = 'SUCCESS' and (select payment_status from public.customer_orders where id = v_o2) = 'paid', 'Carte en USD avec session payée en FCFA : validée', x::text);
  -- Échec puis expiration
  insert into public.saspay_payments (id, public_token, session_id, order_id, method_requested, amount) values ('SPYTEST000000000006', repeat('f', 32), gen_random_uuid(), v_o1, 'card', 1000);
  x := public.saspay_apply('SPYTEST000000000006', '{"status":"FAILED","detail":"Refusé"}');
  perform pg_temp.chk(x->>'status' = 'FAILED' and (select status from public.saspay_payments where id = 'SPYTEST000000000006') = 'FAILED', 'Échec enregistré', x::text);
  x := public.saspay_apply('SPYTEST000000000006', '{"status":"EXPIRED"}');
  perform pg_temp.chk(x->>'status' = 'EXPIRED', 'Expiration enregistrée', x::text);
  -- Lien de paiement
  insert into public.payment_links (token, label, amount, status, expires_at) values (repeat('9', 32), 'Acompte test V54', 5000, 'open', now() + interval '3 days') returning id into v_link;
  insert into public.saspay_payments (id, public_token, session_id, link_id, method_requested, amount) values ('SPYTEST000000000007', repeat('1', 32), gen_random_uuid(), v_link, 'mtn_momo', 5000);
  x := public.saspay_apply('SPYTEST000000000007', jsonb_build_object('status', 'SUCCESS', 'transaction_id', '11111111-0054-4000-8000-000000000007', 'currency', 'XAF', 'requested_amount', '5000.00', 'method', 'mtn_momo', 'transaction_reference', 'TXN-TEST-7'));
  perform pg_temp.chk(x->>'status' = 'SUCCESS' and (select status = 'paid' and method = 'mtn_momo' and reference = 'TXN-TEST-7' from public.payment_links where id = v_link), 'Lien de paiement réglé par SasPay', x::text);
  perform set_config('request.jwt.claims', '', true);

  -- 6. Données publiées
  perform pg_temp.chk(public.get_public_catalog()->'shop'->'saspay' = '["card", "mtn_momo"]'::jsonb, 'Boutique : moyens SasPay publiés', (public.get_public_catalog()->'shop'->'saspay')::text);
  perform pg_temp.chk(public.get_payment_link(repeat('9', 32))->'saspay' = '["card", "mtn_momo"]'::jsonb, 'Lien de paiement : moyens SasPay publiés', null);
  perform pg_temp.chk(public.get_public_payment_options()->'saspay' = '["card", "mtn_momo"]'::jsonb, 'Options de paiement : SasPay', null);
  x := public.get_public_order_payment((select order_number from public.customer_orders where id = v_o1), '060054002');
  perform pg_temp.chk(x->'online'->>'status' is not null and x->'saspay' is not null, 'Suivi de commande : dernier paiement en ligne', x::text);
  update public.shop_settings set saspay_enabled = false;
  perform pg_temp.chk(public.get_public_catalog()->'shop'->'saspay' = '[]'::jsonb, 'SasPay désactivé : rien de publié', null);
end $$;

-- 7. Droits
select pg_temp.chk(not has_function_privilege('anon', 'public.saspay_apply(text,jsonb)', 'execute') and not has_function_privilege('authenticated', 'public.saspay_apply(text,jsonb)', 'execute'), 'saspay_apply fermé aux visiteurs et à l''application');
select pg_temp.chk(has_function_privilege('anon', 'public.get_public_order_payment(text,text)', 'execute') and has_function_privilege('anon', 'public.get_public_payment_options()', 'execute'), 'Suivi et options de paiement ouverts aux visiteurs');
select pg_temp.chk(not has_table_privilege('anon', 'public.saspay_payments', 'select') and not has_table_privilege('authenticated', 'public.saspay_payments', 'insert') and not has_table_privilege('authenticated', 'public.saspay_payments', 'update'), 'saspay_payments : pas d''accès visiteur, pas d''écriture depuis l''application');
select pg_temp.chk((select relrowsecurity from pg_class where oid = 'public.saspay_payments'::regclass), 'saspay_payments : règles d''accès actives');
select pg_temp.chk(exists (select 1 from cron.job where jobname = 'myra-saspay-verification' and schedule = '*/3 * * * *'), 'Vérification automatique toutes les 3 minutes');
select pg_temp.chk(position('v_sub - v_disc + v_fee' in pg_get_functiondef('public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)'::regprocedure)) = 0, 'Plus aucun total « produits + livraison » dans la commande en ligne');
grant select, insert on t54 to authenticated; grant usage on sequence t54_n_seq to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000054', true);
select pg_temp.chk((select count(*) from public.saspay_payments) = 0, 'Compte sans rôle : aucune ligne SasPay visible');
reset role;

do $$ begin raise exception E'RÉSULTATS V54 (tout est annulé) :\n%', (select string_agg(case when ok then 'OK    ' else 'ÉCHEC ' end || label || case when not ok then ' → ' || coalesce(left(detail, 300), '') else '' end, E'\n' order by n) || E'\n' || count(*) filter (where ok) || '/' || count(*) || ' réussis' from t54); end $$;
