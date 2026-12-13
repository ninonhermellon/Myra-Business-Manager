-- LSM Business Manager — V52 : photos des recettes de la page d'accueil de la marque (/marinade)
-- Rejouable sans risque. Ne modifie aucune donnée existante et aucune règle d'accès (RLS) :
--   * une colonne en plus dans shop_settings (les réglages de la boutique, déjà protégés par leurs règles actuelles) ;
--   * une fonction de lecture publique qui ne renvoie QUE les adresses des 5 photos de recettes.

alter table public.shop_settings
  add column if not exists recipe_images jsonb not null default '{}'::jsonb;

do $$ begin
  alter table public.shop_settings
    add constraint shop_settings_recipe_images_object check (jsonb_typeof(recipe_images) = 'object');
exception when duplicate_object then null; end $$;

comment on column public.shop_settings.recipe_images is
  'V52 : photos des recettes de /marinade, par recette (poulet, poisson, viande, grillades, famille) → adresse publique de la photo.';

-- Lecture publique (visiteurs du site) : uniquement les 5 recettes connues et des adresses https.
create or replace function public.get_public_recipe_images()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from public.shop_settings s
  cross join lateral jsonb_each_text(coalesce(s.recipe_images, '{}'::jsonb)) as e(key, value)
  where s.id = true
    and e.key in ('poulet', 'poisson', 'viande', 'grillades', 'famille')
    and e.value ~ '^https://[^\s"<>]+$';
$$;

revoke all on function public.get_public_recipe_images() from public;
grant execute on function public.get_public_recipe_images() to anon, authenticated;
