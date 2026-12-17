-- Copie locale (schéma seul, aucune donnée réelle) des tables et fonctions de production touchées par la V66.
-- Reproduit l'état V65 de production : à charger dans une base Supabase locale (supabase start) avant la migration.
create schema if not exists private;
create table if not exists public.app_push_log (id serial, kind text, title text, body text);
create or replace function private.myra_push(p_kind text, p_title text, p_body text, p_url text, p_tag text, p_actor uuid) returns void language sql security definer set search_path to '' as $$ insert into public.app_push_log(kind,title,body) values (p_kind,p_title,p_body) $$;
create or replace function private.myra_fcfa(n numeric) returns text language sql immutable as $$ select n::text || ' FCFA' $$;

create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text not null, email text, phone text,
  role text not null default 'employee' check (role = any (array['owner','admin','manager','sales','stock_manager','accountant','employee','driver'])),
  is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), avatar_url text);
create table public.audit_logs (id uuid default gen_random_uuid() primary key, user_id uuid references public.profiles(id) on delete set null, action text not null, table_name text not null, record_id uuid, details jsonb default '{}'::jsonb not null, created_at timestamptz default now() not null, user_name text, summary text);
create table public.stock_locations (id uuid default gen_random_uuid() primary key, name text not null, kind text default 'shop' not null, is_active boolean default true not null, notes text, created_at timestamptz default now() not null);
create table public.employees (id uuid default gen_random_uuid() primary key, full_name text not null, phone text, job_title text, monthly_salary numeric default 0 not null check (monthly_salary >= 0), hired_at date, is_active boolean default true not null, profile_id uuid references auth.users(id) on delete set null, notes text, created_at timestamptz default now() not null, cnss_number text, id_number text, momo_number text, address text, birth_date date, emergency_contact text);
create index employees_profile_id_fkey_idx on public.employees(profile_id);
create table public.role_permissions (role text primary key check (role = any (array['manager','sales','stock_manager','accountant','employee','driver'])), pages text[] default '{}' not null, can_delete boolean default false not null, see_costs boolean default false not null, max_discount_pct numeric default 0 not null check (max_discount_pct between 0 and 100), updated_at timestamptz default now() not null, updated_by uuid references public.profiles(id) on delete set null);
insert into public.role_permissions values
 ('manager','{dashboard,sales,customers,employees,products,profile}',true,true,30),
 ('sales','{dashboard,sales,commandes,customers,pos,profile}',false,false,10),
 ('employee','{dashboard,sales,products,profile}',false,false,5),
 ('driver','{deliveries,profile}',false,false,0),
 ('stock_manager','{products,inventory,profile}',false,true,0),
 ('accountant','{finances,report,profile}',false,true,0);
-- table de ventes minimale pour le contrôle de remise
create table public.sales (id uuid default gen_random_uuid() primary key, subtotal numeric, discount numeric, promotion_code text);

create or replace function private.current_staff_role() returns text language sql stable security definer set search_path to '' as $function$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.is_active = true
     and (coalesce((select auth.jwt()->>'aal'), 'aal1') = 'aal2' or not exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified')) limit 1
$function$;

create or replace function private.myra_audit() returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old); v_changes jsonb := '{}'; k text; v_label text; v_name text;
  v_skip text[] := array['updated_at','created_at','stock_quantity','current_balance','uses_count','last_success_at','failures'];
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if not (k = any(v_skip)) and v_new->k is distinct from v_old->k then
        v_changes := v_changes || jsonb_build_object(k, jsonb_build_object('avant', v_old->k, 'après', v_new->k));
      end if;
    end loop;
    if v_changes = '{}' then return null; end if;
  end if;
  v_label := coalesce(v_row->>'sale_number', v_row->>'order_number', v_row->>'expense_number', v_row->>'quote_number', v_row->>'reference', v_row->>'code', v_row->>'full_name', v_row->>'name',
                      case when v_row ? 'amount' then private.myra_fcfa((v_row->>'amount')::numeric) end, '');
  select coalesce(p.full_name, p.email) into v_name from public.profiles p where p.id = auth.uid();
  insert into public.audit_logs (user_id, user_name, action, table_name, record_id, summary, details)
  values (auth.uid(), coalesce(v_name, case when auth.uid() is null then 'Système / boutique en ligne' else 'Utilisateur' end),
          lower(tg_op), tg_table_name, nullif(v_row->>'id', '')::uuid, left(v_label, 160),
          case tg_op when 'UPDATE' then v_changes when 'DELETE' then v_old
            else (select jsonb_object_agg(e.key, e.value) from jsonb_each(v_new) e where e.key = any(array['total','amount','status','discount','sale_price','role','is_active','payment_method','direction'])) end);
  return null;
exception when others then
  raise warning 'Journal non enregistré : %', sqlerrm; return null;
end $function$;
create trigger trg_myra_audit after insert or update or delete on public.profiles for each row execute function private.myra_audit();
create trigger trg_myra_audit after insert or update or delete on public.role_permissions for each row execute function private.myra_audit();

create or replace function private.myra_new_auth_user() returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')));
begin
  insert into public.profiles (id, full_name, email, role, is_active)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Nouveau membre'), 120), new.email,
          case when (new.raw_app_meta_data->>'myra_role') in ('admin','manager','sales','stock_manager','accountant','employee','driver') then new.raw_app_meta_data->>'myra_role' else 'employee' end,
          coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false))
  on conflict (id) do nothing;
  return new;
exception when others then raise warning 'Fiche d''équipe non créée : %', sqlerrm; return new;
end $function$;
drop trigger if exists trg_myra_new_auth_user on auth.users;
create trigger trg_myra_new_auth_user after insert on auth.users for each row execute function private.myra_new_auth_user();

create or replace function private.myra_guard_discount() returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_role text; v_max numeric;
begin
  if auth.uid() is null or coalesce(new.discount, 0) <= 0 or new.promotion_code is not null or coalesce(new.subtotal, 0) <= 0 then return new; end if;
  v_role := private.current_staff_role();
  if v_role in ('owner', 'admin') then return new; end if;
  v_max := coalesce((select max_discount_pct from public.role_permissions where role = v_role), 0);
  if new.discount > round(new.subtotal * v_max / 100, 0) + 1 then
    raise exception 'Remise trop élevée : % %% maximum pour votre rôle.', v_max using errcode = '42501';
  end if;
  return new;
end $function$;
create trigger trg_guard_discount before insert or update on public.sales for each row execute function private.myra_guard_discount();
alter table public.sales enable row level security;
create policy sales_all on public.sales for all to authenticated using (private.current_staff_role() is not null) with check (private.current_staff_role() is not null);
grant all on public.sales to authenticated;

-- Fonctions V38/V39 (état de production avant V66)
create or replace function public.get_my_permissions() returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_role text := private.current_staff_role(); r public.role_permissions%rowtype;
begin
  if v_role is null then return jsonb_build_object('role', null, 'all', false, 'pages', '[]'::jsonb); end if;
  if v_role in ('owner', 'admin') then return jsonb_build_object('role', v_role, 'all', true, 'can_delete', true, 'see_costs', true, 'max_discount_pct', 100); end if;
  select * into r from public.role_permissions where role = v_role;
  return jsonb_build_object('role', v_role, 'all', false, 'pages', to_jsonb(coalesce(r.pages, array['profile','notifications'])),
    'can_delete', coalesce(r.can_delete, false), 'see_costs', coalesce(r.see_costs, false), 'max_discount_pct', coalesce(r.max_discount_pct, 0));
end $function$;
create or replace function public.get_team_accounts() returns table(id uuid, full_name text, email text, phone text, role text, is_active boolean, created_at timestamptz, last_sign_in_at timestamptz, avatar_url text) language plpgsql stable security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  return query select p.id, p.full_name, coalesce(u.email, p.email)::text, p.phone, p.role, p.is_active, coalesce(u.created_at, p.created_at), u.last_sign_in_at, p.avatar_url
    from public.profiles p left join auth.users u on u.id = p.id order by p.is_active, p.full_name;
end $function$;
create or replace function public.set_team_member(p_user uuid, p_role text, p_active boolean, p_name text default null) returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_me text := private.current_staff_role(); t public.profiles%rowtype;
begin
  if v_me not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  if p_user = auth.uid() then raise exception 'Vous ne pouvez pas modifier vos propres droits.'; end if;
  update public.profiles set role = p_role, is_active = coalesce(p_active, is_active) where id = p_user returning * into t;
  return jsonb_build_object('id', t.id, 'role', t.role, 'is_active', t.is_active);
end $function$;
create or replace function public.set_role_permissions(p_role text, p_pages text[], p_can_delete boolean, p_see_costs boolean, p_max_discount numeric) returns void language plpgsql security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  insert into public.role_permissions (role, pages, can_delete, see_costs, max_discount_pct) values (p_role, p_pages, p_can_delete, p_see_costs, p_max_discount)
  on conflict (role) do update set pages = excluded.pages, can_delete = excluded.can_delete, see_costs = excluded.see_costs, max_discount_pct = excluded.max_discount_pct;
end $function$;

-- Règles d'accès de production (copiées telles quelles)
alter table public.profiles enable row level security;
create policy owner_admin_manage_profiles on public.profiles for all using (private.current_staff_role() = any (array['owner','admin'])) with check (private.current_staff_role() = any (array['owner','admin']));
create policy profile_insert_self_as_employee on public.profiles for insert with check ((id = (select auth.uid())) and (role = 'employee') and (is_active = true));
create policy profile_select_self on public.profiles for select using (id = (select auth.uid()));
alter table public.employees enable row level security;
create policy employees_v29_delete on public.employees for delete using ((select private.current_staff_role()) = any ('{owner,admin,manager}'));
create policy employees_v29_insert on public.employees for insert with check ((select private.current_staff_role()) = any ('{owner,admin,manager}'));
create policy employees_v29_read on public.employees for select using ((select private.current_staff_role()) = any ('{owner,admin,manager,accountant}'));
create policy employees_v29_update on public.employees for update using ((select private.current_staff_role()) = any ('{owner,admin,manager}')) with check ((select private.current_staff_role()) = any ('{owner,admin,manager}'));
alter table public.role_permissions enable row level security;
create policy role_permissions_read on public.role_permissions for select using ((select private.current_staff_role()) is not null);
alter table public.audit_logs enable row level security;
create policy audit_logs_read on public.audit_logs for select using ((select private.current_staff_role()) = any (array['owner','admin']));
alter table public.stock_locations enable row level security;
create policy stock_locations_read on public.stock_locations for select using ((select private.current_staff_role()) is not null);

-- Droits colonne par colonne sur profiles, comme en production
revoke all on public.profiles from anon, authenticated;
grant select (id, full_name, email, phone, role, is_active, created_at, updated_at, avatar_url) on public.profiles to authenticated;
grant insert (id, full_name, email, phone, role, is_active, created_at, updated_at, avatar_url) on public.profiles to authenticated;
grant update (updated_at, full_name, phone, avatar_url) on public.profiles to authenticated;
grant all on public.employees, public.audit_logs, public.stock_locations to authenticated;
revoke insert, update, delete on public.audit_logs, public.role_permissions from authenticated;
grant select on public.role_permissions to authenticated;
insert into public.stock_locations (name, kind) values ('Cuisine centrale', 'kitchen'), ('Boutique Poto-Poto', 'shop');
