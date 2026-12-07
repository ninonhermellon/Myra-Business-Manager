# LSM Business Manager — V53 : taper le nom du client (commandes WhatsApp)

Demande : « Permets-moi de saisir manuellement le nom du client, et s'il est saisi manuellement il doit quand même être
enregistré dans la base de données. »

## Ce qui change
Dans **Nouvelle commande client**, **Nouvelle vente** et la **Caisse rapide**, le champ « Client » n'est plus une
longue liste à faire défiler. C'est une case où l'on **tape le nom** :

| Ce que vous tapez | Ce qui se passe |
|---|---|
| Rien | « Client comptant », comme avant. |
| Le début d'un nom connu | La liste propose vos clients (nom · téléphone) : touchez le bon. Vous voyez « Client enregistré ». Son adresse est reprise pour la livraison. |
| Un nom connu, écrit autrement (majuscules, espaces) | Le client existant est reconnu : **pas de doublon**. |
| Un nom nouveau | « **Nouveau client** : il sera ajouté à vos clients à l'enregistrement ». Un champ **Téléphone (facultatif)** apparaît. |
| Un nom nouveau + un téléphone déjà connu | « Ce numéro est déjà celui de … : sa fiche client sera utilisée ». Le numéro peut être écrit avec ou sans +242 ou espaces. |
| Un nom porté par plusieurs clients | On vous demande de choisir le bon dans la liste, où chacun apparaît avec son téléphone. Rien n'est enregistré avant. |

À l'enregistrement de la commande ou de la vente, **la fiche du nouveau client est créée dans la base**, puis la
commande ou la vente est enregistrée à son nom. Un message le confirme : « Fiche client créée : … ». La fiche contient :
- le nom, et le téléphone s'il est saisi ;
- l'adresse de livraison, s'il y en a une ;
- une note, par exemple « Client ajouté depuis « Nouvelle commande » le 04/12/2026 ».

Le client apparaît ensuite dans **Clients** et dans les suggestions, et vous pouvez compléter sa fiche à tout moment.

Une vente à crédit est maintenant possible pour un client tapé à la main : sa fiche est créée d'abord.

## Sans Internet
La fiche du nouveau client est gardée sur l'appareil avec la vente ou la commande. Au retour d'Internet, elle est
envoyée **en premier**, puis la vente ou la commande. Le client saisi hors connexion est aussi proposé pour les
commandes suivantes sur l'appareil : il n'est pas créé deux fois.

## Base de données
Aucune migration et aucune règle d'accès modifiée. Les rôles qui enregistrent des ventes et des commandes (direction,
gérant, vente) ont déjà le droit d'ajouter des clients.

## Au passage (caisse rapide)
Le message « Hors connexion : chaque vente est gardée sur cet appareil… » s'affichait sur la caisse rapide même avec
Internet. Il n'apparaît plus qu'en cas de vraie coupure.

## Tests
`node tests/e2e/v53.test.js` : **37 vérifications**.
- Commande, vente (comptant et crédit) et caisse rapide avec un nom tapé : fiche créée avant la vente ou la commande.
- Pas de doublon : même nom écrit autrement, téléphone déjà connu, homonymes.
- Sans Internet : fiche gardée sur l'appareil, envoyée avant la vente et la commande.
- Affichage sur téléphone (390 px), et bandeau hors connexion de la caisse masqué quand on est en ligne.

`v29` et `v42` choisissent maintenant le client en tapant son nom.
