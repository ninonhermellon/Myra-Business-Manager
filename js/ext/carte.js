/* LSM Business Manager V56 — « Carte en direct » (direction) : livreurs en temps réel, traces, commandes à livrer.
   Gratuit : Leaflet + OpenStreetMap pour la carte, Supabase Realtime + get_live_map pour les données.
   Positions reçues en direct (Realtime) ; actualisation complète toutes les 30 s seulement quand l'écran est visible. */
(() => {
  const X = window.MyraX, { EXT, A, esc } = X;
  X.menu('GESTION COMMERCIALE', [['live_map', 'Carte en direct', 'fa-satellite-dish']]);

  const LEAD = ['owner', 'admin', 'manager', 'sales'];
  const ST = { confirmed: 'Confirmée', processing: 'En préparation', ready: 'Prête', out_for_delivery: 'En route' };
  const COLORS = ['#348907', '#1d6fd6', '#DB820A', '#8b3fd1', '#D11A05', '#0f8b8d'];
  const V = { map: null, chan: null, timer: null, ot: null, data: null, trail: 120, seq: 0, pick: false, rt: false, key: '' };
  const MM = () => window.MyraMap;
  const tel = p => String(p || '').replace(/[^\d+]/g, '');
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'Livreur';
  const ageS = d => d?.updated_at ? Math.max(0, Math.round((Date.now() - new Date(d.updated_at)) / 1000)) : null;
  const speed = s => s != null && +s > 0.8 ? Math.round(+s * 3.6) + ' km/h' : 'à l’arrêt';
  const color = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return COLORS[Math.abs(h) % COLORS.length]; };
  try { V.trail = Number(localStorage.getItem('myra_lm_trail')) || 120; } catch (_) {}

  function cleanup() {
    clearTimeout(V.timer); clearTimeout(V.ot); V.timer = V.ot = null; V.seq++; V.pick = false; V.key = '';
    if (V.chan) { try { A()?.sb.removeChannel(V.chan); } catch (_) {} V.chan = null; }
    if (V.map) { V.map.destroy(); V.map = null; }
  }
  window.addEventListener('myra:navigate', cleanup);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && V.map && document.body.dataset.page === 'live_map') refresh(A()); });

  function driverState(d) {
    const a = ageS(d);
    if (d.lat == null) return ['', 'Jamais partagé sa position'];
    if (d.live) return ['live', `En direct · ${speed(d.speed)}${d.en_route ? ` · ${d.en_route} en route` : ''} · ${MM().fmtAge(a)}`];
    return ['stale', `${d.sharing ? 'Signal perdu' : 'Partage arrêté'} · dernière position ${MM().fmtAge(a)}`];
  }
  function driverPopup(d) {
    const wa = X.waNumber(d.phone);
    return `<div class="mm-pop"><b>${esc(d.name || 'Livreur')}</b><small>${esc(driverState(d)[1])}</small>${d.accuracy ? `<small>Précision ± ${Math.round(d.accuracy)} m</small>` : ''}
      <div class="mm-act">${d.phone ? `<a href="tel:${esc(tel(d.phone))}"><i class="fa-solid fa-phone"></i> Appeler</a>` : ''}${wa ? `<a class="light" href="https://wa.me/${wa}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> WhatsApp</a>` : ''}</div></div>`;
  }
  function orderPopup(o, drivers) {
    const drv = drivers.find(d => d.id === o.driver_id);
    return `<div class="mm-pop"><b>${esc(o.number)}</b><small>${esc(o.customer || 'Client')} · ${esc(ST[o.status] || o.status)}</small><small>${esc([o.address, o.zone].filter(Boolean).join(' · '))}</small><small>Livreur : ${esc(drv ? drv.name : 'non attribuée')}</small>
      <div class="mm-act"><a href="${esc(MM().navUrl([+o.lat, +o.lng]))}" target="_blank" rel="noopener"><i class="fa-solid fa-route"></i> Itinéraire</a>${o.phone ? `<a class="light" href="tel:${esc(tel(o.phone))}"><i class="fa-solid fa-phone"></i> Client</a>` : ''}</div></div>`;
  }
  /* Lien WhatsApp pour demander au client de partager sa position (page de suivi publique, gratuite) */
  function askGeo(o) {
    const wa = X.waNumber(o.phone); if (!wa) return '';
    const url = `${location.origin}/commande.html?n=${encodeURIComponent(o.number)}`;
    const msg = `Bonjour ${first(o.customer)}, c’est Les saveurs de Myra 😊 Pour que le livreur vous trouve facilement, ouvrez ce lien et touchez « Partager ma position » : ${url}`;
    return `<a class="btn light sm" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent(msg)}" title="Demander sa position au client"><i class="fa-brands fa-whatsapp"></i> Position</a>`;
  }

  function paint(app, initial) {
    const d = V.data, M = V.map; if (!d || !M) return;
    const drivers = d.drivers || [], orders = d.orders || []; const ids = [];
    drivers.forEach(r => {
      const p = MM().ll(r); if (!p) return; const id = 'd:' + r.id; ids.push(id);
      M.mark(id, p, { kind: 'driver', heading: r.live ? r.heading : null, cls: r.live ? 'live' : 'stale', label: first(r.name), title: r.name, z: 1000, popup: driverPopup(r) });
      if ((r.trail || []).length > 1) { ids.push(id + ':t'); M.line(id + ':t', r.trail.map(t => [+t[0], +t[1]]), { color: color(r.id), opacity: r.live ? 0.8 : 0.45 }); }
    });
    orders.forEach(o => {
      const p = MM().ll(o); if (!p) return; const id = 'o:' + o.id; ids.push(id);
      M.mark(id, p, { kind: 'order', icon: o.status === 'out_for_delivery' ? 'fa-house-flag' : 'fa-box', cls: 'st-' + o.status, title: `${o.number} · ${o.customer || 'Client'}`, popup: orderPopup(o, drivers) });
    });
    const shop = MM().ll(d.shop); if (shop) { ids.push('shop'); M.mark('shop', shop, { kind: 'shop', label: 'Boutique', title: 'Boutique', popup: `<div class="mm-pop"><b>Boutique</b><small>${esc(d.shop.address || '')}</small></div>` }); }
    M.keep(ids);
    const key = ids.filter(i => !i.endsWith(':t')).sort().join(',');
    if (initial || (key !== V.key && !M.userMoved)) fitAll();
    V.key = key;
    lists(app);
  }
  function fitAll() {
    const d = V.data; if (!d || !V.map) return;
    const pts = [...(d.drivers || []).filter(r => r.live).map(MM().ll), ...(d.orders || []).map(MM().ll), MM().ll(d.shop)].filter(Boolean);
    if (!pts.length) (d.drivers || []).map(MM().ll).filter(Boolean).forEach(p => pts.push(p));
    if (pts.length) V.map.fit(pts, { maxZoom: 15 }); else V.map.map.setView(MM().BRAZZAVILLE, 12);
  }
  function lists(app) {
    const host = document.getElementById('pageContent'); const d = V.data; if (!host || !d) return;
    const drivers = d.drivers || [], orders = d.orders || [];
    const live = drivers.filter(r => r.live).length, out = orders.filter(o => o.status === 'out_for_delivery').length, nogeo = orders.filter(o => o.lat == null).length;
    const k = host.querySelector('#lmKpis'); if (k) k.innerHTML = X.kpis([['fa-satellite-dish', 'Livreurs en direct', live, `sur ${drivers.length}`, 'k-green'], ['fa-motorcycle', 'En route', out, 'commandes', 'k-amber'], ['fa-box', 'À livrer', orders.length, 'commandes ouvertes', 'k-blue'], ['fa-location-dot', 'Sans position exacte', nogeo, 'adresse seulement', 'k-pink']]);
    const dl = host.querySelector('#lmDrivers');
    if (dl) dl.innerHTML = drivers.length ? drivers.map(r => { const [cls, txt] = driverState(r); return `<div class="lm-row" data-d="${esc(r.id)}"><span class="lm-state ${cls}" aria-hidden="true"></span><span class="m-txt"><b>${esc(r.name || 'Livreur')}</b><small>${esc(txt)}</small></span>${r.lat != null ? '<button type="button" class="icon-action" data-center title="Voir sur la carte" aria-label="Voir ' + esc(r.name || 'le livreur') + ' sur la carte"><i class="fa-solid fa-crosshairs"></i></button>' : ''}${r.phone ? `<a class="icon-action" href="tel:${esc(tel(r.phone))}" title="Appeler" aria-label="Appeler ${esc(r.name || 'le livreur')}"><i class="fa-solid fa-phone"></i></a>` : ''}</div>`; }).join('')
      : '<p class="muted">Aucun livreur. Créez un compte « Livreur » dans Utilisateurs : il active le partage depuis l’écran Livraisons.</p>';
    const ol = host.querySelector('#lmOrders');
    if (ol) ol.innerHTML = orders.length ? orders.map(o => { const drv = drivers.find(x => x.id === o.driver_id); return `<div class="lm-row" data-o="${esc(o.id)}"><span class="lm-state ${o.status === 'out_for_delivery' ? 'stale' : o.lat != null ? 'live' : ''}" aria-hidden="true"></span><span class="m-txt"><b>${esc(o.number)} · ${esc(o.customer || 'Client')}</b><small>${esc(ST[o.status] || o.status)} · ${esc(drv ? first(drv.name) : 'non attribuée')} · ${o.lat != null ? '📍 position exacte' : esc(o.zone || o.address || 'adresse à préciser')}</small></span>${o.lat != null ? `<button type="button" class="icon-action" data-center title="Voir sur la carte" aria-label="Voir ${esc(o.number)} sur la carte"><i class="fa-solid fa-crosshairs"></i></button>` : askGeo(o)}</div>`; }).join('')
      : '<p class="muted">Aucune commande à livrer pour le moment.</p>';
    host.querySelectorAll('[data-center]').forEach(b => b.onclick = () => {
      const row = b.closest('[data-d],[data-o]'); const id = row.dataset.d ? 'd:' + row.dataset.d : 'o:' + row.dataset.o; const m = V.map?.get(id); if (!m) return;
      V.map.map.setView(m.getLatLng(), Math.max(V.map.map.getZoom(), 16)); m.openPopup(); V.map.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  function setNote(txt) { const n = document.getElementById('lmNote'); if (n) n.textContent = txt; }
  const baseNote = () => `${V.rt ? 'Positions reçues en direct.' : 'Actualisation automatique toutes les 30 s.'} ${!V.trail ? 'Trace masquée.' : V.trail === 60 ? 'Trace de la dernière heure.' : V.trail > 60 ? `Trace des ${V.trail / 60} dernières heures.` : `Trace des ${V.trail} dernières minutes.`} Un livreur apparaît quand il active « Partager ma position » dans Livraisons (l’application doit rester ouverte pendant la tournée).`;

  async function refresh(app, initial) {
    if (!app) return; clearTimeout(V.timer); const seq = V.seq;
    const { data, error } = await app.sb.rpc('get_live_map', { p_trail_minutes: V.trail });
    if (seq !== V.seq || !V.map) return;
    if (error) {
      setNote(X.isMissing(error) ? 'Carte en direct pas encore activée : la migration supabase/myra_v56_suivi_gps.sql doit être exécutée dans Supabase.' : 'Actualisation impossible : ' + X.explain(error) + ' Nouvel essai dans 1 min.');
      V.timer = setTimeout(() => refresh(app), 60000); return;
    }
    V.data = data; paint(app, initial); setNote(baseNote());
    if (!document.hidden) V.timer = setTimeout(() => refresh(app), 30000);
  }
  function onPos(app, n) {
    if (!n || !V.data || !V.map) return;
    const d = (V.data.drivers || []).find(x => x.id === n.profile_id);
    if (!d) { clearTimeout(V.ot); V.ot = setTimeout(() => refresh(app), 1000); return; }
    const moved = d.lat == null || Math.abs(+d.lat - +n.lat) > 1e-6 || Math.abs(+d.lng - +n.lng) > 1e-6;
    Object.assign(d, { lat: n.lat, lng: n.lng, accuracy: n.accuracy, speed: n.speed, heading: n.heading, sharing: n.sharing, updated_at: n.updated_at, live: !!n.sharing });
    if (n.sharing && moved) { d.trail = d.trail || []; d.trail.push([+n.lat, +n.lng, Math.round(Date.now() / 1000)]); if (d.trail.length > 500) d.trail.shift(); }
    paint(app);
  }
  function subscribe(app) {
    if (!app.sb?.channel) return;
    V.chan = app.sb.channel('myra-carte-' + Date.now())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_locations' }, ({ new: n }) => onPos(app, n))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_orders' }, () => { clearTimeout(V.ot); V.ot = setTimeout(() => refresh(app), 1500); })
      .subscribe(status => { V.rt = status === 'SUBSCRIBED'; if (V.data) setNote(baseNote()); });
  }
  /* Position de la boutique : point de départ sur les cartes de l'équipe (montrée au client seulement pour un retrait) */
  async function saveShop(app, lat, lng) {
    const { error } = await app.sb.from('shop_settings').update({ shop_lat: Math.round(lat * 1e6) / 1e6, shop_lng: Math.round(lng * 1e6) / 1e6, updated_at: new Date().toISOString() }).eq('id', true);
    if (error) return app.toast(X.explain(error), true);
    app.toast('Position de la boutique enregistrée.'); refresh(app);
  }
  function pickShop(app) {
    const m = X.modal('Placer la boutique', '<p>La position de la boutique sert de point de départ sur les cartes de l’équipe. Elle n’est montrée au client que pour un retrait sur place.</p>',
      '<button type="button" class="btn light" data-close>Annuler</button><button type="button" class="btn light" id="lmHere"><i class="fa-solid fa-location-crosshairs"></i> Ma position actuelle</button><button type="button" class="btn primary" id="lmOnMap"><i class="fa-solid fa-hand-pointer"></i> Choisir sur la carte</button>');
    m.el.querySelector('#lmHere').onclick = () => {
      if (!navigator.geolocation) return app.toast('Localisation indisponible sur cet appareil.', true);
      navigator.geolocation.getCurrentPosition(p => { m.close(); if (p.coords.accuracy > 200 && !confirm(`Position peu précise (± ${Math.round(p.coords.accuracy)} m). L’enregistrer quand même ?`)) return; saveShop(app, p.coords.latitude, p.coords.longitude); },
        () => app.toast('Autorisez la localisation pour utiliser votre position.', true), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    };
    m.el.querySelector('#lmOnMap').onclick = () => {
      m.close(); if (!V.map) return; V.pick = true; V.map.el.classList.add('lm-pick'); setNote('Touchez la carte à l’emplacement exact de la boutique (zoomez si besoin).');
      V.map.map.once('click', e => { V.pick = false; V.map?.el.classList.remove('lm-pick'); if (confirm('Placer la boutique à cet endroit ?')) saveShop(app, e.latlng.lat, e.latlng.lng); else setNote(baseNote()); });
    };
  }

  EXT.pages.live_map = {
    title: 'Carte en direct',
    async render(host, app) {
      cleanup(); const seq = V.seq; const role = app.state.profile?.role;
      if (!LEAD.includes(role)) { host.innerHTML = X.head('Carte en direct', 'Réservée à la direction (propriétaire, administrateur, gérant, vendeur). Les livreurs voient leur tournée dans Livraisons.'); return; }
      const canShop = ['owner', 'admin', 'manager'].includes(role);
      const opts = [[30, '30 min'], [120, '2 h'], [480, '8 h'], [0, 'Sans trace']].map(([v, l]) => `<option value="${v}" ${v === V.trail ? 'selected' : ''}>Trace : ${l}</option>`).join('');
      host.innerHTML = X.head('Carte en direct', 'Vos livreurs et les commandes à livrer, en temps réel. Carte gratuite OpenStreetMap, sans abonnement.',
        `<div class="lm-tools"><select id="lmTrail" aria-label="Durée de la trace affichée">${opts}</select>${canShop ? '<button type="button" class="btn light" id="lmShop"><i class="fa-solid fa-store"></i> Placer la boutique</button>' : ''}<button type="button" class="btn light" id="lmRefresh"><i class="fa-solid fa-rotate"></i> Actualiser</button></div>`)
        + '<div id="lmKpis"></div><div class="lm-wrap"><div><div class="mm-map tall" id="lmMap" role="region" aria-label="Carte des livraisons en direct"></div><p class="lm-note" id="lmNote">Chargement de la carte…</p></div>'
        + '<aside class="lm-side"><section class="card"><div class="card-head"><h3><i class="fa-solid fa-motorcycle"></i> Livreurs</h3></div><div id="lmDrivers"><p class="muted">Chargement…</p></div></section><section class="card"><div class="card-head"><h3><i class="fa-solid fa-box"></i> À livrer</h3></div><div id="lmOrders"><p class="muted">Chargement…</p></div></section></aside></div>';
      host.querySelector('#lmTrail').onchange = e => { V.trail = Number(e.target.value); try { localStorage.setItem('myra_lm_trail', String(V.trail)); } catch (_) {} refresh(app); };
      host.querySelector('#lmRefresh').onclick = () => refresh(app);
      host.querySelector('#lmShop')?.addEventListener('click', () => pickShop(app));
      if (!MM()) { X.errorPanel(host.querySelector('#lmMap'), new Error('Module de carte absent : rechargez l’application.')); return; }
      let map; try { map = await MM().create(host.querySelector('#lmMap'), { recenter: () => fitAll() }); } catch (e) { if (seq === V.seq) X.errorPanel(host.querySelector('#lmMap'), e); return; }
      if (seq !== V.seq || !host.querySelector('#lmMap')) { map.destroy(); return; }
      V.map = map;
      await refresh(app, true);
      if (seq === V.seq) subscribe(app);
    }
  };
})();
