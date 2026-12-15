-- Retour arrière V73 sécurité
begin;
drop policy if exists myra_avatar_own_read on storage.objects;
drop policy if exists myra_products_own_read on storage.objects;
create policy myra_avatar_public_read on storage.objects for select to public using (bucket_id = 'myra-avatars');
create policy myra_products_public_read on storage.objects for select to public using (bucket_id = 'myra-products');
CREATE OR REPLACE FUNCTION public.submit_review(p_token text, p_rating integer, p_comment text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Note invalide'; end if;
  update public.order_reviews set rating = p_rating, comment = nullif(left(trim(coalesce(p_comment, '')), 1000), ''), submitted_at = now()
  where token = p_token and submitted_at is null returning id into v_id;
  if v_id is null then raise exception 'Ce lien a déjà été utilisé ou n''existe pas'; end if;
  return true;
end $function$;
grant execute on function public.submit_review(text, integer, text) to anon, authenticated, service_role;
commit;
