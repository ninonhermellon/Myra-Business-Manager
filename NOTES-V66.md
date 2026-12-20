# V66 : Gestion du personnel (comptes, rôles, import et création en masse)

## Pourquoi la limite des « 10 utilisateurs »
Ce n'est pas une limite du nombre de comptes de Supabase. La création depuis le tableau de bord Supabase passe
par des invitations et des e-mails de confirmation, et l'envoi d'e-mails intégré de Supabase est très limité
(quelques messages par heure). La V66 crée les comptes **sans e-mail**, par l'API Admin officielle de Supabase Auth
(`auth.admin.createUser` avec `email_confirm: true`), depuis une fonction serveur sécurisée : plus de limite pratique
(500 comptes créés en 44 secondes en test).

## Ce qui change pour l'utilisatrice
* Nouvelle rubrique **GESTION DU PERSONNEL** (super administrateur et administrateurs) :
  tableau des collaborateurs, recherche (nom, matricule, téléphone, poste), filtres (rôle, département, site, statut),
  indicateurs (employés, comptes actifs, suspendus, sans accès, comptes créés),
  boutons « Ajouter un employé », « Importer des employés » (Excel .xlsx ou CSV, modèle fourni),
  « Créer les comptes en masse », « Exporter la liste », et par ligne : modifier, réinitialiser le mot de passe,
  suspendre / réactiver, désactiver (départ), créer le compte d'une fiche existante. Onglets « Rôles » et
  « Historique des imports » (reprise des échecs).
* **Identifiants générés** : `prenom.nom` (homonymes numérotés `prenom.nom2`…), **mot de passe provisoire** de
  12 caractères affiché une seule fois (copie, WhatsApp, ou fichier CSV pour un lot). À la première connexion,
  la personne choisit son propre mot de passe.
* Écran de connexion : « E-mail ou identifiant ». Un collaborateur sans e-mail se connecte avec `prenom.nom`.
* **Rôles** : Super administrateur, Administrateur, Responsable de site, Gérant, Caissier, Cuisinier, Livreur, Agent
  (+ Gestionnaire de stock et Comptable déjà existants). Le super administrateur peut créer ses propres rôles
  (ex. Pâtissier) et choisir leur niveau d'accès ; les écrans visibles se règlent dans « Droits par rôle ».
* Clients : rien ne change. Le menu se consulte et les commandes se passent **sans compte** ; le client retrouve
  son historique par son lien « Espace client » (envoyé par WhatsApp). Voir « Points à décider ».

## Choix techniques (sans doublon de tables)
| Demandé | Réalisé avec l'existant |
|---|---|
| table `utilisateurs` | `profiles` (déjà 1 ligne par compte, liée à `auth.users`) + colonnes `job_role`, `account_status`, `login`, `must_change_password`, `status_changed_at`, `status_reason` ; photo = `avatar_url` ; dernière connexion = `auth.users.last_sign_in_at` |
| table `employes` | `employees` (déjà utilisée par la paie, les présences, les contrats) + `first_name`, `last_name`, `email`, `matricule` (LSM-0001…), `department`, `site_id`, `contract_type`, `work_status`, `departed_at`, `photo_url`, `updated_at`, `created_by` ; lien compte = `profile_id` |
| sites | `stock_locations` (lieux déjà gérés dans l'app) |
| rôles et permissions | nouvelle table `staff_roles` + `role_permissions` existante |
| historique | `audit_logs` existant (nouvelles actions : création, réinitialisation, suspension…) |
| suivi des lots | nouvelles tables `staff_import_batches`, `staff_import_rows` (aucun mot de passe enregistré) |

Aucun mot de passe n'est stocké par l'application : Supabase Auth les garde chiffrés. Pas d'authentification parallèle.
Les 342 règles d'accès de la base ne bougent pas : chaque rôle métier repose sur un des 8 rôles d'accès existants
(`profiles.role`, lu par `private.current_staff_role()`, double authentification comprise), tenu à jour automatiquement.

## Sécurité
* Clé `service_role` uniquement dans la fonction serveur (variable d'environnement Supabase), jamais dans le navigateur (vérifié par test).
* La fonction vérifie le rôle de l'appelant **par la base** (compte actif + 2FA) avant chaque opération.
* Déclencheur `myra_profile_guard` : personne ne peut changer son propre rôle ni son état ; seul le super administrateur
  nomme ou modifie un administrateur ; un simple utilisateur ne peut pas se créer un compte administrateur ;
  il reste toujours un super administrateur actif.
* Suspension et départ : connexion bloquée par Supabase Auth (bannissement) **et** droits coupés immédiatement dans la base,
  même sur un appareil déjà connecté.
* Remise maximale, suppression et coûts suivent désormais les réglages du rôle métier.
* Journal : chaque création, réinitialisation, suspension, réactivation, désactivation est tracée au nom de l'administrateur.

## Fichiers
* SQL : `supabase/myra_v67_personnel.sql` (rejouable, aucune suppression de table ni de donnée)
* Fonction serveur : `supabase/functions/myra-team/index.ts` (même nom qu'avant, compatible avec l'écran « Utilisateurs »)
* Écran : `js/ext/personnel.js`, `js/ext/personnel-import.js` (lecture CSV / Excel sans bibliothèque), `js/ext/admin.js`, `js/app.js` (connexion par identifiant), `js/config.js`, `index.html`, `css/app.css`, `sw.js` (cache v55)
* Tests : `tests/personnel/` (copie locale de Supabase : `run.sh`)

## Variables d'environnement (fonction myra-team, Supabase › Edge Functions › Secrets)
* `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY` : fournies automatiquement par Supabase.
* `STAFF_LOGIN_DOMAIN` (facultatif, défaut `lsm.invalid`) : domaine des adresses internes des identifiants ; doit être identique à `STAFF_LOGIN_DOMAIN` de `js/config.js`.
* `ALLOWED_ORIGINS` (facultatif) : ex. `https://lessaveursdemyra.vercel.app` pour limiter les appels au site.

## Déploiement (dans cet ordre, avec l'accord de l'utilisatrice)
1. Migration : `supabase/myra_v67_personnel.sql` (apply_migration `myra_v67_personnel`).
   Retour arrière : `supabase/myra_v67_rollback.sql` (testé : retour à l’état d’avant puis nouvelle application, 72/72).
   (La migration s’appelle v67 car le nom « v66 » est déjà pris en production par `myra_v66_mesure_site`.)
2. Fonction : déployer `myra-team` (vérification du jeton activée, comme aujourd'hui).
3. Site : déployer la branche sur Vercel (production).
4. Vérifier : créer un compte d'essai, se connecter avec son identifiant, puis le désactiver.

## Résultats des tests (copie locale de Supabase : vraie base, vraie Auth, vraie fonction)
* Serveur et base : **72/72** (création d'un employé, 50 et 100 employés, import CSV, doublons, reprise des échecs,
  réinitialisation, suspension, réactivation, départ, connexion avec chacun des 10 rôles et vérification des droits,
  rôle personnalisé, remise maximale, garde-fous administrateur, aucune clé secrète).
* Montée en charge : **500 comptes en 44 s** (lots de 20, 1,7 s par lot), 0 échec.
* Navigateur : **45/45** (écran complet, import Excel et CSV, coupure réseau puis reprise, création en masse,
  menu d'actions, export, rôles, connexion par identifiant et choix du mot de passe, téléphone).
* Non-régression (faux Supabase) : équipe 14/14, utilisateurs et droits 52/52, boutique et commande sans compte 36/36,
  V64 80/80, V63 58/58, V58 36/36, V53 37/37, V30 19/19, V29 22/22. Échecs déjà présents en production, sans lien :
  V57 icônes `fa-calendar-check/xmark`, V54 « Suivi d'une commande payée en ligne ».

## Points nécessitant une intervention ou une décision
* **Comptes clients facultatifs** : non ajoutés. L'historique client existe déjà par lien « Espace client ».
  Un vrai compte client (connexion par e-mail ou SMS) demande un service d'envoi d'e-mails ou de SMS
  (le service intégré de Supabase est limité à quelques messages par heure) : à décider.
* Les correctifs en attente (`securite-supabase/myra_v55_securite.sql`, `tests-parcours-vente/corrections-proposees.sql`)
  sont indépendants de la V66 et ne la contredisent pas.
* Sur le Supabase hébergé, vérifier au premier compte créé que le domaine `lsm.invalid` est accepté
  (il l'est en local ; un compte existant `@lsm.cg` montre que les adresses sans boîte réelle passent).
