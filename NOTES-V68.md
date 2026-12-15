# LSM Business Manager V68 : exercice comptable OHADA

Demande (15 décembre 2026) : l'exercice comptable va du 1er janvier au 31 décembre. Chaque 31 décembre, l'application passe à la nouvelle année avec une nouvelle base financière, en reportant le total en caisse de l'année précédente.

## Ce qui se passe chaque nuit du 31 décembre au 1er janvier
| Moment | Effet |
|---|---|
| 1er janvier, 00 h 01 (Brazzaville) | L'exercice de la nouvelle année s'ouvre tout seul (tâche planifiée `myra-exercice-passage`, chaque nuit, sans effet les autres jours). |
| Même moment | Les totaux de l'année repartent de zéro (Finances, Trésorerie, Comptabilité, Exercices comptables). |
| Même moment | Le solde de chaque compte (caisse, MTN MoMo, Airtel Money, banque) au 31 décembre devient le solde reporté de la nouvelle année. Les soldes eux mêmes ne bougent pas : rien n'est remis à zéro dans la caisse. |
| Même moment | L'année qui s'achève est clôturée et verrouillée automatiquement (choix de la propriétaire le 15/12/2026) : chiffres et écritures « À nouveau » figés. Une notification est envoyée au propriétaire. |
| Secours | Si la clôture de nuit échoue, l'année passe « en clôture » et le propriétaire ou un administrateur peut la clôturer avec le bouton « Clôturer » dans Exercices comptables. |

## Verrou d'un exercice clôturé
Plus aucune opération datée de l'année clôturée ne peut être ajoutée, modifiée ou supprimée : mouvements de caisse, paiements, dépenses, ventes, retours, écritures manuelles, bulletins de paie, achats reçus. Une vente à crédit d'une année clôturée reste encaissable l'année suivante. Le message affiché : « L'exercice 2026 est clôturé : cette opération est datée du 28/12/2026. Enregistrez une correction sur l'exercice en cours. »

## Comptabilité
| Point | Choix |
|---|---|
| Écritures « À nouveau » | Au 1er janvier, journal AN : solde de chaque compte de bilan (classes 1 à 5) au 31 décembre, et résultat cumulé en 121 Report à nouveau. Montrées quand la période commence un 1er janvier. Figées à la clôture définitive. |
| Périodes | « Cette année » et « Année dernière » deviennent « Exercice 2027 » et « Exercice 2026 ». |
| Résultat et bilan | Calculés depuis le 1er janvier de l'exercice, écritures AN comprises ; le passif montre « Résultat de l'exercice ». |
| TVA | Ne compte jamais les reports à nouveau. |
| Factures | Déjà numérotées par année (FAC-2027-00001 au premier janvier), inchangé. |

## Fichiers
| Fichier | Rôle |
|---|---|
| `supabase/myra_v68_exercice_ohada.sql` | Table `fiscal_years`, verrou, journal AN, passage automatique, `get_fiscal_year`, `close_fiscal_year`, droits de la page pour comptabilité et gérance. |
| `supabase/myra_v68_rollback.sql` | Retour arrière complet. |
| `js/ext/exercice.js` | Page « Exercices comptables » (Suivi financier), bandeau d'exercice. |
| `js/ext/tresorerie.js`, `js/app.js`, `js/ext/compta.js` | Bandeau dans Trésorerie et Finances, totaux de l'exercice, périodes et bilan par exercice. |
| `tests/unit/v68.unit.js` | 22 vérifications dans jsdom. |
| `sw.js` | Cache `v56`. |

## Essais
Copie locale des données financières (PostgreSQL 16) : passage simulé au 1er janvier 2027 avec clôture et verrou automatiques, ouverture de l'écran par un gérant avant la tâche de nuit (sans effet), encaissement en 2027 d'une vente à crédit de 2026, verrou (7 refus attendus), droits par rôle, journal inchangé avant et après la migration, retour arrière puis réapplication.
