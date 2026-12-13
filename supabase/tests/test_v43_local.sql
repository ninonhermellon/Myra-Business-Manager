\set ON_ERROR_STOP 0
\pset tuples_only on
begin;
drop trigger if exists trg_validate_sale_before_confirmation on public.sales; create trigger trg_validate_sale_before_confirmation before update of status on public.sales for each row execute function public.validate_sale_before_confirmation();
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-4300-0000-0000-000000000001', 'Marinade', 'pot', 1500, 500, 10, true);
insert into public.sales (id, sale_number, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4300-0000-0000-000000000001', 'VTE-T43-1', 'draft', 3000, 0, 1000, 4000, 0), ('eeeeeeee-4300-0000-0000-000000000002', 'VTE-T43-2', 'draft', 3000, 0, 1000, 3000, 0);
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4300-0000-0000-000000000001', 'bbbbbbbb-4300-0000-0000-000000000001', 2, 1500, 0, 3000), ('eeeeeeee-4300-0000-0000-000000000002', 'bbbbbbbb-4300-0000-0000-000000000001', 2, 1500, 0, 3000);
update public.sales set status = 'confirmed' where id = 'eeeeeeee-4300-0000-0000-000000000001';
select 'vente avec livraison 3000+1000 confirmée', status from public.sales where id = 'eeeeeeee-4300-0000-0000-000000000001';
savepoint a; update public.sales set status = 'confirmed' where id = 'eeeeeeee-4300-0000-0000-000000000002'; rollback to a;
rollback;
