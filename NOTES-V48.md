# LSM Business Manager — V48 : les 7 briques du « 360° »

Cette version ajoute 7 domaines d'un coup. Tout est dans l'application (menus ci-dessous) et dans la base
(fichiers `supabase/myra_v48a…d`). Ce qui demande une action de votre part est marqué **À FAIRE**.

## 1. Comptabilité (menu SUIVI FINANCIER › Comptabilité, Rapprochement des relevés)
- **Journal comptable automatique** selon un plan **SYSCOHADA simplifié**. Les écritures sont créées à partir de :
  - ventes (journal VT) et retours ;
  - achats reçus et dépenses ;
  - encaissements, apports et retraits (caisse, Mobile Money, banque) ;
  - salaires (OD) ;
  - soldes d'ouverture (AN).
- **Grand livre, balance, résultat & bilan, TVA, écritures manuelles.** Une écriture manuelle doit être
  équilibrée : débit = crédit.
- **Export pour le comptable** : un fichier CSV qui s'ouvre directement dans Excel (séparateur « ; », accents
  corrects). On peut aussi imprimer ou enregistrer en PDF.
- **Factures numérotées légalement** : `FAC-2026-00001`, `FAC-2026-00002`… La numérotation est continue et sans trou.
  - Le numéro est attribué dès qu'une vente est confirmée.
  - Les ventes déjà confirmées ont été numérotées dans l'ordre chronologique.
  - La facture affiche le NIU, le RCCM et les mentions légales.
- **TVA** : désactivée par défaut, car l'entreprise est considérée comme non assujettie. **À FAIRE si vous êtes
  assujettie** : cochez « Entreprise assujettie à la TVA » dans Comptabilité › Réglages. Le taux pré-rempli
  est de 18 % + 5 % de centimes additionnels. Les factures montrent alors le HT, la TVA et le TTC.
- **Rapprochement des relevés** (MTN MoMo, Airtel Money, banque) :
  - importez le relevé en CSV ; l'application devine les colonnes et retient votre choix ;
  - chaque ligne est pointée automatiquement avec les mouvements de l'application (même montant, date proche) ;
  - les écarts sont listés dans « À vérifier » et « Absents du relevé » ;
  - réimporter le même relevé ne crée pas de doublons.
- **À FAIRE** : faites relire par votre comptable le plan comptable et les correspondances. Elles se modifient
  dans Comptabilité › Réglages.

## 2. Hygiène et sécurité alimentaire (TRAÇABILITÉ › Hygiène & températures ; CATALOGUE & STOCK › Pertes)
- **Températures** : un relevé par réfrigérateur ou congélateur.
  - Une valeur hors limites demande une action corrective et alerte l'équipe.
  - Le registre des 30 derniers jours s'imprime en PDF (utile en cas de contrôle sanitaire).
  - Rappels automatiques à 10 h et 17 h 30 (heure de Brazzaville).
- **Plan de nettoyage** : tâches à cocher chaque jour, semaine ou mois. Le plan est modifiable.
- **Allergènes et composition** : 14 allergènes réglementaires + piment fort, plus la composition et la
  conservation. Ces informations s'affichent sur la boutique (fiche produit) et sur les étiquettes.
- **Rappel de lot** : retrouve les clients qui ont probablement reçu le lot.
  - Retire le stock restant du lot (enregistré en perte « rappel »).
  - Un bouton WhatsApp par client ; chaque client prévenu est noté.
  - La liste s'imprime en PDF.
- **Pertes & gaspillage** : périmé, cassé, abîmé, dégustation, vol, rappel. Chaque perte est retirée du stock et
  chiffrée au coût de revient. Un lot se déclare en perte directement depuis sa fiche.

## 3. Messages automatiques aux clients (RELATION CLIENT › Messages automatiques)
- **Messages préparés tout seuls** :
  - commande confirmée, prête (retrait), en route (avec lien de suivi), livrée (avec demande d'avis) ;
  - anniversaire, avec un code promo `ANNIV-…` personnel ;
  - relance des clients inactifs ;
  - reçu (désactivé par défaut).
- **Mode « en un toucher »** (par défaut) : WhatsApp s'ouvre avec le message prêt, il suffit d'appuyer sur Envoyer.
- **Mode automatique** : le message part tout seul toutes les 10 minutes (de 7 h à 22 h), par WhatsApp Business
  API ou par SMS. **À FAIRE si vous le voulez** : ajoutez ces secrets dans Supabase › Edge Functions › Secrets.
  - WhatsApp : `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` et `WHATSAPP_NOTIFY_TEMPLATE`. Ce dernier est un modèle
    Meta approuvé, avec une seule variable {{1}}. Ajoutez au besoin `WHATSAPP_LANG` (par défaut fr).
  - SMS (Twilio) : `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` et `TWILIO_FROM`.
- Pensez à saisir la **date d'anniversaire** dans la fiche des clients.

## 4. Paiements (SUIVI FINANCIER › Liens de paiement ; boutique)
- **Liens de paiement** : un lien à envoyer par WhatsApp pour une vente, une commande ou un acompte (traiteur…).
  - Le client paie sur `…/pay.html` par MTN MoMo, Airtel Money ou carte.
  - Le paiement est enregistré automatiquement, ou vérifié par l'équipe avec le bouton « Paiement reçu ».
  - Le lien se crée aussi depuis la fiche d'une vente ou d'une commande.
- **Airtel Money automatique** : la demande de paiement arrive sur le téléphone du client, comme pour MTN MoMo.
  **À FAIRE** :
  - obtenez un compte marchand développeur sur openapi.airtel.africa ;
  - ajoutez dans Supabase les secrets `AIRTEL_CLIENT_ID`, `AIRTEL_CLIENT_SECRET` et `AIRTEL_BASE_URL`
    (`https://openapi.airtel.africa` en production), plus au besoin `AIRTEL_COUNTRY` (CG) et `AIRTEL_CURRENCY` (XAF) ;
  - puis activez `airtel_api_enabled` dans les réglages de la boutique.
- **Carte bancaire (Visa, Mastercard) via CinetPay**. **À FAIRE** :
  - ouvrez un compte marchand CinetPay ;
  - ajoutez dans Supabase les secrets `CINETPAY_APIKEY` et `CINETPAY_SITE_ID` (et au besoin `CINETPAY_CHANNELS`) ;
  - puis activez `card_payments_enabled`.
  - Sans cela, l'option carte reste masquée.

## 5. Livraison professionnelle (GESTION COMMERCIALE › Livraisons, Coût des livraisons ; TRAÇABILITÉ › Équipements)
- **GPS du livreur** : le bouton « Activer » partage sa position pendant la tournée (toutes les 20 s).
  Le client voit son livreur arriver, avec la distance, sur la page de suivi de sa commande.
- **Position exacte du client** : il la partage en un toucher après sa commande ou sur la page de suivi.
  Le livreur a alors l'itinéraire précis.
- **Tournée conseillée** : ordre de passage (du plus proche au suivant), kilomètres estimés et itinéraire
  Google Maps à plusieurs arrêts.
- **Coût réel par livraison** : carburant, entretien des motos et salaires des livreurs, comparés aux frais payés
  par les clients.
- **Équipements** (motos, frigos, congélateurs, four…) :
  - entretiens, pannes, pleins, kilométrage ;
  - le coût est enregistré automatiquement en dépense ;
  - prochain entretien calculé et rappelé.

## 6. RH (ÉQUIPE › Bulletins de paie, Congés, Planning des équipes, Contrats)
- **Bulletins de paie** : préparés à partir du salaire, du pointage (absences, congés) et des avances.
  - On peut ajouter des primes et des heures supplémentaires.
  - Le mois se valide puis se paie ; le paiement crée la dépense « Salaires » et la sortie de caisse.
  - Les bulletins et le livre de paie s'impriment en PDF.
- **Taux paramétrables** (bouton « Taux ») : CNSS salarié et employeur, plafond, barème de l'ITS par tranches,
  jours ouvrés, jours de congé. **À FAIRE avec votre comptable** :
  - la CNSS est pré-remplie à 4 % (salarié), 20,285 % (employeur) et 1 200 000 FCFA (plafond) ;
  - le barème ITS est **vide** : l'impôt vaut 0 tant que vous ne l'avez pas renseigné ;
  - cochez « Taux vérifiés par le comptable » une fois les taux confirmés.
- **Congés** : demande, validation par la gérance, solde annuel. Un congé accepté est inscrit au pointage.
- **Planning des équipes** : grille de la semaine par poste, copie de la semaine précédente, impression ou partage.
- **Contrats** : CDI, CDD, stage, journalier… Les fins de CDD et de période d'essai arrivent dans les échéances.

## 7. Pilotage (PILOTAGE › Échéances ; Rapport du mois)
- **Échéances administratives** : licences, autorisation sanitaire, assurances, loyer, impôts, CNSS, abonnements…
  - Une échéance répétée se recrée toute seule une fois marquée « faite ».
  - Notification quelques jours avant.
  - Les fins de contrat, les entretiens d'équipement et les salaires non payés y apparaissent aussi.
- **Rapport mensuel automatique** : préparé le 1er du mois à 8 h et notifié.
  - Résultat estimé, pertes, retours, clients nouveaux et perdus, livraisons, commandes en ligne, trésorerie.
  - Il s'affiche dans « Rapport du mois ».

## Mise en ligne
1. Base de données : exécuter dans l'ordre `myra_v48a_hygiene_equipements.sql`, `myra_v48b_messages_paiements_gps.sql`,
   `myra_v48c_rh_pilotage.sql`, puis `myra_v48d_comptabilite.sql`.
2. Fonctions serveur à déployer :
   - `myra-notify` (envoi auto WhatsApp / SMS) ;
   - `myra-airtel` (Airtel Money) ;
   - `myra-card` (carte bancaire) ;
   - `myra-momo` (mis à jour pour les liens de paiement).
3. Site : déploiement Vercel habituel. La page `pay.html` est nouvelle ; le GPS est autorisé sur le site.
4. Contrôle : `supabase/tests/verification_lecture_seule.sql` (15 nouvelles lignes V48).
5. **Vercel** : vérifiez que « Vercel Authentication » (Settings › Deployment Protection) est **désactivé**
   pour la production. Sinon, vos clients ne peuvent pas ouvrir la boutique, le suivi ni les liens de paiement.

## État de la mise en ligne (3 décembre 2026)
- Base de données : les 4 migrations sont appliquées. Le contrôle `verification_lecture_seule.sql` donne 49 lignes sur 50 au vert ;
  la seule ligne rouge attend votre comptable (« taux de paie validés »).
  - Les 12 ventes déjà confirmées ont reçu leur numéro, de `FAC-2026-00001` à `FAC-2026-00012`.
  - Le journal comptable de l'année est équilibré.
- Fonctions serveur déployées : `myra-notify`, `myra-airtel`, `myra-card`, `myra-momo`. Elles répondent « non configurée »
  tant que les secrets ne sont pas ajoutés : c'est normal.
- Site : déployé sur Vercel.

## Correctif : menu latéral fixe (V48.1)
- **Ordinateur** : le menu de gauche défilait avec le contenu, car une règle du thème annulait sa position. Il reste maintenant
  en place, et seule la liste des menus défile à l'intérieur. Le profil et « Déconnexion » restent visibles en bas.
- **Tablette (761 à 1 100 px)** : le menu prenait toute la hauteur de la page et partait avec elle ; même correction.
- **Barre du haut** : elle prend un fond dépoli dès qu'on défile. Le contenu ne passe plus en transparence sous le fil
  d'Ariane et les boutons.
- **Téléphone** : le menu tiroir est inchangé.
- Contrôle automatique ajouté dans `tests/e2e/audit.test.js` (1 440 px, 900 px et téléphone).

## Tests
- `node tests/e2e/v48.test.js` : parcours complet des 7 briques, sur ordinateur, téléphone et pages publiques.
- Tests SQL sur base locale : `supabase/tests/test_v48ab_local.sql`, `test_v48c_local.sql` et `test_v48d_local.sql`.
