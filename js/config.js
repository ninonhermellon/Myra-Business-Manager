/* Configuration publique Supabase. La clé publishable est conçue pour le navigateur.
   Ne jamais ajouter ici une clé service_role ou un secret. */
window.MYRA_CONFIG = {
  SUPABASE_URL: 'https://fvpvfmlmszcoyhjlgago.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_rpCwSYVOeDmgzOTBBkb0YQ_9CzfH0o-',
  /* V56 : fond des cartes (gratuit, sans clé). Pour changer de fournisseur, modifier ici ET l'autorisation img-src de vercel.json. */
  /* V66 : domaine des adresses de connexion internes du personnel (identifiant « prenom.nom » sans e-mail).
     Doit être identique à la variable STAFF_LOGIN_DOMAIN de la fonction myra-team. */
  STAFF_LOGIN_DOMAIN: 'lsm.invalid',
  MAP_TILES: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>', maxZoom: 19 }
};
