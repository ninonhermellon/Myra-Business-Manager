# V83 : comptes de trésorerie complets et mouvements cliquables

- Trésorerie : créer, voir, modifier et supprimer un compte (bouton Modifier et Supprimer dans le détail du compte).
- Types : Espèces, Mobile Money, Carte prépayée, Banque. Mobile Money : opérateur (MTN MoMo, Airtel Money ou autre) et numéro de téléphone obligatoire. Carte prépayée : réseau (Visa, Mastercard, autre) et 4 derniers chiffres seulement ; le numéro complet n'est jamais enregistré.
- Plusieurs comptes MTN MoMo ou Airtel Money possibles : un compte « par défaut » par opérateur reçoit les paiements automatiques ; la fenêtre d'encaissement propose de choisir le compte quand il y en a plusieurs.
- Suppression : seulement un compte sans mouvement et à 0 FCFA ; sinon on propose de le désactiver. La Caisse principale ne se supprime pas et garde son nom.
- Mouvements cliquables : reçu détaillé (même reçu que Finances) avec « Voir la vente » ou « Voir la dépense ».
- Base : supabase/myra_v83_comptes.sql (colonnes phone_number, account_last4, card_network, is_default ; type prepaid_card ; routage des paiements par compte par défaut ; register_sale_payment garde le compte choisi s'il correspond au mode de paiement). Retour arrière : myra_v83_rollback.sql et myra_v83_register_sale_payment_avant.sql.
- sw.js v77.
