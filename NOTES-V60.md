# LSM Business Manager — V60 : recettes à ingrédients et production (base V62)

Demande (11 décembre 2026) : étape 4 du plan, « production et recettes ». Choix de la propriétaire : « Frais au coût et
tout en stock. Deux modes » — au choix pour chaque ingrédient.

## Constat
- L'écran Recettes n'enregistrait pas d'ingrédients (`recipe_items` jamais rempli par l'application) ; or
  `complete_production` exige une recette avec ingrédients et assez de stock de chacun : aucun lot ne pouvait être terminé.
- La quantité produite se tapait à la main dans le formulaire Production, sans entrée en stock (lot 011226).

## Base (migration `myra_v62_production_deux_modes`, fichier `supabase/myra_v62_production.sql`)
- Essai à blanc dans une transaction annulée : lot de 10 prévu, 8 produits, persil « coût seulement » (stock inchangé,
  coût compté), sel suivi (0,4 kg retiré, mouvement enregistré), coût d'un pot 125 FCFA, saisie manuelle refusée.
- `raw_materials.cost_only` (faux par défaut = suivi du stock, comme avant).
- `complete_production` : ingrédients « coût seulement » sans contrôle ni retrait de stock, coût toujours compté ;
  droits vérifiés par `current_staff_role` (profil actif + double authentification si activée).
- Déclencheur `trg_myra_guard_produced_quantity` : la quantité produite ne change qu'avec « Terminer » ; champ vide =
  0 (nouveau lot) ou valeur inchangée. Lots existants non modifiés.

## Application
| Où | Changement |
|---|---|
| `js/ext/recettes.js` (nouveau) | Éditeur de recette : produit, version (suivante proposée), pots par fournée, ingrédients ligne par ligne (unité reprise de l'ingrédient), mode de chaque ingrédient et stock disponible, coût de la fournée, coût d'un pot et marge en direct. Fiche recette imprimable. Case « Ingrédient frais : compté au coût seulement » sur la fiche Matières premières. Libellé de la quantité produite : « se renseigne avec Terminer ». |
| `js/app.js` | `openForm` : éditeurs dédiés via `window.MyraForms` (devis, recettes). Choix de la recette dans un lot : « produit · v1 » au lieu du seul numéro de version. |
| `js/ext/devis.js` | S'inscrit dans `window.MyraForms`. |
| `index.html`, `sw.js` | Chargement de `recettes.js` ; cache v49. |

## Tests
- `tests/unit/recettes.unit.js` : 25/25 ; `tests/unit/devis.unit.js` : 26/26 (jsdom, vrais fichiers `core.js`, `devis.js`, `recettes.js`).
- Pas de test dans un vrai navigateur : téléchargement des navigateurs Playwright bloqué sur la machine de travail.
