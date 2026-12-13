-- LSM Business Manager V48 (D) — Comptabilité simplifiée SYSCOHADA, TVA, factures numérotées, export pour le comptable,
-- rapprochement des relevés MTN MoMo / Airtel / banque. Ré-exécutable sans risque.
-- Les écritures sont calculées à partir des opérations déjà saisies (ventes, encaissements, dépenses, achats, paie, caisse) :
-- rien n'est saisi deux fois. Plan comptable et correspondances modifiables ; à faire valider par votre comptable.

-- =====================================================================
-- 1. Identité fiscale, TVA, numérotation légale des factures
-- =====================================================================
alter table public.company_settings add column if not exists invoice_prefix text default 'FAC';
alter table public.company_settings add column if not exists tax_id text;                 -- NIU
alter table public.company_settings add column if not exists rccm text;
alter table public.company_settings add column if not exists vat_registered boolean not null default false;
alter table public.company_settings add column if not exists vat_rate numeric(5,2) not null default 18;
alter table public.company_settings add column if not exists vat_extra_rate numeric(5,2) not null default 5;   -- centimes additionnels (% de la TVA)
alter table public.company_settings add column if not exists legal_mentions text;
alter table public.expenses add column if not exists vat_amount numeric(14,2) not null default 0 check (vat_amount >= 0);

alter table public.sales add column if not exists invoice_number text;
create unique index if not exists sales_invoice_number_key on public.sales (invoice_number) where invoice_number is not null;
create table if not exists public.invoice_counters (year integer primary key, last_number integer not null default 0);

create or replace function private.myra_next_invoice_number(p_date timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
declare y int := extract(year from coalesce(p_date, now()) at time zone 'Africa/Brazzaville'); n int; v_prefix text;
begin
  insert into public.invoice_counters (year, last_number) values (y, 1) on conflict (year) do update set last_number = public.invoice_counters.last_number + 1 returning last_number into n;
  select coalesce(nullif(trim(invoice_prefix), ''), 'FAC') into v_prefix from public.company_settings order by created_at limit 1;
  return coalesce(v_prefix, 'FAC') || '-' || y || '-' || lpad(n::text, 5, '0');
end $$;
revoke all on function private.myra_next_invoice_number(timestamptz) from public, anon, authenticated;

create or replace function private.myra_sale_invoice_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.invoice_number is null and new.status in ('confirmed','partially_paid','paid') and (tg_op = 'INSERT' or old.status in ('draft')) then
    new.invoice_number := private.myra_next_invoice_number(new.sale_date);
  end if;
  return new;
end $$;
drop trigger if exists trg_myra_sale_invoice_number on public.sales;
create trigger trg_myra_sale_invoice_number before insert or update of status on public.sales for each row execute function private.myra_sale_invoice_number();

-- Numérotation des ventes déjà confirmées (une seule fois, dans l'ordre chronologique)
do $$
declare s record;
begin
  for s in select id, sale_date from public.sales where invoice_number is null and status in ('confirmed','partially_paid','paid') order by sale_date, created_at loop
    update public.sales set invoice_number = private.myra_next_invoice_number(s.sale_date) where id = s.id;
  end loop;
end $$;

-- =====================================================================
-- 2. Plan comptable simplifié (SYSCOHADA révisé) et correspondances
-- =====================================================================
create table if not exists public.accounting_accounts (
  code text primary key check (code ~ '^[1-9][0-9]{1,7}$'),
  name text not null,
  is_active boolean not null default true
);
insert into public.accounting_accounts (code, name) values
  ('101', 'Capital social'), ('104', 'Compte de l’exploitant'), ('121', 'Report à nouveau'),
  ('244', 'Matériel et mobilier'), ('245', 'Matériel de transport'),
  ('311', 'Marchandises'), ('321', 'Matières premières'), ('361', 'Produits finis'),
  ('401', 'Fournisseurs'), ('411', 'Clients'), ('4191', 'Clients, avances et acomptes reçus'),
  ('421', 'Personnel, avances et acomptes'), ('422', 'Personnel, rémunérations dues'),
  ('431', 'Sécurité sociale (CNSS)'), ('4431', 'TVA facturée sur ventes'), ('4452', 'TVA récupérable sur achats et charges'),
  ('447', 'État, impôts retenus à la source (ITS)'), ('471', 'Débiteurs et créditeurs divers (attente)'),
  ('521', 'Banques'), ('552', 'Monnaie électronique (Mobile Money)'), ('571', 'Caisse'), ('585', 'Virements de fonds'),
  ('601', 'Achats de marchandises'), ('602', 'Achats de matières premières et emballages'), ('605', 'Autres achats (eau, électricité, fournitures)'),
  ('618', 'Autres frais de transport'), ('622', 'Locations et charges locatives'), ('624', 'Entretien, réparations et maintenance'),
  ('627', 'Publicité, publications, relations publiques'), ('628', 'Frais de télécommunications'), ('631', 'Frais bancaires'),
  ('641', 'Impôts et taxes directs'), ('658', 'Charges diverses'), ('661', 'Rémunérations directes versées au personnel'), ('664', 'Charges sociales'),
  ('702', 'Ventes de produits finis'), ('706', 'Services vendus (livraison)'), ('758', 'Produits divers')
on conflict (code) do nothing;

alter table public.cash_accounts add column if not exists ledger_code text;
alter table public.expense_categories add column if not exists ledger_code text;
update public.cash_accounts set ledger_code = case account_type when 'bank' then '521' when 'mobile_money' then '552' else '571' end where ledger_code is null;
update public.expense_categories set ledger_code = case
    when is_stock_purchase or name ilike 'mati%' then '602' when name ilike 'loyer%' then '622' when name ilike 'salaire%' then '661'
    when name ilike 'transport%' then '618' when name ilike 'communication%' or name ilike 'marketing%' then '627' when name ilike 'internet%' or name ilike 't%l%phone%' then '628'
    when name ilike 'mat%riel%' or name ilike 'entretien%' then '624' when name ilike 'imp%t%' or name ilike 'taxe%' then '641' else '658' end
 where ledger_code is null;

-- Écritures manuelles (capital, emprunt, immobilisation, régularisations…)
create table if not exists public.accounting_entries (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null default current_date,
  journal text not null default 'OD' check (journal in ('OD','AN','BQ','CA','AC','VT')),
  piece text,
  label text not null check (length(trim(label)) between 2 and 200),
  lines jsonb not null,                                   -- [{"account":"244","debit":500000,"credit":0}, …]
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists accounting_entries_date_idx on public.accounting_entries (entry_date);
create index if not exists accounting_entries_created_by_idx on public.accounting_entries (created_by);

create or replace function private.myra_entry_check() returns trigger language plpgsql set search_path = '' as $$
declare d numeric; c numeric;
begin
  if jsonb_typeof(new.lines) <> 'array' or jsonb_array_length(new.lines) < 2 then raise exception 'Une écriture doit avoir au moins deux lignes.'; end if;
  select coalesce(sum((l->>'debit')::numeric), 0), coalesce(sum((l->>'credit')::numeric), 0) into d, c from jsonb_array_elements(new.lines) l;
  if round(d, 2) <> round(c, 2) or d <= 0 then raise exception 'Écriture déséquilibrée : débit % ≠ crédit %.', d, c; end if;
  if exists (select 1 from jsonb_array_elements(new.lines) l where not exists (select 1 from public.accounting_accounts a where a.code = l->>'account')) then raise exception 'Compte inconnu dans l’écriture.'; end if;
  return new;
end $$;
drop trigger if exists trg_myra_entry_check on public.accounting_entries;
create trigger trg_myra_entry_check before insert or update on public.accounting_entries for each row execute function private.myra_entry_check();

-- =====================================================================
-- 3. Journal calculé à partir des opérations
-- =====================================================================
create or replace function public.get_accounting_journal(p_from date default null, p_to date default null)
returns table (entry_date date, journal text, piece text, account text, label text, debit numeric, credit numeric, source text)
language plpgsql stable security definer set search_path = '' as $$
declare cs public.company_settings%rowtype; v_rate numeric := 0; v_from date := coalesce(p_from, '2000-01-01'); v_to date := coalesce(p_to, '2999-12-31');
begin
  -- Application : propriétaire, administrateur, comptable. Connexion directe à la base (éditeur SQL, tâches programmées) : autorisée.
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') and session_user not in ('postgres','supabase_admin') then
    raise exception 'Accès refusé : réservé au propriétaire, à l’administrateur et au comptable.';
  end if;
  select * into cs from public.company_settings order by created_at limit 1;
  if coalesce(cs.vat_registered, false) then v_rate := cs.vat_rate / 100 * (1 + coalesce(cs.vat_extra_rate, 0) / 100); end if;
  return query
  with sales as (
    select s.id, (s.sale_date at time zone 'Africa/Brazzaville')::date d, coalesce(s.invoice_number, s.sale_number) pc, s.total, coalesce(s.shipping_fee, 0) ship,
           coalesce(c.full_name, 'Client comptant') who
      from public.sales s left join public.customers c on c.id = s.customer_id
     where s.status in ('confirmed','partially_paid','paid') and (s.sale_date at time zone 'Africa/Brazzaville')::date between v_from and v_to),
  lines as (
    -- Ventes : 411 au débit, ventes HT et TVA au crédit
    select d, 'VT'::text j, pc, '411'::text acc, 'Facture ' || pc || ' · ' || who lbl, total dr, 0::numeric cr, 'sale:' || id src from sales
    union all select d, 'VT', pc, '702', 'Ventes · ' || pc, 0, round((total - ship) / (1 + v_rate)), 'sale:' || id from sales where total - ship > 0
    union all select d, 'VT', pc, '706', 'Livraison · ' || pc, 0, round(ship / (1 + v_rate)), 'sale:' || id from sales where ship > 0
    union all select d, 'VT', pc, '4431', 'TVA · ' || pc, 0, total - round((total - ship) / (1 + v_rate)) - round(ship / (1 + v_rate)), 'sale:' || id from sales where v_rate > 0
    -- Retours clients (avoirs)
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '702', 'Avoir ' || r.return_number, round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '4431', 'TVA avoir ' || r.return_number, r.items_total - round(r.items_total / (1 + v_rate)), 0, 'return:' || r.id
      from public.sale_returns r where v_rate > 0 and (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    union all select (r.created_at at time zone 'Africa/Brazzaville')::date, 'VT', r.return_number, '411', 'Avoir ' || r.return_number, 0, r.items_total, 'return:' || r.id
      from public.sale_returns r where (r.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to and r.items_total > 0
    -- Achats reçus (commandes fournisseurs)
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '602', 'Achat ' || po.order_number || coalesce(' · ' || sp.name, ''), po.total, 0, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (po.updated_at at time zone 'Africa/Brazzaville')::date, 'AC', po.order_number, '401', 'Fournisseur ' || coalesce(sp.name, ''), 0, po.total, 'purchase:' || po.id
      from public.purchase_orders po left join public.suppliers sp on sp.id = po.supplier_id where po.status in ('received','partially_received') and po.total > 0 and (po.updated_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    -- Paie : salaire brut et charges ; dettes envers le personnel, la CNSS et l'État
    union all select (ps.month + interval '1 month' - interval '1 day')::date, 'OD', 'PAIE-' || to_char(ps.month, 'YYYYMM'), x.acc, x.lbl || ' · ' || e.full_name, x.dr, x.cr, 'payslip:' || ps.id
      from public.payslips ps join public.employees e on e.id = ps.employee_id
      cross join lateral (values ('661', 'Salaire brut', ps.gross, 0::numeric), ('664', 'Charges patronales', ps.employer_charges, 0), ('431', 'CNSS', 0, ps.cnss_employee + ps.employer_charges),
                                 ('447', 'ITS', 0, ps.its), ('421', 'Avances', 0, ps.advances), ('422', 'Net à payer', 0, ps.net), ('471', 'Autres retenues', 0, ps.other_deductions)) x(acc, lbl, dr, cr)
     where ps.status in ('validated','paid') and (x.dr <> 0 or x.cr <> 0) and (ps.month + interval '1 month' - interval '1 day')::date between v_from and v_to
    -- Trésorerie : chaque mouvement de caisse, MoMo, Airtel, banque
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
    -- Soldes d'ouverture des comptes de trésorerie
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, coalesce(a.ledger_code, '571'), 'Solde d’ouverture · ' || a.name, a.opening_balance, 0, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    union all select (a.created_at at time zone 'Africa/Brazzaville')::date, 'AN', 'OUV-' || a.name, '104', 'Solde d’ouverture · ' || a.name, 0, a.opening_balance, 'open:' || a.id
      from public.cash_accounts a where a.opening_balance > 0 and (a.created_at at time zone 'Africa/Brazzaville')::date between v_from and v_to
    -- Écritures manuelles
    union all select me.entry_date, me.journal, coalesce(me.piece, 'OD-' || substr(me.id::text, 1, 8)), l->>'account', me.label, coalesce((l->>'debit')::numeric, 0), coalesce((l->>'credit')::numeric, 0), 'manual:' || me.id
      from public.accounting_entries me cross join lateral jsonb_array_elements(me.lines) l where me.entry_date between v_from and v_to
  )
  select l.d, l.j, l.pc, l.acc, l.lbl, round(l.dr, 2), round(l.cr, 2), l.src from lines l where l.dr <> 0 or l.cr <> 0 order by l.d, l.j, l.pc, l.cr;
end $$;
revoke all on function public.get_accounting_journal(date, date) from public, anon;
grant execute on function public.get_accounting_journal(date, date) to authenticated;

-- Balance des comptes et déclaration de TVA
create or replace function public.get_trial_balance(p_from date default null, p_to date default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('account', j.account, 'name', coalesce(a.name, 'Compte ' || j.account), 'debit', j.d, 'credit', j.c, 'balance', j.d - j.c) order by j.account), '[]'::jsonb)
    from (select account, sum(debit) d, sum(credit) c from public.get_accounting_journal(p_from, p_to) group by account) j left join public.accounting_accounts a on a.code = j.account
$$;
revoke all on function public.get_trial_balance(date, date) from public, anon;
grant execute on function public.get_trial_balance(date, date) to authenticated;

create or replace function public.get_vat_summary(p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('collected', coalesce(sum(credit - debit) filter (where account = '4431'), 0), 'deductible', coalesce(sum(debit - credit) filter (where account = '4452'), 0),
    'due', coalesce(sum(credit - debit) filter (where account = '4431'), 0) - coalesce(sum(debit - credit) filter (where account = '4452'), 0),
    'sales_ht', coalesce(sum(credit - debit) filter (where account in ('702','706')), 0))
    from public.get_accounting_journal(p_from, p_to)
$$;
revoke all on function public.get_vat_summary(date, date) from public, anon;
grant execute on function public.get_vat_summary(date, date) to authenticated;

-- =====================================================================
-- 4. Rapprochement des relevés (MTN MoMo, Airtel Money, banque)
-- =====================================================================
create table if not exists public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  cash_account_id uuid not null references public.cash_accounts(id) on delete cascade,
  line_date date not null,
  amount numeric(14,2) not null check (amount <> 0),            -- positif : entrée ; négatif : sortie
  reference text, description text, balance numeric(14,2),
  status text not null default 'unmatched' check (status in ('unmatched','matched','ignored')),
  matched_transaction_id uuid references public.cash_transactions(id) on delete set null,
  matched_by uuid references auth.users(id) on delete set null, matched_at timestamptz,
  imported_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists bank_statement_lines_unique_idx on public.bank_statement_lines (cash_account_id, line_date, amount, coalesce(reference, ''));
create index if not exists bank_statement_lines_tx_idx on public.bank_statement_lines (matched_transaction_id);
create index if not exists bank_statement_lines_matched_by_idx on public.bank_statement_lines (matched_by);
create index if not exists bank_statement_lines_imported_by_idx on public.bank_statement_lines (imported_by);

create or replace function public.auto_match_statement(p_account uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare l record; v_tx uuid; n int := 0;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') then raise exception 'Accès refusé.'; end if;
  for l in select * from public.bank_statement_lines where cash_account_id = p_account and status = 'unmatched' order by line_date loop
    select t.id into v_tx from public.cash_transactions t
     where t.cash_account_id = p_account and t.direction = case when l.amount > 0 then 'in' else 'out' end and t.amount = abs(l.amount)
       and (t.transaction_date at time zone 'Africa/Brazzaville')::date between l.line_date - 3 and l.line_date + 3
       and not exists (select 1 from public.bank_statement_lines x where x.matched_transaction_id = t.id)
     order by (l.reference is not null and (t.description ilike '%' || l.reference || '%'
                 or exists (select 1 from public.payments p where p.id = t.source_id and p.reference = l.reference))) desc,
              abs((t.transaction_date at time zone 'Africa/Brazzaville')::date - l.line_date)
     limit 1;
    if v_tx is not null then
      update public.bank_statement_lines set status = 'matched', matched_transaction_id = v_tx, matched_by = auth.uid(), matched_at = now() where id = l.id; n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.auto_match_statement(uuid) from public, anon;
grant execute on function public.auto_match_statement(uuid) to authenticated;

create or replace function public.match_statement_line(p_line uuid, p_transaction uuid default null, p_ignore boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.current_staff_role(), '') not in ('owner','admin','accountant') then raise exception 'Accès refusé.'; end if;
  if p_ignore then update public.bank_statement_lines set status = 'ignored', matched_transaction_id = null, matched_by = auth.uid(), matched_at = now() where id = p_line; return; end if;
  if p_transaction is null then update public.bank_statement_lines set status = 'unmatched', matched_transaction_id = null, matched_by = null, matched_at = null where id = p_line; return; end if;
  if exists (select 1 from public.bank_statement_lines where matched_transaction_id = p_transaction and id <> p_line) then raise exception 'Ce mouvement est déjà pointé avec une autre ligne.'; end if;
  update public.bank_statement_lines set status = 'matched', matched_transaction_id = p_transaction, matched_by = auth.uid(), matched_at = now() where id = p_line;
end $$;
revoke all on function public.match_statement_line(uuid, uuid, boolean) from public, anon;
grant execute on function public.match_statement_line(uuid, uuid, boolean) to authenticated;

-- =====================================================================
-- 5. Droits
-- =====================================================================
do $$ begin
  perform private.myra_v29_policies('accounting_accounts', array['owner','admin','accountant','manager'], array['owner','admin','accountant']);
  perform private.myra_v29_policies('accounting_entries', array['owner','admin','accountant'], array['owner','admin','accountant']);
  perform private.myra_v29_policies('bank_statement_lines', array['owner','admin','accountant'], array['owner','admin','accountant']);
  perform private.myra_v29_policies('invoice_counters', array['owner','admin','accountant'], array['owner','admin']);
end $$;
revoke insert, update, delete on public.invoice_counters from authenticated;
revoke all on public.accounting_accounts, public.accounting_entries, public.bank_statement_lines, public.invoice_counters from anon;
