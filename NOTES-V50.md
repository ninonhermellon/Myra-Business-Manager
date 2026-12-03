# LSM Business Manager — V50 : travailler avec ou sans Internet

**Objectif** : pendant une coupure d'électricité ou d'Internet, l'équipe continue à vendre normalement.
Tout est gardé sur l'appareil, puis envoyé tout seul au retour de la connexion, **sans doublon**.

## Ce qui fonctionne désormais sans Internet
| Écran | Sans Internet | Au retour d'Internet |
|---|---|---|
| **Nouvelle vente** | Vente comptant ou à crédit, avec la mention « Hors connexion ». Le stock affiché diminue tout de suite. | La vente est créée, confirmée (stock déduit) et encaissée **à l'heure réelle de la vente**. |
| **Caisse rapide** | Panier, remise, monnaie à rendre, ticket Bluetooth et PDF. | Pareil. Le reçu WhatsApp en ligne devient disponible. |
| **Encaissement** | Sur une vente à crédit connue de l'appareil, ou sur une vente faite hors connexion. Le reste à payer tient compte des encaissements en attente. | Enregistré une seule fois. Il est limité au solde si la vente a été soldée entre-temps (vous êtes prévenu). |
| **Nouvelle commande** | Déjà possible. Elle reste maintenant gardée aussi si la connexion coupe en plein enregistrement. | Envoyée automatiquement. |
| **Fiche client** | Déjà possible. Un client créé hors connexion peut être choisi dans une vente. | Le client part en premier, puis ses ventes. |
| **Listes** (ventes, clients, produits, encaissements) | Dernière copie gardée sur l'appareil, plus les opérations en attente (« Hors ligne · à envoyer »). | Rafraîchies. |

Pour préparer le mode hors connexion, **il suffit d'ouvrir l'application une fois avec Internet**. Elle met alors à
jour sa copie locale toute seule : produits, clients, caisse, ventes à encaisser, zones de livraison et coordonnées de
la boutique. Ensuite, la copie est rafraîchie toutes les 8 minutes environ, tant qu'Internet est là.

## « Wi-Fi connecté, mais pas d'Internet » (cas des coupures de courant)
Avant la V50, le téléphone se croyait « en ligne » dès qu'un Wi-Fi était connecté, même sans Internet (box sans
réseau, forfait épuisé…). L'application attendait alors indéfiniment : écran bloqué, synchronisation impossible.

Désormais (`js/net.js`) :
- « En ligne » veut dire **le serveur répond vraiment**. Un contrôle discret le vérifie.
- **Aucun appel ne reste bloqué.** Au-delà de quelques secondes sans réponse, l'application passe en mode hors connexion
  et continue avec les données de l'appareil.
- L'application **s'ouvre immédiatement** avec la session gardée sur l'appareil, même sans Internet.
- Toutes les 15 secondes, elle vérifie si Internet est revenu. Dès que c'est le cas, l'envoi part **sans rien toucher**.
- La mémoire hors ligne (service worker, v41) sert l'application en moins de 4 secondes quand le réseau ne répond pas.

## Synchronisation
- **Automatique** : au retour d'Internet, au retour dans l'application, et toutes les 45 secondes s'il reste des
  opérations en attente.
- **Sans doublon** :
  - chaque vente reçoit son identifiant définitif sur l'appareil, dès sa saisie ;
  - chaque encaissement a une clé unique ;
  - si l'envoi est coupé en route, même après que le serveur a tout reçu, le renvoi est reconnu : pas de deuxième
    vente, pas de deuxième encaissement.
- **Ordre respecté** : un client créé hors connexion part avant ses ventes, et une vente avant ses encaissements.
- **Stock insuffisant à l'envoi** : la vente arrive sur le serveur, mais reste en brouillon. Elle apparaît « À vérifier »,
  avec le motif. Réassortissez le stock puis touchez **Réessayer**, ou ouvrez la vente pour la corriger.
  Son encaissement attend et n'est jamais perdu.
- **Écran « Synchronisation »** (menu, avec un compteur orange ; rouge s'il y a quelque chose à vérifier) :
  - chaque opération en attente, avec son montant et son état en clair ;
  - les boutons Réessayer, Ouvrir la vente et Retirer ;
  - l'historique des envois.
  - Toucher « En ligne / Hors connexion » en haut de l'écran ouvre aussi cette page.
- **Un seul message récapitulatif** (« 12 opérations envoyées au serveur. ») au lieu d'une notification par vente.

## Écran de démarrage (logo trop gros sur Android)
- Sur Android, l'écran de lancement de l'application installée utilise l'icône « adaptable ». Le logo y occupait 80 %
  de l'icône : il était donc affiché en très grand. Il est ramené à **52 %**, sans bord visible, sur le vert foncé du logo.
- La couleur de l'écran de lancement (`background_color` du manifeste) passe au même vert foncé `#021d0e`. Le logo
  s'affiche donc seul, au centre, à une taille normale.
- L'écran « Ouverture de votre espace… » prend le même fond et un logo de 96 à 104 px. Il n'y a plus de flash blanc entre
  les deux écrans.
- ⚠️ **Sur les téléphones où l'application est déjà installée**, Android met à jour l'icône sous 24 h environ (Chrome
  peut demander d'accepter la mise à jour). Pour l'avoir tout de suite :
  1. attendez que la page « Synchronisation » soit vide ;
  2. désinstallez l'application ;
  3. réinstallez-la depuis Chrome (menu ⋮ › Installer l'application).

## Ce qui reste réservé au mode connecté (vérifications serveur indispensables)
- Codes promo et bons cadeaux.
- Contrôle du plafond de crédit des clients pros : une vente à crédit reste possible hors connexion, mais le plafond n'est vérifié qu'avec Internet.
- Suppression d'une vente, confirmation manuelle d'un brouillon, conversion commande → vente.
- Réception d'achats, production, envoi de photos.
- Paiements MoMo / Airtel / carte automatiques (API).

## Mise en ligne
1. Base de données : `supabase/myra_v50_hors_ligne.sql` (rejouable sans risque, ne modifie aucune donnée existante).
   - `myra_sync_offline_sale` : vente hors connexion. Elle crée la vente, la confirme, l'encaisse et la date, puis reprend
     là où elle s'était arrêtée.
   - `myra_sync_offline_payment` : encaissement hors connexion, idempotent, limité au solde.
   - `pos_checkout` accepte `p_client_id` (identifiant choisi par l'appareil). Les anciens appels restent acceptés.
   - Un encaissement est daté de l'heure réelle de la vente (7 jours en arrière au plus), sauf si la caisse de ce jour
     est déjà clôturée.
2. Site : déploiement Vercel. La mémoire hors ligne passe en v41 ; les téléphones prennent la nouvelle version au
   prochain chargement.

## Tests
- `node tests/e2e/v50.test.js` (30 vérifications) couvre :
  - la préparation automatique de l'appareil ;
  - une vente, la caisse rapide et un encaissement hors connexion ;
  - le centre de synchronisation ;
  - le retour d'Internet, avec une réponse perdue puis renvoyée sans doublon ;
  - une coupure en pleine vente ;
  - le cas « Wi-Fi sans Internet » : ouverture, bascule, reconnexion automatique ;
  - l'écran de démarrage et l'icône Android.
- `supabase/tests/test_v50_local.sql` (27 vérifications sur une copie locale de la base) couvre :
  - la date de l'encaissement, l'idempotence et le stock insuffisant suivi de « Réessayer » ;
  - le crédit, l'acompte, le plafond au solde et le jour clôturé ;
  - la caisse rapide avec identifiant et l'ancien appel ;
  - les droits (livreur refusé, anonyme sans accès).
