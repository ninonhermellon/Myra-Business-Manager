# LSM Business Manager — V54 : paiement en ligne SasPay (MTN MoMo, Airtel Money, carte bancaire ou prépayée)

Demande : « Ajoute les moyens de paiement : espèces à la livraison, MTN MoMo, Airtel Money et par carte prépayée, en
utilisant SasPay. »

> **En production depuis le 7 décembre 2026** (avec la V53), sur https://lessaveursdemyra.vercel.app (déploiement
> `dpl_9EALXMDBjFgdr19pKDSqvR2DkaXa`, commit `ace9b41`). Le paiement en ligne reste **désactivé** tant que SasPay n'a pas
> ouvert MTN Congo et Airtel Congo (demande envoyée au support SasPay).
>
> **État au moment de la livraison : rien n'a encore été payé pour de vrai par SasPay.** Tout est en place et testé avec un
> SasPay simulé. Sur votre compte SasPay (clé « live »), **l'encaissement MTN Congo et Airtel Congo est encore fermé**. La
> carte est annoncée ouverte par l'API, mais la page de paiement a déjà répondu « paiement par carte désactivé ». Le paiement
> en ligne reste donc **désactivé** dans l'application tant que vous ne l'activez pas vous-même (voir « Mise en service »).

## Les 4 moyens de paiement de la boutique
| Moyen | Comment le client paie | Quand la commande passe « payée » |
|---|---|---|
| **À la livraison** (existait déjà) | Espèces ou Mobile Money au livreur (ou au retrait). | Quand le livreur encaisse, comme avant. |
| **MTN MoMo** | « Payer maintenant en ligne » : page sécurisée SasPay, il valide avec son code MTN MoMo. Le code marchand 245950 reste proposé en second choix. | Automatiquement, **après vérification par le serveur auprès de SasPay**. |
| **Airtel Money** | Pareil, avec son code Airtel Money. Le code marchand Airtel reste proposé. | Pareil. |
| **Carte bancaire ou prépayée** | Visa ou Mastercard (cartes prépayées comprises) sur la page SasPay. | Pareil. Le débit peut se faire en dollars : le serveur vérifie que la somme correspond bien au montant en FCFA. |

Le paiement en ligne est proposé à trois endroits :
- la **boutique** ;
- la page **Suivre ma commande** : « Payer maintenant en ligne », pour une commande non payée de moins de 7 jours ;
- les **liens de paiement** (pay.html), par exemple pour un acompte.

Le montant payé est **seulement celui des produits**. La livraison se règle toujours au livreur (règle V49).

### Ce que voit le client
1. Il choisit son moyen de paiement, puis clique « Envoyer ma commande ». L'e-mail est facultatif : il sert au reçu SasPay.
2. La commande est **enregistrée d'abord** (« non payée »). Il est ensuite dirigé vers la page de paiement SasPay.
3. Au retour, la page **paiement.html** affiche le n° de commande, le montant, le moyen, le statut et la référence SasPay :
   - **Paiement confirmé** : seulement quand le serveur l'a vérifié auprès de SasPay ;
   - **En attente** : la page se met à jour toute seule toutes les 5 secondes, avec un bouton « Reprendre le paiement » ;
   - **Non abouti / annulé / expiré** : boutons pour réessayer par MTN MoMo, Airtel Money ou carte. Il peut aussi payer à
     la livraison : la commande reste enregistrée ;
   - **Vérification en cours** : quand le montant ou la devise reçus ne correspondent pas. Vous contrôlez vous-même.

Si SasPay est indisponible, la commande est quand même enregistrée. Le client voit : « vous pouvez payer à la livraison, ou
réessayer depuis Suivre ma commande ».

## Écran « Paiements en ligne » (menu SUIVI FINANCIER)
- **Réglages** :
  - interrupteur « Proposer le paiement en ligne » ;
  - case par moyen (MTN MoMo, Airtel Money, carte), avec la disponibilité réelle chez SasPay (« Ouvert chez SasPay » ou
    « Pas encore ouvert ») ;
  - état des notifications SasPay (webhook).
- **Tableau** : pour chaque paiement, n° de commande (ou objet du lien), client, montant (et net après frais), moyen, date,
  statut, référence de transaction et identifiant SasPay.
- **Filtres** : Tous, Reçus, En attente, À vérifier, Non aboutis.
- **Vérifier** : redemande l'état à SasPay pour un paiement en attente ou échoué.
- **Tester la connexion** : type de clé (réelle ou test), réseaux du Congo ouverts ou fermés, carte, webhook. Aucune clé
  secrète n'est jamais affichée.
- **Fiche d'une commande** : nouvelle section « Paiements en ligne (SasPay) » avec chaque essai et son statut.
- **Écran Boutique** : une ligne indique l'état SasPay, avec un bouton « Régler ».

Accès : propriétaire et administrateurs. Pour le gérant ou le comptable, cochez « Paiements en ligne » dans
**Droits par rôle**. La base n'autorise la lecture des paiements qu'à ces quatre rôles.

## Sécurité
- La clé `SASPAY_API_KEY` reste dans Supabase (fonction serveur `myra-saspay`). Elle n'est **jamais** envoyée au navigateur.
  Un test vérifie qu'aucun fichier public ne la contient.
- Le navigateur **n'envoie aucun montant**. Le serveur lit le total de la commande ou du lien dans la base.
- Un retour depuis SasPay, même avec « ?status=success » dans l'adresse, **ne confirme rien**. Seule la vérification serveur
  auprès de SasPay compte : statut de la session, puis montant, devise et n° de transaction.
- La validation se fait par une fonction en base réservée au serveur (`saspay_apply`). Elle verrouille le paiement pendant
  l'écriture. Un même paiement vérifié deux fois n'est appliqué qu'une fois (opération idempotente). Une même transaction
  SasPay ne peut servir qu'une fois.
- Une commande déjà payée ne peut pas l'être une seconde fois. Un second paiement reçu, ou un montant / une devise
  anormal, passe en « À vérifier » : vous recevez une notification, rien n'est validé automatiquement.
- Le paiement d'une commande ne peut être lancé qu'avec son n° **et** le téléphone du client, comme le suivi de commande.
  Pas plus de 5 tentatives en 10 minutes.
- Les journaux ne contiennent ni clé, ni numéro de carte, ni téléphone complet.
- Si les notifications SasPay ne sont pas configurées, une vérification automatique tourne toutes les 3 minutes. Le client
  qui revient sur la page de retour déclenche aussi une vérification.

## Base de données (migration `supabase/myra_v54_saspay.sql`, déjà appliquée)
Rien n'a été supprimé ni réinitialisé. La migration ajoute :
- les colonnes `shop_settings.saspay_enabled` (désactivé par défaut) et `saspay_methods` ;
- la table `saspay_payments`, avec ses règles d'accès : lecture équipe (propriétaire, administrateur, gérant, comptable),
  aucune écriture depuis l'application, aucun accès visiteur ;
- la fonction `saspay_apply` (serveur uniquement) ;
- dans `place_public_order` : la référence « SASPAY » enregistre une commande « non payée, en attente du paiement en ligne ».
  Le **total renvoyé à la boutique** suit maintenant la règle V49 (produits seulement), comme le total déjà enregistré en
  base : la boutique affichait parfois la livraison deux fois dans son message de confirmation ;
- dans `get_public_catalog`, `get_payment_link`, `get_public_payment_options` et `get_public_order_payment` : les moyens en
  ligne actifs et l'état du dernier paiement en ligne ;
- la vérification automatique `myra-saspay-verification`, toutes les 3 minutes.

Contrôle : `supabase/tests/verification_lecture_seule.sql` (8 lignes « V54 », toutes `ok = true` sur la base réelle).

## Mise en service (à faire par vous)
1. **Chez SasPay** : demander l'ouverture de l'encaissement (payin) pour **MTN Congo (mtn_cg)** et **Airtel Congo
   (airtel_cg)**, et l'activation du **paiement par carte** sur votre compte.
2. **Notifications (recommandé)** : dans votre tableau de bord SasPay, créez un webhook vers
   `https://fvpvfmlmszcoyhjlgago.supabase.co/functions/v1/myra-saspay?hook=1` (événements de paiement). **Fait le 7 décembre
   2026** : webhook actif (LIVE). Copiez son secret de signature dans Supabase › Edge Functions › Secrets sous le nom
   `SASPAY_WEBHOOK_SECRET`. Ne le transmettez à personne, pas même dans une conversation. Si vous ne l'avez plus, faites
   « rotation du secret » chez SasPay : il s'affiche à nouveau une fois. Ensuite, envoyez l'événement de test depuis
   SasPay ; « Tester la connexion » doit afficher « webhook.test → 200 ».
   Sans webhook, tout fonctionne quand même, avec une confirmation sous 3 minutes au plus.

   *Correctif du 7 décembre 2026* : la création du webhook échouait (« Cet endpoint webhook ne répond pas correctement »).
   Au moment de la création, SasPay teste l'adresse (`webhook.ping`) alors que le secret n'existe pas encore, et la fonction
   répondait 503. Désormais :
   - sans secret, elle accuse réception (200) ;
   - avec le secret, toute notification sans signature valide, ou de plus de 5 minutes, est refusée (401).

   Dans les deux cas, une notification ne valide jamais rien par elle-même. Elle déclenche seulement une nouvelle
   vérification auprès de l'API SasPay. La fonction répond aussi 200 à une simple ouverture dans le navigateur (GET).
   Le webhook est reconnu même si l'adresse a été saisie sans `?hook=1`.
   « Tester la connexion » indique aussi si le webhook existe chez SasPay, les événements auxquels il est abonné (il faut
   au moins transaction.success, transaction.failed et transaction.cancelled) et le résultat des dernières notifications.
   *État vérifié le 7 décembre 2026* : secret `SASPAY_WEBHOOK_SECRET` en place, webhook actif et abonné à tous les
   événements de paiement. MTN Congo et Airtel Congo : encaissement toujours fermé chez SasPay (aucun tarif publié pour
   ces deux réseaux sur votre compte) ; l'ouverture se fait uniquement par SasPay.
3. Dans l'application : **Paiements en ligne** › « Tester la connexion ». Les réseaux doivent être « encaissement ouvert ».
4. Cochez les moyens ouverts, activez « Proposer le paiement en ligne », puis **Enregistrer**.
5. Faites **un vrai paiement de test d'un petit montant** et vérifiez qu'il apparaît « Reçu » avec sa référence.

Recommandation : l'ancienne fonction serveur `dynamic-task` reçoit le montant depuis le navigateur. Elle n'est plus utilisée
par l'application. Désactivez-la ou supprimez-la dans Supabase quand vous le jugerez bon.

## Tests
- `node tests/e2e/v54.test.js` : 64 vérifications, avec SasPay simulé. Elles couvrent la boutique, la carte, l'échec,
  l'expiration, l'annulation, le montant anormal, le suivi de commande, le lien de paiement, l'URL trafiquée,
  l'écran équipe, les réglages, la CSP, l'affichage à 320 px et l'absence de secrets.
- `supabase/tests/test_v54_saspay.sql` : 32 vérifications en base. Le script s'annule entièrement à la fin, rien n'est
  enregistré.
- Les tests existants (boutique, V41, V42, V48, V49, V53, audit, marque, en-têtes, documents) ont été relancés.
