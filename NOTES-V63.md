# LSM Business Manager V63 : relances à crédit, menu personnalisé, précommandes par fournée, nouveaux formats (base myra_v64)

Demande (11 décembre 2026) : « De 1 jusqu'à 4 sans rien rater ». Construit par-dessus la V62 en ligne (devis à lignes,
recettes, une seule feuille de style, sécurité renforcée) et ses migrations V59 à V62, sans rien en retirer.

## Base de données (migration `myra_v64_relances_menu_fournees`, fichier `supabase/myra_v64_relances_menu_fournees.sql`)
Schéma analysé avant écriture (ventes, liens de paiement, messages automatiques, commandes, lots de production, droits par rôle).
Migration uniquement additive : aucune donnée supprimée ni modifiée, aucune politique existante changée, aucun secret touché.
Essai complet dans une transaction annulée avant application (`supabase/tests/v64_test.sql`, tous les points réussis).

### 1. Relance des ventes à crédit
- `sales.payment_due_date` (date promise). Une nouvelle vente reçoit une date par défaut : délai habituel du client
  (`customers.payment_terms_days`, déjà présent) sinon délai des réglages (7 jours). La date se change à la vente ou depuis la fiche.
  Les 17 ventes existantes restent sans date : aucune relance ne part sur l'historique.
- `get_credit_sales()` : ventes confirmées ou partiellement payées avec un reste, date promise, jours de retard, relances
  déjà faites, paiement en attente de vérification.
- `set_sale_due_date(vente, date)` : date entre le jour de la vente et un an au plus ; une relance préparée et pas encore
  envoyée est retirée.
- `prepare_unpaid_reminder(vente)` : message prêt avec un lien de paiement sécurisé du reste dû (le même lien est
  réutilisé tant qu'il est ouvert), noté dans l'historique. Refusé sans téléphone, si la vente est réglée, ou si un
  paiement du client attend une vérification.
- Chaque matin à 7 h 45 (tâche `myra-relances-credit`) : relances dues préparées dans « Messages automatiques »
  (délai entre deux relances et nombre maximum réglables) et notification à l'équipe.
- Un paiement partiel annule l'ancien lien (son montant n'est plus le bon) ; un paiement n'est jamais considéré comme reçu
  sur la seule relance : il passe par l'encaissement habituel ou par le lien de paiement vérifié auprès de l'opérateur.
- Réglages (`message_settings`) : `unpaid_default_days` (0 à 90), `unpaid_repeat_days` (2 à 60), `unpaid_max` (1 à 10) ;
  types `unpaid` et `preorder_ready` activés par défaut (les choix déjà faits sont gardés). Modèles de ces deux messages.
- Droits : direction, gérant, vente et comptable. Livreur et visiteurs refusés.

### 2. Menu personnalisé
- Table `user_ui_prefs` (une ligne par utilisateur) : chacun ne lit et n'écrit que la sienne (règles d'accès vérifiées :
  écriture pour un autre refusée, livreur 0 ligne, visiteurs refusés). Format contrôlé (5 écrans épinglés au plus).

### 3. Précommandes par fournée
- Tables `preorder_batches` et `preorder_batch_items` (lecture équipe, écriture uniquement par les fonctions) ;
  `customer_orders.preorder_batch_id`.
- `save_preorder_batch`, `set_preorder_batch_status`, `get_preorder_batches` : créer, modifier, fermer, rouvrir, annuler.
  Refus : fournée sans produit, date passée, places en dessous des réservations, produit réservé retiré, annulation
  d'une fournée qui a des réservations.
- `attach_order_to_preorder` (équipe) et `attach_public_preorder` (boutique, numéro de commande + téléphone, 8 derniers
  chiffres, avec ou sans +242, dans les 30 minutes) : places revérifiées par la base. S'il n'y a plus de place, la
  commande est gardée avec une note « à vérifier » et le client est prévenu que la date lui sera confirmée.
- `get_public_preorders()` (boutique) : fournées ouvertes et visibles, places restantes, sans aucune donnée client.
- `mark_preorder_batch_ready` : réservations confirmées passées « prête » et message de chaque client préparé
  (retrait : message « commande prête » habituel ; livraison : « précommande prête » avec le lien de suivi).
  Une seconde fois : refusé.
- Droits : la direction et la production créent et marquent prête ; la vente réserve ; la production voit les quantités
  mais pas les coordonnées des clients. Écran « preorders » ajouté aux droits du gérant, de la vente et de la production.

### Alertes de sécurité Supabase après application
Rien de nouveau à corriger. Les 12 nouvelles fonctions apparaissent, comme les 100 existantes, dans l'alerte
« fonction exécutable par un utilisateur connecté » : c'est voulu, chacune vérifie elle-même le rôle (`current_staff_role`).
Deux sont publiques pour la boutique (`get_public_preorders`, `attach_public_preorder`) et ne renvoient aucune donnée client.

## Application
| Où | Changement |
|---|---|
| `js/ext/relances.js` (nouveau) | Nouvelle vente à crédit : « Paiement promis le » (délai du client ou des réglages, 7 jours par défaut). Fiche de la vente : date promise, badge « En retard de N j », « À payer aujourd'hui » ou « Dans N j », boutons « Relancer » (aperçu, Copier, Envoyer sur WhatsApp) et « Date promise ». Crédit clients : section « Ventes à encaisser » avec Encaisser, Relancer et date. Tableau de bord : alerte des ventes dues. |
| `js/ext/menu-perso.js` (nouveau) | « Mes écrans » en haut du menu (5 au plus, ordre réglable), écrans masqués, « Replier toutes les rubriques », « Menu d'origine ». Rien n'est supprimé : un écran masqué reste ouvert au rôle et joignable par la recherche. Menu gardé dans la base et sur l'appareil (identique hors connexion, envoyé au retour du réseau). |
| `js/ext/fournees.js` (nouveau) | Écran « Précommandes » (Gestion commerciale) : fournées, Réservé / Places / Reste / En stock, réservations, « Nouvelle réservation », « Rattacher une commande », « Préparer la production » (lots planifiés), « Modifier », fermer ou rouvrir, annuler, « Fournée prête ». Fiche d'une commande : rattacher à une fournée. Tableau de bord : fournée du jour. |
| `js/ext/produits-plus.js` (nouveau) | Fiche produit : « Dupliquer (nouveau format) » (nom, conditionnement et prix saisis par vous, stock 0, pas en vente par défaut, photos d'origine reprises seulement si vous cochez la case, simples liens, aucune photo copiée ni remplacée). Boutique en ligne : « Fiches boutique à compléter » (photo, description, prix, conditionnement, composition, allergènes, conservation). |
| `js/ext/messages-auto.js` | Modèles « Relance paiement à crédit » et « Précommande prête », variable `{date}`, réglages des relances. |
| `js/public/boutique.js`, `css/boutique.css` | Bandeau « Prochaine fournée », choix « Réserver sur une fournée » (seulement si tout le panier tient dans la fournée), date de la fournée imposée, ligne « Précommande » au récapitulatif, résultat sur l'écran de fin. |
| `js/app.js` | Points d'extension `saleDetail` et `navRendered` ; `openOrderWorkflow` accepte un titre, une date, une liste de produits et un retour après création (réservation par l'équipe). Comportement inchangé sans ces options. |
| `css/app.css` | Styles des nouveaux blocs (relances, menu, fournées, fiches à compléter). |
| `index.html`, `sw.js` | Chargement des 4 modules ; cache v52. |

## Ce que vous devez fournir (rien n'a été inventé)
- Pour chaque nouveau format (poids, pot) : nom exact, conditionnement, prix de vente et photo. Aucun produit ni prix
  n'a été créé.
- Les fiches signalées « à compléter » dans Boutique en ligne : les informations viennent de vous.

## Tests
- Base : `supabase/tests/v64_test.sql` (transaction annulée) : tous les points réussis, puis vérifications en lecture
  seule après application.
- Navigateur : `tests/e2e/v63.test.js` : 55/55 (propriétaire, vendeur, production, comptable ; ordinateur, téléphone
  390 px ; boutique). Anciens tests relancés : voir `tests/README.md`.
