-- Définition V82 de register_sale_payment (retour arrière)
create or replace function public.register_sale_payment(p_sale_id uuid, p_cash_account_id uuid, p_amount numeric, p_payment_method text, p_idempotency_key uuid, p_reference text default null::text, p_notes text default null::text)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user_id uuid := auth.uid(); v_role text; v_sale public.sales%rowtype; v_account public.cash_accounts%rowtype; v_payment_id uuid; v_new_paid numeric; v_type text;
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
  select account_type into v_type from public.cash_accounts where id = p_cash_account_id;
  if v_type is distinct from (case when p_payment_method in ('mtn_momo','airtel_money') then 'mobile_money' when p_payment_method in ('bank_transfer','card') then 'bank' else 'cash' end)
     or p_payment_method in ('mtn_momo','airtel_money') then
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
