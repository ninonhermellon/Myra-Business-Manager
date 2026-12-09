# LSM Business Manager — V56 : suivi GPS des livraisons en temps réel (100 % gratuit)

Demande : « Je souhaite intégrer Google Maps ou une alternative dans mon application pour le suivi en temps réel des
livraisons sur la carte. […] Interfaces : Client + livreur + administrateur. Prépare architecture, base Supabase, sécurité RLS,
APIs et code d'intégration. Un détail important, je n'ai pas d'argent pour payer ces services surtout. »

> **État : en aperçu seulement, pas en production.**
> La migration `supabase/myra_v56_suivi_gps.sql` n'est **pas encore appliquée** sur votre base. Elle a été exécutée sur la vraie
> base dans une transaction **annulée** (rien n'a été enregistré, vérifié ensuite) : tous les contrôles de droits sont passés.
> Tant qu'elle n'est pas appliquée, l'application garde exactement le fonctionnement V48 (repli automatique, testé).

## 1. Choix gratuits (aucun abonnement, aucune clé, aucune carte bancaire)
| Besoin | Choix | Coût | Pourquoi pas Google Maps ? |
|---|---|---|---|
| Afficher la carte | **Leaflet 1.9.4** (logiciel libre, licence BSD-2), **hébergé avec l'application** (`vendor/leaflet-1.9.4`) | 0 FCFA | L'API JavaScript Google Maps exige un compte de facturation avec carte bancaire et une clé exposée dans la page. |
| Fond de carte | **OpenStreetMap** (`tile.openstreetmap.org`) | 0 FCFA | Gratuit pour un usage raisonnable comme le vôtre ; attribution « © OpenStreetMap » affichée, lien « Signaler une erreur de carte ». |
| Temps réel | **Supabase** que vous avez déjà : Realtime (positions des livreurs pour la direction) + fonctions SQL | 0 FCFA (offre gratuite) | — |
| Navigation du livreur (guidage vocal) | **Lien Google Maps** « Itinéraire » (ouvre l'application du téléphone) | 0 FCFA | Les liens sont gratuits : ce n'est pas l'API payante. |

Le fournisseur de fond de carte se change sans toucher au code : `js/config.js` → `MAP_TILES` (et l'autorisation `img-src`
de `vercel.json`). Utile si un jour OpenStreetMap limitait l'accès : d'autres fonds gratuits existent.

### Ce que vous consommez sur l'offre gratuite Supabase (estimation large)
- 1 livreur, 4 h de tournée par jour : environ 500 positions par jour → **moins de 3 Mo** de trace sur 30 jours (base : 23 Mo utilisés sur 500 Mo).
- Client qui suit sa livraison : 1 petite requête toutes les 10 s (≈ 1 Ko), seulement pendant « En route » et quand la page est visible.
- Direction : messages temps réel ≈ 1 par position envoyée → quelques dizaines de milliers par mois (limite : 2 millions).
- Fonctions Edge : **aucune** (rien de nouveau). Requêtes API : illimitées sur l'offre gratuite.
- Rappel : un projet Supabase gratuit est mis en pause après 7 jours sans activité (votre activité quotidienne l'évite).

## 2. Architecture
```
Téléphone du livreur (PWA)                    Supabase (gratuit)                              Navigateurs
───────────────────────────                  ─────────────────────────────                    ───────────────────────────
GPS (watchPosition)                           push_driver_position()  ─┐                       Direction : « Carte en direct »
 └─ envoi si ≥ 25 m (max 1/8 s)  ───────────▶  driver_locations (1 ligne/livreur)  ── Realtime ─▶  livreurs bougent en direct
    et au moins toutes les 30 s                 └─ déclencheur → driver_location_points (trace)    + get_live_map toutes les 30 s
 └─ écran maintenu allumé                       get_live_map()        (direction seulement)
 └─ renvoi au retour du réseau                  get_public_tracking() (numéro + téléphone) ◀──── Client : commande.html
                                                pg_cron (nuit) : trace > 30 j effacée,          interroge toutes les 10 s
Carte de tournée : Leaflet + OSM                 partage oublié (> 6 h) arrêté                    (60 s avant le départ)
Itinéraire : lien Google Maps
```

## 3. Base Supabase (migration additive `supabase/myra_v56_suivi_gps.sql`, rejouable)
Aucune table supprimée, aucune donnée effacée, aucun secret touché. `update_driver_location` et `get_public_order` (V48) ne sont pas modifiées.

| Élément | Rôle |
|---|---|
| `driver_locations` + colonnes `speed`, `heading` | Dernière position de chaque livreur (existait), avec vitesse et direction. |
| Nouvelle table `driver_location_points` | Trace du trajet, remplie **uniquement par un déclencheur** : un point au plus toutes les 5 s, un par minute à l'arrêt (< 10 m). |
| `shop_settings.shop_lat / shop_lng` | Position de la boutique (contrôle : coordonnées au Congo). |
| `push_driver_position(lat, lng, précision, vitesse, cap)` | Envoi du livreur : membre actif de l'équipe, position au Congo, position imprécise (> 1,5 km) ignorée, cadence limitée (3 s). |
| `get_live_map(minutes_de_trace)` | Carte de la direction : livreurs, traces (500 points max.), commandes à livrer, boutique. |
| `get_public_tracking(numéro, téléphone)` | Suivi du client : même contrôle que `get_public_order` (8 derniers chiffres du téléphone). |
| Tâche pg_cron `myra-gps-menage` (3 h 40) | Efface les points de plus de 30 jours ; coupe un partage oublié depuis plus de 6 h. |
| Publication `supabase_realtime` | `driver_locations` ajoutée (les règles RLS s'appliquent aussi au temps réel). |

## 4. Sécurité (RLS) et vie privée
| Qui | Positions des livreurs | Traces | Carte en direct | Suivi client |
|---|---|---|---|---|
| Propriétaire, administrateur, gérant, vendeur | toutes | toutes | oui | — |
| Livreur et autres membres | **la sienne seulement** | la sienne | refusée | — |
| Client (anonyme) | jamais directement | jamais | refusée | position du livreur **seulement** pendant que **sa** commande est « En route » et que le livreur partage (moins de 20 min) |

- **Règle modifiée (justification)** : avant, tout livreur pouvait lire la position de tous les autres livreurs. Avec le temps
  réel, il l'aurait reçue en direct. Elle est remplacée par « direction = toutes, autres = la sienne ». L'écriture
  (propriétaire, administrateur) ne change pas, et aucun écran ne lisait cette table directement.
- Le client ne reçoit **jamais la trace** du livreur (elle montrerait les adresses des autres clients), ni la position de la
  boutique pour une livraison (seulement pour un retrait, dont l'adresse lui est déjà donnée).
- Le livreur choisit quand il partage (« Activer » / « Arrêter ») ; « Je pars » l'active pour la durée de la livraison ; après
  la dernière livraison, l'application propose de l'arrêter ; un partage oublié est coupé la nuit.
- Aucune clé secrète dans le navigateur ; aucune donnée personnelle envoyée à OpenStreetMap (seules les tuiles de carte sont
  demandées, comme pour n'importe quel site).

Résultats du test sur la vraie base (transaction annulée) : envoi accepté puis « trop tôt » à la 2ᵉ seconde, position imprécise
ignorée, position hors Congo refusée ; le livreur ne voit que sa ligne, ne peut ni écrire les traces ni ouvrir la carte de la
direction ; la direction voit tout ; le client voit le livreur (distance 4,0 km, arrivée ≈ 19 min), pas avec un mauvais
téléphone, plus du tout après l'arrêt du partage ; l'anonyme ne peut rien lire ni envoyer ; l'ancienne fonction V48 reste
compatible ; tâche de nuit et temps réel en place. Fichier de test : `supabase/tests/v56_suivi_gps_test.sql`.

## 5. Les trois interfaces
**Livreur — écran Livraisons**
- « Activer » : position envoyée quand il bouge d'au moins 25 m (au plus toutes les 8 s) et au moins toutes les 30 s ;
  affichage de l'heure d'envoi et de la précision ; l'écran reste allumé (si le téléphone le permet) ; renvoi automatique
  quand le réseau revient ; reprise automatique après un rechargement si la localisation est déjà autorisée.
- Bouton « Carte » : ses arrêts numérotés dans l'ordre de la tournée conseillée et sa position ; un point → « Itinéraire »
  (Google Maps, depuis sa position) et « Appeler ».
- « Je pars » active le partage ; la dernière livraison terminée propose de l'arrêter.

**Direction — nouveau menu « Carte en direct » (Gestion commerciale)**
- Livreurs en direct (moto, direction, trace colorée, vitesse, commandes en route), commandes à livrer (position exacte),
  boutique ; liste des livreurs (appel, centrer) et des commandes.
- Commande sans position : bouton WhatsApp « Position » qui envoie au client le lien de sa page de suivi pour partager sa position.
- « Placer la boutique » : votre position actuelle ou un clic sur la carte.
- Trace : 30 min, 2 h, 8 h ou sans trace.
- Gérant et vendeur : la page est autorisée côté base ; pour l'afficher dans leur menu, cochez « Carte en direct » dans
  Administration › Droits par rôle (rien n'a été coché à votre place).

**Client — page « Suivre ma commande » (commande.html)**
- Pendant « En route » : carte avec la moto du livreur et son adresse, « Arrivée estimée dans ≈ X min », distance, heure de la
  dernière position ; actualisation toutes les 10 s, en pause quand la page est cachée ; « tout près de chez vous » à moins de 200 m.
- Avant le départ : la page se met à jour toute seule quand la commande part en livraison.
- Retrait sur place : carte de la boutique et itinéraire.

## 6. Limites honnêtes
- **Application web (PWA)** : le suivi continue écran allumé, application ouverte. Si le livreur verrouille son téléphone ou
  ferme l'application, les positions s'arrêtent (le client voit « position mise à jour il y a X min », masquée après 20 min).
  Un suivi en arrière-plan exigerait une application Android native — pas nécessaire pour démarrer.
- L'heure d'arrivée est une **estimation** (distance à vol d'oiseau × 1,35 à 18 km/h), pas un calcul d'itinéraire.
- OpenStreetMap est un service bénévole sans garantie de disponibilité ; si les tuiles ne chargent pas, un message l'indique et
  les positions restent à jour.
- La précision dépend du téléphone (souvent 5 à 30 m dehors).

## 7. Fichiers
- Nouveau : `supabase/myra_v56_suivi_gps.sql`, `supabase/tests/v56_suivi_gps_test.sql`, `js/map-kit.js`, `css/map.css`,
  `js/ext/carte.js`, `vendor/leaflet-1.9.4/` (Leaflet + licence), `tests/e2e/v56.test.js`.
- Modifié : `js/ext/livraisons.js` (envoi GPS, carte de tournée), `js/public/suivi.js` (carte en direct), `commande.html`,
  `index.html` (scripts), `js/config.js` (`MAP_TILES`), `vercel.json` (CSP `img-src` : `https://tile.openstreetmap.org`
  pour l'application et le suivi), `sw.js` (cache v45), `tests/e2e/screens.js` (fonctions simulées, tuiles locales).

## 8. Tests
- `tests/e2e/v56.test.js` : **38/38** avec la vraie CSP de `vercel.json`, position GPS simulée, aucune tuile téléchargée chez
  OpenStreetMap pendant les tests.
- Non-régression : les 22 suites existantes réussissent (848/848 vérifications : audit, boutique, documents, en-têtes,
  marque, notifications, v29 à v54).
- Base réelle, après application de la migration (9 décembre 2026) : test `supabase/tests/v56_suivi_gps_test.sql`
  (annulé à la fin) — 24 contrôles conformes : envoi accepté puis limité (trop tôt, imprécis, hors Congo), livreur limité
  à sa propre position, carte de la direction refusée au livreur et aux visiteurs, suivi client avec position, distance
  (4 km) et arrivée estimée (19 min), mauvais téléphone refusé, trace à l'arrêt non enregistrée, position masquée au
  client dès l'arrêt du partage, temps réel et tâche de nuit actifs. Vérifié ensuite : rien n'a été conservé.

## 9. Pour passer en production (sur votre validation)
1. Appliquer `supabase/myra_v56_suivi_gps.sql` (une seule fois ; rejouable sans risque).
2. Déployer la version en production sur Vercel (même adresse).
3. Sur le téléphone du livreur : ouvrir l'application, Livraisons › « Activer », autoriser la localisation « pendant l'utilisation ».
4. Dans Carte en direct : « Placer la boutique ».
