-- LSM Business Manager V46 — Fiche produit : description + 2 à 5 photos (galerie dans la boutique en ligne).
-- À exécuter une fois dans Supabase › SQL Editor (ré-exécutable sans risque).

-- 1. Jusqu'à 5 photos par produit ; la 1re est la photo principale (image_url reste synchronisée)
alter table public.products add column if not exists description text;
alter table public.products add column if not exists images text[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'products_images_max5') then
    alter table public.products add constraint products_images_max5 check (cardinality(images) <= 5);
  end if;
end $$;
update public.products set images = array[image_url] where image_url is not null and cardinality(images) = 0;

create or replace function private.myra_product_images() returns trigger language plpgsql set search_path = '' as $$
begin
  new.images := coalesce(array(select trim(u) from unnest(coalesce(new.images, '{}')) with ordinality t(u, i) where nullif(trim(u), '') is not null order by i), '{}');
  if cardinality(new.images) > 5 then raise exception 'Cinq photos au maximum par produit.'; end if;
  if tg_op = 'UPDATE' and new.images is not distinct from old.images and new.image_url is distinct from old.image_url then
    -- ancienne version de l'application : seule la photo principale a changé
    new.images := case when new.image_url is null then new.images[2:] else array[new.image_url] || array_remove(new.images[2:], new.image_url) end;
  elsif cardinality(new.images) = 0 and new.image_url is not null then
    new.images := array[new.image_url];
  end if;
  new.image_url := new.images[1];
  new.description := nullif(trim(coalesce(new.description, '')), '');
  return new;
end $$;
drop trigger if exists trg_myra_product_images on public.products;
create trigger trg_myra_product_images before insert or update on public.products for each row execute function private.myra_product_images();

-- 2. Boutique en ligne : toutes les photos du produit
create or replace function public.get_public_catalog()
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'shop', (select jsonb_build_object('open', s.is_open, 'headline', s.headline, 'intro', s.intro, 'delivery', s.delivery_info, 'min_order', s.min_order, 'whatsapp', s.whatsapp,
              'hero_image', s.hero_image_url, 'announcement', s.announcement, 'hours', s.hours, 'facebook', s.facebook_url, 'instagram', s.instagram_url, 'tiktok', s.tiktok_url,
              'momo_code', s.momo_code, 'momo_number', s.momo_number, 'momo_name', s.momo_name, 'momo_instructions', s.momo_instructions, 'airtel_code', s.airtel_code,
              'cash_on_delivery', s.accept_cash_on_delivery, 'free_delivery_from', s.free_delivery_from,
              'pickup', s.pickup_enabled, 'pickup_address', coalesce(nullif(trim(s.pickup_address), ''), (select cs.address from public.company_settings cs order by cs.created_at limit 1))) from public.shop_settings s limit 1),
    'company', (select jsonb_build_object('name', cs.company_name, 'phone', cs.phone, 'email', cs.email, 'address', cs.address, 'currency', coalesce(cs.currency_label, 'FCFA')) from public.company_settings cs order by cs.created_at limit 1),
    'zones', coalesce((select jsonb_agg(jsonb_build_object('name', z.name, 'fee', z.fee, 'delay', z.delay, 'color', z.color, 'areas', to_jsonb(z.neighborhoods)) order by z.sort_order, z.name) from public.delivery_zones z where z.is_active), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
                              'image', (select p.image_url from public.products p where p.category_id = c.id and p.is_active and p.image_url is not null order by p.stock_quantity desc limit 1),
                              'count', (select count(*) from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)) order by c.name)
                            from public.product_categories c where exists (select 1 from public.products p where p.category_id = c.id and p.is_active and p.sale_price > 0)), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'description', p.description, 'unit', p.unit, 'price', p.sale_price, 'image', p.image_url, 'images', to_jsonb(case when cardinality(p.images) > 0 then p.images else array_remove(array[p.image_url], null) end),
        'category_id', p.category_id, 'available', p.stock_quantity > 0, 'is_new', p.created_at > now() - interval '45 days',
        'rating', (private.myra_product_rating(p.id)->>'rating')::numeric, 'reviews', (private.myra_product_rating(p.id)->>'reviews')::int,
        'bundle', case when p.is_bundle then (select jsonb_agg(jsonb_build_object('name', c.name, 'quantity', bi.quantity, 'unit', c.unit) order by c.name)
                                                from public.product_bundle_items bi join public.products c on c.id = bi.component_id where bi.bundle_id = p.id) end,
        'value', case when p.is_bundle then (select sum(c.sale_price * bi.quantity) from public.product_bundle_items bi join public.products c on c.id = bi.component_id where bi.bundle_id = p.id) end
      ) order by p.is_bundle desc, (p.stock_quantity > 0) desc, p.name) from public.products p where p.is_active and p.sale_price > 0), '[]'::jsonb),
    'popular', coalesce((select jsonb_agg(x.product_id order by x.q desc) from (
        select t.product_id, sum(t.q) q from (
          select si.product_id, si.quantity q from public.sale_items si join public.sales s on s.id = si.sale_id
            where s.status in ('confirmed','partially_paid','paid') and s.sale_date > now() - interval '90 days'
          union all
          select i.product_id, i.quantity from public.customer_order_items i join public.customer_orders o on o.id = i.order_id
            where o.status not in ('cancelled','converted') and o.created_at > now() - interval '90 days') t
        join public.products p on p.id = t.product_id and p.is_active and p.sale_price > 0
        group by t.product_id order by sum(t.q) desc limit 8) x), '[]'::jsonb),
    'promos', coalesce((select jsonb_agg(jsonb_build_object('name', pc.name, 'code', pc.code, 'description', pc.description, 'type', pc.discount_type,
                          'value', pc.discount_value, 'min_order', pc.min_order_amount, 'ends_at', pc.ends_at) order by pc.ends_at nulls last)
                        from public.promo_campaigns pc
                        where pc.show_on_shop and pc.is_active and (pc.starts_at is null or pc.starts_at <= now()) and (pc.ends_at is null or pc.ends_at > now())
                          and (pc.max_uses is null or pc.uses_count < pc.max_uses)), '[]'::jsonb)
  );
$function$;

