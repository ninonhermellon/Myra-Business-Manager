# V82 : Trésorerie, une carte par compte

- Menu Trésorerie (js/ext/tresorerie.js) : chaque compte a sa carte façon carte bancaire, avec son nom et son solde en blanc.
- Caisse principale affichée par défaut, aux couleurs des Saveurs de Myra (vert #054D05 et #033102, touche d'or #E49B12, logo blanc).
- MTN MoMo : carte noire avec jaune MTN et bleu MoMo, logo MoMo. Airtel Money : carte rouge et blanche, logo Airtel Money en blanc.
- Logos dans assets/comptes (tirés des images fournies par le propriétaire).
- Toucher une carte affiche son détail : solde, entrées et sorties de l'exercice, nombre de mouvements, solde de départ, dernier mouvement, dernier rapprochement, actions (apport, retrait, transfert, rapprocher, activer ou désactiver) et les mouvements du compte.
- Sur téléphone, les cartes défilent et le compte affiché suit la carte au centre. Œil pour masquer les montants (même réglage que Finances).
- Lecture seule pour l'affichage ; aucun chiffre estimé. sw.js v76.
