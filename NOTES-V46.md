# LSM Business Manager — V46 : description et 2 à 5 photos par produit

## À faire une fois dans Supabase
Supabase › SQL Editor : collez et exécutez `supabase/myra_v46_produits_photos.sql` (ré-exécutable sans risque).
Tant que ce script n'est pas exécuté, l'application continue de fonctionner, mais seule la photo principale est enregistrée (un message l'indique).

## Dans l'application (Produits & stocks › Ajouter / Modifier)
- **Description obligatoire**, affichée dans la boutique.
- **Photos du produit** : ajoutez jusqu'à **5 photos**, plusieurs d'un coup depuis le téléphone ou l'ordinateur.
  La 1re est la **photo principale** (boutique, catalogue, reçus). ★ = mettre en principale, ← = avancer, ✕ = retirer.
  Un rappel s'affiche tant que le produit a moins de 2 photos.
- Les photos existantes sont conservées : elles deviennent la 1re photo de la galerie.
- Fiche produit : description et miniatures des photos.

## Boutique en ligne
- Fiche produit avec **galerie** : glisser au doigt, flèches sur ordinateur, miniatures, compteur « 2 / 4 ».

## Catalogue Facebook / Instagram (facultatif)
`supabase/functions/myra-catalog/index.ts` ajoute les photos supplémentaires (`additional_image_link`).
À redéployer dans Supabase › Edge Functions › myra-catalog.

Tests : `node tests/e2e/v46.test.js` (18 vérifications) ; total 380 vérifications réussies.
