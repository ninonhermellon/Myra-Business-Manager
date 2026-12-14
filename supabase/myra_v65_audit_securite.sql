-- =====================================================================================================
-- Myra V64 (audit technique) : migration « myra_v65_audit_securite »
-- Purement additive : aucune table supprimée, aucune donnée modifiée ou effacée.
-- Retour arrière : supabase/rollback/myra_v65_rollback.sql
--
-- 1. Défense en profondeur : le rôle anonyme (visiteurs du site) perd les droits d'écriture directe sur les tables.
--    Ces droits étaient déjà sans effet (RLS activé sur les 101 tables, aucune politique pour les visiteurs) : le site
--    public écrit uniquement par des fonctions contrôlées (place_public_order, save_shop_cart, submit_product_review…).
-- 2. Anti-abus : limite par connexion (adresse IP chiffrée, jamais conservée en clair, effacée après 2 jours) sur les
--    commandes en ligne, les avis et les paniers. S'ajoute aux limites existantes (par téléphone et globales).
--    La direction est prévenue quand une connexion atteint la limite.
-- 3. Mentions légales : nouveaux champs de l'entreprise (forme juridique, capital, directeur de la publication),
--    lus par la page publique /mentions-legales via get_public_legal().
-- 4. Sauvegardes de nuit : 20 tables récentes ajoutées (fournées, inventaires, transferts de stock, droits par rôle…).
-- =====================================================================================================

-- ---------- 1. Droits d'écriture du rôle anonyme ----------
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon;
alter default privileges for role postgres in schema public revoke insert, update, delete, truncate, references, trigger on tables from anon;

-- ---------- 2. Anti-abus par connexion ----------
create table if not exists private.rate_settings (id boolean primary key default true check (id), salt text not null);
insert into private.rate_settings (id, salt) values (true, encode(extensions.gen_random_bytes(24), 'hex')) on conflict (id) do nothing;

create table if not exists private.rate_hits (
  id bigint generated always as identity primary key,
  bucket text not null,
  key_hash text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_lookup on private.rate_hits (bucket, key_hash, at);
create index if not exists rate_hits_at on private.rate_hits (at);
alter table private.rate_settings enable row level security;
alter table private.rate_hits enable row level security;
revoke all on private.rate_settings, private.rate_hits from public, anon, authenticated;

-- Empreinte de la connexion du visiteur : adresse IP transmise par Cloudflare (cf-connecting-ip), sinon la première de
-- x-forwarded-for, passée dans SHA-256 avec un sel secret propre à cette base. Null hors d'un appel venant du site.
create or replace function private.myra_client_key() returns text
language plpgsql stable security definer set search_path = '' as $$
declare h jsonb; ip text;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
  if h is null then return null; end if;
  ip := nullif(trim(coalesce(h->>'cf-connecting-ip', split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1))), '');
  if ip is null then return null; end if;
  return encode(extensions.digest(ip || ':' || (select salt from private.rate_settings limit 1), 'sha256'), 'hex');
end $$;

-- Vrai seulement pour un appel du site public sans compte connecté (les comptes de l'équipe ne sont jamais limités ici).
create or replace function private.myra_is_public_call() returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  begin r := nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role'; exception when others then r := null; end;
  if r in ('authenticated', 'service_role') then return false; end if;
  return nullif(current_setting('request.headers', true), '') is not null;
end $$;

create or replace function private.myra_rate_limit(p_bucket text, p_max int, p_window interval, p_label text, p_kind text, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_key text; v_n int;
begin
  if not private.myra_is_public_call() then return; end if;
  v_key := private.myra_client_key(); if v_key is null then return; end if;
  select count(*) into v_n from private.rate_hits where bucket = p_bucket and key_hash = v_key and at > now() - p_window;
  if v_n >= p_max then raise exception '%', p_message; end if;
  insert into private.rate_hits (bucket, key_hash) values (p_bucket, v_key);
  if v_n + 1 = p_max then
    perform private.myra_push(p_kind, 'Activité inhabituelle sur le site',
      p_label || ' : ' || p_max || ' fois en peu de temps depuis la même connexion. Les suivantes sont bloquées pendant un moment. Vérifiez les dernières entrées.',
      case when p_kind = 'reviews' then './#/reviews' else './#/orders' end, 'abus-' || p_bucket || '-' || left(v_key, 10), null);
  end if;
end $$;

create or replace function private.myra_rate_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'customer_orders' then
    if new.source = 'web' then
      perform private.myra_rate_limit('commande', 10, interval '1 hour', 'Commandes en ligne', 'orders',
        'Plusieurs commandes viennent déjà d''être passées depuis votre connexion. Réessayez dans un moment ou écrivez-nous sur WhatsApp.');
    end if;
  elsif tg_table_name = 'product_reviews' then
    perform private.myra_rate_limit('avis', 6, interval '1 hour', 'Avis sur les produits', 'reviews',
      'Trop d''avis envoyés depuis votre connexion. Réessayez un peu plus tard.');
  elsif tg_table_name = 'shop_carts' then
    perform private.myra_rate_limit('panier', 120, interval '1 hour', 'Paniers enregistrés', 'orders',
      'Trop de paniers enregistrés depuis votre connexion.');
  end if;
  return new;
end $$;

drop trigger if exists trg_myra_rate_orders on public.customer_orders;
create trigger trg_myra_rate_orders before insert on public.customer_orders for each row execute function private.myra_rate_trigger();
drop trigger if exists trg_myra_rate_reviews on public.product_reviews;
create trigger trg_myra_rate_reviews before insert on public.product_reviews for each row execute function private.myra_rate_trigger();
drop trigger if exists trg_myra_rate_carts on public.shop_carts;
create trigger trg_myra_rate_carts before insert on public.shop_carts for each row execute function private.myra_rate_trigger();

revoke all on function private.myra_client_key(), private.myra_is_public_call(), private.myra_rate_limit(text, int, interval, text, text, text), private.myra_rate_trigger() from public, anon, authenticated;

-- Résumé pour la direction (écran Sécurité) : connexions ayant atteint une limite sur 7 jours. Aucune adresse IP n'est rendue.
create or replace function public.get_abuse_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(private.current_staff_role(), '') not in ('owner', 'admin', 'manager') then raise exception 'Réservé à la direction.'; end if;
  return jsonb_build_object(
    'hits_24h', (select coalesce(jsonb_object_agg(bucket, n), '{}'::jsonb) from (select bucket, count(*) n from private.rate_hits where at > now() - interval '24 hours' group by bucket) x),
    'alerts_7d', (select count(*) from public.app_notifications where tag like 'abus-%' and created_at > now() - interval '7 days'),
    'last_alert', (select max(created_at) from public.app_notifications where tag like 'abus-%'));
end $$;
revoke all on function public.get_abuse_summary() from public, anon;
grant execute on function public.get_abuse_summary() to authenticated;

-- Ménage : les empreintes de connexion sont effacées après 2 jours.
do $$ begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'myra-anti-abus-menage';
  perform cron.schedule('myra-anti-abus-menage', '50 2 * * *', 'delete from private.rate_hits where at < now() - interval ''2 days''');
end $$;

-- ---------- 3. Mentions légales ----------
alter table public.company_settings add column if not exists legal_form text;
alter table public.company_settings add column if not exists share_capital text;
alter table public.company_settings add column if not exists publication_director text;

create or replace function public.get_public_legal() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'name', c.company_name, 'legal_form', nullif(trim(c.legal_form), ''), 'share_capital', nullif(trim(c.share_capital), ''),
    'rccm', nullif(trim(c.rccm), ''), 'niu', nullif(trim(c.tax_id), ''), 'address', nullif(trim(c.address), ''),
    'phone', nullif(trim(c.phone), ''), 'email', nullif(trim(c.email), ''), 'director', nullif(trim(c.publication_director), ''),
    'vat_registered', coalesce(c.vat_registered, false), 'updated_at', c.updated_at,
    'whatsapp', nullif(trim(s.whatsapp), ''), 'hours', nullif(trim(s.hours), ''))
  from public.company_settings c left join public.shop_settings s on true
  order by c.created_at limit 1
$$;
revoke all on function public.get_public_legal() from public;
grant execute on function public.get_public_legal() to anon, authenticated;

-- ---------- 4. Sauvegardes de nuit : tables récentes ----------
-- Les tables de paiement en ligne (saspay_payments, provider_payments, momo_requests) et les jetons d'accès
-- (liens espace client, documents partagés, abonnements aux notifications) restent volontairement hors de la
-- restauration table par table : remettre un ancien état de paiement pourrait faire valider deux fois un paiement.
-- Elles sont couvertes par la sauvegarde complète hors site (voir SAUVEGARDES.md).
create or replace function private.myra_backup_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['company_settings','shop_settings','customers','product_categories','products','product_bundle_items','suppliers','raw_material_categories','raw_materials','recipes','recipe_items',
    'sales','sale_items','payments','sale_returns','sale_return_items','customer_orders','customer_order_items','recurring_orders','expense_categories','expenses','cash_accounts','cash_transactions',
    'cash_closings','purchase_orders','purchase_order_items','production_batches','product_movements','raw_material_movements','promo_campaigns','loyalty_accounts','loyalty_transactions','gift_cards',
    'gift_card_transactions','employees','delivery_zones','quotes','quote_items','product_lots','complaints','order_reviews','product_reviews',
    'equipment','equipment_events','temperature_logs','cleaning_tasks','cleaning_logs','lot_recalls','lot_recall_contacts','message_settings','customer_messages','payment_links',
    'hr_settings','payslips','leave_requests','shifts','employee_contracts','admin_deadlines','accounting_accounts','accounting_entries','bank_statement_lines','attendance','salary_advances',
    -- V64 (audit)
    'business_goals','sales_targets','cash_reconciliations','catering_events','customer_prices','volume_prices','expense_budgets','recurring_expenses',
    'inventory_sessions','inventory_lines','stock_locations','location_stock','stock_transfers','payment_schedules','referral_rewards','message_campaigns',
    'preorder_batches','preorder_batch_items','role_permissions','user_ui_prefs']
$$;

notify pgrst, 'reload schema';
