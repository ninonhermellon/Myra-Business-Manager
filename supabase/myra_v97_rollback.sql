-- Retour arrière de myra_v97_securite.sql : remet exactement l'état du 20/12/2026 avant V97.
begin;

create policy profile_insert_self_as_employee on public.profiles for insert to authenticated
  with check ((id = (select auth.uid())) and (role = 'employee'::text) and (is_active = true));

drop policy if exists myra_products_staff_insert on storage.objects;
create policy myra_products_staff_insert on storage.objects for insert to authenticated
  with check ((bucket_id = 'myra-products'::text) and ((storage.foldername(name))[1] = (auth.uid())::text));
drop policy if exists myra_products_staff_update on storage.objects;
create policy myra_products_staff_update on storage.objects for update to authenticated
  using ((bucket_id = 'myra-products'::text) and ((storage.foldername(name))[1] = (auth.uid())::text));
drop policy if exists myra_products_staff_delete on storage.objects;
create policy myra_products_staff_delete on storage.objects for delete to authenticated
  using ((bucket_id = 'myra-products'::text) and ((storage.foldername(name))[1] = (auth.uid())::text));
drop policy if exists myra_avatar_user_upload on storage.objects;
create policy myra_avatar_user_upload on storage.objects for insert to authenticated
  with check ((bucket_id = 'myra-avatars'::text) and ((storage.foldername(name))[1] = ((select auth.uid()))::text));
drop policy if exists myra_avatar_user_update on storage.objects;
create policy myra_avatar_user_update on storage.objects for update to authenticated
  using ((bucket_id = 'myra-avatars'::text) and ((storage.foldername(name))[1] = ((select auth.uid()))::text))
  with check ((bucket_id = 'myra-avatars'::text) and ((storage.foldername(name))[1] = ((select auth.uid()))::text));

grant select on public.attendance to anon;
grant select on public.audit_logs to anon;
grant select on public.business_goals to anon;
grant select on public.cash_accounts to anon;
grant select on public.cash_reconciliations to anon;
grant select on public.cash_transactions to anon;
grant select on public.catering_events to anon;
grant select on public.company_settings to anon;
grant select on public.complaints to anon;
grant select on public.customer_credit to anon;
grant select on public.customer_order_items to anon;
grant select on public.customer_orders to anon;
grant select on public.customer_portal_links to anon;
grant select on public.customer_prices to anon;
grant select on public.customers to anon;
grant select on public.employees to anon;
grant select on public.expense_budgets to anon;
grant select on public.expense_categories to anon;
grant select on public.expenses to anon;
grant select on public.gift_card_transactions to anon;
grant select on public.gift_cards to anon;
grant select on public.inventory_lines to anon;
grant select on public.inventory_sessions to anon;
grant select on public.location_stock to anon;
grant select on public.message_campaigns to anon;
grant select on public.momo_requests to anon;
grant select on public.order_reviews to anon;
grant select on public.payment_schedules to anon;
grant select on public.payments to anon;
grant select on public.product_categories to anon;
grant select on public.product_lots to anon;
grant select on public.product_movements to anon;
grant select on public.product_ratings to anon;
grant select on public.product_reviews to anon;
grant select on public.production_batches to anon;
grant select on public.products to anon;
grant select on public.profiles to anon;
grant select on public.promo_campaigns to anon;
grant select on public.purchase_order_items to anon;
grant select on public.purchase_orders to anon;
grant select on public.push_subscriptions to anon;
grant select on public.quote_items to anon;
grant select on public.quotes to anon;
grant select on public.raw_material_categories to anon;
grant select on public.raw_material_movements to anon;
grant select on public.raw_materials to anon;
grant select on public.recipe_items to anon;
grant select on public.recipes to anon;
grant select on public.recurring_expenses to anon;
grant select on public.recurring_orders to anon;
grant select on public.referral_rewards to anon;
grant select on public.salary_advances to anon;
grant select on public.sale_items to anon;
grant select on public.sale_return_items to anon;
grant select on public.sale_returns to anon;
grant select on public.sales to anon;
grant select on public.sales_targets to anon;
grant select on public.shop_settings to anon;
grant select on public.stock_locations to anon;
grant select on public.stock_transfers to anon;
grant select on public.suppliers to anon;
grant select on public.volume_prices to anon;
grant select on public.whatsapp_messages to anon;

create or replace function public.check_public_promo(p_code text, p_subtotal numeric)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare r record;
begin
  select * into r from private.myra_promo_discount(p_code, p_subtotal);
  return jsonb_build_object('name', r.promo_name, 'discount', r.discount, 'code', upper(trim(p_code)));
end $function$;

commit;
