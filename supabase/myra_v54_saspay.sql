-- LSM Business Manager V54 — Paiement en ligne SasPay (MTN MoMo, Airtel Money, carte) pour la boutique et les liens de paiement.
--
-- Ce que fait cette migration (rejouable, aucune donnée supprimée, aucune règle d'accès existante modifiée) :
--   1. shop_settings : saspay_enabled (désactivé par défaut) et saspay_methods (moyens proposés, vide par défaut).
--   2. saspay_payments : une ligne par session de paiement SasPay (montant attendu, statut vérifié, frais, référence…).
--      Lecture : propriétaire, administrateurs, gérant, comptable (comme provider_payments). Écriture : fonction serveur seulement.
--   3. saspay_apply : seule porte d'écriture du résultat d'un paiement (appelée par la fonction myra-saspay avec la clé service).
--      Ligne verrouillée → une commande n'est validée qu'une fois ; un second paiement est signalé « à vérifier », jamais compté deux fois.
--   4. place_public_order : accepte une commande « à payer en ligne » (référence 'SASPAY') ; la commande reste « non payée »
--      tant que SasPay n'a pas confirmé. Corrige au passage le total renvoyé à la boutique (produits seulement, règle V49).
--   5. Boutique, lien de paiement, suivi : les moyens SasPay ouverts sont publiés (aucune donnée sensible).
--   6. pg_cron : revérification des paiements en attente toutes les 3 minutes (seulement s'il y en a).

-- 0. Outil de modification d'une fonction existante (même principe que la V49) : applique une série de remplacements précis
--    puis recrée la fonction UNE seule fois (les étapes intermédiaires n'ont pas à être valides). Un remplacement déjà présent
--    est ignoré (migration rejouable) ; un passage attendu introuvable fait tout échouer (rien n'est alors modifié).
create or replace function private.myra_v54_patch(p_fn regprocedure, p_from text[], p_to text[])
returns void language plpgsql set search_path to '' as $$
declare v_def text := pg_get_functiondef(p_fn); v_new text := v_def; i int;
begin
  if coalesce(array_length(p_from, 1), 0) <> coalesce(array_length(p_to, 1), 0) then raise exception 'V54 : remplacements incomplets'; end if;
  for i in 1 .. coalesce(array_length(p_from, 1), 0) loop
    continue when position(p_to[i] in v_new) > 0;
    if position(p_from[i] in v_new) = 0 then raise exception 'V54 : passage introuvable dans % : %', p_fn, left(p_from[i], 80); end if;
    v_new := replace(v_new, p_from[i], p_to[i]);
  end loop;
  if v_new <> v_def then execute v_new; end if;
end $$;
revoke all on function private.myra_v54_patch(regprocedure, text[], text[]) from public;

-- 1. Réglages de la boutique
alter table public.shop_settings add column if not exists saspay_enabled boolean not null default false;
alter table public.shop_settings add column if not exists saspay_methods text[] not null default '{}'::text[];
alter table public.shop_settings drop constraint if exists shop_settings_saspay_methods_check;
alter table public.shop_settings add constraint shop_settings_saspay_methods_check check (saspay_methods <@ array['mtn_momo','airtel_money','card']::text[]);

-- 2. Paiements SasPay
create table if not exists public.saspay_payments (
  id text primary key,                                   -- notre référence (SPY + 16 caractères), envoyée à SasPay dans metadata.myra_ref
  public_token text not null unique,                     -- jeton de la page de retour paiement.html?t=…
  session_id uuid unique,                                -- session de checkout SasPay
  checkout_url text,
  transaction_id uuid,                                   -- transaction SasPay, connue une fois le paiement tenté
  transaction_reference text,                            -- référence SasPay (ex. TXN-20261207-000512)
  external_reference text,                               -- référence de l'opérateur
  order_id uuid references public.customer_orders(id) on delete set null,
  link_id uuid references public.payment_links(id) on delete set null,
  method_requested text not null check (method_requested in ('mtn_momo','airtel_money','card')),
  method text check (method is null or method in ('mtn_momo','airtel_money','card')),
  network_code text, network_name text,
  amount numeric(14,2) not null check (amount > 0),     -- montant attendu, lu dans la commande ou le lien (jamais envoyé par le navigateur)
  currency text not null default 'XAF',
  paid_currency text, requested_amount numeric(14,2),   -- ce que SasPay a réellement traité
  charged numeric(14,2),                                 -- débité au client (frais compris si « ADD_ON »)
  net_amount numeric(14,2),                              -- ce qui revient à la boutique
  fees numeric(14,2),
  status text not null default 'PENDING' check (status in ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED','REVIEW')),
  status_detail text,
  customer_name text, customer_phone text,
  paid_at timestamptz, settled_at timestamptz, last_checked_at timestamptz, checks integer not null default 0,
  raw jsonb,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint saspay_payments_target check (order_id is not null or link_id is not null or status <> 'PENDING')
);
create index if not exists saspay_payments_order_idx on public.saspay_payments (order_id);
create index if not exists saspay_payments_link_idx on public.saspay_payments (link_id);
create index if not exists saspay_payments_pending_idx on public.saspay_payments (created_at) where status in ('PENDING','FAILED');
create unique index if not exists saspay_payments_transaction_key on public.saspay_payments (transaction_id) where transaction_id is not null;

-- Règles d'accès : lecture par la direction et la comptabilité, aucune écriture depuis l'application ni pour les visiteurs.
-- Justification : ces lignes ne sont écrites que par la fonction serveur myra-saspay (clé service), après vérification auprès de SasPay.
select private.myra_v29_policies('saspay_payments', array['owner','admin','manager','accountant'], array[]::text[]);
revoke insert, update, delete on public.saspay_payments from authenticated;
revoke all on public.saspay_payments from anon;

-- 3. Écriture du résultat d'un paiement (clé service uniquement)
create or replace function public.saspay_apply(p_id text, p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  r public.saspay_payments%rowtype; o public.customer_orders%rowtype;
  v_service boolean := coalesce(current_setting('request.jwt.claims', true)::jsonb->>'role', '') = 'service_role';
  v_status text := upper(coalesce(nullif(p->>'status', ''), 'PENDING'));
  v_tx uuid := case when coalesce(p->>'transaction_id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (p->>'transaction_id')::uuid end;
  v_method text; v_label text; v_ref text; v_req numeric; v_cur text; v_review text; v_dup boolean; v_link text;
begin
  if not v_service then raise exception 'Accès refusé.'; end if;
  if v_status not in ('PENDING','SUCCESS','FAILED','CANCELLED','EXPIRED') then raise exception 'Statut invalide.'; end if;
  select * into r from public.saspay_payments where id = p_id for update;
  if not found then raise exception 'Paiement introuvable.'; end if;
  if r.status in ('SUCCESS','REVIEW') then return jsonb_build_object('status', r.status, 'already', true); end if;
  v_dup := v_tx is not null and exists (select 1 from public.saspay_payments x where x.transaction_id = v_tx and x.id <> p_id);

  v_method := case when p->>'method' in ('mtn_momo','airtel_money','card') then p->>'method' else r.method_requested end;
  v_label := case v_method when 'mtn_momo' then 'MTN MoMo' when 'airtel_money' then 'Airtel Money' else 'carte' end;
  v_req := nullif(p->>'requested_amount', '')::numeric; v_cur := upper(nullif(p->>'currency', ''));
  update public.saspay_payments set
      transaction_id = case when v_dup then transaction_id else coalesce(v_tx, transaction_id) end,
      transaction_reference = coalesce(left(nullif(p->>'transaction_reference', ''), 80), transaction_reference),
      external_reference = coalesce(left(nullif(p->>'external_reference', ''), 120), external_reference),
      network_code = coalesce(left(nullif(p->>'network_code', ''), 40), network_code), network_name = coalesce(left(nullif(p->>'network_name', ''), 80), network_name),
      method = case when p ? 'method' then v_method else method end,
      paid_currency = coalesce(v_cur, paid_currency), requested_amount = coalesce(v_req, requested_amount),
      charged = coalesce(nullif(p->>'charged', '')::numeric, charged), net_amount = coalesce(nullif(p->>'net_amount', '')::numeric, net_amount),
      fees = coalesce(nullif(p->>'fees', '')::numeric, fees),
      status_detail = coalesce(left(nullif(p->>'detail', ''), 300), status_detail),
      raw = coalesce(raw, '{}'::jsonb) || coalesce(p->'raw', '{}'::jsonb),
      last_checked_at = now(), checks = checks + 1, updated_at = now()
   where id = p_id;

  if v_status <> 'SUCCESS' then
    update public.saspay_payments set status = v_status where id = p_id and status is distinct from v_status;
    return jsonb_build_object('status', v_status);
  end if;

  -- Paiement confirmé par SasPay : contrôles avant de valider quoi que ce soit
  v_ref := coalesce(nullif(left(p->>'transaction_reference', 80), ''), v_tx::text, r.id);
  if v_tx is null then
    v_review := 'Paiement annoncé sans identifiant de transaction : à vérifier dans SasPay.';
  elsif v_dup then
    v_review := 'Transaction déjà rattachée à un autre paiement : à vérifier dans SasPay.';
  elsif not ((v_cur = r.currency and coalesce(v_req, 0) + 0.5 >= r.amount) or coalesce((p->>'session_paid')::boolean, false)) then
    v_review := format('Montant ou devise différents de l''attendu (%s %s reçus pour %s %s) : à vérifier dans SasPay.', coalesce(v_req::text, '?'), coalesce(v_cur, '?'), r.amount, r.currency);
  end if;
  if v_review is null and r.order_id is not null then
    select * into o from public.customer_orders where id = r.order_id for update;
    if not found then v_review := 'Commande introuvable : paiement à rattacher à la main.';
    elsif o.payment_status = 'paid' then v_review := 'Commande déjà payée : ce second paiement est à rembourser ou à affecter.';
    elsif o.status in ('cancelled','converted') then v_review := 'Commande annulée ou déjà facturée : paiement à affecter à la main.';
    elsif round(o.total) > r.amount + 0.5 then v_review := 'Le montant de la commande a changé depuis le paiement : à vérifier.';
    end if;
  elsif v_review is null and r.link_id is not null then
    select status into v_link from public.payment_links where id = r.link_id for update;
    if v_link is null then v_review := 'Lien de paiement introuvable : paiement à rattacher à la main.';
    elsif v_link = 'paid' then v_review := 'Lien déjà payé : ce second paiement est à rembourser ou à affecter.';
    elsif v_link = 'cancelled' then v_review := 'Lien annulé avant le paiement : paiement à affecter à la main.';
    end if;
  end if;
  if v_review is not null then
    update public.saspay_payments set status = 'REVIEW', status_detail = v_review, paid_at = coalesce(nullif(p->>'paid_at', '')::timestamptz, now()) where id = p_id;
    perform private.myra_push('payments', '⚠ Paiement en ligne à vérifier', left(coalesce((select order_number from public.customer_orders where id = r.order_id), (select label from public.payment_links where id = r.link_id), r.id) || ' · ' || private.myra_fcfa(r.amount) || ' · ' || v_review, 500), './#/saspay', 'saspay-' || r.id, null);
    return jsonb_build_object('status', 'REVIEW');
  end if;

  if r.order_id is not null then
    update public.customer_orders set payment_status = 'paid', payment_method = v_method, payment_reference = v_ref,
           payment_verified_at = now(), payment_verified_by = null, updated_at = now(),
           notes = concat_ws(E'\n', notes, 'Payé en ligne par ' || v_label || ' via SasPay ✔ (transaction ' || v_ref || ')')
     where id = r.order_id;
  elsif r.link_id is not null then
    perform public.settle_payment_link(r.link_id, v_method, v_ref);
  end if;
  update public.saspay_payments set status = 'SUCCESS', status_detail = 'Paiement confirmé par SasPay.', paid_at = coalesce(nullif(p->>'paid_at', '')::timestamptz, now()), settled_at = now() where id = p_id;
  perform private.myra_push('payments', '💳 Paiement en ligne reçu',
    coalesce((select order_number from public.customer_orders where id = r.order_id), (select label from public.payment_links where id = r.link_id), r.id) || ' · ' || private.myra_fcfa(r.amount) || ' · ' || v_label || ' (SasPay)',
    './#/saspay', 'saspay-' || r.id, null);
  return jsonb_build_object('status', 'SUCCESS');
end $$;
revoke all on function public.saspay_apply(text, jsonb) from public, anon, authenticated;
grant execute on function public.saspay_apply(text, jsonb) to service_role;

-- 4. Commande de la boutique « à payer en ligne » + total renvoyé = produits (règle V49, déjà assurée en base par le
--    déclencheur trg_myra_order_total_hors_livraison : la boutique affiche maintenant le même total que la base).
select private.myra_v54_patch('public.place_public_order(text,text,text,text,text,date,text,jsonb,text,text,text,text,text,uuid,text)'::regprocedure,
  array[
    'v_status text := ''unpaid'';',
    E'  if v_pay not in (''cash_on_delivery'',''card'') then\n    if v_ref is null',
    E'      case v_pay when ''mtn_momo'' then ''Paiement MTN MoMo à vérifier',
    'else ''Paiement à la livraison'' end end,',
    'total = v_sub - v_disc + v_fee,',
    'private.myra_fcfa(v_sub - v_disc + v_fee)',
    '''total'', v_sub - v_disc + v_fee,'],
  array[
    'v_status text := ''unpaid''; v_online boolean := false;',
    E'  if v_ref = ''SASPAY'' then\n    -- V54 : paiement en ligne SasPay, confirmé plus tard par la fonction serveur (jamais par le navigateur)\n    if not (coalesce(v_shop.saspay_enabled, false) and v_pay = any(coalesce(v_shop.saspay_methods, ''{}''::text[]))) then raise exception ''Le paiement en ligne n''''est pas disponible pour ce moyen de paiement.''; end if;\n    v_online := true; v_ref := null; v_payer := null;\n  elsif v_pay not in (''cash_on_delivery'',''card'') then\n    if v_ref is null',
    E'      case when v_online then ''Paiement en ligne SasPay ('' || case v_pay when ''mtn_momo'' then ''MTN MoMo'' when ''airtel_money'' then ''Airtel Money'' else ''carte'' end || '') en attente : la commande passe « payée » automatiquement après vérification.'' else\n      case v_pay when ''mtn_momo'' then ''Paiement MTN MoMo à vérifier',
    'else ''Paiement à la livraison'' end end end,',
    'total = v_sub - v_disc,',
    'private.myra_fcfa(v_sub - v_disc)',
    '''total'', v_sub - v_disc, ''delivery_to_driver'', v_fee > 0, ''online'', v_online,']);

-- 5. Moyens SasPay publiés (boutique, lien de paiement, suivi de commande, écran Liens de paiement)
select private.myra_v54_patch('public.get_public_catalog()'::regprocedure,
  array['''card'', coalesce(s.card_payments_enabled, false),'],
  array['''card'', coalesce(s.card_payments_enabled, false), ''saspay'', case when coalesce(s.saspay_enabled, false) then to_jsonb(s.saspay_methods) else ''[]''::jsonb end,']);
select private.myra_v54_patch('public.get_payment_link(text)'::regprocedure,
  array['''card'', coalesce(sh.card_payments_enabled, false), ''whatsapp'', sh.whatsapp);'],
  array['''card'', coalesce(sh.card_payments_enabled, false), ''whatsapp'', sh.whatsapp,
    ''saspay'', case when coalesce(sh.saspay_enabled, false) then to_jsonb(sh.saspay_methods) else ''[]''::jsonb end);']);
create or replace function public.get_public_payment_options()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('momo_api', coalesce(momo_api_enabled, false), 'airtel_api', coalesce(airtel_api_enabled, false), 'card', coalesce(card_payments_enabled, false),
                            'saspay', case when coalesce(saspay_enabled, false) then to_jsonb(saspay_methods) else '[]'::jsonb end)
    from public.shop_settings limit 1
$$;
create or replace function public.get_public_order_payment(p_number text, p_phone text)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('method', o.payment_method, 'status', o.payment_status, 'delivery_fee', o.delivery_fee, 'zone', o.delivery_zone,
           'saspay', (select case when coalesce(s.saspay_enabled, false) then to_jsonb(s.saspay_methods) else '[]'::jsonb end from public.shop_settings s limit 1),
           'online', (select jsonb_build_object('status', sp.status, 'method', coalesce(sp.method, sp.method_requested), 'at', sp.created_at)
                        from public.saspay_payments sp where sp.order_id = o.id order by sp.created_at desc limit 1))
    from public.customer_orders o join public.customers c on c.id = o.customer_id
   where o.order_number = upper(trim(p_number))
     and right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 8) = right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 8)
     and length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 8
   limit 1
$$;
grant execute on function public.get_public_payment_options() to anon, authenticated;
grant execute on function public.get_public_order_payment(text, text) to anon, authenticated;

-- 6. Revérification automatique des paiements en attente (la fonction serveur interroge SasPay ; rien n'est envoyé s'il n'y a rien à vérifier)
create or replace function private.myra_saspay_sweep()
returns void language plpgsql security definer set search_path to '' as $$
declare c public.push_config%rowtype;
begin
  if not exists (select 1 from public.saspay_payments where status in ('PENDING','FAILED') and created_at > now() - interval '48 hours'
                   and (last_checked_at is null or last_checked_at < now() - interval '100 seconds')) then return; end if;
  select * into c from public.push_config limit 1; if not found or c.function_url is null then return; end if;
  perform net.http_post(url := replace(c.function_url, 'myra-push', 'myra-saspay'), body := jsonb_build_object('action', 'sweep'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-myra-hook', c.hook_secret), timeout_milliseconds := 25000);
exception when others then raise warning 'Vérification SasPay : %', sqlerrm;
end $$;
revoke all on function private.myra_saspay_sweep() from public;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'myra-saspay-verification') then perform cron.unschedule('myra-saspay-verification'); end if;
  perform cron.schedule('myra-saspay-verification', '*/3 * * * *', 'select private.myra_saspay_sweep()');
end $$;
