-- V95 : corrections issues de l'analyse du 20/12/2026 (accord : « Applique toutes les corrections », 20/12 22 h 15)
-- 1. Livraison offerte : le seuil se compare au montant APRÈS remise (code promo).
-- 2. Clôture d'exercice : pas de verrou automatique s'il reste un inventaire ouvert ou une vente en brouillon
--    datée de l'exercice ; l'exercice passe « en clôture », une notification prévient, le propriétaire clôture d'un bouton.
-- 3. Chemin de recherche fixé sur 3 fonctions internes ; index en double retiré sur audit_logs.
-- Retour arrière : myra_v95_rollback.sql
do $v95$
declare d text; o text;
begin
  -- 1. place_public_order
  d := pg_get_functiondef('public.place_public_order'::regproc); o := d;
  d := replace(d, E'  if v_shop.free_delivery_from is not null and v_sub >= v_shop.free_delivery_from then v_fee := 0; end if;\n', '');
  d := replace(d, E'  update public.customer_orders set subtotal = v_sub, discount = v_disc, delivery_fee = v_fee, total = v_sub - v_disc,',
                  E'  -- V95 : livraison offerte selon le montant après remise\n  if v_shop.free_delivery_from is not null and (v_sub - v_disc) >= v_shop.free_delivery_from then v_fee := 0; end if;\n  update public.customer_orders set subtotal = v_sub, discount = v_disc, delivery_fee = v_fee, total = v_sub - v_disc,');
  if d = o or position('(v_sub - v_disc) >= v_shop.free_delivery_from' in d) = 0 or position('v_sub >= v_shop.free_delivery_from' in d) > 0 then
    raise exception 'V95 : place_public_order inattendue, rien changé';
  end if;
  execute d;

  -- 2. myra_fy_rollover
  d := pg_get_functiondef('private.myra_fy_rollover'::regproc); o := d;
  d := replace(d, E'    begin\n      perform private.myra_fy_close(r.year, null);',
E'    -- V95 : pas de verrou tant qu’un inventaire est ouvert ou qu’une vente de l’exercice est en brouillon\n'
'    if exists (select 1 from public.inventory_sessions s where s.status = ''open'')\n'
'       or exists (select 1 from public.sales s where s.status = ''draft'' and extract(year from (s.sale_date at time zone ''Africa/Brazzaville''))::int = r.year) then\n'
'      update public.fiscal_years set status = ''closing'', closing_started_at = coalesce(closing_started_at, now()) where year = r.year and status = ''open'';\n'
'      if found then\n'
'        perform private.myra_push(''summary'', ''Clôture '' || r.year || '' en attente'',\n'
'          ''Un inventaire est encore ouvert ou une vente datée de '' || r.year || '' est en brouillon. Réglez ce point, puis clôturez l’exercice dans Exercices comptables.'',\n'
'          ''./#/fiscal'', ''cloture-'' || r.year, null);\n'
'      end if;\n'
'      continue;\n'
'    end if;\n'
'    begin\n      perform private.myra_fy_close(r.year, null);');
  if d = o then raise exception 'V95 : myra_fy_rollover inattendue, rien changé'; end if;
  execute d;
end $v95$;

alter function private.myra_ean13(text) set search_path = '';
alter function private.myra_is_gtin(text) set search_path = '';
alter function private.myra_phone_key(text) set search_path = '';
drop index if exists public.audit_logs_user_idx;
