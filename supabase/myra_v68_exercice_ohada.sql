-- V68 : exercice comptable OHADA (du 1er janvier au 31 décembre)
-- Chaque nuit du 31 décembre au 1er janvier (00 h 01, heure de Brazzaville), l'exercice de l'année qui s'achève
-- est clôturé et verrouillé tout seul (choix de la propriétaire, 15/12/2026), et le nouvel exercice s'ouvre :
-- les totaux de l'année repartent de zéro et le solde de chaque compte (caisse, Mobile Money, banque) est reporté.
-- Un exercice clôturé est verrouillé : plus aucune opération datée de cette année ne peut être ajoutée, modifiée ou supprimée.
-- Rien n'est effacé : l'historique reste consultable exercice par exercice.

-- 1) Les exercices
create table if not exists public.fiscal_years (
  year int primary key check (year between 2000 and 2100),
  status text not null default 'open' check (status in ('open', 'closing', 'closed')),
  opened_at timestamptz not null default now(),
  opened_by text not null default 'auto',
  closing_started_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  summary jsonb,
  closing_lines jsonb,
  notes text
);
comment on table public.fiscal_years is 'Exercices comptables OHADA (1er janvier au 31 décembre). summary et closing_lines sont figés à la clôture définitive.';
alter table public.fiscal_years enable row level security;
drop policy if exists fiscal_years_staff_read on public.fiscal_years;
create policy fiscal_years_staff_read on public.fiscal_years for select to authenticated
  using ((select private.current_staff_role()) = any (array['owner', 'admin', 'manager', 'accountant']));
revoke all on public.fiscal_years from anon, authenticated;
grant select on public.fiscal_years to authenticated;

-- 2) Outils de date (heure de Brazzaville)
create or replace function private.myra_fy_today() returns date
language sql stable set search_path to '' as $$ select (now() at time zone 'Africa/Brazzaville')::date $$;

create or replace function private.myra_fy_date(p text) returns date
language sql stable set search_path to '' as $$
  select case when p is null then null when length(p) = 10 then p::date else (p::timestamptz at time zone 'Africa/Brazzaville')::date end
$$;

create or replace function private.myra_fy_start(p_year int) returns timestamptz
language sql stable set search_path to '' as $$ select make_date(p_year, 1, 1)::timestamp at time zone 'Africa/Brazzaville' $$;

create or replace function private.myra_fy_locked(p_date date) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_date is not null and exists (select 1 from public.fiscal_years where status = 'closed' and year = extract(year from p_date)::int)
$$;

-- 3) Verrou : aucune opération datée d'un exercice clôturé ne peut être ajoutée, modifiée ou supprimée
create or replace function private.myra_fy_guard() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  col text := tg_argv[0];
  d_old date := case when tg_op <> 'INSERT' then private.myra_fy_date(to_jsonb(old) ->> col) end;
  d_new date := case when tg_op <> 'DELETE' then private.myra_fy_date(to_jsonb(new) ->> col) end;
  d date;
begin
  if tg_table_name = 'sales' and tg_op = 'UPDATE' then
    -- Une vente d'un exercice clôturé peut encore être encaissée (crédit client), mais pas changée ni annulée.
    if private.myra_fy_locked(d_old) and (d_new is distinct from d_old or new.total is distinct from old.total
        or new.subtotal is distinct from old.subtotal or new.discount is distinct from old.discount
        or new.shipping_fee is distinct from old.shipping_fee or new.customer_id is distinct from old.customer_id
        or (new.status in ('draft', 'cancelled') and old.status not in ('draft', 'cancelled'))) then
      d := d_old;
    elsif private.myra_fy_locked(d_new) and d_new is distinct from d_old then
      d := d_new;
    end if;
  elsif tg_table_name = 'purchase_orders' then
    -- Un achat reçu est compté à sa date de réception : il ne bouge plus une fois son exercice clôturé.
    if tg_op <> 'INSERT' then
      if old.status in ('received', 'partially_received') and private.myra_fy_locked(d_old) then d := d_old; end if;
    end if;
  else
    if private.myra_fy_locked(d_old) then d := d_old; elsif private.myra_fy_locked(d_new) then d := d_new; end if;
  end if;
  if d is not null then
    raise exception 'L’exercice % est clôturé : cette opération est datée du %. Enregistrez une correction sur l’exercice en cours.', extract(year from d)::int, to_char(d, 'DD/MM/YYYY');
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists trg_myra_fy_guard on public.cash_transactions;
create trigger trg_myra_fy_guard before insert or update or delete on public.cash_transactions for each row execute function private.myra_fy_guard('transaction_date');
drop trigger if exists trg_myra_fy_guard on public.payments;
create trigger trg_myra_fy_guard before insert or update or delete on public.payments for each row execute function private.myra_fy_guard('payment_date');
drop trigger if exists trg_myra_fy_guard on public.expenses;
create trigger trg_myra_fy_guard before insert or update or delete on public.expenses for each row execute function private.myra_fy_guard('expense_date');
drop trigger if exists trg_myra_fy_guard on public.sales;
create trigger trg_myra_fy_guard before insert or update or delete on public.sales for each row execute function private.myra_fy_guard('sale_date');
drop trigger if exists trg_myra_fy_guard on public.sale_returns;
create trigger trg_myra_fy_guard before insert or update or delete on public.sale_returns for each row execute function private.myra_fy_guard('created_at');
drop trigger if exists trg_myra_fy_guard on public.accounting_entries;
create trigger trg_myra_fy_guard before insert or update or delete on public.accounting_entries for each row execute function private.myra_fy_guard('entry_date');
drop trigger if exists trg_myra_fy_guard on public.payslips;
create trigger trg_myra_fy_guard before insert or update or delete on public.payslips for each row execute function private.myra_fy_guard('month');
drop trigger if exists trg_myra_fy_guard on public.purchase_orders;
create trigger trg_myra_fy_guard before insert or update or delete on public.purchase_orders for each row execute function private.myra_fy_guard('updated_at');

-- 4) Journal : le calcul existant devient la base, et le journal ajoute les écritures « À nouveau » (AN)
--    au 1er janvier quand on le consulte depuis le début d'un exercice.
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'get_accounting_journal')
     and not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'myra_journal_base') then
    alter function public.get_accounting_journal(date, date) set schema private;
    alter function private.get_accounting_journal(date, date) rename to myra_journal_base;
  end if;
end $$;
revoke all on function private.myra_journal_base(date, date) from public, anon, authenticated;

-- Soldes des comptes de bilan (classes 1 à 5) à une date ; le résultat cumulé passe en 121 Report à nouveau.
create or replace function private.myra_fy_balances(p_end date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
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
end $$;

-- Écritures « À nouveau » d'un exercice : figées si l'exercice précédent est clôturé, sinon recalculées.
create or replace function private.myra_fy_an_lines(p_year int) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare prev public.fiscal_years%rowtype;
begin
  select * into prev from public.fiscal_years where year = p_year - 1;
  if not found then return null; end if;
  if prev.status = 'closed' and prev.closing_lines is not null then return prev.closing_lines; end if;
  return private.myra_fy_balances(make_date(p_year - 1, 12, 31));
end $$;

create or replace function public.get_accounting_journal(p_from date default null, p_to date default null)
returns table(entry_date date, journal text, piece text, account text, label text, debit numeric, credit numeric, source text)
language plpgsql stable security definer set search_path to '' as $$
#variable_conflict use_column
declare y int; v_an jsonb;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then
    raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.';
  end if;
  if p_from is not null and p_from = make_date(extract(year from p_from)::int, 1, 1) and (p_to is null or p_to >= p_from) then
    y := extract(year from p_from)::int;
    v_an := private.myra_fy_an_lines(y);
  end if;
  return query
    select x.entry_date, x.journal, x.piece, x.account, x.label, x.debit, x.credit, x.source from (
      select p_from entry_date, 'AN'::text journal, ('AN-' || y)::text piece, l ->> 'account' account,
             ('Report à nouveau, solde au 31/12/' || (y - 1))::text label, (l ->> 'debit')::numeric debit, (l ->> 'credit')::numeric credit, ('an:' || y)::text source
        from jsonb_array_elements(coalesce(v_an, '[]'::jsonb)) l
      union all
      select b.entry_date, b.journal, b.piece, b.account, b.label, b.debit, b.credit, b.source from private.myra_journal_base(p_from, p_to) b
    ) x
    order by x.entry_date, (x.journal <> 'AN'), x.journal, x.piece, x.credit;
end $$;
revoke all on function public.get_accounting_journal(date, date) from public, anon;
grant execute on function public.get_accounting_journal(date, date) to authenticated, service_role;

-- La TVA d'un mois ne doit compter que les opérations du mois, jamais les reports à nouveau.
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
    into v
    from private.myra_journal_base(p_from, p_to);
  return v;
end $$;

-- 5) Chiffres d'un exercice : report à nouveau, entrées, sorties et solde de chaque compte, totaux de l'année
create or replace function private.myra_fy_compute(p_year int) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  fy public.fiscal_years%rowtype; s timestamptz := private.myra_fy_start(p_year); e timestamptz := private.myra_fy_start(p_year + 1);
  v_accounts jsonb; v_res numeric; v_recv numeric; v_pay numeric; v_tot jsonb;
begin
  select * into fy from public.fiscal_years where year = p_year;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'type', a.account_type, 'is_active', a.is_active,
           'carried', x.carried, 'opening', x.opening, 'in', x.inn, 'out', x.outt, 'balance', x.carried + x.opening + x.inn - x.outt) order by a.created_at), '[]'::jsonb)
    into v_accounts
    from public.cash_accounts a
    cross join lateral (
      select case when a.created_at < s then a.opening_balance else 0 end
               + coalesce(sum(case when t.transaction_date < s then case when t.direction = 'in' then t.amount else -t.amount end end), 0) carried,
             case when a.created_at >= s and a.created_at < e then a.opening_balance else 0 end opening,
             coalesce(sum(t.amount) filter (where t.direction = 'in' and t.transaction_date >= s and t.transaction_date < e), 0) inn,
             coalesce(sum(t.amount) filter (where t.direction = 'out' and t.transaction_date >= s and t.transaction_date < e), 0) outt
        from public.cash_transactions t where t.cash_account_id = a.id) x
   where a.created_at < e;

  select jsonb_build_object(
      'sales', coalesce((select sum(total) from public.sales where status in ('confirmed', 'partially_paid', 'paid') and sale_date >= s and sale_date < e), 0),
      'sales_count', (select count(*) from public.sales where status in ('confirmed', 'partially_paid', 'paid') and sale_date >= s and sale_date < e),
      'collected', coalesce((select sum(amount) from public.payments where direction = 'incoming' and payment_date >= s and payment_date < e), 0),
      'expenses', coalesce((select sum(amount) from public.expenses where expense_date >= make_date(p_year, 1, 1) and expense_date <= make_date(p_year, 12, 31)), 0),
      'expenses_count', (select count(*) from public.expenses where expense_date >= make_date(p_year, 1, 1) and expense_date <= make_date(p_year, 12, 31)),
      'returns', coalesce((select sum(items_total) from public.sale_returns where created_at >= s and created_at < e), 0))
    into v_tot;

  -- Ce que les clients devaient encore à la fin de l'exercice (ou aujourd'hui pour l'exercice en cours)
  select coalesce(sum(greatest(sa.total - coalesce((select sum(p.amount) from public.payments p where p.sale_id = sa.id and p.direction = 'incoming' and p.payment_date < e), 0), 0)), 0)
    into v_recv from public.sales sa where sa.status in ('confirmed', 'partially_paid', 'paid') and sa.sale_date < e;
  select coalesce(sum(greatest(po.total - coalesce((select sum(p.amount) from public.payments p where p.purchase_order_id = po.id and p.payment_date < e), 0), 0)), 0)
    into v_pay from public.purchase_orders po where po.status in ('received', 'partially_received') and po.updated_at < e;

  begin
    select round(coalesce(sum(credit - debit), 0), 2) into v_res from private.myra_journal_base(make_date(p_year, 1, 1), make_date(p_year, 12, 31)) where left(account, 1) in ('6', '7');
  exception when others then v_res := null; -- rôle sans accès à la comptabilité : le résultat n'est pas montré
  end;

  return jsonb_build_object('year', p_year, 'status', coalesce(fy.status, 'open'), 'start', make_date(p_year, 1, 1), 'end', make_date(p_year, 12, 31),
    'opened_at', fy.opened_at, 'closing_started_at', fy.closing_started_at, 'closed_at', fy.closed_at,
    'closed_by', (select full_name from public.profiles where id = fy.closed_by),
    'accounts', v_accounts,
    'carried_total', (select coalesce(sum((a ->> 'carried')::numeric), 0) from jsonb_array_elements(v_accounts) a),
    'in_total', (select coalesce(sum((a ->> 'in')::numeric), 0) from jsonb_array_elements(v_accounts) a),
    'out_total', (select coalesce(sum((a ->> 'out')::numeric), 0) from jsonb_array_elements(v_accounts) a),
    'balance_total', (select coalesce(sum((a ->> 'balance')::numeric), 0) from jsonb_array_elements(v_accounts) a),
    'totals', v_tot, 'receivables', v_recv, 'payables', v_pay, 'result', v_res, 'computed_at', now());
end $$;

-- 6) Clôture d'un exercice (chiffres et écritures « À nouveau » figés), puis passage automatique
create or replace function private.myra_fy_close(p_year int, p_user uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v jsonb; v_lines jsonb; v_gap numeric;
begin
  v := private.myra_fy_compute(p_year);
  v_lines := private.myra_fy_balances(make_date(p_year, 12, 31));
  select round(coalesce(sum((l ->> 'debit')::numeric - (l ->> 'credit')::numeric), 0), 2) into v_gap from jsonb_array_elements(v_lines) l;
  if v_gap <> 0 then -- ne devrait pas arriver : l'écart éventuel va en compte d'attente pour garder le report équilibré
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', '471', 'debit', greatest(-v_gap, 0), 'credit', greatest(v_gap, 0)));
  end if;
  update public.fiscal_years
     set status = 'closed', closed_at = now(), closed_by = p_user,
         summary = v || jsonb_build_object('status', 'closed', 'closed_at', now(), 'auto', p_user is null, 'gap', v_gap), closing_lines = v_lines
   where year = p_year;
  return v || jsonb_build_object('status', 'closed');
end $$;

-- Ouvre l'exercice de l'année en cours et clôture les années passées encore ouvertes.
-- Lancé chaque nuit à 00 h 01 (Brazzaville) et à chaque ouverture de l'écran : sans effet hors du passage d'année.
create or replace function private.myra_fy_rollover(p_today date default null) returns int
language plpgsql security definer set search_path to '' as $$
declare t date := coalesce(p_today, private.myra_fy_today()); y int := extract(year from t)::int; y0 int; r record; n int := 0; v jsonb;
begin
  select least(y, coalesce(min(year), y)) into y0 from public.fiscal_years;
  insert into public.fiscal_years (year, status, opened_at, opened_by)
    select g, 'open', greatest(now(), private.myra_fy_start(g)), 'auto' from generate_series(y0, y) g
    on conflict (year) do nothing;
  for r in select year from public.fiscal_years where year < y and status in ('open', 'closing') order by year for update loop
    begin
      perform private.myra_fy_close(r.year, null);
      n := n + 1;
    exception when others then
      -- Ouverture de l'écran par un compte sans accès à la comptabilité : la tâche de 00 h 01 fera la clôture.
      -- Si la tâche de nuit elle même échoue, l'exercice passe « en clôture » et le propriétaire peut le clôturer à la main.
      if session_user in ('postgres', 'supabase_admin') then
        update public.fiscal_years set status = 'closing', closing_started_at = coalesce(closing_started_at, now()) where year = r.year and status = 'open';
        raise warning 'Clôture automatique de % impossible : %', r.year, sqlerrm;
      end if;
    end;
  end loop;
  if n > 0 then
    begin
      v := private.myra_fy_compute(y);
      perform private.myra_push('summary', 'Exercice ' || y || ' ouvert',
        'L’exercice ' || (y - 1) || ' est clôturé et verrouillé. Les totaux repartent de zéro. Solde reporté : '
        || private.myra_fcfa((v ->> 'carried_total')::numeric) || '.', './#/fiscal', 'exercice-' || y, null);
    exception when others then raise warning 'Notification d’exercice non envoyée : %', sqlerrm;
    end;
  end if;
  return y;
end $$;

-- 7) Lecture d'un exercice depuis l'application
create or replace function public.get_fiscal_year(p_year int default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_role text := private.current_staff_role(); y int := coalesce(p_year, extract(year from private.myra_fy_today())::int); fy public.fiscal_years%rowtype; v jsonb;
begin
  if coalesce(v_role, '') not in ('owner', 'admin', 'manager', 'accountant') and session_user not in ('postgres', 'supabase_admin') then raise exception 'Accès refusé.'; end if;
  perform private.myra_fy_rollover();
  select * into fy from public.fiscal_years where year = y;
  if not found then raise exception 'Aucun exercice pour %.', y; end if;
  if fy.status = 'closed' and fy.summary is not null then
    v := fy.summary || jsonb_build_object('status', 'closed', 'closed_at', fy.closed_at, 'closed_by', (select full_name from public.profiles where id = fy.closed_by));
    if v_role = 'manager' then v := v - 'result'; end if;
  else
    v := private.myra_fy_compute(y);
  end if;
  return v || jsonb_build_object('current_year', extract(year from private.myra_fy_today())::int,
    'years', (select jsonb_agg(jsonb_build_object('year', year, 'status', status) order by year desc) from public.fiscal_years),
    'can_close', coalesce(v_role, '') in ('owner', 'admin') and fy.status = 'closing'
      and not exists (select 1 from public.fiscal_years p where p.year < y and p.status <> 'closed'));
end $$;

-- 8) Clôture à la main (propriétaire ou administrateur), seulement si la clôture de nuit n'a pas pu se faire
create or replace function public.close_fiscal_year(p_year int) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare fy public.fiscal_years%rowtype; v jsonb;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner', 'admin') and session_user not in ('postgres', 'supabase_admin') then
    raise exception 'Réservé au propriétaire et aux administrateurs.';
  end if;
  perform private.myra_fy_rollover();
  select * into fy from public.fiscal_years where year = p_year for update;
  if not found then raise exception 'Aucun exercice pour %.', p_year; end if;
  if fy.status = 'closed' then raise exception 'L’exercice % est déjà clôturé.', p_year; end if;
  if fy.status = 'open' then raise exception 'L’exercice % est encore en cours : il pourra être clôturé à partir du 1er janvier %.', p_year, p_year + 1; end if;
  if exists (select 1 from public.fiscal_years where year < p_year and status <> 'closed') then raise exception 'Clôturez d’abord les exercices précédents.'; end if;
  v := private.myra_fy_close(p_year, auth.uid());
  return v;
end $$;

revoke all on function public.get_fiscal_year(int), public.close_fiscal_year(int) from public, anon;
grant execute on function public.get_fiscal_year(int), public.close_fiscal_year(int) to authenticated;
revoke all on function private.myra_fy_rollover(date), private.myra_fy_close(int, uuid), private.myra_fy_compute(int), private.myra_fy_balances(date), private.myra_fy_an_lines(int), private.myra_fy_guard(), private.myra_fy_locked(date) from public, anon, authenticated;

-- 9) Exercice 2026 ouvert dès maintenant, puis passage chaque nuit à 00 h 01 (Brazzaville = 23 h 01 UTC)
insert into public.fiscal_years (year, status, opened_at, opened_by, notes)
values (2026, 'open', now(), 'migration', 'Premier exercice suivi par l’application (activité depuis novembre 2026).')
on conflict (year) do nothing;
select private.myra_fy_rollover();
do $$ begin
  if exists (select 1 from cron.job where jobname = 'myra-exercice-passage') then perform cron.unschedule('myra-exercice-passage'); end if;
  perform cron.schedule('myra-exercice-passage', '1 23 * * *', 'select private.myra_fy_rollover()');
end $$;

-- 10) La page « Exercices comptables » s'ajoute aux droits de la comptabilité et de la gérance
update public.role_permissions set pages = array_append(pages, 'fiscal')
 where role in ('accountant', 'manager') and not ('fiscal' = any(pages));
