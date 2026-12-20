/* Boutique en ligne publique (boutique.html).
   Les visiteurs n'utilisent que 2 fonctions sécurisées : get_public_catalog et place_public_order.
   Le prix est toujours recalculé côté serveur ; le panier est mémorisé sur l'appareil du client. */
(() => {
  // Un élément retiré de la page ne doit jamais bloquer la boutique : on renvoie alors un élément vide hors page.
  const $ = s => document.querySelector(s) || document.createElement('div');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* V57 : lien d'appel au format international (+242), comme les liens WhatsApp ; le numéro affiché ne change pas */
  const telIntl = p => { const d = String(p || '').replace(/[^\d+]/g, ''); return d.startsWith('+') ? d : d.startsWith('00') ? '+' + d.slice(2) : d.startsWith('242') ? '+' + d : '+242' + d; };
  let CUR = 'FCFA';
  const money = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n || 0)) + ' ' + CUR;
  const waNum = phone => { let d = String(phone || '').replace(/\D/g, ''); if (!d) return ''; if (d.startsWith('00')) d = d.slice(2); else if (!d.startsWith('242') && (d.startsWith('0') || d.length <= 9)) d = '242' + d; return d; };
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };
  const cfg = window.MYRA_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const layer = $('#layer');

  const S = { products: [], categories: [], shop: {}, company: {}, popular: [], promos: [], cat: '', q: '', limit: 12, cart: store.get('myra_shop_cart', []), wa: '', promo: null, promoCode: '', zones: [], pay: 'cash_on_delivery', preorders: [] };
  /* Panier enregistré (relance des paniers abandonnés) : identifiant aléatoire propre à cet appareil */
  const cartToken = () => { let t = store.get('myra_cart_token', ''); if (!/^[0-9a-f-]{36}$/.test(t)) { t = crypto.randomUUID(); store.set('myra_cart_token', t); } return t; };
  let cartTimer = 0;
  const saveRemoteCart = (name, phone) => { clearTimeout(cartTimer); cartTimer = setTimeout(() => { const items = cartLines().map(l => ({ product_id: l.id, quantity: l.qty })); if (items.length && String(phone || '').replace(/\D/g, '').length >= 8) sb.rpc('save_shop_cart', { p_token: cartToken(), p_name: name || null, p_phone: phone, p_items: items }).then(() => {}, () => {}); }, 900); };
  /* Frais de livraison : zone A / B / C selon le quartier (le serveur refait le même calcul) */
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’\-_.]/g, ' ').replace(/\s+/g, ' ').trim();
  const zoneOf = area => { const n = norm(area); if (!n) return null; return S.zones.find(z => norm(z.name) === n || (z.areas || []).some(a => norm(a) === n)) || null; };
  /* V95 : la remise du moment (code saisi ou offre appliquée d'office) est déduite avant de comparer au seuil de livraison offerte, comme le fait le serveur */
  const offNow = () => { if (S.promo && Number(S.promo.discount) > 0) return Number(S.promo.discount); const pr = dealPromo(), sub = cartTotal(); return pr && sub >= Number(pr.min_order || 0) ? dealOff(pr, sub) : 0; };
  const netTotal = () => Math.max(0, cartTotal() - offNow());
  const freeNow = () => { const free = Number(S.shop.free_delivery_from || 0); return free && netTotal() >= free; };
  const zoneFee = area => { const z = zoneOf(area); if (!z) return null; return freeNow() ? 0 : Number(z.fee || 0); };
  const ZDOT = { green: '', orange: '', red: '' };
  const zoneLabel = z => `${z.name}, ${Number(z.fee) ? money(z.fee) : 'offerte'}`;
  const canPickup = () => S.shop.pickup !== false;
  /* V87 : cartes des zones au style « carte d'état » (fond teinté, pastille sur le bord, icône carrée) */
  const ZTONE = { green: 'tz-green', orange: 'tz-gold', red: 'tz-brick' };
  const zoneLetter = z => { const m = /\b([A-Z0-9])$/i.exec(String(z.name || '').trim()); return m ? m[1].toUpperCase() : ''; };
  const zoneCard = (z, full) => {
    const areas = z.areas || [], list = full ? areas : areas.slice(0, 6), more = !full && areas.length > 6;
    const L = zoneLetter(z), tag = full ? 'section' : 'button';
    return `<${tag}${full ? '' : ' type="button" data-tarifs'} class="tz ${ZTONE[z.color] || 'tz-green'}">${z.delay ? `<span class="tz-badge"><i class="fa-regular fa-clock" aria-hidden="true"></i>${esc(String(z.delay).charAt(0).toUpperCase() + String(z.delay).slice(1))}</span>` : ''}
      <span class="tz-ico" aria-hidden="true">${L ? `<b>${esc(L)}</b>` : '<i class="fa-solid fa-location-dot"></i>'}</span>
      <span class="tz-body"><span class="tz-head"><b>${esc(z.name)}</b><span class="tz-fee">${Number(z.fee) ? money(z.fee) : 'Offerte'}</span></span>
      <span class="tz-txt">${list.map(esc).join(', ')}${more ? '…' : '.'}</span></span></${tag}>`;
  };
  const pickupCard = () => `<div class="tz tz-pickup"><span class="tz-badge"><i class="fa-solid fa-gift" aria-hidden="true"></i>Gratuit</span><span class="tz-ico" aria-hidden="true"><i class="fa-solid fa-store"></i></span><span class="tz-body"><span class="tz-head"><b>Retrait sur place</b><span class="tz-fee">Gratuit</span></span><span class="tz-txt">Vous venez récupérer votre commande vous-même${S.shop.pickup_address ? ' : ' + esc(S.shop.pickup_address) : ''}.</span></span></div>`;
  function openTariffs() {
    sheet(`${closeBtn}<h2 class="sh-title">Nos tarifs de livraison à Brazzaville</h2>
      <div class="tz-list tz-full">${S.zones.map(z => zoneCard(z, true)).join('')}${canPickup() ? pickupCard() : ''}</div>
      ${Number(S.shop.free_delivery_from) ? `<p class="hint center"><i class="fa-solid fa-gift" aria-hidden="true"></i> Livraison offerte dès ${money(S.shop.free_delivery_from)} d’achats, remise déduite.</p>` : ''}
      <p class="hint center">Votre quartier n’est pas dans la liste ? Choisissez « Autre quartier » à la commande : nous vous confirmons les frais par téléphone.</p>`, 'side');
  }
  // V54 : moyens payables en ligne par SasPay (choisis dans Paiements en ligne ; vide tant que le paiement en ligne est désactivé)
  const onlineOn = k => Array.isArray(S.shop.saspay) && S.shop.saspay.includes(k);
  const PAYS = () => [S.shop.cash_on_delivery !== false && ['cash_on_delivery', 'À la livraison', 'fa-hand-holding-dollar', 'Espèces ou Mobile Money au livreur'],
    (S.shop.momo_code || onlineOn('mtn_momo')) && ['mtn_momo', 'MTN MoMo', 'fa-mobile-screen', onlineOn('mtn_momo') ? 'Paiement sécurisé, maintenant' : 'Paiement marchand, maintenant'],
    (S.shop.airtel_code || onlineOn('airtel_money')) && ['airtel_money', 'Airtel Money', 'fa-mobile-screen-button', onlineOn('airtel_money') ? 'Paiement sécurisé, maintenant' : 'Paiement marchand, maintenant'],
    (S.shop.card || onlineOn('card')) && ['card', onlineOn('card') ? 'Carte bancaire ou prépayée' : 'Carte bancaire', 'fa-credit-card', 'Visa, Mastercard, sécurisé']].filter(Boolean);
  const apiOn = k => (k === 'mtn_momo' && S.momoApi) || (k === 'airtel_money' && S.shop.airtel_api);
  const PROV = k => k === 'airtel_money' ? 'Airtel Money' : 'MTN MoMo';
  // Façons de payer un Mobile Money : en ligne (SasPay), demande sur le téléphone (API), ou code marchand + référence
  const modesOf = k => [onlineOn(k) && 'online', apiOn(k) && 'api', (k === 'mtn_momo' ? S.shop.momo_code : S.shop.airtel_code) && 'manual'].filter(Boolean);
  const byId = id => S.products.find(p => p.id === id);
  const unitLabel = p => p.unit ? ` le ${esc(String(p.unit).toLowerCase())}` : '';
  const stars = r => { const n = Math.round(Number(r) || 0); return '<span class="stars" aria-label="' + Number(r).toFixed(1) + ' sur 5">' + '★'.repeat(n) + '<i>' + '★'.repeat(5 - n) + '</i></span>'; };
  /* V64 (audit) : copie réduite (360 px) choisie par le navigateur selon la taille affichée ; dimensions indiquées */
  const SIZES = { 'ln-img': '64px', 'card-img': '(min-width:1100px) 240px, (min-width:700px) 30vw, 44vw', 'pd-img': '(min-width:960px) 420px, 80vw' };
  const srcsetOf = (u, cls) => { const s = window.MyraPhoto?.srcset?.(u); return s ? ` srcset="${esc(s)}" sizes="${SIZES[cls] || '50vw'}"` : ''; };
  const thumb = (p, cls = '') => p.image ? `<img class="${cls}" src="${esc(p.image)}"${srcsetOf(p.image, cls)} width="360" height="360" alt="${esc(p.name)}" loading="lazy" decoding="async" data-cls="${cls}">` : `<span class="ph ${cls}"><i class="fa-solid fa-bowl-food" aria-hidden="true"></i></span>`;
  document.addEventListener('error', e => { const img = e.target; if (img.tagName === 'IMG' && img.dataset.cls !== undefined) { const s = document.createElement('span'); s.className = 'ph ' + img.dataset.cls; s.innerHTML = '<i class="fa-solid fa-bowl-food" aria-hidden="true"></i>'; img.replaceWith(s); } }, true);
  const waLink = text => S.wa ? `https://wa.me/${S.wa}?text=${encodeURIComponent(text)}` : '';
  /* V91 : numéro affiché à la congolaise (06 900 70 22), le lien d'appel garde le format international */
  const phoneFr = ph => { let d = String(ph || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length === 12) d = d.slice(3);
    return d.length === 9 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 7)} ${d.slice(7)}` : String(ph || ''); };
  /* V51 : poids net lu dans le nom du produit (« Marinade Universelle 500g » → 500 g), disponibilité et autres formats */
  const WEIGHT = /(\d+(?:[.,]\d+)?)\s*(kg|g)\b/i;
  const weightOf = p => { const m = WEIGHT.exec(p?.name || ''); return m ? `${m[1].replace('.', ',')} ${m[2].toLowerCase()}` : ''; };
  const gramsOf = p => { const m = WEIGHT.exec(p?.name || ''); return m ? Number(m[1].replace(',', '.')) * (/kg/i.test(m[2]) ? 1000 : 1) : 0; };
  const availHtml = p => p.available ? '<span class="avail">Disponible</span>' : '<span class="avail wait">Sur commande</span>';
  const metaHtml = (p, cls) => `<p class="${cls}">${availHtml(p)}${weightOf(p) ? `<span>Poids net : ${esc(weightOf(p))}</span>` : ''}</p>`;
  const baseName = p => norm(String(p.name || '').replace(WEIGHT, ''));
  const formatsOf = p => gramsOf(p) ? S.products.filter(x => gramsOf(x) && baseName(x) === baseName(p)).sort((a, b) => gramsOf(a) - gramsOf(b)) : [];

  /* ---------- Panier ---------- */
  const cartLines = () => S.cart.map(l => ({ ...l, p: byId(l.id) })).filter(l => l.p);
  const cartTotal = () => cartLines().reduce((n, l) => n + l.p.price * l.qty, 0);
  const cartCount = () => cartLines().reduce((n, l) => n + l.qty, 0);
  /* V72 : heure du premier article mis au panier (rappels de panier non validé, js/public/annonces.js) */
  function cartSince() { try { if (S.cart.length) { if (!localStorage.getItem('myra_cart_since')) localStorage.setItem('myra_cart_since', String(Date.now())); } else localStorage.removeItem('myra_cart_since'); } catch (_) {} }
  function saveCart() { S.cart = cartLines().map(l => ({ id: l.id, qty: l.qty })); store.set('myra_shop_cart', S.cart); cartSince(); paintCart(); }
  function addToCart(id, qty) { const l = S.cart.find(x => x.id === id); if (l) l.qty = Math.min(500, l.qty + qty); else S.cart.push({ id, qty }); saveCart();
    const p = byId(id); if (p) track('ajout_panier', { value: p.price * qty, items: [{ item_id: String(p.sku || p.id), item_name: p.name, price: Number(p.price) || 0, quantity: qty }] }); }
  /* V64 (audit) : mesure d'audience (js/public/gtag.js). Montants et produits seulement, jamais de coordonnées. */
  function track(ev, data) { try { window.myraTrack?.(ev, data); } catch (_) {} }
  function paintCart() {
    const n = cartCount(), open = S.shop.open !== false;
    $('#cartCount').hidden = !n; $('#cartCount').textContent = n;
    $('#cartBar').hidden = !n || !open || !!layer.firstChild;
    $('#cartBarCount').textContent = n + ' article' + (n > 1 ? 's' : '');
    $('#cartBarTotal').textContent = money(netTotal());
    document.body.classList.toggle('has-cartbar', !$('#cartBar').hidden);
  }

  /* ---------- Fenêtres (fiche produit, panier, commande) ---------- */
  let lastFocus = null;
  function sheet(html, cls = '') {
    lastFocus = document.activeElement;
    layer.innerHTML = `<div class="ov" data-close></div><div class="sheet ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    document.body.classList.add('locked'); paintCart();
    layer.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', close));
    const f = layer.querySelector('.sheet [autofocus], .sheet button, .sheet input'); setTimeout(() => f?.focus({ preventScroll: true }), 30);
    return layer.querySelector('.sheet');
  }
  function close() { layer.innerHTML = ''; document.body.classList.remove('locked'); paintCart(); lastFocus?.focus?.({ preventScroll: true }); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && layer.firstChild) close(); });
  const closeBtn = '<button type="button" class="x" data-close aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>';
  const pick = '<span class="opt-pick" aria-hidden="true"><i></i><span class="pick-off">Sélectionner</span><span class="pick-on">Sélectionné</span></span>';
  const M = () => window.MyraModal;   // fenêtres modales (js/public/modal.js) : choix d'un élément, messages
  const stepper = (val, id = '') => `<div class="qty" ${id ? `data-line="${esc(id)}"` : ''}><button type="button" data-step="-1" aria-label="Diminuer">−</button><input type="number" inputmode="numeric" min="1" max="500" value="${val}" aria-label="Quantité"><button type="button" data-step="1" aria-label="Augmenter">+</button></div>`;
  function bindStepper(root, onChange) {
    root.querySelectorAll('.qty').forEach(q => {
      const inp = q.querySelector('input');
      const set = v => { v = Math.max(1, Math.min(500, Math.round(Number(v) || 1))); inp.value = v; onChange(v, q.dataset.line); };
      q.querySelectorAll('[data-step]').forEach(b => b.onclick = () => set(Number(inp.value) + Number(b.dataset.step)));
      inp.onchange = () => set(inp.value);
    });
  }

  /* Galerie : jusqu'à 5 photos, glisser au doigt, miniatures et flèches */
  function gallery(p) {
    const imgs = (Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : []).slice(0, 5);
    if (imgs.length < 2) return `<div class="pd-media">${thumb(p, 'pd-img')}</div>`;
    return `<div class="pd-gal-wrap"><div class="pd-media pd-gal"><div class="gal-track" id="galTrack" tabindex="0" aria-label="Photos de ${esc(p.name)}">${imgs.map((u, i) => `<div class="gal-slide"><img class="pd-img" src="${esc(u)}" alt="${esc(p.name)}, photo ${i + 1} sur ${imgs.length}" ${i ? 'loading="lazy"' : ''}></div>`).join('')}</div>
      <button type="button" class="gal-nav prev" data-go="-1" aria-label="Photo précédente"><i class="fa-solid fa-chevron-left" aria-hidden="true"></i></button><button type="button" class="gal-nav next" data-go="1" aria-label="Photo suivante"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
      <span class="gal-count" id="galCount">1 / ${imgs.length}</span></div>
      <div class="gal-thumbs" role="tablist" aria-label="Choisir une photo">${imgs.map((u, i) => `<button type="button" class="${i ? '' : 'on'}" data-i="${i}" role="tab" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div></div>`;
  }
  function bindGallery(el) {
    const tr = el.querySelector('#galTrack'); if (!tr) return; const n = tr.children.length;
    const cur = () => Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth));
    const go = i => tr.scrollTo({ left: Math.max(0, Math.min(n - 1, i)) * tr.clientWidth, behavior: 'smooth' });
    const sync = () => { const i = cur(); el.querySelector('#galCount').textContent = `${i + 1} / ${n}`; el.querySelectorAll('.gal-thumbs [data-i]').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === i)); };
    tr.addEventListener('scroll', () => { clearTimeout(tr._t); tr._t = setTimeout(sync, 60); });
    el.querySelectorAll('.gal-nav').forEach(b => b.onclick = () => go(cur() + Number(b.dataset.go)));
    el.querySelectorAll('.gal-thumbs [data-i]').forEach(b => b.onclick = () => go(Number(b.dataset.i)));
    tr.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); go(cur() + 1); } if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur() - 1); } });
  }

  function openProduct(id) {
    const p = byId(id); if (!p) return;
    const open = S.shop.open !== false; let qty = 1;
    const n = cartCount();
    const el = sheet(`<div class="pd-top"><button type="button" class="x pd-back" data-close aria-label="Fermer la fiche produit"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><b>Détails du produit</b><button type="button" class="pd-cartbtn" id="pdCart" aria-label="Voir mon panier${n ? `, ${n} article${n > 1 ? 's' : ''}` : ''}"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i>${n ? `<em>${n}</em>` : ''}</button></div>
      ${gallery(p)}
      <div class="pd-body">
        ${p.category ? `<small class="pd-cat">${esc(p.category)}</small>` : ''}
        <h2>${esc(p.name)}</h2>
        ${p.reviews ? `<p class="pd-rate">${stars(p.rating)} <span>${Number(p.rating).toFixed(1)}, ${p.reviews} avis</span></p>` : ''}
        <p class="pd-price">${money(p.price)}<small>${unitLabel(p)}</small></p>
        ${packHtml(p)}
        ${metaHtml(p, 'pd-meta')}
        ${formatsOf(p).length > 1 ? `<div class="pd-formats" role="group" aria-label="Formats"><span>Choisissez votre format</span><div class="opts">${formatsOf(p).map(x => `<button type="button" data-fmt="${esc(x.id)}" class="opt ${x.id === p.id ? 'on' : ''}" aria-pressed="${x.id === p.id}"><span class="opt-ico">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy">` : '<i class="fa-solid fa-jar" aria-hidden="true"></i>'}</span><span class="opt-txt"><span class="opt-t"><b>${esc(weightOf(x))}</b></span><small>${x.available ? 'Disponible' : 'Sur commande'}</small><span class="opt-price">${money(x.price)}</span></span>${pick}</button>`).join('')}</div></div>` : ''}
        ${p.available ? '' : '<p class="pd-note"><i class="fa-solid fa-clock" aria-hidden="true"></i> Préparé sur commande : nous vous confirmons le délai par téléphone.</p>'}
        ${p.description ? `<p class="pd-desc">${esc(p.description)}</p>` : ''}
        ${p.ingredients || p.allergens || p.storage ? `<div class="pd-info">${p.ingredients ? `<p><b>Composition :</b> ${esc(p.ingredients)}</p>` : ''}${p.allergens ? `<p class="pd-al"><b>Allergènes :</b> ${String(p.allergens).split(/\s*,\s*/).filter(Boolean).map(a => `<span>${esc(a)}</span>`).join('')}</p>` : ''}${p.storage ? `<p><b>Conservation :</b> ${esc(p.storage)}</p>` : ''}</div>` : ''}
        ${p.bundle ? `<div class="pd-bundle"><b><i class="fa-solid fa-gift" aria-hidden="true"></i> Dans ce coffret</b><ul>${p.bundle.map(i => `<li>${Number(i.quantity)} × ${esc(i.name)}</li>`).join('')}</ul>${Number(p.value) > p.price ? `<p class="pd-save">Valeur ${money(p.value)}, vous économisez <b>${money(Number(p.value) - p.price)}</b></p>` : ''}</div>` : ''}
        ${trustHtml()}
        <section class="pd-rev" id="pdReviews" aria-label="Avis clients"><div class="rv-head"><h3>Avis clients</h3><button type="button" class="btn btn-ghost btn-sm" id="pdRate"><i class="fa-regular fa-star" aria-hidden="true"></i> Donner mon avis</button></div><div id="rvBody"><p class="muted">Chargement des avis…</p></div></section>
        ${open ? `<div class="pd-bar">
          <div class="pd-bar-row"><span class="pd-tot"><small>Prix total</small><b id="pdTotal">${money(p.price)}</b></span><span class="pd-qty"><span class="sr">Quantité souhaitée</span>${stepper(1)}</span></div>
          <div class="pd-actions">
            <button type="button" class="btn btn-lime" id="pdAdd"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i> Ajouter au panier</button>
            <button type="button" class="btn btn-green" id="pdBuy">Commander <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>
          </div></div>` : `<div class="pd-bar"><a class="btn btn-green full" href="${esc(waLink(`Bonjour, je souhaite commander : ${p.name}`))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Commander sur WhatsApp</a></div>`}
      </div>`, 'pd');
    bindGallery(el); el.querySelector('#pdCart').onclick = openCart;
    el.querySelectorAll('[data-pack]').forEach(b => b.onclick = () => { addPack(b.dataset.pack, Number(b.dataset.n)); openCart(); });
    el.querySelectorAll('[data-fmt]').forEach(b => b.onclick = () => { if (b.dataset.fmt !== p.id) openProduct(b.dataset.fmt); });
    loadReviews(p, el);
    if (!open) return;
    bindStepper(el, v => { qty = v; el.querySelector('#pdTotal').textContent = money(p.price * v); });
    el.querySelector('#pdAdd').onclick = () => { addToCart(p.id, qty); close(); toast(`${p.name} ajouté au panier`); };
    el.querySelector('#pdBuy').onclick = () => { addToCart(p.id, qty); openCheckout(); };
  }

  /* ---------- Avis clients (fiche produit) ---------- */
  async function loadReviews(p, el) {
    const A = window.MyraAvis, body = el.querySelector('#rvBody'); if (!A || !body) return;
    el.querySelector('#pdRate').onclick = () => openReviewForm(p);
    const { data, error } = await sb.rpc('get_product_reviews', { p_product_id: p.id });
    if (!body.isConnected) return;
    if (error || !data) { body.innerHTML = '<p class="muted">Avis indisponibles pour le moment.</p>'; return; }
    body.innerHTML = A.summary(data.summary) + `<div class="rv-list">${A.list(data.reviews)}</div>`;
  }
  function openReviewForm(p) {
    const A = window.MyraAvis; const me = store.get('myra_shop_me', {});
    const el = sheet(`${closeBtn}<h2 class="sh-title">Votre avis</h2><p class="rv-prod">${thumb(p, 'ln-img')}<span><small>Vous notez</small><b>${esc(p.name)}</b></span></p>
      <form id="rvForm" novalidate><div class="hp" aria-hidden="true"><label>Ne pas remplir ce champ<input name="site_web" tabindex="-1" autocomplete="off"></label></div>${A.CRITERIA.map(A.starInput).join('')}
        <label class="fld"><span>Votre commentaire</span><textarea name="comment" rows="3" maxlength="1000" placeholder="Ce que vous avez aimé, ce que nous pouvons améliorer…"></textarea></label>
        <div class="two"><label class="fld"><span>Prénom *</span><input name="name" autocomplete="given-name" maxlength="80" value="${esc((me.name || '').split(' ')[0] || '')}" required></label>
        <label class="fld"><span>Téléphone *</span><input name="phone" type="tel" inputmode="tel" value="${esc(me.phone || '')}" placeholder="Jamais affiché" required></label></div>
        <p class="hint">Seuls votre prénom et l’initiale de votre nom sont publiés. Le téléphone sert à vérifier votre achat (badge « Achat vérifié »).</p>
        <p class="form-err" id="rvErr" role="alert" hidden></p>
        <button type="submit" class="btn btn-green full" id="rvSend"><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Publier mon avis</button></form>`, 'side');
    const get = A.bind(el); const f = el.querySelector('#rvForm'), err = el.querySelector('#rvErr'); const opened = Date.now();
    f.onsubmit = async e => {
      e.preventDefault(); err.hidden = true; const v = Object.fromEntries(new FormData(f)); const d = get();
      const bad = m => { err.textContent = m; err.hidden = false; };
      if ((v.site_web || '').trim()) return bad('Avis non envoyé. Réessayez dans un instant.');   // V64 (audit) : champ piège rempli
      if (!d.product) return bad('Touchez une étoile pour noter le produit.');
      if ((v.name || '').trim().length < 2) return bad('Indiquez votre prénom.');
      if (String(v.phone || '').replace(/\D/g, '').length < 8) return bad('Indiquez votre numéro de téléphone.');
      if (Date.now() - opened < 3000) return bad('Prenez le temps de relire votre avis, puis appuyez de nouveau sur Publier.');   // V64 (audit) : robot
      const btn = el.querySelector('#rvSend'); btn.disabled = true;
      const { data, error } = await sb.rpc('submit_product_review', { p_product_id: p.id, p_name: v.name.trim(), p_phone: v.phone.trim(), p_details: d, p_comment: (v.comment || '').trim() || null });
      btn.disabled = false;
      if (error || !data) { const m = error?.message || ''; return bad(/^[A-ZÀ-Ü][^]*[.!]$/.test(m) && !/function|permission|schema/i.test(m) ? m : 'Avis non envoyé. Réessayez dans un instant.'); }
      sheet(`${closeBtn}<div class="ok"><span class="ok-ico"><i class="fa-solid fa-heart" aria-hidden="true"></i></span><h2>Merci ${esc(v.name.trim())}</h2><p>Votre avis sur <b>${esc(p.name)}</b> est publié${data.verified ? ' avec le badge « Achat vérifié »' : ''}.</p><p class="muted">Il nous aide à améliorer nos produits et notre service.</p><button type="button" class="btn btn-green full" id="rvBack">Revoir le produit</button></div>`, 'side');
      layer.querySelector('#rvBack').onclick = () => { load(); openProduct(p.id); };
    };
  }

  function openCart() {
    const lines = cartLines();
    if (!lines.length) { sheet(`${closeBtn}<div class="empty"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i><h2>Votre panier est vide</h2><p>Touchez un produit pour l’ajouter.</p><button type="button" class="btn btn-green" data-close>Voir les produits</button></div>`, 'side'); return; }
    const el = sheet(`${closeBtn}<h2 class="sh-title">Mon panier</h2><p class="sh-sub">${cartCount()} article${cartCount() > 1 ? 's' : ''}, vérifiez les quantités avant de commander</p>
      <div class="lines">${lines.map(l => `<div class="line" data-id="${esc(l.id)}">${thumb(l.p, 'ln-img')}<div class="ln-txt"><b>${esc(l.p.name)}</b><small>${money(l.p.price)}${unitLabel(l.p)}</small>${stepper(l.qty, l.id)}</div><div class="ln-end"><b class="ln-sum">${money(l.p.price * l.qty)}</b><button type="button" class="ln-del" data-del="${esc(l.id)}" aria-label="Retirer ${esc(l.p.name)}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button></div></div>`).join('')}</div>
      <div class="sum"><span>Sous-total</span><b id="cartSum">${money(cartTotal())}</b></div>
      <div id="cartDeal">${dealBox()}</div>
      <p class="hint"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${S.zones.length ? `Livraison : ${S.zones.map(z => `${esc(z.name)} ${money(z.fee)}`).join(', ')}${canPickup() ? ', ou retrait gratuit' : ''}${Number(S.shop.free_delivery_from) ? `, offerte dès ${money(S.shop.free_delivery_from)} d’achats` : ''}. <button type="button" class="linkish" id="seeTariffs">Voir les quartiers</button>` : 'Frais de livraison confirmés par téléphone.'}</p>
      ${S.wa && S.shop.open !== false ? `<div class="wa-order"><button type="button" class="btn btn-line full" id="toWa"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Commander par WhatsApp</button><small>Indiquez votre nom et votre quartier : votre commande est enregistrée, puis WhatsApp s’ouvre avec tout le détail.</small></div>` : ''}
      <div class="sheet-foot"><button type="button" class="btn btn-ghost" data-close>Continuer mes achats</button><button type="button" class="btn btn-green" id="toCheckout">Passer la commande <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div>`, 'side');
    const bindDeal = () => { const d = el.querySelector('#cartDeal'); d.innerHTML = dealBox(); d.querySelector('[data-dealadd]')?.addEventListener('click', b => { const t = b.currentTarget; addPack(t.dataset.dealadd, Number(t.dataset.n)); openCart(); }); };
    bindDeal();
    bindStepper(el, (v, id) => { const l = S.cart.find(x => x.id === id); if (l) l.qty = v; saveCart(); const row = el.querySelector(`.line[data-id="${id}"]`); row.querySelector('.ln-sum').textContent = money(byId(id).price * v); el.querySelector('#cartSum').textContent = money(cartTotal()); bindDeal(); });
    el.querySelector('#toWa')?.addEventListener('click', openWaOrder);
    el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { S.cart = S.cart.filter(x => x.id !== b.dataset.del); saveCart(); openCart(); });
    el.querySelector('#toCheckout').onclick = openCheckout; el.querySelector('#seeTariffs')?.addEventListener('click', openTariffs);
  }

  /* V55 : la commande se fait en étapes, chacune dans la même fenêtre modale :
     1. Réception (livraison ou retrait), 2. Quartier, 3. Coordonnées, 4. Paiement, 5. Récapitulatif et envoi.
     Tous les champs restent dans un seul formulaire (#orderForm) : l'envoi au serveur est inchangé (place_public_order). */
  /* V63 : précommandes par fournée. La boutique lit les fournées ouvertes (places restantes) ;
     la commande est rattachée après son enregistrement, et la base revérifie les places. */
  const frDate = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : '';
  function preFits(lines) {
    return (S.preorders || []).filter(b => lines.length && lines.every(l => {
      const it = (b.items || []).find(i => i.product_id === l.id);
      return it && (it.remaining == null || Number(it.remaining) >= Number(l.qty));
    }));
  }
  function paintPreBanner() {
    const old = document.getElementById('preBanner'); if (old) old.remove();
    const b = (S.preorders || [])[0], grid = document.getElementById('grid'); if (!b || !grid) return;
    const names = (b.items || []).map(i => i.name + (i.remaining === 0 ? ' (complet)' : i.remaining != null && i.remaining <= 10 ? ` (plus que ${i.remaining})` : '')).join(', ');
    const box = document.createElement('div'); box.id = 'preBanner'; box.className = 'pre-banner';
    box.innerHTML = `<i class="fa-solid fa-calendar-check" aria-hidden="true"></i><div><b>Prochaine fournée : ${esc(b.title)}, prête le ${esc(frDate(b.ready_date))}</b><span>Réservez dès maintenant : ${esc(names)}.${b.closes_at ? ' Réservations jusqu’au ' + esc(new Date(b.closes_at).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '.' : ''} Choisissez la fournée au moment de commander.</span></div>`;
    grid.parentElement.insertBefore(box, grid);
  }
  function loadPreorders() {
    sb.rpc('get_public_preorders').then(({ data, error }) => { if (error) return; S.preorders = Array.isArray(data) ? data : []; paintPreBanner(); }, () => {});
  }

  function openCheckout() {
    const lines = cartLines(); if (!lines.length) return openCart();
    const me = store.get('myra_shop_me', {});
    const opened = Date.now();   // V64 (audit) : un robot envoie le formulaire en moins de 3 secondes
    track('debut_commande', { value: cartTotal(), items: lines.map(l => ({ item_id: String(l.p.sku || l.p.id), item_name: l.p.name, price: Number(l.p.price) || 0, quantity: l.qty })) });
    const minDate = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    const pays = PAYS(), pay0 = pays.some(x => x[0] === S.pay) ? S.pay : pays[0]?.[0];
    const meOther = String(me.zone || '').startsWith('Autre');
    const pre = preFits(lines);   // V63 : fournées qui contiennent tout le panier, avec assez de places
    const subs = [['', 'Une seule fois'], ['weekly', 'Chaque semaine'], ['biweekly', 'Toutes les 2 semaines'], ['monthly', 'Chaque mois']];
    const zoneStep = S.zones.length ? `<section class="ck-step" data-step="zone" hidden>
          <h3 class="ck-h">Dans quel quartier livrer ? <button type="button" class="linkish" id="seeTariffs2">Tarifs</button></h3>
          <label class="zs-in"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><span class="sr">Rechercher un quartier</span><input type="search" id="zoneSearch" placeholder="Rechercher mon quartier…" autocomplete="off"></label>
          <div class="zcards">${S.zones.map(z => `<section class="zcard z-${esc(z.color || 'green')}" data-zcard>
            <div class="zc-head"><span class="opt-ico"><i class="fa-solid fa-motorcycle" aria-hidden="true"></i></span><span class="opt-txt"><span class="opt-t"><b>${esc(z.name)}</b></span><small>${(z.areas || []).length} quartier${(z.areas || []).length > 1 ? 's' : ''}${z.delay ? ', ' + esc(z.delay) : ''}</small></span><span class="zc-fee">${Number(z.fee) ? money(z.fee) : 'Offerte'}</span></div>
            <div class="zc-areas" role="radiogroup" aria-label="${esc(z.name)}">${(z.areas || []).map(a => `<label class="area" data-area="${esc(norm(a))}"><input type="radio" name="zone" value="${esc(a)}" ${!meOther && norm(me.zone) === norm(a) ? 'checked' : ''}><span>${esc(a)}</span></label>`).join('')}</div></section>`).join('')}
            <label class="opt zother"><input type="radio" name="zone" value="__other" ${meOther ? 'checked' : ''}><span class="opt-ico"><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i></span><span class="opt-txt"><span class="opt-t"><b>Mon quartier n’est pas dans la liste</b></span><small>Autre quartier : frais de livraison confirmés par téléphone</small></span>${pick}</label></div>
          <label class="fld" id="otherFld" hidden><span>Nom de votre quartier *</span><input name="other" maxlength="60" value="${esc(meOther ? String(me.zone).replace(/^Autre\s*:\s*/, '') : '')}" placeholder="Ex. : Djiri"></label>
          <p class="zone-fee" id="zoneFee" aria-live="polite" hidden></p>
          ${Number(S.shop.free_delivery_from) ? `<p class="hint"><i class="fa-solid fa-gift" aria-hidden="true"></i> Livraison offerte dès ${money(S.shop.free_delivery_from)} d’achats, remise déduite.</p>` : ''}
        </section>` : '';
    const el = sheet(`${closeBtn}<h2 class="sh-title">Finaliser ma commande</h2><p class="sh-sub" id="ckSub"></p>
      <ol class="ck-steps" id="ckSteps" aria-label="Étapes de la commande"></ol>
      <form id="orderForm" novalidate><div class="hp" aria-hidden="true"><label>Ne pas remplir ce champ<input name="site_web" tabindex="-1" autocomplete="off"></label></div>
        ${canPickup() ? `<section class="ck-step" data-step="mode"><h3 class="ck-h">Comment recevoir votre commande ?</h3><fieldset class="mode"><legend>Comment recevoir votre commande ?</legend><div class="opts mode-opts">
          <label class="opt opt-mode"><input type="radio" name="mode" value="delivery" ${me.mode !== 'pickup' ? 'checked' : ''}><span class="opt-ico"><i class="fa-solid fa-motorcycle" aria-hidden="true"></i></span><span class="opt-txt"><span class="opt-t"><b>Livraison</b></span><small>${S.zones.length ? 'Livrée chez vous à Brazzaville, à régler au livreur' : 'Frais confirmés par téléphone'}</small>${S.zones.length ? `<span class="opt-price">Dès ${money(Math.min(...S.zones.map(z => Number(z.fee))))}</span>` : ''}</span>${pick}</label>
          <label class="opt opt-mode"><input type="radio" name="mode" value="pickup" ${me.mode === 'pickup' ? 'checked' : ''}><span class="opt-ico"><i class="fa-solid fa-store" aria-hidden="true"></i></span><span class="opt-txt"><span class="opt-t"><b>Je viens la récupérer</b></span><small>${S.shop.pickup_address ? esc(S.shop.pickup_address) : 'Retrait sur place : adresse et heure confirmées par téléphone'}</small><span class="opt-price">Gratuit</span></span>${pick}</label></div></fieldset></section>` : ''}
        ${zoneStep}
        <section class="ck-step" data-step="info" hidden>
          <h3 class="ck-h">Vos coordonnées</h3>
          <label class="fld"><span>Nom complet *</span><input name="name" autocomplete="name" required maxlength="120" value="${esc(me.name || '')}" placeholder="Ex. : Grâce Mabiala"></label>
          <div class="two">
            <label class="fld"><span>Téléphone *</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required value="${esc(me.phone || '')}" placeholder="06 123 45 67"></label>
            <label class="fld"><span>WhatsApp</span><input name="whatsapp" type="tel" inputmode="tel" value="${esc(me.whatsapp || '')}" placeholder="Si différent du téléphone"></label>
          </div>
          <label class="check"><input type="checkbox" name="same" ${me.whatsapp ? '' : 'checked'}> Mon numéro WhatsApp est le même que mon téléphone</label>
          <div id="deliveryFields">
            ${S.zones.length ? '' : `<label class="fld"><span>Quartier / arrondissement</span><input name="zone" maxlength="80" value="${esc(me.zone || '')}" placeholder="Ex. : Moungali"></label>`}
            <label class="fld"><span>Adresse de livraison *</span><input name="address" autocomplete="street-address" required maxlength="300" value="${esc(me.address || '')}" placeholder="N°, rue, repère (ex. : près de l’église…)"></label>
          </div>
          <div class="pickup-box" id="pickupBox" hidden><i class="fa-solid fa-store" aria-hidden="true"></i><div><b>Retrait sur place, gratuit</b><span>${S.shop.pickup_address ? esc(S.shop.pickup_address) : 'Nous vous indiquons l’adresse et l’heure par téléphone.'}</span></div></div>
          ${pre.length ? `<label class="fld pre-fld"><span>Réserver sur une fournée</span><select name="batch"><option value="">Non, dès que possible</option>${pre.map(b => `<option value="${esc(b.id)}" data-date="${esc(b.ready_date)}">${esc(b.title)}, prête le ${esc(frDate(b.ready_date))}</option>`).join('')}</select><small class="pre-hint">Votre commande est préparée avec cette fournée : la date est celle de la fournée.</small></label>` : ''}
          <div class="two"><label class="fld"><span id="dateLbl">Livraison souhaitée le</span><input name="date" type="date" min="${minDate}"></label>
          <label class="fld"><span>Remarque</span><textarea name="notes" rows="1" maxlength="500" placeholder="Heure préférée, précisions…"></textarea></label></div>
        </section>
        <section class="ck-step" data-step="pay" hidden>
          <h3 class="ck-h">Comment souhaitez-vous payer ?</h3>
          <fieldset class="pay"><legend>Paiement</legend><div class="opts pay-opts">${pays.map(([k, l, i, d]) => `<label class="opt opt-pay"><input type="radio" name="pay" value="${k}" ${k === pay0 ? 'checked' : ''}><span class="opt-ico"><i class="fa-solid ${i}" aria-hidden="true"></i></span><span class="opt-txt"><span class="opt-t"><b>${l}</b>${onlineOn(k) ? '<em class="opt-badge">En ligne</em>' : ''}</span><small>${d}</small></span>${pick}</label>`).join('')}</div>
          <div class="momo" id="momoBox" hidden></div></fieldset>
        </section>
        <section class="ck-step" data-step="recap" hidden>
          <h3 class="ck-h">Vérifiez votre commande</h3>
          <div class="ck-sum" id="ckSum"></div>
          <div class="recap" id="recap"></div>
          <label class="fld" for="promoCode"><span>Code promo</span></label><div class="promo-fld"><input id="promoCode" name="promo" maxlength="30" autocomplete="off" placeholder="Facultatif" value="${esc(S.promoCode || '')}" class="fldx"><button type="button" class="btn btn-ghost btn-sm" id="promoApply">Appliquer</button></div><p class="promo-msg" id="promoMsg" hidden></p>
          <span class="fld-l">Recevoir cette commande régulièrement ?</span><div class="chips-r" role="radiogroup" aria-label="Commande régulière">${subs.map(([k, l], i) => `<label class="chip-r"><input type="radio" name="sub" value="${k}" ${i ? '' : 'checked'}><span>${l}</span></label>`).join('')}</div>
          <p class="hint center" id="payHint">Nous vous appelons pour confirmer la commande et l’heure de livraison.</p>
        </section>
        <div class="ck-foot"><p class="form-err" id="formErr" role="alert" hidden></p><button type="button" class="btn btn-ghost" id="ckBack">Retour</button><button type="button" class="btn btn-green" id="ckNext">Continuer <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button><button type="submit" class="btn btn-green" id="sendOrder" hidden></button></div>
      </form>`, 'side ck');
    const f = el.querySelector('#orderForm'), wa = f.elements.whatsapp, same = f.elements.same, err = el.querySelector('#formErr');
    const mode = () => f.querySelector('[name=mode]:checked')?.value || 'delivery';
    const zoneVal = () => { const z = f.elements.zone?.value || ''; return z === '__other' ? 'Autre : ' + (f.elements.other?.value || '').trim() : z; };
    const fee = () => mode() === 'pickup' ? 0 : S.zones.length ? (f.elements.zone.value === '__other' ? null : zoneFee(f.elements.zone.value)) : null;
    const digits = x => String(x || '').replace(/\D/g, '');

    /* ---- Étapes ---- */
    const STEPS = [
      { id: 'mode', label: 'Réception', title: 'Livraison ou retrait', on: () => canPickup() },
      { id: 'zone', label: 'Quartier', title: 'Votre quartier', on: () => mode() !== 'pickup' && S.zones.length > 0 },
      { id: 'info', label: 'Coordonnées', title: 'Vos coordonnées', on: () => true },
      { id: 'pay', label: 'Paiement', title: 'Moyen de paiement', on: () => true },
      { id: 'recap', label: 'Récapitulatif', title: 'Vérifier et envoyer', on: () => true }];
    const steps = () => STEPS.filter(x => x.on());
    let cur = steps()[0].id;
    function paintSteps() {
      const list = steps(), i = Math.max(0, list.findIndex(x => x.id === cur)), bar = el.querySelector('#ckSteps'), ids = list.map(x => x.id).join(',');
      // Audit V64 : les boutons ne sont recréés que si la liste des étapes change. Sinon un clic juste après une saisie
      // était perdu (le champ quitté déclenche un nouvel affichage entre l'appui et le relâchement du doigt).
      if (bar.dataset.ids !== ids) { bar.innerHTML = list.map((x, k) => `<li><button type="button" data-goto="${x.id}"><b>${k + 1}</b><span>${esc(x.label)}</span></button></li>`).join(''); bar.dataset.ids = ids; }
      bar.querySelectorAll('[data-goto]').forEach((b, k) => { const on = list[k].id === cur; b.className = on ? 'on' : k < i ? 'done' : ''; if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      el.querySelector('#ckSub').textContent = `Étape ${i + 1} sur ${list.length}, ${list[i].title}`;
      const last = i === list.length - 1;
      el.querySelector('#ckBack').textContent = i ? 'Retour' : 'Annuler';
      el.querySelector('#ckNext').hidden = last; el.querySelector('#sendOrder').hidden = !last;
    }
    function go(id) {
      const list = steps(); if (!list.some(x => x.id === id)) id = list[0].id;
      cur = id; el.querySelectorAll('.ck-step').forEach(x => { x.hidden = x.dataset.step !== id; });
      err.hidden = true; f.querySelectorAll('.bad').forEach(x => x.classList.remove('bad'));
      if (id === 'recap') paintSum();
      paintSteps(); el.scrollTop = 0;
    }
    /* Contrôle d'une étape : renvoie [champ, message] au premier problème, sinon null (mêmes messages qu'avant) */
    function check(step) {
      const v = Object.fromEntries(new FormData(f)), pickup = mode() === 'pickup';
      if (step === 'zone' && !pickup && S.zones.length) {
        if (!v.zone) return ['zone', 'Choisissez votre quartier de livraison.'];
        if (v.zone === '__other' && (v.other || '').trim().length < 2) return ['other', 'Indiquez le nom de votre quartier.'];
      }
      if (step === 'info') {
        if ((v.name || '').trim().length < 2) return ['name', 'Indiquez votre nom.'];
        if (digits(v.phone).length < 8 || digits(v.phone).length > 15) return ['phone', 'Numéro de téléphone invalide.'];
        if (!same.checked && v.whatsapp && (digits(v.whatsapp).length < 8 || digits(v.whatsapp).length > 15)) return ['whatsapp', 'Numéro WhatsApp invalide.'];
        if (!pickup && (v.address || '').trim().length < 3) return ['address', 'Indiquez votre adresse de livraison.'];
      }
      if (step === 'pay') {
        const k = v.pay || 'cash_on_delivery', mobile = ['mtn_momo', 'airtel_money'].includes(k), md = mobile ? (modesOf(k).includes(v.momomode) ? v.momomode : modesOf(k)[0]) : '';
        const online = (k === 'card' && onlineOn('card')) || md === 'online';
        if (md === 'api' && digits(v.payer).length < 8) return ['payer', `Indiquez le numéro ${PROV(k)} qui va payer.`];
        if (md === 'manual' && (v.ref || '').replace(/[^A-Za-z0-9]/g, '').length < 4) return ['ref', 'Indiquez la référence de la transaction reçue par SMS après le paiement.'];
        if (online && (v.email || '').trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email.trim())) return ['email', 'Adresse e-mail invalide (ou laissez la case vide).'];
      }
      return null;
    }
    const node = name => { const x = f.elements[name]; return x && typeof x.length === 'number' && !x.tagName ? x[0] : x; };
    const bad = (name, msg) => {
      const n = node(name), st = n?.closest?.('.ck-step')?.dataset.step;
      if (st && st !== cur) go(st);
      err.textContent = msg; err.hidden = false; n?.closest?.('.fld')?.classList.add('bad');
      try { n?.focus({ preventScroll: true }); } catch (_) {}
      (n?.closest?.('.fld') || n?.closest?.('.zcards') || err).scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      return false;
    };
    /* Aller à une étape : vers l'avant, les étapes intermédiaires sont d'abord vérifiées */
    function goTo(id) {
      const list = steps(), ti = list.findIndex(x => x.id === id), ci = list.findIndex(x => x.id === cur);
      if (ti > ci) for (const x of list.slice(Math.max(0, ci), ti)) { const r = check(x.id); if (r) { if (x.id !== cur) go(x.id); return bad(...r); } }
      go(id);
    }
    el.querySelector('#ckNext').onclick = () => { const list = steps(), i = list.findIndex(x => x.id === cur); if (list[i + 1]) goTo(list[i + 1].id); };
    el.querySelector('#ckBack').onclick = () => { const list = steps(), i = list.findIndex(x => x.id === cur); if (i > 0) go(list[i - 1].id); else close(); };
    el.addEventListener('click', e => { const b = e.target.closest('[data-goto]'); if (b) { e.preventDefault(); goTo(b.dataset.goto); } });
    // Entrée dans un champ : passer à l'étape suivante (et non envoyer la commande trop tôt)
    f.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !['promoCode', 'zoneSearch'].includes(e.target.id) && cur !== 'recap') { e.preventDefault(); el.querySelector('#ckNext').click(); } });

    function paintMode() {
      const pick = mode() === 'pickup';
      el.querySelector('#deliveryFields').hidden = pick; el.querySelector('#pickupBox').hidden = !pick;
      el.querySelector('#dateLbl').textContent = pick ? 'Retrait souhaité le' : 'Livraison souhaitée le';
      const other = el.querySelector('#otherFld'); if (other) other.hidden = f.elements.zone.value !== '__other';
      const zf = el.querySelector('#zoneFee');
      if (zf) { const z = zoneOf(f.elements.zone.value); zf.hidden = !z && f.elements.zone.value !== '__other';
        zf.innerHTML = z ? `<i class="fa-solid fa-motorcycle" aria-hidden="true"></i> ${esc(f.elements.zone.value)} est en <b>${esc(z.name)}</b> : livraison <b>${freeNow() ? 'offerte' : money(z.fee)}</b>${freeNow() ? '' : ' à régler au livreur'}${z.delay ? ', ' + esc(z.delay) : ''}` : '<i class="fa-solid fa-phone" aria-hidden="true"></i> Nous vous appelons pour confirmer les frais de livraison.'; }
      const cash = f.querySelector('.opt-pay input[value=cash_on_delivery]')?.closest('.opt-pay');
      if (cash) { cash.querySelector('.opt-t b').textContent = pick ? 'Au retrait' : 'À la livraison'; cash.querySelector('.opt-txt small').textContent = pick ? 'Espèces ou Mobile Money sur place' : 'Espèces ou Mobile Money au livreur'; }
    }
    // V49 : la boutique n'encaisse que les produits ; la livraison se règle directement au livreur
    const due = () => Math.max(0, cartTotal() - (S.promo?.discount || 0));
    const amtHtml = () => `<p class="momo-amt">Montant à payer : <b>${money(due())}</b>${fee() ? `<small class="muted"> + livraison ${money(fee())} à régler au livreur</small>` : ''}</p>`;
    const sendLabel = () => `<i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Envoyer ma commande, ${money(due())}`;
    const payName = () => { const k = f.querySelector('[name=pay]:checked')?.value; const o = f.querySelector(`.opt-pay input[value="${k}"]`)?.closest('.opt-pay'); return o ? o.querySelector('.opt-t b').textContent : 'À la livraison'; };
    function paintSum() {
      const v = Object.fromEntries(new FormData(f)), pickup = mode() === 'pickup';
      const row = (step, icon, label, val) => `<div class="ck-row"><span class="opt-ico"><i class="fa-solid ${icon}" aria-hidden="true"></i></span><span class="opt-txt"><small>${label}</small><b>${val}</b></span>${steps().some(x => x.id === step) ? `<button type="button" class="linkish" data-goto="${step}">Modifier</button>` : '<span></span>'}</div>`;
      const sum = el.querySelector('#ckSum'), html = [
        row(canPickup() ? 'mode' : 'info', pickup ? 'fa-store' : 'fa-motorcycle', pickup ? 'Retrait sur place' : 'Livraison', pickup ? esc(S.shop.pickup_address || 'Adresse confirmée par téléphone') : esc([zoneVal(), (v.address || '').trim()].filter(Boolean).join(', ') || 'À compléter')),
        ...(v.batch ? [row('info', 'fa-calendar-check', 'Précommande', esc((pre.find(b => b.id === v.batch) || {}).title || 'Fournée') + ', prête le ' + esc(frDate((pre.find(b => b.id === v.batch) || {}).ready_date)))] : []),
        row('info', 'fa-user', 'Vos coordonnées', esc([(v.name || '').trim(), (v.phone || '').trim()].filter(Boolean).join(', ') || 'À compléter')),
        row('pay', 'fa-wallet', 'Paiement', esc(payName()))].join('');
      if (sum.dataset.h !== html) { sum.innerHTML = html; sum.dataset.h = html; } // même raison que la barre d'étapes
    }
    const paintRecap = () => {
      el.querySelector('#recap').innerHTML = cartLines().map(l => `<div><span>${l.qty} × ${esc(l.p.name)}</span><b>${money(l.p.price * l.qty)}</b></div>`).join('')
        + (S.promo ? `<div class="disc"><span>Code ${esc(S.promo.code)} (${esc(S.promo.name)})</span><b>− ${money(S.promo.discount)}</b></div>` : '')
        + `<div class="recap-total"><span>${S.zones.length || mode() === 'pickup' ? 'Total à payer' : S.promo ? 'Total des produits' : 'Sous-total'}</span><b>${money(due())}</b></div>`
        + (mode() === 'pickup' ? '<div class="recap-ship"><span>Retrait sur place</span><b>gratuit</b></div>'
          : S.zones.length ? `<div class="recap-ship"><span>Livraison, à régler au livreur${f.elements.zone.value && f.elements.zone.value !== '__other' ? ', ' + esc(f.elements.zone.value) + (zoneOf(f.elements.zone.value) ? ' (' + esc(zoneOf(f.elements.zone.value).name) + ')' : '') : ''}</span><b>${fee() === null ? (f.elements.zone.value === '__other' ? 'à confirmer' : 'selon le quartier') : fee() ? money(fee()) : 'offerte'}</b></div>` : '');
      const so = el.querySelector('#sendOrder'), sl = sendLabel(); if (so.dataset.h !== sl) { so.innerHTML = sl; so.dataset.h = sl; } paintMode(); paintPay(); paintSteps(); if (cur === 'recap') paintSum();
    };
    function paintPay() {
      const k = f.querySelector('[name=pay]:checked')?.value || 'cash_on_delivery'; S.pay = k; const box = el.querySelector('#momoBox');
      if (k === 'cash_on_delivery') { box.hidden = true; box.innerHTML = ''; el.querySelector('#payHint').textContent = mode() === 'pickup' ? 'Vous payez au retrait (espèces ou Mobile Money sur place).' : 'Vous payez à la livraison (espèces ou Mobile Money au livreur).'; return; }
      const email = box.querySelector('[name=email]')?.value || store.get('myra_shop_me', {}).email || '';
      const onlineHtml = () => `<p class="hint"><i class="fa-solid fa-lock" aria-hidden="true"></i> Après « Envoyer », vous êtes dirigé vers la page de paiement sécurisée <b>SasPay</b> pour régler ${money(due())} ${k === 'card' ? 'par carte (Visa, Mastercard)' : 'avec ' + PROV(k)}. Votre commande passe « payée » automatiquement dès que SasPay confirme le paiement.</p>
        <label class="fld"><span>E-mail <small class="muted">(facultatif : pour recevoir le reçu)</small></span><input name="email" type="email" inputmode="email" autocomplete="email" maxlength="120" placeholder="vous@exemple.com" value="${esc(email)}"></label>`;
      if (k === 'card') {
        box.hidden = false;
        if (onlineOn('card')) { box.innerHTML = amtHtml() + onlineHtml(); el.querySelector('#payHint').textContent = 'Paiement par carte sécurisé (SasPay).'; return; }
        box.innerHTML = `${amtHtml()}<p class="hint">Après « Envoyer », vous serez redirigé vers la page de paiement sécurisée de notre partenaire (Visa, Mastercard). La commande est confirmée dès le paiement accepté.</p>`; el.querySelector('#payHint').textContent = 'Paiement par carte sécurisé.'; return; }
      const momo = k === 'mtn_momo'; const code = momo ? S.shop.momo_code : S.shop.airtel_code;
      const modes = modesOf(k); const picked = box.querySelector('[name=momomode]:checked')?.value;
      const keep = { ref: box.querySelector('[name=ref]')?.value || '', payer: box.querySelector('[name=payer]')?.value || '', mode: modes.includes(picked) ? picked : modes[0] };
      box.hidden = false;
      if (modes.length > 1 || keep.mode !== 'manual') {
        const LBL = { online: `<b>Payer maintenant en ligne</b> <small>(page sécurisée SasPay : vous validez avec votre code ${PROV(k)})</small>`,
          api: `<b>Recevoir la demande de paiement sur mon téléphone</b> <small>(recommandé : vous validez avec votre code ${PROV(k)})</small>`, manual: `J’ai déjà payé au code marchand <b>${esc(code)}</b>` };
        box.innerHTML = `${amtHtml()}
          ${modes.length > 1 ? `<div class="momo-modes">${modes.map(m => `<label><input type="radio" name="momomode" value="${m}" ${keep.mode === m ? 'checked' : ''}> ${LBL[m]}</label>`).join('\n          ')}</div>` : ''}
          ${keep.mode === 'online' ? onlineHtml() : keep.mode === 'manual' ? `<div class="two"><label class="fld"><span>Référence de la transaction *</span><input name="ref" maxlength="40" autocomplete="off" placeholder="Ex. : MP2611.1234.A56789" value="${esc(keep.ref)}"></label><label class="fld"><span>Numéro qui a payé</span><input name="payer" type="tel" inputmode="tel" placeholder="06 …" value="${esc(keep.payer)}"></label></div>`
            : `<label class="fld"><span>Numéro ${PROV(k)} qui va payer *</span><input name="payer" type="tel" inputmode="tel" placeholder="${momo ? '06' : '05'} …" value="${esc(keep.payer || f.elements.phone.value)}"></label>`}`;
        box.querySelectorAll('[name=momomode]').forEach(r => r.onchange = paintPay);
        el.querySelector('#payHint').textContent = keep.mode === 'online' ? `Paiement ${PROV(k)} sécurisé par SasPay : la commande est confirmée dès le paiement validé.` : keep.mode === 'manual' ? 'Nous vérifions votre paiement puis vous appelons pour la livraison.' : `Après « Envoyer », validez la demande ${PROV(k)} qui s’affiche sur votre téléphone.`;
        return;
      }
      box.innerHTML = `${amtHtml()}
        <ol class="momo-steps"><li>Ouvrez ${momo ? 'MTN MoMo (application ou menu USSD MTN)' : 'Airtel Money'} et choisissez <b>« Payer un marchand »</b>.</li>
          <li>Code marchand : <b class="momo-code">${esc(code)}</b> <button type="button" class="btn btn-ghost btn-xs" data-copy="${esc(code)}">Copier</button>${momo && S.shop.momo_name ? `<br><small>Nom affiché : <b>${esc(S.shop.momo_name)}</b></small>` : ''}</li>
          <li>Montant : <b>${money(due())}</b>, puis validez avec votre code secret.</li>
          <li>Recopiez ci-dessous la <b>référence (ID de transaction)</b> reçue par SMS.</li></ol>
        ${momo && S.shop.momo_number ? `<p class="hint">Vous pouvez aussi faire un transfert au <b>${esc(S.shop.momo_number)}</b>${S.shop.momo_name ? ' (' + esc(S.shop.momo_name) + ')' : ''}.</p>` : ''}
        ${S.shop.momo_instructions ? `<p class="hint">${esc(S.shop.momo_instructions)}</p>` : ''}
        <div class="two"><label class="fld"><span>Référence de la transaction *</span><input name="ref" maxlength="40" autocomplete="off" placeholder="Ex. : MP2611.1234.A56789" value="${esc(keep.ref)}"></label>
        <label class="fld"><span>Numéro qui a payé</span><input name="payer" type="tel" inputmode="tel" placeholder="06 …" value="${esc(keep.payer)}"></label></div>`;
      box.querySelector('[data-copy]').onclick = async e => { try { await navigator.clipboard.writeText(e.currentTarget.dataset.copy); e.currentTarget.textContent = 'Copié'; } catch (_) {} };
      el.querySelector('#payHint').textContent = 'Nous vérifions votre paiement puis vous appelons pour la livraison.';
    }
    f.addEventListener('change', e => { if (['pay', 'zone', 'mode'].includes(e.target.name)) paintRecap(); });
    el.querySelector('#seeTariffs2')?.addEventListener('click', openTariffs);
    f.addEventListener('input', e => { if (e.target.name === 'phone' || e.target.name === 'name') saveRemoteCart(f.elements.name.value.trim(), f.elements.phone.value.trim()); });
    if (me.phone) saveRemoteCart(me.name, me.phone);
    const promoMsg = (txt, ok) => { const m = el.querySelector('#promoMsg'); m.textContent = txt; m.className = 'promo-msg ' + (ok ? 'ok' : 'bad'); m.hidden = !txt; };
    async function applyPromo(silent) {
      const code = el.querySelector('#promoCode').value.trim().toUpperCase(); S.promoCode = code;
      if (!code) { S.promo = null; promoMsg(''); return paintRecap(); }
      const { data, error } = await sb.rpc('check_public_promo', { p_code: code, p_subtotal: cartTotal() });
      if (error || !data) { S.promo = null; if (!silent) promoMsg(/^[A-ZÀ-Ü]/.test(error?.message || '') && !/function|permission/i.test(error.message) ? error.message : 'Code promo indisponible pour le moment.', false); return paintRecap(); }
      S.promo = { code: data.code, name: data.name, discount: Number(data.discount || 0) }; promoMsg(`Code appliqué : ${money(S.promo.discount)} de remise`, true); paintRecap();
    }
    el.querySelector('#promoApply').onclick = () => applyPromo(false);
    el.querySelector('#promoCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(false); } });
    paintRecap(); go(cur); if (S.promoCode) applyPromo(true);
    // Quartiers : recherche, et le résultat (zone, frais) s'affiche dès qu'un quartier est touché
    el.querySelector('#zoneSearch')?.addEventListener('input', e => { const q = norm(e.target.value);
      el.querySelectorAll('[data-zcard]').forEach(c => { let n = 0; c.querySelectorAll('.area').forEach(x => { const ok = !q || x.dataset.area.includes(q); x.hidden = !ok; if (ok) n++; }); c.hidden = !n; }); });
    f.addEventListener('change', e => { if (e.target.name === 'zone' && cur === 'zone') setTimeout(() => (el.querySelector('#otherFld:not([hidden])') || el.querySelector('#zoneFee:not([hidden])'))?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 30); });
    const syncWa = () => { wa.closest('.fld').classList.toggle('dim', same.checked); wa.disabled = same.checked; if (same.checked) wa.value = ''; };
    same.onchange = syncWa; syncWa();
    const bsel = f.elements.batch;   // V63 : la date suit la fournée choisie
    if (bsel) bsel.addEventListener('change', () => { const d = f.elements.date; if (!d) return; if (bsel.value) { d.value = bsel.selectedOptions[0].dataset.date || ''; d.readOnly = true; } else { d.readOnly = false; } });
    f.addEventListener('input', e => { e.target.closest('.fld')?.classList.remove('bad'); err.hidden = true; });
    f.addEventListener('change', () => { err.hidden = true; });
    f.onsubmit = async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      f.querySelectorAll('.bad').forEach(x => x.classList.remove('bad')); err.hidden = true;
      for (const x of steps()) { const r = check(x.id); if (r) return bad(...r); }   // toutes les étapes, dans l'ordre
      if (cur !== 'recap') return goTo('recap');
      if ((v.site_web || '').trim()) { err.textContent = 'La commande n’a pas pu être envoyée. Écrivez-nous sur WhatsApp.'; err.hidden = false; return; }   // champ piège rempli : robot
      if (Date.now() - opened < 3000) { err.textContent = 'Vérifiez votre commande, puis appuyez de nouveau sur le bouton pour l’envoyer.'; err.hidden = false; return; }
      const pickup = mode() === 'pickup';
      const pay = v.pay || 'cash_on_delivery';
      const mobile = ['mtn_momo', 'airtel_money'].includes(pay), md = mobile ? (modesOf(pay).includes(v.momomode) ? v.momomode : modesOf(pay)[0]) : '';
      const online = (pay === 'card' && onlineOn('card')) || md === 'online';   // V54 : paiement en ligne SasPay
      const momoApi = md === 'api';
      const btn = el.querySelector('#sendOrder'); btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Envoi en cours…'; btn.dataset.h = '';
      if (online) {   // Moyen fermé chez SasPay : on le dit AVANT d'enregistrer la commande
        try { const { data: c } = await sb.functions.invoke('myra-saspay', { body: { action: 'config' } });
          if (c?.open && c.open[pay] === false) { btn.disabled = false; btn.innerHTML = sendLabel(); err.textContent = `${pay === 'card' ? 'Le paiement par carte' : PROV(pay)} n’est pas encore disponible en ligne. Choisissez un autre moyen de paiement.`; err.hidden = false; return; }
        } catch (_) {}
      }
      const items = cartLines().map(l => ({ product_id: l.id, quantity: l.qty }));
      const args = { p_name: v.name.trim(), p_phone: v.phone.trim(), p_whatsapp: same.checked ? '' : (v.whatsapp || '').trim(), p_address: pickup ? '' : (v.address || '').trim(), p_zone: pickup ? '' : zoneVal(), p_delivery_date: v.date || null, p_notes: (v.notes || '').trim(), p_items: items };
      if (S.promo) args.p_promo_code = S.promo.code;
      if (pickup) args.p_fulfillment = 'pickup';
      if (online) { args.p_payment_method = pay; args.p_payment_reference = 'SASPAY'; }   // commande « non payée » jusqu'à la confirmation SasPay
      else if (pay === 'card') args.p_payment_method = 'card';
      else if (pay !== 'cash_on_delivery') { args.p_payment_method = pay; args.p_payment_reference = momoApi ? 'APP' + crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase() : (v.ref || '').trim(); if ((v.payer || '').trim()) args.p_payer_phone = v.payer.trim(); }
      if (v.sub) args.p_subscription = v.sub;
      args.p_cart_token = cartToken();
      const { data, error } = await sb.rpc('place_public_order', args);
      if (error || !data) {
        btn.disabled = false; btn.innerHTML = sendLabel();
        const msg = error?.message || ''; const friendly = /^[A-ZÀ-Ü][^]*\.$/.test(msg) && !/function|permission|relation|schema|JWT|fetch/i.test(msg);
        err.textContent = friendly ? msg : (navigator.onLine ? 'La commande n’a pas pu être envoyée. Réessayez dans un instant, ou écrivez-nous sur WhatsApp.' : 'Pas de connexion Internet. Vérifiez votre connexion puis réessayez.');
        err.hidden = false; return;
      }
      track('commande_envoyee', { value: Number(data.total) || 0, transaction_id: data.order_number, items: cartLines().map(l => ({ item_id: String(l.p.sku || l.p.id), item_name: l.p.name, price: Number(l.p.price) || 0, quantity: l.qty })) });
      store.set('myra_shop_me', { name: v.name.trim(), phone: v.phone.trim(), whatsapp: same.checked ? '' : (v.whatsapp || '').trim(), address: (v.address || '').trim() || me.address || '', zone: pickup ? (me.zone || '') : zoneVal(), mode: pickup ? 'pickup' : 'delivery', email: (v.email || '').trim() || me.email || '' });
      v.address = v.address || ''; v.zone = pickup ? '' : zoneVal(); v.pickup = pickup;
      const summary = cartLines().map(l => `• ${l.qty} × ${l.p.name}`).join('\n');
      try { const r = store.get('myra_shop_orders', []).filter(x => x !== data.order_number); r.unshift(data.order_number); localStorage.setItem('myra_shop_orders', JSON.stringify(r.slice(0, 6))); } catch (_) {}
      S.cart = []; S.promo = null; S.promoCode = ''; saveCart(); store.set('myra_cart_token', '');
      if (v.batch) {   // V63 : rattacher la commande à la fournée choisie (places vérifiées par la base)
        const b = pre.find(x => x.id === v.batch);
        try { const { data: pa, error: pe } = await sb.rpc('attach_public_preorder', { p_number: data.order_number, p_phone: v.phone, p_batch: v.batch });
          data.preorder = pe ? { attached: false, message: 'Nous vous confirmons la date de la fournée par téléphone.' } : { ...pa, title: b?.title, ready_date: b?.ready_date }; }
        catch (_) { data.preorder = { attached: false, message: 'Nous vous confirmons la date de la fournée par téléphone.' }; }
        loadPreorders();
      }
      if (online) { btn.innerHTML = '<i class="fa-solid fa-lock" aria-hidden="true"></i> Ouverture du paiement sécurisé…'; return goOnline(data, v, summary, pay); }
      if (momoApi) return momoWait(data, v, summary, pay);
      if (pay === 'card') { const { data: c, error: ce } = await sb.functions.invoke('myra-card', { body: { action: 'init', order_number: data.order_number, phone: v.phone } }); if (!ce && c?.url) { location.href = c.url; return; }
        let m = 'Le paiement par carte est momentanément indisponible.'; try { m = (await ce?.context?.json())?.error || c?.error || m; } catch (_) {} return done({ ...data, payment_status: 'unpaid', momo_error: m }, v, summary); }
      done(data, v, summary);
    };
  }

  /* V91 : commande par WhatsApp. Beaucoup de clients préfèrent écrire sur WhatsApp : on leur demande juste le nom,
     le téléphone, le quartier et un repère, la commande est enregistrée comme une commande de la boutique (elle arrive
     dans la gestion, paiement à la livraison), puis le bouton ouvre WhatsApp avec le numéro et tout le détail. */
  function openWaOrder() {
    const lines = cartLines(); if (!lines.length) return openCart();
    const me = store.get('myra_shop_me', {}), opened = Date.now();
    const meOther = String(me.zone || '').startsWith('Autre');
    const zoneSel = S.zones.length ? `<label class="fld"><span>Quartier *</span><select name="zone" required><option value="">Choisissez votre quartier</option>${S.zones.map(z => `<optgroup label="${esc(z.name)}, ${Number(z.fee) ? money(z.fee) : 'livraison offerte'}">${(z.areas || []).slice().sort((a, b) => a.localeCompare(b, 'fr')).map(a => `<option value="${esc(a)}" ${!meOther && norm(me.zone) === norm(a) ? 'selected' : ''}>${esc(a)}</option>`).join('')}</optgroup>`).join('')}<option value="__other" ${meOther ? 'selected' : ''}>Mon quartier n’est pas dans la liste</option></select></label>
        <label class="fld" id="waOther" ${meOther ? '' : 'hidden'}><span>Nom de votre quartier *</span><input name="other" maxlength="60" value="${esc(meOther ? String(me.zone).replace(/^Autre\s*:\s*/, '') : '')}" placeholder="Ex. : Djiri"></label>
        <p class="zone-fee" id="waFee" aria-live="polite" hidden></p>`
      : `<label class="fld"><span>Quartier *</span><input name="other" maxlength="60" required value="${esc(me.zone || '')}" placeholder="Ex. : Moungali"></label>`;
    const el = sheet(`${closeBtn}<h2 class="sh-title">Commander par WhatsApp</h2><p class="sh-sub">${cartCount()} article${cartCount() > 1 ? 's' : ''}, ${money(cartTotal())}. Paiement à la livraison.</p>
      <form id="waForm" novalidate><div class="hp" aria-hidden="true"><label>Ne pas remplir ce champ<input name="site_web" tabindex="-1" autocomplete="off"></label></div>
        <label class="fld"><span>Nom complet *</span><input name="name" autocomplete="name" required maxlength="120" value="${esc(me.name || '')}" placeholder="Ex. : Grâce Mabiala"></label>
        <label class="fld"><span>Téléphone *</span><input name="phone" type="tel" inputmode="tel" autocomplete="tel" required value="${esc(me.phone || '')}" placeholder="06 123 45 67"></label>
        ${zoneSel}
        <label class="fld"><span>Adresse ou repère *</span><input name="address" autocomplete="street-address" required maxlength="300" value="${esc(me.address || '')}" placeholder="N°, rue, repère (ex. : près de l’église…)"></label>
        ${dealBox(false)}
        <p class="form-err" id="waErr" role="alert" hidden></p>
        <button type="submit" class="btn btn-wa full" id="waSend"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Continuer sur WhatsApp</button>
        <button type="button" class="btn btn-ghost full" id="waBack">Retour au panier</button>
      </form>`, 'side');
    const f = el.querySelector('#waForm'), err = el.querySelector('#waErr');
    const zoneVal = () => { const z = f.elements.zone?.value ?? '__other'; return z === '__other' ? (S.zones.length ? 'Autre : ' : '') + (f.elements.other?.value || '').trim() : z; };
    const paintFee = () => { const b = el.querySelector('#waFee'); if (!b) return; const z = f.elements.zone.value; el.querySelector('#waOther').hidden = z !== '__other';
      const fee = z && z !== '__other' ? zoneFee(z) : null; b.hidden = !z; b.textContent = z === '__other' ? 'Frais de livraison confirmés par téléphone.' : fee === 0 ? 'Livraison offerte.' : fee != null ? `Livraison : ${money(fee)}, à régler au livreur.` : ''; };
    f.elements.zone?.addEventListener('change', paintFee); paintFee();
    el.querySelector('#waBack').onclick = openCart;
    f.addEventListener('input', () => { err.hidden = true; f.querySelectorAll('.bad').forEach(x => x.classList.remove('bad')); });
    const bad = (name, msg) => { const i = f.elements[name]; i?.closest('.fld')?.classList.add('bad'); err.textContent = msg; err.hidden = false; i?.focus(); };
    f.onsubmit = async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f)), digits = String(v.phone || '').replace(/\D/g, '');
      if ((v.name || '').trim().length < 2) return bad('name', 'Indiquez votre nom.');
      if (digits.length < 8 || digits.length > 15) return bad('phone', 'Numéro de téléphone invalide.');
      if (S.zones.length && !f.elements.zone.value) return bad('zone', 'Choisissez votre quartier.');
      if ((!S.zones.length || f.elements.zone.value === '__other') && (v.other || '').trim().length < 2) return bad('other', 'Indiquez le nom de votre quartier.');
      if ((v.address || '').trim().length < 3) return bad('address', 'Indiquez une adresse ou un repère.');
      if ((v.site_web || '').trim()) return bad('name', 'La commande n’a pas pu être envoyée. Écrivez-nous sur WhatsApp.');
      if (Date.now() - opened < 3000) { err.textContent = 'Vérifiez vos informations, puis appuyez de nouveau sur le bouton.'; err.hidden = false; return; }
      const btn = el.querySelector('#waSend'); btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Enregistrement…';
      const items = cartLines().map(l => ({ product_id: l.id, quantity: l.qty })), pr = dealPromo();
      const args = { p_name: v.name.trim(), p_phone: v.phone.trim(), p_whatsapp: '', p_address: v.address.trim(), p_zone: zoneVal(), p_delivery_date: null, p_notes: 'Commande envoyée par WhatsApp', p_items: items, p_cart_token: cartToken() };
      if (pr && cartTotal() >= Number(pr.min_order || 0)) args.p_promo_code = pr.code;
      let { data, error } = await sb.rpc('place_public_order', args);
      if (error && args.p_promo_code && /code promo|valable/i.test(error.message || '')) { delete args.p_promo_code; ({ data, error } = await sb.rpc('place_public_order', args)); }
      if (error || !data) {
        btn.disabled = false; btn.innerHTML = '<i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Continuer sur WhatsApp';
        const msg = error?.message || ''; const friendly = /^[A-ZÀ-Ü][^]*\.$/.test(msg) && !/function|permission|relation|schema|JWT|fetch/i.test(msg);
        err.textContent = friendly ? msg : (navigator.onLine ? 'La commande n’a pas pu être enregistrée. Réessayez dans un instant.' : 'Pas de connexion Internet. Vérifiez votre connexion puis réessayez.'); err.hidden = false; return;
      }
      track('commande_envoyee', { value: Number(data.total) || 0, transaction_id: data.order_number, items: cartLines().map(l => ({ item_id: String(l.p.sku || l.p.id), item_name: l.p.name, price: Number(l.p.price) || 0, quantity: l.qty })) });
      store.set('myra_shop_me', { ...me, name: v.name.trim(), phone: v.phone.trim(), address: v.address.trim(), zone: zoneVal(), mode: 'delivery' });
      const summary = cartLines().map(l => `• ${l.qty} × ${l.p.name}`).join('\n');
      try { const r = store.get('myra_shop_orders', []).filter(x => x !== data.order_number); r.unshift(data.order_number); localStorage.setItem('myra_shop_orders', JSON.stringify(r.slice(0, 6))); } catch (_) {}
      S.cart = []; S.promo = null; S.promoCode = ''; saveCart(); store.set('myra_cart_token', '');
      done({ ...data, via_wa: true }, { name: v.name, phone: v.phone, address: v.address.trim(), zone: zoneVal(), pickup: false }, summary);
    };
  }

  /* V54 : paiement en ligne SasPay. Le serveur lit le montant de la commande dans la base (jamais celui du navigateur), ouvre la
     page de paiement sécurisée SasPay, et la commande ne passe « payée » qu'après vérification serveur (page paiement.html). */
  async function goOnline(r, v, summary, pay) {
    const { data: s, error } = await sb.functions.invoke('myra-saspay', { body: { action: 'start', order_number: r.order_number, phone: v.phone, method: pay, email: (v.email || '').trim() } });
    if (!error && s?.url && /^https:\/\//.test(s.url)) { store.set('myra_saspay_last', { t: s.token, n: r.order_number }); location.href = s.url; return; }
    let m = 'Le paiement en ligne est momentanément indisponible.'; try { m = (await error?.context?.json())?.error || s?.error || m; } catch (_) {}
    done({ ...r, payment_status: 'unpaid', online_error: m }, v, summary);
  }

  /* Paiement MTN MoMo automatique : demande envoyée au téléphone du client, puis vérification toutes les 4 secondes */
  async function momoWait(r, v, summary, pay = 'mtn_momo') {
    const fn = pay === 'airtel_money' ? 'myra-airtel' : 'myra-momo', prov = PROV(pay);
    const sh = () => sheet(`${closeBtn}<div class="ok momo-wait"><span class="ok-ico"><i class="fa-solid fa-mobile-screen" aria-hidden="true"></i></span><h2>Validez le paiement sur votre téléphone</h2>
      <p>Une demande de <b>${money(r.total)}</b> a été envoyée au <b>${esc(v.payer)}</b>. Saisissez votre code secret ${prov} pour confirmer.</p><p class="muted" id="mwState"><i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> En attente de votre validation…</p>
      <button type="button" class="btn btn-ghost full" id="mwSkip">Payer plus tard / au code marchand</button></div>`, 'side');
    sh(); let stop = false; layer.querySelector('#mwSkip').onclick = () => { stop = true; done({ ...r, payment_status: 'to_verify' }, v, summary); };
    const fail = m => { if (stop) return; stop = true; done({ ...r, payment_status: 'to_verify', momo_error: m }, v, summary); };
    const { data: q, error } = await sb.functions.invoke(fn, { body: { action: 'request', order_number: r.order_number, phone: v.phone, payer: v.payer } });
    if (error || !q?.reference) { let m = `La demande ${prov} n’a pas pu être envoyée.`; try { m = (await error?.context?.json())?.error || q?.error || m; } catch (_) {} return fail(m); }
    const t0 = Date.now();
    while (!stop && Date.now() - t0 < 180000) {
      await new Promise(res => setTimeout(res, 4000)); if (stop) return;
      const { data: st } = await sb.functions.invoke(fn, { body: { action: 'status', reference: q.reference } }).catch(() => ({}));
      if (st?.status === 'SUCCESSFUL') { stop = true; return done({ ...r, payment_status: 'paid' }, v, summary); }
      if (st?.status === 'FAILED' || st?.status === 'REJECTED') return fail('Paiement refusé ou annulé sur le téléphone.');
    }
    fail('Nous n’avons pas encore reçu la validation.');
  }

  function paintTariffs() {
    const box = $('#tarifs'); if (!box || !S.zones.length) return;
    const free = Number(S.shop.free_delivery_from);
    const wa = S.wa ? waLink('Bonjour, je voudrais connaître les frais de livraison pour mon quartier.') : '';
    box.innerHTML = `<h3>Nos tarifs de livraison à Brazzaville</h3><div class="tz-list">${S.zones.map(z => zoneCard(z, false)).join('')}${canPickup() ? pickupCard() : ''}
      <div class="tz tz-info"><span class="tz-ico" aria-hidden="true"><i class="fa-solid ${free ? 'fa-gift' : 'fa-motorcycle'}"></i></span>
        <span class="tz-body"><span class="tz-head"><b>${free ? `Livraison offerte dès ${money(free)}` : 'Livraison à domicile'}</b></span>
        <span class="tz-txt">Les frais de livraison se règlent directement au livreur, à la réception.</span>
        <span class="tz-acts"><button type="button" class="tz-btn" data-tarifs>Voir tous les quartiers</button>${wa ? `<a class="tz-link" href="${esc(wa)}" target="_blank" rel="noopener">Nous écrire</a>` : ''}</span></span></div></div>`;
    box.hidden = false; box.querySelectorAll('[data-tarifs]').forEach(b => b.onclick = openTariffs);
  }

  function done(r, v, summary) {
    const msg = `Bonjour, je viens de passer la commande ${r.order_number} sur votre boutique en ligne :\n${summary}\nTotal : ${money(r.total)}${Number(r.delivery_fee) ? '\nLivraison : ' + money(r.delivery_fee) + ' (à régler au livreur)' : ''}${(v.ref || '').trim() ? '\nPayé par ' + PROV(r.payment_method) + ' (réf. ' + v.ref.trim() + ')' : r.payment_status === 'paid' ? '\nPayé par ' + PROV(r.payment_method) + '' : ''}\nNom : ${v.name.trim()}\n${v.pickup ? 'Je viens récupérer la commande.' : 'Adresse : ' + v.address.trim() + (r.zone || v.zone ? ' (' + (r.zone || v.zone) + ')' : '')}`;
    const link = waLink(msg);
    sheet(`${closeBtn}<div class="ok">
      <span class="ok-ico"><i class="fa-solid fa-check" aria-hidden="true"></i></span>
      <h2>Merci ${esc(v.name.trim().split(' ')[0])}, votre commande est reçue</h2>
      <p class="ok-sub">Votre commande est bien enregistrée. Gardez son numéro pour la suivre.</p>
      <div class="ok-tab">
        <div class="ok-row"><span>N° de commande</span><b class="ok-num">${esc(r.order_number)}</b><button type="button" class="ok-copy" id="okCopy" aria-label="Copier le numéro de commande"><i class="fa-regular fa-copy" aria-hidden="true"></i></button></div>
        <div class="ok-row ok-total"><span>Total à payer</span><b>${money(r.total)}</b></div>
        ${Number(r.discount) ? `<div class="ok-row"><span>Remise incluse</span><b>− ${money(r.discount)}</b></div>` : ''}
        <div class="ok-row"><span>Réception</span><b>${r.fulfillment === 'pickup' ? 'Retrait sur place' : 'Livraison à domicile'}</b></div>
        <div class="ok-row"><span>Date</span><b>${esc(new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }))}</b></div>
      </div>
      ${Number(r.delivery_fee) ? `<p class="ok-pay ship"><i class="fa-solid fa-motorcycle" aria-hidden="true"></i> Livraison : <b>${money(r.delivery_fee)}</b> à régler directement au livreur à la réception.</p>` : ''}
      ${r.payment_status === 'paid' ? `<p class="ok-pay"><i class="fa-solid fa-circle-check" aria-hidden="true"></i> Paiement ${r.payment_method === 'airtel_money' ? 'Airtel Money' : 'MTN MoMo'} reçu, merci.</p>` : ''}
      ${r.momo_error ? `<p class="ok-pay warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${esc(r.momo_error)} Vous pouvez payer au code marchand <b>${esc(S.shop.momo_code || '')}</b> puis nous envoyer la référence sur WhatsApp.</p>` : ''}
      ${r.online_error ? `<p class="ok-pay warn"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${esc(r.online_error)} Votre commande est bien enregistrée : vous pouvez payer à la livraison, ou réessayer le paiement en ligne depuis « Suivre ma commande ».</p>` : ''}
      ${r.payment_status === 'to_verify' && !r.momo_error ?'<p class="ok-pay"><i class="fa-solid fa-mobile-screen" aria-hidden="true"></i> Paiement Mobile Money reçu : nous le vérifions et vous confirmons la livraison.</p>' : ''}
      ${r.preorder ? (r.preorder.attached ? `<p class="ok-pay"><i class="fa-solid fa-calendar-check" aria-hidden="true"></i> Précommande réservée sur <b>${esc(r.preorder.title || 'la fournée')}</b>, prête le <b>${esc(frDate(r.preorder.ready_date))}</b>. Nous vous prévenons dès qu’elle est prête.</p>` : `<p class="ok-pay warn"><i class="fa-solid fa-calendar-xmark" aria-hidden="true"></i> ${esc(r.preorder.message || 'Nous vous confirmons la date par téléphone.')}</p>`) : ''}
      ${r.subscription ? '<p class="ok-pay"><i class="fa-solid fa-repeat" aria-hidden="true"></i> Votre demande d’abonnement est enregistrée : nous vous appelons pour la confirmer.</p>' : ''}
      ${r.fulfillment === 'pickup' ? `<p class="ok-pay"><i class="fa-solid fa-store" aria-hidden="true"></i> Retrait sur place${S.shop.pickup_address ? ' : ' + esc(S.shop.pickup_address) : ''}. Nous vous prévenons dès que votre commande est prête.</p>` : ''}
      ${r.fee_to_confirm ? '<p class="ok-pay warn"><i class="fa-solid fa-motorcycle" aria-hidden="true"></i> Votre quartier n’est pas dans nos zones : nous vous confirmons les frais de livraison par téléphone.</p>' : ''}
      <p class="muted">${r.via_wa && link ? 'Dernière étape : touchez le bouton ci-dessous, WhatsApp s’ouvre avec votre commande, il suffit d’envoyer le message.' : `Nous vous appelons très vite au <b>${esc(v.phone.trim())}</b> pour confirmer la commande${r.fulfillment === 'pickup' ? ' et l’heure de retrait' : ' et la livraison'}.`}</p>
      ${link ? `<a class="btn btn-wa full" href="${esc(link)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> ${r.via_wa ? 'Envoyer ma commande sur WhatsApp' : 'Recevoir la confirmation sur WhatsApp'}</a>` : ''}
      ${r.fulfillment !== 'pickup' && navigator.geolocation ? `<button type="button" class="btn btn-ghost full" id="okGeo"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> Partager ma position pour faciliter la livraison</button>` : ''}
      <a class="btn btn-line full" href="commande.html?n=${encodeURIComponent(r.order_number)}"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> Suivre ma commande</a>
      <button type="button" class="btn btn-ghost full" data-close>Continuer mes achats</button></div>`, 'side');
    layer.querySelector('#okCopy')?.addEventListener('click', () => { const ok = () => toast('Numéro de commande copié'); try { navigator.clipboard.writeText(r.order_number).then(ok, () => toast(r.order_number)); } catch (_) { toast(r.order_number); } });
    layer.querySelector('#okGeo')?.addEventListener('click', e => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Localisation…';
      navigator.geolocation.getCurrentPosition(async p => { const { data: saved, error } = await sb.rpc('set_order_location', { p_number: r.order_number, p_phone: v.phone, p_lat: p.coords.latitude, p_lng: p.coords.longitude });
          b.innerHTML = error || saved === false ? 'Position non envoyée : réessayez depuis « Suivre ma commande »' : '<i class="fa-solid fa-check" aria-hidden="true"></i> Position partagée : le livreur viendra directement chez vous'; },
        () => { b.disabled = false; b.textContent = 'Autorisez la localisation puis réessayez'; }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }); });
  }

  let toastT = null;
  function toast(msg) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }

  /* ---------- Catalogue ---------- */
  /* V65 : carte produit « grande marque » : photo sur fond ivoire, catégorie, nom, note, disponibilité et poids,
     prix bien visible, bouton plein « Ajouter au panier » et lien WhatsApp. Mêmes données réelles qu'avant. */
  const dot = t => { t = String(t || '').trim(); return t && !/[.!?…]$/.test(t) ? t + '.' : t; };
  const fr1 = n => Number(n || 0).toFixed(1).replace('.', ',');
  const card = (p, rank) => `<article class="card">
      <button type="button" class="card-hit" data-open="${esc(p.id)}" aria-label="${esc(p.name)}, ${money(p.price)}"></button>
      ${rank ? `<span class="rank" aria-hidden="true">${rank}</span>` : ''}
      <div class="card-media">${thumb(p, 'card-img')}${!p.available ? '<span class="tag">Sur commande</span>' : p.bundle ? '<span class="tag gift"><i class="fa-solid fa-gift" aria-hidden="true"></i> Coffret</span>' : p.is_new ? '<span class="tag new">Nouveau</span>' : ''}<span class="card-look" aria-hidden="true"><i class="fa-regular fa-eye"></i> Voir le produit</span></div>
      <div class="card-body">
        ${p.category ? `<small class="card-cat">${esc(p.category)}</small>` : ''}
        <h3>${esc(p.name)}</h3>
        ${p.reviews ? `<p class="card-rate">${stars(p.rating)} <span>${fr1(p.rating)}, ${p.reviews} avis</span></p>` : ''}
        ${rank ? '' : metaHtml(p, 'card-meta')}
        ${p.description && !rank ? `<p class="card-desc">${esc(p.description)}</p>` : ''}
        <p class="price">${money(p.price)}<small>${unitLabel(p)}</small></p>
        ${rank ? '' : packHtml(p)}
        ${S.shop.open !== false ? `<div class="card-acts"><button type="button" class="add" data-add="${esc(p.id)}"><i class="fa-solid fa-basket-shopping" aria-hidden="true"></i> Ajouter au panier</button>${!rank && S.wa ? `<a class="card-wa" href="${esc(waLink(`Bonjour, je souhaite commander : ${p.name}`))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Commander sur WhatsApp</a>` : ''}</div>` : ''}
      </div></article>`;
  function bindCards(root) {
    root.querySelectorAll('[data-open]').forEach(b => b.onclick = () => openProduct(b.dataset.open));
    root.querySelectorAll('[data-pack]').forEach(b => b.onclick = e => { e.stopPropagation(); addPack(b.dataset.pack, Number(b.dataset.n)); });
    root.querySelectorAll('[data-add]').forEach(b => b.onclick = async e => {
      e.stopPropagation(); let p = byId(b.dataset.add); const fm = formatsOf(p);
      if (fm.length > 1 && M()) {
        const id = await M().choose({ title: 'Choisissez votre format', sub: `${String(p.name).replace(WEIGHT, '').trim()}, prix réels de la boutique`, ok: 'Ajouter au panier', value: p.id,
          options: fm.map(x => ({ value: x.id, title: weightOf(x), desc: x.available ? 'Disponible' : 'Sur commande : délai confirmé par téléphone', price: money(x.price), img: x.image, icon: 'fa-jar' })) });
        if (!id || !byId(id)) return; p = byId(id);
      }
      addToCart(p.id, 1); toast(`${p.name} ajouté au panier`);
      b.classList.add('done'); b.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i> Ajouté'; setTimeout(() => { b.classList.remove('done'); b.innerHTML = '<i class="fa-solid fa-basket-shopping" aria-hidden="true"></i> Ajouter au panier'; }, 1600);
    });
  }
  const catName = () => S.cat ? (S.categories.find(c => c.id === S.cat)?.name || 'Catégorie') : 'Toutes catégories';
  function setCat(id, scroll) { S.cat = id; S.limit = 12; $('#searchCatLbl').textContent = catName(); paintChips(); paintCats(); paintGrid(); if (scroll) $('#produits').scrollIntoView({ behavior: 'smooth' }); }
  async function chooseCat() {
    if (!M()) return;
    const v = await M().choose({ title: 'Choisir une catégorie', sub: 'Les produits affichés sont filtrés selon votre choix.', value: S.cat,
      options: [{ value: '', title: 'Toutes catégories', desc: `${S.products.length} produit${S.products.length > 1 ? 's' : ''}`, icon: 'fa-border-all' }]
        .concat(S.categories.map(c => { const n = c.count ?? S.products.filter(p => p.category_id === c.id).length; return { value: c.id, title: c.name, desc: `${n} produit${n > 1 ? 's' : ''}`, img: c.image, icon: 'fa-jar' }; })) });
    if (v !== null) setCat(v, true);
  }
  function paintChips() {
    const chips = [['', 'Tout']].concat(S.categories.map(c => [c.id, c.name]));
    $('#chips').hidden = S.categories.length < 2;
    $('#chips').innerHTML = chips.map(([id, n]) => `<button type="button" role="tab" aria-selected="${S.cat === id}" class="chip ${S.cat === id ? 'on' : ''}" data-cat="${esc(id)}">${esc(n)}</button>`).join('');
    $('#chips').querySelectorAll('[data-cat]').forEach(b => b.onclick = () => setCat(b.dataset.cat));
  }
  function paintCats() {
    const firstImg = id => (S.products.find(p => (!id || p.category_id === id) && p.image) || {}).image;
    const tiles = S.categories.map(c => ({ id: c.id, name: c.name, img: c.image || firstImg(c.id), n: c.count ?? S.products.filter(p => p.category_id === c.id).length }));
    const all = { id: '', name: 'Tous les produits', img: '', n: S.products.length, icon: 'fa-border-all' };
    $('#cats').innerHTML = [...tiles, all].map(t => `<button type="button" class="cat ${S.cat === t.id ? 'on' : ''}" data-tile="${esc(t.id)}"><span class="cat-img">${t.img ? `<img src="${esc(t.img)}" alt="" loading="lazy">` : `<i class="fa-solid ${t.icon || 'fa-jar'}" aria-hidden="true"></i>`}</span><b>${esc(t.name)}</b><small>${t.n} produit${t.n > 1 ? 's' : ''}</small></button>`).join('');
    $('#cats').querySelectorAll('[data-tile]').forEach(b => b.onclick = () => setCat(b.dataset.tile, true));
    // V51 : une seule catégorie = section inutile (le même pot répété) ; elle revient dès la 2e catégorie
    $('#categories').hidden = S.categories.length < 2; $('#navCats').hidden = S.categories.length < 2;
  }
  function paintGrid() {
    const q = S.q.trim().toLowerCase();
    const list = S.products.filter(p => (!S.cat || p.category_id === S.cat) && (!q || (p.name + ' ' + (p.description || '') + ' ' + (p.category || '')).toLowerCase().includes(q)));
    $('#grid').classList.toggle('few', list.length > 0 && list.length <= 2); $('#grid').classList.toggle('one', list.length === 1);
    $('#grid').innerHTML = list.slice(0, S.limit).map(p => card(p)).join('') || `<div class="none"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><p>${S.products.length ? 'Aucun produit ne correspond à votre recherche.' : 'Nos produits arrivent très bientôt.'}</p></div>`;
    $('#moreBtn').hidden = list.length <= S.limit; $('#moreBtn').textContent = `Voir plus (${list.length - S.limit})`;
    $('#catSub').textContent = list.length < 2 && !S.cat ? '' : `${list.length} produit${list.length > 1 ? 's' : ''}${S.cat ? ', ' + (S.categories.find(c => c.id === S.cat)?.name || '') : ''}`;
    bindCards($('#grid'));
  }
  function paintHero() {
    const art = $('#heroArt'), minPrice = Math.min(...S.products.map(p => p.price).filter(Boolean));
    const rated = S.products.filter(p => p.reviews); const avg = rated.length ? rated.reduce((n, p) => n + p.rating * p.reviews, 0) / rated.reduce((n, p) => n + p.reviews, 0) : 0;
    art.querySelectorAll('.ha-badge,.ha-rate').forEach(x => x.remove());
    if (isFinite(minPrice)) art.insertAdjacentHTML('beforeend', `<div class="ha-badge">À partir de<b>${money(minPrice)}</b></div>`);
    if (avg && rated.reduce((n, p) => n + p.reviews, 0) >= 3) art.insertAdjacentHTML('beforeend', `<div class="ha-rate"><i class="fa-solid fa-star" aria-hidden="true"></i> ${fr1(avg)} / 5, ${rated.reduce((n, p) => n + p.reviews, 0)} avis</div>`);
    // Image d'accueil choisie dans Paramètres : affichée en bannière, en entier (pas de texte coupé sur téléphone)
    const bn = $('#brandBanner');
    if (S.shop.hero_image) { if (bn.dataset.src !== S.shop.hero_image) { bn.innerHTML = `<img src="${esc(S.shop.hero_image)}" width="1600" height="533" alt="${esc(S.company.name || 'Les Saveurs de Myra')}, la Marinade Universelle" loading="lazy" decoding="async">`; bn.dataset.src = S.shop.hero_image; } bn.hidden = false; }
    else { bn.hidden = true; bn.innerHTML = ''; delete bn.dataset.src; }
  }
  const promoLabel = pr => pr.type === 'percent' ? `${Number(pr.value)} % de remise` : `${money(pr.value)} de remise`;
  function usePromo(code) { S.promoCode = code; toast(`Code ${code} : il sera appliqué à votre commande`); $('#produits').scrollIntoView({ behavior: 'smooth' }); }
  /* V65 : l'offre à durée limitée a son propre bandeau (compte à rebours) : elle n'est pas répétée dans les bannières */
  const cdPromo = () => S.promos.filter(x => x.ends_at && new Date(x.ends_at) - Date.now() < 100 * 864e5).sort((a, b) => a.ends_at.localeCompare(b.ends_at))[0];
  /* V91 : offre à seuil rendue facile à atteindre. Le pack ajoute d'un coup le nombre d'articles qui atteint le seuil,
     le panier dit combien il en manque, et le code s'applique tout seul à la commande. Tout est lu dans l'offre réelle
     (seuil, remise, code) : si l'offre change dans la gestion, la boutique suit. Même calcul que la base (arrondi). */
  const dealPromo = () => { const pr = cdPromo() || S.promos.find(x => x.code); return pr && pr.code && Number(pr.value) > 0 ? pr : null; };
  const dealOff = (pr, sub) => Math.min(sub, pr.type === 'percent' ? Math.round(sub * Number(pr.value) / 100) : Number(pr.value));
  const packQty = (pr, p) => Number(p.price) > 0 ? Math.max(1, Math.ceil(Number(pr.min_order || 0) / Number(p.price))) : 0;
  const unitWord = (p, n) => { const u = String(p.unit || '').trim().toLowerCase(); if (!u) return n > 1 ? 'articles' : 'article'; return n > 1 && !/[sx]$/.test(u) ? u + 's' : u; };
  function packHtml(p) {
    const pr = dealPromo(); if (!pr || S.shop.open === false) return '';
    const n = packQty(pr, p); if (n < 2 || n > 50) return '';
    const full = Number(p.price) * n, off = dealOff(pr, full);
    return `<div class="pack"><span class="pack-t"><i class="fa-solid fa-gift" aria-hidden="true"></i><span><b>${esc(pr.name)} : ${n} ${esc(unitWord(p, n))}</b><small><s>${money(full)}</s> <b>${money(full - off)}</b> avec le code ${esc(pr.code)}</small></span></span><button type="button" class="pack-add" data-pack="${esc(p.id)}" data-n="${n}">Ajouter ${n} ${esc(unitWord(p, n))}</button></div>`;
  }
  function addPack(id, n) {
    const p = byId(id), pr = dealPromo(); if (!p) return;
    addToCart(p.id, n); if (pr && cartTotal() >= Number(pr.min_order || 0)) S.promoCode = pr.code;
    toast(pr ? `${n} ${unitWord(p, n)} ajoutés, le code ${pr.code} s’applique à votre commande` : `${p.name} ajouté au panier`);
  }
  const dealWords = pr => pr.type === 'percent' ? `${Number(pr.value)} % de remise` : `${money(pr.value)} de remise`;
  function dealBox(withBtn = true) {
    const pr = dealPromo(), lines = cartLines(); if (!pr || !lines.length) return '';
    const sub = cartTotal(), min = Number(pr.min_order || 0);
    if (sub >= min) { S.promoCode = pr.code; return `<p class="deal ok"><i class="fa-solid fa-gift" aria-hidden="true"></i><span>Code <b>${esc(pr.code)}</b> appliqué à votre commande : ${money(dealOff(pr, sub))} de remise.</span></p>`; }
    if (S.promoCode === pr.code) S.promoCode = '';
    const p = lines.map(l => l.p).sort((a, b) => a.price - b.price)[0], need = Math.ceil((min - sub) / Number(p.price || 1));
    if (!(need > 0) || need > 50) return '';
    return `<div class="deal"><i class="fa-solid fa-gift" aria-hidden="true"></i><span>Plus que ${need} ${esc(unitWord(p, need))} pour profiter de ${esc(dealWords(pr))} avec le code <b>${esc(pr.code)}</b>.</span>${withBtn ? `<button type="button" class="pack-add" data-dealadd="${esc(p.id)}" data-n="${need}">Ajouter ${need} ${esc(unitWord(p, need))}</button>` : ''}</div>`;
  }
  function paintPromos() {
    const imgs = S.products.filter(p => p.image).map(p => p.image), shown = cdPromo();
    const banners = S.promos.filter(pr => pr !== shown).slice(0, 2).map((pr, i) => ({ chip: promoLabel(pr) + (Number(pr.min_order) ? ` dès ${money(pr.min_order)}` : ''), title: pr.name, text: pr.description || 'Offre valable sur toute la boutique.', code: pr.code, img: imgs[i] || imgs[0] }));
    /* V75 : plus de cartes de remplissage (« Une cuillère suffit », « Livré chez vous ») qui répétaient le produit et la livraison :
       la section n'apparaît que s'il existe de vraies offres. */
    const offres = $('#offres'); if (offres) offres.hidden = !banners.length;
    document.querySelectorAll('a[href="#offres"]').forEach(a => { if (!banners.length) a.setAttribute('href', shown ? '#compte' : '#produits'); });
    // V65 : texte et photo côte à côte (la photo ne recouvre plus jamais le texte, sur téléphone elle passe au-dessus)
    $('#promos').innerHTML = banners.map((b, i) => `<article class="promo ${i ? 'mint' : ''}"><div class="promo-txt"><span class="promo-chip">${esc(b.chip)}</span><h3>${esc(String(b.title || '').replace(/(?<!\.)\.$/, ''))}</h3><p>${esc(b.text)}</p>${b.code ? `<p class="promo-act"><span class="promo-code">${esc(b.code)}</span><button type="button" class="btn btn-green btn-sm" data-code="${esc(b.code)}">J’en profite <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></p>` : `<a class="btn btn-green btn-sm" href="#produits">Découvrir <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></a>`}</div><div class="promo-art">${b.img ? `<img class="promo-img" src="${esc(b.img)}" alt="" loading="lazy" decoding="async">` : `<i class="fa-solid ${b.icon || 'fa-tag'} promo-ico" aria-hidden="true"></i>`}</div></article>`).join('');
    $('#promos').querySelectorAll('[data-code]').forEach(b => b.onclick = () => usePromo(b.dataset.code));
    $('#navPromo').hidden = !S.promos.length; $('#navPromo').setAttribute('href', shown ? '#compte' : '#offres');
  }
  let cdTimer = null;
  function paintCountdown() {
    clearInterval(cdTimer);
    const pr = cdPromo();
    $('#compte').hidden = !pr; if (!pr) return;
    const img = (S.products.find(p => p.image) || {}).image;
    $('#countdown').innerHTML = `<div class="cd-card"><div class="cd-head"><span class="promo-chip">${esc(promoLabel(pr))}, offre limitée</span><h2>${esc(pr.name)}</h2><p>${esc(dot(pr.description || 'Offre valable jusqu’à sa date de fin.'))}${Number(pr.min_order) ? ` Valable dès ${money(pr.min_order)} d’achats.` : ''}</p></div><div class="cd" id="cd" role="timer" aria-live="off"></div><div class="cd-foot"><p class="cd-code">Code <span class="promo-code">${esc(pr.code)}</span></p><button type="button" class="btn btn-yellow" data-code="${esc(pr.code)}">J’en profite <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div></div><div class="cd-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async">` : '<img src="assets/logo-les-saveurs-de-myra-256.webp" alt="" style="width:50%;border-radius:50%">'}</div>`;
    $('#countdown [data-code]').onclick = () => usePromo(pr.code);
    const tick = () => { let t = Math.max(0, Math.floor((new Date(pr.ends_at) - Date.now()) / 1000)); const d = Math.floor(t / 86400); t %= 86400; const h = Math.floor(t / 3600); t %= 3600; const m = Math.floor(t / 60), sec = t % 60; const f = n => String(n).padStart(2, '0');
      $('#cd').innerHTML = [[f(d), 'Jours'], [f(h), 'Heures']].map(([v, l], i) => `${i ? '<span>:</span>' : ''}<div><b>${v}</b><small>${l}</small></div>`).join(''); if (!t) clearInterval(cdTimer); };
    tick(); cdTimer = setInterval(tick, 60000);
  }
  function paintPopular() {
    const list = S.products.length < 3 ? [] : S.popular.map(byId).filter(Boolean).slice(0, 4);
    $('#populaires').hidden = !list.length; $('#navPop').hidden = !list.length; if (!list.length) return;
    $('#popGrid').innerHTML = list.map((p, i) => card(p, i + 1)).join(''); bindCards($('#popGrid'));
  }

  /* ---------- V65 : sections « grande marque », toutes construites avec les données réelles de la boutique ---------- */
  const PAYSHORT = { cash_on_delivery: 'Espèces', mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'Carte bancaire' };
  const cap = t => { t = String(t || '').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  // Bandeau de réassurance : frais dès le tarif le plus bas, livraison offerte, moyens de paiement, horaires
  /* V66 : mêmes informations réelles pour le bandeau de réassurance et la fiche produit (réglages de la boutique) */
  function assureData() {
    const free = Number(S.shop.free_delivery_from || 0), fees = S.zones.map(z => Number(z.fee)).filter(n => n >= 0), pays = PAYS();
    const cod = pays.some(x => x[0] === 'cash_on_delivery'), others = pays.filter(x => x[0] !== 'cash_on_delivery').map(x => PAYSHORT[x[0]] || x[1]);
    return { free, ship: fees.length ? `À Brazzaville, dès ${money(Math.min(...fees))} selon le quartier` : 'À Brazzaville, frais confirmés par téléphone',
      payB: cod ? 'Paiement à la livraison' : 'Paiement sécurisé', pay: others.length ? (cod ? 'Ou par ' : '') + others.join(', ') : 'Espèces ou Mobile Money au livreur' };
  }
  function paintAssure() {
    const d = assureData();
    $('#asShip').textContent = d.ship;
    $('#asFreeLi').hidden = !d.free; $('#asFree').textContent = d.free ? `Dès ${money(d.free)} d’achats` : '';
    $('#asPayB').textContent = d.payB; $('#asPay').textContent = d.pay;
    $('#asHours').textContent = S.shop.hours ? cap(S.shop.hours) : 'Par WhatsApp et par téléphone';
  }
  function trustHtml() {
    const d = assureData();
    const rows = [['fa-truck-fast', 'Livraison à domicile', d.ship],
      canPickup() && ['fa-store', 'Retrait gratuit sur place', S.shop.pickup_address ? cap(S.shop.pickup_address) : 'Adresse confirmée par téléphone'],
      d.free && ['fa-gift', 'Livraison offerte', `Dès ${money(d.free)} d’achats`],
      ['fa-hand-holding-dollar', d.payB, d.pay]].filter(Boolean);
    return `<ul class="pd-trust" aria-label="Livraison et paiement">${rows.map(([i, t, x]) => `<li><i class="fa-solid ${i}" aria-hidden="true"></i><span><b>${esc(t)}</b><small>${esc(x)}</small></span></li>`).join('')}</ul>`;
  }
  // Composition : liste lue dans la fiche produit (composition, allergènes, conservation), rien n'est écrit en dur
  function paintSavoir() {
    const p = S.products.find(x => x.ingredients); $('#savoir').hidden = !p; $('#navSavoir').hidden = !p; if (!p) return;
    const cat = S.categories.find(c => c.id === p.category_id);
    $('#svLead').textContent = (cat && cat.description) || p.description || '';
    $('#svIng').innerHTML = String(p.ingredients).replace(/[.\s]+$/, '').split(/\s*,\s*/).filter(Boolean).map(x => `<li>${esc(cap(x))}</li>`).join('');
    $('#svFacts').innerHTML = [['fa-leaf', '100 % naturelle', 'Sans arômes ni conservateurs artificiels'],
      p.storage && ['fa-snowflake', 'Conservation', p.storage],
      p.allergens && ['fa-circle-info', 'Allergène', 'Contient : ' + String(p.allergens).toLowerCase()],
      ['fa-location-dot', 'Made in Congo', 'Produite au Congo-Brazzaville']].filter(Boolean)
      .map(([i, t, d]) => `<li><i class="fa-solid ${i}" aria-hidden="true"></i><span><b>${esc(t)}</b>${esc(d)}</span></li>`).join('');
  }
  // Avis réels, seulement s'il y en a, jamais d'avis inventé.
  // V80 : tous les avis publiés de la boutique (get_shop_reviews), en cartes superposées qui défilent ; un avis masqué dans la gestion n'apparaît plus.
  const agoFr = v => { if (!v) return ''; const d = Math.floor((Date.now() - new Date(v)) / 864e5); if (d <= 0) return 'Aujourd’hui'; if (d === 1) return 'Hier'; if (d < 7) return `Il y a ${d} jours`; if (d < 30) { const w = Math.floor(d / 7); return `Il y a ${w} semaine${w > 1 ? 's' : ''}`; } if (d < 365) return `Il y a ${Math.floor(d / 30)} mois`; const y = Math.floor(d / 365); return `Il y a ${y} an${y > 1 ? 's' : ''}`; };
  let avTimer = null;
  function loadHomeReviews() {
    const sec = $('#avisClients'), A = window.MyraAvis; if (!sec) return;
    const top = S.products.filter(x => x.reviews).sort((a, b) => b.reviews - a.reviews)[0];
    const off = () => { sec.hidden = true; const n = $('#navAvis'); if (n) n.hidden = true; };
    if (!top || !A) return off();
    const key = S.products.map(x => x.id + ':' + (x.reviews || 0)).join(',');
    if (sec.dataset.key === key) return; sec.dataset.key = key;
    $('#avAll').onclick = () => openProduct(top.id);
    const shop = sb.rpc('get_shop_reviews').then(r => r.error ? sb.rpc('get_product_reviews', { p_product_id: top.id }) : r);
    shop.then(({ data, error }) => {
      const s = data?.summary || {}, list = (data?.reviews || []).filter(r => String(r.comment || '').trim()).slice(0, 6);
      if (error || !data || !s.count) return off();
      const nv = s.verified ?? (data.reviews || []).filter(r => r.verified).length;
      $('#avScore').innerHTML = `<b>${fr1(s.rating)}<small>/5</small></b><span class="avb-score-t">${A.stars(s.rating)}<span>${s.count} avis${nv ? `, dont ${nv} achat${nv > 1 ? 's' : ''} vérifié${nv > 1 ? 's' : ''}` : ''}</span></span>`;
      const card = (r, i) => `<figure class="avb-card" data-i="${i}" role="group" aria-roledescription="avis" aria-label="Avis ${i + 1} sur ${list.length}" ${i ? 'aria-hidden="true"' : ''}>
          <div class="avb-paper"><figcaption class="avb-top"><span class="avb-av" aria-hidden="true">${esc(String(r.author || '?').slice(0, 1).toUpperCase())}</span><span class="avb-who"><b>${esc(r.author || 'Client')}</b><small>${r.verified ? '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> Achat vérifié' : 'Client'}${r.product ? `, ${esc(r.product)}` : ''}</small></span>${A.stars(r.rating, 'avb-stars')}</figcaption>
          <blockquote>${esc(r.comment)}</blockquote>
          <time datetime="${esc(r.created_at || '')}">${esc(agoFr(r.created_at))}</time></div>
          ${r.reply ? `<p class="avb-reply"><b>Réponse des Saveurs de Myra</b>${esc(r.reply)}</p>` : ''}
        </figure>`;
      const body = $('#avBody');
      body.classList.toggle('solo', !list.length);
      body.innerHTML = list.length ? `<span class="avb-ghost" aria-hidden="true">AVIS</span><div class="avb-deck">${list.map(card).join('')}</div>`
        + (list.length > 1 ? `<div class="avb-nav"><button type="button" class="avb-arrow" data-go="-1" aria-label="Avis précédent"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i></button><div class="avb-dots">${list.map((_, i) => `<button type="button" data-dot="${i}" aria-label="Voir l’avis ${i + 1}" ${i ? '' : 'aria-current="true"'}></button>`).join('')}</div><button type="button" class="avb-arrow" data-go="1" aria-label="Avis suivant"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button></div>` : '')
        : `<p class="avb-solo">${s.count > 1 ? `${s.count} clients nous ont donné leur note.` : 'Un client nous a donné sa note.'} Vous pouvez être la première personne à laisser un commentaire.</p>`;
      sec.querySelector('[data-rate]').onclick = () => openReviewForm(top);
      let cur = 0; const cards = [...body.querySelectorAll('.avb-card')];
      const show = n => { cur = (n + cards.length) % cards.length; cards.forEach((c, i) => { c.classList.toggle('on', i === cur); c.setAttribute('aria-hidden', String(i !== cur)); }); body.querySelectorAll('[data-dot]').forEach((d, i) => d.toggleAttribute('aria-current', i === cur)); };
      if (cards.length) show(0);
      body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { show(cur + Number(b.dataset.go)); stop(); });
      body.querySelectorAll('[data-dot]').forEach(b => b.onclick = () => { show(Number(b.dataset.dot)); stop(); });
      let x0 = null; const deck = body.querySelector('.avb-deck');
      if (deck && cards.length > 1) { deck.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true }); deck.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { show(cur + (dx < 0 ? 1 : -1)); stop(); } }, { passive: true }); }
      clearInterval(avTimer); const stop = () => { clearInterval(avTimer); avTimer = null; };
      if (cards.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) avTimer = setInterval(() => { if (!document.hidden && !sec.matches(':hover')) show(cur + 1); }, 7000);
      sec.hidden = false; const n = $('#navAvis'); if (n) n.hidden = false;
    }, off);
  }
  // Questions fréquentes : chaque réponse vient des réglages de la boutique (tarifs, délais, paiement, retrait, fiche produit)
  function paintFaq() {
    const qa = [], free = Number(S.shop.free_delivery_from || 0), pays = PAYS(), p = S.products.find(x => x.storage || x.allergens || x.ingredients);
    if (S.zones.length) qa.push(['Combien coûte la livraison ?', `<p>Les frais dépendent de votre quartier :</p><ul>${S.zones.map(z => `<li><b>${esc(z.name)}</b> : ${Number(z.fee) ? money(z.fee) : 'offerte'}${z.delay ? `, ${esc(String(z.delay).toLowerCase())}` : ''}</li>`).join('')}</ul>${free ? `<p>La livraison est offerte dès ${money(free)} d’achats.</p>` : ''}${canPickup() ? '<p>Le retrait sur place est gratuit.</p>' : ''}<p><button type="button" class="linkish" data-faq-tarifs>Voir la liste des quartiers</button></p>`]);
    if (S.shop.delivery) qa.push(['Quand vais-je recevoir ma commande ?', `<p>${esc(S.shop.delivery)}</p><p>Au moment de commander, vous pouvez aussi choisir le jour de livraison souhaité.</p>`]);
    if (pays.length) qa.push(['Comment puis-je payer ?', `<ul>${pays.map(([, l, , d]) => `<li><b>${esc(l)}</b> : ${esc(d)}</li>`).join('')}</ul>`]);
    if (canPickup()) qa.push(['Puis-je venir chercher ma commande ?', `<p>Oui, le retrait sur place est gratuit${S.shop.pickup_address ? ` : ${esc(S.shop.pickup_address)}` : ''}.${S.shop.hours ? ` ${esc(cap(S.shop.hours))}.` : ''}</p>`]);
    if (Number(S.shop.min_order) > 0) qa.push(['Y a-t-il un minimum de commande ?', `<p>Oui, le minimum de commande est de ${money(S.shop.min_order)}.</p>`]);
    if (p?.storage) qa.push(['Comment conserver la marinade ?', `<p>${esc(p.storage)}</p>`]);
    if (p?.allergens || p?.ingredients) qa.push(['Que contient la marinade ? Y a-t-il des allergènes ?', `${p.ingredients ? `<p>${esc(p.ingredients)}</p>` : ''}${p.allergens ? `<p><b>Allergène :</b> ${esc(p.allergens)}.</p>` : ''}`]);
    qa.push(['Comment suivre ma commande ?', '<p>Après votre commande, vous recevez un numéro de commande. Saisissez-le avec votre numéro de téléphone sur la page <a href="commande.html">Suivre ma commande</a>.</p>']);
    $('#faqList').innerHTML = qa.map(([q, a]) => `<details class="faq-it"><summary>${esc(q).replace(/ ([?!:;])/g, '&nbsp;$1')}<i class="fa-solid fa-plus" aria-hidden="true"></i></summary><div class="faq-a">${a}</div></details>`).join('');
    $('#faqList').querySelectorAll('[data-faq-tarifs]').forEach(b => b.onclick = openTariffs);
    $('#faq').hidden = !qa.length; $('#navFaq').hidden = !qa.length;
  }
  // Pied de page : moyens de paiement réellement proposés par la boutique
  function paintFootPay() {
    const pays = PAYS(); $('#footPay').hidden = !pays.length;
    $('#footPay').innerHTML = `<span>Paiements acceptés</span>${pays.map(([k, , i]) => `<em><i class="fa-solid ${i}" aria-hidden="true"></i>${esc(PAYSHORT[k] || k)}</em>`).join('')}`;
  }

  function fill(data) {
    /* V57 : photos affichées en copie légère quand elle existe (js/public/photos.js) ; l'original reste la référence */
    const L = window.MyraPhoto ? window.MyraPhoto.lite : (u => u);
    S.shop = { ...(data.shop || {}) }; if (S.shop.hero_image) S.shop.hero_image = L(S.shop.hero_image);
    S.company = data.company || {}; CUR = S.company.currency || 'FCFA';
    S.categories = (data.categories || []).map(c => ({ ...c, name: String(c.name || '').trim(), image: c.image ? L(c.image) : c.image })); S.popular = data.popular || []; S.promos = data.promos || []; S.zones = data.zones || [];
    const cats = new Map(S.categories.map(c => [c.id, c.name]));
    S.products = (data.products || []).map(p => ({ ...p, price: Number(p.price || 0), category: cats.get(p.category_id) || '',
      image: p.image ? L(p.image) : p.image, images: Array.isArray(p.images) ? p.images.map(L) : p.images }));
    const name = S.company.name || 'Les saveurs de Myra';
    document.body.classList.toggle('un-produit', S.products.length < 2); // V96 : une seule marinade, pas de recherche ni de catégories
    const frTxt = s => String(s).replace(/(\d{1,3})\.(\d{3})(?!\d)/g, '$1\u202f$2').replace(/(\d)%/g, '$1\u00a0%'); // V96 : 30.000 → 30 000, 100% → 100 %
    if (S.shop.announcement) S.shop.announcement = frTxt(S.shop.announcement); if (S.shop.intro) S.shop.intro = frTxt(S.shop.intro);
    $('#shopName').textContent = name; $('#footName').textContent = name;
    if (S.shop.headline) { const words = S.shop.headline.trim().split(/\s+/); const last = words.pop(); $('#heroTitle').innerHTML = `${esc(words.join(' '))} <span class="hl">${esc(last)}<svg viewBox="0 0 200 14" aria-hidden="true" preserveAspectRatio="none"><path d="M3 10 C 50 2, 120 2, 197 8" /></svg></span>`; }
    if (S.shop.intro) $('#heroIntro').textContent = S.shop.intro;
    if (S.shop.announcement) $('#annonce').innerHTML = `<i class="fa-solid fa-bullhorn" aria-hidden="true"></i>${esc(S.shop.announcement)}`;
    if (!canPickup()) { const t = $('#step2T'), d = $('#step2P'); if (t) t.textContent = 'Votre quartier'; if (d) d.textContent = S.zones.length ? `Livraison selon votre quartier (${S.zones.map(z => z.name).join(', ')}).` : 'Livraison à domicile à Brazzaville.'; }
    if (S.shop.delivery) $('#deliveryInfo').textContent = S.shop.delivery + (Number(S.shop.min_order) > 0 ? ` Minimum de commande : ${money(S.shop.min_order)}.` : '');
    S.wa = waNum(S.shop.whatsapp || S.company.phone);
    paintTariffs(); // V87 : après S.wa, pour le lien « Nous écrire »
    if (S.wa) { const l = waLink('Bonjour, je souhaite passer une commande.'); ['#heroWa', '#waFloat', '#waTop', '#footWa'].forEach(s => { $(s).href = l; $(s).hidden = false; }); }
    if (S.company.phone) { const a = $('#anPhone'); a.href = 'tel:' + telIntl(S.company.phone); const sp = a.querySelector('span'); if (sp) sp.textContent = phoneFr(S.company.phone); a.hidden = false; }
    $('#footContact').innerHTML = [S.company.phone && `<li><a href="tel:${esc(telIntl(S.company.phone))}"><i class="fa-solid fa-phone" aria-hidden="true"></i>${esc(phoneFr(S.company.phone))}</a></li>`,
      S.wa && `<li><a href="${esc(waLink('Bonjour'))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i>WhatsApp</a></li>`,
      S.company.email && `<li><a href="mailto:${esc(S.company.email)}"><i class="fa-regular fa-envelope" aria-hidden="true"></i>${esc(S.company.email)}</a></li>`,
      S.company.address && !/@/.test(S.company.address) && `<li><i class="fa-solid fa-location-dot" aria-hidden="true"></i>${esc(S.company.address)}</li>`,
      S.shop.hours && `<li><i class="fa-regular fa-clock" aria-hidden="true"></i>${esc(S.shop.hours)}</li>`].filter(Boolean).join('');
    $('#socials').innerHTML = [['facebook', 'fa-facebook-f', 'Facebook'], ['instagram', 'fa-instagram', 'Instagram'], ['tiktok', 'fa-tiktok', 'TikTok']].filter(([k]) => /^https:\/\//.test(S.shop[k] || '')).map(([k, i, l]) => `<a href="${esc(S.shop[k])}" target="_blank" rel="noopener" aria-label="${l}"><i class="fa-brands ${i}" aria-hidden="true"></i></a>`).join('') + (S.wa ? `<a href="${esc(waLink('Bonjour'))}" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i></a>` : '');
    $('#searchCatLbl').textContent = catName();
    $('#closedBanner').hidden = S.shop.open !== false;
    paintHero(); paintAssure(); paintCats(); paintPromos(); paintChips(); paintGrid(); paintCountdown(); paintPopular(); paintSavoir(); paintFaq(); paintFootPay(); paintCart(); productsJsonLd(); loadHomeReviews();
    const deep = new URLSearchParams(location.search).get('p'); if (deep && byId(deep) && !layer.firstChild) openProduct(deep);
    if (new URLSearchParams(location.search).has('panier') && !layer.firstChild && cartCount()) openCart();
    document.dispatchEvent(new CustomEvent('myra:catalog', { detail: { shop: S.shop, company: S.company, products: S.products, zones: S.zones, wa: S.wa } }));
  }

  /* Données structurées des produits (Google : nom, photo, prix, disponibilité) */
  /* Tout vient du catalogue en direct (prix, disponibilité, photos, avis réels) : rien n'est écrit en dur */
  function productsJsonLd() {
    const brand = S.company.name || 'Les Saveurs de Myra', url = p => location.origin + '/boutique?p=' + encodeURIComponent(p.id);
    const O = u => window.MyraPhoto ? window.MyraPhoto.orig(u) : u; // Google reçoit les photos d'origine (pleine taille)
    const data = { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Marinades ' + brand,
      itemListElement: S.products.slice(0, 50).map((p, i) => ({ '@type': 'ListItem', position: i + 1, item: {
        '@type': 'Product', '@id': url(p), name: p.name, description: p.description || undefined, category: p.category || undefined,
        image: (Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : undefined)?.map(O),
        brand: { '@type': 'Brand', name: brand }, url: url(p),
        weight: gramsOf(p) ? { '@type': 'QuantitativeValue', value: gramsOf(p), unitCode: 'GRM' } : undefined,
        aggregateRating: p.reviews ? { '@type': 'AggregateRating', ratingValue: Number(p.rating).toFixed(1), reviewCount: p.reviews } : undefined,
        offers: { '@type': 'Offer', url: url(p), price: Number(p.price).toFixed(0), priceCurrency: 'XAF', itemCondition: 'https://schema.org/NewCondition',
          availability: p.available ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder', seller: { '@type': 'Organization', name: brand }, areaServed: { '@type': 'City', name: 'Brazzaville' } } } })) };
    let el = document.getElementById('productsLd');
    if (!el) { el = document.createElement('script'); el.type = 'application/ld+json'; el.id = 'productsLd'; document.head.appendChild(el); }
    el.textContent = JSON.stringify(data);
  }

  async function load() {
    const cached = store.get('myra_shop_catalog', null);
    if (cached) fill(cached);
    const { data, error } = await sb.rpc('get_public_catalog');
    if (error || !data) {
      if (!cached) document.dispatchEvent(new CustomEvent('myra:catalog-error'));
      if (!cached) $('#grid').innerHTML = `<div class="none"><i class="fa-solid fa-wifi" aria-hidden="true"></i><p>Impossible de charger les produits pour le moment.</p><button type="button" class="btn btn-green" id="retry">Réessayer</button></div>`;
      $('#retry')?.addEventListener('click', load); return;
    }
    store.set('myra_shop_catalog', data); fill(data);
    loadPreorders();
    sb.rpc('get_public_momo_api').then(r => { S.momoApi = !!r.data; }, () => {});
  }

  $('#search').addEventListener('input', e => { S.q = e.target.value; S.limit = 12; paintGrid(); });
  $('#searchForm').addEventListener('submit', e => { e.preventDefault(); S.q = $('#search').value; paintGrid(); $('#produits').scrollIntoView({ behavior: 'smooth' }); });
  $('#searchCat').addEventListener('click', chooseCat);
  /* V55 : tuiles « Idéale pour vos recettes » → fenêtre avec la recette (texte de /marinade) et la photo choisie dans la gestion */
  const useTiles = [...document.querySelectorAll('#usageTiles [data-use]')];
  useTiles.forEach(t => t.addEventListener('click', () => {
    if (!M()) return; const img = t.querySelector('.tile-img img')?.getAttribute('src');
    const m = M().open({ title: t.querySelector('b').textContent, sub: 'Avec la Marinade Universelle', cls: 'md-use',
      body: `<div class="use-photo">${img ? `<img src="${esc(img)}" alt="${esc(t.querySelector('b').textContent)}">` : `<i class="fa-solid ${esc(t.dataset.icon)}" aria-hidden="true"></i>`}</div><p class="md-text" style="text-align:left">${esc(t.querySelector('.tile-txt').textContent)}</p>`,
      foot: `<a class="btn btn-ghost" href="/marinade#recettes">Toutes nos recettes</a><button type="button" class="btn btn-green" data-buy>Commander la marinade <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></button>` });
    m.querySelector('[data-buy]').onclick = () => { M().close(); $('#produits').scrollIntoView({ behavior: 'smooth' }); };
  }));
  if (useTiles.length) sb.rpc('get_public_recipe_images').then(({ data }) => {
    if (!data || typeof data !== 'object') return;
    useTiles.forEach(t => { const u = data[t.dataset.use]; if (typeof u !== 'string' || !/^(https:\/\/|\/(?!\/))[^\s"<>]+$/.test(u)) return;
      t.querySelector('.tile-img').innerHTML = `<img src="${esc(window.MyraPhoto ? window.MyraPhoto.lite(u) : u)}" alt="" loading="lazy">`; });
    potTiles();
  }, potTiles);
  /* V96 : une recette sans photo choisie dans la gestion montre une vraie photo du pot, plus une icône sur fond de couleur */
  function potTiles() { const pots = ['assets/marinade/pot-500g-cuisine-560.webp', 'assets/marinade/pot-500g-dessus.webp', 'assets/marinade/pot-500g-560.webp']; let k = 0;
    useTiles.forEach(t => { const box = t.querySelector('.tile-img'); if (!box || box.querySelector('img')) return; box.classList.add('tile-pot'); box.innerHTML = `<img src="${pots[k++ % pots.length]}" alt="" loading="lazy">`; }); }
  $('#moreBtn').addEventListener('click', () => { S.limit += 12; paintGrid(); });
  const navLinks = [...document.querySelectorAll('.nav a[href^="#"]')];
  addEventListener('scroll', () => { const y = scrollY + 170; let cur = navLinks[0]; navLinks.forEach(a => { const t = document.querySelector(a.getAttribute('href')); if (t && !t.hidden && t.offsetTop <= y) cur = a; }); navLinks.forEach(a => a.classList.toggle('on', a === cur)); }, { passive: true });
  /* Menu hamburger (téléphone) */
  const navEl = document.querySelector('.nav'), burger = document.getElementById('menuBtn');
  function setMenu(open) {
    document.body.classList.toggle('menu-open', open); burger?.setAttribute('aria-expanded', String(open));
    if (open) { navEl?.querySelector('a')?.focus({ preventScroll: true }); } else burger?.focus({ preventScroll: true });
  }
  burger?.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
  document.querySelector('.nav-ov')?.addEventListener('click', () => setMenu(false));
  document.querySelector('.nav-close')?.addEventListener('click', () => setMenu(false));
  navEl?.querySelectorAll('a').forEach(a => a.addEventListener('click', () => { if (document.body.classList.contains('menu-open')) setMenu(false); }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) setMenu(false); });
  addEventListener('resize', () => { if (innerWidth > 860 && document.body.classList.contains('menu-open')) setMenu(false); });
  $('#searchToggle').addEventListener('click', e => { const open = document.body.classList.toggle('search-open'); e.currentTarget.setAttribute('aria-expanded', String(open)); if (open) setTimeout(() => $('#search').focus(), 50); });
  $('#cartBtn').onclick = openCart; $('#cartBar').onclick = openCart;
  $('#year').textContent = new Date().getFullYear();
  /* V70 : un lien du pied de page vers une section masquée (pas encore d'avis, pas de questions) est masqué lui aussi */
  document.querySelectorAll('.foot [data-sec]').forEach(a => {
    const sec = document.getElementById(a.dataset.sec), li = a.closest('li'); if (!li) return;
    const sync = () => { li.hidden = !sec || sec.hidden; }; sync();
    if (sec) new MutationObserver(sync).observe(sec, { attributes: true, attributeFilter: ['hidden'] });
  });
  window.MyraShop = { addToCart: (id, qty = 1) => { addToCart(id, qty); toast(`${byId(id)?.name || 'Produit'} ajouté au panier`); }, openProduct, openCart, openCheckout, money: n => money(n), waLink, weightOf, isOpen: () => S.shop.open !== false,
    recipeImages: () => sb.rpc('get_public_recipe_images'), // V52 : photos des recettes (page /marinade)
    // V72 : avis importants et rappels de panier
    cartInfo: () => ({ count: cartCount(), total: cartTotal(), lines: cartLines().map(l => ({ name: l.p.name, qty: l.qty })) }), busy: () => !!layer.firstChild, sb };
  if (S.cart.length) cartSince();
  load();
})();
