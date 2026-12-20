# V92 : connexion en deux panneaux et réinitialisation du mot de passe

Demande : écran de connexion et réinitialisation du mot de passe au style du modèle envoyé le 20/12/2026
(panneau de marque sombre à gauche, formulaire blanc épuré à droite).

## Fichiers
- index.html : bloc #authView remplacé (classe auth-split). Identifiants conservés : loginForm, email, password,
  togglePw, capsHint, loginBtn, authMessage. Petit script en tête qui repère un lien de réinitialisation
  (type=recovery) ou un lien expiré avant que Supabase ne nettoie l'adresse.
- css/connexion.css : nouvelle mise en page (panneau vert dégradé avec grille, pastilles flottantes,
  photos rondes des pots ; bandeau réduit sur téléphone et tablette ; thème sombre).
- js/connexion.js : vues Connexion, Mot de passe oublié (resetPasswordForEmail, retour sur la même page),
  Nouveau mot de passe (updateUser, mêmes règles que le profil : 8 caractères, lettres et chiffres).
- js/app.js : une seule ligne dans boot() : si un lien de réinitialisation est en cours, afficher le
  formulaire du nouveau mot de passe au lieu d'ouvrir l'espace.
- sw.js : cache v87, nouveaux fichiers ajoutés.
- assets/brand : logo blanc 160 px, trois photos rondes des pots.

## Inchangé
Connexion (signInWithPassword), validation en deux étapes, session hors connexion, aucune écriture en base.

## À vérifier côté Supabase
Authentication, URL Configuration : l'adresse https://lessaveursdemyra.vercel.app doit être autorisée
comme adresse de retour, sinon le lien renvoie vers l'adresse du site configurée.
