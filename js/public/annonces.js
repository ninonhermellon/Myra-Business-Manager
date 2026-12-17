/* V72 : avis importants et rappels de panier dans la boutique en ligne (boutique.html et marinade.html).
   1. À l'ouverture : un seul avis non encore lu (promotion, événement, information), le plus important d'abord.
      Un avis fermé ne réapparaît pas, sauf s'il est modifié dans la gestion. Tous les avis restent lisibles par le bouton « Annonces ».
   2. Panier non validé : après le délai réglé dans la gestion (30 min par défaut), un rappel poli, puis un rappel à intervalle régulier
      (10 min par défaut), dans la limite réglée. Tant que la page est ouverte, ou à la visite suivante. Rien n'est envoyé au client
      (ni SMS, ni mail, ni WhatsApp) : tout se passe sur son appareil. */
(() => {
  const K = window.MyraNotice; if (!K) return;
  const { esc, money } = K;
  const shop = () => window.MyraShop;
  const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const S = { notices: [], cart: { enabled: true, after: 30, every: 10, max: 3 }, ctx: {}, open: false, ready: false };
  const cached = get('myra_shop_notices', null); if (cached) { S.notices = cached.notices || []; S.cart = { ...S.cart, ...(cached.cart || {}) }; }
  const seen = () => get('myra_notices_seen', {});
  const isSeen = n => seen()[n.id] === n.version;
  const markSeen = n => { if (!n?.id) return; const s = seen(); s[n.id] = n.version; Object.keys(s).forEach(id => { if (!S.notices.some(x => x.id === id) && S.ready) delete s[id]; }); set('myra_notices_seen', s); paintBell(); };

  /* ---------- Fenêtre ---------- */
  let root = null, lastFocus = null;
  function overlay(inner, onClose) {
    close(true); lastFocus = document.activeElement;
    root = document.createElement('div'); root.className = 'avis-ov'; root.innerHTML = inner; document.body.appendChild(root);
    document.body.classList.add('avis-open'); S.open = true;
    const done = () => { close(); onClose?.(); };
    root.addEventListener('mousedown', e => { if (e.target === root) done(); });
    root.querySelectorAll('[data-avis-close]').forEach(b => b.addEventListener('click', done));
    root._done = done;
    setTimeout(() => (root?.querySelector('.avis-btn, .an-row, [data-avis-close]'))?.focus({ preventScroll: true }), 40);
    return root;
  }
  function close(silent) {
    if (!root) return; root.remove(); root = null; S.open = false; S.closedAt = Date.now(); document.body.classList.remove('avis-open');
    if (!silent) lastFocus?.focus?.({ preventScroll: true });
  }
  document.addEventListener('keydown', e => {
    if (!root) return;
    if (e.key === 'Escape') { e.preventDefault(); root._done(); return; }
    if (e.key === 'Tab') { // la touche Tab reste dans la fenêtre
      const f = [...root.querySelectorAll('button, a[href]')].filter(x => x.offsetParent); if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });

  function act(target) {
    close();
    if (target === 'cart') return shop()?.openCart?.();
    if (target === 'checkout') return shop()?.openCheckout?.();
    if (target === 'whatsapp' && S.ctx.wa) return window.open(S.ctx.wa, '_blank', 'noopener');
    const grid = document.getElementById('produits');
    if (grid && !grid.hidden) grid.scrollIntoView({ behavior: 'smooth' }); else location.href = '/boutique#produits';
  }
  function bind(el, n) {
    el.querySelectorAll('[data-avis-go]').forEach(b => b.addEventListener('click', () => { markSeen(n); act(b.dataset.avisGo); }));
    el.querySelectorAll('[data-avis-copy]').forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.avisCopy); b.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Copié'; } catch (_) { b.textContent = b.dataset.avisCopy; }
    }));
  }
  function showNotice(n) {
    const el = overlay(K.html(n, S.ctx), () => markSeen(n)); bind(el, n);
  }

  /* ---------- Rappels de panier ---------- */
  const since = () => Number(localStorage.getItem('myra_cart_since') || 0);
  const rem = () => { const r = get('myra_cart_rem', {}); return r.since === since() ? r : { since: since(), count: 0, last: 0, stop: false }; };
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const ago = ms => { const m = Math.round(ms / 60000); if (m < 60) return plural(m, 'minute', 'minutes'); const h = Math.floor(m / 60); return h < 24 ? plural(h, 'heure', 'heures') : plural(Math.floor(h / 24), 'jour', 'jours'); };
  function cartDue(now = Date.now()) {
    const c = S.cart, info = shop()?.cartInfo?.(); const t = since();
    if (!c.enabled || !info?.count || !t || shop()?.isOpen?.() === false) return false;
    const r = rem(); if (r.stop || (Number(c.max) > 0 && r.count >= Number(c.max))) return false;
    if (now - t < Number(c.after) * 60000) return false;
    return !r.count || now - r.last >= Number(c.every) * 60000;
  }
  function cartNotice(manual) {
    const info = shop().cartInfo(), r = rem(), c = S.cart, max = Number(c.max);
    const n = r.count + (manual ? 0 : 1);
    const lines = info.lines.slice(0, 4).map(l => `<li><span>${esc(l.name)}</span><span>× ${Number(l.qty)}</span></li>`).join('') + (info.lines.length > 4 ? `<li><span>Et ${info.lines.length - 4} autre${info.lines.length - 4 > 1 ? 's' : ''}</span><span></span></li>` : '');
    return {
      kind: 'cart', title: 'Votre panier vous attend', button_target: 'checkout', button_label: 'Finaliser ma commande',
      step: !manual && n > 1 ? (max > 0 ? `rappel ${n} sur ${max}` : `rappel ${n}`) : '',
      bodyHtml: `<p>Vous avez ajouté <b>${esc(plural(info.count, 'article', 'articles'))}</b> à votre panier il y a <b>${esc(ago(Date.now() - since()))}</b>, pour un total de <b>${esc(money(info.total))}</b>.</p>
        <p>Votre commande n’est pas encore envoyée. Il suffit d’une minute pour la valider et être livré à Brazzaville.</p><ul class="avis-lines">${lines}</ul>`,
      footHtml: `<button type="button" class="avis-stop" data-avis-stop>Ne plus me rappeler pour ce panier</button>`
    };
  }
  function showCart(manual) {
    const notice = cartNotice(manual);
    if (!manual) { const r = rem(); set('myra_cart_rem', { ...r, count: r.count + 1, last: Date.now() }); }
    const el = overlay(K.html(notice, S.ctx)); bind(el, {});
    el.querySelector('[data-avis-stop]')?.addEventListener('click', () => { set('myra_cart_rem', { ...rem(), stop: true }); close(); });
    paintBell();
  }

  /* ---------- Vérification régulière ---------- */
  let shownThisVisit = false;
  /* L'avis du moment passe en premier à l'ouverture de la boutique ; le rappel de panier vient ensuite.
     Toujours au moins une minute entre deux fenêtres, pour ne pas gêner le client. */
  function tick() {
    if (!S.ready || S.open || document.visibilityState !== 'visible' || shop()?.busy?.() || document.body.classList.contains('menu-open')) return;
    if (S.closedAt && Date.now() - S.closedAt < 60000) return;
    const n = shownThisVisit ? null : S.notices.find(x => !isSeen(x));
    if (n) { shownThisVisit = true; try { sessionStorage.setItem('myra_avis_visit', '1'); } catch (_) {} return showNotice(n); }
    if (cartDue()) showCart();
  }
  try { shownThisVisit = sessionStorage.getItem('myra_avis_visit') === '1'; } catch (_) {}

  /* ---------- Liste des annonces (modèle de la liste de notifications) ---------- */
  const hm = d => { const h = d.getHours(), m = d.getMinutes(); return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`; };
  const when = iso => { const d = new Date(iso), now = new Date(), k = x => x.toDateString(); const y = new Date(now); y.setDate(now.getDate() - 1);
    if (k(d) === k(now)) return (d.getHours() < 12 ? 'Ce matin' : d.getHours() < 18 ? 'Aujourd’hui' : 'Ce soir') + ' à ' + hm(d);
    if (k(d) === k(y)) return 'Hier à ' + hm(d); return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); };
  const dayOf = iso => { const d = new Date(iso), now = new Date(), k = x => x.toDateString(); const y = new Date(now); y.setDate(now.getDate() - 1);
    if (k(d) === k(now)) return 'Aujourd’hui'; if (k(d) === k(y)) return 'Hier'; const w = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }); return w.charAt(0).toUpperCase() + w.slice(1); };
  const SUB = { promo: 'fa-tag', event: 'fa-calendar-check', info: 'fa-circle-info', alert: 'fa-triangle-exclamation', cart: 'fa-clock' };
  const MAIN = { promo: 'fa-gift', event: 'fa-calendar-check', info: 'fa-bullhorn', alert: 'fa-bell', cart: 'fa-basket-shopping' };
  const strip = t => String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  function rows() {
    const list = []; const info = shop()?.cartInfo?.();
    if (info?.count && since() && Date.now() - since() >= Number(S.cart.after || 30) * 60000)
      list.push({ id: 'cart', kind: 'cart', title: 'Votre panier vous attend', text: `${plural(info.count, 'article', 'articles')} pour ${money(info.total)}, commande pas encore envoyée`, at: new Date(since()).toISOString(), unseen: true });
    S.notices.forEach(n => list.push({ id: n.id, kind: n.kind, title: n.title, text: strip(n.body), at: n.starts_at, unseen: !isSeen(n) }));
    return list;
  }
  function openList() {
    const list = rows(); let last = '';
    const body = list.length ? list.map(r => { const d = r.id === 'cart' ? 'Aujourd’hui' : dayOf(r.at); const h = d !== last ? `<h3 class="an-day">${esc(d)}</h3>` : ''; last = d;
      return h + `<button type="button" class="an-row an-${esc(r.kind)} ${r.unseen ? 'unseen' : ''}" data-an="${esc(r.id)}"><span class="an-av" aria-hidden="true"><i class="fa-solid ${MAIN[r.kind] || 'fa-bullhorn'}"></i><span class="an-sub"><i class="fa-solid ${SUB[r.kind] || 'fa-circle-info'}"></i></span></span>
        <span class="an-txt"><b>${esc(r.title)}</b><small>${esc(r.text)}</small><em>${esc(r.id === 'cart' ? 'Depuis ' + ago(Date.now() - since()) : when(r.at))}</em></span>${r.unseen ? '<span class="an-dot" aria-label="Non lue"></span>' : ''}</button>`; }).join('')
      : '<div class="an-empty"><i class="fa-solid fa-bell" aria-hidden="true"></i><b>Aucune annonce pour le moment</b>Nos promotions et nos événements apparaîtront ici.</div>';
    const el = overlay(`<section class="an-panel" role="dialog" aria-modal="true" aria-labelledby="anTitle"><div class="an-top"><h2 id="anTitle">Annonces</h2><button type="button" data-avis-close aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><div class="an-list">${body}</div></section>`);
    el.querySelectorAll('[data-an]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.an; if (id === 'cart') return showCart(true);
      const n = S.notices.find(x => x.id === id); if (n) showNotice(n);
    }));
  }
  let bell = null;
  function paintBell() {
    const acts = document.querySelector('.acts'), cart = document.getElementById('cartBtn'); if (!acts || !cart) return;
    const list = rows();
    if (!list.length) { bell?.remove(); bell = null; return; }
    if (!bell) { bell = document.createElement('button'); bell.type = 'button'; bell.className = 'act avis-bellbtn'; bell.id = 'avisBtn'; bell.addEventListener('click', openList); acts.insertBefore(bell, cart); }
    const un = list.filter(r => r.unseen).length;
    bell.setAttribute('aria-label', un ? `Annonces, ${un} non lue${un > 1 ? 's' : ''}` : 'Annonces'); bell.title = 'Annonces';
    bell.innerHTML = `<i class="fa-solid fa-bell" aria-hidden="true"></i>${un ? `<em>${un}</em>` : ''}`;
  }

  /* ---------- Chargement ---------- */
  let loading = false;
  async function load() {
    const sb = shop()?.sb; if (!sb) return;
    const { data, error } = await sb.rpc('get_shop_notices');
    if (!error && data) { S.notices = Array.isArray(data.notices) ? data.notices : []; S.cart = { ...S.cart, ...(data.cart || {}) }; set('myra_shop_notices', { notices: S.notices, cart: S.cart }); }
    S.ready = true; paintBell(); setTimeout(tick, 1500);
  }
  document.addEventListener('myra:catalog', e => {
    const d = e.detail || {}; S.ctx = { phone: d.company?.phone || d.shop?.whatsapp, email: d.company?.email, wa: d.wa ? (shop()?.waLink?.('Bonjour') || '') : '' };
    paintBell(); if (!loading) { loading = true; load(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(tick, 1200); });
  addEventListener('storage', e => { if (/^myra_(shop_cart|cart_since)$/.test(e.key || '')) paintBell(); });
  setInterval(() => { paintBell(); tick(); }, 20000);
  window.MyraAnnonces = { openList, tick, state: S, showNotice, showCart, _gap: () => { S.closedAt = 0; } };
})();
