/* Mesure d'audience des pages publiques (accueil de la marque, boutique, suivi de commande).
   Fichier du site et non script écrit dans la page : les pages publiques interdisent les scripts dans le HTML (CSP).

   1. Mesure interne (toujours) : de simples compteurs du jour (page vue, ajout au panier, commande envoyée, clic WhatsApp…)
      envoyés à la base (track_site_event). Aucun cookie, aucun identifiant de visiteur, aucun nom ni téléphone.
   2. Google Analytics, par Google Tag Manager (conteneur indiqué dans data-gtm, voir tools/seo.config.json) :
      chargé UNIQUEMENT après un clic sur « Accepter » dans le bandeau. Avant ce clic, aucun script Google n'est chargé
      et aucun cookie Google n'est déposé. Le choix est gardé sur l'appareil (myra_mesure_audience : accord ou refus)
      et se change à tout moment depuis le lien « Cookies » du pied de page ou la page /confidentialite.
   Les événements envoyés à Google ne contiennent jamais de nom, de téléphone ni d'adresse. */
(function () {
  var KEY = 'myra_mesure_audience';
  var me = document.currentScript, GTM = me && me.getAttribute('data-gtm');
  var path = location.pathname.replace(/\.html$/, '');
  var PAGE = /\/marinade$/.test(path) ? 'marinade' : /\/(boutique|commander)$/.test(path) ? 'boutique' : /\/(commande|suivi)$/.test(path) ? 'suivi' : 'autre';

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });

  function choice() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

  var loaded = false;
  function loadGoogle() {
    if (loaded || !GTM) return; loaded = true;
    gtag('consent', 'update', { analytics_storage: 'granted' });   // publicité : toujours refusée
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    var s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(GTM);
    document.head.appendChild(s);
  }

  /* ---------- Mesure interne + événements Google (si accord) ---------- */
  var GA = { ajout_panier: 'add_to_cart', debut_commande: 'begin_checkout', commande_envoyee: 'purchase', clic_whatsapp: 'whatsapp_click', clic_appel: 'phone_click', suivi_commande: 'track_order' };
  /* V91 : un appareil connecté à la gestion (vous ou l'équipe) n'est pas compté : les chiffres ne montrent que les clients. */
  function staff() {
    try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^sb-.+-auth-token$/.test(k) && localStorage.getItem(k)) return true; } } catch (e) {}
    return false;
  }
  var STAFF = staff();
  function count(ev, page) {
    var c = window.MYRA_CONFIG;
    if (STAFF || !c || !c.SUPABASE_URL || !c.SUPABASE_PUBLISHABLE_KEY || !window.fetch) return;
    try {
      fetch(c.SUPABASE_URL + '/rest/v1/rpc/track_site_event', { method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json', apikey: c.SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ p_event: ev, p_page: page || PAGE }) }).catch(function () {});
    } catch (e) {}
  }
  /* V91 : provenance de la visite, comptée une fois par visite (onglet) : lien suivi (?s=facebook, ?s=tiktok…, ou utm_source)
     sinon le site d'où vient le visiteur. Aucun identifiant, juste un compteur par réseau et par jour. */
  var SRC = { facebook: 'facebook', fb: 'facebook', instagram: 'instagram', ig: 'instagram', tiktok: 'tiktok', tt: 'tiktok', whatsapp: 'whatsapp', wa: 'whatsapp', google: 'google' };
  function source() {
    var q = new URLSearchParams(location.search), s = String(q.get('s') || q.get('utm_source') || '').toLowerCase().trim();
    if (s) return SRC[s] || 'autre';
    var r = ''; try { r = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (e) { r = ''; }
    if (!r) return 'direct';
    if (r === location.hostname) return '';
    if (/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/.test(r)) return 'facebook';
    if (/(^|\.)instagram\.com$/.test(r)) return 'instagram';
    if (/(^|\.)tiktok\.com$/.test(r)) return 'tiktok';
    if (/(^|\.)(whatsapp\.com|wa\.me)$/.test(r)) return 'whatsapp';
    if (/(^|\.)google\.[a-z.]+$/.test(r)) return 'google';
    return 'autre';
  }
  function arrival() {
    try { if (sessionStorage.getItem('myra_arrivee')) return; sessionStorage.setItem('myra_arrivee', '1'); } catch (e) { return; }
    var s = source(); if (s) count('arrivee', s);
  }
  /* myraTrack('ajout_panier', { value: 3500, items: [{ item_id, item_name, price, quantity }] })
     Seuls montants, produits et numéro de commande partent chez Google ; jamais de coordonnées. */
  window.myraTrack = function (ev, data) {
    count(ev);
    if (choice() !== 'accord' || !GA[ev]) return;
    var d = data || {}, p = { page: PAGE };
    if (d.value != null) { p.currency = 'XAF'; p.value = Number(d.value) || 0; }
    if (d.items) p.items = d.items;
    if (d.transaction_id) p.transaction_id = String(d.transaction_id);
    if (d.method) p.method = d.method;
    if (p.items || p.transaction_id) window.dataLayer.push({ ecommerce: null });
    window.dataLayer.push(p.items || p.transaction_id ? { event: GA[ev], ecommerce: p } : Object.assign({ event: GA[ev] }, p));
  };

  /* Clics WhatsApp et appels, où qu'ils soient sur la page */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(h)) window.myraTrack('clic_whatsapp', { method: 'whatsapp' });
    else if (/^tel:/.test(h)) window.myraTrack('clic_appel', { method: 'telephone' });
  }, true);

  /* ---------- Bandeau de consentement ---------- */
  /* Tant que le bandeau est affiché, les boutons fixes du bas (panier, WhatsApp, messages) remontent au-dessus de lui
     (classe mc-on et variable --mc-h sur <html>) : le bandeau ne cache jamais le panier ni la commande. */
  var bar = null, ro = null;
  function fit() { if (bar) document.documentElement.style.setProperty('--mc-h', Math.ceil(bar.getBoundingClientRect().height) + 'px'); }
  function closeBar() {
    if (!bar) return;
    if (ro) { ro.disconnect(); ro = null; }
    window.removeEventListener('resize', fit);
    bar.remove(); bar = null;
    document.documentElement.classList.remove('mc-on'); document.documentElement.style.removeProperty('--mc-h');
  }
  function openBar(fromUser) {
    if (!GTM || bar || !document.body) return;
    bar = document.createElement('div');
    bar.className = 'mc-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'Mesure d’audience');
    var cur = choice();
    bar.innerHTML = '<p><b>Mesure d’audience</b> Avec votre accord, nous utilisons Google Analytics pour savoir comment le site est utilisé (pages vues, type d’appareil). Aucune publicité, aucun nom ni téléphone transmis.'
      + (cur ? ' Choix actuel : <b>' + (cur === 'accord' ? 'accepté' : 'refusé') + '</b>.' : '')
      + ' <a href="/confidentialite#mesure">En savoir plus</a></p>'
      + '<div class="mc-acts"><button type="button" class="mc-btn" data-mc="refus">Refuser</button><button type="button" class="mc-btn mc-ok" data-mc="accord">Accepter</button></div>';
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-mc]'); if (!b) return;
      var v = b.getAttribute('data-mc'), was = choice(); save(v); closeBar();
      if (v === 'accord') loadGoogle();
      else if (was === 'accord' && loaded) location.reload();   // Google déjà chargé : on recharge pour l'arrêter
    });
    document.body.appendChild(bar);
    document.documentElement.classList.add('mc-on'); fit();
    if (window.ResizeObserver) { ro = new ResizeObserver(fit); ro.observe(bar); } else window.addEventListener('resize', fit);
    if (fromUser) { var f = bar.querySelector('[data-mc]'); if (f) f.focus(); }
  }
  /* Lien « Cookies » du pied de page (data-consent) : rouvre le bandeau au lieu d'ouvrir la page */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('[data-consent]'); if (!a || !GTM) return;
    e.preventDefault(); openBar(true);
  });
  window.MyraConsent = { open: function () { openBar(true); }, choice: choice };

  if (choice() === 'accord') loadGoogle();
  function start() { if (!choice()) openBar(false); window.myraTrack('page_vue'); arrival(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
