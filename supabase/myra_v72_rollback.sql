-- Retour arrière de la V72 (avis importants et réglages des rappels de panier).
update public.role_permissions set pages = array_remove(pages, 'shop_notices') where 'shop_notices' = any(pages);
drop function if exists public.get_shop_notices();
drop table if exists public.shop_notices;
drop function if exists private.myra_notice_touch();
alter table public.shop_settings drop constraint if exists shop_settings_cart_reminder_check;
alter table public.shop_settings drop column if exists cart_reminder_enabled, drop column if exists cart_reminder_after_min,
  drop column if exists cart_reminder_every_min, drop column if exists cart_reminder_max;
notify pgrst, 'reload schema';
