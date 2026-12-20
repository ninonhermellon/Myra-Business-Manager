/* Les saveurs de Myra, en-tête et pied de page communs des pages publiques (suivi, avis, espace client).
   Les coordonnées viennent du catalogue public (mis en cache par la boutique), sans connexion requise. */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* V57 : lien d'appel au format international (+242), comme les liens WhatsApp ; le numéro affiché ne change pas */
  const telIntl = p => { const d = String(p || '').replace(/[^\d+]/g, ''); return d.startsWith('+') ? d : d.startsWith('00') ? '+' + d.slice(2) : d.startsWith('242') ? '+' + d : '+242' + d; };
  /* V91 : numéro affiché à la congolaise (06 900 70 22), le lien garde le format international */
  const phoneFr = ph => { let d = String(ph || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length === 12) d = d.slice(3);
    return d.length === 9 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : String(ph || ''); };
  const waNum = phone => { let d = String(phone || '').replace(/\D/g, ''); if (!d) return ''; if (d.startsWith('00')) d = d.slice(2); else if (!d.startsWith('242') && (d.startsWith('0') || d.length <= 9)) d = '242' + d; return d; };
  const page = document.body.dataset.page || '';
  const top = document.getElementById('siteTop'), foot = document.getElementById('siteFoot');
  if (top) top.outerHTML = `<header class="top"><div class="wrap top-row">
      <a class="brand" href="boutique.html" aria-label="Les saveurs de Myra, boutique"><img src="assets/icons/public-112.webp" alt="" width="46" height="46"><span><b class="js-name">Les saveurs de Myra</b><small>Marinades naturelles, Made in Congo</small></span></a>
      <div class="acts" style="margin-left:auto">
        <a class="act ${page === 'suivi' ? 'on' : ''}" href="commande.html" title="Suivre ma commande"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i><span class="lbl">Suivi</span></a>
        <a class="act js-wa" href="#" target="_blank" rel="noopener" title="WhatsApp" aria-label="Nous écrire sur WhatsApp" hidden><i class="fa-brands fa-whatsapp" aria-hidden="true"></i></a>
        <a class="act cart" href="boutique.html" aria-label="Boutique"><i class="fa-solid fa-store" aria-hidden="true"></i><span class="lbl">Boutique</span></a>
      </div></div></header>`;
  /* V70 : pied de page sur le modèle choisi (logo et coordonnées, trois colonnes de liens, lettre d'information,
     puis copyright et réseaux sociaux). Coordonnées et réseaux viennent du catalogue public (fonction apply). */
  if (foot) foot.outerHTML = `<footer class="foot"><div class="wrap"><div class="foot-grid">
      <div class="foot-id"><a class="foot-brand" href="boutique.html"><img src="assets/icons/public-112.webp" alt="" width="48" height="48"><b class="js-name">Les saveurs de Myra</b></a><ul class="foot-coord js-contact"></ul></div>
      <nav class="foot-c1" aria-labelledby="fShopH"><h2 id="fShopH">Boutique</h2><ul><li><a href="/marinade">La Marinade Universelle</a></li><li><a href="boutique.html#produits">Nos marinades</a></li><li><a href="boutique.html#offres">Promotions</a></li><li><a href="boutique.html">La boutique en ligne</a></li></ul></nav>
      <nav class="foot-c2" aria-labelledby="fHelpH"><h2 id="fHelpH">Aide</h2><ul><li><a href="boutique.html#livraison">Comment commander</a></li><li><a href="commande.html">Suivre ma commande</a></li><li><a href="#" class="js-wa-link" target="_blank" rel="noopener">Nous écrire sur WhatsApp</a></li></ul></nav>
      <nav class="foot-c3" aria-labelledby="fInfoH"><h2 id="fInfoH">Informations</h2><ul><li><a href="/mentions-legales">Mentions légales</a></li><li><a href="/cgu">Conditions de vente</a></li><li><a href="/confidentialite">Confidentialité</a></li><li><a href="/confidentialite#mesure" data-consent>Cookies</a></li></ul></nav>
      <div class="foot-news"><h2 id="newsEmailH">Lettre d’information</h2><p>Nos nouveautés, nos recettes et nos offres, de temps en temps. Votre adresse ne sert qu’à cela et vous pouvez vous désinscrire à tout moment.</p>
        <form class="news-form" data-newsletter="${esc(page || 'site')}" aria-labelledby="newsEmailH" novalidate><div class="news-row"><label class="sr-only" for="newsEmail">Votre adresse mail</label><input type="email" id="newsEmail" name="email" placeholder="Votre adresse mail" autocomplete="email" inputmode="email" maxlength="254" required><button type="submit">S’inscrire</button></div><input type="text" name="site" class="news-hp" tabindex="-1" autocomplete="off" aria-hidden="true"><p class="news-msg" role="status" aria-live="polite"></p></form></div></div>
      <div class="foot-bottom"><span>© ${new Date().getFullYear()} Les saveurs de Myra. Tous droits réservés. Made in Congo</span><div class="socials js-socials"></div></div></div></footer>`;

  function apply(d) {
    const c = d?.company || {}, s = d?.shop || {}; const name = c.name || 'Les saveurs de Myra'; const wa = waNum(s.whatsapp || c.phone);
    document.querySelectorAll('.js-name').forEach(e => { e.textContent = name; });
    if (s.intro) document.querySelectorAll('.js-intro').forEach(e => { e.textContent = s.intro; });
    const link = wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Bonjour Les saveurs de Myra')}` : '';
    document.querySelectorAll('.js-wa').forEach(e => { if (link) { e.href = link; e.hidden = false; } });
    document.querySelectorAll('.js-wa-link').forEach(e => { if (link) e.href = link; else e.closest('li')?.remove(); });
    document.querySelectorAll('.js-contact').forEach(ul => { ul.innerHTML = [c.phone && `<li><a href="tel:${esc(telIntl(c.phone))}"><i class="fa-solid fa-phone" aria-hidden="true"></i>${esc(phoneFr(c.phone))}</a></li>`, link && `<li><a href="${esc(link)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i>WhatsApp</a></li>`, c.email && `<li><a href="mailto:${esc(c.email)}"><i class="fa-regular fa-envelope" aria-hidden="true"></i>${esc(c.email)}</a></li>`, c.address && !/@/.test(c.address) && `<li><i class="fa-solid fa-location-dot" aria-hidden="true"></i>${esc(c.address)}</li>`, s.hours && `<li><i class="fa-regular fa-clock" aria-hidden="true"></i>${esc(s.hours)}</li>`].filter(Boolean).join(''); });
    document.querySelectorAll('.js-socials').forEach(box => { box.innerHTML = [['facebook', 'fa-facebook-f', 'Facebook'], ['instagram', 'fa-instagram', 'Instagram'], ['tiktok', 'fa-tiktok', 'TikTok']].filter(([k]) => /^https:\/\//.test(s[k] || '')).map(([k, i, l]) => `<a href="${esc(s[k])}" target="_blank" rel="noopener" aria-label="${l}"><i class="fa-brands ${i}" aria-hidden="true"></i></a>`).join('') + (link ? `<a href="${esc(link)}" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i></a>` : ''); });
    window.MyraSite = { wa, link, company: c, shop: s };
    document.dispatchEvent(new CustomEvent('myra:site', { detail: window.MyraSite }));
  }
  /* Accueil utile quand la page est ouverte sans lien personnel (ou avec un lien expiré) */
  const WA_DEFAULT = '242069007022';
  window.MyraLanding = (kind, reason) => {
    let c = null; try { c = JSON.parse(localStorage.getItem('myra_shop_catalog') || 'null'); } catch (_) {}
    const wa = window.MyraSite?.wa || waNum(c?.shop?.whatsapp || c?.company?.phone) || WA_DEFAULT;
    const waLink = t => `https://wa.me/${wa}?text=${encodeURIComponent(t)}`;
    const K = kind === 'avis' ? {
      ico: 'fa-star', title: reason ? 'Lien d’avis indisponible' : 'Votre avis compte',
      text: reason || 'Après chaque livraison, nous vous envoyons sur WhatsApp un lien pour noter votre commande en 10 secondes.',
      points: [['fa-star', 'Notez de 1 à 5 étoiles'], ['fa-comment', 'Ajoutez un commentaire si vous le souhaitez'], ['fa-heart', 'Vous nous aidez à mieux vous servir']],
      main: ['Donner mon avis sur WhatsApp', 'Bonjour Les saveurs de Myra, voici mon avis sur ma commande : ']
    } : {
      ico: 'fa-user-lock', title: reason ? 'Lien expiré ou désactivé' : 'Votre espace client',
      text: reason || 'Cet espace est personnel : il s’ouvre uniquement avec le lien que nous vous envoyons sur WhatsApp.',
      points: [['fa-file-invoice', 'Vos factures et leur détail'], ['fa-hand-holding-dollar', 'Ce qu’il vous reste à payer'], ['fa-gift', 'Vos points fidélité']],
      main: ['Recevoir mon lien sur WhatsApp', 'Bonjour Les saveurs de Myra, pouvez-vous m’envoyer le lien de mon espace client ? Mon nom : ']
    };
    return `<section class="pub-card pub-center landing"><span class="land-ico"><i class="fa-solid ${K.ico}" aria-hidden="true"></i></span><h1>${esc(K.title)}</h1><p>${esc(K.text)}</p>
      <ul class="land-list">${K.points.map(([i, t]) => `<li><i class="fa-solid ${i}" aria-hidden="true"></i>${esc(t)}</li>`).join('')}</ul>
      <div class="land-actions"><a class="btn btn-wa full" href="${esc(waLink(K.main[1]))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> ${esc(K.main[0])}</a>
      <a class="btn btn-ghost full" href="commande.html"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> Suivre une commande</a>
      <a class="btn btn-green full" href="boutique.html"><i class="fa-solid fa-store" aria-hidden="true"></i> Voir la boutique</a></div></section>`;
  };

  let cached = null; try { cached = JSON.parse(localStorage.getItem('myra_shop_catalog') || 'null'); } catch (_) {}
  if (cached) apply(cached);
  const cfg = window.MYRA_CONFIG || {};
  if (window.supabase && cfg.SUPABASE_URL) {
    const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    sb.rpc('get_public_catalog').then(({ data }) => { if (data) { try { localStorage.setItem('myra_shop_catalog', JSON.stringify(data)); } catch (_) {} apply(data); } });
  }
})();
