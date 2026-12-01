# LSM Business Manager — V44 / V45

## V44 : frais de livraison dans « Nouvelle vente »
- Nouveau bloc **Livraison** : « Livraison (frais ajoutés) » ou « Sur place / retrait (sans frais) ». Le dernier choix est mémorisé.
- Quand vous choisissez le client, son adresse est reprise et son quartier reconnu, ce qui donne la zone et les frais
  (Zone A 1 000, B 1 500, C 2 000 FCFA). Vous pouvez changer le quartier ou corriger le montant à la main.
- Le total de la vente comprend la livraison. Elle est enregistrée dans la vente (frais de livraison + note « Livraison : quartier · adresse ») et encaissée avec la vente.
- Si « Livraison » est choisie sans quartier, la vente est refusée avec un message clair.

## V45 : reçu en image JPEG
- Le bouton **Reçu / Partager** (fiche vente) et le bouton **Reçu** (caisse rapide) créent une **image JPEG du reçu**,
  nommée selon le jour et le rang de la vente : `VTE011226-001.jpeg` (1ʳᵉ vente du 01/12/26).
- L'image contient : logo, n° de reçu, date, statut (PAYÉ, PARTIELLEMENT PAYÉ, À PAYER), client, articles, remise,
  livraison, total, paiements reçus, reste à payer, et un **QR code pour vérifier le reçu en ligne**.
- Sur téléphone : « Envoyer l'image » ouvre le partage (WhatsApp, Messenger, e-mail…) avec l'image et un message de remerciement.
- Sur ordinateur : « WhatsApp du client » télécharge l'image et ouvre la discussion. Joignez-y l'image (📎).
- « Télécharger l'image » et « Envoyer plutôt un lien » restent disponibles.

Tests : `node tests/e2e/v45.test.js` (7 vérifications) ; total 376 vérifications réussies.
