/* Balise Google (Google Tag Manager, conteneur défini dans tools/seo.config.json).
   Ces lignes sont celles fournies par Google ; elles sont dans un fichier du site et non dans la page, car les pages
   publiques interdisent les scripts écrits dans le HTML (politique de sécurité CSP « script-src 'self' »).
   Ce fichier est chargé juste avant Tag Manager, pour que le choix du visiteur soit connu avant toute mesure. */
window.dataLayer = window.dataLayer || [];
function gtag() { dataLayer.push(arguments); }
/* Choix du visiteur (page /confidentialite) : en cas de refus, les outils Google sont informés avant leur chargement
   et ne déposent pas de cookie de mesure d'audience. */
var myraRefus = false; try { myraRefus = localStorage.getItem('myra_mesure_audience') === 'refus'; } catch (e) {}
if (myraRefus) gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
gtag('js', new Date());
