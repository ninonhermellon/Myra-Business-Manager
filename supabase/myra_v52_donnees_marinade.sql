-- LSM Business Manager — V52 : corrections de données demandées par la propriétaire (4 décembre 2026)
-- Aucune suppression. Les prix ne changent pas (500 g : 1 500 FCFA, 1 kg : 3 000 FCFA).
-- Référence : l'étiquette imprimée du pot (photo du produit dans le catalogue).
--   Ingrédients : « Poivron, oignon, ail, gingembre, persil, céleri, sel, carotte, romarin, thym, ciboule, basilic,
--   huile d'olive. »  →  seul allergène réglementaire présent : le céleri.
--   Conservation : « À conserver au réfrigérateur (2°C – 8°C) après ouverture. »
--
-- Valeurs avant correction (pour revenir en arrière si besoin) :
--   Marinade Universelle 500g (f399056f-7041-4409-911e-74918b9fa324)
--     allergens            = 'Gluten, Céleri, Moutarde'
--     ingredients          = E'Oignon rouge \nOignon échalotes \nPoivron vert \nPoivron jaune \nPoivron rouge \nCiboulette \nAil\nPersil \nCéleri \nHuile d''olive'
--     storage_instructions = 'À conserver au frais'
--   Marinade Universelle 1Kg (038c1927-210a-43df-b7bc-74f791975920)
--     name = 'Marinade Universelle 1Kg ' (espace final), is_active = false, category_id, description, ingredients,
--     allergens, storage_instructions, shelf_life_days = null
--   shop_settings.free_delivery_from = null (le bandeau annonçait déjà « Livraison gratuite à partir de 30.000 FCFA »)

begin;

-- 1. Marinade 500 g : composition, allergènes et conservation alignés sur l'étiquette
update public.products set
  ingredients = 'Poivron, oignon, ail, gingembre, persil, céleri, sel, carotte, romarin, thym, ciboule, basilic, huile d''olive.',
  allergens = 'Céleri',
  storage_instructions = 'À conserver au réfrigérateur (2°C – 8°C) après ouverture.',
  updated_at = now()
where id = 'f399056f-7041-4409-911e-74918b9fa324';

-- 2. Livraison offerte dès 30 000 FCFA d'achats (comme annoncé dans le bandeau de la boutique)
update public.shop_settings set free_delivery_from = 30000, updated_at = now() where id = true;

-- 3. Marinade 1 kg : activée et complétée avec les informations de la même recette (prix inchangé : 3 000 FCFA)
update public.products p set
  name = 'Marinade Universelle 1Kg',
  is_active = true,
  category_id = m.category_id,
  description = coalesce(p.description, m.description),
  ingredients = 'Poivron, oignon, ail, gingembre, persil, céleri, sel, carotte, romarin, thym, ciboule, basilic, huile d''olive.',
  allergens = 'Céleri',
  storage_instructions = 'À conserver au réfrigérateur (2°C – 8°C) après ouverture.',
  shelf_life_days = coalesce(p.shelf_life_days, m.shelf_life_days),
  updated_at = now()
from public.products m
where p.id = '038c1927-210a-43df-b7bc-74f791975920'
  and m.id = 'f399056f-7041-4409-911e-74918b9fa324';

commit;
