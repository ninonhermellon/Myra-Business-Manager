-- V73 : petits durcissements de sécurité, aucune donnée touchée
begin;
-- 1. Ancienne version du dépôt d'avis (3 paramètres), plus utilisée par le site : on la retire.
drop function if exists public.submit_review(text, integer, text);
-- 2. Photos de profil et photos produits : les adresses publiques restent lisibles (dossiers publics),
--    mais personne ne peut plus lister tous les fichiers. Chaque membre garde l'accès à ses propres fichiers
--    (nécessaire pour remplacer une photo).
drop policy if exists myra_avatar_public_read on storage.objects;
drop policy if exists myra_products_public_read on storage.objects;
create policy myra_avatar_own_read on storage.objects for select to authenticated
  using (bucket_id = 'myra-avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy myra_products_own_read on storage.objects for select to authenticated
  using (bucket_id = 'myra-products' and (storage.foldername(name))[1] = (select auth.uid())::text);
commit;
