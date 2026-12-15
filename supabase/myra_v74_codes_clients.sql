-- =====================================================================
-- Myra Business Manager V74 : codes barres des produits et clients des ventes
-- 1. Chaque produit (chaque format) reçoit un code barre EAN 13 interne
--    (préfixe 200, réservé à l'usage interne d'un commerce), attribué
--    automatiquement aux nouveaux produits. L'ancien code est gardé dans
--    alt_barcodes et reste lisible à la caisse : aucune donnée supprimée.
-- 2. save_sale_customer : enregistre le client d'une vente ou d'une commande.
--    Un téléphone déjà connu renvoie la fiche existante (pas de doublon) et
--    complète seulement ses champs vides.
-- Rejouable. Retour arrière : myra_v74_rollback.sql
-- =====================================================================

-- ---------- 1. Codes barres ----------
alter table public.products add column if not exists alt_barcodes text[] not null default '{}';
comment on column public.products.alt_barcodes is 'V74 : anciens codes du produit, toujours reconnus à la caisse.';

create sequence if not exists private.myra_ean_seq start 1;

-- Chiffre de contrôle EAN 13 pour 12 chiffres
create or replace function private.myra_ean13(p12 text) returns text
language plpgsql immutable as $$
declare s int := 0; i int;
begin
  if p12 !~ '^\d{12}$' then raise exception 'Douze chiffres attendus.'; end if;
  for i in 1..12 loop s := s + substr(p12, i, 1)::int * (case when i % 2 = 0 then 3 else 1 end); end loop;
  return p12 || ((10 - s % 10) % 10)::text;
end $$;

-- Code GTIN valide (EAN 8, UPC A, EAN 13, GTIN 14) : gardé tel quel
create or replace function private.myra_is_gtin(c text) returns boolean
language plpgsql immutable as $$
declare s int := 0; n int; i int; d int;
begin
  if c is null or c !~ '^(\d{8}|\d{12}|\d{13}|\d{14})$' then return false; end if;
  n := length(c);
  for i in 1..n - 1 loop
    d := substr(c, i, 1)::int;
    s := s + d * (case when (n - i) % 2 = 1 then 3 else 1 end);
  end loop;
  return (10 - s % 10) % 10 = substr(c, n, 1)::int;
end $$;

create or replace function private.myra_next_barcode() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text;
begin
  loop
    v := private.myra_ean13('200' || lpad(nextval('private.myra_ean_seq')::text, 9, '0'));
    exit when not exists (select 1 from public.products where barcode = v or v = any(alt_barcodes));
  end loop;
  return v;
end $$;

create or replace function private.myra_product_barcode() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.barcode := nullif(btrim(coalesce(new.barcode, '')), '');
  if new.barcode is null then
    if tg_op = 'UPDATE' and old.barcode is not null and not (old.barcode = any(new.alt_barcodes)) then
      new.alt_barcodes := array_append(new.alt_barcodes, old.barcode);
    end if;
    new.barcode := private.myra_next_barcode();
  end if;
  return new;
end $$;

drop trigger if exists trg_myra_product_barcode on public.products;
create trigger trg_myra_product_barcode before insert or update of barcode on public.products
  for each row execute function private.myra_product_barcode();

-- Produits existants (produits actifs d'abord) : un code non GTIN passe dans alt_barcodes,
-- un code EAN 13 interne le remplace
do $$
declare r record;
begin
  for r in select id from public.products
            where barcode is null or btrim(barcode) = '' or not private.myra_is_gtin(btrim(barcode))
            order by is_active desc, created_at, name loop
    update public.products
       set alt_barcodes = case when barcode is not null and btrim(barcode) <> '' and not (barcode = any(alt_barcodes)) then array_append(alt_barcodes, barcode) else alt_barcodes end,
           barcode = private.myra_next_barcode()
     where id = r.id;
  end loop;
end $$;

create unique index if not exists products_barcode_unique on public.products (barcode) where barcode is not null;

-- ---------- 2. Clients des ventes ----------
-- Clé de téléphone : chiffres seuls, sans 00 ni indicatif 242, 9 derniers chiffres
create or replace function private.myra_phone_key(p text) returns text
language sql immutable as $$
  select nullif(right(case when d like '242%' and length(d) > 9 then substr(d, 4) else d end, 9), '')
  from (select case when x like '00%' then substr(x, 3) else x end as d
          from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as x) a) b
$$;

create index if not exists customers_phone_key_idx on public.customers (private.myra_phone_key(phone)) where phone is not null;

create or replace function public.save_sale_customer(
  p_name text, p_phone text default null, p_address text default null, p_email text default null,
  p_id uuid default null, p_source text default null)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  v_name text := left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 120);
  v_phone text := nullif(left(btrim(coalesce(p_phone, '')), 30), '');
  v_addr text := nullif(left(btrim(coalesce(p_address, '')), 300), '');
  v_mail text := nullif(lower(left(btrim(coalesce(p_email, '')), 160)), '');
  v_key text; v_c public.customers%rowtype;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner', 'admin', 'manager', 'sales') then
    raise exception 'Accès refusé : seules la vente et la direction enregistrent des clients.';
  end if;
  if length(v_name) < 2 then raise exception 'Indiquez le nom du client.'; end if;
  if v_mail is not null and v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Adresse électronique du client invalide.'; end if;
  v_key := private.myra_phone_key(v_phone);
  if v_key is not null and length(v_key) < 6 then raise exception 'Numéro de téléphone trop court.'; end if;

  -- Même téléphone : la fiche existante est utilisée, ses champs vides sont complétés
  if v_key is not null then
    select * into v_c from public.customers where private.myra_phone_key(phone) = v_key order by created_at limit 1;
    if found then
      update public.customers
         set address = coalesce(nullif(btrim(coalesce(address, '')), ''), v_addr),
             email = coalesce(nullif(btrim(coalesce(email, '')), ''), v_mail),
             updated_at = case when (nullif(btrim(coalesce(address, '')), '') is null and v_addr is not null)
                                 or (nullif(btrim(coalesce(email, '')), '') is null and v_mail is not null) then now() else updated_at end
       where id = v_c.id
       returning * into v_c;
      return jsonb_build_object('id', v_c.id, 'full_name', v_c.full_name, 'phone', v_c.phone, 'address', v_c.address, 'email', v_c.email,
        'existing', true, 'same_name', lower(v_c.full_name) = lower(v_name));
    end if;
  end if;

  -- Renvoi de la même demande (coupure réseau) : pas de second client
  if p_id is not null then
    select * into v_c from public.customers where id = p_id;
    if found then
      return jsonb_build_object('id', v_c.id, 'full_name', v_c.full_name, 'phone', v_c.phone, 'address', v_c.address, 'email', v_c.email, 'existing', true, 'same_name', true);
    end if;
  end if;

  insert into public.customers (id, full_name, phone, address, email, notes)
  values (coalesce(p_id, gen_random_uuid()), v_name, v_phone, v_addr, v_mail,
          'Client ajouté depuis « ' || coalesce(nullif(left(btrim(coalesce(p_source, '')), 40), ''), 'Nouvelle vente') || ' » le ' || to_char(now() at time zone 'Africa/Brazzaville', 'DD/MM/YYYY') || '.')
  returning * into v_c;
  return jsonb_build_object('id', v_c.id, 'full_name', v_c.full_name, 'phone', v_c.phone, 'address', v_c.address, 'email', v_c.email, 'existing', false);
end $$;

revoke all on function public.save_sale_customer(text, text, text, text, uuid, text) from public, anon;
grant execute on function public.save_sale_customer(text, text, text, text, uuid, text) to authenticated;
revoke all on function private.myra_next_barcode() from public, anon, authenticated;
