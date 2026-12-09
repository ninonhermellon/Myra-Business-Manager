/* LSM Business Manager V56 — Cartes gratuites (Leaflet + fonds OpenStreetMap).
   Utilisé par l'application (livreur, « Carte en direct ») et par la page publique de suivi (commande.html).
   - Leaflet est hébergé avec l'application (vendor/leaflet-1.9.4, licence BSD-2) et chargé seulement quand une carte s'affiche.
   - Fonds de carte : MYRA_CONFIG.MAP_TILES (OpenStreetMap par défaut, gratuit, attribution obligatoire affichée).
     Règles d'usage OSM respectées : pas de téléchargement en masse, pas de pré-chargement, cache du navigateur conservé.
   - Aucune clé d'API, aucun compte, aucun service payant. */
(() => {
  if (window.MyraMap) return;
  const me = document.currentScript?.src || location.href;
  const ROOT = new URL('../', me).href;                   // js/map-kit.js → racine du site
  const LIB = ROOT + 'vendor/leaflet-1.9.4/';
  const BRAZZAVILLE = [-4.2634, 15.2429];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tiles = () => Object.assign({
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
    maxZoom: 19
  }, (window.MYRA_CONFIG || {}).MAP_TILES || {});

  let loading = null;
  function css(href) { if (document.querySelector(`link[data-myra-map="${href}"]`)) return; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; l.dataset.myraMap = href; document.head.appendChild(l); }
  /* Chargement unique de Leaflet (script + feuilles de style) */
  function load() {
    if (window.L?.map) return Promise.resolve(window.L);
    if (loading) return loading;
    css(LIB + 'leaflet.css'); css(ROOT + 'css/map.css');
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script'); s.src = LIB + 'leaflet.js'; s.async = true;
      s.onload = () => window.L?.map ? resolve(window.L) : reject(new Error('Carte indisponible.'));
      s.onerror = () => { loading = null; s.remove(); reject(new Error('Carte indisponible : vérifiez la connexion.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* Distance en mètres (formule de haversine) */
  function dist(a, b) { if (!a || !b) return null; const R = 6371000, r = x => x * Math.PI / 180; const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); }
  const fmtDist = m => m == null ? '' : m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
  const fmtAge = s => s == null ? '' : s < 45 ? 'à l’instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : `il y a ${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`;
  const ll = p => p && p.lat != null && p.lng != null && isFinite(+p.lat) && isFinite(+p.lng) ? [+p.lat, +p.lng] : null;

  /* Marqueurs (icônes Font Awesome dans une pastille, sans image externe) */
  const ICON = { driver: 'fa-motorcycle', me: 'fa-motorcycle', home: 'fa-house', shop: 'fa-store', order: 'fa-box', pin: 'fa-location-dot' };
  function icon(kind, o = {}) {
    const L = window.L; const heading = o.heading != null && isFinite(o.heading) ? Math.round(o.heading) : null;
    const html = `<span class="mm-pin mm-${kind} ${o.cls || ''}">${heading != null && (kind === 'driver' || kind === 'me') ? `<span class="mm-dir" style="transform:rotate(${heading}deg)"></span>` : ''}<span class="mm-dot">${o.text ? `<b>${esc(o.text)}</b>` : `<i class="fa-solid ${o.icon || ICON[kind] || ICON.pin}" aria-hidden="true"></i>`}</span>${o.label ? `<span class="mm-label">${esc(o.label)}</span>` : ''}</span>`;
    return L.divIcon({ className: 'mm-icon', html, iconSize: [40, 40], iconAnchor: [20, 20], popupAnchor: [0, -18] });
  }

  /* Création d'une carte dans un élément. Renvoie un petit outil : marqueurs nommés, lignes, recentrage. */
  async function create(el, opts = {}) {
    const L = await load();
    if (!el || !el.isConnected) throw new Error('Emplacement de carte introuvable.');
    const t = tiles();
    const map = L.map(el, { zoomControl: true, attributionControl: true }).setView(opts.center || BRAZZAVILLE, opts.zoom || 13);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    const layer = L.tileLayer(t.url, { maxZoom: t.maxZoom || 19, attribution: `${t.attribution} · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Signaler une erreur de carte</a>` }).addTo(map);
    let tileFails = 0; layer.on('tileerror', () => { if (++tileFails === 4) el.classList.add('mm-offline'); }); layer.on('tileload', () => { if (tileFails) { tileFails = 0; el.classList.remove('mm-offline'); } });
    const marks = new Map(), lines = new Map(); let userMoved = false, fitting = false;
    map.on('movestart zoomstart', () => { if (!fitting) userMoved = true; });
    const api = {
      L, map, el,
      get userMoved() { return userMoved; },
      /* Ajoute ou déplace (en douceur) un marqueur identifié */
      mark(id, pos, o = {}) {
        const p = Array.isArray(pos) ? pos : ll(pos); const m0 = marks.get(id);
        if (!p) { if (m0) { m0.remove(); marks.delete(id); } return null; }
        const key = JSON.stringify([o.kind, o.heading != null ? Math.round(o.heading / 10) : null, o.cls, o.text, o.label, o.icon]);
        if (m0) {
          if (m0._myraKey !== key) { m0.setIcon(icon(o.kind || 'pin', o)); m0._myraKey = key; }
          animate(m0, p, o.animate === false ? 0 : 900);
          if (o.popup != null) { if (m0.getPopup()) m0.setPopupContent(o.popup); else m0.bindPopup(o.popup); }
          if (o.z != null) m0.setZIndexOffset(o.z);
          return m0;
        }
        const m = L.marker(p, { icon: icon(o.kind || 'pin', o), keyboard: true, title: o.title || '', zIndexOffset: o.z || 0, riseOnHover: true }).addTo(map);
        m._myraKey = key; if (o.popup != null) m.bindPopup(o.popup); if (o.onClick) m.on('click', o.onClick);
        marks.set(id, m); return m;
      },
      has: id => marks.has(id),
      get: id => marks.get(id),
      unmark(id) { const m = marks.get(id); if (m) { m.remove(); marks.delete(id); } },
      /* Garde seulement les marqueurs dont l'identifiant est dans la liste */
      keep(ids) { const s = new Set(ids); [...marks.keys()].forEach(k => { if (!s.has(k)) api.unmark(k); }); [...lines.keys()].forEach(k => { if (!s.has(k)) api.unline(k); }); },
      line(id, pts, o = {}) {
        const p = (pts || []).map(x => Array.isArray(x) ? [+x[0], +x[1]] : ll(x)).filter(Boolean); const l0 = lines.get(id);
        if (p.length < 2) { if (l0) { l0.remove(); lines.delete(id); } return null; }
        if (l0) { l0.setLatLngs(p); if (o.color) l0.setStyle({ color: o.color }); return l0; }
        const l = L.polyline(p, { color: o.color || '#348907', weight: o.weight || 4, opacity: o.opacity ?? 0.75, dashArray: o.dash || null, lineCap: 'round', interactive: false }).addTo(map);
        lines.set(id, l); return l;
      },
      unline(id) { const l = lines.get(id); if (l) { l.remove(); lines.delete(id); } },
      /* Cadre la carte sur des points (sans zoomer à l'excès sur un seul point) */
      fit(points, o = {}) {
        const p = (points || []).map(x => Array.isArray(x) ? x : ll(x)).filter(Boolean); if (!p.length) return;
        fitting = true;
        if (p.length === 1) map.setView(p[0], Math.max(map.getZoom(), o.zoom || 15), { animate: o.animate !== false });
        else map.fitBounds(L.latLngBounds(p), { padding: [o.pad || 48, o.pad || 48], maxZoom: o.maxZoom || 16, animate: o.animate !== false });
        setTimeout(() => { fitting = false; }, 700); userMoved = false;
      },
      resize() { map.invalidateSize(); },
      destroy() { try { map.remove(); } catch (_) {} marks.clear(); lines.clear(); }
    };
    /* Bouton « Recentrer » */
    if (opts.recenter) {
      const C = L.Control.extend({ options: { position: 'topright' }, onAdd() {
        const b = L.DomUtil.create('button', 'mm-recenter'); b.type = 'button'; b.title = 'Recentrer la carte'; b.setAttribute('aria-label', 'Recentrer la carte');
        b.innerHTML = '<i class="fa-solid fa-location-crosshairs" aria-hidden="true"></i>';
        L.DomEvent.disableClickPropagation(b); L.DomEvent.on(b, 'click', () => { userMoved = false; opts.recenter(); }); return b; } });
      map.addControl(new C());
    }
    /* La carte peut être créée dans un bloc qui change de taille (onglet, écran tourné) */
    if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => map.invalidateSize()); ro.observe(el); map.on('unload', () => ro.disconnect()); }
    setTimeout(() => map.invalidateSize(), 60);
    return api;
  }

  /* Déplacement fluide d'un marqueur (évite les « sauts » entre deux positions) */
  function animate(m, to, ms) {
    const from = m.getLatLng(); if (!ms || dist([from.lat, from.lng], to) > 3000) { m.setLatLng(to); return; }
    cancelAnimationFrame(m._myraAnim); const t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      m.setLatLng([from.lat + (to[0] - from.lat) * e, from.lng + (to[1] - from.lng) * e]); if (k < 1) m._myraAnim = requestAnimationFrame(step); };
    m._myraAnim = requestAnimationFrame(step);
  }

  /* Liens de navigation gratuits (application Google Maps / Plans du téléphone) */
  const navUrl = (p, from) => { const d = ll(p) || p; if (!d) return null; return `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from[0]},${from[1]}` : ''}&destination=${d[0]},${d[1]}&travelmode=driving`; };

  window.MyraMap = { load, create, icon, dist, fmtDist, fmtAge, ll, navUrl, esc, BRAZZAVILLE };
})();
