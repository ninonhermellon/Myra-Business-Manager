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

## À savoir
- **Nouvelle photo produit** : elle s'affiche en original (environ 250 Ko) jusqu'à ce qu'une copie légère soit ajoutée dans
  `assets/photos/` et dans la liste de `js/public/photos.js`. Rien ne casse en attendant.
- **Application installée** : cache v46. La mise à jour se fait seule au prochain lancement avec Internet.

## Tests
- `node tests/e2e/v57.test.js` : 55/55. Couvre fichiers exclus, en-têtes, 404, photos et repli, accessibilité, +242,
  tablette, téléphone, livreur, droits des rôles, envoi d'image réduite.
- Les 23 suites existantes réussissent toutes, dont audit 79/79 après ajout des balises de la page 404.
