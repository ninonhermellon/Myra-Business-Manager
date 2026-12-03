# LSM Business Manager — V47 : le bouton « + » permet de tout ajouter

## Ce qui ne marchait pas
Sur téléphone, le « + » de la barre du bas ouvrait bien le menu de création rapide, mais ce menu était
rattaché à la barre du haut : il s'affichait hors de l'écran. On avait l'impression que le bouton ne faisait rien.

## Maintenant
Le « + » (au centre de la barre du bas sur téléphone, en haut à droite sur ordinateur) ouvre le panneau
**« Que voulez-vous ajouter ? »** :
- **Ventes & clients** : Vente, Caisse rapide, Commande client, Encaissement, Client, Devis, Retour client.
- **Produits & stock** : Produit, Entrée / sortie de stock, Lot de production, Inventaire, Matière première,
  Mouvement de matière, Recette.
- **Achats & argent** : Approvisionnement, Fournisseur, Dépense, Apport / retrait (trésorerie), Bon cadeau.

Une recherche permet de trouver un raccourci (« stock », « client »…). Sur ordinateur, Entrée ouvre le 1er résultat.
Pour fermer : la croix, Échap, un toucher en dehors ou glisser vers le bas.

Chaque employé ne voit que ce que son rôle permet de créer. Par exemple, un vendeur voit vente, client,
commande et retour, mais pas les dépenses ni le stock. Le propriétaire et l'administrateur voient tout.

Tests : `node tests/e2e/v47.test.js` (21 vérifications).
