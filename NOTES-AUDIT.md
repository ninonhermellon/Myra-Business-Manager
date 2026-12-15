# Audit technique et mise en conformité (décembre 2026)

Branche `claude/analyse-web-app-1zbi0o`. Base Supabase `fvpvfmlmszcoyhjlgago`, site https://lessaveursdemyra.vercel.app.
Rien n'a été supprimé : ni table, ni donnée, ni photo, ni secret. L'adresse du site et le projet Supabase sont inchangés.

## Ce qui change pour les visiteurs

- **Google Analytics seulement avec accord.** Un bandeau « Mesure d'audience » (Refuser / Accepter) s'affiche sur
  l'accueil, la boutique et le suivi. Avant « Accepter », aucun script Google n'est chargé et aucun cookie n'est
  déposé. Le choix se change à tout moment (lien « Cookies » du pied de page ou page Confidentialité). Pendant
  que le bandeau est affiché, le panier et le bouton WhatsApp remontent au-dessus de lui.
- **Pages légales** : `/mentions-legales` et `/cgu` (conditions générales d'utilisation et de vente). Les
  informations viennent de la base (paramètres de l'entreprise, réglages de la boutique) : une information
  absente s'affiche « Non renseigné », rien n'est inventé. Liens dans le pied de page de toutes les pages publiques.
- **Confidentialité** réécrite : qui reçoit quoi (Supabase, Vercel, SasPay, opérateurs Mobile Money, WhatsApp,
  OpenStreetMap, Google avec accord, assistant de gestion), durées de conservation, droits.
- **Commande inchangée** (sans compte, WhatsApp intact). Protection contre les robots invisible pour un client :
  champ piège, envoi refusé en moins de 3 secondes (« appuyez de nouveau »), limite de 10 commandes par heure et
  par connexion (message clair, renvoi vers WhatsApp).
- **Photos plus légères** sur téléphone (copies 360 px) et photo principale de l'accueil préchargée.

## Ce qui change pour l'équipe

- **Pilotage > Visites du site** (direction) : pages vues, ajouts au panier, débuts de commande, commandes web
  enregistrées (lues dans la base), clics WhatsApp et appels, par jour et par page, plus le résumé anti-abus.
  Compteurs sans cookie ni donnée personnelle, même si le visiteur refuse Google.
- **Comptabilité > Réglages** : forme juridique, capital social, directeur de la publication (affichés dans les
  mentions légales).
- **Sauvegardes** : 20 tables de plus dans la sauvegarde interne (83 au total).
- Alerte dans les notifications quand une connexion atteint la limite de commandes, d'avis ou de paniers.

## Base de données (migrations appliquées en production)

| Migration | Contenu | Retour arrière |
|---|---|---|
| `supabase/myra_v65_audit_securite.sql` | Retrait des droits d'écriture du rôle anonyme sur toutes les tables (les visiteurs passent uniquement par des fonctions contrôlées) ; limite par connexion (empreinte chiffrée, effacée après 2 jours) sur commandes web, avis et paniers ; `get_public_legal()` ; `get_abuse_summary()` ; 3 colonnes légales ; sauvegarde interne élargie | `supabase/myra_v65_rollback.sql` |
| `supabase/myra_v66_mesure_site.sql` | Table `site_stats` (compteurs du jour), `track_site_event()` (liste fermée d'événements, 200 par heure et par connexion), `get_site_stats()` réservé à la direction | En tête du fichier |

## Fonctions serveur

Trois fonctions orphelines du tableau de bord Supabase étaient appelables sans contrôle (création de paiements
SasPay, assistant Groq). Elles sont neutralisées ou réservées à la direction ; les originaux sont gardés dans
`supabase/functions/_orphelines/originaux/`.

## Sauvegarde hors site

Voir `SAUVEGARDES.md`. Prête mais **pas active** : il faut ajouter 2 secrets dans GitHub et mettre le workflow sur
la branche principale.

## Tests

`tests/e2e/audit-v64.test.js` (39 vérifications) et suite complète relancée ; voir `tests/README.md`.
Les anciens tests encore écrits avec « · », « ✔ » ou « & » (règle d'écriture V62) ont été remis à jour.
