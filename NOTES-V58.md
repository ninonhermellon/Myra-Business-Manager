# LSM Business Manager — V58 : encaisser une vente à crédit depuis sa fiche

Demande (11 décembre 2026, capture de la vente VTE-20261124-550F0F) : « Les ventes par crédit (paiement plus tard) n'ont pas
de bouton pour valider le paiement lorsque le client vient payer. »

## Constat
- L'encaissement d'une vente existait déjà, mais seulement depuis l'écran Paiements ou le bouton « + → Encaissement »,
  en choisissant la vente dans une liste. La fiche de la vente n'avait aucun bouton pour cela.
- En base, la fonction `register_sale_payment` est déjà sûre (vérifié sur la base en ligne, en lecture seule) : rôles
  autorisés, verrou sur la vente, montant limité au reste à payer, clé d'idempotence (jamais deux fois le même encaissement),
  mise à jour du paiement, du solde de la vente et du compte de trésorerie dans une seule transaction.
- La vente VTE-20261124-550F0F est bien « confirmée », 1 500 FCFA, rien d'encaissé : elle pourra être encaissée avec le
  nouveau bouton.

## Modifications (application uniquement : aucune modification de la base, des règles d'accès ni des secrets)
| Où | Changement |
|---|---|
| Fiche de la vente (`openSaleDetail`) | Bouton vert « Encaisser <reste> » quand la vente est confirmée ou partiellement payée et qu'il reste à payer. Il devient l'action principale (en haut sur téléphone) ; la facture passe à côté du bon de commande. Les autres boutons ne changent pas. |
| Encaissement (`openPaymentWorkflow`) | Ouvert depuis une vente : vente et reste à payer déjà remplis (montant modifiable pour un paiement partiel). Après l'enregistrement, la fiche se rouvre à jour (« Payée » ou nouveau reste). Si la vente a été réglée entre-temps : message, aucun envoi. Ouvert sans vente (Paiements, « + ») : inchangé. |
| Après un encaissement | L'écran affiché est rafraîchi (Ventes, Paiements ou tableau de bord). Avant, la liste des paiements remplaçait l'écran en cours, même depuis Ventes ou le tableau de bord. |
| Droits | Bouton visible pour les rôles acceptés par `register_sale_payment` (propriétaire, administrateur, gérant, vendeur, comptable), avec la même règle que « + → Encaissement » : la rubrique Finances doit être ouverte au rôle. Avec les réglages actuels : propriétaire, administrateur, gérant et comptable. Le vendeur ne le voit pas tant que Finances ne lui est pas ouvert (Utilisateurs → droits par rôle). |
| `sw.js` | Cache v47 : les téléphones où l'application est installée prennent la nouvelle version au prochain lancement avec Internet. |

## Tests
- `node tests/e2e/v58.test.js` : 36/36 (base simulée qui reproduit les contrôles de `register_sale_payment`).
  Fiche, encaissement pré-rempli, montant trop élevé refusé avant envoi, paiement partiel puis solde (deux clés
  d'idempotence différentes), fiche et liste à jour, vente payée ou brouillon sans bouton, droits (vendeur, gérant,
  comptable, employé), téléphone Pixel 7 (bouton en haut, toute la largeur, aucun débordement), aucune erreur JavaScript.
- `v57.test.js` accepte désormais un cache v46 ou plus récent.
