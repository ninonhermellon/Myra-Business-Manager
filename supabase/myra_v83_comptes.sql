-- V83 : comptes de trésorerie complets (carte prépayée, numéros, compte par défaut par opérateur)
begin;
alter table public.cash_accounts
  add column if not exists phone_number text,
  add column if not exists account_last4 text,
  add column if not exists card_network text,
  add column if not exists is_default boolean not null default false;
alter table public.cash_accounts drop constraint if exists cash_accounts_account_type_check;
alter table public.cash_accounts add constraint cash_accounts_account_type_check check (account_type = any (array['cash','mobile_money','bank','prepaid_card']));
alter table public.cash_accounts add constraint cash_accounts_phone_check check (phone_number is null or phone_number ~ '^[+0-9 ]{6,20}$');
alter table public.cash_accounts add constraint cash_accounts_last4_check check (account_last4 is null or account_last4 ~ '^[0-9]{4}$');
alter table public.cash_accounts add constraint cash_accounts_network_check check (card_network is null or card_network = any (array['visa','mastercard','other']));

-- Compte choisi par défaut pour chaque mode de paiement : d'abord celui marqué « par défaut », puis le plus ancien.
create or replace function private.myra_cash_account_for(p_account uuid, p_method text)
 returns uuid language sql stable security definer set search_path to ''
as $function$
  select coalesce(
    (select id from public.cash_accounts where id = p_account and is_active),
    (select id from public.cash_accounts where is_active and account_type = 'mobile_money' and p_method = 'mtn_momo' and coalesce(provider, name) ilike '%MTN%' order by is_default desc, created_at limit 1),
    (select id from public.cash_accounts where is_active and account_type = 'mobile_money' and p_method = 'airtel_money' and coalesce(provider, name) ilike '%Airtel%' order by is_default desc, created_at limit 1),
    (select id from public.cash_accounts where is_active and p_method = 'card' and account_type in ('prepaid_card','bank') order by is_default desc, (account_type = 'prepaid_card') desc, created_at limit 1),
    (select id from public.cash_accounts where is_active and account_type = case
        when p_method in ('mtn_momo','airtel_money') then 'mobile_money'
        when p_method in ('bank_transfer','card') then 'bank' else 'cash' end order by is_default desc, created_at limit 1),
    (select id from public.cash_accounts where is_active and name = 'Caisse principale' limit 1),
    (select id from public.cash_accounts where is_active and account_type = 'cash' order by created_at limit 1),
    (select id from public.cash_accounts where is_active order by created_at limit 1))
$function$;

-- L'encaissement garde le compte choisi quand il correspond au mode de paiement (plusieurs comptes MTN ou Airtel possibles).
create or replace function public.register_sale_payment(p_sale_id uuid, p_cash_account_id uuid, p_amount numeric, p_payment_method text, p_idempotency_key uuid, p_reference text default null::text, p_notes text default null::text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user_id uuid := auth.uid(); v_role text; v_sale public.sales%rowtype; v_account public.cash_accounts%rowtype; v_payment_id uuid; v_new_paid numeric; v_type text; v_prov text;
begin
  if v_user_id is null then raise exception 'Authentification requise'; end if;
  select role into v_role from public.profiles where id = v_user_id and is_active = true;
  if v_role is null or v_role not in ('owner','admin','manager','sales','accountant') then raise exception 'Permission insuffisante pour enregistrer un paiement'; end if;
  if p_idempotency_key is null then raise exception 'Une clé d’idempotence est obligatoire'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Le montant du paiement doit être supérieur à zéro'; end if;
  select id into v_payment_id from public.payments where idempotency_key = p_idempotency_key;
  if v_payment_id is not null then return jsonb_build_object('success', true, 'duplicate_request', true, 'payment_id', v_payment_id); end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'Vente introuvable'; end if;
  select id into v_payment_id from public.payments where idempotency_key = p_idempotency_key;
  if v_payment_id is not null then return jsonb_build_object('success', true, 'duplicate_request', true, 'payment_id', v_payment_id); end if;
  if v_sale.status not in ('confirmed','partially_paid') then raise exception 'Le paiement est impossible pour une vente au statut %', v_sale.status; end if;
  if coalesce(v_sale.shipping_fee, 0) > 0 and abs(p_amount - (v_sale.total - v_sale.amount_paid + v_sale.shipping_fee)) < 0.01 then p_amount := v_sale.total - v_sale.amount_paid; end if;
  if p_amount > (v_sale.total - v_sale.amount_paid) then raise exception 'Le paiement dépasse le solde restant : %', (v_sale.total - v_sale.amount_paid); end if;
  select account_type, coalesce(provider, name) into v_type, v_prov from public.cash_accounts where id = p_cash_account_id;
  if not coalesce(
       (p_payment_method = 'mtn_momo' and v_type = 'mobile_money' and v_prov ilike '%MTN%')
    or (p_payment_method = 'airtel_money' and v_type = 'mobile_money' and v_prov ilike '%Airtel%')
    or (p_payment_method = 'bank_transfer' and v_type = 'bank')
    or (p_payment_method = 'card' and v_type in ('bank','prepaid_card'))
    or (p_payment_method not in ('mtn_momo','airtel_money','bank_transfer','card') and v_type = 'cash'), false) then
    p_cash_account_id := coalesce(private.myra_cash_account_for(null, p_payment_method), p_cash_account_id);
  end if;
  select * into v_account from public.cash_accounts where id = p_cash_account_id and is_active = true for update;
  if not found then raise exception 'Compte de trésorerie inactif ou introuvable'; end if;
  insert into public.payments (sale_id, payment_date, amount, payment_method, direction, reference, notes, received_by, idempotency_key)
  values (p_sale_id, now(), p_amount, p_payment_method, 'incoming', p_reference, p_notes, v_user_id, p_idempotency_key) returning id into v_payment_id;
  insert into public.cash_transactions (cash_account_id, transaction_date, direction, amount, source_type, source_id, description, created_by)
  values (p_cash_account_id, now(), 'in', p_amount, 'payment', v_payment_id, 'Encaissement de la vente ' || v_sale.sale_number, v_user_id);
  update public.cash_accounts set current_balance = current_balance + p_amount where id = p_cash_account_id;
  v_new_paid := v_sale.amount_paid + p_amount;
  update public.sales set amount_paid = v_new_paid, status = case when v_new_paid >= total then 'paid' else 'partially_paid' end, updated_at = now() where id = p_sale_id;
  return jsonb_build_object('success', true, 'duplicate_request', false, 'payment_id', v_payment_id, 'sale_id', p_sale_id, 'amount_paid', v_new_paid,
    'remaining_balance', v_sale.total - v_new_paid, 'cash_account_id', p_cash_account_id);
end; $function$;
commit;
