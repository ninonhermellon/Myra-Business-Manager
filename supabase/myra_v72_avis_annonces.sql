-- V72 : avis importants de la boutique (promotions, événements, informations) et rappels de panier non validé.
-- Ajouts uniquement, rejouable. Le site public ne lit les avis que par la fonction get_shop_notices :
-- seuls les avis actifs, dans leur période, et dont la promotion liée est encore valable, sont renvoyés.
-- Les rappels de panier restent dans la boutique (aucun message envoyé au client) : seuls leurs réglages sont ici.

create table if not exists public.shop_notices (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'info' check (kind in ('promo', 'event', 'info', 'alert')),
  title text not null check (char_length(title) between 2 and 90),
  body text not null check (char_length(body) between 2 and 1500),
  promo_id uuid references public.promo_campaigns(id) on delete set null,
  button_label text check (button_label is null or char_length(button_label) <= 40),
  button_target text not null default 'shop' check (button_target in ('none', 'shop', 'cart', 'whatsapp')),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  priority integer not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shop_notices_period check (ends_at is null or starts_at is null or ends_at > starts_at)
);
comment on table public.shop_notices is 'Avis importants affichés à l''ouverture de la boutique en ligne (promotion, événement, information, alerte). Un avis fermé par un client ne réapparaît que s''il est modifié.';

create or replace function private.myra_notice_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists shop_notices_touch on public.shop_notices;
create trigger shop_notices_touch before update on public.shop_notices for each row execute function private.myra_notice_touch();

alter table public.shop_notices enable row level security;
drop policy if exists shop_notices_read on public.shop_notices;
create policy shop_notices_read on public.shop_notices for select to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin', 'manager', 'sales'));
drop policy if exists shop_notices_insert on public.shop_notices;
create policy shop_notices_insert on public.shop_notices for insert to authenticated
  with check ((select private.current_staff_role()) in ('owner', 'admin', 'manager'));
drop policy if exists shop_notices_update on public.shop_notices;
create policy shop_notices_update on public.shop_notices for update to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin', 'manager'))
  with check ((select private.current_staff_role()) in ('owner', 'admin', 'manager'));
drop policy if exists shop_notices_delete on public.shop_notices;
create policy shop_notices_delete on public.shop_notices for delete to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin', 'manager'));
revoke all on public.shop_notices from public, anon, authenticated;
grant select, insert, update, delete on public.shop_notices to authenticated;

-- Réglages des rappels de panier (0 rappel maximum = sans limite)
alter table public.shop_settings add column if not exists cart_reminder_enabled boolean not null default true;
alter table public.shop_settings add column if not exists cart_reminder_after_min integer not null default 30;
alter table public.shop_settings add column if not exists cart_reminder_every_min integer not null default 10;
alter table public.shop_settings add column if not exists cart_reminder_max integer not null default 3;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'shop_settings_cart_reminder_check') then
    alter table public.shop_settings add constraint shop_settings_cart_reminder_check check (
      cart_reminder_after_min between 5 and 1440 and cart_reminder_every_min between 5 and 1440 and cart_reminder_max between 0 and 50);
  end if;
end $$;

create or replace function public.get_shop_notices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notices', coalesce((select jsonb_agg(x.j order by x.priority desc, x.created_at desc) from (
      select n.priority, n.created_at, jsonb_build_object(
        'id', n.id, 'version', floor(extract(epoch from n.updated_at))::bigint, 'kind', n.kind, 'title', n.title, 'body', n.body,
        'button_label', n.button_label, 'button_target', n.button_target, 'starts_at', coalesce(n.starts_at, n.created_at), 'ends_at', n.ends_at,
        'promo', case when pc.id is not null then jsonb_build_object('name', pc.name, 'code', pc.code, 'type', pc.discount_type, 'value', pc.discount_value,
                   'min_order', pc.min_order_amount, 'ends_at', pc.ends_at) end) j
      from public.shop_notices n
      left join public.promo_campaigns pc on pc.id = n.promo_id
        and pc.is_active and (pc.starts_at is null or pc.starts_at <= now()) and (pc.ends_at is null or pc.ends_at > now())
        and (pc.max_uses is null or pc.uses_count < pc.max_uses)
      where n.is_active and (n.starts_at is null or n.starts_at <= now()) and (n.ends_at is null or n.ends_at > now())
        and (n.promo_id is null or pc.id is not null)
      order by n.priority desc, n.created_at desc limit 10) x), '[]'::jsonb),
    'cart', (select jsonb_build_object('enabled', s.cart_reminder_enabled, 'after', s.cart_reminder_after_min, 'every', s.cart_reminder_every_min, 'max', s.cart_reminder_max)
             from public.shop_settings s limit 1)
  );
$$;
revoke all on function public.get_shop_notices() from public;
grant execute on function public.get_shop_notices() to anon, authenticated;

-- Nouvelle page « Avis et annonces » : ouverte au gérant (modification) et au vendeur (lecture), comme la Boutique en ligne
do $$ begin
  if to_regclass('public.role_permissions') is not null then
    update public.role_permissions set pages = array_append(pages, 'shop_notices')
     where role in ('manager', 'sales') and not ('shop_notices' = any(pages));
  end if;
end $$;

notify pgrst, 'reload schema';
