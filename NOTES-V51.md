# LSM Business Manager — V51 : la marque « Les Saveurs de Myra » recentrée sur la Marinade Universelle

**Objectif** : le site public présente désormais une marque de **marinades naturelles**, et non plus une entreprise de
plats préparés. Le ton est premium, aux couleurs de la charte. Le site existant est conservé : aucune nouvelle
application, aucune donnée modifiée, aucune adresse déplacée.

- Slogan : « Le secret de nos marmites. »
- Promesse : « La marinade naturelle qui révèle le goût de vos plats. »
- Signature : « Une cuillère suffit. »
- « Made in Congo 🇨🇬 »
- Charte : vert profond `#0D4426`, jaune `#F9E207`, vert naturel `#71990E`, blanc.

## Les adresses
| Adresse | Rôle | Changement |
|---|---|---|
| `/marinade` | **Nouvelle page d'accueil de la marque** (celle à partager et à référencer) | Nouvelle page |
| `/boutique` (et `/commander`) | Boutique en ligne : catalogue, panier, commande, paiement | Refaite aux couleurs de la marque, mêmes fonctions |
| `/suivi` | Suivi de commande | Balise Google ajoutée (voir plus bas) |
| `/` | Espace de gestion (connexion de l'équipe, application installée) | **Inchangé**. Seul ajout : un lien « Vous êtes client ? Découvrir la Marinade Universelle » sous le formulaire de connexion |

L'application installée sur les téléphones de l'équipe démarre toujours sur `/` : rien ne change pour elle.

## Page d'accueil de la marque (`/marinade`)
1. **Accueil** : « Le secret de nos marmites. », le sous-titre demandé, les boutons « Découvrir la Marinade » et
   « Commander maintenant », la vraie photo du pot de 500 g.
2. **« Une cuillère suffit. »** : le texte demandé, la promesse, et la fiche du produit **lue en direct** dans la base
   (photos, prix, poids net, disponibilité, avis réels). On peut choisir la quantité et ajouter au panier sans quitter
   la page. Le panier est le même que celui de la boutique.
3. **« Pourquoi choisir la Marinade Universelle ? »** : 4 blocs (Made in Congo, 100 % naturelle, Pratique au
   quotidien, Le plaisir de cuisiner). Les textes reprennent uniquement ce que dit l'étiquette.
4. **« Nos recettes »** : poulet braisé, poisson grillé, viande marinée, grillades, recettes familiales.
   Un lien invite les clients à partager leur recette sur WhatsApp.
5. **Appel final** : « Donnez plus de goût à vos plats. » et le bouton « Acheter ma marinade ». Les services affichés
   (livraison, retrait, paiement à la livraison, MTN MoMo et Airtel Money) dépendent des **réglages réels** de la
   boutique.

Si la boutique est fermée, seule la commande WhatsApp est proposée. Si le catalogue ne répond pas, un message renvoie
vers la boutique : la page ne reste jamais vide.

## Boutique (`/boutique`)
- En-tête « Marinades naturelles · Made in Congo », grand accueil vert, boutons « Commander maintenant » et WhatsApp.
- **Adaptée à une seule marinade active** (la situation actuelle) : la fiche du produit s'affiche en grand, avec le
  poids net, la disponibilité, le prix et la commande WhatsApp.
- Les sections inutiles avec un seul produit sont masquées :
  - « Catégories » et les filtres (moins de 2 catégories) ;
  - « Les plus commandés » (moins de 3 produits).
- **Formats** : le jour où le pot de 1 kg est activé, les deux formats (500 g / 1 kg) se choisissent dans la fiche.
  Le poids est lu dans le nom du produit.
- L'image réglée dans **Paramètres › Boutique** s'affiche en bannière, en entier (non recadrée).
- Toutes les mentions « fait maison » et « plats préparés » ont disparu des pages publiques et des images de partage.
- Toutes les fonctions existantes sont conservées : panier, codes promo, coffrets, livraison par zone, retrait, Mobile
  Money, carte, avis, suivi.

## Référencement (SEO)
- Titres et descriptions orientés « marinade naturelle à Brazzaville ».
- Données structurées **sans aucune information inventée** :
  - Organisation : nom, logo, téléphone, Facebook, Instagram, TikTok ;
  - Site ;
  - Fil d'Ariane « Accueil › Boutique » ;
  - Produits lus en direct : prix en XAF, stock, marque, poids, photos. La note moyenne n'apparaît **que s'il existe
    de vrais avis**.
- Nouvelles images de partage (Facebook, WhatsApp) : `og-marinade.jpg`, et `og-boutique.jpg` refaite.
- Plan du site : `/marinade` (priorité 1.0) et `/boutique` (0.9), avec les vraies photos du pot. `robots.txt` le
  signale.
- Le tout est généré par `node tools/seo-build.js` (réglages : `tools/seo.config.json`). Ne pas modifier à la main les
  blocs `SEO:BEGIN … SEO:END` et `GOOGLE-TAG:BEGIN … GOOGLE-TAG:END` des pages.

## Google Search Console
- Le fichier `google42a926f6c1052d9b.html` est à la racine du site.
- La balise `google-site-verification` est sur toutes les pages, y compris `/`.

**Après la mise en production uniquement** (la vérification lit l'adresse officielle) :
1. Search Console › **Valider**.
2. **Sitemaps** › ajouter `https://lessaveursdemyra.vercel.app/sitemap.xml`.
3. **Inspection de l'URL** › `https://lessaveursdemyra.vercel.app/marinade` › **Demander l'indexation**.

## Balise Google (Google Tag Manager `GTM-TXHB8N74`)
- **Où** : juste après `<head>`, une seule fois, sur :
  - `/marinade` ;
  - `/boutique` (et `/commander`) ;
  - `/suivi`.
- **Où elle n'est volontairement pas** :
  - l'espace de gestion `/` (données internes de l'entreprise) ;
  - les pages à lien privé : espace client, avis, paiement, reçu, document.

  L'adresse de ces pages contient un **code d'accès personnel**. Avec la balise, Google recevrait ce code à chaque
  visite.
- **Sécurité** : les pages publiques refusent tout script écrit directement dans le HTML (CSP). Les 3 lignes
  `dataLayer` / `gtag` fournies par Google sont donc dans le fichier `js/public/gtag.js`, et le résultat est identique.
- La politique de sécurité (`vercel.json`) autorise Google Tag Manager et Google Analytics **seulement** sur ces pages.
  Les pages privées et l'espace de gestion gardent leur politique stricte.

**À savoir pour la suite :**
- Google Analytics 4 fonctionne tel quel.
- D'autres outils ajoutés dans Tag Manager (pixel Facebook, TikTok, Google Ads…) seront bloqués par la politique de
  sécurité tant qu'on ne les y ajoute pas. Il suffit de le demander : il faut leurs adresses.
- Les balises « HTML personnalisé » de Tag Manager ne fonctionneront pas. Elles exigent d'autoriser le code écrit
  dans la page, ce qui affaiblirait la protection de la boutique.
- Le suivi de commande garde le numéro de commande dans l'adresse (`/suivi?n=…`). Le téléphone n'y est jamais, et le
  numéro seul ne donne accès à rien. Pour qu'il n'apparaisse pas dans Analytics : GA4 › Admin › Flux de données ›
  **Masquer les données** › paramètres d'URL : `n`.
- **Recommandé** : ajouter une courte mention « Confidentialité et mesure d'audience » en pied de page avant de
  lancer des campagnes.

## Lisibilité, accessibilité, téléphones
- Aucun débordement horizontal et aucun texte de moins de 12 px, de 320 à 1440 px de large.
- Contrastes vérifiés :
  - jaune sur vert : 8,5 : 1 ;
  - le jaune n'est jamais utilisé pour du texte sur fond blanc ;
  - les petits textes verts utilisent un vert plus foncé (`#4F6E0A`).
- Un seul titre principal (H1) par page. Toutes les images ont un texte alternatif.
- Photos du pot en WebP et en JPEG, en deux tailles (moins de 160 Ko chacune).

## Ce qui n'a pas été touché
- **Base de données** : aucune migration, aucune donnée modifiée, aucune règle d'accès (RLS) changée. La V51 n'a
  besoin d'aucune modification de la base.
- **Produits et prix** : tout est lu en direct dans la base. Aucun faux produit, aucun prix modifié, aucun faux avis.
- **Aucune certification, aucun label, aucune garantie** n'ont été ajoutés.

## Points à décider (rien n'a été changé sans votre accord)
1. **Allergènes de la Marinade Universelle 500 g** : la fiche indique « Gluten, Céleri, Moutarde ». Or la composition
   enregistrée ne contient que le céleri parmi ces allergènes.
   - Soit la composition est incomplète (ingrédient avec gluten ou moutarde à ajouter).
   - Soit les allergènes sont à corriger.

   C'est affiché aux clients : à vérifier sur l'étiquette.
2. **Livraison gratuite dès 30 000 FCFA** : annoncée dans le bandeau, mais le réglage « Livraison offerte à partir
   dès » est vide. Les frais restent donc facturés. Renseigner le seuil dans **Relation client › Zones de
   livraison**, ou retirer l'annonce (**Boutique › Bandeau d'annonce**).
3. **Pot de 1 kg** : il est désactivé. Avant de l'activer, il manque :
   - une photo ;
   - une catégorie ;
   - la composition, les allergènes et la conservation ;
   - à retirer : l'espace en trop à la fin de son nom.
4. **Photos de plats** pour les recettes : la section fonctionne sans photo. De vraies photos de vos plats la
   rendraient plus appétissante (aucune photo inventée n'a été ajoutée).
5. **Code article (SKU)** : il n'est pas transmis par le catalogue public, donc absent des données structurées.
   Possible plus tard, avec votre accord, car il faudrait modifier la fonction du catalogue.

## Mise en ligne
1. **Avant tout déploiement en production de cette branche**, appliquer la migration V50
   `supabase/myra_v50_hors_ligne.sql`. Cette branche contient aussi le code V50 (travail sans Internet), qui en a
   besoin.
2. Déploiement Vercel (production) **uniquement après votre validation**.
3. Puis les 3 étapes Search Console ci-dessus.

## Tests
- `node tests/e2e/marque.test.js` : **69 vérifications**. Elles couvrent :
  - l'accueil de la marque (textes exacts, produit en direct, panier commun, commande, fiche complète) ;
  - la boutique avec une seule marinade ;
  - les deux formats, la boutique fermée et le catalogue indisponible ;
  - l'affichage de 320 à 1440 px (débordement, textes de moins de 12 px, aucun bouton coupé dans une fiche produit) ;
  - les données structurées, Search Console, le plan du site et robots.txt ;
  - la balise Google : une seule, juste après `<head>`, chargée malgré la CSP, absente des pages privées ;
  - la politique de sécurité page par page et l'espace de gestion inchangé.
- Pendant les tests, **aucune requête ne part vers Google**. Tag Manager est simulé ou bloqué
  (`tests/e2e/screens.js`).
