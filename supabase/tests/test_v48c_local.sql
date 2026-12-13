\set ON_ERROR_STOP 0
\pset tuples_only on
\pset format unaligned
begin;
insert into public.employees (id, full_name, job_title, monthly_salary, is_active, profile_id) values ('a1a1a1a1-4800-0000-0000-000000000001', 'Grâce Livreuse', 'Livreuse', 130000, true, null), ('a1a1a1a1-4800-0000-0000-000000000002', 'Paul Cuisinier', 'Cuisinier', 1500000, true, null);
insert into public.attendance (employee_id, work_date, status) select 'a1a1a1a1-4800-0000-0000-000000000001', d::date, case when extract(day from d) = 3 then 'absent' else 'present' end from generate_series(date_trunc('month', current_date), date_trunc('month', current_date) + interval '9 days', interval '1 day') d;
insert into public.salary_advances (employee_id, advance_date, amount) values ('a1a1a1a1-4800-0000-0000-000000000001', date_trunc('month', current_date)::date + 4, 20000);
set local role authenticated; select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select 'bulletins préparés', public.generate_payslips(current_date);
select 'bulletin Grâce', base_salary, absent_days, absence_deduction, gross, cnss_employee, its, advances, net, employer_charges from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000001';
select 'plafond CNSS (Paul)', gross, cnss_employee, employer_charges from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000002';
update public.hr_settings set its_brackets = '[{"upto":100000,"rate":0},{"upto":500000,"rate":10},{"upto":null,"rate":20}]';
select 'barème ITS appliqué', public.generate_payslips(current_date);
select 'ITS Paul (progressif)', its, net from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000002';
select public.update_payslip((select id from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000001'), 15000, 5000, 0, 'Prime de ponctualité');
select 'prime ajoutée, conservée après régénération', public.generate_payslips(current_date), (select bonuses || '/' || gross from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000001');
select 'payer les salaires', public.set_payslips_status(current_date, 'paid', (select id from public.cash_accounts where name = 'Caisse principale'));
select 'dépenses salaires créées', count(*), sum(amount) from public.expenses where expense_number like 'SAL-%';
savepoint a; select public.update_payslip((select id from public.payslips where employee_id = 'a1a1a1a1-4800-0000-0000-000000000001'), 1, 1, 1); rollback to a;
-- Congés
select 'demande de congé', public.request_leave('a1a1a1a1-4800-0000-0000-000000000002', 'paid', date_trunc('week', current_date + 14)::date, date_trunc('week', current_date + 14)::date + 6) is not null;
select 'jours (hors dimanche)', days from public.leave_requests;
select public.decide_leave((select id from public.leave_requests limit 1), true);
select 'présences « congé » créées', count(*) from public.attendance where employee_id = 'a1a1a1a1-4800-0000-0000-000000000002' and status = 'leave';
-- Planning
insert into public.shifts (employee_id, shift_date, start_time, end_time, post) values ('a1a1a1a1-4800-0000-0000-000000000001', date_trunc('week', current_date)::date, '08:00', '16:00', 'Livraison');
select 'copie de la semaine', public.copy_week_shifts(date_trunc('week', current_date)::date, date_trunc('week', current_date)::date + 7), public.copy_week_shifts(date_trunc('week', current_date)::date, date_trunc('week', current_date)::date + 7);
-- Contrats et échéances
insert into public.employee_contracts (employee_id, kind, start_date, end_date, trial_end) values ('a1a1a1a1-4800-0000-0000-000000000001', 'cdd', current_date - 300, current_date + 20, null);
insert into public.admin_deadlines (title, category, due_date, recurrence, amount) values ('Loyer de la cuisine', 'rent', current_date + 5, 'monthly', 150000), ('Autorisation sanitaire', 'sanitary', current_date + 40, 'yearly', null);
select 'échéances à 30 jours', jsonb_array_length(public.get_upcoming_deadlines(30)), public.get_upcoming_deadlines(30)->0->>'title';
select 'loyer payé → mois suivant créé', public.complete_deadline((select id from public.admin_deadlines where title = 'Loyer de la cuisine' and status = 'open')) is not null;
select 'prochain loyer', due_date from public.admin_deadlines where title = 'Loyer de la cuisine' and status = 'open';
reset role;
select private.myra_deadline_reminders();
select 'rappel noté', count(*) from public.admin_deadlines where last_reminded_on = current_date;
-- Rapport mensuel
select 'rapport mensuel', (private.myra_build_monthly_report(current_date) ?& array['revenue','net_result','losses','lost_customers','deliveries','top_products']);
select private.myra_monthly_report_job();
select 'rapport stocké', count(*) from public.monthly_reports;
select 'droits gérant', 'payslips' = any(pages) and 'hygiene' = any(pages) from public.role_permissions where role = 'manager';
rollback;
