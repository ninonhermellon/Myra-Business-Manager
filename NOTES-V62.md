# LSM Business Manager, V62 : textes, design, sécurité et référencement

Demande (11 décembre 2026) : appliquer les quatre points de l'analyse (textes, design, sécurité, SEO).

## Textes
- Plus aucun « & » (83 remplacés par « et »), tiret long (environ 100), « · » séparateur (386) ni écriture « Gérant·e »
  dans l'application et les pages publiques. Rôles : Gérance, Équipe, Livraison, Caisse.
- Émojis décoratifs retirés des messages et écrans (les étoiles des avis restent).
- Valeur vide : « Non renseigné » au lieu de « — ». Titre d'onglet : « Page | LSM Business Manager ».
- `tools/seo.config.json` et `tools/seo-build.js` alignés (marqueurs et titres) : une régénération ne remet pas les anciens signes.

## Référencement
- Pages publiques et documents imprimés : polices hébergées avec le site (`css/fonts-public.css`, Inter pour les documents).
  Plus aucun appel à Google Fonts ; la politique de sécurité (`vercel.json`) ne l'autorise plus.

## Sécurité
- Base (migration `myra_v63_limite_suivi`, fichier `supabase/myra_v63_limite_suivi.sql`) : suivi public d'une commande
  limité à 5 essais ratés par commande et 20 par adresse réseau en 15 minutes. Un essai raté renvoie `{error}` (l'essai reste compté).
- Pages Suivi et Boutique : gèrent cette réponse.
- Double authentification obligatoire pour le compte propriétaire : demandée à la connexion, repoussable trois fois, puis imposée ;
  le propriétaire ne peut plus la désactiver.

## Design
- Une seule feuille de style `css/app.css` (anciennes feuilles réunies dans le même ordre : affichage identique).
- Menu : seule la rubrique de la page ouverte est dépliée ; les autres s'ouvrent d'un geste.

## Tests
- `tests/unit/v62.unit.js` 13/13, `v61.unit.js` 14/14, `devis.unit.js` 26/26, `recettes.unit.js` 25/25 (jsdom).
- Pas de vrai navigateur sur la machine de travail.
