# LSM Business Manager — V55 : nouveau design du site public et fenêtres de choix

Demande : « Mon site web partie Public (boutique etc) doit ressembler comme deux gouttes d'eau à ce modèle de site avec des
modals pop-up pour chaque étape de saisie, sélection d'un élément, à la place des alertes standard de JS ».

> **En production depuis le 8 décembre 2026**, après votre validation, sur https://lessaveursdemyra.vercel.app
> (déploiement `dpl_DgzfVJRoZotPMieFHJWPDdJQL1vN`, commit `7139edd`). Vérifié sur le site réel, avec le vrai catalogue et
> sans envoyer de commande :
> - fenêtres de catégorie et de format (500 g à 1 500 FCFA, 1 kg à 3 000 FCFA) ;
> - commande en 5 étapes ;
> - aucune erreur JavaScript, aucune violation CSP ;
> - service worker v44.
>
> **Correctif V55.1 (en aperçu, pas encore en production)** : sur un téléphone de 320 px, le bouton « Recevoir mon lien
> sur WhatsApp » de `avis.html` et `client.html` dépassait de la carte (+19 px et +26 px). Le défaut existait déjà en V54.
> Le texte du bouton passe maintenant à la ligne (`css/pages.css`).
>
> Rien n'a changé dans la base Supabase : aucune migration, aucune donnée modifiée ou supprimée, aucune règle d'accès (RLS)
> touchée, aucun secret modifié. Les prix, les frais de livraison et les paiements restent calculés par le serveur, comme avant.

## 1. Le site reprend la mise en page du modèle
| Partie du modèle | Sur votre boutique (`/boutique`) |
|---|---|
| En-tête clair : logo, recherche avec « All Categories », icônes, menu centré avec l'onglet actif surligné | Logo rond, recherche en pilule avec le bouton **« Toutes catégories »** (ouvre une fenêtre de choix), icônes rondes (suivi de commande, WhatsApp, espace client, panier), menu centré. |
| Héros clair : grand titre avec un mot en vert, bouton « Shop now », grande carte image beige | Fond clair, titre gras avec le mot en vert, bouton vert « Commander maintenant », bouton WhatsApp, grande carte beige avec la vraie photo du pot. |
| « Featured Categories » : 5 tuiles grises + « View All » | **« Une marinade, cinq usages »** : poulet, poisson, viande, grillades, repas de famille. Les textes sont ceux de votre page /marinade et les photos sont les photos de recettes de votre base. Un clic ouvre une fenêtre avec la recette. |
| Deux bannières (beige et vert clair) | Vos deux bannières existantes, aux couleurs du modèle. |
| « Featured Products » sur fond crème, cartes blanches centrées, bouton « Add to cart » vert clair pleine largeur | Mêmes cartes : nom et prix centrés, bouton vert clair « Ajouter au panier ». |
| Carte compte à rebours + carte image verte | Votre vrai code promo en cours (NOEL26), affiché seulement s'il se termine dans moins de 100 jours. |
| Offres, étapes, pied de page | Conservés, restylés (coins arrondis, fond clair). |

L'accueil de la marque (`/marinade`) passe aussi au héros clair (carte beige, boutons pilules). Toutes les pages publiques
(boutique, marinade, suivi, avis, espace client, paiement, reçu, document, confidentialité) utilisent la police du modèle
(DM Sans) pour les titres. Les couleurs restent celles de la marque : vert Myra, vert feuille, jaune.

## 2. Fenêtres de choix à la place des alertes du navigateur
Nouveau module `js/public/modal.js`. La fenêtre reprend le modèle : titre, sous-titre gris, bouton fermer carré, cartes
d'options (icône ou photo, titre, description, prix, pastille « Sélectionner » / « Sélectionné », bordure verte quand
choisie), pied « Annuler » / « Sélectionner et fermer », fond flouté. On la ferme avec Échap. Le clavier reste dans la fenêtre.

Où elle apparaît :
- **Choix du format** (500 g / 1 kg) : seulement quand plusieurs formats existent vraiment dans votre catalogue. Elle
  s'ouvre au clic sur « Ajouter au panier » et sur la fiche produit.
- **Choix de la catégorie** : bouton « Toutes catégories » de la recherche.
- **Recettes** : tuiles « cinq usages ».
- **Panier**, avec « Continuer mes achats » et « Commander ».
- **Commande en 5 étapes** (voir ci-dessous), puis confirmation.
- Tarifs de livraison et formulaire d'avis : même style de fenêtre.
- **Suivi de commande** : les 3 alertes du navigateur (« Localisation indisponible », « Position non envoyée »,
  « Autorisez la localisation ») sont remplacées par des fenêtres.

Contrôle : il ne reste **aucun** `alert()`, `confirm()` ni `prompt()` dans les pages publiques.

## 3. La commande se fait en étapes
Une étape par écran, avec une barre de progression cliquable et les boutons « Retour » et « Continuer » :
1. **Réception** : livraison ou retrait. Affichée seulement si le retrait est proposé.
2. **Quartier** : cartes par zone avec leurs frais, quartiers en pastilles, recherche, « Autre quartier ». Affichée
   seulement en livraison, quand des zones existent.
3. **Coordonnées** : nom, téléphone, WhatsApp, adresse, date souhaitée, remarques.
4. **Paiement** : cartes « À la livraison », MTN MoMo, Airtel Money, carte (selon vos réglages), avec les mêmes détails
   qu'avant (code marchand, référence, paiement en ligne SasPay, e-mail facultatif).
5. **Récapitulatif** : résumé avec un bouton « Modifier » par ligne, articles, code promo, abonnement, total, puis
   « Envoyer ma commande ».

Pour passer à l'étape suivante, celle en cours doit être complète. Les messages d'erreur sont les mêmes qu'avant ; une
erreur ramène à l'étape concernée. La touche Entrée fait passer à l'étape suivante, elle n'envoie pas la commande trop tôt.

**Rien ne change dans l'envoi de la commande** : mêmes fonctions serveur (`place_public_order`, `check_public_promo`,
`save_shop_cart`…), mêmes informations envoyées. Le navigateur n'envoie aucun prix ni aucun montant de paiement. Le parcours
SasPay est identique à la V54 : la commande est enregistrée d'abord, et seul le serveur confirme un paiement.

## 4. Ce qui n'a pas été fait (règles respectées)
- Aucun produit, prix, badge, label, certification ou avis inventé. Le badge « En ligne » n'apparaît que sur un moyen
  de paiement réellement activé chez SasPay.
- Le modèle montre une épicerie avec beaucoup de produits. La boutique garde vos vrais produits : quand il y en a peu,
  les cartes sont centrées au lieu d'une grille de 4 à moitié vide.
- Les photos sont les vôtres. Aucun emballage ni produit fictif n'a été ajouté.
- L'adresse du site et le projet Vercel ne changent pas.

## 5. Fichiers modifiés
- Nouveau : `js/public/modal.js` (fenêtres) et `tests/e2e/etapes.js` (aide aux tests).
- `css/site.css` : en-tête, police, fenêtres, cartes d'options.
- `css/boutique.css` : héros clair, tuiles, cartes produit, compte à rebours, étapes de commande, quartiers.
- `css/marque.css` : héros clair de /marinade.
- `boutique.html` : bouton « Toutes catégories », icône espace client, héros, section « cinq usages », lien « Recettes »
  dans le menu.
- `js/public/boutique.js` :
  - fenêtres format, catégorie et recette ;
  - panier ;
  - commande en étapes ;
  - photos des recettes.
- `js/public/suivi.js` : fenêtres à la place des alertes.
- `marinade.html`, `commande.html` et les autres pages publiques : police et module des fenêtres.
- `sw.js` : cache passé en v44, pour que les téléphones chargent la nouvelle version.

## 6. Tests
Les tests automatiques vérifient le parcours de commande, le paiement SasPay simulé, la sécurité (CSP, aucun secret) et
l'affichage de 320 à 1440 px. Ils sont adaptés aux étapes : ils avancent comme un vrai client.

| Suite | Résultat |
|---|---|
| boutique | 36/36 |
| V42 (zones, retrait) | 44/44 |
| V54 (SasPay) | 64/64 |
| V39 | 52/52 |
| V41 | 43/43 |
| marque (/marinade) | 87/87 |
| audit (sécurité, 320 → 1440 px) | 76/76 |
| en-têtes | 15/15 |
| V36 | 26/26 |
| V37 | 15/15 |
| V47 | 21/21 |
| V49 | 17/17 |
| V50 | 30/30 |
| V53 | 37/37 |
| documents | 28/28 |
| V48 | 84/85 |

L'échec de V48 (« Hygiène : relevés du jour ») concerne l'écran Hygiène de l'équipe, pas le site public. Il se produit
aussi sur la version d'avant la refonte : il dépend de l'heure du test (peu après minuit).

Captures vérifiées sur ordinateur (1440 px) et téléphone (iPhone 13) : accueil, fiche produit, choix du format, panier,
les 5 étapes, confirmation, /marinade, recette, suivi.
