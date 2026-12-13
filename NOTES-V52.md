# LSM Business Manager — V52 : données de la marinade, photos des recettes, confidentialité

Suite de la V51, selon les décisions de la propriétaire. Aucune donnée supprimée, aucun prix modifié, aucune règle
d'accès (RLS) changée.

## 1. Allergènes et composition (corrigés d'après l'étiquette du pot)
L'étiquette imprimée indique :
« Poivron, oignon, ail, gingembre, persil, céleri, sel, carotte, romarin, thym, ciboule, basilic, huile d'olive. »

Ni gluten ni moutarde : **le seul allergène est le céleri**.

| Marinade 500 g | Avant | Après |
|---|---|---|
| Allergènes | Gluten, Céleri, Moutarde | **Céleri** |
| Composition | Liste saisie à la main (sans gingembre, sel, carotte, romarin, thym ni basilic) | **Texte de l'étiquette** |
| Conservation | À conserver au frais | **À conserver au réfrigérateur (2°C – 8°C) après ouverture.** (étiquette) |

> Si la recette contient en réalité de la moutarde ou du gluten, c'est **l'étiquette** qu'il faut corriger. Rétablissez
> alors aussi les allergènes dans Catalogue › Produits. Les anciennes valeurs sont notées en tête de
> `supabase/myra_v52_donnees_marinade.sql`.

## 2. Livraison offerte dès 30 000 FCFA
Le seuil est réglé à 30 000 FCFA, comme annoncé dans le bandeau. Il est modifiable dans
**Relation client › Zones de livraison**.
- La boutique l'affiche.
- Les frais passent à 0 à partir de 30 000 FCFA d'achats : à l'écran, et aussi dans le calcul refait par le serveur.

## 3. Marinade Universelle 1 kg : activée et complétée
- Activée (prix inchangé : 3 000 FCFA, stock 12).
- Espace en trop retiré du nom.
- Complétée avec les informations de la même recette :
  - catégorie « Marinade Universelle » ;
  - description, composition, allergène (céleri) et conservation ;
  - durée de conservation de 30 jours, reprise du pot de 500 g. **À vérifier** pour le pot de 1 kg.
- Les clients choisissent maintenant entre **500 g et 1 kg**, sur l'accueil `/marinade` comme dans la fiche produit.

**À faire de votre côté** :
- **Photo** : la photo du produit 1 kg est celle du pot de 500 g (on y lit « Poids net 500 g »). Remplacez-la par une
  vraie photo du pot de 1 kg dès que possible (Catalogue › Produits › Marinade Universelle 1Kg).
- **Coût de revient et prix de gros** : ils ne sont pas renseignés pour le 1 kg. Je ne les ai pas inventés.
- **Code-barres** : il n'est pas renseigné non plus.

## 4. Photos des recettes (vraies photos de vos plats)
Aucune photo de plat n'existait, et aucune n'a été inventée. Vous publiez désormais vos propres photos :
- Où : **Relation client › Boutique en ligne › Photos des recettes**.
- 5 emplacements : poulet braisé, poisson grillé, viande marinée, grillades, recettes familiales.
- Chaque photo apparaît tout de suite en haut de sa recette sur `/marinade`, avec un texte alternatif.
- Sans photo, la recette garde son icône. **Remplacer** et **Retirer** sont disponibles sur chaque emplacement.
- Base de données (`supabase/myra_v52_recettes.sql`) :
  - une colonne `shop_settings.recipe_images` ;
  - une fonction de lecture publique `get_public_recipe_images()`. Elle ne renvoie que les 5 adresses de photos, et
    seulement en `https://`.

## 5. Confidentialité et mesure d'audience
- Nouvelle page `/confidentialite`. Elle explique, sans promesse inventée :
  - les informations d'une commande et à quoi elles servent ;
  - les paniers non terminés (relance) ;
  - les avis ;
  - ce qui est gardé sur le téléphone ;
  - la mesure d'audience Google, et les pages où elle n'est jamais utilisée ;
  - comment demander à consulter, corriger ou supprimer ses informations.
- **Refuser la mesure d'audience** : un bouton sur cette page. Le choix est gardé sur l'appareil.
  - `js/public/gtag.js` le transmet à Google **avant** le chargement de Tag Manager (mode consentement Google :
    `analytics_storage` et `ad_storage` refusés). Les outils Google ne déposent alors plus de cookie de mesure.
  - La balise Google reste juste après `<head>` : le petit fichier du site passe simplement avant Tag Manager.
- Lien « Confidentialité » en pied de page : accueil `/marinade`, boutique, suivi, espace client, avis.
- La page elle-même n'a pas la balise Google, et sa politique de sécurité est stricte.

## Au passage
Il restait des mentions « fait maison » hors des pages refaites en V51. Elles sont remplacées :
- en-tête et pied de page du suivi de commande, des avis et de l'espace client (`js/public/site.js`) ;
- texte de partage de la boutique (espace de gestion) ;
- bas du reçu en image.

## Mise en production (dans cet ordre)
1. `supabase/myra_v50_hors_ligne.sql` (V50, travail sans Internet).
2. `supabase/myra_v52_recettes.sql`.
3. `supabase/myra_v52_donnees_marinade.sql` (corrections de données ci-dessus).
4. Déploiement Vercel en production.

Étapes 1 à 3 appliquées en production le 4 décembre 2026. Vérifications faites :
- les 2 formats de la marinade sont visibles dans le catalogue public, aux prix inchangés ;
- le seuil de livraison offerte (30 000 FCFA) est publié, et aussi appliqué par le calcul du serveur à la commande ;
- `get_public_recipe_images()` renvoie `{}` tant qu'aucune photo n'est publiée ;
- les fonctions hors connexion sont réservées aux comptes connectés de l'équipe.

## Tests
- `node tests/e2e/marque.test.js` : **87 vérifications**. Ajouts de la V52 :
  - photos des recettes : affichage, adresses refusées, espace de gestion (ajouter, retirer, consigne sans migration) ;
  - page Confidentialité : sécurité, contenu, refus puis acceptation transmis à Google, 320 et 1440 px ;
  - liens en pied de page, plus de « fait maison » sur le suivi.
