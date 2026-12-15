# LSM Business Manager V71 : nouvel écran des zones de livraison

Demande (15 décembre 2026) : afficher les zones de livraison sur le modèle de la capture envoyée (cartes d’envoi de fichier), le nom de la zone à la place de « Uploading » et le prix à la place du nom du fichier, avec la possibilité de créer, voir, modifier et supprimer une zone, un prix ou un quartier.

| Où | Changement |
|---|---|
| Gestion, Zones de livraison | Une carte par zone : pastille ronde avec l’icône de la zone, nom de la zone puis son prix en vert, délai de livraison, barre qui montre le niveau de prix par rapport à la zone la plus chère, nombre de quartiers desservis, croix de suppression en haut à droite. Fond légèrement teinté de la couleur de la zone (vert, orange ou rouge) avec une fine trame dans l’angle. |
| Actions | « Désactiver » ou « Activer » (en gris, comme « Cancel » sur le modèle), « Voir les quartiers », « Modifier ». Un clic sur le prix ouvre directement le changement de prix. |
| Quartiers | Liste en pastilles dans la carte : modifier un quartier (renommer ou le déplacer vers une autre zone), le retirer (avec confirmation), en ajouter un depuis le champ en bas de la liste. Un quartier déjà présent dans une autre zone active est refusé avec un message clair. |
| Confirmations | Supprimer une zone, retirer un quartier et désactiver une zone demandent une confirmation. Les commandes déjà passées gardent leur zone et leurs frais (ils sont recopiés dans la commande). |
| Droits | Création, modification et suppression : propriétaire, administration, gérance (règles de la base inchangées). Les autres rôles voient les cartes et les quartiers. |
| Boutique | Aucun changement : les frais sont toujours calculés à partir des zones actives. |
| Base | Aucune migration : la table `delivery_zones` avait déjà tout ce qu’il faut (prix, quartiers, couleur, délai, activation). |
| Cache | `sw.js` en `v59`. |
| Essais | `tests/unit/v71.unit.js` (jsdom, 33 contrôles). |
