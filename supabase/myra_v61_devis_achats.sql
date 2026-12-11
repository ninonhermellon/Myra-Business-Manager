-- V61 : devis à lignes avec totaux automatiques, devis -> vente brouillon, totaux d'achats calculés par la base
-- Ne modifie aucune donnée existante (0 devis, 0 achat au 11/12/2026). Essai à blanc validé puis annulé avant application.

-- 1) Lien devis -> vente (colonne vide au départ)
alter table public.quotes add column if not exists converted_sale_id uuid references public.sales(id) on delete set null;

-- 2) Ligne de devis : total calculé par la base (quantité x prix - remise de la ligne)
create or replace function private.myra_quote_line_total() returns trigger
language plpgsql set search_path to '' as $$
begin
  new.line_total := round(new.quantity * new.unit_price - coalesce(new.discount, 0), 2);
  if new.line_total < 0 then raise exception 'La remise d''une ligne ne peut pas dépasser son montant.'; end if;
  return new;
end $$;
create trigger trg_myra_quote_line_total before insert or update on public.quote_items
  for each row execute function private.myra_quote_line_total();

-- 3) En-tête du devis : sous-total = somme des lignes, total = sous-total - remise globale
create or replace function private.myra_quote_totals(p_quote_id uuid) returns void
language sql security definer set search_path to '' as $$
  update public.quotes q
     set subtotal = s.st, total = greatest(s.st - coalesce(q.discount, 0), 0)
    from (select coalesce(sum(line_total), 0) st from public.quote_items where quote_id = p_quote_id) s
   where q.id = p_quote_id;
$$;
create or replace function private.myra_quote_items_changed() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform private.myra_quote_totals(coalesce(new.quote_id, old.quote_id));
  if tg_op = 'UPDATE' and new.quote_id is distinct from old.quote_id then perform private.myra_quote_totals(old.quote_id); end if;
  return null;
end $$;
create trigger trg_myra_quote_items_changed after insert or update or delete on public.quote_items
  for each row execute function private.myra_quote_items_changed();

-- Si on modifie la remise globale d'un devis qui a des lignes, le total suit.
create or replace function private.myra_quote_header() returns trigger
language plpgsql set search_path to '' as $$
declare v_st numeric; v_n int;
begin
  select coalesce(sum(line_total), 0), count(*) into v_st, v_n from public.quote_items where quote_id = new.id;
  if v_n > 0 then
    if coalesce(new.discount, 0) > v_st then raise exception 'La remise ne peut pas dépasser le sous-total du devis.'; end if;
    new.subtotal := v_st; new.total := v_st - coalesce(new.discount, 0);
  end if;
  return new;
end $$;
create trigger trg_myra_quote_header before update on public.quotes
  for each row execute function private.myra_quote_header();

-- 4) Devis -> vente brouillon (le stock et la facture suivent ensuite le circuit habituel de confirmation)
create or replace function public.convert_quote_to_sale(p_quote_id uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare q public.quotes%rowtype; v_sale uuid; v_num text;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','sales') then raise exception 'Accès refusé.'; end if;
  select * into q from public.quotes where id = p_quote_id for update;
  if not found then raise exception 'Devis introuvable.'; end if;
  if q.status not in ('draft','sent','accepted') then raise exception 'Ce devis ne peut plus être transformé (statut : %).', q.status; end if;
  if not exists (select 1 from public.quote_items where quote_id = q.id) then raise exception 'Le devis ne contient aucune ligne.'; end if;
  v_num := 'VTE-' || to_char(now() at time zone 'Africa/Brazzaville', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  insert into public.sales (sale_number, customer_id, status, subtotal, discount, total, notes, created_by)
  values (v_num, q.customer_id, 'draft', q.subtotal, q.discount, q.total, 'Issue du devis ' || q.quote_number, auth.uid())
  returning id into v_sale;
  insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total)
  select v_sale, product_id, quantity, unit_price, discount, line_total from public.quote_items where quote_id = q.id;
  update public.quotes set status = 'converted', converted_sale_id = v_sale, updated_at = now() where id = q.id;
  return jsonb_build_object('sale_id', v_sale, 'sale_number', v_num);
end $$;
revoke all on function public.convert_quote_to_sale(uuid) from public, anon;
grant execute on function public.convert_quote_to_sale(uuid) to authenticated;

-- 5) Achats : total de ligne et total de la commande calculés par la base
create or replace function private.myra_po_line_total() returns trigger
language plpgsql set search_path to '' as $$
begin new.line_total := round(new.quantity * new.unit_cost, 2); return new; end $$;
create trigger trg_myra_po_line_total before insert or update of quantity, unit_cost on public.purchase_order_items
  for each row execute function private.myra_po_line_total();

create or replace function private.myra_po_items_changed() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v_id uuid := coalesce(new.purchase_order_id, old.purchase_order_id); v_st numeric;
begin
  select coalesce(sum(line_total), 0) into v_st from public.purchase_order_items where purchase_order_id = v_id;
  update public.purchase_orders set subtotal = v_st, total = v_st where id = v_id;
  return null;
end $$;
create trigger trg_myra_po_items_changed after insert or update of quantity, unit_cost or delete on public.purchase_order_items
  for each row execute function private.myra_po_items_changed();
