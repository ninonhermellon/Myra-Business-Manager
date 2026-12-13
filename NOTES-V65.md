# LSM Business Manager V65 : « Clients » en liste, avec photo et onglets par catégorie

Demande (13 décembre 2026) : la liste des clients s'affiche une ligne par client, avec photo, et peut être triée par
catégorie (sur le modèle de la capture fournie). Construit par-dessus la V64.

## Ce qui change
| Où | Changement |
|---|---|
| Base | `customers.photo_url` et `customers.category` (facultatifs, migration `supabase/myra_v65_clients_photo_categorie.sql`, déjà appliquée). Aucune donnée existante modifiée. |
| `js/app.js` | Écran « Clients » : une ligne par client. Colonnes : photo (ou initiales) avec nom et téléphone, catégorie, dernier achat, nombre d'achats, total acheté, reste à payer, statut en pastille, menu « … » (Voir la fiche, Écrire sur WhatsApp, Modifier, Supprimer). Tri sur chaque colonne, pagination habituelle. |
| `js/app.js` | Onglets automatiques avec leur nombre : Tous les clients, Nouveaux (fiche créée il y a 30 jours ou moins), Fidèles (3 achats ou plus, dernier il y a 60 jours ou moins), Réguliers (les autres clients actifs), À relancer (aucun achat depuis plus de 60 jours), Crédit en cours (reste à payer). Calculés à partir des ventes non annulées. |
| `js/app.js` | Catégorie choisie : champ « Catégorie » dans la fiche client (propositions Particulier, Restaurant, Hôtel, Revendeur, Entreprise, plus celles déjà utilisées ; on peut en écrire une nouvelle). Filtres « Catégorie » sous les onglets, combinables avec eux. La recherche trouve aussi la catégorie. |
| `js/app.js` | Photo : bouton « Choisir une photo » dans la fiche client (même envoi que les produits, bucket `myra-products`, image réduite). La photo et la catégorie apparaissent aussi dans la fiche client. `setupImageField` accepte maintenant n'importe quel champ photo. |
| `css/app.css` | Mise en page de la liste ; la place réelle de la liste décide des colonnes. Téléphone : photo, nom, téléphone, catégorie, montant dû, total, statut, « … », sans défilement horizontal ; sous 400 px le statut est écrit sous le nom. |
| `sw.js` | Cache `v54`. |

Les photos des employés sont traitées dans la future page « Gestion du personnel » (V66). Les produits avaient déjà leurs photos (V46).

## Tests
`node tests/e2e/v65.test.js` : 79 vérifications (colonnes, photo ou initiales, onglets et nombres, filtres de catégorie combinés,
tri, recherche, menu, fiche, formulaire photo et catégorie, création, pagination, 320 → 1440 px sans défilement horizontal, rôle vente).
V64 (80/80), V53 (37/37), V46 (18/18) et V58 (36/36) passent toujours.
