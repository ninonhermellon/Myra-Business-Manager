-- =====================================================================================================
-- Myra V91 : migration « myra_v91_provenance »
-- Provenance des visiteurs de la boutique : un compteur par jour et par réseau (Facebook, Instagram, TikTok,
-- WhatsApp, Google, accès direct, autre), compté une fois par visite. Aucun identifiant, aucune adresse IP stockée.
-- Additive : les événements existants ne changent pas. get_site_stats renvoie en plus « sources ».
-- Retour arrière : supabase/myra_v91_rollback.sql (remet les deux fonctions de la V66).
-- =====================================================================================================

create or replace function public.track_site_event(p_event text, p_page text default 'autre') returns void
language plpgsql security definer set search_path = '' as $$
declare v_key text; v_page text;
begin
  if p_event is null or p_event not in ('page_vue', 'ajout_panier', 'debut_commande', 'commande_envoyee', 'clic_whatsapp', 'clic_appel', 'suivi_commande', 'arrivee') then return; end if;
  if p_event = 'arrivee' then
    v_page := case when p_page in ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'direct') then p_page else 'autre' end;
  else
    v_page := case when p_page in ('marinade', 'boutique', 'suivi') then p_page else 'autre' end;
  end if;
  if private.myra_is_public_call() then
    v_key := private.myra_client_key();
    if v_key is not null then
      if (select count(*) from private.rate_hits where bucket = 'mesure' and key_hash = v_key and at > now() - interval '1 hour') >= 200 then return; end if;
      insert into private.rate_hits (bucket, key_hash) values ('mesure', v_key);
    end if;
  end if;
  insert into public.site_stats as s (day, event, page, n) values ((now() at time zone 'Africa/Brazzaville')::date, p_event, v_page, 1)
  on conflict (day, event, page) do update set n = s.n + 1;
end $$;
revoke all on function public.track_site_event(text, text) from public;
grant execute on function public.track_site_event(text, text) to anon, authenticated;

create or replace function public.get_site_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := (now() at time zone 'Africa/Brazzaville')::date - greatest(1, least(coalesce(p_days, 30), 366)) + 1;
begin
  if coalesce(private.current_staff_role(), '') not in ('owner', 'admin', 'manager') then raise exception 'Réservé à la direction.'; end if;
  return jsonb_build_object(
    'from', v_from,
    'totals', (select coalesce(jsonb_object_agg(event, n), '{}'::jsonb) from (select event, sum(n)::int n from public.site_stats where day >= v_from group by event) t),
    'pages', (select coalesce(jsonb_object_agg(page, n), '{}'::jsonb) from (select page, sum(n)::int n from public.site_stats where day >= v_from and event = 'page_vue' group by page) t),
    'sources', (select coalesce(jsonb_object_agg(page, n), '{}'::jsonb) from (select page, sum(n)::int n from public.site_stats where day >= v_from and event = 'arrivee' group by page) t),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'event', event, 'n', n) order by day), '[]'::jsonb)
             from (select day, event, sum(n)::int n from public.site_stats where day >= v_from group by day, event) t),
    'web_orders', (select count(*) from public.customer_orders where source = 'web' and created_at >= v_from::timestamp at time zone 'Africa/Brazzaville'));
end $$;
revoke all on function public.get_site_stats(int) from public, anon;
grant execute on function public.get_site_stats(int) to authenticated;

notify pgrst, 'reload schema';
