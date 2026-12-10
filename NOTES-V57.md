# LSM Business Manager — V57 : corrections du rapport des testeurs

Demande : « Oui, corrige tous les points et déploie automatiquement sans mon accord je te fais confiance pour ça »
(rapport des 11 testeurs simulés : site public + application de gestion).

Aucune modification de la base de données, des règles d'accès (RLS), des fonctions serveur ou des secrets.
Aucune photo d'origine remplacée ni supprimée dans Supabase. Adresse du site inchangée.

## Points corrigés
| N° | Point du rapport | Correction |
|---|---|---|
| M1 | 12 fichiers internes téléchargeables (notes, archive .zip, scripts SQL, fonctions serveur, tests, outils) | `.vercelignore` : ces fichiers ne sont plus publiés. Seul `supabase/myra_v29_extensions.sql` reste en ligne, car l'écran « Activation » le lit. |
| M2 | Pages lourdes (photos 200 à 300 Ko, bannière 2 Mo, logo 318 Ko) | Copies WebP légères publiées avec le site (`assets/photos/`), 3,4 Mo → 0,6 Mo. Le site affiche la copie, et l'original si la copie manque ou ne se charge pas (`js/public/photos.js`). Google reçoit toujours les originaux. Logos en WebP (317 Ko → 15 Ko, 285 Ko → 13 Ko). Une grande image d'accueil ou de recette envoyée depuis la gestion est réduite à 1 600 px en WebP avant l'envoi (si le navigateur sait le faire, sinon envoi tel quel). |
| M3 | Tablette : tableau de bord qui déborde, « Nouvelle vente » coupé, montants tronqués | Entre 761 et 1 100 px, la recherche se réduit, les boutons restent visibles et les montants s'affichent en entier. |
| M4 | Livreur : barre du bas avec des écrans fermés et un « + » vide | La barre du bas suit les droits : le livreur voit « Livraisons » et « Menu ». « + » disparaît quand il n'y a rien à ajouter. |
| F1 | `/payer` moins protégé que `/pay.html` | Même politique de sécurité stricte (aucun script écrit dans la page), page non indexée. |
| F2 | « Paramètres de l'entreprise » s'ouvrait (vide) pour vendeur et gérant | Écran réservé au propriétaire et à l'administrateur, comme dans la base. La ligne est retirée de leur profil. |
| F3 | Accessibilité | Bouton WhatsApp plus foncé (contraste 5:1). Lien « Boutique » nommé pour les lecteurs d'écran. Titres du pied de page en ordre. Lien Confidentialité souligné. Bouton WhatsApp flottant dans un repère. Titre H1 sur la page de paiement. Écran de connexion : repère principal et petits textes plus contrastés. Contrôle axe : 0 anomalie sur 9 pages. |
| F4 | Page 404 anglaise de Vercel | `404.html` en français, sans script, non indexée, avec liens vers la boutique, l'accueil, le suivi, WhatsApp et le téléphone. |
| F5 | Téléphone : avatar coupé, planning sans indication, petits boutons | L'en-tête raccourcit le titre au lieu de pousser l'avatar. Planning : « Faites glisser… », colonne des noms fixe, boutons « + » de 40 px. Zoom de la carte en 40 px. Liens « Voir… » en 40 px. Traiteur : toucher la case du jour ouvre l'événement. |
| F6 | Lien d'appel sans +242 | Tous les liens d'appel au format international (`tel:+242…`). Le numéro affiché ne change pas. |

## V57.1 — affichage plus rapide en 3G (après la mesure sur le vrai site)
Mesure V57 en ligne (Android, 3G lente) : accueil 2,1 Mo → 1,2 Mo et page complète 28 s → 16 s, mais le premier grand
affichage (photo du pot) restait à 7,8 s. Cause : la photo partage la 3G avec les polices d'icônes complètes
(Font Awesome, 297 Ko pour 82 icônes utilisées) et le logo de 46 Ko affiché en 46 px.
| Correction | Détail |
|---|---|
| Police d'icônes réduite pour le site public | `vendor/fontawesome-6.5.2/css/public.min.css` + `webfonts/*-public.woff2` (297 Ko → 12 Ko), générés par `tools/fa-public.py` à partir des icônes écrites dans les 11 pages publiques et leurs scripts. L'application de gestion (`index.html`) garde la police complète. |
| Logo léger | `assets/icons/public-112.webp` (46 Ko → 4,5 Ko) dans l'en-tête et le pied de page publics. L'icône d'onglet reste en PNG. |
| Cache | `/vendor/` est servi « immutable » pendant un an : la feuille et les polices sont appelées avec leur empreinte (`public.min.css?v=…`, `*-public.woff2?v=…`), mise à jour par le script dans les 11 pages. Une version régénérée est donc rechargée par les visiteurs déjà venus. |
| Garde-fou | `v57.test.js` lit la table des caractères des polices réduites et vérifie chaque icône visible (11 pages, fiche produit, panier, commande) ainsi que les empreintes. **Après l'ajout d'une icône sur une page publique : `python3 tools/fa-public.py`** (sinon le test échoue et l'icône serait vide). |

## À savoir
- **Nouvelle photo produit** : elle s'affiche en original (environ 250 Ko) jusqu'à ce qu'une copie légère soit ajoutée dans
  `assets/photos/` et dans la liste de `js/public/photos.js`. Rien ne casse en attendant.
- **Application installée** : cache v46. La mise à jour se fait seule au prochain lancement avec Internet.

## Tests
- `node tests/e2e/v57.test.js` : 64/64. Couvre fichiers exclus, en-têtes, 404, photos et repli, accessibilité, +242,
  tablette, téléphone, livreur, droits des rôles, envoi d'image réduite et, depuis V57.1, les polices d'icônes réduites
  (chaque icône visible présente dans la police, empreintes `?v=`, seules les polices réduites téléchargées).
- Les 23 autres suites réussissent toutes, dont audit 79/79 après ajout des balises de la page 404.
  Total : 24 suites, 877/877 vérifications.

## Mise en ligne (10 décembre 2026)
- Aperçu Vercel `dpl_7GHkhHQpedjKUTGUBkd2USQHVHE8` vérifié, puis production `dpl_A3gFZ46KY7fgETXUBDTNK85KSZWp`
  (commit `dc58f0b`), servie sur https://lessaveursdemyra.vercel.app.
- Contrôles sur le vrai site : les fichiers internes (notes, archive .zip, scripts SQL, fonctions serveur, tests, outils,
  LICENSE, README) renvoient la page 404 française ; `supabase/myra_v29_extensions.sql` reste servi (200) ;
  `/payer` et `/pay.html` : `script-src 'self'`, `X-Frame-Options: DENY`, `noindex, nofollow` ; copies WebP servies ;
  service worker en v46.
- V57.1 : aperçu `dpl_DTPtCEzsFEWVCRdKDrhB14zXcmPX` vérifié (feuille et polices réduites servies, 404 française),
  puis production `dpl_FQ9B5RrSn5KNktFX2snZ4KR5v6gZ` (commit `ec4d8f0`). Sur le vrai site : les 8 pages publiques
  appellent `public.min.css?v=5d031042c5` ; l'application (`index.html`) garde `all.min.css` ; polices réduites
  8,5 + 2,4 + 1,3 Ko ; `NOTES-V57.md`, `tools/` et `tests/` renvoient 404.

## Mesures sur le vrai site (mêmes testeurs, Android 360 px, 3G lente, processeur ralenti ×4)
| Mesure | Avant V57 | V57 | V57.1 |
|---|---|---|---|
| Accueil `/marinade` : données téléchargées | 2 101 Ko | 1 197 Ko | 854 Ko |
| Accueil : page complète | 28 s | 16 s | 11,7 s |
| Accueil : image principale affichée (LCP) | 7,9 s | 7,8 s | 4,8 s (3 essais : 4,8 / 4,8 / 4,9 s) |
| Produits visibles après « Commander maintenant » | 8,5 s | 8,2 s | 5,5 s |
| Fichiers internes téléchargeables | 12 | 0 | 0 |
| Contrôle axe (8 pages publiques et connexion) | anomalies | 0 | 0 |

Le reste ne change pas : 25 tables fermées sans compte, aucune injection sur 10 pages, SasPay refusé sans compte (403),
aucun débordement à 360 px ni à 200 % de texte. Le poids de la boutique sur ordinateur passe de 526 Ko (photos Supabase
non comptées par le navigateur) à 483 Ko photos comprises.
