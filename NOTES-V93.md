# V93 : la barre du bas garde sa taille quand on agrandit la page

Demande du 20/12/2026 : sur téléphone, quand la page est agrandie avec deux doigts, la barre du bas
(Accueil, Ventes, +, Clients, Menu) grandissait avec le reste. Elle doit rester à sa taille et à sa place,
comme dans une application installée, pendant que le contenu s'agrandit normalement.

## Fichiers
- js/barre-zoom.js : suit l'agrandissement de l'écran (visualViewport). Tant que la page est agrandie,
  la barre est ramenée à sa taille d'origine (échelle inverse) et recollée en bas de la zone visible.
  Sans agrandissement, rien n'est appliqué. Tient compte de la taille du texte choisie dans l'application.
- index.html : chargement de js/barre-zoom.js après js/shell.js.
- sw.js : cache v88, js/barre-zoom.js ajouté.
- tests/e2e/v93.test.js : contrôle de la taille et de la place de la barre à 1, 1,5, 2 et 3 fois.

## Inchangé
Le zoom de la page reste autorisé (aucun blocage dans la balise viewport). Ordinateur : la barre n'y est pas affichée.
Aucune écriture en base.
