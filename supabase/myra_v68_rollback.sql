-- Retour arrière de la V68 (exercice comptable OHADA). À n'utiliser qu'en cas de problème.
-- Attention : supprime aussi la table des exercices (dates et chiffres figés des clôtures).
do $$ begin if exists (select 1 from cron.job where jobname = 'myra-exercice-passage') then perform cron.unschedule('myra-exercice-passage'); end if; end $$;
drop trigger if exists trg_myra_fy_guard on public.cash_transactions;
drop trigger if exists trg_myra_fy_guard on public.payments;
drop trigger if exists trg_myra_fy_guard on public.expenses;
drop trigger if exists trg_myra_fy_guard on public.sales;
drop trigger if exists trg_myra_fy_guard on public.sale_returns;
drop trigger if exists trg_myra_fy_guard on public.accounting_entries;
drop trigger if exists trg_myra_fy_guard on public.payslips;
drop trigger if exists trg_myra_fy_guard on public.purchase_orders;
drop function if exists public.get_fiscal_year(int);
drop function if exists public.close_fiscal_year(int);
drop function if exists private.myra_fy_rollover(date);
drop function if exists private.myra_fy_compute(int);
drop function if exists private.myra_fy_close(int, uuid);
drop function if exists public.get_accounting_journal(date, date);
drop function if exists private.myra_fy_an_lines(int);
drop function if exists private.myra_fy_balances(date);
alter function private.myra_journal_base(date, date) rename to get_accounting_journal;
alter function private.get_accounting_journal(date, date) set schema public;
revoke all on function public.get_accounting_journal(date, date) from public, anon;
grant execute on function public.get_accounting_journal(date, date) to authenticated, service_role;
create or replace function public.get_vat_summary(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v jsonb;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then
    raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.';
  end if;
  select jsonb_build_object('collected', coalesce(sum(credit - debit) filter (where account = '4431'), 0),
           'deductible', coalesce(sum(debit - credit) filter (where account = '4452'), 0),
           'due', coalesce(sum(credit - debit) filter (where account = '4431'), 0) - coalesce(sum(debit - credit) filter (where account = '4452'), 0),
           'sales_ht', coalesce(sum(credit - debit) filter (where account in ('702','706')), 0))
    into v from public.get_accounting_journal(p_from, p_to);
  return v;
end $$;
drop function if exists private.myra_fy_guard();
drop function if exists private.myra_fy_locked(date);
drop function if exists private.myra_fy_start(int);
drop function if exists private.myra_fy_date(text);
drop function if exists private.myra_fy_today();
drop table if exists public.fiscal_years;
update public.role_permissions set pages = array_remove(pages, 'fiscal');
