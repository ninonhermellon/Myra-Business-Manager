-- Retour arrière V67 (gestion du personnel) : remet la base dans l'état d'avant myra_v67_personnel.sql.
-- Définitions d'origine relevées en production le 20/12/2026.
-- ATTENTION : supprime les colonnes ajoutées (matricule, site, contrat, identifiant…) et les tables d'import.
-- Les comptes déjà créés restent (auth.users, profiles, employees) ; un compte suspendu par l'app reste suspendu
-- tant qu'on ne le réactive pas dans Authentication > Users.
begin;

-- 1. Fonctions remplacées : définitions d'origine
create or replace function private.myra_new_auth_user()
 returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_name text := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), initcap(replace(split_part(coalesce(new.email, ''), '@', 1), '.', ' ')));
begin
  insert into public.profiles (id, full_name, email, role, is_active)
  values (new.id, left(coalesce(nullif(v_name, ''), 'Nouveau membre'), 120), new.email,
          case when (new.raw_app_meta_data->>'myra_role') in ('admin','manager','sales','stock_manager','accountant','employee','driver') then new.raw_app_meta_data->>'myra_role' else 'employee' end,
          coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false))
  on conflict (id) do nothing;
  if not coalesce((new.raw_app_meta_data->>'myra_active')::boolean, false) then
    perform private.myra_push('team', 'Nouveau compte à activer', coalesce(v_name, '') || ', ' || coalesce(new.email, '') || E'\nUtilisateurs', './#/users', 'team-' || new.id, null);
  end if;
  return new;
exception when others then
  raise warning 'Fiche d''équipe non créée : %', sqlerrm; return new;
end $function$;

drop function if exists public.get_team_accounts();
create function public.get_team_accounts()
 returns table(id uuid, full_name text, email text, phone text, role text, is_active boolean, created_at timestamp with time zone, last_sign_in_at timestamp with time zone, avatar_url text)
 language plpgsql stable security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  return query select p.id, p.full_name, coalesce(u.email, p.email)::text, p.phone, p.role, p.is_active, coalesce(u.created_at, p.created_at), u.last_sign_in_at, p.avatar_url
    from public.profiles p left join auth.users u on u.id = p.id
   order by p.is_active, case p.role when 'owner' then 0 when 'admin' then 1 when 'manager' then 2 else 3 end, p.full_name;
end $function$;

create or replace function public.set_team_member(p_user uuid, p_role text, p_active boolean, p_name text default null::text)
 returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_me text := private.current_staff_role(); t public.profiles%rowtype;
begin
  if v_me not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  if p_user = auth.uid() then raise exception 'Vous ne pouvez pas modifier vos propres droits.'; end if;
  if p_role not in ('owner','admin','manager','sales','stock_manager','accountant','employee','driver') then raise exception 'Rôle inconnu.'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'Membre introuvable.'; end if;
  if v_me = 'admin' and (t.role = 'owner' or p_role in ('owner', 'admin')) then raise exception 'Seul le propriétaire peut nommer un administrateur ou modifier le propriétaire.'; end if;
  if t.role = 'owner' and (p_role <> 'owner' or not p_active)
     and (select count(*) from public.profiles where role = 'owner' and is_active and id <> p_user) = 0 then
    raise exception 'Il doit rester au moins un propriétaire actif.';
  end if;
  update public.profiles set role = p_role, is_active = coalesce(p_active, is_active),
         full_name = coalesce(nullif(left(trim(p_name), 120), ''), full_name), updated_at = now()
   where id = p_user returning * into t;
  return jsonb_build_object('id', t.id, 'role', t.role, 'is_active', t.is_active, 'full_name', t.full_name);
end $function$;

create or replace function public.get_my_permissions()
 returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_role text := private.current_staff_role(); r public.role_permissions%rowtype;
begin
  if v_role is null then return jsonb_build_object('role', null, 'all', false, 'pages', '[]'::jsonb); end if;
  if v_role in ('owner', 'admin') then return jsonb_build_object('role', v_role, 'all', true, 'can_delete', true, 'see_costs', true, 'max_discount_pct', 100); end if;
  select * into r from public.role_permissions where role = v_role;
  return jsonb_build_object('role', v_role, 'all', false, 'pages', to_jsonb(coalesce(r.pages, array['profile','notifications'])),
    'can_delete', coalesce(r.can_delete, false), 'see_costs', coalesce(r.see_costs, false), 'max_discount_pct', coalesce(r.max_discount_pct, 0));
end $function$;

create or replace function public.set_role_permissions(p_role text, p_pages text[], p_can_delete boolean, p_see_costs boolean, p_max_discount numeric)
 returns void language plpgsql security definer set search_path to '' as $function$
begin
  if private.current_staff_role() not in ('owner', 'admin') then raise exception 'Réservé au propriétaire et aux administrateurs.'; end if;
  if p_role not in ('manager','sales','stock_manager','accountant','employee','driver') then raise exception 'Rôle non modifiable.'; end if;
  if coalesce(p_max_discount, 0) < 0 or coalesce(p_max_discount, 0) > 100 then raise exception 'Remise maximale entre 0 et 100 %%.'; end if;
  insert into public.role_permissions (role, pages, can_delete, see_costs, max_discount_pct, updated_at, updated_by)
  values (p_role, coalesce(p_pages, '{}'), coalesce(p_can_delete, false), coalesce(p_see_costs, false), coalesce(p_max_discount, 0), now(), auth.uid())
  on conflict (role) do update set pages = excluded.pages, can_delete = excluded.can_delete, see_costs = excluded.see_costs,
    max_discount_pct = excluded.max_discount_pct, updated_at = now(), updated_by = auth.uid();
end $function$;

-- 2. Suppression, remise et coûts : retour au rôle d'accès (inverse du remplacement de texte de la V67)
do $$ declare f text; v_def text; begin
  foreach f in array array['private.myra_guard_delete()','private.myra_guard_discount()','public.get_product_costing()','public.get_profit_report(integer)'] loop
    begin v_def := pg_get_functiondef(f::regprocedure); exception when others then continue; end;
    if v_def like '%where role = private.perm_role()%' then
      execute replace(v_def, 'from public.role_permissions where role = private.perm_role()', 'from public.role_permissions where role = v_role');
    end if;
  end loop;
end $$;

do $$ declare f text; begin
  foreach f in array array['public.get_team_accounts()','public.set_team_member(uuid,text,boolean,text)','public.get_my_permissions()','public.set_role_permissions(text,text[],boolean,boolean,numeric)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- 3. Fonctions ajoutées par la V67
drop function if exists public.get_staff_directory();
drop function if exists public.save_staff_role(text,text,text,text);
drop function if exists public.delete_staff_role(text);
drop function if exists public.link_employee_account(uuid,uuid);
drop function if exists public.clear_must_change_password();
drop function if exists public.staff_find_duplicates(text,text,text,uuid);

-- 4. Déclencheurs et fonctions privées ajoutés
drop trigger if exists trg_myra_profile_guard on public.profiles;
drop trigger if exists trg_myra_employee_defaults on public.employees;
drop trigger if exists trg_myra_audit on public.employees;
drop trigger if exists trg_myra_audit on public.staff_roles;
drop function if exists private.myra_profile_guard();
drop function if exists private.myra_employee_defaults();
drop function if exists private.perm_role();

-- 5. Tables de suivi des imports
drop table if exists public.staff_import_rows;
drop table if exists public.staff_import_batches;

-- 6. Colonnes ajoutées (fiches employés puis comptes)
drop index if exists public.employees_matricule_key, public.employees_profile_key, public.employees_email_key,
  public.employees_phone_idx, public.employees_site_idx, public.employees_created_by_idx, public.employees_name_idx;
alter table public.employees
  drop column if exists first_name, drop column if exists last_name, drop column if exists email, drop column if exists matricule,
  drop column if exists department, drop column if exists site_id, drop column if exists contract_type, drop column if exists work_status,
  drop column if exists departed_at, drop column if exists photo_url, drop column if exists updated_at, drop column if exists created_by;
drop function if exists private.myra_next_matricule();
drop sequence if exists public.employee_matricule_seq;

drop index if exists public.profiles_login_key, public.profiles_job_role_idx;
alter table public.profiles
  drop column if exists job_role, drop column if exists account_status, drop column if exists login,
  drop column if exists must_change_password, drop column if exists status_changed_at, drop column if exists status_reason;

-- 7. Droits par rôle : retour aux six rôles d'origine
delete from public.role_permissions where role not in ('manager','sales','stock_manager','accountant','employee','driver');
alter table public.role_permissions drop constraint if exists role_permissions_role_check;
alter table public.role_permissions add constraint role_permissions_role_check
  check (role = any (array['manager'::text, 'sales'::text, 'stock_manager'::text, 'accountant'::text, 'employee'::text, 'driver'::text]));

-- 8. Rôles métiers
drop table if exists public.staff_roles;

commit;
notify pgrst, 'reload schema';
