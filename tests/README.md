# Tests automatiques

## 1. Base de données (dans Supabase, sans rien modifier)

`supabase/tests/verification_lecture_seule.sql` : à coller dans **Supabase › SQL Editor** puis **Run**.
Chaque ligne doit afficher `ok = true` : tables présentes, règles d'accès actives partout, aucune
table ouverte aux visiteurs, fonctions sensibles protégées, index, cohérence des stocks, ventes et bons cadeaux.
À relancer après chaque migration.

## 2. Application (navigateur automatique, sur un ordinateur avec Node.js)

Les tests ouvrent l'application dans Chrome (Playwright) avec un **faux Supabase** : aucune donnée réelle
n'est lue ni modifiée.

```bash
npm install --no-save playwright@1.63.0
npx playwright install chromium
node tests/e2e/v29.test.js        # 22 parcours : tarifs, bon cadeau, crédit, inventaire, assistant…
node tests/e2e/v30.test.js        # 19 parcours : espace client, avis, parrainage, objectifs, lieu de vente, affichage
node tests/e2e/boutique.test.js   # 36 parcours : boutique (catalogue, panier, codes promo, commande, sécurité, écran équipe)
node tests/e2e/v37.test.js        # 15 parcours : avis détaillés (boutique, avis.html, relances, réponse, masquage)
node tests/e2e/v38.test.js        # 14 parcours : équipe et accès (activer, rôle, créer un compte, mot de passe)
node tests/e2e/v39.test.js        # 52 parcours : utilisateurs, droits, journal, caisse, résumé, livraisons, zones, coffrets, paniers, rentabilité, 2FA, boutique MoMo
node tests/e2e/v41.test.js        # 43 parcours : trésorerie, bénéfice réel, sauvegardes, caisse rapide, partage WhatsApp/SMS/e-mail, reçu en ligne, retours, planning, sons, MoMo automatique
node tests/e2e/v42.test.js        # 44 parcours : frais de livraison automatiques (zones A/B/C), retrait sur place, boutique, nouvelle commande, zones, suivi
node tests/e2e/v45.test.js        # 7 vérifications : reçu partagé en image JPEG
node tests/e2e/v46.test.js        # 18 vérifications : description et galerie de 2 à 5 photos par produit
node tests/e2e/v47.test.js        # 21 parcours : bouton « + » → panneau « Tout ajouter »
node tests/e2e/v48.test.js        # 85 parcours : comptabilité, rapprochement, hygiène, rappel de lot, pertes, messages auto, liens de paiement (pay.html, Airtel, carte), GPS livreur, tournée, équipements, paie, congés, planning, contrats, échéances, rapport
node tests/e2e/v49.test.js        # 17 vérifications : frais de livraison payés au livreur, hors total et hors caisse (documents, livreur, reçus, suivi)
node tests/e2e/v50.test.js        # 30 vérifications : travail sans Internet (vente, caisse rapide, encaissement), Wi-Fi sans Internet, envoi automatique sans doublon, écran de démarrage
node tests/e2e/v53.test.js        # 37 vérifications : nom du client tapé à la main (commande, vente, caisse rapide), fiche client créée dans la base, sans doublon (nom, téléphone, homonymes), hors connexion, 390 px
node tests/e2e/v54.test.js        # 64 vérifications : paiement en ligne SasPay simulé (boutique, carte, suivi, lien de paiement, page de retour, URL trafiquée, échec/expiré/annulé/à vérifier, écran équipe, réglages, état du webhook, CSP, aucun secret)
node tests/e2e/v57.test.js        # 64 vérifications : fichiers internes non publiés, /payer strict, page 404, photos allégées (repli sur l'original), accessibilité, liens +242, tablette, téléphone, barre du livreur, droits « Paramètres de l'entreprise » ; V57.1 : police d'icônes réduite du site public (chaque icône affichée contrôlée dans la police) et logo léger
node tests/e2e/v58.test.js        # 36 vérifications : bouton « Encaisser » sur la fiche d'une vente à crédit (vente et reste pré-remplis, paiement partiel puis solde, fiche et liste à jour), droits par rôle, téléphone
node tests/e2e/v63.test.js        # 58 vérifications : relance des ventes à crédit (date promise, retard, Relancer, Ventes à encaisser, tableau de bord), menu personnalisé (Mes écrans, écrans masqués, relu depuis la base), précommandes par fournée (créer, rattacher, réservation par l’équipe, places, production, Fournée prête, droits par rôle, boutique), nouveau format de produit, fiches boutique à compléter, téléphone
node tests/e2e/v64.test.js        # 80 vérifications : Produits et stocks en liste par défaut (colonnes, pastilles de statut, tri, menu « … », pagination), bascule liste / grille gardée par utilisateur, 320 → 1024 px
bash tests/personnel/run.sh          # V66 : 72 + 45 vérifications et 500 comptes sur une copie LOCALE de Supabase (Docker) : gestion du personnel
node tests/e2e/audit-v64.test.js  # 39 vérifications (audit) : bandeau de consentement (Google jamais chargé avant « Accepter », panier jamais caché), compteurs de visites sans cookie, champ piège et délai de 3 s, limite par connexion, événements Google sans donnée personnelle, mentions légales et CGU lues dans la base (« Non renseigné »), liens légaux du pied de page, photos allégées, écran « Visites du site »
node tests/e2e/v59.test.js        # devis à lignes : éditeur, remises, modification, impression, « Transformer en vente », droits, téléphone (pas encore exécuté)
node tests/unit/devis.unit.js .     # 26 vérifications (jsdom : npm install --no-save jsdom@24) : éditeur de devis
node tests/unit/recettes.unit.js .  # 25 vérifications (jsdom) : recettes à ingrédients, coût d'un pot, deux modes
node tests/e2e/marque.test.js     # 87 vérifications : accueil de la marque /marinade, boutique à une seule marinade, formats 500 g / 1 kg, SEO et données structurées, Search Console, balise Google (CSP), photos des recettes (site + gestion), page Confidentialité et refus de la mesure d'audience, 320 → 1440 px
node tests/e2e/v36.test.js        # 26 parcours : centre de notifications, menu avatar, profil, paramètres, suivi de commande, pages publiques
node tests/e2e/documents.test.js     # 28 vérifications : tous les documents imprimables au gabarit unique
node tests/e2e/audit.test.js         # 76 vérifications : en-têtes de sécurité (CSP par page, balise Google seulement sur les pages publiques), Open Graph / SEO, responsive 320 → 1440 px, menu latéral fixe au défilement
node tests/e2e/entetes.test.js       # 15 vérifications : en-têtes COEP / DNS-prefetch / X-XSS-Protection, page isolée, service worker, facture, photo Supabase sans CORP (témoin require-corp)
node tests/e2e/notifications.test.js  # 16 parcours : notifications push (activation, préférences, iPhone, Android, blocage)
node tests/e2e/screens.js . tests/e2e/output   # captures de tous les écrans, ordinateur + mobile
```

Chaque test affiche `OK` ou `ÉCHEC` puis un total (par exemple `19/19 vérifications réussies`).
Les captures sont enregistrées dans `tests/e2e/output/` (non versionné).
Limiter les écrans capturés : `PAGES=sales,lots,report node tests/e2e/screens.js . tests/e2e/output`.

La balise Google (Tag Manager / Analytics) n'est jamais contactée pendant les tests : `tests/e2e/screens.js` bloque ces
adresses, et `marque.test.js` la remplace par un faux script pour vérifier qu'elle n'est pas bloquée par la CSP.

V55 : la commande de la boutique se fait en étapes dans une fenêtre (Réception → Quartier → Coordonnées → Paiement →
Récapitulatif). Les tests passent par `tests/e2e/etapes.js` (`step`, `send`, `zone`, `zone1`, `pay`), qui avancent comme un
client : la boutique vérifie chaque étape et s'arrête sur la première incomplète, avec son message.

V56 : suivi GPS. `v56.test.js` applique les en-têtes de `vercel.json` (vraie CSP) et simule la position GPS avec Playwright.
Les tuiles OpenStreetMap ne sont jamais téléchargées pendant les tests : `screens.js` répond avec une tuile locale neutre
(`TILELOG` garde la liste des adresses demandées). Les fonctions `push_driver_position`, `get_live_map` et
`get_public_tracking` sont simulées avec les mêmes règles que `supabase/myra_v56_suivi_gps.sql` ; les droits réels sont
vérifiés sur la base par `supabase/tests/v56_suivi_gps_test.sql` (transaction annulée).

Le faux Supabase (`tests/e2e/screens.js`) refuse un tri sur une colonne inexistante, comme le vrai :
c'est ce qui a permis de reproduire le bug « Stock par lieu » de la V29.

## 3. Sauvegarde hors site

Voir `SAUVEGARDES.md` : chaîne export, chiffrement, déchiffrement et restauration testée sur une base PostgreSQL de
test ; `tools/backup-storage.js` et `tools/restore-storage.js` testés contre un faux service Storage.
