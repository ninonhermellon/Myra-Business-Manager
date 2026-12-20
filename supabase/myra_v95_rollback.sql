-- Retour arrière V95
do $r95$
declare d text; o text;
begin
  d := pg_get_functiondef('public.place_public_order'::regproc); o := d;
  d := replace(d, E'  -- V95 : livraison offerte selon le montant après remise\n  if v_shop.free_delivery_from is not null and (v_sub - v_disc) >= v_shop.free_delivery_from then v_fee := 0; end if;\n', '');
  d := replace(d, E'  if v_shop.min_order > 0 and v_sub < v_shop.min_order then raise exception ''Le minimum de commande est de % FCFA.'', v_shop.min_order; end if;\n',
                  E'  if v_shop.min_order > 0 and v_sub < v_shop.min_order then raise exception ''Le minimum de commande est de % FCFA.'', v_shop.min_order; end if;\n  if v_shop.free_delivery_from is not null and v_sub >= v_shop.free_delivery_from then v_fee := 0; end if;\n');
  if d = o then raise exception 'Retour V95 : place_public_order inattendue'; end if;
  execute d;
  d := pg_get_functiondef('private.myra_fy_rollover'::regproc); o := d;
  d := regexp_replace(d, E'    -- V95 : pas de verrou.*?      continue;\n    end if;\n', '', 's');
  if d = o then raise exception 'Retour V95 : myra_fy_rollover inattendue'; end if;
  execute d;
end $r95$;
alter function private.myra_ean13(text) reset search_path;
alter function private.myra_is_gtin(text) reset search_path;
alter function private.myra_phone_key(text) reset search_path;
create index if not exists audit_logs_user_idx on public.audit_logs using btree (user_id);
-- Réglages changés en V95 (valeurs d'avant)
update public.shop_settings set saspay_enabled = true, announcement = 'Livraison gratuite à partir de 30.000 FCFA' where id = true;
update public.user_ui_prefs set menu = jsonb_set(menu, '{hidden}', '[]'::jsonb) where user_id = 'ae636736-befa-4faf-b191-cf6b7c952d83';
