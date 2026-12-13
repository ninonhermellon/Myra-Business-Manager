-- LSM Business Manager V48 (C) — Ressources humaines (paie CNSS/ITS paramétrable, bulletins, congés, planning, contrats)
-- et pilotage (échéances administratives, rapport mensuel automatique). Ré-exécutable sans risque.

-- =====================================================================
-- 1. Réglages de paie (taux pré-remplis À FAIRE VALIDER par votre comptable)
-- =====================================================================
create table if not exists public.hr_settings (
  id boolean primary key default true check (id),
  cnss_employee_rate numeric(6,3) not null default 4,         -- part salariale (pension)
  cnss_employer_rate numeric(6,3) not null default 20.285,    -- part patronale totale (pension + prestations familiales + accidents du travail)
  cnss_ceiling numeric(14,2) not null default 1200000,        -- plafond mensuel soumis à cotisation
  its_brackets jsonb not null default '[]',                   -- barème mensuel de l'impôt sur salaire : [{"upto": 50000, "rate": 0}, {"upto": null, "rate": 10}]
  working_days_per_month numeric(5,2) not null default 26,
  leave_days_per_year numeric(5,2) not null default 26,
  validated boolean not null default false,                   -- coché quand le comptable a confirmé les taux
  updated_at timestamptz not null default now()
);
insert into public.hr_settings (id) values (true) on conflict do nothing;

alter table public.employees add column if not exists cnss_number text;
alter table public.employees add column if not exists id_number text;
alter table public.employees add column if not exists momo_number text;
alter table public.employees add column if not exists address text;
alter table public.employees add column if not exists birth_date date;
alter table public.employees add column if not exists emergency_contact text;

-- =====================================================================
-- 2. Bulletins de paie
-- =====================================================================
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  month date not null,
  base_salary numeric(14,2) not null default 0,
  worked_days numeric(6,2) not null default 0, absent_days numeric(6,2) not null default 0, leave_days numeric(6,2) not null default 0,
  absence_deduction numeric(14,2) not null default 0,
  bonuses numeric(14,2) not null default 0 check (bonuses >= 0),
  overtime numeric(14,2) not null default 0 check (overtime >= 0),
  gross numeric(14,2) not null default 0,
  cnss_employee numeric(14,2) not null default 0,
  its numeric(14,2) not null default 0,
  advances numeric(14,2) not null default 0,
  other_deductions numeric(14,2) not null default 0 check (other_deductions >= 0),
  net numeric(14,2) not null default 0,
  employer_charges numeric(14,2) not null default 0,
  note text,
  status text not null default 'draft' check (status in ('draft','validated','paid')),
  paid_at timestamptz, expense_id uuid references public.expenses(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (employee_id, month)
);
create index if not exists payslips_month_idx on public.payslips (month);
create index if not exists payslips_expense_idx on public.payslips (expense_id);
create index if not exists payslips_created_by_idx on public.payslips (created_by);

create or replace function private.myra_its(p_taxable numeric) returns numeric language plpgsql stable set search_path = '' as $$
declare b jsonb; v_prev numeric := 0; v_tax numeric := 0; v_upto numeric;
begin
  for b in select value from jsonb_array_elements(coalesce((select its_brackets from public.hr_settings limit 1), '[]'::jsonb)) loop
    v_upto := nullif(b->>'upto', '')::numeric;
    if p_taxable > v_prev then v_tax := v_tax + (least(p_taxable, coalesce(v_upto, p_taxable)) - v_prev) * coalesce((b->>'rate')::numeric, 0) / 100; end if;
    exit when v_upto is null or p_taxable <= v_upto; v_prev := v_upto;
  end loop;
  return round(greatest(v_tax, 0));
end $$;

create or replace function private.myra_compute_payslip(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p public.payslips%rowtype; h public.hr_settings%rowtype; v_base numeric;
begin
  select * into p from public.payslips where id = p_id; select * into h from public.hr_settings limit 1;
  v_base := greatest(0, p.base_salary - p.absence_deduction + p.bonuses + p.overtime);
  update public.payslips set gross = v_base,
    cnss_employee = round(least(v_base, h.cnss_ceiling) * h.cnss_employee_rate / 100),
    its = private.myra_its(v_base - round(least(v_base, h.cnss_ceiling) * h.cnss_employee_rate / 100)),
    employer_charges = round(least(v_base, h.cnss_ceiling) * h.cnss_employer_rate / 100), updated_at = now()
   where id = p_id;
  update public.payslips set net = gross - cnss_employee - its - advances - other_deductions where id = p_id;
end $$;

-- Prépare (ou met à jour) les bulletins du mois à partir du salaire, des présences et des avances.
-- Les primes, heures supplémentaires et autres retenues saisies à la main sont conservées.
create or replace function public.generate_payslips(p_month date)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_m date := date_trunc('month', p_month)::date; v_end date; e record; h public.hr_settings%rowtype; v_abs numeric; v_leave numeric; v_work numeric; v_adv numeric; v_id uuid; n int := 0;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  v_end := (v_m + interval '1 month')::date; select * into h from public.hr_settings limit 1;
  for e in select * from public.employees where is_active loop
    select coalesce(sum(case status when 'absent' then 1 when 'half' then 0.5 else 0 end), 0), coalesce(sum(case when status = 'leave' then 1 else 0 end), 0),
           coalesce(sum(case when status in ('present','late') then 1 when status = 'half' then 0.5 else 0 end), 0)
      into v_abs, v_leave, v_work from public.attendance where employee_id = e.id and work_date >= v_m and work_date < v_end;
    select coalesce(sum(amount), 0) into v_adv from public.salary_advances where employee_id = e.id and ((payroll_month is not null and date_trunc('month', payroll_month) = v_m) or (payroll_month is null and advance_date >= v_m and advance_date < v_end));
    insert into public.payslips (employee_id, month, base_salary, worked_days, absent_days, leave_days, absence_deduction, advances)
    values (e.id, v_m, coalesce(e.monthly_salary, 0), v_work, v_abs, v_leave, round(coalesce(e.monthly_salary, 0) / nullif(h.working_days_per_month, 0) * v_abs), v_adv)
    on conflict (employee_id, month) do update set base_salary = excluded.base_salary, worked_days = excluded.worked_days, absent_days = excluded.absent_days, leave_days = excluded.leave_days,
       absence_deduction = excluded.absence_deduction, advances = excluded.advances
     where public.payslips.status = 'draft'
    returning id into v_id;
    if v_id is not null then perform private.myra_compute_payslip(v_id); n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.generate_payslips(date) from public, anon;
grant execute on function public.generate_payslips(date) to authenticated;

create or replace function public.update_payslip(p_id uuid, p_bonuses numeric, p_overtime numeric, p_other numeric, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  update public.payslips set bonuses = greatest(0, coalesce(p_bonuses, 0)), overtime = greatest(0, coalesce(p_overtime, 0)), other_deductions = greatest(0, coalesce(p_other, 0)), note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_id and status = 'draft';
  if not found then raise exception 'Bulletin introuvable ou déjà validé.'; end if;
  perform private.myra_compute_payslip(p_id);
end $$;
revoke all on function public.update_payslip(uuid, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.update_payslip(uuid, numeric, numeric, numeric, text) to authenticated;

-- Valider / payer les bulletins du mois (le paiement crée la dépense « Salaires » et sort l'argent du compte choisi)
create or replace function public.set_payslips_status(p_month date, p_status text, p_account uuid default null, p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_m date := date_trunc('month', p_month)::date; p record; v_cat uuid; v_exp uuid; n int := 0;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') then raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur ou au comptable.'; end if;
  if p_status not in ('draft','validated','paid') then raise exception 'Statut invalide.'; end if;
  select id into v_cat from public.expense_categories where name ilike 'salaire%' order by sort_order limit 1;
  for p in select ps.*, e.full_name from public.payslips ps join public.employees e on e.id = ps.employee_id
            where ps.month = v_m and (p_ids is null or ps.id = any(p_ids)) and ps.status <> 'paid' loop
    if p_status = 'paid' then
      if p.net > 0 then
        insert into public.expenses (expense_number, category_id, expense_date, description, amount, payment_method, cash_account_id, payee, notes, created_by)
        values ('SAL-' || to_char(v_m, 'YYYYMM') || '-' || upper(substr(replace(p.id::text, '-', ''), 1, 6)), v_cat, current_date, 'Salaire ' || to_char(v_m, 'MM/YYYY') || ' · ' || p.full_name,
                p.net, case when (select account_type from public.cash_accounts where id = p_account) = 'mobile_money' then 'mtn_momo' when (select account_type from public.cash_accounts where id = p_account) = 'bank' then 'bank_transfer' else 'cash' end,
                p_account, p.full_name, 'Bulletin de paie', auth.uid())
        returning id into v_exp;
      end if;
      update public.payslips set status = 'paid', paid_at = now(), expense_id = v_exp, updated_at = now() where id = p.id;
    else
      update public.payslips set status = p_status, updated_at = now() where id = p.id;
    end if;
    n := n + 1; v_exp := null;
  end loop;
  return n;
end $$;
revoke all on function public.set_payslips_status(date, text, uuid, uuid[]) from public, anon;
grant execute on function public.set_payslips_status(date, text, uuid, uuid[]) to authenticated;

-- =====================================================================
-- 3. Congés
-- =====================================================================
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  kind text not null default 'paid' check (kind in ('paid','sick','unpaid','maternity','family','other')),
  start_date date not null, end_date date not null check (end_date >= start_date),
  days numeric(6,2) not null default 0,
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','refused','cancelled')),
  decided_by uuid references auth.users(id) on delete set null, decided_at timestamptz, decision_note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id, start_date desc);
create index if not exists leave_requests_decided_by_idx on public.leave_requests (decided_by);
create index if not exists leave_requests_created_by_idx on public.leave_requests (created_by);

create or replace function public.request_leave(p_employee uuid, p_kind text, p_start date, p_end date, p_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_role text := private.current_staff_role(); v_id uuid; v_days numeric; v_name text;
begin
  if v_role is null then raise exception 'Accès refusé.'; end if;
  if v_role not in ('owner','admin','manager') and not exists (select 1 from public.employees where id = p_employee and profile_id = auth.uid()) then
    raise exception 'Vous ne pouvez demander un congé que pour vous-même.';
  end if;
  if p_end < p_start or p_end > p_start + 120 then raise exception 'Dates invalides.'; end if;
  select count(*) into v_days from generate_series(p_start, p_end, interval '1 day') d where extract(isodow from d) <> 7;   -- jours hors dimanches
  insert into public.leave_requests (employee_id, kind, start_date, end_date, days, reason) values (p_employee, p_kind, p_start, p_end, v_days, nullif(trim(coalesce(p_reason, '')), ''))
  returning id into v_id;
  select full_name into v_name from public.employees where id = p_employee;
  perform private.myra_push('team', '🏖️ Demande de congé', coalesce(v_name, '') || ' · ' || to_char(p_start, 'DD/MM') || ' → ' || to_char(p_end, 'DD/MM') || ' (' || v_days || ' j)', './#/leaves', 'leave-' || v_id, auth.uid());
  return v_id;
end $$;
revoke all on function public.request_leave(uuid, text, date, date, text) from public, anon;
grant execute on function public.request_leave(uuid, text, date, date, text) to authenticated;

create or replace function public.decide_leave(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leave_requests%rowtype;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager') then raise exception 'Accès refusé.'; end if;
  select * into l from public.leave_requests where id = p_id for update; if not found or l.status <> 'pending' then raise exception 'Demande introuvable ou déjà traitée.'; end if;
  update public.leave_requests set status = case when p_approve then 'approved' else 'refused' end, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(coalesce(p_note, '')), '') where id = p_id;
  if p_approve then
    insert into public.attendance (employee_id, work_date, status, notes)
    select l.employee_id, d::date, 'leave', 'Congé approuvé' from generate_series(l.start_date, l.end_date, interval '1 day') d where extract(isodow from d) <> 7
    on conflict (employee_id, work_date) do update set status = 'leave', notes = 'Congé approuvé';
  end if;
end $$;
revoke all on function public.decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;

-- =====================================================================
-- 4. Planning des équipes et contrats
-- =====================================================================
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  shift_date date not null,
  start_time time not null, end_time time not null,
  post text,
  note text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists shifts_date_idx on public.shifts (shift_date, employee_id);
create index if not exists shifts_employee_idx on public.shifts (employee_id);
create index if not exists shifts_created_by_idx on public.shifts (created_by);

create or replace function public.copy_week_shifts(p_from_monday date, p_to_monday date)
returns integer language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager') then raise exception 'Accès refusé.'; end if;
  insert into public.shifts (employee_id, shift_date, start_time, end_time, post, note)
  select s.employee_id, s.shift_date + (p_to_monday - p_from_monday), s.start_time, s.end_time, s.post, s.note from public.shifts s
   where s.shift_date between p_from_monday and p_from_monday + 6
     and not exists (select 1 from public.shifts x where x.employee_id = s.employee_id and x.shift_date = s.shift_date + (p_to_monday - p_from_monday) and x.start_time = s.start_time);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.copy_week_shifts(date, date) from public, anon;
grant execute on function public.copy_week_shifts(date, date) to authenticated;

create table if not exists public.employee_contracts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  kind text not null default 'cdi' check (kind in ('cdi','cdd','stage','journalier','prestataire','apprentissage')),
  start_date date not null, end_date date, trial_end date,
  salary numeric(14,2),
  document_url text,
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists employee_contracts_employee_idx on public.employee_contracts (employee_id);

-- =====================================================================
-- 5. Échéances administratives (licences, autorisations sanitaires, assurances, loyers, impôts…)
-- =====================================================================
create table if not exists public.admin_deadlines (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 160),
  category text not null default 'other' check (category in ('licence','sanitary','insurance','rent','tax','social','contract','vehicle','subscription','other')),
  due_date date not null,
  amount numeric(14,2),
  recurrence text not null default 'none' check (recurrence in ('none','monthly','quarterly','yearly')),
  remind_days integer not null default 7 check (remind_days between 0 and 120),
  status text not null default 'open' check (status in ('open','done')),
  done_at timestamptz, last_reminded_on date,
  notes text, document_url text,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists admin_deadlines_due_idx on public.admin_deadlines (due_date) where status = 'open';
create index if not exists admin_deadlines_created_by_idx on public.admin_deadlines (created_by);

create or replace function public.complete_deadline(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.admin_deadlines%rowtype; v_next uuid;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  select * into d from public.admin_deadlines where id = p_id for update; if not found then raise exception 'Échéance introuvable.'; end if;
  update public.admin_deadlines set status = 'done', done_at = now() where id = p_id;
  if d.recurrence <> 'none' then
    insert into public.admin_deadlines (title, category, due_date, amount, recurrence, remind_days, notes)
    values (d.title, d.category, (d.due_date + case d.recurrence when 'monthly' then interval '1 month' when 'quarterly' then interval '3 months' else interval '1 year' end)::date, d.amount, d.recurrence, d.remind_days, d.notes)
    returning id into v_next;
  end if;
  return v_next;
end $$;
revoke all on function public.complete_deadline(uuid) from public, anon;
grant execute on function public.complete_deadline(uuid) to authenticated;

-- Toutes les échéances à venir : administratives, fin de contrat / période d'essai, entretien des équipements, bulletins non payés
create or replace function public.get_upcoming_deadlines(p_days integer default 60)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_to date := current_date + greatest(1, least(p_days, 365));
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant','stock_manager') then raise exception 'Accès refusé.'; end if;
  return coalesce((select jsonb_agg(x order by x->>'due') from (
    select jsonb_build_object('source', 'deadline', 'id', id, 'title', title, 'category', category, 'due', due_date, 'amount', amount, 'recurrence', recurrence) x
      from public.admin_deadlines where status = 'open' and due_date <= v_to
    union all
    select jsonb_build_object('source', 'contract', 'id', c.id, 'title', 'Fin de contrat ' || upper(c.kind) || ' · ' || e.full_name, 'category', 'contract', 'due', c.end_date)
      from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and c.end_date between current_date - 7 and v_to
    union all
    select jsonb_build_object('source', 'trial', 'id', c.id, 'title', 'Fin de période d’essai · ' || e.full_name, 'category', 'contract', 'due', c.trial_end)
      from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and c.trial_end between current_date - 7 and v_to
    union all
    select jsonb_build_object('source', 'equipment', 'id', id, 'title', 'Entretien · ' || name, 'category', case when kind = 'vehicle' then 'vehicle' else 'other' end, 'due', next_maintenance)
      from public.equipment where is_active and next_maintenance <= v_to
    union all
    select jsonb_build_object('source', 'payslips', 'id', null, 'title', 'Salaires de ' || to_char(month, 'MM/YYYY') || ' à payer (' || count(*) || ')', 'category', 'social', 'due', (month + interval '1 month')::date + 4, 'amount', sum(net))
      from public.payslips where status <> 'paid' and month < date_trunc('month', current_date) group by month
  ) t), '[]'::jsonb);
end $$;
revoke all on function public.get_upcoming_deadlines(integer) from public, anon;
grant execute on function public.get_upcoming_deadlines(integer) to authenticated;

create or replace function private.myra_deadline_reminders() returns void
language plpgsql security definer set search_path = '' as $$
declare d record; v_list text := ''; n int := 0;
begin
  for d in select * from public.admin_deadlines where status = 'open' and due_date <= current_date + remind_days and (last_reminded_on is null or last_reminded_on < current_date) order by due_date loop
    v_list := v_list || case when n < 3 then case when n > 0 then ' · ' else '' end || d.title || ' (' || to_char(d.due_date, 'DD/MM') || ')' else '' end; n := n + 1;
    update public.admin_deadlines set last_reminded_on = current_date where id = d.id;
  end loop;
  select n + count(*) into n from public.employee_contracts c join public.employees e on e.id = c.employee_id where e.is_active and (c.end_date = current_date + 30 or c.end_date = current_date + 7 or c.trial_end = current_date + 7);
  select n + count(*) into n from public.equipment where is_active and next_maintenance = current_date + 3;
  if n > 0 then perform private.myra_push('team', '📅 Échéances à surveiller', coalesce(nullif(v_list, ''), n || ' échéance(s) proche(s)'), './#/deadlines', 'deadlines-' || current_date, null); end if;
end $$;
revoke all on function private.myra_deadline_reminders() from public, anon, authenticated;

-- =====================================================================
-- 6. Rapport mensuel automatique (le 1er du mois)
-- =====================================================================
create table if not exists public.monthly_reports (
  month date primary key,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create or replace function private.myra_build_monthly_report(p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; e date; pm date; r jsonb; v_rev numeric; v_cnt int; v_cogs numeric; v_exp numeric; v_cash numeric; v_prev_rev numeric; v_loss numeric; v_ret numeric;
begin
  e := (m + interval '1 month')::date; pm := (m - interval '1 month')::date;
  select coalesce(sum(total - coalesce(shipping_fee, 0)), 0), count(*) into v_rev, v_cnt from public.sales where status in ('confirmed','partially_paid','paid') and sale_date >= m and sale_date < e;
  select coalesce(sum(total - coalesce(shipping_fee, 0)), 0) into v_prev_rev from public.sales where status in ('confirmed','partially_paid','paid') and sale_date >= pm and sale_date < m;
  select coalesce(sum(si.quantity * coalesce(private.myra_unit_cost(si.product_id), 0)), 0) into v_cogs from public.sale_items si join public.sales s on s.id = si.sale_id where s.status in ('confirmed','partially_paid','paid') and s.sale_date >= m and s.sale_date < e;
  select coalesce(sum(amount), 0) into v_exp from public.expenses e2 where e2.expense_date >= m and e2.expense_date < e and not exists (select 1 from public.expense_categories c where c.id = e2.category_id and c.is_stock_purchase);
  select coalesce(sum(case direction when 'in' then amount else -amount end), 0) into v_cash from public.cash_transactions where transaction_date >= m and transaction_date < e;
  select coalesce(sum(quantity * unit_cost), 0) into v_loss from public.product_movements where loss_reason is not null and created_at >= m and created_at < e;
  select coalesce(sum(refund_amount), 0) into v_ret from public.sale_returns where created_at >= m and created_at < e;
  r := jsonb_build_object('month', m, 'revenue', v_rev, 'previous_revenue', v_prev_rev, 'sales_count', v_cnt, 'average_basket', case when v_cnt > 0 then round(v_rev / v_cnt) end,
    'cogs', round(v_cogs), 'gross_margin', round(v_rev - v_cogs), 'expenses', v_exp, 'net_result', round(v_rev - v_cogs - v_exp - v_loss - v_ret), 'cash_flow', v_cash,
    'losses', round(v_loss), 'returns', v_ret,
    'losses_by_reason', coalesce((select jsonb_object_agg(loss_reason, v) from (select loss_reason, round(sum(quantity * unit_cost)) v from public.product_movements where loss_reason is not null and created_at >= m and created_at < e group by 1) x), '{}'::jsonb),
    'top_products', coalesce((select jsonb_agg(x) from (select p.name, sum(si.quantity) qty, sum(si.line_total) revenue from public.sale_items si join public.sales s on s.id = si.sale_id join public.products p on p.id = si.product_id
        where s.status in ('confirmed','partially_paid','paid') and s.sale_date >= m and s.sale_date < e group by p.name order by sum(si.line_total) desc limit 5) x), '[]'::jsonb),
    'new_customers', (select count(*) from public.customers where created_at >= m and created_at < e),
    'lost_customers', (select count(*) from (select customer_id, max(sale_date) last from public.sales where customer_id is not null and status in ('confirmed','partially_paid','paid') and sale_date < e group by customer_id) x
                        where x.last < m and x.last >= m - interval '90 days'),
    'deliveries', (select count(*) from public.customer_orders where fulfillment = 'delivery' and delivered_at >= m and delivered_at < e),
    'delivery_fees', (select coalesce(sum(delivery_fee), 0) from public.customer_orders where fulfillment = 'delivery' and delivered_at >= m and delivered_at < e),
    'web_orders', (select count(*) from public.customer_orders where source = 'web' and created_at >= m and created_at < e),
    'treasury', coalesce((select sum(current_balance) from public.cash_accounts where is_active), 0));
  insert into public.monthly_reports (month, data) values (m, r) on conflict (month) do update set data = excluded.data, created_at = now();
  return r;
end $$;
revoke all on function private.myra_build_monthly_report(date) from public, anon, authenticated;

create or replace function private.myra_monthly_report_job() returns void
language plpgsql security definer set search_path = '' as $$
declare m date := (date_trunc('month', now() at time zone 'Africa/Brazzaville') - interval '1 month')::date; r jsonb;
begin
  r := private.myra_build_monthly_report(m);
  perform private.myra_push('sales', '📊 Rapport de ' || to_char(m, 'MM/YYYY') || ' prêt',
    'CA ' || private.myra_fcfa((r->>'revenue')::numeric) || ' · résultat ' || private.myra_fcfa((r->>'net_result')::numeric) || ' · pertes ' || private.myra_fcfa((r->>'losses')::numeric),
    './#/report', 'report-' || m, null);
end $$;
revoke all on function private.myra_monthly_report_job() from public, anon, authenticated;

create or replace function public.get_monthly_report(p_month date, p_refresh boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare m date := date_trunc('month', p_month)::date; r jsonb;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','manager','accountant') then raise exception 'Accès refusé.'; end if;
  if not p_refresh then select data into r from public.monthly_reports where month = m; end if;
  return coalesce(r, private.myra_build_monthly_report(m));
end $$;
revoke all on function public.get_monthly_report(date, boolean) from public, anon;
grant execute on function public.get_monthly_report(date, boolean) to authenticated;

-- =====================================================================
-- 7. Droits, nouvelles pages dans les rôles, tâches programmées, sauvegardes
-- =====================================================================
do $$ begin
  perform private.myra_v29_policies('hr_settings', array['owner','admin','manager','accountant'], array['owner','admin','accountant']);
  perform private.myra_v29_policies('payslips', array['owner','admin','manager','accountant'], array['owner','admin','accountant']);
  perform private.myra_v29_policies('leave_requests', array['owner','admin','manager','accountant','sales','stock_manager','employee','driver'], array['owner','admin','manager']);
  perform private.myra_v29_policies('shifts', array['owner','admin','manager','accountant','sales','stock_manager','employee','driver'], array['owner','admin','manager']);
  perform private.myra_v29_policies('employee_contracts', array['owner','admin','manager','accountant'], array['owner','admin','manager']);
  perform private.myra_v29_policies('admin_deadlines', array['owner','admin','manager','accountant'], array['owner','admin','manager','accountant']);
  perform private.myra_v29_policies('monthly_reports', array['owner','admin','manager','accountant'], array['owner','admin']);
end $$;
revoke all on public.hr_settings, public.payslips, public.leave_requests, public.shifts, public.employee_contracts, public.admin_deadlines, public.monthly_reports from anon;
revoke insert, update, delete on public.monthly_reports from authenticated;

-- Les nouvelles pages sont ajoutées aux rôles concernés (le propriétaire et l'administrateur voient tout)
do $$
declare r record; v_add text[];
begin
  if to_regclass('public.role_permissions') is null then return; end if;
  for r in select role from public.role_permissions loop
    v_add := case r.role
      when 'manager' then array['hygiene','equipment','losses','message_queue','payment_links','delivery_costs','payslips','leaves','shifts','contracts','deadlines','accounting','reconciliation']
      when 'accountant' then array['payment_links','delivery_costs','payslips','deadlines','accounting','reconciliation','losses']
      when 'sales' then array['message_queue','payment_links','leaves','shifts']
      when 'stock_manager' then array['hygiene','equipment','losses','leaves','shifts']
      when 'employee' then array['hygiene','leaves','shifts']
      when 'driver' then array['equipment','leaves','shifts']
      else array[]::text[] end;
    update public.role_permissions set pages = (select array_agg(distinct x) from unnest(pages || v_add) x) where role = r.role;
  end loop;
end $$;

alter function private.myra_fcfa(numeric) set search_path = '';
create or replace function private.myra_backup_tables() returns text[] language sql immutable set search_path = '' as $$
  select array['company_settings','shop_settings','customers','product_categories','products','product_bundle_items','suppliers','raw_material_categories','raw_materials','recipes','recipe_items',
    'sales','sale_items','payments','sale_returns','sale_return_items','customer_orders','customer_order_items','recurring_orders','expense_categories','expenses','cash_accounts','cash_transactions',
    'cash_closings','purchase_orders','purchase_order_items','production_batches','product_movements','raw_material_movements','promo_campaigns','loyalty_accounts','loyalty_transactions','gift_cards',
    'gift_card_transactions','employees','delivery_zones','quotes','quote_items','product_lots','complaints','order_reviews','product_reviews',
    'equipment','equipment_events','temperature_logs','cleaning_tasks','cleaning_logs','lot_recalls','lot_recall_contacts','message_settings','customer_messages','payment_links',
    'hr_settings','payslips','leave_requests','shifts','employee_contracts','admin_deadlines','accounting_accounts','accounting_entries','bank_statement_lines','attendance','salary_advances']
$$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname in ('myra-echeances', 'myra-rapport-mensuel');
    perform cron.schedule('myra-echeances', '30 6 * * *', 'select private.myra_deadline_reminders()');          -- 7 h 30 à Brazzaville
    perform cron.schedule('myra-rapport-mensuel', '5 7 1 * *', 'select private.myra_monthly_report_job()');     -- le 1er du mois, 8 h 05
  end if;
end $$;
