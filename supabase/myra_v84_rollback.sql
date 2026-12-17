-- Retour arrière de V84 : remet les 38 comptes, les numéros et les fonctions d'avant (V83).
begin;
drop trigger if exists myra_v84_cash_ledger on public.cash_accounts;
drop function if exists private.myra_v84_cash_ledger();
update public.cash_accounts c set ledger_code = b.ledger_code from private.myra_v84_backup_ledger b where b.kind = 'cash' and b.id = c.id;
update public.expense_categories c set ledger_code = b.ledger_code from private.myra_v84_backup_ledger b where b.kind = 'category' and b.id = c.id;
delete from public.accounting_accounts a where a.official and not exists (select 1 from private.myra_v84_backup_accounts b where b.code = a.code);
update public.accounting_accounts a set name = b.name, is_active = b.is_active from private.myra_v84_backup_accounts b where b.code = a.code;
alter table public.accounting_accounts drop column if exists official;
CREATE OR REPLACE FUNCTION private.myra_journal_base(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS TABLE(entry_date date, journal text, piece text, account text, label text, debit numeric, credit numeric, source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cs public.company_settings%rowtype; v_rate numeric := 0; v_from date := coalesce(p_from, '2000-01-01'); v_to date := coalesce(p_to, '2999-12-31');
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.'; end if;
  select * into cs from public.company_settings order by created_at limit 1;
  if coalesce(cs.vat_registered, false) then v_rate := cs.vat_rate / 100 * (1 + coalesce(cs.vat_extra_rate, 0) / 100); end if;
  return query
  with sales as (
    select s.id, (s.sale_date at time zone 'Africa/Brazzaville')::date d, coalesce(s.invoice_number, s.sale_number) pc, s.total, 0::numeric ship,
           coalesce(c.full_name, 'Client comptant') who
      from public.sales s left join public.customers c on c.id = s.customer_id
     where s.status in ('confirmed','partially_paid','paid') and (s.sale_date at time zone 'Africa/Brazzaville')::date between v_from and v_to),
  lines as (
    select d, 'VT'::text j, pc, '411'::text acc, 'Facture ' || pc || ', ' || who lbl, total dr, 0::numeric cr, 'sale:' || id src from sales
    union all select d, 'VT', pc, '702', 'Ventes, ' || pc, 0, round((total - ship) / (1 + v_rate)), 'sale:' || id from sales where total - ship > 0
    union all select d, 'VT', pc, '706', 'Livraison, ' || pc, 0, round(ship / (1 + v_rate)), 'sale:' || id from sales where ship > 0
    union all select d, 'VT', pc, '4431', 'TVA, ' || pc, 0, total - round((total - ship) / (1 + v_rate)) - round(ship / (1 + v_rate)), 'sale:' || id from sales where v_rate > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '702', 'Avoir ' || r.return_number, round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '4431', 'TVA avoir ' || r.return_number, r.items_total - round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where v_rate > 0 and (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '411', 'Avoir ' || r.return_number, 0, r.items_total, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '602', 'Achat ' || po.order_number || coalesce(', ' || sp.name, ''), po.total, 0, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '401', 'Fournisseur ' || coalesce(sp.name, ''), 0, po.total, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (ps.month + interval '1 month' - interval '1 day')::date, 'OD', 'PAIE-' || to_char(ps.month, 'YYYYMM'), x.acc, x.lbl || ', ' || e.full_name, x.dr, x.cr, 'payslip:' || ps.id
      from public.payslips ps join public.employees e on e.id = ps.employee_id
      cross join lateral (values ('661', 'Salaire brut', ps.gross, 0::numeric), ('664', 'Charges patronales', ps.employer_charges, 0), ('431', 'CNSS', 0, ps.cnss_employee + ps.employer_charges),
                                 ('447', 'ITS', 0, ps.its), ('421', 'Avances', 0, ps.advances), ('422', 'Net à payer', 0, ps.net), ('471', 'Autres retenues', 0, ps.other_deductions)) x(acc, lbl, dr, cr)
     where ps.status in ('validated','paid') and (x.dr <> 0 or x.cr <> 0) and (ps.month + interval '1 month' - interval '1 day')::date between v_from and v_to
    union all select (t.transaction_date at time zone 'Africa/Brazzaville')::date, case a.account_type when 'cash' then 'CA' else 'BQ' end, left(coalesce(t.source_type, '') || '-' || substr(t.id::text, 1, 8), 30),
           coalesce(a.ledger_code, '571'), left(coalesce(t.description, t.source_type), 200), case when t.direction = 'in' then t.amount else 0 end, case when t.direction = 'out' then t.amount else 0 end, 'cash:' || t.id
      from public.cash_transactions t join public.cash_accounts a on a.id = t.cash_account_id where (t.transaction_date at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (t.transaction_date at time zone 'Africa/Brazzaville')::date, case a.account_type when 'cash' then 'CA' else 'BQ' end, left(coalesce(t.source_type, '') || '-' || substr(t.id::text, 1, 8), 30),
           cp.acc, left(coalesce(t.description, t.source_type), 200), case when t.direction = 'out' then cp.amt else 0 end, case when t.direction = 'in' then cp.amt else 0 end, 'cash:' || t.id
      from public.cash_transactions t join public.cash_accounts a on a.id = t.cash_account_id
      cross join lateral (
        select x.acc, x.amt from (
          select case
              when t.source_type = 'payment' and t.direction = 'in' then '411'
              when t.source_type in ('payment','payment_out') and t.direction = 'out' then '401'
              when t.source_type = 'refund' then '411'
              when t.source_type = 'payment_link' then '4191'
              when t.source_type in ('contribution','withdrawal') then '104'
              when t.source_type = 'transfer' then '585'
              when t.source_type = 'adjustment' then case when t.direction = 'in' then '758' else '658' end
              when t.source_type = 'expense' and exists (select 1 from public.payslips ps where ps.expense_id = t.source_id) then '422'
              when t.source_type = 'expense' then coalesce((select c.ledger_code from public.expenses ex join public.expense_categories c on c.id = ex.category_id where ex.id = t.source_id), '658')
              else '471' end acc,
            t.amount - case when t.source_type = 'expense' then coalesce((select least(ex.vat_amount, t.amount) from public.expenses ex where ex.id = t.source_id), 0) else 0 end amt
          union all
          select '4452', coalesce((select least(ex.vat_amount, t.amount) from public.expenses ex where ex.id = t.source_id), 0) where t.source_type = 'expense'
        ) x where x.amt > 0) cp
     where (t.transaction_date at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, coalesce(a.ledger_code, '571'), 'Solde d’ouverture, ' || a.name, a.opening_balance, 0, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, '104', 'Solde d’ouverture, ' || a.name, 0, a.opening_balance, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select me.entry_date, me.journal, coalesce(me.piece, 'OD-' || substr(me.id::text, 1, 8)), l->>'account', me.label, coalesce((l->>'debit')::numeric, 0), coalesce((l->>'credit')::numeric, 0), 'manual:' || me.id
      from public.accounting_entries me cross join lateral jsonb_array_elements(me.lines) l where me.entry_date between v_from and v_to
  )
  select l.d, l.j, l.pc, l.acc, l.lbl, round(l.dr, 2), round(l.cr, 2), l.src from lines l where l.dr <> 0 or l.cr <> 0 order by l.d, l.j, l.pc, l.cr;
end $function$;

create or replace function private.myra_fy_balances(p_end date) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v jsonb;
begin
  with j as (select account, sum(debit - credit) n from private.myra_journal_base(null, p_end) group by account),
  b as (
    select account, n from j where left(account, 1) in ('1', '2', '3', '4', '5') and account <> '121'
    union all
    select '121', coalesce((select sum(n) from j where account = '121' or left(account, 1) in ('6', '7')), 0)
  )
  select coalesce(jsonb_agg(jsonb_build_object('account', account, 'debit', round(greatest(n, 0), 2), 'credit', round(greatest(-n, 0), 2)) order by account), '[]'::jsonb)
    into v from b where round(n, 2) <> 0;
  return v;
end $function$;

create or replace function public.get_vat_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v jsonb;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then
    raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.';
  end if;
  select jsonb_build_object('collected', coalesce(sum(credit - debit) filter (where account = '4431'), 0),
           'deductible', coalesce(sum(debit - credit) filter (where account = '4452'), 0),
           'due', coalesce(sum(credit - debit) filter (where account = '4431'), 0) - coalesce(sum(debit - credit) filter (where account = '4452'), 0),
           'sales_ht', coalesce(sum(credit - debit) filter (where account in ('702','706')), 0))
    into v
    from private.myra_journal_base(p_from, p_to);
  return v;
end $function$;

drop table if exists private.myra_v84_backup_accounts;
drop table if exists private.myra_v84_backup_ledger;
commit;
