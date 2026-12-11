-- Test de la V63 (relances crédit, menu personnalisé, fournées) sur la vraie base SANS rien enregistrer :
-- exécuter myra_v64_relances_menu_fournees.sql PUIS ce bloc dans le MÊME envoi (SQL Editor ou outil MCP).
-- Le bloc se termine par une erreur volontaire « RÉSULTATS … » : Postgres annule alors TOUT l'envoi
-- (migration comprise). Rien n'est enregistré : clients, ventes, commandes et fournées de test disparaissent.
do $t$
declare r text := ''; v jsonb; n int; d date; tok text; lid uuid; bid uuid; t text;
        own uuid := (select id from public.profiles where role = 'owner' and is_active order by created_at limit 1);
        drv uuid := (select id from public.profiles where role = 'driver' and is_active order by created_at limit 1);
        p1 uuid := (select id from public.products where name ilike '%500g%' and is_active limit 1);
        p2 uuid := (select id from public.products where name ilike '%1Kg%' and is_active limit 1);
        today date := (now() at time zone 'Africa/Brazzaville')::date;
        c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); s1 uuid := gen_random_uuid(); s2 uuid := gen_random_uuid();
        o1 uuid := gen_random_uuid(); o2 uuid := gen_random_uuid(); o3 uuid := gen_random_uuid();
        notif0 int := (select count(*) from public.app_notifications);
begin
  -- ====================================================== 1. Relances des ventes à crédit
  insert into public.customers (id, full_name, phone, payment_terms_days) values (c1, 'Testeur Crédit V63', '060590001', 10);
  insert into public.customers (id, full_name) values (c2, 'Testeur Sans Téléphone V63');
  insert into public.sales (id, sale_number, customer_id, sale_date, status, subtotal, discount, total, amount_paid)
  values (s1, 'VTE-T59-1', c1, now() - interval '12 days', 'confirmed', 5000, 0, 5000, 0),
         (s2, 'VTE-T59-2', c2, now(), 'confirmed', 3000, 0, 3000, 0);
  r := r || E'\n[1] date promise S1 (délai client 10 j, vente il y a 12 j)=' || ((select payment_due_date from public.sales where id = s1) - today) || ' j (attendu -2)'
        || ' · S2 (délai par défaut)=' || ((select payment_due_date from public.sales where id = s2) - today) || ' j (attendu 7)'
        || ' · ventes existantes sans date=' || (select count(*) from public.sales where payment_due_date is null);

  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select to_jsonb(x) into v from public.get_credit_sales() x where x.id = s1;
  r := r || E'\n[1] get_credit_sales S1: reste=' || (v->>'remaining') || ' retard=' || (v->>'days_late') || ' relances=' || (v->>'reminders') || ' tel=' || coalesce(v->>'phone', '-');
  r := r || ' · lignes=' || (select count(*) from public.get_credit_sales());
  d := public.set_sale_due_date(s2, today + 3); r := r || E'\n[1] nouvelle date S2=' || (d - today) || ' j (attendu 3)';
  begin perform public.set_sale_due_date(s2, today - 30); r := r || E'\n[1] date avant la vente=ACCEPTÉE (!)'; exception when others then r := r || E'\n[1] date avant la vente=refusée (' || sqlerrm || ')'; end;
  begin perform public.prepare_unpaid_reminder(s2); r := r || E'\n[1] relance sans téléphone=ACCEPTÉE (!)'; exception when others then r := r || E'\n[1] relance sans téléphone=refusée (' || sqlerrm || ')'; end;
  v := public.prepare_unpaid_reminder(s1);
  r := r || E'\n[1] relance S1: tel=' || (v->>'phone') || ' montant=' || (v->>'amount') || E'\n     texte=' || (v->>'text');
  v := public.prepare_unpaid_reminder(s1);
  r := r || E'\n[1] 2e relance : liens ouverts pour S1=' || (select count(*) from public.payment_links where sale_id = s1 and status = 'open') || ' (attendu 1, réutilisé)'
        || ' · relances notées=' || (select count(*) from public.customer_messages where kind = 'unpaid' and related_id = s1) || ' (attendu 2)';
  execute 'reset role';

  -- Tâche du matin : pas de nouvelle relance si la dernière date de moins de 7 jours
  v := private.myra_unpaid_reminders(); r := r || E'\n[1] tâche du matin (relance récente)=' || v::text;
  update public.customer_messages set sent_at = now() - interval '8 days', created_at = now() - interval '8 days' where kind = 'unpaid' and related_id = s1;
  v := private.myra_unpaid_reminders(); r := r || E'\n[1] tâche du matin (8 j après)=' || v::text;
  v := private.myra_unpaid_reminders(); r := r || E'\n[1] tâche relancée aussitôt=' || v::text || ' · en attente S1=' || (select count(*) from public.customer_messages where kind = 'unpaid' and related_id = s1 and status = 'pending') || ' (attendu 1)';
  r := r || E'\n[1] message préparé=' || (select body from public.customer_messages where kind = 'unpaid' and related_id = s1 and status = 'pending');
  r := r || E'\n[1] notification équipe=' || coalesce((select title || ' / ' || body from public.app_notifications where tag like 'credit-%' order by created_at desc limit 1), 'aucune') || ' (+' || ((select count(*) from public.app_notifications) - notif0) || ')';
  -- 3e relance maximum
  update public.customer_messages set status = 'sent', sent_at = now() - interval '8 days' where kind = 'unpaid' and related_id = s1 and status = 'pending';
  v := private.myra_unpaid_reminders(); r := r || E'\n[1] après 3 relances=' || v::text || ' (attendu reminders 0)';

  -- Paiement partiel : le lien de 5 000 est fermé (il demanderait trop), la relance en attente est écartée
  insert into public.customer_messages (customer_id, phone, kind, body, related_type, related_id) values (c1, '060590001', 'unpaid', 'Relance test en attente', 'sale', s1);
  update public.sales set amount_paid = 2000, status = 'partially_paid' where id = s1;
  r := r || E'\n[1] après paiement partiel : liens ouverts=' || (select count(*) from public.payment_links where sale_id = s1 and status = 'open')
        || ' annulés=' || (select count(*) from public.payment_links where sale_id = s1 and status = 'cancelled')
        || ' relance en attente=' || (select count(*) from public.customer_messages where kind = 'unpaid' and related_id = s1 and status = 'pending');
  select token into tok from public.payment_links where sale_id = s1 and status = 'cancelled' limit 1;
  r := r || ' · ancien lien vu par le client=' || (public.get_payment_link(tok)->>'status');

  -- Nouvelle relance : lien de 3 000 ; encaissé par le lien → vente payée, lien « payé » avec son montant
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v := public.prepare_unpaid_reminder(s1);
  select id into lid from public.payment_links where sale_id = s1 and status = 'open';
  r := r || E'\n[1] nouveau lien=' || (select amount from public.payment_links where id = lid) || ' FCFA';
  v := public.settle_payment_link(lid, 'cash', 'TEST-V63');
  r := r || E'\n[1] lien encaissé=' || v::text || ' · vente=' || (select status || ' ' || amount_paid || '/' || total from public.sales where id = s1)
        || ' · lien=' || (select status || ' ' || amount from public.payment_links where id = lid)
        || ' · encore dans la liste=' || (select count(*) from public.get_credit_sales() x where x.id = s1);
  begin perform public.prepare_unpaid_reminder(s1); r := r || E'\n[1] relance vente payée=ACCEPTÉE (!)'; exception when others then r := r || E'\n[1] relance vente payée=refusée (' || sqlerrm || ')'; end;
  execute 'reset role';
  -- Lien « à vérifier » : relance bloquée
  insert into public.payment_links (token, label, amount, sale_id, customer_id, status) values (md5(random()::text), 'Test à vérifier', 1000, s2, c2, 'to_verify');
  update public.customers set phone = '060590002' where id = c2;
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  begin perform public.prepare_unpaid_reminder(s2); r := r || E'\n[1] relance avec paiement à vérifier=ACCEPTÉE (!)'; exception when others then r := r || E'\n[1] relance avec paiement à vérifier=refusée (' || sqlerrm || ')'; end;
  execute 'reset role';
  -- Droits
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  begin perform public.get_credit_sales(); r := r || E'\n[1] livreur lit les crédits=ACCEPTÉ (!)'; exception when others then r := r || E'\n[1] livreur lit les crédits=refusé (' || sqlerrm || ')'; end;
  begin perform public.prepare_unpaid_reminder(s2); r := r || E'\n[1] livreur relance=ACCEPTÉ (!)'; exception when others then r := r || E'\n[1] livreur relance=refusé'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin perform public.get_credit_sales(); r := r || E'\n[1] anonyme lit les crédits=ACCEPTÉ (!)'; exception when others then r := r || E'\n[1] anonyme lit les crédits=refusé'; end;
  begin perform public.set_sale_due_date(s2, today); r := r || E'\n[1] anonyme change une date=ACCEPTÉ (!)'; exception when others then r := r || E'\n[1] anonyme change une date=refusé'; end;
  execute 'reset role';

  -- ====================================================== 2. Menu personnalisé
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  insert into public.user_ui_prefs (user_id, menu) values (own, '{"pins":["sales","customers"],"hidden":["reports"]}');
  update public.user_ui_prefs set menu = '{"pins":["sales"]}', updated_at = now() where user_id = own;
  r := r || E'\n[2] préférences propriétaire=' || (select menu::text from public.user_ui_prefs where user_id = own);
  begin insert into public.user_ui_prefs (user_id, menu) values (drv, '{}'); r := r || E'\n[2] écrire pour un autre=ACCEPTÉ (!)'; exception when others then r := r || E'\n[2] écrire pour un autre=refusé'; end;
  begin insert into public.user_ui_prefs (user_id, menu) values (own, '[1]') on conflict (user_id) do update set menu = excluded.menu; r := r || E'\n[2] menu invalide=ACCEPTÉ (!)'; exception when others then r := r || E'\n[2] menu invalide=refusé'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.user_ui_prefs; r := r || E'\n[2] livreur voit les préférences des autres=' || n || ' (attendu 0)';
  update public.user_ui_prefs set menu = '{}' where user_id = own; get diagnostics n = row_count; r := r || ' · modifie celles du propriétaire=' || n || ' (attendu 0)';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  begin perform 1 from public.user_ui_prefs; r := r || E'\n[2] anonyme lit=ACCEPTÉ (!)'; exception when others then r := r || E'\n[2] anonyme lit=refusé'; end;
  execute 'reset role';

  -- ====================================================== 3. Fournées
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  begin perform public.save_preorder_batch(null, 'Fournée test', today + 3, null, true, null, '[]'); r := r || E'\n[3] fournée sans produit=ACCEPTÉE (!)'; exception when others then r := r || E'\n[3] fournée sans produit=refusée (' || sqlerrm || ')'; end;
  begin perform public.save_preorder_batch(null, 'Fournée test', today - 1, null, true, null, jsonb_build_array(jsonb_build_object('product_id', p1))); r := r || E'\n[3] fournée dans le passé=ACCEPTÉE (!)'; exception when others then r := r || E'\n[3] fournée dans le passé=refusée (' || sqlerrm || ')'; end;
  bid := public.save_preorder_batch(null, 'Fournée test V63', today + 3, null, true, 'Note test',
           jsonb_build_array(jsonb_build_object('product_id', p1, 'capacity', 5), jsonb_build_object('product_id', p2, 'capacity', '')));
  r := r || E'\n[3] fournée créée, produits=' || (select count(*) from public.preorder_batch_items where batch_id = bid);
  begin insert into public.preorder_batches (title, ready_date) values ('Direct', today + 2); r := r || E'\n[3] écriture directe=ACCEPTÉE (!)'; exception when others then r := r || E'\n[3] écriture directe=refusée'; end;
  execute 'reset role';

  -- Deux commandes de la boutique (créées comme place_public_order) + une commande retrait de l'équipe
  insert into public.customer_orders (id, order_number, customer_id, status, source, fulfillment, customer_whatsapp, subtotal, total, created_at)
  values (o1, 'CMD-T59-1', c1, 'draft', 'web', 'delivery', '060590001', 4500, 4500, now()),
         (o2, 'CMD-T59-2', c1, 'draft', 'web', 'delivery', '060590001', 4500, 4500, now()),
         (o3, 'CMD-T59-3', c2, 'confirmed', 'app', 'pickup', '060590002', 3000, 3000, now());
  insert into public.customer_order_items (order_id, product_id, product_name, quantity, unit_price, line_total)
  values (o1, p1, 'Marinade 500g', 3, 1500, 4500), (o2, p1, 'Marinade 500g', 3, 1500, 4500), (o3, p2, 'Marinade 1Kg', 1, 3000, 3000);

  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
  v := public.get_public_preorders();
  r := r || E'\n[3] boutique : fournées=' || jsonb_array_length(v) || ' · places 500g=' || coalesce((select i->>'remaining' from jsonb_array_elements(v) b, jsonb_array_elements(b->'items') i where b->>'id' = bid::text and i->>'product_id' = p1::text), '?')
        || ' · 1Kg=' || coalesce((select coalesce(i->>'remaining', 'illimité') from jsonb_array_elements(v) b, jsonb_array_elements(b->'items') i where b->>'id' = bid::text and i->>'product_id' = p2::text), '?');
  begin perform public.attach_public_preorder('CMD-T59-1', '060000000', bid); r := r || E'\n[3] boutique mauvais téléphone=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] boutique mauvais téléphone=refusé (' || sqlerrm || ')'; end;
  v := public.attach_public_preorder('CMD-T59-1', '+242 06 059 0001', bid); r := r || E'\n[3] boutique réserve 3=' || v::text;
  v := public.attach_public_preorder('CMD-T59-2', '060590001', bid); r := r || E'\n[3] boutique réserve 3 de plus=' || v::text;
  begin perform 1 from public.preorder_batches; r := r || E'\n[3] anonyme lit les fournées=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] anonyme lit les fournées=refusé'; end;
  execute 'reset role';
  r := r || E'\n[3] commande 1 : date=' || ((select (requested_delivery_at at time zone 'Africa/Brazzaville')::date from public.customer_orders where id = o1) - today) || ' j · note=' || (select notes from public.customer_orders where id = o1)
        || E'\n[3] commande 2 : rattachée=' || ((select preorder_batch_id from public.customer_orders where id = o2) is not null) || ' · note=' || coalesce((select notes from public.customer_orders where id = o2), '');

  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  begin perform public.attach_order_to_preorder(o2, bid); r := r || E'\n[3] équipe rattache au-delà des places=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] équipe au-delà des places=refusé (' || sqlerrm || ')'; end;
  perform public.save_preorder_batch(bid, 'Fournée test V63', today + 3, null, true, 'Note test',
           jsonb_build_array(jsonb_build_object('product_id', p1, 'capacity', 6), jsonb_build_object('product_id', p2)));
  v := public.attach_order_to_preorder(o2, bid); r := r || E'\n[3] après capacité 6 : ' || v::text;
  v := public.attach_order_to_preorder(o3, bid); r := r || ' · retrait équipe : ' || (v->>'attached');
  begin perform public.save_preorder_batch(bid, 'Fournée test V63', today + 3, null, true, null, jsonb_build_array(jsonb_build_object('product_id', p1, 'capacity', 4), jsonb_build_object('product_id', p2)));
        r := r || E'\n[3] capacité sous les réservations=ACCEPTÉE (!)'; exception when others then r := r || E'\n[3] capacité sous les réservations=refusée (' || sqlerrm || ')'; end;
  begin perform public.save_preorder_batch(bid, 'Fournée test V63', today + 3, null, true, null, jsonb_build_array(jsonb_build_object('product_id', p1, 'capacity', 6)));
        r := r || E'\n[3] retirer un produit réservé=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] retirer un produit réservé=refusé (' || sqlerrm || ')'; end;
  begin perform public.set_preorder_batch_status(bid, 'cancelled'); r := r || E'\n[3] annuler avec réservations=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] annuler avec réservations=refusé'; end;
  v := public.get_preorder_batches();
  select b into v from jsonb_array_elements(v) b where b->>'id' = bid::text;
  r := r || E'\n[3] écran : commandes=' || (v->>'orders_count') || ' · réservé 500g=' || (select i->>'reserved' from jsonb_array_elements(v->'items') i where i->>'product_id' = p1::text)
        || '/' || (select i->>'capacity' from jsonb_array_elements(v->'items') i where i->>'product_id' = p1::text) || ' · clients visibles=' || jsonb_array_length(v->'orders');
  execute 'reset role';
  -- La production (gestion de stock) voit les quantités, pas les clients
  update public.profiles set role = 'stock_manager' where id = drv;
  perform set_config('request.jwt.claims', json_build_object('sub', drv, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  select b into v from jsonb_array_elements(public.get_preorder_batches()) b where b->>'id' = bid::text;
  r := r || E'\n[3] gestion de stock : commandes=' || (v->>'orders_count') || ' · clients visibles=' || jsonb_array_length(v->'orders') || ' (attendu 0)';
  begin perform public.attach_order_to_preorder(o1, null); r := r || ' · détacher=ACCEPTÉ (!)'; exception when others then r := r || ' · détacher=refusé'; end;
  execute 'reset role';
  update public.profiles set role = 'driver' where id = drv;

  -- Fournée prête : commande 1 confirmée (livraison), 2 restée en brouillon, 3 confirmée (retrait)
  update public.customer_orders set status = 'confirmed' where id = o1;
  n := (select count(*) from public.customer_messages where related_id in (o1, o2, o3));
  perform set_config('request.jwt.claims', json_build_object('sub', own, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v := public.mark_preorder_batch_ready(bid); r := r || E'\n[3] fournée prête=' || v::text;
  begin perform public.mark_preorder_batch_ready(bid); r := r || E'\n[3] prête deux fois=ACCEPTÉ (!)'; exception when others then r := r || E'\n[3] prête deux fois=refusé'; end;
  execute 'reset role';
  r := r || E'\n[3] statuts=' || (select string_agg(order_number || ':' || status, ' ' order by order_number) from public.customer_orders where id in (o1, o2, o3))
        || E'\n[3] nouveaux messages=' || ((select count(*) from public.customer_messages where related_id in (o1, o2, o3)) - n) || ' : '
        || (select string_agg(kind || ' → ' || body, E'\n     ' order by kind) from public.customer_messages where related_id in (o1, o3) and kind in ('order_ready','preorder_ready'));
  r := r || E'\n[3] pages des rôles=' || (select string_agg(role || ':' || ('preorders' = any(pages)), ' ' order by role) from public.role_permissions where role in ('manager','sales','stock_manager','accountant'));
  r := r || E'\n[3] boutique après « prête »=' || jsonb_array_length(public.get_public_preorders()) || ' fournée(s) visibles';

  raise exception 'RÉSULTATS V63 :%', r;
end $t$;
