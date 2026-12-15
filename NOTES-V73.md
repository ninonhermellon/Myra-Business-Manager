# V73 : revue complète de la gestion (15 déc. 2026)

## Corrigé dans l'application (sans toucher la base)
- Tableau de bord, « Entrées vs sorties » : les sorties étaient toujours à 0 FCFA. Elles comptent maintenant l'argent réellement sorti des comptes (dépenses, remboursements, paiements), sans les transferts entre comptes.
- Finances : la carte « Décaissements » (0 FCFA) devient « Sorties d'argent de l'exercice », calculée de la même façon.
- Notifications : les émojis et les « · » des titres et des détails ne s'affichent plus, y compris sur les anciennes notifications.
- Commandes : dans les cartes du haut, le chiffre était collé au libellé ; il passe en dessous.
- Menu latéral : barre de défilement horizontale retirée. Fil d'Ariane et « En ligne » restent sur une ligne.
- Textes : « Être prévenu(e) » remplacé, « · » retirés (pied de page, ventes par moyen de paiement, clients B2B, top produits), « Payées : 7 » avec l'espace, message du tableau de bord mobile clarifié, liste de commandes vide plus claire.
- Service worker v63.

## Préparé pour la base (attend l'accord)
- supabase/myra_v73_textes.sql : 29 fonctions qui écrivent des textes (notifications, notes de commande, libellés du journal) sans émojis, sans « · » et sans signe moins. Retour arrière : myra_v73_textes_rollback.sql. Testé sur une copie locale (application, retour arrière, nouvelle application).
- supabase/myra_v73_securite.sql : retrait de l'ancienne fonction d'avis à 3 paramètres (plus utilisée), photos de profil et produits non listables par tous. Retour arrière : myra_v73_securite_rollback.sql.
