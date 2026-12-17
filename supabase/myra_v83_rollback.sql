-- Retour arrière V83 (à n'utiliser que si aucun compte « Carte prépayée » n'a été créé)
begin;
create or replace function private.myra_cash_account_for(p_account uuid, p_method text)
 returns uuid language sql stable security definer set search_path to ''
as $function$
  select coalesce(
    (select id from public.cash_accounts where id = p_account and is_active),
    (select id from public.cash_accounts where is_active and account_type = 'mobile_money' and p_method = 'mtn_momo' and coalesce(provider, name) ilike '%MTN%' order by created_at limit 1),
    (select id from public.cash_accounts where is_active and account_type = 'mobile_money' and p_method = 'airtel_money' and coalesce(provider, name) ilike '%Airtel%' order by created_at limit 1),
    (select id from public.cash_accounts where is_active and account_type = case
        when p_method in ('mtn_momo','airtel_money') then 'mobile_money'
        when p_method in ('bank_transfer','card') then 'bank' else 'cash' end order by created_at limit 1),
    (select id from public.cash_accounts where is_active and name = 'Caisse principale' limit 1),
    (select id from public.cash_accounts where is_active and account_type = 'cash' order by created_at limit 1),
    (select id from public.cash_accounts where is_active order by created_at limit 1))
$function$;
-- register_sale_payment : redéployer la définition V82 sauvegardée dans myra_v83_register_sale_payment_avant.sql
alter table public.cash_accounts drop constraint if exists cash_accounts_phone_check, drop constraint if exists cash_accounts_last4_check, drop constraint if exists cash_accounts_network_check;
alter table public.cash_accounts drop constraint if exists cash_accounts_account_type_check;
alter table public.cash_accounts add constraint cash_accounts_account_type_check check (account_type = any (array['cash','mobile_money','bank']));
alter table public.cash_accounts drop column if exists phone_number, drop column if exists account_last4, drop column if exists card_network, drop column if exists is_default;
commit;
