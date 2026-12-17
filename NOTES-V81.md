# V81 : rubrique Finances façon appli bancaire

- Nouveau js/ext/finances.js : la rubrique Finances (js/app.js renderFinances) passe par window.MyraFinances ; l'ancienne vue reste en secours.
- Carte de solde verte (somme des soldes des comptes), entrées et sorties de l'exercice, œil pour masquer les montants (gardé sur l'appareil).
- Boutons ronds : Encaisser, Dépense, Comptes, Devis, Rapports (selon les droits du rôle).
- Comptes en défilement horizontal, chiffres clés (ventes encaissées ce mois, dépenses de l'exercice, reste à encaisser).
- Graphique Évolution : entrées (aire verte) et sorties (ligne or en pointillés) par Semaine, Mois (30 jours), Trimestre (13 semaines), Année ; bulle au survol ou au toucher ; tableau des valeurs.
- Activité : mouvements de caisse du plus récent au plus ancien, 8 puis Tout voir ; reçu détaillé façon ticket (encaissement, dépense, apport, écart), mouvement précédent et suivant, imprimer le reçu, voir la vente ou la dépense.
- Où va l'argent : dépenses de l'exercice par catégorie avec anneau de part. Indicateurs : ventes encaissées, sorties couvertes par les ventes, devis acceptés (seulement s'il y a des devis).
- Lecture seule ; aucun chiffre estimé. Catégories enregistrées avec « & » affichées avec « et ».
- sw.js v75. Essais : tests/unit/v81.unit.js (31/31).
