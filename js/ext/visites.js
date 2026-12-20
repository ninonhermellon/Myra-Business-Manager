/* LSM Business Manager V64 (audit), Visites du site : mesure d'audience interne, sans cookie ni donnée personnelle.
   Les compteurs viennent du site public (js/public/gtag.js → track_site_event) ; la lecture est réservée à la direction
   (get_site_stats, contrôle du rôle côté base). Les commandes web viennent de la table des commandes (source de vérité).
   Aussi : résumé anti-abus (connexions bloquées après trop d'envois), get_abuse_summary. */
(() => {
  const X = window.MyraX, { EXT, esc, num, fdate } = X;
  X.menu('PILOTAGE', [['site_stats', 'Visites du site', 'fa-chart-column']]);
  const EV = [['page_vue', 'Pages vues', 'fa-eye'], ['ajout_panier', 'Ajouts au panier', 'fa-cart-plus'], ['debut_commande', 'Débuts de commande', 'fa-list-check'],
    ['commande_envoyee', 'Commandes envoyées', 'fa-bag-shopping'], ['clic_whatsapp', 'Clics WhatsApp', 'fa-comment'], ['clic_appel', 'Appels', 'fa-phone'], ['suivi_commande', 'Suivis de commande', 'fa-location-crosshairs']];
  const PAGES = { marinade: 'Accueil Marinade', boutique: 'Boutique', suivi: 'Suivi de commande', autre: 'Autres pages' };
  /* V91 : provenance des visiteurs (une fois par visite) et liens à partager sur chaque réseau */
  const SRC = [['facebook', 'Facebook', 'fa-brands fa-facebook-f'], ['instagram', 'Instagram', 'fa-brands fa-instagram'], ['tiktok', 'TikTok', 'fa-brands fa-tiktok'],
    ['whatsapp', 'WhatsApp', 'fa-brands fa-whatsapp'], ['google', 'Google', 'fa-brands fa-google'], ['direct', 'Lien tapé ou favori', 'fa-solid fa-keyboard'], ['autre', 'Autres sites', 'fa-solid fa-globe']];
  const SHARE = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['whatsapp', 'WhatsApp (statut, groupes)']];
  const pct = (a, b) => b ? Math.round(a * 1000 / b) / 10 + ' %' : 'Non renseigné';

  EXT.pages.site_stats = {
    title: 'Visites du site',
    async render(host, app, days = 30) {
      X.loading(host);
      const [{ data: d, error }, { data: ab }] = await Promise.all([app.sb.rpc('get_site_stats', { p_days: days }), app.sb.rpc('get_abuse_summary')]);
      if (error) return X.errorPanel(host, error);
      const t = d.totals || {}, n = k => Number(t[k] || 0);
      const sel = `<label class="field inline">Période<select id="ssDays">${[[7, '7 derniers jours'], [30, '30 derniers jours'], [90, '90 derniers jours'], [365, '12 derniers mois']].map(([v, l]) => `<option value="${v}" ${v === days ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
      const byDay = {}; (d.days || []).forEach(r => { (byDay[r.day] = byDay[r.day] || {})[r.event] = r.n; });
      const rows = Object.keys(byDay).sort().reverse().map(day => `<tr><td data-label="Jour">${esc(fdate(day))}</td>${EV.map(([k, l]) => `<td data-label="${esc(l)}">${num(byDay[day][k] || 0)}</td>`).join('')}</tr>`);
      const hits = ab?.hits_24h || {};
      host.innerHTML = X.head('Visites du site', 'Compteurs du site public sans cookie ni donnée personnelle (aucun nom, téléphone ni adresse IP). Ils fonctionnent même si le visiteur refuse Google Analytics.', sel)
        + X.kpis([['fa-eye', 'Pages vues', num(n('page_vue')), `depuis le ${esc(fdate(d.from))}`],
          ['fa-cart-plus', 'Ajouts au panier', num(n('ajout_panier')), `${pct(n('ajout_panier'), n('page_vue'))} des pages vues`, 'k-blue'],
          ['fa-list-check', 'Débuts de commande', num(n('debut_commande')), `${pct(n('debut_commande'), n('ajout_panier'))} des ajouts au panier`, 'k-amber'],
          ['fa-bag-shopping', 'Commandes web enregistrées', num(d.web_orders || 0), `${pct(Number(d.web_orders || 0), n('debut_commande'))} des débuts de commande`],
          ['fa-comment', 'Clics WhatsApp', num(n('clic_whatsapp')), `${num(n('clic_appel'))} appels`, 'k-green']])
        + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-file-lines"></i> Pages vues par page</h3></div><div class="v48-accs">${Object.entries(d.pages || {}).map(([k, v]) => `<span><b>${num(v)}</b> ${esc(PAGES[k] || k)}</span>`).join('') || '<span>Pas encore de visite enregistrée.</span>'}</div></section>`
        + (() => { const src = d.sources || {}, tot = SRC.reduce((a, [k]) => a + Number(src[k] || 0), 0);
            return `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-route"></i> D’où viennent vos visiteurs</h3></div>`
              + (tot ? `<div class="v91-src">${SRC.filter(([k]) => Number(src[k])).sort((a, b) => Number(src[b[0]]) - Number(src[a[0]])).map(([k, l, i]) => `<div class="v91-src-row"><span><i class="${i}" aria-hidden="true"></i> ${esc(l)}</span><span class="v91-bar"><span style="width:${Math.max(4, Math.round(Number(src[k]) * 100 / tot))}%"></span></span><b>${num(src[k])}</b></div>`).join('')}</div>`
                : '<p class="muted">Pas encore de visite comptée par réseau. Le comptage commence avec cette version : chaque visite est comptée une fois, selon le lien utilisé.</p>')
              + `<p class="muted small">Les visites faites depuis un appareil connecté à la gestion (vous ou l’équipe) ne sont pas comptées. Les liens ouverts dans WhatsApp arrivent souvent sans provenance : utilisez les liens ci-dessous pour les reconnaître.</p>`
              + `<h4 class="v91-h">Vos liens à partager</h4><div class="v91-links">${SHARE.map(([k, l]) => { const u = `${location.origin}/boutique?s=${k}`; return `<div class="v91-link"><span><b>${esc(l)}</b><small>${esc(u)}</small></span><button type="button" class="btn light sm" data-copy="${esc(u)}"><i class="fa-regular fa-copy"></i> Copier</button></div>`; }).join('')}</div></section>`; })()
        + X.table(['Jour', ...EV.map(e => e[1])], rows, 'Pas encore de visite enregistrée sur cette période.')
        + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-shield-halved"></i> Protection contre les abus (24 dernières heures)</h3></div>
            <p class="muted">Commandes en ligne : 10 par heure et par connexion ; avis : 6 ; paniers : 120. Au-delà, le visiteur voit un message et vous recevez une notification. Les connexions sont reconnues par une empreinte chiffrée, effacée après 2 jours.</p>
            <div class="v48-accs"><span><b>${num(hits.commande || 0)}</b> commandes web</span><span><b>${num(hits.avis || 0)}</b> avis</span><span><b>${num(hits.panier || 0)}</b> paniers</span><span><b>${num(ab?.alerts_7d || 0)}</b> alertes sur 7 jours${ab?.last_alert ? ', dernière le ' + esc(fdate(ab.last_alert)) : ''}</span></div></section>`
        + `<p class="muted">Les commandes envoyées comptées ici viennent du navigateur ; le nombre de commandes web enregistrées vient de la base et fait foi.</p>`;
      host.querySelector('#ssDays').onchange = e => EXT.pages.site_stats.render(host, app, Number(e.target.value));
      host.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); app.toast('Lien copié.'); } catch (_) { app.toast(b.dataset.copy); } });
    }
  };
})();
