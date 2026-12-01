\set ON_ERROR_STOP 0
\pset tuples_only on
begin;
insert into public.products (id, name, unit, sale_price, stock_quantity, is_active, image_url) values ('bbbbbbbb-4600-0000-0000-000000000001', 'Ancien', 'pot', 1000, 5, true, 'https://x/a.jpg');
select 'ancien produit : photo reprise', images, image_url from public.products where id = 'bbbbbbbb-4600-0000-0000-000000000001';
update public.products set images = array['https://x/b.jpg', 'https://x/a.jpg', ' ', 'https://x/c.jpg'], description = '  Marinade maison  ' where id = 'bbbbbbbb-4600-0000-0000-000000000001';
select 'galerie 3 photos, principale = 1re', images, image_url, description from public.products where id = 'bbbbbbbb-4600-0000-0000-000000000001';
update public.products set image_url = 'https://x/z.jpg' where id = 'bbbbbbbb-4600-0000-0000-000000000001';
select 'ancienne appli change la principale', images, image_url from public.products where id = 'bbbbbbbb-4600-0000-0000-000000000001';
savepoint a; update public.products set images = array['1','2','3','4','5','6'] where id = 'bbbbbbbb-4600-0000-0000-000000000001'; rollback to a;
update public.products set images = '{}' , image_url = null where id = 'bbbbbbbb-4600-0000-0000-000000000001';
select 'toutes retirées', images, image_url is null from public.products where id = 'bbbbbbbb-4600-0000-0000-000000000001';
update public.products set images = array['https://x/b.jpg','https://x/c.jpg'] where id = 'bbbbbbbb-4600-0000-0000-000000000001';
set local role anon;
select 'catalogue public', p->'images' from jsonb_array_elements(public.get_public_catalog()->'products') p where p->>'id' = 'bbbbbbbb-4600-0000-0000-000000000001';
rollback;
