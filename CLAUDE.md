# Règles de sécurité de Myra Business Manager

Ces règles s'appliquent à tout le code de ce projet, quel que soit l'outil qui l'écrit. Elles reprennent le guide « Bonnes pratiques de sécurité » (MEZES) adopté le 20/12/2026.

1. Aucun secret dans le code envoyé au navigateur ni dans le dépôt. Seules l'adresse Supabase et la clé publishable figurent dans js/config.js. Les clés de paiement, d'IA, de WhatsApp et la clé service_role restent dans les secrets des fonctions Supabase (Edge Functions, Secrets) ou dans les secrets GitHub.
2. Les services payants (SasPay, MoMo, Airtel, WhatsApp, IA) ne sont appelés que par les fonctions Supabase, jamais depuis la page.
3. Chaque table a la sécurité par lignes (RLS) activée. Le rôle se lit avec private.current_staff_role() : profil actif, et double authentification exigée si le compte en a une. Une fonction ouverte aux visiteurs (anon) ne renvoie que ce qui appartient à la commande, au lien ou au reçu demandé, contrôlé par numéro et téléphone ou par un jeton long.
4. Toute entrée est vérifiée dans la base : montants, prix, remises et frais de livraison sont recalculés par place_public_order, jamais repris du navigateur. Pas de SQL construit par concaténation. Les paiements ne passent à « payé » qu'après vérification auprès du prestataire.
5. Tout texte saisi par un client ou un membre de l'équipe passe par esc() avant innerHTML. Aucun script écrit dans les pages : la politique de contenu (vercel.json) interdit 'unsafe-inline' pour les scripts.
6. Aucune nouvelle bibliothèque sans le lien vers sa page officielle. Les bibliothèques sont copiées dans vendor/ avec leur numéro de version.
7. Les fonctions ouvertes aux visiteurs sont limitées (private.myra_rate_limit, private.myra_lookup_blocked) : commandes, avis, paniers, lettre d'information, suivi de commande.
8. Aucun mot de passe, jeton, clé ou code dans les journaux ni dans les messages d'erreur affichés.
9. Tout changement de base se prépare en fichier SQL avec son retour arrière, et ne s'applique qu'avec l'accord d'Aliyah. Jamais de modification ou de suppression de données sans son accord.
