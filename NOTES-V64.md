# LSM Business Manager V64 : « Produits et stocks » en liste, avec bascule liste / grille

Demande (13 décembre 2026) : les produits s'affichent désormais en ligne (une ligne par produit, sur le modèle de la
capture fournie), avec la possibilité de passer en grille et inversement. Construit par-dessus la V63 en ligne.
Aucune modification de la base de données.

## Ce qui change
| Où | Changement |
|---|---|
| `js/app.js` | Écran « Produits et stocks » : vue **Liste** par défaut. Colonnes : photo et nom, référence, prix (FCFA), stock et conditionnement, catégorie, statut, actions. Statut en pastille colorée : Disponible (vert), Stock bas (orange, stock inférieur ou égal à l'alerte), Rupture (rouge), Indisponible (gris). Toutes les colonnes se trient (le statut met ruptures et stocks bas ensemble). Menu « … » par ligne : Voir la fiche, Modifier, Supprimer (masqué pour les rôles sans droit de suppression, comme ailleurs). Un clic sur la ligne ouvre la fiche, comme avant. |
| `js/app.js` | Bouton « Liste / Grille » (libellés écrits) dans la barre de l'écran, aussi sur téléphone (il y était masqué). Le choix est gardé **par utilisateur** sur l'appareil (`myra_view_products:<id>`), l'ancien réglage commun de l'appareil n'est plus lu : tout le monde repart sur la liste. |
| `js/app.js` | Pagination habituelle (Précédent, numéros, Suivant, 10, 25, 50 ou 100 lignes), la même en liste et en grille. |
| `css/app.css` | Mise en page de la liste. La place réelle de la liste (menu latéral ouvert ou non) décide des colonnes : sous 860 px de large, la référence passe sous le nom et la catégorie est masquée ; sous 600 px, le stock passe aussi sous le nom. Téléphone : une ligne par produit (photo, nom, référence, stock, prix, statut, « … »), sans défilement horizontal ; sous 400 px, le statut est écrit sous le nom (« 3 en stock, Stock bas »). |
| `sw.js` | Cache `v53` pour que les téléphones prennent la nouvelle version. |

L'export CSV et le PDF de la liste ne changent pas.

## Tests
`node tests/e2e/v64.test.js` : 80 vérifications (liste par défaut, colonnes, pastilles, tri, menu d'actions, fiche,
modification, confirmation de suppression, recherche, grille, choix gardé après rechargement et propre à chaque utilisateur,
pagination sur 36 produits, 320, 360, 390, 430, 820 et 1024 px sans défilement horizontal, rôle vente).
Captures dans `tests/e2e/output/v64/`.
