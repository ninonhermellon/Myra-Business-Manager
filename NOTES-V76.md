# V76 : écran d'ouverture animé (16 déc. 2026)

Demande : l'application de gestion n'avait qu'un écran de démarrage fixe (logo carré et roue qui tourne), retiré d'un coup.

## Ce qui change
- index.html : nouvel écran d'ouverture (logo rond, anneau or qui se trace, nom de l'application, fine barre de chargement). Le texte « Ouverture de votre espace » n'apparaît que si l'ouverture dépasse 1,8 s.
- css/app.css : styles V76 à la place de l'ancien bloc, fond #021D0E identique au manifeste (pas de saut de couleur au lancement Android).
- js/app.js (hideSplash) : écran visible 0,7 s au moins depuis l'ouverture de la page, puis fondu de 0,32 s. Si l'ouverture prend déjà plus de 0,7 s, aucun délai ajouté.
- Réduction des animations : aucun mouvement, anneau complet, barre masquée, sortie immédiate.
- sw.js v68.

## Retour arrière
Redéployer V75 : dpl_3Z8jci6dq98MPJSkrSn7uGeUBUbw (commit 8328f09).
