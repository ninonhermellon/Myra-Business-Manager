# V74 : caisse, client des ventes, étiquettes à code barre (15 déc. 2026)

## Caisse rapide (js/ext/caisse-rapide.js)
- Douchette USB ou Bluetooth : un code tapé en rafale suivi de Entrée ajoute le produit, où que soit le curseur (sauf dans un autre champ). Bip de confirmation.
- Bouton « Scanner » : lecture continue par la caméra, chaque pot lu s'ajoute, la fenêtre reste ouverte.
- Code inconnu : la direction peut l'associer à un produit (gardé dans alt_barcodes).
- Panier : quantité modifiable au clavier, suppression d'une ligne, nombre d'articles, sous total, remise, total à payer, montants rapides pour la monnaie, bouton « Encaisser » avec le montant.
- Badge « produits sans code barre » qui mène à la page Étiquettes.

## Client d'une vente, d'une commande, de la caisse (js/ext/client-vente.js)
- Deux onglets : « Client enregistré » (liste avec recherche par nom ou téléphone, flèches et Entrée) et « Nouveau client » (nom, téléphone, adresse ou quartier, adresse électronique).
- Téléphone déjà connu : la fiche existante est utilisée. Même nom sans téléphone : on demande de choisir ou d'ajouter le téléphone.
- Enregistrement en base par save_sale_customer (dédoublonnage par téléphone côté base, champs vides complétés). Hors connexion : fiche gardée sur l'appareil comme avant.
- app.js délègue customerPickerHtml et bindCustomerPicker à ce module (ancien sélecteur gardé en secours).

## Étiquettes à code barre (js/ext/codebarre.js, page labels de js/ext/tracabilite.js)
- Code EAN 13 interne par produit et par format, préfixe 200 (usage interne), attribué par la base, jamais changé.
- Formats : planche A4 de 24 (70 × 37 mm), planche A4 de 65 autocollants (38 × 21 mm), rouleau 50 × 30 mm, imprimante Bluetooth de la caisse (commande EAN 13 de l'imprimante). Départ à l'étiquette n° X pour une planche entamée.
- « Image du code » : PNG à placer une fois dans une maquette existante.
- Dessin EAN 13 vérifié par un lecteur indépendant (zxing) : 6 codes sur 6 relus.

## Base (attend l'accord)
- supabase/myra_v74_codes_clients.sql : products.alt_barcodes, attribution automatique du code, index unique sur barcode, ancien code non EAN gardé dans alt_barcodes, private.myra_phone_key, index téléphone, public.save_sale_customer. Retour arrière : myra_v74_rollback.sql.
- Testée sur PostgreSQL 16 local : rejouable, retour arrière puis nouvelle application, refus des rôles non autorisés, doublon de téléphone, adresse électronique invalide.

## Essais
- tests/unit/v74.unit.js : 41 essais jsdom. Lancer : NODE_PATH=<dossier jsdom> node tests/unit/v74.unit.js .
- Service worker v65.
