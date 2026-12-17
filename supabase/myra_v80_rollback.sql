-- Retour arrière V80 : retire get_shop_reviews, remet les fonctions et la vue d'avant, retire les colonnes ajoutées.
-- Attention : les réponses et masquages faits sur les avis après commande depuis V80 sont perdus.
drop function if exists public.get_shop_reviews();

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
          WHERE (r.rating IS NOT NULL)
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
     where r.rating is not null and (exists (select 1 from public.customer_order_items i where i.order_id = r.order_id and i.product_id = p_product)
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
           o.comment, o.submitted_at, true, null, coalesce((select c.full_name from public.customers c where c.id = o.customer_id), 'Client')
      from public.order_reviews o
     where o.rating is not null and (exists (select 1 from public.customer_order_items i where i.order_id = o.order_id and i.product_id = p_product_id)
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

alter table public.order_reviews drop constraint if exists order_reviews_status_check;
alter table public.order_reviews drop constraint if exists order_reviews_reply_check;
alter table public.order_reviews drop column if exists status, drop column if exists reply, drop column if exists replied_at, drop column if exists edited_at;
alter table public.product_reviews drop column if exists created_by, drop column if exists edited_at;
