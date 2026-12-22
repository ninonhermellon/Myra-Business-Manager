-- =====================================================================================================
-- LSM Business Manager V66 : Gestion du personnel (comptes, rôles métiers, sites, import et création en masse)
--
-- Principe : on ÉTEND l'existant au lieu de créer des tables en double.
--   * public.profiles      = la table « utilisateurs » (1 ligne par compte de connexion, liée à auth.users)
--   * public.employees     = la table « employes » (fiche professionnelle, avec ou sans compte)
--   * public.stock_locations = les « sites » (lieux de travail / de vente)
--   * public.role_permissions + nouvelle table public.staff_roles = rôles et permissions
--   * public.audit_logs    = l'historique des actions
-- Aucun mot de passe n'est stocké dans ces tables : Supabase Auth les garde chiffrés (bcrypt).
--
-- Les 342 règles d'accès (RLS) de la base reposent sur private.current_staff_role(), qui lit profiles.role
-- (8 « rôles d'accès » : owner, admin, manager, sales, stock_manager, accountant, employee, driver).
-- Cette fonction n'est PAS modifiée. Les nouveaux rôles métiers (Responsable de site, Caissier, Cuisinier,
-- Agent, rôles personnalisés…) sont dans staff_roles et reposent chacun sur un rôle d'accès (base_role) :
-- profiles.job_role = rôle métier choisi, profiles.role = son rôle d'accès, tenu à jour automatiquement.
--
-- Rejouable sans risque (if not exists / on conflict). Testée sur une copie locale (tests/personnel).
-- =====================================================================================================

-- ---------- 1. Rôles métiers ----------
create table if not exists public.staff_roles (
  code text primary key check (code ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (length(trim(label)) between 2 and 60),
  description text check (length(description) <= 300),
  base_role text not null check (base_role in ('owner','admin','manager','sales','stock_manager','accountant','employee','driver')),
  is_system boolean not null default false,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create index if not exists staff_roles_updated_by_idx on public.staff_roles(updated_by);
insert into public.staff_roles (code, label, description, base_role, is_system, sort_order) values
  ('owner',         'Super administrateur', 'Tous les droits : comptes, rôles, permissions, sites, historique.', 'owner', true, 1),
  ('admin',         'Administrateur',       'Tous les droits, sauf sur le super administrateur et les autres administrateurs.', 'admin', true, 2),
  ('site_manager',  'Responsable de site',  'Pilote un site : ventes, stock, équipe, caisse.', 'manager', true, 3),
  ('manager',       'Gérant',               'Gère ventes, stock, clients et équipe au quotidien.', 'manager', true, 4),
  ('cashier',       'Caissier',             'Ventes, encaissements, clients, commandes.', 'sales', true, 5),
  ('cook',          'Cuisinier',            'Production, recettes, hygiène, stock de cuisine.', 'employee', true, 6),
  ('driver',        'Livreur',              'Ses livraisons uniquement.', 'driver', true, 7),
  ('agent',         'Agent',                'Accès de base.', 'employee', true, 8),
  ('stock_manager', 'Gestionnaire de stock','Produits, stock, achats.', 'stock_manager', true, 9),
  ('accountant',    'Comptable',            'Paiements, dépenses, rapports.', 'accountant', true, 10)
on conflict (code) do nothing;

alter table public.staff_roles enable row level security;
drop policy if exists staff_roles_read on public.staff_roles;
create policy staff_roles_read on public.staff_roles for select to authenticated
  using ((select private.current_staff_role()) is not null);
revoke all on public.staff_roles from anon;
grant select on public.staff_roles to authenticated;

-- Permissions d'écrans des nouveaux rôles métiers : copiées sur leur rôle d'accès (modifiables ensuite).
alter table public.role_permissions drop constraint if exists role_permissions_role_check;
insert into public.role_permissions (role, pages, can_delete, see_costs, max_discount_pct)
select v.code, rp.pages, rp.can_delete, rp.see_costs, rp.max_discount_pct
  from (values ('site_manager','manager'), ('cashier','sales'), ('cook','employee'), ('agent','employee')) v(code, src)
  join public.role_permissions rp on rp.role = v.src
on conflict (role) do nothing;

-- ---------- 2. Comptes (profiles = « utilisateurs ») ----------
alter table public.profiles add column if not exists job_role text references public.staff_roles(code) on update cascade;
alter table public.profiles add column if not exists account_status text not null default 'active';
alter table public.profiles add column if not exists login text;
alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists status_changed_at timestamptz;
alter table public.profiles add column if not exists status_reason text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_account_status_check') then
    alter table public.profiles add constraint profiles_account_status_check check (account_status in ('active','pending','suspended','disabled'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_login_check') then
    alter table public.profiles add constraint profiles_login_check check (login is null or login ~ '^[a-z0-9][a-z0-9._-]{1,59}$');
  end if;
end $$;
create unique index if not exists profiles_login_key on public.profiles (login) where login is not null;
create index if not exists profiles_job_role_idx on public.profiles (job_role);

-- Reprise de l'existant : chaque compte garde exactement ses droits actuels.
update public.profiles set job_role = case role when 'sales' then 'cashier' when 'employee' then 'agent' else role end where job_role is null;
update public.profiles set account_status = case when is_active then 'active' else 'suspended' end
 where account_status = 'active' and not is_active;

-- Lecture des nouvelles colonnes (les droits de profiles sont donnés colonne par colonne).
grant select (job_role, account_status, login, must_change_password, status_changed_at, status_reason) on public.profiles to authenticated;

-- Cohérence rôle métier / rôle d'accès / état, et garde-fous (même via l'API REST ou une fonction).
create or replace function private.myra_profile_guard() returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_me text; v_uid uuid := auth.uid(); v_base text;
begin
  -- a) rôle métier <-> rôle d'accès
  -- Le rôle d'accès suit toujours le rôle métier ; si seul le rôle d'accès est changé (ancien chemin),
  -- on choisit le rôle métier correspondant.
  if (tg_op = 'INSERT' and new.job_role is null)
     or (tg_op = 'UPDATE' and new.job_role is not distinct from old.job_role and new.role is distinct from old.role) then
    new.job_role := case new.role when 'sales' then 'cashier' when 'employee' then 'agent' else new.role end;
  end if;
  select base_role into v_base from public.staff_roles where code = new.job_role;
  if v_base is null then raise exception 'Rôle inconnu : %', new.job_role using errcode = '22023'; end if;
  new.role := v_base;

  -- b) état du compte <-> is_active
  if tg_op = 'INSERT' then
    if not new.is_active and new.account_status = 'active' then new.account_status := 'pending'; end if;
    new.is_active := (new.account_status = 'active');
  elsif new.account_status is distinct from old.account_status then
    new.is_active := (new.account_status = 'active');
    new.status_changed_at := now();
  elsif new.is_active is distinct from old.is_active then
    new.account_status := case when new.is_active then 'active' else 'suspended' end;
    new.status_changed_at := now();
  end if;

  -- c) garde-fous pour les personnes connectées (le serveur, sans utilisateur, a ses propres contrôles)
  if v_uid is not null and (tg_op = 'INSERT' or new.role is distinct from old.role or new.job_role is distinct from old.job_role
                            or new.account_status is distinct from old.account_status) then
    v_me := private.current_staff_role();
    if tg_op = 'UPDATE' and new.id = v_uid then
      raise exception 'Vous ne pouvez pas modifier votre propre rôle ni l''état de votre compte.' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' and new.id = v_uid then
      -- inscription : seulement un compte « Agent » en attente d'activation
      if new.role <> 'employee' or new.is_active then raise exception 'Création de compte non autorisée.' using errcode = '42501'; end if;
    elsif coalesce(v_me, '') not in ('owner','admin') then
      raise exception 'Réservé au super administrateur et aux administrateurs.' using errcode = '42501';
    elsif v_me = 'admin' and (new.role in ('owner','admin') or (tg_op = 'UPDATE' and old.role in ('owner','admin'))) then
      raise exception 'Seul le super administrateur peut nommer ou modifier un administrateur.' using errcode = '42501';
    end if;
  end if;
  -- d) il doit toujours rester un super administrateur actif
  if tg_op = 'UPDATE' and old.role = 'owner' and old.is_active and (new.role <> 'owner' or not new.is_active)
     and not exists (select 1 from public.profiles where role = 'owner' and is_active and id <> old.id) then
    raise exception 'Il doit rester au moins un super administrateur actif.' using errcode = '42501';
  end if;
  return new;
end $function$;
drop trigger if exists trg_myra_profile_guard on public.profiles;
create trigger trg_myra_profile_guard before insert or update on public.profiles for each row execute function private.myra_profile_guard();

-- Nouveau compte Auth : fiche créée avec le rôle métier demandé par le serveur (app_metadata, non modifiable par l'utilisateur).
create or replace function private.myra_new_auth_user() returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')));
  v_job text := new.raw_app_meta_data->>'myra_job_role';
  v_role text := new.raw_app_meta_data->>'myra_role';
  v_active boolean := coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false);
begin
  if v_job is null or not exists (select 1 from public.staff_roles where code = v_job and code <> 'owner') then
    v_job := case when v_role in ('admin','manager','stock_manager','accountant','driver') then v_role when v_role = 'sales' then 'cashier' else 'agent' end;
  end if;
  insert into public.profiles (id, full_name, email, role, job_role, is_active, account_status, login, must_change_password)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Nouveau membre'), 120), new.email,
          (select base_role from public.staff_roles where code = v_job), v_job, v_active,
          case when v_active then 'active' else 'pending' end,
          nullif(new.raw_app_meta_data->>'myra_login', ''), coalesce((new.raw_app_meta_data->>'myra_must_change')::boolean, false))
  on conflict (id) do nothing;
  -- Comptes créés par un administrateur (fonction myra-team) : pas d'alerte « compte à activer ».
  -- (Supabase Auth enregistre app_metadata juste après l'insertion : la fonction complète ensuite rôle et activation.)
  if not v_active and coalesce(new.raw_user_meta_data->>'myra_staff', '') <> '1' then
    perform private.myra_push('team', 'Nouveau compte à activer', coalesce(v_name, '') || ', ' || coalesce(new.email, '') || E'\nUtilisateurs', './#/users', 'team-' || new.id, null);
  end if;
  return new;
exception when others then
  raise warning 'Fiche d''équipe non créée : %', sqlerrm; return new;
end $function$;

-- ---------- 3. Fiches employés (employees = « employes ») ----------
create sequence if not exists public.employee_matricule_seq;
alter table public.employees add column if not exists first_name text;
alter table public.employees add column if not exists last_name text;
alter table public.employees add column if not exists email text;
alter table public.employees add column if not exists matricule text;
alter table public.employees add column if not exists department text;
alter table public.employees add column if not exists site_id uuid references public.stock_locations(id) on delete set null;
alter table public.employees add column if not exists contract_type text;
alter table public.employees add column if not exists work_status text not null default 'active';
alter table public.employees add column if not exists departed_at date;
alter table public.employees add column if not exists photo_url text;
alter table public.employees add column if not exists updated_at timestamptz not null default now();
alter table public.employees add column if not exists created_by uuid references public.profiles(id) on delete set null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'employees_contract_type_check') then
    alter table public.employees add constraint employees_contract_type_check check (contract_type is null or contract_type in ('cdi','cdd','stage','interim','journalier','prestataire','autre'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'employees_work_status_check') then
    alter table public.employees add constraint employees_work_status_check check (work_status in ('active','trial','leave','suspended','left'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'employees_photo_url_check') then
    alter table public.employees add constraint employees_photo_url_check check (photo_url is null or photo_url ~ '^https://');
  end if;
end $$;

-- Matricules : LSM-0001, LSM-0002… (les fiches existantes en reçoivent un dans l'ordre d'embauche)
create or replace function private.myra_next_matricule() returns text language plpgsql security definer set search_path to '' as $function$
declare v text;
begin
  loop
    v := 'LSM-' || lpad(nextval('public.employee_matricule_seq')::text, 4, '0');
    exit when not exists (select 1 from public.employees where upper(matricule) = v);
  end loop;
  return v;
end $function$;
update public.employees e set matricule = private.myra_next_matricule()
  from (select id from public.employees where matricule is null order by hired_at nulls last, created_at) s
 where e.id = s.id and e.matricule is null;
update public.employees set work_status = 'left' where not is_active and work_status = 'active';

create unique index if not exists employees_matricule_key on public.employees (upper(matricule)) where matricule is not null;
create unique index if not exists employees_profile_key on public.employees (profile_id) where profile_id is not null;
create unique index if not exists employees_email_key on public.employees (lower(email)) where email is not null;
create index if not exists employees_phone_idx on public.employees (right(regexp_replace(phone, '\D', '', 'g'), 9)) where phone is not null;
create index if not exists employees_site_idx on public.employees (site_id);
create index if not exists employees_created_by_idx on public.employees (created_by);
create index if not exists employees_name_idx on public.employees (lower(full_name));

create or replace function private.myra_employee_defaults() returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  if new.matricule is null or trim(new.matricule) = '' then new.matricule := private.myra_next_matricule(); else new.matricule := upper(trim(new.matricule)); end if;
  if new.email is not null then new.email := nullif(lower(trim(new.email)), ''); end if;
  if coalesce(trim(new.full_name), '') = '' then new.full_name := trim(concat_ws(' ', new.first_name, new.last_name)); end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  -- « En poste » suit le statut professionnel
  if tg_op = 'UPDATE' and new.is_active is distinct from old.is_active and new.work_status is not distinct from old.work_status then
    new.work_status := case when new.is_active then 'active' else 'left' end;
  end if;
  new.is_active := new.work_status <> 'left';
  if new.work_status = 'left' and new.departed_at is null then new.departed_at := current_date; end if;
  if new.work_status <> 'left' then new.departed_at := null; end if;
  new.updated_at := now();
  return new;
end $function$;
drop trigger if exists trg_myra_employee_defaults on public.employees;
create trigger trg_myra_employee_defaults before insert or update on public.employees for each row execute function private.myra_employee_defaults();

-- Historique : fiches employés et rôles journalisés comme les comptes
drop trigger if exists trg_myra_audit on public.employees;
create trigger trg_myra_audit after insert or update or delete on public.employees for each row execute function private.myra_audit();
drop trigger if exists trg_myra_audit on public.staff_roles;
create trigger trg_myra_audit after insert or update or delete on public.staff_roles for each row execute function private.myra_audit();

-- ---------- 4. Suivi des imports et créations en masse (aucun mot de passe enregistré) ----------
create table if not exists public.staff_import_batches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles(id) on delete set null,
  source text not null default 'import',
  file_name text,
  total integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.staff_import_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.staff_import_batches(id) on delete cascade,
  row_no integer not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','ok','error','skipped')),
  error text,
  employee_id uuid references public.employees(id) on delete set null,
  user_id uuid references auth.users(id) on delete set null,
  login text,
  attempts integer not null default 0,
  updated_at timestamptz not null default now(),
  unique (batch_id, row_no)
);
create index if not exists staff_import_batches_created_by_idx on public.staff_import_batches(created_by);
create index if not exists staff_import_rows_status_idx on public.staff_import_rows(batch_id, status);
create index if not exists staff_import_rows_employee_idx on public.staff_import_rows(employee_id);
create index if not exists staff_import_rows_user_idx on public.staff_import_rows(user_id);
alter table public.staff_import_batches enable row level security;
alter table public.staff_import_rows enable row level security;
drop policy if exists staff_import_batches_read on public.staff_import_batches;
create policy staff_import_batches_read on public.staff_import_batches for select to authenticated
  using ((select private.current_staff_role()) in ('owner','admin'));
drop policy if exists staff_import_rows_read on public.staff_import_rows;
create policy staff_import_rows_read on public.staff_import_rows for select to authenticated
  using ((select private.current_staff_role()) in ('owner','admin'));
revoke all on public.staff_import_batches, public.staff_import_rows from anon, authenticated;
grant select on public.staff_import_batches, public.staff_import_rows to authenticated;

-- ---------- 5. Fonctions appelées par l'application ----------
-- Annuaire : une ligne par fiche employé (avec son compte s'il en a un) + les comptes sans fiche.
create or replace function public.get_staff_directory() returns jsonb language plpgsql stable security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner','admin') then raise exception 'Réservé au super administrateur et aux administrateurs.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(x order by x.sort_active, x.full_name) from (
    select e.id as employee_id, p.id as user_id, coalesce(e.full_name, p.full_name) as full_name, e.first_name, e.last_name, e.matricule,
           coalesce(e.phone, p.phone) as phone, coalesce(e.email, p.email) as email, coalesce(u.email, p.email)::text as login_email, p.login,
           e.job_title, e.department, e.site_id, s.name as site_name, e.contract_type, e.work_status, e.hired_at, e.departed_at,
           coalesce(e.photo_url, p.avatar_url) as photo_url, e.photo_url as employee_photo, e.monthly_salary, e.notes,
           p.role, p.job_role, r.label as role_label, p.account_status, p.must_change_password, u.last_sign_in_at,
           coalesce(u.created_at, p.created_at) as account_created_at, u.banned_until,
           case when coalesce(e.work_status, 'active') = 'left' then 2 when p.id is null then 1 else 0 end as sort_active
      from public.employees e
      left join public.profiles p on p.id = e.profile_id
      left join auth.users u on u.id = p.id
      left join public.staff_roles r on r.code = p.job_role
      left join public.stock_locations s on s.id = e.site_id
    union all
    select null, p.id, p.full_name, null, null, null, p.phone, p.email, coalesce(u.email, p.email)::text, p.login,
           null, null, null, null, null, null, null, null, p.avatar_url, null, null, null,
           p.role, p.job_role, r.label, p.account_status, p.must_change_password, u.last_sign_in_at, coalesce(u.created_at, p.created_at), u.banned_until, 0
      from public.profiles p
      left join auth.users u on u.id = p.id
      left join public.staff_roles r on r.code = p.job_role
     where not exists (select 1 from public.employees e where e.profile_id = p.id)
  ) x), '[]'::jsonb);
end $function$;

-- Ancienne liste « Utilisateurs » : même résultat qu'avant + rôle métier et état
drop function if exists public.get_team_accounts();
create or replace function public.get_team_accounts()
 returns table(id uuid, full_name text, email text, phone text, role text, is_active boolean, created_at timestamptz, last_sign_in_at timestamptz, avatar_url text, job_role text, account_status text, login text)
 language plpgsql stable security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  return query select p.id, p.full_name, coalesce(u.email, p.email)::text, p.phone, p.role, p.is_active, coalesce(u.created_at, p.created_at), u.last_sign_in_at, p.avatar_url, p.job_role, p.account_status, p.login
    from public.profiles p left join auth.users u on u.id = p.id
   order by p.is_active, case p.role when 'owner' then 0 when 'admin' then 1 when 'manager' then 2 else 3 end, p.full_name;
end $function$;

-- Changer le rôle (métier ou d'accès) et l'état d'un compte. p_role accepte un code de staff_roles ou un ancien rôle.
create or replace function public.set_team_member(p_user uuid, p_role text, p_active boolean, p_name text default null) returns jsonb
 language plpgsql security definer set search_path to '' as $function$
declare v_me text := private.current_staff_role(); t public.profiles%rowtype; v_job text; v_base text;
begin
  if v_me not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  if p_user = auth.uid() then raise exception 'Vous ne pouvez pas modifier vos propres droits.'; end if;
  v_job := case p_role when 'sales' then 'cashier' when 'employee' then 'agent' else p_role end;
  select base_role into v_base from public.staff_roles where code = v_job;
  if v_base is null then raise exception 'Rôle inconnu.'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'Membre introuvable.'; end if;
  if v_me = 'admin' and (t.role in ('owner', 'admin') or v_base in ('owner', 'admin')) then
    raise exception 'Seul le propriétaire peut nommer ou modifier un administrateur.';
  end if;
  update public.profiles set job_role = v_job,
         account_status = case when p_active is null then account_status when p_active then 'active'
                               when account_status = 'disabled' then 'disabled' else 'suspended' end,
         full_name = coalesce(nullif(left(trim(p_name), 120), ''), full_name), updated_at = now()
   where id = p_user returning * into t;
  return jsonb_build_object('id', t.id, 'role', t.role, 'job_role', t.job_role, 'is_active', t.is_active, 'account_status', t.account_status, 'full_name', t.full_name);
end $function$;

-- Droits de la personne connectée : écrans de son rôle métier (repli sur son rôle d'accès)
create or replace function public.get_my_permissions() returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_role text := private.current_staff_role(); v_job text; r public.role_permissions%rowtype;
begin
  if v_role is null then return jsonb_build_object('role', null, 'all', false, 'pages', '[]'::jsonb); end if;
  select job_role into v_job from public.profiles where id = auth.uid();
  if v_role in ('owner', 'admin') then return jsonb_build_object('role', v_role, 'job_role', v_job, 'all', true, 'can_delete', true, 'see_costs', true, 'max_discount_pct', 100); end if;
  select * into r from public.role_permissions where role = v_job;
  if not found then select * into r from public.role_permissions where role = v_role; end if;
  return jsonb_build_object('role', v_role, 'job_role', v_job, 'all', false, 'pages', to_jsonb(coalesce(r.pages, array['profile','notifications'])),
    'can_delete', coalesce(r.can_delete, false), 'see_costs', coalesce(r.see_costs, false), 'max_discount_pct', coalesce(r.max_discount_pct, 0));
end $function$;

-- Remise maximale côté serveur : la règle existante lit role_permissions par rôle d'accès ; on la laisse telle quelle.

create or replace function public.set_role_permissions(p_role text, p_pages text[], p_can_delete boolean, p_see_costs boolean, p_max_discount numeric) returns void
 language plpgsql security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  if p_role in ('owner','admin') or not (p_role in ('manager','sales','stock_manager','accountant','employee','driver')
     or exists (select 1 from public.staff_roles where code = p_role)) then raise exception 'Rôle non modifiable.'; end if;
  if coalesce(p_max_discount, 0) < 0 or coalesce(p_max_discount, 0) > 100 then raise exception 'Remise maximale entre 0 et 100 %%.'; end if;
  insert into public.role_permissions (role, pages, can_delete, see_costs, max_discount_pct, updated_at, updated_by)
  values (p_role, coalesce(p_pages, '{}'), coalesce(p_can_delete, false), coalesce(p_see_costs, false), coalesce(p_max_discount, 0), now(), auth.uid())
  on conflict (role) do update set pages = excluded.pages, can_delete = excluded.can_delete, see_costs = excluded.see_costs,
    max_discount_pct = excluded.max_discount_pct, updated_at = now(), updated_by = auth.uid();
end $function$;

-- Créer / modifier un rôle métier (super administrateur seulement)
create or replace function public.save_staff_role(p_code text, p_label text, p_description text, p_base_role text) returns jsonb
 language plpgsql security definer set search_path to '' as $function$
declare v_code text := lower(trim(coalesce(p_code, ''))); r public.staff_roles%rowtype;
begin
  if private.current_staff_role() is distinct from 'owner' then raise exception 'Réservé au super administrateur.' using errcode = '42501'; end if;
  if length(trim(coalesce(p_label, ''))) < 2 then raise exception 'Le nom du rôle est obligatoire.'; end if;
  select * into r from public.staff_roles where code = v_code;
  if found then
    if r.is_system and r.base_role in ('owner','admin') and p_base_role is distinct from r.base_role then raise exception 'Le niveau d''accès de ce rôle ne peut pas changer.'; end if;
    if not r.is_system and p_base_role in ('owner','admin') then raise exception 'Un rôle personnalisé ne peut pas avoir les droits d''administration.'; end if;
    update public.staff_roles set label = left(trim(p_label), 60), description = nullif(left(trim(coalesce(p_description, '')), 300), ''),
           base_role = coalesce(p_base_role, base_role), updated_at = now(), updated_by = auth.uid()
     where code = v_code returning * into r;
    -- les comptes de ce rôle suivent son nouveau niveau d'accès
    update public.profiles set updated_at = now() where job_role = r.code and role <> r.base_role; -- le déclencheur recalcule role
  else
    if v_code = '' then v_code := 'r_' || substr(md5(random()::text || clock_timestamp()::text), 1, 8); end if;
    if v_code !~ '^[a-z][a-z0-9_]{1,39}$' then raise exception 'Code de rôle invalide (lettres minuscules, chiffres, _).'; end if;
    if p_base_role is null or p_base_role not in ('manager','sales','stock_manager','accountant','employee','driver') then raise exception 'Choisissez un niveau d''accès.'; end if;
    insert into public.staff_roles (code, label, description, base_role, is_system, sort_order, updated_by)
    values (v_code, left(trim(p_label), 60), nullif(left(trim(coalesce(p_description, '')), 300), ''), p_base_role, false, 50, auth.uid()) returning * into r;
    insert into public.role_permissions (role, pages, can_delete, see_costs, max_discount_pct, updated_by)
    select r.code, pages, can_delete, see_costs, max_discount_pct, auth.uid() from public.role_permissions where role = p_base_role
    on conflict (role) do nothing;
  end if;
  return to_jsonb(r);
end $function$;

create or replace function public.delete_staff_role(p_code text) returns void language plpgsql security definer set search_path to '' as $function$
begin
  if private.current_staff_role() is distinct from 'owner' then raise exception 'Réservé au super administrateur.' using errcode = '42501'; end if;
  if exists (select 1 from public.staff_roles where code = p_code and is_system) then raise exception 'Les rôles prévus d''origine ne peuvent pas être supprimés.'; end if;
  if exists (select 1 from public.profiles where job_role = p_code) then raise exception 'Ce rôle est encore attribué à des comptes : changez-leur de rôle d''abord.'; end if;
  delete from public.role_permissions where role = p_code;
  delete from public.staff_roles where code = p_code;
end $function$;

-- Lier une fiche employé à un compte existant (ou la détacher)
create or replace function public.link_employee_account(p_employee uuid, p_user uuid) returns void language plpgsql security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner','admin') then raise exception 'Réservé au super administrateur et aux administrateurs.' using errcode = '42501'; end if;
  if p_user is not null and exists (select 1 from public.employees where profile_id = p_user and id <> p_employee) then raise exception 'Ce compte est déjà lié à une autre fiche.'; end if;
  update public.employees set profile_id = p_user where id = p_employee;
  if not found then raise exception 'Fiche introuvable.'; end if;
end $function$;

-- Première connexion : la personne a choisi son propre mot de passe
create or replace function public.clear_must_change_password() returns void language sql security definer set search_path to '' as $function$
  update public.profiles set must_change_password = false, updated_at = now() where id = auth.uid() and must_change_password;
$function$;

-- Écrans, suppression, remise et coûts : réglages du rôle MÉTIER de la personne (repli sur son rôle d'accès).
create or replace function private.perm_role() returns text language sql stable security definer set search_path to '' as $function$
  -- personne inactive ou inconnue : aucun rôle (comme current_staff_role)
  select case when private.current_staff_role() is null then null else
    coalesce((select p.job_role from public.profiles p join public.role_permissions rp on rp.role = p.job_role where p.id = (select auth.uid())),
             private.current_staff_role()) end
$function$;
do $$ declare f text; v_def text; begin
  foreach f in array array['private.myra_guard_delete()','private.myra_guard_discount()','public.get_product_costing()','public.get_profit_report(integer)'] loop
    begin
      v_def := pg_get_functiondef(f::regprocedure);
    exception when others then continue; -- fonction absente (copie de test) : rien à faire
    end;
    if v_def like '%from public.role_permissions where role = v_role%' then
      execute replace(v_def, 'from public.role_permissions where role = v_role', 'from public.role_permissions where role = private.perm_role()');
    end if;
  end loop;
end $$;

-- Recherche de doublons (utilisée par le serveur pendant les créations ; pas accessible depuis le navigateur)
create or replace function public.staff_find_duplicates(p_matricule text, p_email text, p_phone text, p_exclude uuid default null)
 returns table(kind text, value text, full_name text) language sql stable security definer set search_path to '' as $function$
  select 'matricule', e.matricule, e.full_name from public.employees e
   where p_matricule is not null and upper(e.matricule) = upper(trim(p_matricule)) and e.id is distinct from p_exclude
  union all
  select 'email', coalesce(e.email, ''), e.full_name from public.employees e
   where p_email is not null and lower(e.email) = lower(trim(p_email)) and e.id is distinct from p_exclude
  union all
  select 'email', coalesce(u.email, '')::text, coalesce(p.full_name, u.email)::text from auth.users u left join public.profiles p on p.id = u.id
   where p_email is not null and lower(u.email) = lower(trim(p_email))
  union all
  select 'phone', e.phone, e.full_name from public.employees e
   where length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 8 and e.phone is not null
     and right(regexp_replace(e.phone, '\D', '', 'g'), 9) = right(regexp_replace(p_phone, '\D', '', 'g'), 9) and e.id is distinct from p_exclude
  limit 10
$function$;
revoke all on function public.staff_find_duplicates(text,text,text,uuid) from public, anon, authenticated;
grant execute on function public.staff_find_duplicates(text,text,text,uuid) to service_role;

-- Droits d'exécution : jamais pour les visiteurs
do $$ declare f text; begin
  foreach f in array array['public.get_staff_directory()','public.get_team_accounts()','public.set_team_member(uuid,text,boolean,text)',
    'public.get_my_permissions()','public.set_role_permissions(text,text[],boolean,boolean,numeric)','public.save_staff_role(text,text,text,text)',
    'public.delete_staff_role(text)','public.link_employee_account(uuid,uuid)','public.clear_must_change_password()'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['private.perm_role()','private.myra_profile_guard()','private.myra_employee_defaults()','private.myra_next_matricule()'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;
