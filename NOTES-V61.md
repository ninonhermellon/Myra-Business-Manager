# LSM Business Manager — V61 : affichage stable et bouton « + » centré

Demande (11 décembre 2026) : « Il y a des sauts de textes et images, corrige. L'icône du 3e bouton + ne s'affiche
pas correctement dans le cercle. »

## Causes trouvées
- **Bouton « + » (3e bouton de la barre du bas, téléphone)** : il gardait la mise en colonne des autres onglets
  (icône calée en haut, marge intérieure, espace pour un libellé absent). Le « + » était donc décalé vers le haut.
- **Textes qui changent de taille** : DM Sans et Manrope venaient de Google Fonts ; sur réseau lent, le texte
  s'affichait d'abord dans la police du téléphone puis se recalait à l'arrivée de la police.
- **Tableau de bord qui saute** : les alertes du haut (objectif, lots, échéances, congés…) arrivaient une par une et
  poussaient tout le contenu vers le bas ; l'actualisation en arrière plan reconstruisait l'écran entier, même sans
  changement, en vidant puis remplissant ces alertes.
- **Retour en haut de page** : une vente faite sur un autre appareil rechargeait la liste ouverte et ramenait en haut.
- Image du bandeau : PNG de 290 Ko sans taille déclarée.

## Corrections
| Où | Changement |
|---|---|
| `css/mobile.css` | « + » centré (grille, sans marge intérieure). Place réservée pour les alertes du tableau de bord. |
| `css/fonts.css`, `assets/fonts/` | Polices hébergées avec l'application (licence OFL), préchargées ; police des icônes préchargée. |
| `index.html` | Plus d'appel à Google Fonts ; tailles déclarées sur les logos. |
| `js/app.js` | Écran de démarrage retiré après le chargement des polices (0,7 s au plus). Alertes préparées hors écran puis posées d'un coup, dans une place réservée ; anciennes alertes gardées pendant l'actualisation. Pas de nouvel affichage si les données n'ont pas changé. Position de lecture gardée (actualisation, mise à jour en direct). Bandeau : logo WebP 256 px avec taille. |
| `sw.js` | Cache v50 (polices, fonts.css, logo WebP). |

## Tests
- `tests/unit/v61.unit.js` : 14/14 (jsdom). `devis.unit.js` 26/26, `recettes.unit.js` 25/25.
- Pas de test dans un vrai navigateur : navigateur automatique indisponible sur la machine de travail.
