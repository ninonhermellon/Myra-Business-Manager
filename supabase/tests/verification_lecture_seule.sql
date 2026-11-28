-- Vérification de santé de la base Myra (lecture seule : ne modifie rien).
-- À lancer dans Supabase › SQL Editor après chaque migration. Chaque ligne doit afficher ok = true.
with checks(nom, ok, detail) as (
  select 'Tables V29 présentes (21)', count(*) = 21, count(*)::text from pg_tables where schemaname = 'public' and tablename in
    ('product_lots','complaints','customer_prices','volume_prices','recurring_orders','payment_schedules','catering_events','gift_cards','gift_card_transactions','sales_targets','employees','attendance','salary_advances','stock_locations','location_stock','stock_transfers','inventory_sessions','inventory_lines','recurring_expenses','expense_budgets','message_campaigns')
  union all select 'Tables V30 présentes (4)', count(*) = 4, count(*)::text from pg_tables where schemaname = 'public' and tablename in ('referral_rewards','business_goals','customer_portal_links','order_reviews')
  union all select 'Boutique en ligne : réglages et colonnes (V31)', count(*) = 3, count(*)::text from (select 1 from pg_tables where schemaname = 'public' and tablename = 'shop_settings' union all select 1 from information_schema.columns where table_schema = 'public' and table_name = 'customer_orders' and column_name in ('source','customer_whatsapp')) x
  union all select 'Notifications : tables, déclencheurs, clés (V33)', count(*) = 8, count(*)::text from (
      select 1 from pg_tables where schemaname = 'public' and tablename in ('push_subscriptions','push_config')
      union all select 1 from pg_trigger where not tgisinternal and tgname in ('trg_myra_push_order','trg_myra_push_sale','trg_myra_push_payment','trg_myra_push_review','trg_myra_push_stock')
      union all select 1 from public.push_config where vapid_public is not null) x
  union all select 'Notifications : configuration illisible par les visiteurs et l''équipe', not has_table_privilege('anon', 'public.push_config', 'select') and not has_table_privilege('authenticated', 'public.push_config', 'select'), ''
  union all select 'Centre de notifications, boutique enrichie, suivi (V36)', count(*) = 5, count(*)::text from (
      select 1 from pg_tables where schemaname = 'public' and tablename in ('app_notifications','app_notification_reads')
      union all select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'app_notifications'
      union all select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('get_public_order','check_public_promo') and has_function_privilege('anon', p.oid, 'execute')) x
  union all select 'Avis détaillés : table boutique, critères, fonctions publiques (V37)', count(*) = 4, count(*)::text from (
      select 1 from pg_tables where schemaname = 'public' and tablename = 'product_reviews'
      union all select 1 from information_schema.columns where table_schema = 'public' and table_name = 'order_reviews' and column_name = 'rating_after_sales'
      union all select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('submit_product_review','get_product_reviews') and has_function_privilege('anon', p.oid, 'execute')) x
  union all select 'Équipe : fiche automatique des nouveaux comptes, gestion réservée à la direction (V38)', count(*) = 3, count(*)::text from (
      select 1 from pg_trigger where tgname = 'trg_myra_new_auth_user'
      union all select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('get_team_accounts','set_team_member') and not has_function_privilege('anon', p.oid, 'execute')) x
  union all select 'V39 : droits, caisse, zones, coffrets, paniers, journal', count(*) = 7, count(*)::text from pg_tables where schemaname = 'public' and tablename in ('role_permissions','cash_closings','delivery_zones','product_bundle_items','shop_carts','audit_logs','customer_orders')
  union all select 'V39 : boutique (catalogue, commande, panier) appelable par les visiteurs', bool_and(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('get_public_catalog','place_public_order','save_shop_cart','get_public_order_payment')
  union all select 'V39 : fonctions internes NON appelables par les visiteurs', not bool_or(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ') filter (where has_function_privilege('anon', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('close_cash','get_cash_expected','validate_cash_closing','get_daily_summary','get_deliveries','assign_driver','update_delivery','verify_order_payment','get_product_costing','assemble_bundle','mark_cart_reminded','set_role_permissions','get_my_permissions','update_team_profile')
  union all select 'V39 : journal et garde-fous actifs', count(*) >= 20, count(*)::text from pg_trigger where tgname in ('trg_myra_audit','trg_myra_guard_delete','trg_myra_guard_discount')
  union all select 'V39 : résumé du jour programmé (18 h)', count(*) = 1, count(*)::text from pg_extension e where e.extname = 'pg_cron'
  union all select 'V40 : dépenses et paiements fournisseurs déduits de la caisse', count(*) = 3, count(*)::text from pg_trigger where tgname in ('trg_myra_expense_account','trg_myra_expense_cash','trg_myra_payment_out_cash')
  union all select 'V41 : trésorerie, retours, reçus, planning, partage, sauvegardes, MoMo', count(*) = 8, count(*)::text from pg_tables where schemaname = 'public' and tablename in ('cash_reconciliations','expense_categories','sale_returns','sale_return_items','whatsapp_messages','shared_documents','backups','momo_requests')
  union all select 'V41 : reçu, document partagé et MoMo appelables par les visiteurs', bool_and(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('get_public_receipt','get_shared_document','get_public_momo_api')
  union all select 'V41 : fonctions internes NON appelables par les visiteurs', not bool_or(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ') filter (where has_function_privilege('anon', p.oid, 'execute')) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('cash_movement','cancel_cash_movement','reconcile_cash_account','get_profit_report','pos_checkout','get_sale_for_return','create_sale_return','get_production_plan','create_production_batches','create_purchase_orders_from_plan','share_document','list_backups','get_backup','run_backup_now','restore_backup_table')
  union all select 'V41 : sauvegarde de la nuit programmée', count(*) = 1, count(*)::text from cron.job where jobname = 'myra-sauvegarde-nuit'
  union all select 'V41 : sauvegarde de moins de 2 jours', count(*) >= 1, count(*)::text from public.backups where created_at > now() - interval '2 days'
  union all select 'V42 : zones de livraison A / B / C avec leurs quartiers', count(*) >= 3 and bool_and(array_length(neighborhoods, 1) > 0), string_agg(name || ' ' || fee::int, ', ' order by sort_order) from public.delivery_zones where is_active
  union all select 'V42 : chaque quartier dans une seule zone', count(*) = 0, coalesce(string_agg(n, ', '), '') from (select private.myra_norm(n) n from public.delivery_zones z, unnest(z.neighborhoods) n where z.is_active group by 1 having count(*) > 1) d
  union all select 'V42 : commande en ligne (livraison ou retrait) appelable par les visiteurs', has_function_privilege('anon', 'public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)', 'execute'), ''
  union all select 'Tous les comptes ont une fiche d''équipe', count(*) = 0, count(*)::text from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)
  union all select 'Règles d''accès actives sur toutes les tables', count(*) = 0, coalesce(string_agg(tablename, ', '), '') from pg_tables where schemaname = 'public' and not rowsecurity
  union all select 'Clés étrangères toutes indexées', count(*) = 0, count(*)::text from pg_constraint c join pg_namespace n on n.oid = c.connamespace and n.nspname = 'public'
    where c.contype = 'f' and array_length(c.conkey, 1) = 1 and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  union all select 'Pas de règle de lecture en double (V29/V30)', count(*) = 0, count(*)::text from (select polrelid from pg_policy where polname like '%\_v29\_%' and polcmd in ('r','*') group by polrelid having count(*) > 1) x
  union all select 'Aucune règle ouverte aux visiteurs sur les tables V29/V30', count(*) = 0, coalesce(string_agg(polrelid::regclass::text, ', '), '') from pg_policy
    where polname like '%\_v29\_%' and not (polroles <@ array[(select oid from pg_roles where rolname = 'authenticated')])
  union all select 'Fonctions publiques (espace client, avis, boutique) appelables par les visiteurs', bool_and(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('get_customer_portal','get_review_request','submit_review','get_public_catalog','place_public_order')
  union all select 'Fonctions internes NON appelables par les visiteurs', not bool_or(has_function_privilege('anon', p.oid, 'execute')), string_agg(p.proname, ', ') filter (where has_function_privilege('anon', p.oid, 'execute'))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('redeem_gift_card','apply_inventory','transfer_stock','generate_due_recurring_orders','get_team_members','save_push_subscription')
  union all select 'Fonctions sensibles avec contrôle du rôle', bool_and(p.prosrc ~* 'current_staff_role|profiles'), string_agg(p.proname, ', ') filter (where p.prosrc !~* 'current_staff_role|profiles')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and p.proname in ('redeem_gift_card','apply_inventory','get_team_members','confirm_sale','register_sale_payment','delete_sale_with_reconciliation')
  union all select 'Temps réel : ventes, commandes, paiements', count(*) = 3, string_agg(tablename, ', ') from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('sales','customer_orders','payments')
  union all select 'Stocks jamais négatifs', count(*) = 0, count(*)::text from public.products where stock_quantity < 0
  union all select 'Ventes : payé ≤ total', count(*) = 0, count(*)::text from public.sales where amount_paid > total + 0.01
  union all select 'Bons cadeaux : solde entre 0 et le montant initial', count(*) = 0, count(*)::text from public.gift_cards where balance < 0 or balance > initial_amount
)
select ok, nom, detail from checks order by ok, nom;
