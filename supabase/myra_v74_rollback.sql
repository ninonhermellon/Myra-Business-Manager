-- Retour arrière V74 : remet l'ancien code des produits, retire l'attribution automatique
-- et la fonction save_sale_customer. La colonne alt_barcodes est gardée (aucune donnée supprimée).
drop trigger if exists trg_myra_product_barcode on public.products;
drop index if exists public.products_barcode_unique;
update public.products
   set barcode = case when cardinality(alt_barcodes) > 0 then alt_barcodes[cardinality(alt_barcodes)] else null end
 where barcode ~ '^200\d{10}$';
drop function if exists public.save_sale_customer(text, text, text, text, uuid, text);
drop index if exists public.customers_phone_key_idx;
drop function if exists private.myra_phone_key(text);
drop function if exists private.myra_product_barcode();
drop function if exists private.myra_next_barcode();
drop function if exists private.myra_is_gtin(text);
drop function if exists private.myra_ean13(text);
drop sequence if exists private.myra_ean_seq;
