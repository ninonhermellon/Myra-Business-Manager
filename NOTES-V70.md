# LSM Business Manager V70 : nouveau pied de page du site public

Demande (15 décembre 2026) : appliquer au site le dernier des modèles de pied de page envoyés en capture.

| Où | Changement |
|---|---|
| Boutique, page Marinade, pages clients (suivi, avis, espace client, paiement, reçu, documents, pages légales) | Pied de page sur le modèle choisi : logo et coordonnées réelles en haut à gauche (adresse, téléphone, WhatsApp, mail, horaires, venus du catalogue), trois colonnes de liens, inscription à la lettre d’information, puis un filet, le copyright à gauche et les réseaux sociaux à droite. |
| Couleurs | Fond vert très clair, titres et liens vert profond, boutons et icônes des réseaux en vert ; l’or ne sert qu’au petit filet sous les titres et au survol des réseaux. Contrastes AA vérifiés. |
| Téléphone | Les colonnes s’empilent : coordonnées, puis deux colonnes de liens côte à côte, les informations légales, la lettre, puis les réseaux au dessus du copyright. |
| Liens | Les liens vers « Avis clients » et « Questions fréquentes » se masquent quand ces sections sont masquées sur la boutique. |
| Lettre d’information | Champ mail et bouton « S’inscrire » (js/public/newsletter.js). L’adresse passe par la fonction `subscribe_newsletter` (contrôle du format, anti abus V65, aucune lecture possible depuis le site). |
| Gestion, Boutique en ligne | Carte « Lettre d’information » : liste des inscrits, copie des adresses, retrait d’une adresse. Visible par la propriétaire, l’administration et la gérance. |
| Confidentialité | Section « Lettre d’information » et durée de conservation. |
| Base | Migration `supabase/myra_v70_lettre_info.sql` (table `newsletter_subscribers`, fonction `subscribe_newsletter`). Retour arrière : `supabase/myra_v70_rollback.sql`. |
| Cache | `sw.js` en `v58`. |
