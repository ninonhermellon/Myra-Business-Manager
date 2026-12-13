\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
begin;
insert into public.products (id, name, unit, sale_price, cost_price, stock_quantity, is_active) values ('bbbbbbbb-4810-0000-0000-000000000001', 'Marinade', 'pot', 1500, 600, 20, true);
update public.cash_accounts set is_active = true where name in ('Caisse principale','MTN MoMo');
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
insert into public.sales (id, sale_number, sale_date, status, subtotal, discount, shipping_fee, total, amount_paid) values ('eeeeeeee-4810-0000-0000-000000000001', 'VTE-T4810-1', now(), 'draft', 3000, 0, 1000, 4000, 0);
insert into public.sale_items (sale_id, product_id, quantity, unit_price, discount, line_total) values ('eeeeeeee-4810-0000-0000-000000000001', 'bbbbbbbb-4810-0000-0000-000000000001', 2, 1500, 0, 3000);
select 'brouillon : pas de n° de facture', invoice_number is null from public.sales where id = 'eeeeeeee-4810-0000-0000-000000000001';
update public.sales set status = 'confirmed' where id = 'eeeeeeee-4810-0000-0000-000000000001';
select 'confirmée : n° de facture', invoice_number from public.sales where id = 'eeeeeeee-4810-0000-0000-000000000001';
insert into public.sales (id, sale_number, sale_date, status, subtotal, discount, total, amount_paid) values ('eeeeeeee-4810-0000-0000-000000000002', 'VTE-T4810-2', now(), 'confirmed', 1500, 0, 1500, 0);
select 'numéro suivant (sans trou)', invoice_number from public.sales where id = 'eeeeeeee-4810-0000-0000-000000000002';
select public.register_sale_payment('eeeeeeee-4810-0000-0000-000000000001', (select id from public.cash_accounts where name = 'MTN MoMo'), 4000, 'mtn_momo', gen_random_uuid());
insert into public.expenses (expense_number, category_id, expense_date, description, amount, payment_method, vat_amount, created_by) values ('DEP-T4810', (select id from public.expense_categories order by sort_order limit 1), current_date, 'Achat bocaux', 11890, 'cash', 1890, '11111111-1111-1111-1111-111111111111');
insert into public.accounting_entries (label, lines) values ('Achat congélateur', '[{"account":"244","debit":250000,"credit":0},{"account":"104","debit":0,"credit":250000}]');
savepoint a; insert into public.accounting_entries (label, lines) values ('Déséquilibrée', '[{"account":"244","debit":1000,"credit":0},{"account":"104","debit":0,"credit":900}]'); rollback to a;
select 'journal équilibré (sans TVA)', sum(debit) = sum(credit), count(*) from public.get_accounting_journal(current_date, current_date);
select 'écritures de la vente', string_agg(account || ':' || debit || '/' || credit, ' ' order by account) from public.get_accounting_journal(current_date, current_date) where source = 'sale:eeeeeeee-4810-0000-0000-000000000001';
select 'encaissement MoMo', string_agg(account || ':' || debit || '/' || credit, ' ' order by account) from public.get_accounting_journal(current_date, current_date) where label like 'Encaissement de la vente VTE-T4810-1%';
select 'dépense avec TVA', string_agg(account || ':' || debit || '/' || credit, ' ' order by account) from public.get_accounting_journal(current_date, current_date) where label like 'Achat bocaux%' or label like 'Dépense%DEP-T4810%' or source in (select 'cash:' || id from public.cash_transactions where source_type = 'expense');
reset role;
update public.company_settings set vat_registered = true, vat_rate = 18, vat_extra_rate = 5;
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select 'avec TVA : équilibré', sum(debit) = sum(credit) from public.get_accounting_journal(current_date, current_date);
select 'vente TTC 4000 → HT + TVA 18,9 %', string_agg(account || ':' || debit || '/' || credit, ' ' order by account) from public.get_accounting_journal(current_date, current_date) where source = 'sale:eeeeeeee-4810-0000-0000-000000000001';
select 'TVA du mois', public.get_vat_summary(current_date, current_date);
select 'balance : comptes', jsonb_array_length(public.get_trial_balance(current_date, current_date)), (select sum((x->>'balance')::numeric) from jsonb_array_elements(public.get_trial_balance(current_date, current_date)) x) = 0;
-- Rapprochement
insert into public.bank_statement_lines (cash_account_id, line_date, amount, reference, description) values ((select id from public.cash_accounts where name = 'MTN MoMo'), current_date, 4000, 'MP-1', 'Paiement reçu'), ((select id from public.cash_accounts where name = 'MTN MoMo'), current_date, -500, 'FRAIS', 'Frais MoMo');
select 'pointage automatique', public.auto_match_statement((select id from public.cash_accounts where name = 'MTN MoMo'));
select 'lignes', string_agg(status, ',' order by amount) from public.bank_statement_lines;
select public.match_statement_line((select id from public.bank_statement_lines where amount = -500), null, true);
select 'frais ignorés', status from public.bank_statement_lines where amount = -500;
reset role;
set local role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000ff', true);
savepoint a; select count(*) from public.get_accounting_journal(); rollback to a;
rollback;
