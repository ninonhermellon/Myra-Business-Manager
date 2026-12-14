# Sauvegardes et restauration, LSM Business Manager

Mise à jour : 14 décembre 2026 (audit technique, point 04).

## 1. Ce qui existe aujourd'hui (état vérifié)

| Niveau | Où | Fréquence | Durée de conservation | État |
|---|---|---|---|---|
| A. Sauvegarde interne (copie des tables dans la base) | Supabase, table `private.myra_backups` | Chaque nuit à 01 h 15 (tâche `myra-sauvegarde-nuit`) + bouton « Sauvegarder maintenant » | 30 jours | **Active** |
| B. Sauvegardes automatiques Supabase | Supabase | Quotidienne | 7 jours | **Inactive** : le projet est sur l'offre gratuite (Free), qui n'en comprend pas. Disponible à partir de l'offre Pro. |
| C. Sauvegarde hors site chiffrée (base + fichiers) | GitHub Actions (`.github/workflows/sauvegarde.yml`) | Chaque nuit à 01 h 35 + bouton « Run workflow » | 30 jours | **Prête, pas encore active** (voir § 2) |

Le niveau A protège contre une erreur de saisie ou une suppression (on restaure une table depuis l'écran
**Sauvegardes**). Il ne protège pas contre la perte du projet Supabase lui-même : la copie est dans la même base.
Il couvre 83 tables. Les tables de paiement (SasPay, liens de paiement) et les jetons d'accès en sont exclus
volontairement : on ne restaure jamais un paiement par une copie.

Le niveau C est la vraie copie de secours : une archive chiffrée, stockée hors de Supabase, qui contient toute la
base (structure, données, comptes de l'équipe, droits, fonctions, règles RLS, tâches planifiées) et les fichiers
(photos des produits, avatars, photos de livraison).

## 2. Activer la sauvegarde hors site (actions de la propriétaire)

Il faut un accès que l'assistant n'a pas : le mot de passe de la base et les réglages du dépôt GitHub.

1. **Chaîne de connexion** : Supabase, projet `fvpvfmlmszcoyhjlgago`, bouton **Connect**, onglet **Session pooler**.
   Copier l'adresse (elle commence par `postgresql://postgres.fvpvfmlmszcoyhjlgago:`), remplacer `[YOUR-PASSWORD]`
   par le mot de passe de la base. Si vous ne l'avez plus : **Database > Settings > Reset database password**
   (aucune fonction du projet n'utilise ce mot de passe : les fonctions serveur passent par leurs propres clés).
2. **Phrase de chiffrement** : choisir une phrase d'au moins 20 caractères (par exemple 5 ou 6 mots au hasard).
   La noter sur papier et dans un gestionnaire de mots de passe. **Sans elle, les archives sont illisibles, y compris
   pour vous.**
3. GitHub, dépôt du projet, **Settings > Secrets and variables > Actions > New repository secret** :
   - `SUPABASE_DB_URL` = la chaîne de l'étape 1 ;
   - `BACKUP_PASSPHRASE` = la phrase de l'étape 2 ;
   - `SUPABASE_SERVICE_ROLE_KEY` (facultatif) = clé secrète du projet (Supabase, **Settings > API Keys**). Elle n'est
     utile que pour les photos de livraison (compartiment privé, vide aujourd'hui). Sans elle, ces photos sont
     ignorées et le journal le signale.
4. Mettre la branche de travail sur la branche principale du dépôt (GitHub ne lance les tâches planifiées que depuis
   elle).
5. **Actions > Sauvegarde hors site > Run workflow** pour un premier essai. Résultat attendu : coche verte, une
   archive `myra-sauvegarde-AAAA-MM-JJ_HHMM` dans la section **Artifacts** du passage.

En cas d'échec d'une sauvegarde planifiée, GitHub envoie un e-mail. Pour un dépôt public, GitHub suspend les tâches
planifiées après 60 jours sans activité sur le dépôt : un e-mail prévient avant, et un clic suffit pour les relancer.

Le dépôt est aujourd'hui public : les journaux des sauvegardes le sont aussi. Le workflow n'y écrit que des tailles
et des nombres, jamais de nom de fichier, de donnée ou de clé, et l'archive est chiffrée (AES-256) avant d'être
déposée. Rendre le dépôt privé reste recommandé.

## 3. Ce que contient une archive

Après déchiffrement, le dossier `myra-sauvegarde-AAAA-MM-JJ_HHMM/` contient :

| Fichier | Contenu |
|---|---|
| `base/roles.sql` | Rôles personnalisés de la base |
| `base/schema.sql` | Structure : tables, fonctions, déclencheurs, règles RLS, droits |
| `base/data.sql` | Toutes les données, y compris les comptes de l'équipe (`auth.users`) |
| `base/history_schema.sql`, `base/history_data.sql` | Historique des migrations appliquées |
| `base/cron.sql` | Les 12 tâches planifiées (`cron.schedule(...)`), à rejouer après restauration |
| `fichiers/<compartiment>/...` | Photos des produits, avatars, photos de livraison |
| `fichiers/manifest.json`, `fichiers/buckets.json` | Liste des fichiers (taille, empreinte SHA-256) et réglages des compartiments |
| `SHA256SUMS`, `INFO.txt` | Empreintes de contrôle, date, commit |

Pas dans l'archive : les clés et secrets des fonctions serveur (SasPay, WhatsApp, Groq…), les réglages
d'authentification (e-mails, durée de session), le code des fonctions serveur (il est dans le dépôt,
`supabase/functions/`). Le site lui-même (Vercel) est entièrement dans le dépôt.

## 4. Restaurer

### 4.1 Une table effacée ou abîmée (cas courant) : depuis l'application

Application, menu **Sauvegardes** (réservé à la propriétaire) : choisir la sauvegarde de la date voulue, puis
**Restaurer** sur la table concernée. Les autres tables ne bougent pas.

### 4.2 Projet perdu ou base inutilisable : depuis l'archive hors site

À faire sur un ordinateur avec `gpg`, `psql` (PostgreSQL 15 ou plus) et Node.js 18 ou plus.

1. **Télécharger** l'archive (GitHub, **Actions**, passage du jour voulu, **Artifacts**), puis la décompresser
   (GitHub la livre dans un .zip).
2. **Déchiffrer et vérifier** :
   ```sh
   gpg -d myra-sauvegarde-AAAA-MM-JJ_HHMM.tar.gz.gpg | tar -xzf -
   cd myra-sauvegarde-AAAA-MM-JJ_HHMM
   sha256sum -c SHA256SUMS
   ```
   (`gpg` demande la phrase de chiffrement.)
3. **Nouveau projet Supabase** (ou projet existant vidé, jamais celui de production sans vérification) : activer les
   extensions utilisées (`pgcrypto`, `uuid-ossp`, `pg_net`, `pg_cron`, `pg_stat_statements`, `supabase_vault`),
   puis récupérer sa chaîne **Session pooler** (étape 1 du § 2).
4. **Restaurer la base** (commande de la documentation Supabase, « Backup and Restore using the CLI ») :
   ```sh
   psql \
     --single-transaction \
     --variable ON_ERROR_STOP=1 \
     --file base/roles.sql \
     --file base/schema.sql \
     --command 'SET session_replication_role = replica' \
     --file base/data.sql \
     --dbname "postgresql://postgres.NOUVEAU_PROJET:MOT_DE_PASSE@...pooler.supabase.com:5432/postgres"
   ```
   `session_replication_role = replica` désactive les déclencheurs pendant l'import : les ventes ne sont pas
   recomptées, le stock n'est pas décrémenté une seconde fois. Tout se fait en une seule transaction : en cas
   d'erreur, rien n'est écrit.
   Puis l'historique des migrations et les tâches planifiées :
   ```sh
   psql --single-transaction -v ON_ERROR_STOP=1 -f base/history_schema.sql -f base/history_data.sql -d "..."
   psql -v ON_ERROR_STOP=1 -f base/cron.sql -d "..."
   ```
5. **Remettre les fichiers** :
   ```sh
   SUPABASE_URL=https://NOUVEAU_PROJET.supabase.co SUPABASE_SERVICE_ROLE_KEY=cle_secrete_du_nouveau_projet \
     node tools/restore-storage.js chemin/vers/myra-sauvegarde-AAAA-MM-JJ_HHMM/fichiers
   ```
   Le script recrée les compartiments manquants (`myra-products`, `myra-avatars` publics, `myra-deliveries` privé)
   avec les réglages de `buckets.json`, vérifie l'empreinte de chaque fichier puis le dépose. Il ne remplace jamais
   un fichier déjà présent et ne supprime rien : on peut le relancer sans risque. Sans ordinateur, on peut aussi
   déposer les dossiers `fichiers/<compartiment>/` à la main depuis le tableau de bord (**Storage**).
6. **Brancher le site** : dans `js/config.js`, mettre l'adresse et la clé publique (« publishable ») du nouveau
   projet, redéployer sur Vercel ; remettre les secrets des fonctions serveur (Supabase, **Edge Functions >
   Secrets**) et redéployer les fonctions (`supabase/functions/`).
7. **Contrôler** : connexion de la propriétaire, dernière vente, dernière commande en ligne, catalogue de la boutique.
   Les membres de l'équipe gardent leur mot de passe ; ils doivent seulement se reconnecter.

Si des avertissements `supabase_admin` ou `cli_login_postgres` apparaissent à l'étape 4, la documentation Supabase
indique les lignes à commenter dans `schema.sql` ou `roles.sql` (section « Troubleshooting notes »).

## 5. Ce qui a été testé

- Chaîne complète sur une base PostgreSQL 16 de test (données fictives, aucune donnée réelle) : export, contrôles
  du workflow, chiffrement (le bloc du workflow exécuté tel quel), archive illisible sans la phrase, refus d'une
  mauvaise phrase, déchiffrement, empreintes SHA-256, restauration par la commande ci-dessus dans une base vide :
  mêmes nombres de clients, ventes, paiements, commandes, mêmes montants, accents intacts, règles RLS présentes,
  déclencheur non rejoué, compteurs repris au bon numéro.
- Copie des fichiers (`tools/backup-storage.js`) contre un faux service Storage : fichiers publics copiés, fichiers
  privés ignorés sans clé et copiés avec, mauvaise clé signalée en échec, nom de fichier piégé (`../`) refusé,
  liste vide acceptée.
- Remise en place des fichiers (`tools/restore-storage.js`) contre un faux service Storage : compartiments
  manquants créés avec leurs réglages, fichiers déposés, fichier déjà présent jamais remplacé, second passage sans
  effet, fichier altéré (empreinte fausse) refusé.

Non testé faute d'accès : l'exécution réelle sur GitHub Actions contre la base de production (il faut les secrets
du § 2). Le premier « Run workflow » fait ce test ; le résultat attendu est décrit au § 2, étape 5.

## 6. Test de restauration conseillé

Une fois par trimestre : télécharger la dernière archive, la déchiffrer et vérifier `sha256sum -c SHA256SUMS`. Une
fois par an : restaurer dans un projet Supabase gratuit de test (§ 4.2), puis le supprimer.
