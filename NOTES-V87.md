# V87 : nouveau design des tarifs de livraison (boutique publique)

Demande (17/12/2026) : refaire la section « Nos tarifs de livraison à Brazzaville » d'après son modèle de cartes d'état.

- js/public/boutique.js : paintTariffs() et openTariffs() utilisent zoneCard() (cartes .tz). Même source qu'avant
  (get_public_catalog : zones, prix, quartiers, délai, couleur). Les 6 premiers quartiers sur la page, tous dans la fenêtre.
  Couleur de zone : green = vert Myra, orange = or, red = brique. Lettre de la zone dans l'icône carrée.
  Le délai de la zone (« Le lendemain ») s'affiche dans la pastille posée sur le bord.
  Dernière carte : livraison offerte (seuil réel de la boutique), frais au livreur, bouton « Voir tous les quartiers »
  (même fenêtre qu'avant) et lien « Nous écrire » vers le WhatsApp de la boutique s'il existe.
  paintTariffs() est appelé après le calcul de S.wa.
- css/boutique.css : bloc V87 (.tz…). Anciennes règles .tarif gardées (inutilisées).
- sw.js : caches v81.
Aucune donnée changée.
