-- V97 : règles du guide de sécurité, partie base de données.
-- À appliquer seulement avec l'accord d'Aliyah. Retour arrière : myra_v97_rollback.sql.
-- Ne modifie et ne supprime aucune donnée : seulement des droits, des règles d'accès et une fonction.

begin;

-- 1. Un compte qui vient de s'inscrire ne peut plus se créer lui même une fiche d'équipe active.
--    Les fiches sont créées inactives par le déclencheur myra_new_auth_user, puis activées par la propriétaire.
drop policy if exists profile_insert_self_as_employee on public.profiles;

-- 2. Photos : seuls les membres actifs de l'équipe peuvent envoyer, remplacer ou retirer des photos
--    (avant : tout compte connecté, même inactif, dans son propre dossier).
drop policy if exists myra_products_staff_insert on storage.objects;
create policy myra_products_staff_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'myra-products' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select private.current_staff_role()) is not null);
drop policy if exists myra_products_staff_update on storage.objects;
create policy myra_products_staff_update on storage.objects for update to authenticated
  using (bucket_id = 'myra-products' and (storage.foldername(name))[1] = (select auth.uid())::text
         and (select private.current_staff_role()) is not null);
drop policy if exists myra_products_staff_delete on storage.objects;
create policy myra_products_staff_delete on storage.objects for delete to authenticated
  using (bucket_id = 'myra-products' and (storage.foldername(name))[1] = (select auth.uid())::text
         and (select private.current_staff_role()) is not null);
drop policy if exists myra_avatar_user_upload on storage.objects;
create policy myra_avatar_user_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'myra-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select private.current_staff_role()) is not null);
drop policy if exists myra_avatar_user_update on storage.objects;
create policy myra_avatar_user_update on storage.objects for update to authenticated
  using (bucket_id = 'myra-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
         and (select private.current_staff_role()) is not null)
  with check (bucket_id = 'myra-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select private.current_staff_role()) is not null);

-- 3. Visiteurs (anon) : plus aucun droit de lecture directe sur les tables et vues.
--    Ils n'en avaient pas l'usage (la sécurité par lignes renvoyait déjà 0 ligne) ; la boutique, le suivi,
--    les avis, les reçus et les paiements passent par leurs fonctions dédiées, qui restent ouvertes.
do $$
declare r record;
begin
  for r in select table_name from information_schema.role_table_grants
            where grantee = 'anon' and table_schema = 'public' and privilege_type = 'SELECT' loop
    execute format('revoke select on public.%I from anon', r.table_name);
  end loop;
end $$;

-- 4. Codes promo : 20 essais par connexion toutes les 10 minutes, pour empêcher de deviner un code.
create or replace function public.check_public_promo(p_code text, p_subtotal numeric)
 returns jsonb
 language plpgsql
 volatile security definer
 set search_path to ''
as $function$
declare r record;
begin
  perform private.myra_rate_limit('promo', 20, interval '10 minutes', 'Essais de code promo', 'orders',
    'Trop d’essais de code promo. Réessayez dans quelques minutes.');
  select * into r from private.myra_promo_discount(p_code, p_subtotal);
  return jsonb_build_object('name', r.promo_name, 'discount', r.discount, 'code', upper(trim(p_code)));
end $function$;

commit;
