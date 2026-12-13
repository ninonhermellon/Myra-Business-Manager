-- V65 : photo et catégorie choisie pour chaque client (facultatives). Appliquée en production le 13/12/2026.
alter table public.customers add column if not exists photo_url text, add column if not exists category text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='customers_category_len') then
    alter table public.customers add constraint customers_category_len check (category is null or char_length(category) between 1 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname='customers_photo_url_https') then
    alter table public.customers add constraint customers_photo_url_https check (photo_url is null or photo_url ~ '^https://');
  end if;
end $$;
create index if not exists customers_category_idx on public.customers (category) where category is not null;
comment on column public.customers.photo_url is 'V65 : photo du client (bucket myra-products), facultative';
comment on column public.customers.category is 'V65 : catégorie choisie par l''équipe (Particulier, Restaurant…), facultative';
