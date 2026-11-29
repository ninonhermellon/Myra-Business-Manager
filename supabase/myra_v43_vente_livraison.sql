-- LSM Business Manager V43 — Commande → vente : les frais de livraison font partie du total.
-- Avant : une vente issue d'une commande avec livraison était refusée à la confirmation
-- (« Le total ne correspond pas au sous-total moins les remises »), donc rien n'était encaissé.
create or replace function public.validate_sale_before_confirmation()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_items_subtotal numeric(14,2); v_item_count integer;
begin
  if old.status = 'draft' and new.status in ('confirmed','partially_paid','paid') then
    select coalesce(sum(line_total), 0), count(*) into v_items_subtotal, v_item_count from public.sale_items where sale_id = new.id;
    if v_item_count = 0 then raise exception 'Une vente doit contenir au moins un article.'; end if;
    if new.subtotal <= 0 or new.discount < 0 or new.discount > new.subtotal then raise exception 'Montants de vente invalides.'; end if;
    if abs(v_items_subtotal - new.subtotal) > 0.01 then raise exception 'Le sous-total ne correspond pas aux lignes de vente.'; end if;
    if abs((new.subtotal - new.discount + coalesce(new.shipping_fee, 0)) - new.total) > 0.01 or new.total <= 0 then
      raise exception 'Le total ne correspond pas au sous-total moins les remises plus la livraison.';
    end if;
    if new.amount_paid < 0 or new.amount_paid > new.total then raise exception 'Montant déjà encaissé invalide.'; end if;
  end if;
  return new;
end $function$;
