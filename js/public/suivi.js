/* Suivi de commande public (commande.html) : numéro de commande + téléphone → état, articles, montants.
   Une seule fonction sécurisée : get_public_order (aucune autre donnée n'est accessible). */
(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let CUR = 'FCFA';
  const money = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Number(n || 0)) + ' ' + CUR;
  const fdate = v => v ? new Date(v).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  const fdt = v => v ? new Date(v).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : '';
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } } };
  const cfg = window.MYRA_CONFIG || {};
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const STEPS = [['draft', 'Commande reçue', 'fa-receipt'], ['confirmed', 'Confirmée', 'fa-circle-check'], ['processing', 'En préparation', 'fa-kitchen-set'], ['ready', 'Prête', 'fa-box'], ['out_for_delivery', 'En livraison', 'fa-motorcycle'], ['delivered', 'Livrée', 'fa-house-circle-check']];
  const HEAD = { draft: ['Commande bien reçue', 'Nous vous appelons très vite pour la confirmer.', 'fa-receipt'], confirmed: ['Commande confirmée', 'Elle sera préparée très bientôt.', 'fa-circle-check'], processing: ['En préparation', 'Votre marinade est en préparation.', 'fa-kitchen-set'], ready: ['Commande prête', 'Elle part bientôt en livraison.', 'fa-box'], out_for_delivery: ['Votre commande est en route', 'Le livreur arrive bientôt chez vous.', 'fa-motorcycle'], delivered: ['Commande livrée', 'Merci, et bonne dégustation.', 'fa-house-circle-check'], cancelled: ['Commande annulée', 'Contactez-nous pour toute question.', 'fa-circle-xmark'] };

  const form = $('#trackForm'), out = $('#result'), err = $('#trackErr');
  const params = new URLSearchParams(location.search); const me = store.get('myra_shop_me', {});
  if (params.get('n')) form.number.value = params.get('n'); if (me.phone) form.phone.value = me.phone;
  const recent = store.get('myra_shop_orders', []);
  if (recent.length) { $('#recent').hidden = false; $('#recent').innerHTML = '<span>Mes dernières commandes :</span>' + recent.slice(0, 4).map(n => `<button type="button" data-n="${esc(n)}">${esc(n)}</button>`).join(''); $('#recent').querySelectorAll('[data-n]').forEach(b => b.onclick = () => { form.number.value = b.dataset.n; form.requestSubmit(); }); }

  function render(o, silent) {
    CUR = o.company?.currency || 'FCFA';
    const alias = { pending: 'draft', preparing: 'processing', in_delivery: 'out_for_delivery' };
    const st = o.status === 'converted' ? (o.sale_status === 'paid' ? 'delivered' : 'confirmed') : (alias[o.status] || o.status);
    const pick = o.fulfillment === 'pickup';
    const steps = pick ? STEPS.filter(s => s[0] !== 'out_for_delivery').map(s => s[0] === 'delivered' ? ['delivered', 'Récupérée', 'fa-store'] : s) : STEPS;
    const heads = pick ? { ...HEAD, ready: ['Votre commande vous attend', 'Elle est prête : vous pouvez venir la récupérer.', 'fa-store'], delivered: ['Commande récupérée', 'Merci, et bonne dégustation.', 'fa-store'] } : HEAD;
    const [h, sub, ico] = heads[st] || heads.draft; const idx = steps.findIndex(s => s[0] === st); const cancelled = st === 'cancelled';
    const wa = window.MyraSite?.wa; const help = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(`Bonjour, je souhaite des nouvelles de ma commande ${o.number}.`)}` : '';
    /* V66 : carte de commande (numéro à copier, barre d'avancement) et frise verticale des étapes */
    const pct = cancelled || idx < 0 ? 0 : Math.round((idx + 1) / steps.length * 100);
    out.innerHTML = `<div class="tr-hero ${cancelled ? 'bad' : ''}"><span class="ill"><i class="fa-solid ${ico}" aria-hidden="true"></i></span><h2>${esc(h)}</h2><p>${o.customer ? esc(o.customer) + ', ' : ''}${esc(sub)}</p>
        <p class="tr-num"><span>N° <b>${esc(o.number)}</b></span><button type="button" class="tr-copy" data-copy="${esc(o.number)}" aria-label="Copier le numéro de commande"><i class="fa-regular fa-copy" aria-hidden="true"></i></button></p>
        ${cancelled ? '' : `<div class="tr-prog" role="progressbar" aria-label="Avancement de la commande" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`}</div>
      ${cancelled ? '' : `<ol class="tl" aria-label="Avancement">${steps.map(([k, l, i], n) => `<li class="${n < idx ? 'done' : n === idx ? 'cur' : ''}"><span><i class="fa-solid ${n < idx ? 'fa-check' : i}" aria-hidden="true"></i></span><b>${esc(l)}</b>${n === idx ? '<small>En cours</small>' : ''}</li>`).join('')}</ol>`}
      ${geoBox(o)}
      <section class="box"><div class="box-h">Articles <span class="muted">${o.items.length}</span></div>${o.items.map(i => `<div class="tr-item"><span class="th">${i.image ? `<img src="${esc(window.MyraPhoto ? window.MyraPhoto.lite(i.image) : i.image)}" alt="">` : esc((i.name || '?').slice(0, 2).toUpperCase())}</span><span class="tx">${i.unit ? `<small>${esc(i.unit)}</small>` : ''}<b>${esc(i.name)}</b><em>${Number(i.quantity)} × ${money(i.price)}</em></span><b class="am">${money(i.total)}</b></div>`).join('')}</section>
      <section class="box soft"><div class="box-h">Récapitulatif</div>
        <div class="kv"><span>N° de commande</span><b>${esc(o.number)}</b></div>
        <div class="kv"><span>Passée le</span><b>${esc(fdt(o.created_at || o.order_date))}</b></div>
        ${o.requested_delivery_at ? `<div class="kv"><span>Livraison souhaitée</span><b>${esc(fdate(o.requested_delivery_at))}</b></div>` : ''}
        ${o.fulfillment === 'pickup' ? `<div class="kv"><span>Retrait sur place</span><b>${esc(o.pickup_address || 'Adresse communiquée par téléphone')}</b></div>` : `<div class="kv"><span>Adresse de livraison</span><b>${esc([o.delivery_address, o.delivery_zone].filter(Boolean).join(', ') || 'Non renseigné')}</b></div>`}
        <div class="kv"><span>Dernière mise à jour</span><b>${esc(fdt(o.updated_at))}</b></div></section>
      <section class="box"><div class="box-h">Montants</div>
        <div class="kv"><span>Produits</span><b>${money(o.subtotal)}</b></div>
        ${Number(o.discount) ? `<div class="kv ok"><span>Remise</span><b>− ${money(o.discount)}</b></div>` : ''}
        <div class="kv tot"><span>Total à payer à la boutique</span><b>${money(o.total)}</b></div>
        ${o.fulfillment === 'pickup' ? '' : `<div class="kv ship"><span>Livraison, à régler directement au livreur</span><b>${Number(o.delivery_fee) ? money(o.delivery_fee) : 'confirmée par téléphone'}</b></div>`}
        ${o.paid != null && Number(o.paid) > 0 ? `<div class="kv ok"><span>Déjà payé</span><b>${money(o.paid)}</b></div>` : ''}
        ${o.pay ? `<div class="kv ${o.pay.status === 'paid' ? 'ok' : ''}"><span>Paiement</span><b>${payText(o.pay)}</b></div>` : ''}</section>
      ${payOnline(o)}
      <div class="tr-actions">${help ? `<a class="btn btn-wa" href="${esc(help)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Une question ? WhatsApp</a>` : ''}<a class="btn btn-ghost" href="boutique.html"><i class="fa-solid fa-store" aria-hidden="true"></i> Retour à la boutique</a></div>
      <p class="tr-state ${cancelled ? 'bad' : ''}">${cancelled ? 'Commande annulée' : idx >= 0 ? `Étape ${idx + 1} sur ${STEPS.length}, ${esc(STEPS[idx][1])}` : ''}</p>`;
    out.hidden = false; if (!silent) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    out.querySelector('#geoShare')?.addEventListener('click', shareGeo);
    out.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => { const done = () => { b.classList.add('ok'); b.setAttribute('aria-label', 'Numéro copié'); b.innerHTML = '<i class="fa-solid fa-check" aria-hidden="true"></i>'; }; try { navigator.clipboard.writeText(b.dataset.copy).then(done, () => {}); } catch (_) {} });
    out.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => startOnline(b, o));
    clearTimeout(refreshT); trackStart(o);
  }
  /* V54 : paiement en ligne SasPay (MTN MoMo, Airtel Money, carte). Le montant est lu par le serveur dans la commande ;
     la commande ne passe « payée » qu'après vérification serveur auprès de SasPay (page paiement.html). */
  const PM = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', cash_on_delivery: 'À la livraison', card: 'Carte bancaire' };
  const ONL = { mtn_momo: ['MTN MoMo', 'fa-mobile-screen'], airtel_money: ['Airtel Money', 'fa-mobile-screen-button'], card: ['carte bancaire', 'fa-credit-card'] };
  function payText(p) {
    const onl = p.online;
    if (p.status !== 'paid' && onl && onl.status === 'PENDING') return `Paiement en ligne (${PM[onl.method] || 'SasPay'}), en attente de confirmation`;
    if (p.status !== 'paid' && onl && onl.status === 'REVIEW') return `Paiement en ligne (${PM[onl.method] || 'SasPay'}), en vérification par notre équipe`;
    if (p.status === 'unpaid' && onl && ['FAILED', 'CANCELLED', 'EXPIRED'].includes(onl.status)) return 'Paiement en ligne non abouti, à régler à la livraison ou en ligne';
    if (p.status === 'unpaid' && (!p.method || p.method === 'cash_on_delivery')) return 'À régler à la livraison';   // V66 : plus de « À la livraison, à la livraison »
    return `${PM[p.method] || 'À la livraison'}, ${{ paid: 'reçu', to_verify: 'en cours de vérification', refused: 'non retrouvé : à régler à la livraison', unpaid: 'à la livraison' }[p.status] || ''}`;
  }
  function payOnline(o) {
    const p = o.pay, methods = (p?.saspay || []).filter(m => ONL[m]);
    if (!p || !methods.length || !['unpaid', 'refused'].includes(p.status) || ['cancelled', 'delivered', 'converted'].includes(o.status) || p.online?.status === 'REVIEW') return '';
    if (o.created_at && Date.now() - new Date(o.created_at).getTime() > 7 * 864e5) return '';
    let last = null; try { last = JSON.parse(localStorage.getItem('myra_saspay_last') || 'null'); } catch (_) {}
    const pending = p.online?.status === 'PENDING' && last?.n === o.number && /^[0-9a-f]{32}$/.test(last?.t || '');
    return `<section class="box" id="payOnline"><div class="box-h">${pending ? 'Paiement en ligne en cours' : 'Payer maintenant en ligne'}</div>
        ${pending ? `<p><a class="btn btn-line full" href="paiement.html?t=${esc(last.t)}"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> Voir l’état de mon paiement</a></p>` : ''}
        <p class="hint">Réglez <b>${money(o.total)}</b> en toute sécurité sur la page de paiement SasPay.${Number(o.delivery_fee) && o.fulfillment !== 'pickup' ? ' Les frais de livraison restent à régler au livreur.' : ''}</p>
        <div style="display:grid;gap:10px">${methods.map(m => `<button type="button" class="btn btn-green full" data-pay="${m}"><i class="fa-solid ${ONL[m][1]}" aria-hidden="true"></i> Payer par ${ONL[m][0]}</button>`).join('')}</div>
        <p class="form-err" id="payOnErr" role="alert" hidden></p></section>`;
  }
  async function startOnline(btn, o) {
    const e = out.querySelector('#payOnErr'); e.hidden = true; const label = btn.innerHTML;
    out.querySelectorAll('[data-pay]').forEach(b => { b.disabled = true; }); btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Ouverture du paiement sécurisé…';
    let m = 'Le paiement en ligne est momentanément indisponible.';
    try {
      const { data, error } = await sb.functions.invoke('myra-saspay', { body: { action: 'start', order_number: o.number, phone: form.phone.value.trim(), method: btn.dataset.pay } });
      if (!error && data?.url && /^https:\/\//.test(data.url)) { try { localStorage.setItem('myra_saspay_last', JSON.stringify({ t: data.token, n: o.number })); } catch (_) {} location.href = data.url; return; }
      try { m = (await error?.context?.json())?.error || data?.error || m; } catch (_) {}
    } catch (_) {}
    btn.innerHTML = label; out.querySelectorAll('[data-pay]').forEach(b => { b.disabled = false; }); e.textContent = m; e.hidden = false;
  }

  /* V48 : position du livreur et du client, V56 : carte en direct (Leaflet + OpenStreetMap, gratuits) */
  let refreshT = null;
  const MM = () => window.MyraMap;
  const llOf = p => p && p.lat != null && p.lng != null ? [Number(p.lat), Number(p.lng)] : null;
  const fmtDist = m => MM() ? MM().fmtDist(m) : (m / 1000).toFixed(1).replace('.', ',') + ' km';
  const fmtAge = s => MM() ? MM().fmtAge(s) : (s < 60 ? 'à l’instant' : 'il y a ' + Math.round(s / 60) + ' min');
  function geoBox(o) {
    if (['delivered', 'cancelled', 'converted'].includes(o.status)) return '';
    if (o.fulfillment === 'pickup') return o.status === 'ready' ? '<section class="box trk-box" id="trkBox" aria-live="off" hidden><div class="box-h">Où récupérer votre commande</div><div id="trkMap" class="mm-map" role="region" aria-label="Carte : emplacement de la boutique"></div><div class="trk-links" id="trkLinks"></div></section>' : '';
    const live = o.status === 'out_for_delivery';
    return `<section class="box geo-box trk-box" aria-live="off">${live ? `<div class="trk-eta" id="trkEta">${etaHtml(fallback(o))}</div>
        <div id="trkMap" class="mm-map" role="region" aria-label="Carte du suivi de la livraison" hidden></div>
        <p class="trk-hint" id="trkHint" hidden>Durée estimée à titre indicatif, position actualisée automatiquement toutes les 10 secondes environ.</p>` : ''}
      ${o.geo ? '<p class="geo-ok"><i class="fa-solid fa-location-dot" aria-hidden="true"></i> Votre position est partagée : le livreur vient directement chez vous. <button type="button" class="linkish" id="geoShare">Mettre à jour</button></p>'
        : '<div class="geo-ask"><p><b>Aidez le livreur à vous trouver</b><br><small>Partagez votre position exacte (une seule fois, seulement pour cette commande).</small></p><button type="button" class="btn btn-green btn-sm" id="geoShare"><i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i> Partager ma position</button></div>'}</section>`;
  }
  /* Données de secours si la fonction de suivi V56 n'est pas encore installée (position fournie par get_public_order) */
  function fallback(o) {
    const d = o.driver;
    return { status: o.status, poll_after: 30, destination: null, shop: null,
      driver: d ? { ...d, age_s: Math.max(0, Math.round((Date.now() - new Date(d.updated_at)) / 1000)), eta_min: d.distance_m != null ? Math.max(1, Math.ceil(d.distance_m * 1.35 / 5 / 60)) : null } : null };
  }
  function etaHtml(t) {
    const d = t.driver;
    if (!d) return '<span class="ill"><i class="fa-solid fa-motorcycle" aria-hidden="true"></i></span><div><b>Votre commande est en route</b><small>La position du livreur s’affichera ici dès qu’il partagera sa localisation.</small></div>';
    const who = d.name || 'Votre livreur', near = d.distance_m != null && d.distance_m < 200;
    const title = near ? `${who} est tout près de chez vous` : d.eta_min ? `Arrivée estimée dans ≈ ${d.eta_min} min` : `${who} est en route`;
    const sub = [near || !d.eta_min ? '' : who, d.distance_m != null ? 'à ' + fmtDist(d.distance_m) : '', 'position mise à jour ' + fmtAge(d.age_s)].filter(Boolean).join(', ');
    return `<span class="ill"><i class="fa-solid fa-${near ? 'bell' : 'motorcycle'}" aria-hidden="true"></i></span><div><b>${esc(title)}</b><small>${esc(sub)}</small></div>`;
  }
  const TRK = { t: null, o: null, phone: '', rpc: true, map: null, making: null, last: null, seq: 0, paused: false };
  function trackStop() { clearTimeout(TRK.t); TRK.seq++; TRK.paused = false; TRK.making = null; if (TRK.map) { TRK.map.destroy(); TRK.map = null; } }
  function trackStart(o) {
    trackStop(); TRK.o = o; TRK.phone = form.phone.value.trim(); TRK.last = null;
    if (['delivered', 'cancelled', 'converted'].includes(o.status)) return;
    if (!TRK.rpc) { paintTrack(fallback(o)); if (o.status === 'out_for_delivery') refreshT = setTimeout(() => lookup(true), 30000); return; }
    trackTick();
  }
  /* Interrogation légère toutes les 10 s pendant la livraison (60 s avant), en pause quand la page est cachée */
  async function trackTick() {
    clearTimeout(TRK.t); const o = TRK.o, seq = TRK.seq; if (!o) return;
    if (document.hidden) { TRK.paused = true; return; }
    let t = null;
    try {
      const { data, error } = await sb.rpc('get_public_tracking', { p_number: o.number, p_phone: TRK.phone });
      if (error) { if (/get_public_tracking|schema cache|PGRST202|42883/i.test(`${error.message} ${error.code}`)) TRK.rpc = false; } else if (!data?.error) t = data;
    } catch (_) {}
    if (seq !== TRK.seq) return;
    if (!t) {
      if (!TRK.rpc) { paintTrack(fallback(o)); if (o.status === 'out_for_delivery') { clearTimeout(refreshT); refreshT = setTimeout(() => lookup(true), 30000); } return; }
      TRK.t = setTimeout(trackTick, 20000); return;   // réseau coupé : nouvel essai dans 20 s
    }
    if (t.status !== o.status) return lookup(true);    // l'étape a changé : toute la page est réaffichée
    TRK.last = t; paintTrack(t);
    if (t.poll_after > 0) TRK.t = setTimeout(trackTick, t.poll_after * 1000);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && TRK.paused) { TRK.paused = false; trackTick(); } });
  async function paintTrack(t) {
    const eta = out.querySelector('#trkEta');
    if (eta) { eta.innerHTML = etaHtml(t); eta.classList.toggle('near', t.driver?.distance_m != null && t.driver.distance_m < 200); }
    const el = out.querySelector('#trkMap'); if (!el || !MM()) return;
    const drv = llOf(t.driver), dest = llOf(t.destination), shop = llOf(t.shop);
    if (!drv && !dest && !shop) return;
    el.hidden = false; out.querySelector('#trkBox')?.removeAttribute('hidden'); out.querySelector('#trkHint')?.removeAttribute('hidden');
    const seq = TRK.seq;
    if (!TRK.map) {
      if (!TRK.making) TRK.making = MM().create(el, { recenter: () => fitTrack() }).catch(() => null);
      const m = await TRK.making; if (seq !== TRK.seq) { m?.destroy(); return; }
      if (!m) { el.hidden = true; return; }
      TRK.map = m;
    }
    const M = TRK.map, d = t.driver;
    M.mark('driver', drv, { kind: 'driver', heading: d?.heading, cls: d && d.age_s > 120 ? 'stale' : 'live', title: 'Position du livreur', label: d?.name || 'Livreur', z: 1000 });
    M.mark('home', dest, { kind: 'home', title: 'Votre adresse', label: 'Vous' });
    M.mark('shop', shop, { kind: 'shop', title: 'Boutique', label: 'Boutique' });
    if (!M.userMoved) fitTrack();
    const links = out.querySelector('#trkLinks');
    if (links && shop) links.innerHTML = `<a class="btn btn-green btn-sm" target="_blank" rel="noopener" href="${esc(MM().navUrl(shop))}"><i class="fa-solid fa-route" aria-hidden="true"></i> Itinéraire jusqu’à la boutique</a>`;
  }
  function fitTrack() { const t = TRK.last || fallback(TRK.o || {}); TRK.map?.fit([llOf(t.driver), llOf(t.destination), llOf(t.shop)].filter(Boolean), { maxZoom: 16 }); }
  /* V55 : messages dans une fenêtre modale du site (plus d'alerte du navigateur) */
  const notice = (title, message, tone = 'warn') => window.MyraModal ? window.MyraModal.alert({ title, message, tone }) : Promise.resolve();
  function shareGeo(e) {
    const b = e.currentTarget; if (!navigator.geolocation) { notice('Localisation indisponible', 'La localisation n’est pas disponible sur cet appareil. Vous pouvez indiquer un repère au livreur par téléphone.'); return; }
    b.disabled = true; b.textContent = 'Localisation…';
    navigator.geolocation.getCurrentPosition(async p => {
      const { data: saved, error } = await sb.rpc('set_order_location', { p_number: form.number.value.trim().toUpperCase(), p_phone: form.phone.value.trim(), p_lat: p.coords.latitude, p_lng: p.coords.longitude });
      if (!error && saved === false) { b.disabled = false; b.textContent = 'Réessayer'; notice('Position non envoyée', 'Commande introuvable. Vérifiez le numéro de commande et le téléphone.', 'bad'); return; }
      if (error) { b.disabled = false; b.textContent = 'Réessayer'; notice('Position non envoyée', /^[A-ZÀ-Ü]/.test(error.message) ? error.message : 'Envoi impossible, réessayez dans un instant.', 'bad'); return; }
      lookup(true);
    }, () => { b.disabled = false; b.textContent = 'Partager ma position'; notice('Autorisez la localisation', 'Autorisez la localisation dans votre navigateur (icône à gauche de l’adresse du site) pour partager votre position, puis réessayez.'); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
  }

  async function lookup(silent) {
    const { data, error } = await sb.rpc('get_public_order', { p_number: form.number.value.trim().toUpperCase(), p_phone: form.phone.value.trim() });
    if (error || !data || data.error) return; try { const { data: pay } = await sb.rpc('get_public_order_payment', { p_number: data.number, p_phone: form.phone.value.trim() }); if (pay) data.pay = pay; } catch (_) {}
    render(data, silent);
  }
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden = true;
    const num = form.number.value.trim().toUpperCase(), phone = form.phone.value.trim();
    if (num.length < 4) { err.textContent = 'Indiquez le numéro de commande (ex. : WEB-20261126-ABC123).'; err.hidden = false; return form.number.focus(); }
    if (phone.replace(/\D/g, '').length < 8) { err.textContent = 'Indiquez le téléphone utilisé pour la commande.'; err.hidden = false; return form.phone.focus(); }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true; const label = btn.innerHTML; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin" aria-hidden="true"></i> Recherche…';
    const { data, error } = await sb.rpc('get_public_order', { p_number: num, p_phone: phone });
    btn.disabled = false; btn.innerHTML = label;
    if (error || !data || data.error) { out.hidden = true; const m = error?.message || data?.error || ''; err.textContent = /^[A-ZÀ-Ü][^]*\.$/.test(m) && !/function|permission|schema/i.test(m) ? m : (navigator.onLine ? 'Recherche impossible pour le moment. Réessayez dans un instant.' : 'Pas de connexion Internet.'); err.hidden = false; return; }
    try { const r = store.get('myra_shop_orders', []).filter(x => x !== data.number); r.unshift(data.number); localStorage.setItem('myra_shop_orders', JSON.stringify(r.slice(0, 6))); } catch (_) {}
    history.replaceState(null, '', '?n=' + encodeURIComponent(data.number));
    try { window.myraTrack?.('suivi_commande'); } catch (_) {}   // V64 (audit) : compteur seulement, sans numéro ni téléphone
    try { const { data: pay } = await sb.rpc('get_public_order_payment', { p_number: num, p_phone: phone }); if (pay) data.pay = pay; } catch (_) {}
    render(data);
  });
  // Retour du paiement par carte : vérification auprès du partenaire avant d'afficher la commande
  (async () => {
    const r = params.get('r');
    if (r && /^MYRA[A-Z0-9]{16}$/.test(r)) { for (let i = 0; i < 6; i++) { try { const { data } = await sb.functions.invoke('myra-card', { body: { action: 'status', reference: r } }); if (data?.status && data.status !== 'PENDING') break; } catch (_) {} await new Promise(x => setTimeout(x, 2500)); } }
    if (params.get('n') && form.phone.value) form.requestSubmit();
  })();
})();
