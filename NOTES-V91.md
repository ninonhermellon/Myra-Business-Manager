# V91 : six améliorations demandées le 20/12/2026 (« Tout d'un seul coup »)
Aucune donnée touchée par le code. Deux changements de base préparés, appliqués seulement après son accord sur l'aperçu.

1. Offre de Noël atteignable (js/public/boutique.js, css/boutique.css)
   - Sous le prix (carte et fiche produit) : « pack » qui ajoute d'un coup le nombre de pots qui atteint le seuil de l'offre affichée, avec le prix remisé.
   - Dans le panier : « Plus que N pots pour profiter de … » avec un bouton, puis « Code … appliqué » quand le seuil est atteint ; le code s'applique tout seul à la commande.
   - Tout est lu dans l'offre réelle (seuil, remise, code, fin) : si la remise ou le seuil change dans la gestion, la boutique suit. Même arrondi que la base.
2. Commander par WhatsApp (js/public/boutique.js)
   - Bouton dans le panier : nom, téléphone, quartier, repère. La commande est enregistrée par place_public_order (paiement à la livraison, note « Commande envoyée par WhatsApp »), elle arrive dans Commandes, puis le bouton ouvre WhatsApp avec le numéro et le détail.
3. Provenance des visiteurs (js/public/gtag.js, js/ext/visites.js, supabase/myra_v91_provenance.sql)
   - Événement « arrivee » compté une fois par visite : lien suivi (?s=facebook, instagram, tiktok, whatsapp) ou site d'origine, sinon accès direct.
   - Les appareils connectés à la gestion ne sont plus comptés (aucun compteur envoyé).
   - Page Visites du site : « D'où viennent vos visiteurs » et « Vos liens à partager » (copie en un geste).
   - Migration : track_site_event accepte « arrivee », get_site_stats renvoie « sources ». Retour arrière : myra_v91_rollback.sql.
4. Liste de contrôle avant la clôture (js/ext/exercice.js, css/design.css)
   - En tête de Exercices comptables (exercice ouvert) : ventes saisies, reçus des dépenses, ventes soldées, commandes en cours, inventaire de fin d'année. Lecture seule, bouton vers l'écran concerné.
5. Mentions légales (js/public/legal.js) : les lignes vides ne sont plus affichées (plus de « Non renseigné »).
6. Finitions : numéro affiché « 06 900 70 22 » en pied de page (boutique et autres pages), bandeau et mentions légales (le lien garde le +242).
   Texte de livraison : supabase/myra_v91_textes.sql remplace « Frais de livraison confirmés par WhatsApp. » (réglage en base).
sw.js v85.
