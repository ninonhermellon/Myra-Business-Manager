# LSM Business Manager — V42 : frais de livraison automatiques

## Ce que voit le client (boutique en ligne)
- Un bloc **« Nos tarifs de livraison à Brazzaville »** sur l'accueil : Zone A 1 000 FCFA, Zone B 1 500 FCFA, Zone C 2 000 FCFA, et le retrait gratuit.
  « Voir tous les quartiers » affiche la liste complète.
- À la commande, il choisit **Livraison** ou **Je viens la récupérer** :
  - **Livraison** : il choisit son quartier dans la liste (classée par zone). Les frais s'ajoutent tout seuls, et le total est mis à jour.
    Si son quartier n'est pas dans la liste : « Autre quartier ». La commande passe, et vous confirmez les frais par téléphone (une note l'indique).
  - **Retrait** : pas d'adresse demandée, pas de frais, paiement « au retrait ». L'adresse de retrait est affichée.
- Le serveur refait toujours le calcul : un client ne peut pas modifier les frais.
- La « livraison offerte dès X FCFA » continue de fonctionner.
- Le suivi de commande affiche « Retrait sur place » et l'étape « Récupérée » au lieu de « En livraison ».

## Dans l'application (Commandes › Nouvelle commande)
- Champ **Livraison ou retrait**.
- Quand vous choisissez le client, son adresse est reprise et le **quartier est reconnu automatiquement** dans l'adresse (ex. « Talangaï, Brazzaville » → Zone B, 1 500 FCFA).
- Changer de quartier recalcule les frais. Vous pouvez toujours corriger le montant à la main.
- Badge **Retrait** dans la liste des commandes. Les commandes à retirer n'apparaissent pas sur l'écran du livreur.

## Modifier les tarifs (menu Relation client › Zones de livraison)
- Une carte par zone : prix, couleur, délai et quartiers (modifiables). Vous pouvez aussi ajouter une zone D.
- Un quartier ne peut appartenir qu'à une seule zone.
- **Tester un quartier** : tapez un quartier ou une adresse pour voir la zone et le prix. Les accents et majuscules sont ignorés.
- **Retrait sur place** : activer ou désactiver, adresse de retrait (par défaut : l'adresse de l'entreprise), livraison offerte.

## Tests
`node tests/e2e/v42.test.js` : 36 vérifications. Total des 12 suites : 360 réussies. Tests SQL : `supabase/tests/test_v42_local.sql`.
