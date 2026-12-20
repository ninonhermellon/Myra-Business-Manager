# V94 : barre du haut et barre du bas figées sur téléphone et tablette

Demande du 20/12/2026 : les deux barres de la gestion (barre du haut : menu, recherche, +, notifications,
Installer, profil ; barre du bas : Accueil, Ventes, +, Clients, Menu) ne doivent ni bouger ni changer de
taille, quels que soient le défilement ou le zoom, sur téléphone et sur tablette.

## Constat
- Sur tablette (761 à 1100 px, et jusqu'à 1359 px hors tableau de bord), la barre du haut dépassait l'écran
  de 300 à 550 px : les onglets de période (Aujourd'hui, Cette semaine…) s'affichaient dans la barre sur
  toutes les pages (la feuille de style V86 forçait leur affichage) et la recherche gardait son texte.
  Toute la page devenait plus large que l'écran et glissait de côté, la barre du haut avec.
- La barre du haut suivait le zoom (seule la barre du bas était corrigée en V93).

## Fichiers
- css/design.css (bloc V94) : onglets de période de la barre du haut seulement sur le tableau de bord
  à partir de 1360 px (règle d'origine) ; sur tablette, recherche et Installer en boutons ronds, fil
  d'Ariane réduit au nom de la page ; bouton Enregistrer du profil qui passe à la ligne.
- js/barre-zoom.js : la même correction de zoom s'applique aux deux barres ; pendant qu'un menu de la
  barre du haut est ouvert (notifications, création rapide), la barre n'est pas transformée.
- sw.js : cache v89.
- tests/e2e/v94.test.js : 116 contrôles (téléphone 412 px, tablette 820 px et 1180 px ; pages Clients,
  tableau de bord, Ventes, Profil ; défilement, zoom 1,6 à 3 avec zone visible déplacée au doigt).

## Inchangé
Ordinateur à partir de 1360 px, contenu des pages, aucune écriture en base.
