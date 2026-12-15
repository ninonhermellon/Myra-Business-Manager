-- V70 : lettre d'information des Saveurs de Myra (inscription depuis le pied de page du site public).
-- Une seule table, lisible par l'équipe de direction ; le site public n'y écrit que par la fonction subscribe_newsletter,
-- qui vérifie l'adresse, limite les envois répétés (anti abus V65) et ne révèle jamais si l'adresse était déjà inscrite.

create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null check (char_length(email) between 6 and 254),
  source text check (source is null or char_length(source) <= 40),
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);
create unique index if not exists newsletter_subscribers_email_key on public.newsletter_subscribers (lower(email));
comment on table public.newsletter_subscribers is 'Inscrits à la lettre d''information (pied de page du site public). Désinscription : unsubscribed_at, ou suppression de la ligne.';

alter table public.newsletter_subscribers enable row level security;
drop policy if exists newsletter_staff_read on public.newsletter_subscribers;
create policy newsletter_staff_read on public.newsletter_subscribers for select to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin', 'manager'));
drop policy if exists newsletter_staff_update on public.newsletter_subscribers;
create policy newsletter_staff_update on public.newsletter_subscribers for update to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin', 'manager'))
  with check ((select private.current_staff_role()) in ('owner', 'admin', 'manager'));
drop policy if exists newsletter_staff_delete on public.newsletter_subscribers;
create policy newsletter_staff_delete on public.newsletter_subscribers for delete to authenticated
  using ((select private.current_staff_role()) in ('owner', 'admin'));
revoke all on public.newsletter_subscribers from public, anon, authenticated;
grant select, delete on public.newsletter_subscribers to authenticated;
grant update (unsubscribed_at) on public.newsletter_subscribers to authenticated;

create or replace function public.subscribe_newsletter(p_email text, p_source text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if char_length(v_email) not between 6 and 254
     or v_email !~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then
    return jsonb_build_object('error', 'Adresse e-mail invalide. Vérifiez votre saisie.');
  end if;
  perform private.myra_rate_limit('lettre', 5, interval '1 hour', 'Inscriptions à la lettre d''information', 'orders',
    'Plusieurs inscriptions viennent d''être envoyées depuis votre connexion. Réessayez un peu plus tard.');
  insert into public.newsletter_subscribers (email, source)
  values (v_email, nullif(left(regexp_replace(lower(coalesce(p_source, '')), '[^a-z0-9_]', '', 'g'), 40), ''))
  on conflict (lower(email)) do update set unsubscribed_at = null;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.subscribe_newsletter(text, text) from public;
grant execute on function public.subscribe_newsletter(text, text) to anon, authenticated;
