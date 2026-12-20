# V95 : corrections issues de l'analyse du 20/12/2026

Accord : « Applique toutes les corrections » (20/12/2026, 22 h 15 à Brazzaville).

## Application
- Dates du jour calculées à l'heure locale (numéros de vente et de commande, approvisionnement, exports, notifications, clôtures de caisse) : plus de date de la veille entre minuit et 1 h.
- Boutique : la barre « Commander » montre le total après remise ; la livraison offerte se calcule après remise, comme sur le serveur ; « 1 500 FCFA le pot » ; « Code appliqué : X FCFA de remise ».
- Gestion : un écran de chargement remplace l'écran précédent pendant qu'une page s'ouvre ; onglets de période affichés une seule fois sur ordinateur ; bouton « Installer » rond sur téléphone pour laisser la place au titre ; « ventes » et « dépenses » au bon pluriel ; plus de signe moins devant les sorties dans Finances ; « en cours » sans majuscule dans la liste des exercices.
- Exercices : texte expliquant la nouvelle règle de clôture ; la liste « Avant la clôture » reste affichée quand l'exercice est « en clôture ».

## Base (supabase/myra_v95_corrections.sql, retour arrière myra_v95_rollback.sql)
- place_public_order : livraison offerte si le montant après remise atteint le seuil.
- myra_fy_rollover : pas de verrou automatique s'il reste un inventaire ouvert ou une vente en brouillon datée de l'exercice ; l'exercice passe « en clôture » et une notification prévient.
- search_path fixé sur myra_ean13, myra_is_gtin, myra_phone_key ; index en double audit_logs_user_idx retiré.
- Testé dans une transaction annulée sur la base réelle : 20 pots avec NOEL26 en zone C donnent 2 000 FCFA de livraison, 40 pots avec NOEL26 la livraison offerte, 20 pots sans code la livraison offerte ; passage au 1/1/2027 avec inventaire ouvert donne « en clôture » et 1 notification, puis « clôturé » une fois l'inventaire réglé. Retour arrière vérifié : définitions identiques à l'origine.

## Complément (même soir)
- Bouton retour du téléphone : l’écran précédent restait affiché pendant le chargement de la page demandée. Le défilement n’est maintenant gardé que lorsqu’on recharge la même page (après un enregistrement).
- Cache hors ligne v91.
