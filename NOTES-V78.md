# V78 : présentation d'ouverture sur le modèle fourni (16 déc. 2026)

Demande : les écrans V77 ne ressemblaient pas assez à la capture de référence. La gérante a fourni un code d'exemple (illustrations 3D sur plateforme, badges flottants, pastilles qui se remplissent, grand titre à gauche, bouton blanc arrondi) à appliquer aux couleurs du projet.

## Ce qui change
- index.html : section #bootStory refaite (trois écrans ob-slide). Au milieu, les vraies photos du produit fournies par la gérante (assets/ouverture/pot-cuisine, pot-studio, pot-poulet, en WebP 560 px) dans une carte inclinée qui flotte, avec badges, étoiles et ombre de plateforme.
- css/app.css : bloc V78 à la place du bloc V77. Police Manrope du projet (pas de Google Fonts), FontAwesome du projet (pas de CDN).
- js/ouverture.js : progression des pastilles image par image (3 s par écran), clic sur une pastille, glissement, flèches et Échap, pause quand l'application passe en arrière plan, « Passer ». Après le troisième écran, la présentation s'efface et l'application apparaît.
- Plein écran sur tous les appareils (demande du 16/12 : la maquette de téléphone sur PC et tablette ne convenait pas). Téléphone et tablette en portrait : photo au dessus, texte dessous, en plus grand sur tablette. PC et tablette en paysage : photo à gauche, texte à droite. Téléphone en paysage : côte à côte compact.
- Images détourées V77 retirées, photos V78 en cache hors ligne. sw.js v71.

## Retour arrière
Redéployer V77 : dpl_FhvEXbrqKbhswoggf6GUBYFShU4E (commit 1b19618).
