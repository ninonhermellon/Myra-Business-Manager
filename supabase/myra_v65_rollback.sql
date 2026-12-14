-- =====================================================================================================
-- Retour arrière de « myra_v65_audit_securite » (à n'utiliser qu'en cas de problème).
-- Ne supprime aucune donnée métier : les trois colonnes légales de company_settings sont conservées
-- (leurs valeurs restent utiles ; les supprimer n'est pas nécessaire au retour arrière).
-- La table private.rate_hits ne contient que des empreintes de connexion de moins de 2 jours.
-- =====================================================================================================

-- Anti-abus par connexion
drop trigger if exists trg_myra_rate_orders on public.customer_orders;
drop trigger if exists trg_myra_rate_reviews on public.product_reviews;
drop trigger if exists trg_myra_rate_carts on public.shop_carts;
do $$ begin perform cron.unschedule(jobid) from cron.job where jobname = 'myra-anti-abus-menage'; end $$;
drop function if exists public.get_abuse_summary();
drop function if exists private.myra_rate_trigger();
drop function if exists private.myra_rate_limit(text, int, interval, text, text, text);
drop function if exists private.myra_is_public_call();
drop function if exists private.myra_client_key();
drop table if exists private.rate_hits;
drop table if exists private.rate_settings;

-- Mentions légales (la page /mentions-legales affichera alors « Non renseigné »)
drop function if exists public.get_public_legal();

-- Droits du rôle anonyme : état d'avant (droits sans effet grâce au RLS, rendus pour un retour strictement identique)
grant insert, update, delete, truncate, references, trigger on all tables in schema public to anon;
alter default privileges for role postgres in schema public grant insert, update, delete, truncate, references, trigger on tables to anon;

-- Liste des tables sauvegardées : état d'avant
create or replace function private.myra_backup_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['company_settings','shop_settings','customers','product_categories','products','product_bundle_items','suppliers','raw_material_categories','raw_materials','recipes','recipe_items',
    'sales','sale_items','payments','sale_returns','sale_return_items','customer_orders','customer_order_items','recurring_orders','expense_categories','expenses','cash_accounts','cash_transactions',
    'cash_closings','purchase_orders','purchase_order_items','production_batches','product_movements','raw_material_movements','promo_campaigns','loyalty_accounts','loyalty_transactions','gift_cards',
    'gift_card_transactions','employees','delivery_zones','quotes','quote_items','product_lots','complaints','order_reviews','product_reviews',
    'equipment','equipment_events','temperature_logs','cleaning_tasks','cleaning_logs','lot_recalls','lot_recall_contacts','message_settings','customer_messages','payment_links',
    'hr_settings','payslips','leave_requests','shifts','employee_contracts','admin_deadlines','accounting_accounts','accounting_entries','bank_statement_lines','attendance','salary_advances']
$$;

notify pgrst, 'reload schema';
