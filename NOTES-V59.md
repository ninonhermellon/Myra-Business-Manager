# LSM Business Manager — V59 : devis à lignes de produits (base V61)

Demande (11 décembre 2026) : plan de mise à jour validé, étape 3 « devis et achats », réponse « Oui, vas-y » à
« Est-ce que je construis les devis à lignes, la base puis les écrans ? ».

## Constat
- Un devis était un simple formulaire : sous-total, remise et total tapés à la main, sans lignes de produits,
  sans impression ni passage en vente.
- Les approvisionnements avaient déjà des lignes (totaux calculés par l'application), sans contrôle par la base.

## Base (migration `myra_v61_devis_achats`, fichier `supabase/myra_v61_devis_achats.sql`)
- Essai à blanc dans une transaction annulée avant application (devis, modification, transformation, double
  transformation refusée, confirmation de la vente avec numéro de facture, achat, compte inconnu refusé).
- `quotes.converted_sale_id` (colonne vide au départ) ; aucune donnée existante modifiée (0 devis, 0 achat).
- Lignes de devis : `line_total = quantité × prix − remise de ligne` (refus si négatif) ; sous-total et total du
  devis recalculés à chaque changement de ligne ; remise globale plafonnée au sous-total.
- `convert_quote_to_sale(p_quote_id)` : propriétaire, administrateur, gérant ou vendeur ; devis brouillon, envoyé ou
  accepté, avec au moins une ligne ; crée une vente **brouillon** (mêmes lignes, prix, remises) et passe le devis à
  « converted ». Le stock et la facture suivent la confirmation habituelle de la vente.
- Lignes d'achat : `line_total = quantité × coût` ; sous-total et total de la commande recalculés.

## Application
| Où | Changement |
|---|---|
| `js/ext/devis.js` (nouveau) | Éditeur de devis : client, dates (validité 15 jours par défaut), statut, lignes de produits (prix du catalogue pré-rempli, modifiable), remise par ligne et remise globale, totaux en direct, contrôles avant envoi. Numéro automatique `DEV-AAAAMMJJ-XXXX`. En modification, les lignes sont remplacées ; si l'envoi échoue, les anciennes lignes et la remise sont remises. Fiche du devis : « Imprimer le devis » (gabarit unique, bon pour accord) et « Transformer en vente ». Devis transformé ou clos : plus modifiable. Avec Internet uniquement. |
| `js/app.js` (`openForm`) | Les devis passent par le nouvel éditeur (bouton « + », Modifier, ajout rapide). |
| `index.html`, `sw.js` | Chargement de `devis.js` ; cache v48. |

## Tests
- `tests/unit/devis.unit.js` (jsdom, `npm install --no-save jsdom@24` puis `node tests/unit/devis.unit.js .`) :
  26/26 — vrais fichiers `core.js` et `devis.js`, base simulée qui reproduit les déclencheurs V61.
- `tests/e2e/v59.test.js` (Playwright) : écrit mais **pas encore exécuté**, le navigateur automatique n'était pas
  disponible sur la machine de travail. À lancer comme les autres séries.
