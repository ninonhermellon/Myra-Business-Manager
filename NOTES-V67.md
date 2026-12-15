# LSM Business Manager V67 : palette de marque des Saveurs de Myra

Demande (15 décembre 2026) : appliquer la palette de référence de la marque à l'espace de gestion et aux pages clients.
Construit par dessus la V66 en ligne. Seules les couleurs changent : aucun texte, aucune fonction, aucune modification de la base.

## Palette
| Rôle | Couleur |
|---|---|
| Vert (fonds de marque, en têtes, boutons principaux) | #033102 |
| Vert 2 (survols, succès, accents verts) | #054D05 |
| Or (boutons d'accent, étoiles, mises en avant sur fond vert) | #E49B12 |
| Orange (accents secondaires, survol des boutons or, sorties d'argent) | #F5820B |
| Rouge (alertes, erreurs, actions dangereuses, impayés) | #CA1704 |

## Règles appliquées
| Point | Choix |
|---|---|
| Ancienne marque | #033B02 et #0D4426 deviennent #033102 ; #348907, #155B35, #145A33, #4F6E0A, #71990E deviennent #054D05 ; le jaune et le citron (#F4BE2B, #F9E207, #D5E98F, #84C70E) deviennent l'or ; #DB820A et le survol citron deviennent l'orange ; #D11A05 devient #CA1704. |
| Teintes claires et foncées | Les autres verts, jaunes, oranges et rouges prennent la teinte de la palette en gardant exactement leur luminance : les rapports de contraste restent identiques à la V66. |
| Lisibilité | Texte foncé (#033102) sur l'or et l'orange (6,2 et 5,6 pour 1), texte blanc sur les verts et le rouge. Les petits textes orange sur fond blanc passent en orange foncé #B15E07 (4,6 pour 1). |
| Inchangé | Couleurs WhatsApp, Facebook, Telegram, bleus d'information, gris, crème. |
| Cache | `sw.js` en `v55`. |
