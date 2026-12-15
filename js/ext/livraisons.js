/* LSM Business Manager V39/V42, Suivi des livraisons (écran livreur), zones A/B/C et frais de livraison automatiques,
   vérification des paiements Mobile Money et choix du livreur depuis la fiche commande. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money } = X;
  const ST = { confirmed: ['Confirmée', 'info'], processing: ['En préparation', 'info'], ready: ['Prête', 'warn'], out_for_delivery: ['En route', 'warn'], delivered: ['Livrée', 'ok'] };
  const PAY = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', cash_on_delivery: 'À la livraison' };
  const PST = { unpaid: ['Non payé', 'off'], to_verify: ['À vérifier', 'off'], paid: ['Payé', 'on'], refused: ['Paiement introuvable', 'off'] };
  const isLead = () => ['owner', 'admin', 'manager', 'sales', 'employee'].includes(A()?.state?.profile?.role);
  const canAssign = () => ['owner', 'admin', 'manager', 'sales'].includes(A()?.state?.profile?.role);
  const tel = p => String(p || '').replace(/[^\d+]/g, '');

  X.menu('GESTION COMMERCIALE', [['deliveries', 'Livraisons', 'fa-motorcycle']]);
  X.menu('RELATION CLIENT', [['delivery_zones', 'Zones de livraison', 'fa-map-location-dot']], 2);

  /* Photo de preuve : réduite à 1280 px (JPEG) avant l'envoi */
  async function shrink(file) {
    const img = await createImageBitmap(file); const k = Math.min(1, 1280 / Math.max(img.width, img.height));
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
  }
  async function uploadProof(app, file) {
    const blob = await shrink(file).catch(() => file);
    const path = `deliveries/${crypto.randomUUID()}/${Date.now()}.jpg`;
    const { error } = await app.sb.storage.from('myra-deliveries').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw error; return path;
  }

  EXT.pages.deliveries = {
    title: 'Livraisons',
    async render(host, app) {
      let scope = isLead() && app.state.profile?.role !== 'driver' ? 'all' : 'mine'; let drivers = [];
      host.innerHTML = X.head('Livraisons', 'Votre tournée : appeler le client, itinéraire, preuve de livraison et argent encaissé.', isLead() ? `<div class="seg" role="group" aria-label="Livraisons affichées"><button type="button" data-scope="mine">Mes livraisons</button><button type="button" data-scope="all">Toutes</button></div>` : '')
        + '<div id="dvGps"></div><div id="dvMap"></div><div id="dvKpis"></div><div id="dvVerify"></div><div id="dvList"></div>';
      if (canAssign()) { const { data } = await app.sb.rpc('get_team_members'); drivers = (data || []).filter(p => p.is_active); }
      const segs = host.querySelectorAll('[data-scope]');
      const setSeg = () => segs.forEach(b => { b.classList.toggle('on', b.dataset.scope === scope); b.setAttribute('aria-pressed', String(b.dataset.scope === scope)); });
      segs.forEach(b => b.onclick = () => { scope = b.dataset.scope; setSeg(); load(); }); setSeg();
      async function verifyPanel() {
        const box = host.querySelector('#dvVerify'); if (!['owner', 'admin', 'manager', 'accountant', 'sales'].includes(app.state.profile?.role)) return;
        const { data } = await app.sb.from('customer_orders').select('id,order_number,total,payment_method,payment_reference,payer_phone,created_at,customers(full_name)').eq('payment_status', 'to_verify').order('created_at');
        if (!data?.length) { box.innerHTML = ''; return; }
        box.innerHTML = `<section class="card dv-verify"><div class="card-head"><h3><i class="fa-solid fa-mobile-screen"></i> Paiements Mobile Money à vérifier (${data.length})</h3><span class="muted">Vérifiez la référence dans vos SMS / votre compte marchand</span></div>${data.map(o => `<div class="m-row" data-id="${o.id}"><span class="m-txt"><b>${esc(o.order_number)}, ${money(o.total)}</b><small>${esc(o.customers?.full_name || '')}, ${esc(PAY[o.payment_method] || '')}, réf. <b>${esc(o.payment_reference || '')}</b>${o.payer_phone ? ', depuis le ' + esc(o.payer_phone) : ''}</small></span><button type="button" class="btn primary sm" data-ok="1">Reçu</button><button type="button" class="btn light sm" data-ok="0">Introuvable</button></div>`).join('')}</section>`;
        box.querySelectorAll('[data-ok]').forEach(b => b.onclick = async () => { const id = b.closest('[data-id]').dataset.id; const ok = b.dataset.ok === '1'; if (!ok && !confirm('Paiement introuvable : le client paiera à la livraison. Continuer ?')) return; const { error } = await app.sb.rpc('verify_order_payment', { p_order: id, p_ok: ok }); if (error) return app.toast(X.explain(error), true); app.toast(ok ? 'Paiement confirmé.' : 'Paiement marqué introuvable.'); verifyPanel(); load(); });
      }
      async function load() {
        const box = host.querySelector('#dvList'); X.loading(box);
        const { data, error } = await app.sb.rpc('get_deliveries', { p_scope: scope });
        if (error) return X.errorPanel(box, error);
        const rows = data || []; const open = rows.filter(r => r.status !== 'delivered'); const done = rows.filter(r => r.status === 'delivered');
        lastRows = rows; paintStops();
        host.querySelector('#dvKpis').innerHTML = X.kpis([['fa-motorcycle', 'En route', rows.filter(r => r.status === 'out_for_delivery').length, 'livraisons en cours', 'k-amber'], ['fa-box', 'À livrer', open.length, 'commandes', 'k-blue'], ['fa-circle-check', 'Livrées (24 h)', done.length, 'terminées', 'k-green'], ['fa-coins', 'Encaissé en livraison', money(done.reduce((n, r) => n + Number(r.cash_collected || 0), 0)), 'à remettre à la caisse', 'k-pink']]);
        const card = r => {
          const s = ST[r.status] || [r.status, 'info']; const p = PST[r.payment_status] || PST.unpaid; const maps = r.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${r.lat},${r.lng}` : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([r.address, r.zone, 'Brazzaville'].filter(Boolean).join(', '));
          const dist = GPS.pos && r.lat != null ? distKm(GPS.pos.lat, GPS.pos.lng, Number(r.lat), Number(r.lng)) : null;
          const wa = X.waNumber(r.whatsapp || r.phone);
          return `<article class="dv-card ${r.status}" data-id="${r.id}"><header><b>${esc(r.order_number)}</b><span class="tag ${s[1]}">${s[0]}</span>${r.requested ? `<small class="muted">pour le ${new Date(r.requested).toLocaleDateString('fr-FR')}</small>` : ''}</header>
            <div class="dv-who"><i class="fa-solid fa-user"></i> <b>${esc(r.customer || 'Client')}</b>${r.phone ? `, ${esc(r.phone)}` : ''}</div>
            <div class="dv-addr"><i class="fa-solid fa-location-dot"></i> ${esc(r.address || 'Adresse à préciser')}${r.zone ? `, <b>${esc(r.zone)}</b>` : ''}${r.lat != null ? `, <span class="dv-geo" title="Le client a partagé sa position exacte">Position exacte${dist != null ? ', ≈ ' + dist.toFixed(1).replace('.', ',') + ' km' : ''}</span>` : ''}</div>
            <div class="dv-items"><i class="fa-solid fa-basket-shopping"></i> ${esc(r.items || '')}</div>
            <div class="dv-money"><span>Produits ${money(r.total)}</span>${Number(r.delivery_fee) ? `<span class="dv-fee" title="Payée par le client directement au livreur, hors caisse"><i class="fa-solid fa-motorcycle"></i> Course ${money(r.delivery_fee)}, pour le livreur</span>` : ''}<span class="tm-state ${p[1]}">${esc(PAY[r.payment_method] || 'À la livraison')}, ${p[0]}</span>${r.status !== 'delivered' ? `<b class="dv-collect">${Number(r.to_collect) ? 'À remettre à la boutique : ' + money(r.to_collect) : 'Rien à encaisser pour la boutique'}</b>` : `<b>Encaissé : ${money(r.cash_collected || 0)}</b>`}</div>
            ${r.delivery_note ? `<p class="muted small"><i class="fa-solid fa-note-sticky"></i> ${esc(r.delivery_note)}</p>` : ''}
            ${canAssign() && r.status !== 'delivered' ? `<label class="dv-driver">Livreur <select data-driver><option value="">Non attribuée</option>${drivers.map(d => `<option value="${d.id}" ${d.id === r.driver_id ? 'selected' : ''}>${esc(d.full_name)}${d.role === 'driver' ? ' (livreur)' : ''}</option>`).join('')}</select></label>` : (r.driver ? `<small class="muted">Livreur : ${esc(r.driver)}</small>` : '')}
            <div class="dv-actions">${r.phone ? `<a class="btn light sm" href="tel:${esc(tel(r.phone))}"><i class="fa-solid fa-phone"></i> Appeler</a>` : ''}${wa ? `<a class="btn light sm" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(`Bonjour ${r.customer || ''}, c’est Les saveurs de Myra : votre commande ${r.order_number} est en route.`)}"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}<a class="btn light sm" target="_blank" rel="noopener" href="${maps}"><i class="fa-solid fa-route"></i> Itinéraire</a>
              ${r.status === 'delivered' ? (r.proof ? '<button type="button" class="btn light sm" data-proof><i class="fa-solid fa-image"></i> Preuve</button>' : '') : `${r.status !== 'out_for_delivery' ? '<button type="button" class="btn light sm" data-start><i class="fa-solid fa-motorcycle"></i> Je pars</button>' : ''}<button type="button" class="btn light sm" data-fail><i class="fa-solid fa-triangle-exclamation"></i> Échec</button><button type="button" class="btn primary sm" data-done><i class="fa-solid fa-check"></i> Livrée</button>`}</div></article>`;
        };
        box.innerHTML = (open.length ? `<div class="dv-grid">${open.map(card).join('')}</div>` : `<div class="empty"><span class="empty-ico"><i class="fa-solid fa-motorcycle"></i></span><b>${scope === 'mine' ? 'Aucune livraison ne vous est attribuée' : 'Aucune livraison en attente'}</b><p>Les commandes confirmées apparaissent ici.</p></div>`)
          + (done.length ? `<h4 class="ac-day">Livrées ces dernières 24 h</h4><div class="dv-grid">${done.map(card).join('')}</div>` : '');
        box.querySelectorAll('.dv-card').forEach(el => {
          const r = rows.find(x => x.id === el.dataset.id);
          const act = async (action, extra = {}) => { const { error: e } = await app.sb.rpc('update_delivery', { p_order: r.id, p_action: action, p_cash: extra.cash ?? null, p_proof: extra.proof ?? null, p_note: extra.note ?? null }); if (e) { app.toast(X.explain(e), true); return false; } load(); return true; };
          el.querySelector('[data-driver]')?.addEventListener('change', async e => { const { error: er } = await app.sb.rpc('assign_driver', { p_order: r.id, p_driver: e.target.value || null }); if (er) return app.toast(X.explain(er), true); app.toast(e.target.value ? 'Livreur attribué : il est prévenu.' : 'Livraison désattribuée.'); load(); });
          el.querySelector('[data-start]')?.addEventListener('click', async () => { if (!(await act('start'))) return; if (GPS.watch == null && navigator.geolocation) { startGps(app); app.toast('Bonne route ! Votre position est partagée avec le client pendant la livraison.'); } else app.toast('Bonne route ! Le statut est « En route ».'); });
          el.querySelector('[data-fail]')?.addEventListener('click', async () => { const note = prompt('Que s’est-il passé ? (client absent, adresse introuvable…)', 'Client absent'); if (note === null) return; if (await act('failed', { note })) app.toast('Livraison remise « Prête ». La direction est prévenue.'); });
          el.querySelector('[data-proof]')?.addEventListener('click', async () => { const { data: u, error: e } = await app.sb.storage.from('myra-deliveries').createSignedUrl(r.proof, 300); if (e) return app.toast(X.explain(e), true); X.modal('Preuve de livraison, ' + r.order_number, `<img src="${esc(u.signedUrl)}" alt="Photo de livraison" class="dv-photo">${r.delivery_note ? `<p>${esc(r.delivery_note)}</p>` : ''}`); });
          el.querySelector('[data-done]')?.addEventListener('click', () => {
            const m = X.modal('Livraison ' + r.order_number, `<label class="field">Montant encaissé pour la boutique (FCFA) : prix des produits seulement<input name="cash" type="number" min="0" max="${Number(r.total) || 0}" step="5" inputmode="numeric" value="${Number(r.to_collect) || 0}"></label>
              ${Number(r.delivery_fee) ? `<p class="hint"><i class="fa-solid fa-motorcycle"></i> Les frais de livraison (${money(r.delivery_fee)}) reviennent au livreur : ne les ajoutez pas ici.</p>` : ''}
              <label class="field">Photo (colis remis, reçu signé…), facultatif<input name="photo" type="file" accept="image/*" capture="environment"></label>
              <label class="field">Remarque<input name="note" maxlength="300" placeholder="Ex. : remis au gardien"></label>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-check"></i> Confirmer la livraison</button>', { form: true, sub: Number(r.to_collect) ? 'À encaisser pour la boutique : ' + money(r.to_collect) : 'Commande déjà payée' });
            m.el.onsubmit = async e => {
              e.preventDefault(); const b = m.el.querySelector('[type=submit]'); b.disabled = true; let proof = null;
              const file = m.el.elements.photo.files?.[0];
              if (file) { try { proof = await uploadProof(app, file); } catch (err) { b.disabled = false; return app.toast('Photo non envoyée : ' + X.explain(err), true); } }
              if (await act('delivered', { cash: Number(m.el.elements.cash.value || 0), proof, note: m.el.elements.note.value })) { m.close(); app.toast('Commande livrée'); offerStop(app); } else b.disabled = false;
            };
          });
        });
      }
      /* Position du livreur partagée avec le client (page de suivi) + tournée conseillée, V56 : carte de la tournée */
      const hm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      function gpsPanel() {
        const box = host.querySelector('#dvGps'); if (!box) return;
        const st = GPS.watch == null ? 'Le client suit votre arrivée sur sa page de commande. Rien n’est partagé hors tournée.'
          : !GPS.pos ? 'Recherche du GPS…'
          : [GPS.sentAt ? 'Envoyée à ' + hm(GPS.sentAt) : 'Position trouvée', GPS.pos.acc ? 'précision ± ' + Math.round(GPS.pos.acc) + ' m' : '', GPS.pending ? 'hors connexion : renvoi automatique' : '', GPS.lock ? 'écran maintenu allumé' : 'gardez l’application ouverte'].filter(Boolean).join(', ');
        box.innerHTML = `<section class="card dv-gps"><div class="dv-gps-row"><span class="m-txt"><b><i class="fa-solid fa-location-crosshairs"></i> ${GPS.watch != null ? 'Position partagée avec vos clients' : 'Partager ma position pendant la tournée'}</b><small>${esc(st)}</small></span>
          <button type="button" class="btn ${GPS.watch != null ? 'light' : 'primary'} sm" id="dvGpsBtn">${GPS.watch != null ? 'Arrêter' : 'Activer'}</button><button type="button" class="btn light sm" id="dvMapBtn" aria-pressed="${mapOpen}"><i class="fa-solid fa-map"></i> ${mapOpen ? 'Masquer la carte' : 'Carte'}</button><button type="button" class="btn light sm" id="dvTour"><i class="fa-solid fa-route"></i> Tournée conseillée</button></div></section>`;
        box.querySelector('#dvGpsBtn').onclick = () => { if (GPS.watch != null) { stopGps(app); app.toast('Partage de position arrêté.'); } else startGps(app); gpsPanel(); };
        box.querySelector('#dvMapBtn').onclick = () => { mapOpen = !mapOpen; try { localStorage.setItem('myra_dv_map', mapOpen ? '1' : '0'); } catch (_) {} gpsPanel(); mapPanel(); };
        box.querySelector('#dvTour').onclick = () => tour(app, scope);
      }
      let mapOpen = false; try { mapOpen = localStorage.getItem('myra_dv_map') === '1'; } catch (_) {}
      let dvMap = null, making = null, lastRows = [], stopKey = '';
      async function mapPanel() {
        const box = host.querySelector('#dvMap'); if (!box) return;
        if (!mapOpen || !window.MyraMap) { if (dvMap) { dvMap.destroy(); dvMap = null; VIEW.map = null; } box.innerHTML = ''; stopKey = ''; return; }
        if (!box.querySelector('.mm-map')) {
          const live = window.MyraPerm ? window.MyraPerm.page('live_map') && ['owner', 'admin', 'manager', 'sales'].includes(app.state.profile?.role) : false;
          box.innerHTML = `<section class="card dv-map-box"><div class="card-head"><h3><i class="fa-solid fa-map"></i> Carte de la tournée</h3>${live ? '<button type="button" class="btn light sm" data-live><i class="fa-solid fa-satellite-dish"></i> Carte en direct de l’équipe</button>' : ''}</div><div class="mm-map" id="dvMapEl" role="region" aria-label="Carte de la tournée"></div><p class="lm-note">Les numéros suivent la tournée conseillée. Touchez un point pour appeler le client ou lancer l’itinéraire (Google Maps). Seuls les clients qui ont partagé leur position apparaissent.</p></section>`;
          box.querySelector('[data-live]')?.addEventListener('click', () => app.navigate('live_map'));
        }
        if (!dvMap) {
          if (!making) making = window.MyraMap.create(box.querySelector('#dvMapEl'), { recenter: () => fitAll() }).catch(e => { app.toast(e.message, true); return null; });
          const m = await making; making = null; if (!m) return;
          if (!box.isConnected || !box.querySelector('#dvMapEl') || !mapOpen) { m.destroy(); return; }
          if (dvMap && dvMap !== m) m.destroy(); else { dvMap = m; VIEW.map = m; stopKey = ''; }
        }
        paintStops();
      }
      function stopPopup(r, me) {
        const nav = window.MyraMap.navUrl([+r.lat, +r.lng], me);
        return `<div class="mm-pop"><b>${esc(r.customer || 'Client')}</b><small>${esc(r.order_number)}, ${esc((ST[r.status] || [r.status])[0])}</small><small>${esc([r.address, r.zone].filter(Boolean).join(', '))}</small>${r.driver ? `<small>Livreur : ${esc(r.driver)}</small>` : ''}<div class="mm-act"><a href="${esc(nav)}" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> Itinéraire</a>${r.phone ? `<a class="light" href="tel:${esc(tel(r.phone))}"><i class="fa-solid fa-phone"></i> Appeler</a>` : ''}</div></div>`;
      }
      function paintStops() {
        if (!dvMap) return;
        const me = GPS.pos && GPS.at && Date.now() - GPS.at < 5 * 60000 ? [GPS.pos.lat, GPS.pos.lng] : null;
        const ordered = orderStops(lastRows.filter(r => r.status !== 'delivered' && r.fulfillment !== 'pickup' && r.lat != null), me);
        const ids = []; const myId = app.state.user?.id;
        ordered.forEach((r, i) => { const id = 'o:' + r.id; ids.push(id); dvMap.mark(id, [+r.lat, +r.lng], { kind: 'order', text: String(i + 1), cls: 'st-' + r.status + (r.driver_id === myId ? ' mine' : ''), title: (r.customer || 'Client') + ', ' + r.order_number, popup: stopPopup(r, me) }); });
        if (me) { ids.push('me'); dvMap.mark('me', me, { kind: 'me', heading: GPS.pos.heading, title: 'Ma position', label: 'Moi', z: 1000 }); }
        dvMap.keep(ids);
        const key = ordered.map(r => r.id).join(',') + (me ? '+me' : '');
        if (key !== stopKey) { stopKey = key; if (!dvMap.userMoved) fitAll(); }
      }
      function fitAll() {
        if (!dvMap) return; const pts = lastRows.filter(r => r.status !== 'delivered' && r.lat != null).map(r => [+r.lat, +r.lng]);
        if (GPS.pos) pts.push([GPS.pos.lat, GPS.pos.lng]); dvMap.fit(pts, { maxZoom: 16 });
      }
      GPS.onUpdate = () => { gpsPanel(); if (dvMap && GPS.pos) { const me = [GPS.pos.lat, GPS.pos.lng]; dvMap.mark('me', me, { kind: 'me', heading: GPS.pos.heading, title: 'Ma position', label: 'Moi', z: 1000 }); if (!stopKey.endsWith('+me')) paintStops(); } };
      gpsPanel(); mapPanel(); verifyPanel(); load(); resumeGps(app).then(r => { if (r) gpsPanel(); });
    }
  };

  /* ---------- GPS (V48, amélioré en V56) ----------
     Envoi quand le livreur a bougé d'au moins 25 m (au plus toutes les 8 s) et au moins toutes les 30 s ;
     écran maintenu allumé pendant la tournée (si le téléphone le permet) ; renvoi automatique au retour du réseau.
     Limite d'une application web : le suivi s'arrête si le téléphone est verrouillé ou l'application fermée. */
  const GPS = { watch: null, pos: null, at: null, last: 0, sent: null, sentAt: null, sending: false, pending: false, rpc: true, lock: null, beat: null, soon: null, err: null, onUpdate: null };
  const VIEW = { map: null };
  const GPS_KEY = 'myra_gps_on';
  const fin = x => (x != null && Number.isFinite(+x) ? +x : null);
  function distKm(a, b, c, d) { const R = 6371, r = x => x * Math.PI / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
  const netErr = e => /fetch|network|Failed to fetch|Load failed|NetworkError|timeout/i.test(String(e?.message || e || ''));
  async function wake(on) {
    try {
      if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') { if (!GPS.lock) { GPS.lock = await navigator.wakeLock.request('screen'); GPS.lock.addEventListener?.('release', () => { GPS.lock = null; }); } }
      else if (!on && GPS.lock) { const l = GPS.lock; GPS.lock = null; await l.release(); }
    } catch (_) { GPS.lock = null; }
  }
  async function maybeSend(app, force) {
    const p = GPS.pos; if (!p || GPS.sending || GPS.watch == null) return;
    if (!GPS.at || Date.now() - GPS.at > 120000) return;                       // pas de position récente : on n'envoie pas une vieille position
    const now = Date.now(), since = now - GPS.last;
    const moved = GPS.sent ? distKm(GPS.sent.lat, GPS.sent.lng, p.lat, p.lng) * 1000 : Infinity;
    if (!force && !(since >= 30000 || (moved >= 25 && since >= 8000))) {
      if (moved >= 25 && !GPS.soon) GPS.soon = setTimeout(() => { GPS.soon = null; maybeSend(app); }, 8050 - since);   // déplacement envoyé dès que possible
      return;
    }
    if (!navigator.onLine) { GPS.pending = true; return; }
    GPS.sending = true;
    try {
      let res = null, error = null;
      if (GPS.rpc) {
        ({ data: res, error } = await app.sb.rpc('push_driver_position', { p_lat: p.lat, p_lng: p.lng, p_accuracy: p.acc != null ? Math.round(p.acc) : null, p_speed: p.speed, p_heading: p.heading }));
        if (error && /push_driver_position|schema cache|PGRST202|42883/i.test(`${error.message} ${error.code}`)) { GPS.rpc = false; error = null; }   // migration V56 pas encore installée
      }
      if (!GPS.rpc) ({ error } = await app.sb.rpc('update_driver_location', { p_lat: p.lat, p_lng: p.lng, p_accuracy: p.acc != null ? Math.round(p.acc) : null, p_sharing: true }));
      if (error) { if (netErr(error)) GPS.pending = true; else if (GPS.err !== error.message) { GPS.err = error.message; app.toast(X.explain(error), true); } }
      else if (!res || res.saved !== false) { GPS.last = now; GPS.sent = { lat: p.lat, lng: p.lng }; GPS.sentAt = now; GPS.pending = false; GPS.err = null; }
    } catch (_) { GPS.pending = true; } finally { GPS.sending = false; }
    GPS.onUpdate?.();
  }
  function startGps(app, cb) {
    if (!navigator.geolocation) return app.toast('Le GPS n’est pas disponible sur cet appareil.', true);
    if (GPS.watch != null) return;
    GPS.last = 0; GPS.sent = null; GPS.sentAt = null;   // première position envoyée tout de suite
    try { localStorage.setItem(GPS_KEY, '1'); } catch (_) {}
    GPS.watch = navigator.geolocation.watchPosition(p => {
      const c = p.coords; GPS.pos = { lat: c.latitude, lng: c.longitude, acc: fin(c.accuracy), speed: fin(c.speed), heading: fin(c.heading) }; GPS.at = Date.now();
      maybeSend(app); GPS.onUpdate?.(); cb?.();
    }, e => { app.toast(e.code === 1 ? 'Autorisez la localisation pour partager votre position.' : 'Position GPS introuvable pour le moment.', true); if (e.code === 1) { stopGps(app); GPS.onUpdate?.(); } }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    clearInterval(GPS.beat); GPS.beat = setInterval(() => maybeSend(app), 15000);   // à l'arrêt, la position est quand même confirmée toutes les 30 s
    wake(true);
  }
  function stopGps(app) {
    if (GPS.watch != null) navigator.geolocation.clearWatch(GPS.watch);
    GPS.watch = null; GPS.pending = false; clearInterval(GPS.beat); GPS.beat = null; clearTimeout(GPS.soon); GPS.soon = null; wake(false);
    try { localStorage.removeItem(GPS_KEY); } catch (_) {}
    app.sb.rpc('update_driver_location', { p_lat: 0, p_lng: 0, p_accuracy: null, p_sharing: false }).then(() => {}, () => {});
  }
  /* Reprise automatique après un rechargement de l'application, seulement si la localisation est déjà autorisée */
  async function resumeGps(app) {
    let on = false; try { on = localStorage.getItem(GPS_KEY) === '1'; } catch (_) {}
    if (!on || GPS.watch != null || !navigator.geolocation) return false;
    try { const st = await navigator.permissions?.query({ name: 'geolocation' }); if (!st || st.state !== 'granted') return false; } catch (_) { return false; }
    startGps(app); return true;
  }
  /* Plus rien en route : proposer d'arrêter le partage */
  async function offerStop(app) {
    if (GPS.watch == null) return;
    const { data, error } = await app.sb.rpc('get_deliveries', { p_scope: 'mine' }); if (error) return;
    if ((data || []).some(r => r.status === 'out_for_delivery')) return;
    if (confirm('Plus aucune livraison en route.\nArrêter le partage de votre position ?')) { stopGps(app); GPS.onUpdate?.(); app.toast('Partage de position arrêté.'); }
  }
  document.addEventListener('visibilitychange', () => { const app = A(); if (GPS.watch == null || !app) return; if (document.visibilityState === 'visible') { wake(true); maybeSend(app, true); } });
  window.addEventListener('online', () => { const app = A(); if (GPS.watch != null && GPS.pending && app) maybeSend(app, true); });
  window.addEventListener('myra:navigate', () => { if (VIEW.map) { VIEW.map.destroy(); VIEW.map = null; } });
  /* Ordre de tournée : du plus proche au plus loin (plus proche voisin) */
  function orderStops(list, start) {
    let cur = start ? { lat: start[0], lng: start[1] } : null; const out = []; const left = [...list];
    while (left.length) { let best = 0; if (cur) left.forEach((r, i) => { if (distKm(cur.lat, cur.lng, +r.lat, +r.lng) < distKm(cur.lat, cur.lng, +left[best].lat, +left[best].lng)) best = i; }); const n = left.splice(best, 1)[0]; out.push(n); cur = { lat: +n.lat, lng: +n.lng }; }
    return out;
  }
  window.MyraGps = { state: GPS, distKm, orderStops };

  async function tour(app, scope) {
    const { data, error } = await app.sb.rpc('get_deliveries', { p_scope: scope }); if (error) return app.toast(X.explain(error), true);
    const open = (data || []).filter(r => ['confirmed', 'processing', 'ready', 'out_for_delivery'].includes(r.status) && r.fulfillment !== 'pickup');
    if (!open.length) return app.toast('Aucune livraison à faire.', true);
    const geo = open.filter(r => r.lat != null), rest = open.filter(r => r.lat == null);
    const order = orderStops(geo, GPS.pos ? [GPS.pos.lat, GPS.pos.lng] : null);
    const zoneRank = z => /zone a/i.test(z || '') ? 1 : /zone b/i.test(z || '') ? 2 : /zone c/i.test(z || '') ? 3 : 4;
    rest.sort((a, b) => zoneRank(a.zone) - zoneRank(b.zone) || String(a.zone || '').localeCompare(String(b.zone || ''))); order.push(...rest);
    const pts = order.filter(r => r.lat != null).slice(0, 9).map(r => `${r.lat},${r.lng}`);
    const url = pts.length ? `https://www.google.com/maps/dir/${GPS.pos ? `${GPS.pos.lat},${GPS.pos.lng}/` : ''}${pts.join('/')}` : null;
    let km = 0; let p0 = GPS.pos; order.filter(r => r.lat != null).forEach(r => { if (p0) km += distKm(p0.lat, p0.lng, +r.lat, +r.lng); p0 = { lat: +r.lat, lng: +r.lng }; });
    X.modal('Tournée conseillée', `<p class="muted">${order.length} livraison(s)${km ? `, environ ${km.toFixed(1).replace('.', ',')} km` : ''}. Les clients qui ont partagé leur position sont classés du plus proche au plus loin, les autres par zone (A, puis B, puis C).</p>
      <ol class="dv-tour">${order.map(r => `<li><b>${esc(r.customer || 'Client')}</b>, ${esc(r.order_number)}<br><small>${esc([r.address, r.zone].filter(Boolean).join(', '))}${r.lat != null ? ', position GPS' : ''}</small></li>`).join('')}</ol>
      ${url ? `<a class="btn primary full" target="_blank" rel="noopener" href="${esc(url)}"><i class="fa-solid fa-route"></i> Ouvrir l’itinéraire dans Google Maps</a>` : '<p class="muted small">Aucun client n’a encore partagé sa position : l’itinéraire complet sera disponible dès qu’ils le feront (lien dans leur page de suivi).</p>'}`);
  }

  /* ---------- Zones de livraison ---------- */
  /* ---------- V42 : calcul automatique des frais de livraison (zones A / B / C) ---------- */
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’\-_.]/g, ' ').replace(/\s+/g, ' ').trim();
  const DOT = { green: '', orange: '', red: '' };
  let DZ = null; try { DZ = JSON.parse(localStorage.getItem('myra_delivery_zones') || 'null'); } catch (_) {}
  window.MyraDelivery = {
    norm, dot: c => DOT[c] || '',
    /* Zones actives + réglages (livraison offerte, retrait) ; gardés sur l'appareil pour le mode hors connexion */
    async load(sb) {
      if (navigator.onLine && sb) {
        const [{ data: z, error }, { data: sh }] = await Promise.all([sb.from('delivery_zones').select('id,name,fee,delay,color,neighborhoods,is_active,sort_order').eq('is_active', true).order('sort_order').order('name'),
          sb.from('shop_settings').select('free_delivery_from,pickup_enabled,pickup_address').limit(1).maybeSingle()]);
        if (!error && z) { DZ = { zones: z, shop: sh || {} }; try { localStorage.setItem('myra_delivery_zones', JSON.stringify(DZ)); } catch (_) {} }
      }
      return DZ || { zones: [], shop: {} };
    },
    get: () => DZ || { zones: [], shop: {} },
    /* Quartier (ou nom de zone) → { zone, area, fee } */
    quote(area) {
      const n = norm(area); if (!n) return null;
      for (const z of this.get().zones) {
        const a = (z.neighborhoods || []).find(x => norm(x) === n);
        if (a || norm(z.name) === n) return { zone: z, area: a || z.name, fee: Number(z.fee || 0), label: (a ? a + ', ' : '') + z.name };
      }
      return null;
    },
    /* Trouve le quartier écrit dans une adresse (« Rue 12, près du marché Total ») */
    detect(text) {
      const t = ' ' + norm(text).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' '; let best = null;
      for (const z of this.get().zones) for (const a of z.neighborhoods || []) { const n = norm(a); if (n && t.includes(' ' + n + ' ') && (!best || n.length > norm(best).length)) best = a; }
      return best;
    },
    options(selected) {
      const sel = norm(String(selected || '').split(/ · |, /)[0]);
      return this.get().zones.map(z => `<optgroup label="${esc(z.name + ', ' + money(z.fee))}">${(z.neighborhoods || []).map(a => `<option value="${esc(a)}" ${norm(a) === sel ? 'selected' : ''}>${esc(a)}</option>`).join('')}</optgroup>`).join('');
    }
  };

  /* V71 : zones de livraison en cartes (nom de zone, prix, niveau de prix, quartiers), gestion complète des zones, prix et quartiers */
  EXT.pages.delivery_zones = {
    title: 'Zones de livraison',
    async render(host, app) {
      const edit = ['owner', 'admin', 'manager'].includes(app.state.profile?.role);
      const ask = (msg, opts) => window.MyraUI?.confirm ? window.MyraUI.confirm(msg, opts) : Promise.resolve(window.confirm(msg));
      const COL = [['green', 'Vert'], ['orange', 'Orange'], ['red', 'Rouge']];
      const opened = new Set(); let data = [];
      const fee = v => Number(v) ? money(v) : 'Offerte';
      const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
      const zoneErr = er => { const t = String(er?.message || ''); if (/delivery_zones_name_key|duplicate key/i.test(t)) return 'Une zone porte déjà ce nom.'; if (/appartient déjà/.test(t)) return t.replace(/\.$/, '') + ' : retirez le d’abord de l’autre zone.'; if (/fee_check/.test(t)) return 'Le prix ne peut pas être négatif.'; return X.explain(er); };
      const save = async (id, row) => { const { error } = await app.sb.from('delivery_zones').update(row).eq('id', id); if (error) { app.toast(zoneErr(error), true); return false; } return true; };
      host.innerHTML = X.head('Zones de livraison', 'Tarifs de livraison à Brazzaville par zone. Le quartier du client donne la zone et les frais sont calculés automatiquement (boutique en ligne et application). Ces frais sont payés par le client directement au livreur : ils ne comptent jamais dans la caisse ni dans le total de la vente.', edit ? '<button type="button" class="btn primary" id="dzAdd"><i class="fa-solid fa-plus"></i> Ajouter une zone</button>' : '')
        + '<div id="dzList" class="dzc-list"></div><section class="card" id="dzTest"></section><section class="card" id="dzFree"></section>';
      const box = host.querySelector('#dzList');

      function card(z, max) {
        const areas = z.neighborhoods || []; const pct = max ? Math.max(6, Math.round(Number(z.fee || 0) / max * 100)) : 0; const open = opened.has(z.id);
        return `<article class="dzc dzc-${esc(z.color || 'green')} ${z.is_active ? '' : 'is-off'}" data-id="${z.id}">
          <span class="dzc-ico" aria-hidden="true"><i class="fa-solid ${z.is_active ? 'fa-truck-fast' : 'fa-pause'}"></i></span>
          <div class="dzc-body">
            <h3 class="dzc-title"><span>${esc(z.name)}</span> ${edit ? `<button type="button" class="dzc-price" data-fee title="Changer le prix">${fee(z.fee)}</button>` : `<b class="dzc-price">${fee(z.fee)}</b>`}</h3>
            <p class="dzc-sub">${z.is_active ? esc(z.delay ? 'Livraison : ' + z.delay.charAt(0).toLowerCase() + z.delay.slice(1) : 'Délai non précisé') : 'Zone désactivée, elle n’est plus proposée aux clients'}</p>
            <div class="dzc-bar" role="img" aria-label="Prix : ${pct} % de la zone la plus chère"><span style="width:${pct}%"></span></div>
            <p class="dzc-meta">${areas.length ? plural(areas.length, 'quartier desservi', 'quartiers desservis') : 'Aucun quartier : ajoutez des quartiers pour que la zone soit proposée'}</p>
            <div class="dzc-areas" ${open ? '' : 'hidden'}>
              <ul>${areas.map(a => `<li><span>${esc(a)}</span>${edit ? `<button type="button" data-area-ed="${esc(a)}" title="Modifier ${esc(a)}" aria-label="Modifier ${esc(a)}"><i class="fa-solid fa-pen"></i></button><button type="button" data-area-del="${esc(a)}" title="Retirer ${esc(a)}" aria-label="Retirer ${esc(a)}"><i class="fa-solid fa-xmark"></i></button>` : ''}</li>`).join('') || '<li class="dzc-none">Aucun quartier pour le moment</li>'}</ul>
              ${edit ? `<form class="dzc-add" data-area-add><input name="a" maxlength="60" placeholder="Nouveau quartier, ex. : Djiri" aria-label="Nouveau quartier pour ${esc(z.name)}" required><button type="submit" class="btn primary sm"><i class="fa-solid fa-plus"></i> Ajouter</button></form>` : ''}
            </div>
            <div class="dzc-act">
              ${edit ? `<button type="button" class="dzc-link is-soft" data-on>${z.is_active ? 'Désactiver' : 'Activer'}</button>` : ''}
              <button type="button" class="dzc-link" data-areas aria-expanded="${open}">${open ? 'Masquer les quartiers' : 'Voir les quartiers'}</button>
              ${edit ? '<button type="button" class="dzc-link" data-ed>Modifier</button>' : ''}
            </div>
          </div>
          ${edit ? `<button type="button" class="dzc-x" data-del title="Supprimer la zone" aria-label="Supprimer ${esc(z.name)}"><i class="fa-solid fa-xmark"></i></button>` : ''}
        </article>`;
      }

      async function load() {
        if (!data.length) X.loading(box);
        const [{ data: rows, error }, { data: shop }] = await Promise.all([app.sb.from('delivery_zones').select('*').order('sort_order').order('name'), app.sb.from('shop_settings').select('free_delivery_from,pickup_enabled,pickup_address').limit(1).maybeSingle()]);
        if (error) return X.errorPanel(box, error);
        data = rows || []; await window.MyraDelivery.load(app.sb);
        const max = Math.max(0, ...data.map(z => Number(z.fee || 0)));
        box.innerHTML = data.map(z => card(z, max)).join('') || `<section class="card dzc-empty"><p class="muted">Aucune zone de livraison.${edit ? ' Ajoutez votre première zone avec son prix et ses quartiers.' : ''}</p></section>`;
        if (!host.querySelector('#dzQ')) testAndFree(shop);
        box.querySelectorAll('[data-id]').forEach(el => bind(el, data.find(x => x.id === el.dataset.id)));
      }

      function bind(el, z) {
        const areas = z.neighborhoods || [];
        el.querySelector('[data-areas]').onclick = () => { opened.has(z.id) ? opened.delete(z.id) : opened.add(z.id); load(); };
        if (!edit) return;
        el.querySelector('[data-fee]').onclick = () => priceForm(z);
        el.querySelector('[data-ed]').onclick = () => form(z);
        el.querySelector('[data-on]').onclick = async () => {
          if (z.is_active && !(await ask(`Désactiver la ${z.name} ? Ses ${plural(areas.length, 'quartier', 'quartiers')} ne seront plus proposés aux clients, mais rien n’est effacé.`, { danger: false, confirmText: 'Désactiver' }))) return;
          if (await save(z.id, { is_active: !z.is_active })) { app.toast(z.is_active ? 'Zone désactivée.' : 'Zone activée.'); load(); }
        };
        el.querySelector('[data-del]').onclick = async () => {
          if (!(await ask(`Supprimer la ${z.name} et ses ${plural(areas.length, 'quartier', 'quartiers')} ? Les commandes déjà passées gardent leur zone et leurs frais. Les clients de ces quartiers n’auront plus de frais calculés automatiquement.`, { title: 'Supprimer la zone', confirmText: 'Supprimer' }))) return;
          const { error } = await app.sb.from('delivery_zones').delete().eq('id', z.id); if (error) return app.toast(zoneErr(error), true);
          opened.delete(z.id); app.toast('Zone supprimée.'); load();
        };
        el.querySelector('[data-area-add]').onsubmit = async e => {
          e.preventDefault(); const name = e.target.elements.a.value.trim().replace(/\s+/g, ' '); if (!name) return;
          if (areas.some(a => window.MyraDelivery.norm(a) === window.MyraDelivery.norm(name))) return app.toast(`« ${name} » est déjà dans la ${z.name}.`, true);
          const other = data.find(o => o.id !== z.id && o.is_active && (o.neighborhoods || []).some(a => window.MyraDelivery.norm(a) === window.MyraDelivery.norm(name)));
          if (other && z.is_active) return app.toast(`« ${name} » est déjà dans la ${other.name}. Ouvrez ce quartier dans sa zone pour le déplacer.`, true);
          if (await save(z.id, { neighborhoods: [...areas, name] })) { app.toast(`${name} ajouté à la ${z.name}.`); load(); }
        };
        el.querySelectorAll('[data-area-del]').forEach(b => b.onclick = async () => {
          const a = b.dataset.areaDel; if (!(await ask(`Retirer ${a} de la ${z.name} ? Les clients de ce quartier n’auront plus de frais calculés automatiquement.`, { title: 'Retirer le quartier', confirmText: 'Retirer' }))) return;
          if (await save(z.id, { neighborhoods: areas.filter(x => x !== a) })) { app.toast(`${a} retiré.`); load(); }
        });
        el.querySelectorAll('[data-area-ed]').forEach(b => b.onclick = () => areaForm(z, b.dataset.areaEd));
      }

      function priceForm(z) {
        const m = X.modal('Prix de la ' + z.name, `<div class="form-grid"><label class="field full-span">Frais de livraison (FCFA, 0 = offerte)<input name="fee" type="number" min="0" step="100" required value="${Number(z.fee || 0)}" inputmode="numeric"></label></div>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
        m.el.querySelector('input').focus();
        m.el.onsubmit = async e => { e.preventDefault(); const v = Number(m.el.elements.fee.value); if (!(v >= 0)) return app.toast('Indiquez un prix valide.', true); if (await save(z.id, { fee: v })) { m.close(); app.toast('Prix enregistré.'); load(); } };
      }

      function areaForm(z, a) {
        const others = data.filter(o => o.id !== z.id);
        const m = X.modal('Modifier le quartier', `<div class="form-grid"><label class="field">Nom du quartier<input name="name" required maxlength="60" value="${esc(a)}"></label>
          <label class="field">Zone<select name="zone"><option value="${z.id}" selected>${esc(z.name)}, ${fee(z.fee)}</option>${others.map(o => `<option value="${o.id}">${esc(o.name)}, ${fee(o.fee)}${o.is_active ? '' : ' (désactivée)'}</option>`).join('')}</select></label></div>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
        m.el.onsubmit = async e => {
          e.preventDefault(); const f = m.el.elements; const name = f.name.value.trim().replace(/\s+/g, ' '); if (!name) return;
          const N = window.MyraDelivery.norm; const rest = (z.neighborhoods || []).filter(x => x !== a);
          if (f.zone.value === z.id) {
            if (rest.some(x => N(x) === N(name))) return app.toast(`« ${name} » est déjà dans la ${z.name}.`, true);
            if (await save(z.id, { neighborhoods: [...rest, name] })) { m.close(); app.toast('Quartier modifié.'); load(); }
            return;
          }
          const to = data.find(o => o.id === f.zone.value); if (!to) return;
          if ((to.neighborhoods || []).some(x => N(x) === N(name))) return app.toast(`« ${name} » est déjà dans la ${to.name}.`, true);
          if (!(await save(z.id, { neighborhoods: rest }))) return;
          if (!(await save(to.id, { neighborhoods: [...(to.neighborhoods || []), name] }))) { await save(z.id, { neighborhoods: z.neighborhoods }); load(); return; }
          m.close(); opened.add(to.id); app.toast(`${name} passe dans la ${to.name}.`); load();
        };
      }

      function form(z = {}) {
        const m = X.modal(z.id ? 'Modifier la ' + z.name : 'Nouvelle zone', `<div class="form-grid"><label class="field">Nom<input name="name" required maxlength="80" value="${esc(z.name || '')}" placeholder="Ex. : Zone D"></label><label class="field">Prix (FCFA)<input name="fee" type="number" min="0" step="100" required value="${z.fee ?? 2500}" inputmode="numeric"></label>
          <label class="field">Couleur<select name="color">${COL.map(([k, l]) => `<option value="${k}" ${(z.color || 'green') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label class="field">Délai<input name="delay" maxlength="40" value="${esc(z.delay ?? 'Le jour même')}"></label>
          ${z.id ? '' : '<label class="field full-span">Quartiers (séparés par des virgules ou un par ligne, vous pourrez en ajouter ensuite)<textarea name="areas" rows="4" placeholder="Djiri, Kintélé"></textarea></label>'}
          <label class="field">Ordre d’affichage<input name="sort_order" type="number" value="${z.sort_order ?? (Math.max(0, ...data.map(x => x.sort_order || 0)) + 1)}"></label>
          <label class="field"><span><input type="checkbox" name="is_active" ${z.id ? (z.is_active ? 'checked' : '') : 'checked'}> Zone proposée aux clients</span></label></div>`, '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
        m.el.onsubmit = async e => {
          e.preventDefault(); const f = m.el.elements;
          const row = { name: f.name.value.trim().replace(/\s+/g, ' '), fee: Number(f.fee.value), color: f.color.value, delay: f.delay.value.trim() || null, sort_order: Number(f.sort_order.value || 0), is_active: f.is_active.checked };
          if (!row.name) return app.toast('Indiquez le nom de la zone.', true);
          if (!z.id) row.neighborhoods = (f.areas.value || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
          const { data: made, error } = z.id ? await app.sb.from('delivery_zones').update(row).eq('id', z.id) : await app.sb.from('delivery_zones').insert(row).select('id');
          if (error) return app.toast(zoneErr(error), true);
          if (!z.id && made?.[0]?.id) opened.add(made[0].id);
          m.close(); app.toast(z.id ? 'Zone enregistrée.' : 'Zone créée.'); load();
        };
      }

      function testAndFree(shop) {
        host.querySelector('#dzTest').innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-calculator"></i> Tester un quartier</h3></div><div class="ext-inline"><label class="field">Quartier ou adresse<input id="dzQ" placeholder="Ex. : Talangaï, ou « Rue 5, Château d’eau Sud »"></label></div><p id="dzR" class="muted" aria-live="polite">Le tarif s’affiche ici.</p>`;
        host.querySelector('#dzQ').oninput = e => { const D = window.MyraDelivery; const q = D.quote(e.target.value) || D.quote(D.detect(e.target.value)); host.querySelector('#dzR').innerHTML = !e.target.value.trim() ? 'Le tarif s’affiche ici.' : q ? `<b>${esc(q.area)}</b>, ${esc(q.zone.name)} : <b>${money(q.fee)}</b>` : 'Quartier hors zones : les frais seront à confirmer avec le client.'; };
        host.querySelector('#dzFree').innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-store"></i> Retrait sur place et livraison offerte</h3></div>
          <form id="dzFreeForm" class="form-grid">
            <label class="field"><span><input type="checkbox" name="pickup" ${shop?.pickup_enabled !== false ? 'checked' : ''} ${edit ? '' : 'disabled'}> Le client peut venir récupérer sa commande (gratuit)</span></label>
            <label class="field">Adresse de retrait (vide = adresse de l’entreprise)<input name="addr" maxlength="200" value="${esc(shop?.pickup_address || '')}" ${edit ? '' : 'disabled'} placeholder="Ex. : Moungali, rue …, près de …"></label>
            <label class="field">Livraison offerte dès (FCFA d’achats, vide = jamais)<input name="free" type="number" min="0" step="500" value="${shop?.free_delivery_from ?? ''}" ${edit ? '' : 'disabled'}></label>
            ${edit ? '<div class="field"><button class="btn primary" type="submit">Enregistrer</button></div>' : ''}</form>`;
        host.querySelector('#dzFreeForm').onsubmit = async e => { e.preventDefault(); const f = e.target.elements; const v = f.free.value;
          const { error: er } = await app.sb.from('shop_settings').update({ free_delivery_from: v === '' ? null : Number(v), pickup_enabled: f.pickup.checked, pickup_address: f.addr.value.trim() || null, updated_at: new Date().toISOString() }).eq('id', true);
          if (er) return app.toast(X.explain(er), true); app.toast('Réglages de livraison enregistrés.'); window.MyraDelivery.load(app.sb); };
      }

      host.querySelector('#dzAdd')?.addEventListener('click', () => form());
      load();
    }
  };

  /* ---------- Fiche commande : paiement Mobile Money et livreur ---------- */
  X.on('orderDetail', (o, body, close) => {
    if (!body) return; const app = A(); const role = app.state.profile?.role;
    const p = PST[o.payment_status] || PST.unpaid;
    const box = document.createElement('div'); box.className = 'od-pay';
    box.innerHTML = `<div class="kv-grid"><div class="kv"><span>Paiement</span><b>${esc(PAY[o.payment_method] || 'À la livraison')}, <span class="tm-state ${p[1]}">${p[0]}</span></b></div>${o.payment_reference ? `<div class="kv"><span>Référence</span><b>${esc(o.payment_reference)}${o.payer_phone ? ', ' + esc(o.payer_phone) : ''}</b></div>` : ''}${o.delivery_driver ? `<div class="kv"><span>Livreur</span><b>${esc(o.delivery_driver)}</b></div>` : ''}</div>`
      + (o.payment_status === 'to_verify' && ['owner', 'admin', 'manager', 'accountant', 'sales'].includes(role) ? '<div class="actions"><button type="button" class="btn primary sm" data-pay="1"><i class="fa-solid fa-check"></i> Paiement reçu</button><button type="button" class="btn light sm" data-pay="0">Introuvable</button></div>' : '')
      + (['owner', 'admin', 'manager', 'sales'].includes(role) && !['delivered', 'cancelled', 'converted'].includes(o.status) ? '<div class="actions"><button type="button" class="btn light sm" data-go-dlv><i class="fa-solid fa-motorcycle"></i> Attribuer un livreur</button></div>' : '');
    body.prepend(box);
    box.querySelectorAll('[data-pay]').forEach(b => b.onclick = async () => { const { error } = await app.sb.rpc('verify_order_payment', { p_order: o.id, p_ok: b.dataset.pay === '1' }); if (error) return app.toast(X.explain(error), true); app.toast('Paiement mis à jour.'); close(); app.navigate('commandes'); });
    box.querySelector('[data-go-dlv]')?.addEventListener('click', () => { close(); app.navigate('deliveries'); });
  });
})();
