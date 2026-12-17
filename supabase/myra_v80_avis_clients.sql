-- V80 : gestion complète des avis clients (créer, lire, modifier, supprimer, masquer)
-- Rejouable. Aucune donnée existante n'est modifiée : les avis actuels gardent leur statut.

-- 1. Avis après commande : masquer, répondre, date de modification
alter table public.order_reviews add column if not exists status text not null default 'published';
alter table public.order_reviews add column if not exists reply text;
alter table public.order_reviews add column if not exists replied_at timestamptz;
alter table public.order_reviews add column if not exists edited_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'order_reviews_status_check') then
    alter table public.order_reviews add constraint order_reviews_status_check check (status in ('published', 'hidden'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'order_reviews_reply_check') then
    alter table public.order_reviews add constraint order_reviews_reply_check check (reply is null or length(reply) <= 1000);
  end if;
end $$;

-- 2. Avis de la boutique : qui l'a ajouté depuis la gestion, date de modification
alter table public.product_reviews add column if not exists created_by uuid default auth.uid();
alter table public.product_reviews add column if not exists edited_at timestamptz;

-- 3. Un avis masqué ne compte plus et ne s'affiche plus sur la boutique
create or replace view public.product_ratings with (security_invoker = true) as
 SELECT p.id AS product_id,
    p.name,
    round(avg(x.v), 1) AS average,
    count(*) AS reviews
   FROM (( SELECT ip.product_id,
            COALESCE(r.rating_product, r.rating) AS v
           FROM (public.order_reviews r
             JOIN LATERAL ( SELECT i.product_id
                   FROM public.customer_order_items i
                  WHERE (i.order_id = r.order_id)
                UNION
                 SELECT si.product_id
                   FROM public.sale_items si
                  WHERE (si.sale_id = r.sale_id)) ip ON (true))
          WHERE (r.rating IS NOT NULL) AND (r.status = 'published'::text)
        UNION ALL
         SELECT pr.product_id,
            COALESCE(pr.rating_product, pr.rating) AS "coalesce"
           FROM public.product_reviews pr
          WHERE (pr.status = 'published'::text)) x
     JOIN public.products p ON ((p.id = x.product_id)))
  GROUP BY p.id, p.name;

CREATE OR REPLACE FUNCTION private.myra_product_rating(p_product uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with all_r as (
    select coalesce(r.rating_product, r.rating) as v from public.order_reviews r
     where r.rating is not null and r.status = 'published'
       and (exists (select 1 from public.customer_order_items i where i.order_id = r.order_id and i.product_id = p_product)
         or exists (select 1 from public.sale_items si where si.sale_id = r.sale_id and si.product_id = p_product))
    union all
    select coalesce(pr.rating_product, pr.rating) from public.product_reviews pr where pr.product_id = p_product and pr.status = 'published')
  select jsonb_build_object('rating', round(avg(v)::numeric, 1), 'reviews', count(*)) from all_r
$function$;

CREATE OR REPLACE FUNCTION public.get_product_reviews(p_product_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with r as (
    select coalesce(pr.rating_product, pr.rating) as rp, pr.rating, pr.rating_product, pr.rating_shop, pr.rating_service, pr.rating_delivery, pr.rating_after_sales,
           pr.comment, pr.created_at, pr.verified, pr.reply, pr.author_name as name
      from public.product_reviews pr where pr.product_id = p_product_id and pr.status = 'published'
    union all
    select coalesce(o.rating_product, o.rating), o.rating, o.rating_product, o.rating_shop, o.rating_service, o.rating_delivery, o.rating_after_sales,
           o.comment, o.submitted_at, true, o.reply, coalesce((select c.full_name from public.customers c where c.id = o.customer_id), 'Client')
      from public.order_reviews o
     where o.rating is not null and o.status = 'published'
       and (exists (select 1 from public.customer_order_items i where i.order_id = o.order_id and i.product_id = p_product_id)
         or exists (select 1 from public.sale_items si where si.sale_id = o.sale_id and si.product_id = p_product_id)))
  select jsonb_build_object(
    'summary', (select jsonb_build_object('rating', round(avg(rp)::numeric, 1), 'count', count(*),
                  'product', round(avg(rating_product)::numeric, 1), 'shop', round(avg(rating_shop)::numeric, 1), 'service', round(avg(rating_service)::numeric, 1),
                  'delivery', round(avg(rating_delivery)::numeric, 1), 'after_sales', round(avg(rating_after_sales)::numeric, 1),
                  'stars', jsonb_build_object('5', count(*) filter (where rp = 5), '4', count(*) filter (where rp = 4), '3', count(*) filter (where rp = 3), '2', count(*) filter (where rp = 2), '1', count(*) filter (where rp = 1))) from r),
    'reviews', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select split_part(trim(name), ' ', 1) || coalesce(' ' || nullif(left(split_part(trim(name), ' ', 2), 1), '') || '.', '') as author,
               rp as rating, rating_shop as shop, rating_service as service, rating_delivery as delivery, rating_after_sales as after_sales,
               comment, created_at, verified, reply
          from r order by created_at desc limit 20) x), '[]'::jsonb));
$function$;

-- 4. Avis publiés de toute la boutique, pour la section « Ce que disent nos clients » de l'accueil
CREATE OR REPLACE FUNCTION public.get_shop_reviews()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with r as (
    select coalesce(pr.rating_product, pr.rating) as rp, pr.comment, pr.created_at, pr.verified, pr.reply, pr.author_name as name,
           (select p.name from public.products p where p.id = pr.product_id) as product
      from public.product_reviews pr
     where pr.status = 'published' and exists (select 1 from public.products p where p.id = pr.product_id and p.is_active)
    union all
    select coalesce(o.rating_product, o.rating), o.comment, o.submitted_at, true, o.reply,
           coalesce((select c.full_name from public.customers c where c.id = o.customer_id), 'Client'),
           (select p.name from public.products p where p.id = coalesce(
              (select i.product_id from public.customer_order_items i where i.order_id = o.order_id limit 1),
              (select si.product_id from public.sale_items si where si.sale_id = o.sale_id limit 1)))
      from public.order_reviews o
     where o.rating is not null and o.status = 'published')
  select jsonb_build_object(
    'summary', (select jsonb_build_object('rating', round(avg(rp)::numeric, 1), 'count', count(*), 'verified', count(*) filter (where verified)) from r),
    'reviews', coalesce((select jsonb_agg(x order by x.created_at desc) from (
        select split_part(trim(name), ' ', 1) || coalesce(' ' || nullif(left(split_part(trim(name), ' ', 2), 1), '') || '.', '') as author,
               rp as rating, comment, created_at, verified, reply, product
          from r where nullif(trim(coalesce(comment, '')), '') is not null order by created_at desc limit 9) x), '[]'::jsonb));
$function$;
revoke all on function public.get_shop_reviews() from public;
grant execute on function public.get_shop_reviews() to anon, authenticated;
