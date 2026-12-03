# LSM Business Manager — V49 : les frais de livraison ne passent plus jamais par la caisse

**Règle désormais appliquée partout** : le client paie les frais de livraison **directement au livreur**, un prestataire
externe. La boutique n'encaisse **que le prix des produits**.

- **Total d'une vente** = sous-total − remises. Les frais de livraison sont notés à part, pour information.
- **Total d'une commande** = sous-total − remise. Même principe pour les frais.
- Aucun frais de livraison n'entre dans :
  - les encaissements ;
  - la Caisse principale ;
  - « Encaissé aujourd'hui » et la trésorerie ;
  - la comptabilité ;
  - le rapport du mois ;
  - les liens de paiement, MTN MoMo, Airtel Money, carte ;
  - l'argent que le livreur remet à la boutique.

## Ce qui change à l'écran
- **Nouvelle vente** :
  - le choix s'appelle « Livraison (frais payés au livreur) » ;
  - le récapitulatif affiche **« Total à encaisser »**, c'est-à-dire le prix des produits ;
  - en dessous, un encadré indique « Livraison : 1 500 FCFA · à régler directement au livreur · hors caisse » ;
  - l'encaissement immédiat enregistre uniquement le prix des produits.
- **Nouvelle commande** : même présentation, avec « Total commande (à encaisser) » puis la livraison à part.
- **Fiche commande** : « Total à encaisser » et « Livraison (au livreur) ».
- **Factures, bons de commande, reçu partagé en image, reçu en ligne, espace client** :
  - le total ne contient que les produits ;
  - la ligne « Livraison (à régler au livreur) » apparaît **après** le total, avec la mention « non comprise dans le total ».
- **Boutique en ligne** :
  - « Total à payer » et le bouton d'envoi montrent le prix des produits ;
  - la livraison s'affiche « à régler au livreur » ;
  - les montants MoMo et carte n'incluent plus la livraison ;
  - le message de confirmation et le message WhatsApp le précisent.
- **Suivi de commande** : « Total à payer à la boutique », puis « Livraison · à régler directement au livreur ».
- **Écran du livreur** :
  - la carte affiche « Produits » et, à part, « Course 1 500 FCFA · pour le livreur » ;
  - le montant à saisir à la livraison s'intitule « À remettre à la boutique », c'est-à-dire le prix des produits ;
  - un montant qui inclut la course est refusé.
- **Coût des livraisons** :
  - « Frais encaissés » devient « Frais payés aux livreurs (hors caisse) » ;
  - l'indicateur « Gain / Perte sur la livraison » est supprimé, puisque ces frais ne sont pas un revenu de la boutique ;
  - les ventes livrées directement, sans commande, sont aussi comptées.
- **Messages automatiques au client** : « 6 000 FCFA + livraison 1 500 FCFA à régler au livreur ».
- **Comptabilité** : plus de compte « 706 Livraison ». Le chiffre d'affaires correspond au prix des produits.

## Correction des données déjà enregistrées (faite en production le 3 décembre 2026)
Trois ventes livrées avaient compté les frais de livraison dans leur total et dans la Caisse principale :

| Vente | Ancien total | Nouveau total | Frais retirés |
|---|---|---|---|
| VTE-20261201-9F2705 | 7 500 | 6 000 | 1 500 |
| VTE-20261203-AA10E3 | 5 000 | 3 000 | 2 000 |
| VTE-20261203-82A5F2 | 4 000 | 3 000 | 1 000 |

- **Caisse principale** : 21 500 → **17 000 FCFA**, soit 4 500 FCFA retirés.
  - Pour chacune de ces ventes, l'encaissement et le mouvement de caisse ont été ramenés au prix des produits.
  - Chaque correction est annotée « Correction V49 ».
- **Points de fidélité** : 4 points retirés au total (2 + 1 + 1). Ils avaient été gagnés sur les frais de livraison.
  - Une ligne « Correction » apparaît dans l'historique de fidélité des 3 clients.
- **Commandes** : aucune n'était concernée.
- **Sauvegarde** : chaque ancien montant est conservé dans la table interne `private.myra_v49_shipping_fix`.
- **À FAIRE si vous aviez déjà fait une clôture de caisse ces jours-là** (1er et 3 décembre) : le montant « attendu » de
  ces clôtures incluait les frais. Les clôtures déjà enregistrées n'ont pas été modifiées.

## Sécurité contre les erreurs
- **Garde-fous dans la base de données** : une vente ou une commande envoyée avec « produits + livraison » est
  automatiquement ramenée au prix des produits. Cela protège aussi les téléphones qui auraient encore l'ancienne version en cache.
- **Paiement** : un paiement « produits + livraison » envoyé par une ancienne version n'enregistre que le prix des produits.
- **Confirmation d'une vente** : un total qui ne correspond pas à « sous-total − remises » est refusé.
- **Commandes** : une règle de la base impose désormais total = sous-total − remise.
  Elle remplace l'ancienne règle « total = produits + livraison ».

## Mise en ligne
1. Base de données : `supabase/myra_v49_frais_livraison.sql` (appliqué ; peut être relancé sans risque).
2. Site : déploiement Vercel. La mémoire hors ligne passe en v40, donc les téléphones prennent la nouvelle version au prochain chargement.
3. Contrôle : `supabase/tests/verification_lecture_seule.sql` contient 4 nouvelles lignes V49, toutes au vert.

## En-têtes de sécurité (suite à l'audit)
Ajoutés sur tout le site dans `vercel.json` :

| En-tête | Valeur | Pourquoi |
|---|---|---|
| Cross-Origin-Embedder-Policy | `credentialless` | Isole les pages des autres sites. Avec l'en-tête COOP déjà en place, la page est « isolée » (`crossOriginIsolated`). |
| X-DNS-Prefetch-Control | `off` | Le navigateur ne résout plus à l'avance les adresses des liens affichés. |
| X-XSS-Protection | `0` | Valeur recommandée aujourd'hui. L'ancien filtre est désactivé ; la protection repose sur la politique de contenu (CSP), déjà stricte. |

- **Pourquoi `credentialless` et pas `require-corp`.**
  - Avec `require-corp`, le navigateur bloquerait les photos des produits hébergées sur Supabase, qui n'envoient pas l'autorisation correspondante. Le test le démontre.
  - `credentialless` apporte la même isolation et laisse ces photos s'afficher. Elles sont alors chargées sans cookies, ce qu'elles n'utilisent pas.
  - Safari ne connaît pas encore cette valeur : il l'ignore, sans rien casser.
- **Clear-Site-Data n'est volontairement pas ajouté**, comme l'audit l'indique lui-même (« déconnexion uniquement, pas sur tout le site »).
  - Sur tout le site, il effacerait à chaque chargement la session et les ventes enregistrées hors ligne qui n'ont pas encore été envoyées.
  - La déconnexion est déjà gérée par l'application.
- **Test** : `node tests/e2e/entetes.test.js` (15 vérifications) :
  - en-têtes reçus ;
  - page isolée ;
  - application, service worker hors ligne et facture imprimable ;
  - photo Supabase affichée en boutique, et bloquée par le témoin `require-corp`.

## Tests
- `node tests/e2e/v49.test.js` (17 vérifications) couvre :
  - documents et fiche commande ;
  - écran du livreur ;
  - coût des livraisons, rapport et zones ;
  - reçu en ligne, espace client et suivi.
- `node tests/e2e/v42.test.js` (44 vérifications) a été mis à jour pour la nouvelle règle : boutique, nouvelle commande, nouvelle vente, encaissement.
- `supabase/tests/test_v49_local.sql` (30 vérifications sur une copie de la base locale) couvre :
  - correction des données (caisse, paiement, fidélité, sauvegarde) et idempotence ;
  - anciennes versions de l'application, conversion commande → vente ;
  - livreur, comptabilité, reçu, rapport.
