/* LSM Business Manager — cache applicatif résilient */
const CACHE_NAME = 'myra-manager-shell-v95';
const RUNTIME_CACHE = 'myra-manager-runtime-v95';
const APP_SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './css/design.css', './css/connexion.css', './css/sobre.css', './js/connexion.js', './js/avant-affichage.js', './js/barre-zoom.js', './assets/brand/logo-blanc-160.webp', './assets/brand/rond-cuisine.webp', './assets/brand/rond-studio.webp', './assets/brand/rond-poulet.webp', './assets/fonts/dm-sans-latin.woff2', './assets/fonts/dm-sans-latin-ext.woff2', './assets/fonts/manrope-latin.woff2', './assets/fonts/manrope-latin-ext.woff2', './vendor/fontawesome-6.5.2/css/all.min.css', './vendor/fontawesome-6.5.2/webfonts/fa-solid-900.woff2', './vendor/fontawesome-6.5.2/webfonts/fa-regular-400.woff2', './vendor/fontawesome-6.5.2/webfonts/fa-brands-400.woff2',
  './vendor/supabase-js-2.118.0.min.js', './vendor/qrcode-generator-1.4.4/qrcode.js', './js/doc-kit.js', './js/map-kit.js', './css/map.css', './js/ext/core.js', './js/ext/codebarre.js', './js/ext/client-vente.js', './js/ext/tracabilite.js', './js/ext/b2b.js', './js/ext/evenements.js', './js/ext/equipe.js', './js/ext/lieux.js', './js/ext/intelligence.js', './js/ext/activation.js', './js/ext/relation.js', './js/ext/pilotage.js', './js/ext/confort.js', './js/ext/boutique.js', './js/ext/notifications.js', './js/ext/notifcenter.js', './js/public/avis-important.js', './js/ext/annonces.js', './css/avis.css', './js/ext/espace.js', './js/ext/admin.js', './js/ext/personnel-import.js', './js/ext/personnel.js', './js/ext/caisse.js', './js/ext/livraisons.js', './js/ext/carte.js', './js/ext/ventes-plus.js', './js/ext/devis.js', './js/ext/recettes.js', './js/ext/securite.js', './js/ext/partage.js', './js/ext/recu-image.js', './js/ext/tresorerie.js', './js/ext/finances.js', './js/ext/caisse-rapide.js', './js/ext/retours.js', './js/ext/planning.js', './js/ext/ajout-rapide.js', './js/ext/compta.js', './js/ext/exercice.js', './js/ext/hygiene.js', './js/ext/messages-auto.js', './js/ext/paiements.js', './js/ext/saspay.js', './js/ext/flotte.js', './js/ext/rh.js', './js/ext/pilotage-plus.js', './js/ext/relances.js', './js/ext/fournees.js', './js/ext/produits-plus.js', './js/ext/visites.js', './js/ext/menu-perso.js', './js/public/avis-ui.js', './js/config.js', './js/net.js', './js/app.js', './loyverse.html', './js/pwa.js', './js/ouverture.js', './assets/ouverture/pot-cuisine.webp', './assets/ouverture/pot-studio.webp', './assets/ouverture/pot-poulet.webp', './js/ui-kit.js', './js/shell.js',
  './assets/favicon.png', './assets/logo-les-saveurs-de-myra.png', './assets/logo-les-saveurs-de-myra-256.webp', './assets/logo-admin.webp', './assets/badge-notification.png', './assets/icons/icon-192.png', './assets/icons/icon-512.png', './assets/icons/icon-maskable-512.png', './favicon.ico'
];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async path => {
      try { const response = await fetch(new Request(path, {cache:'reload'})); if (response.ok) await cache.put(path, response); } catch (_) {}
    }));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('myra-manager-') && ![CACHE_NAME,RUNTIME_CACHE].includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
// V50 : jamais d'attente sans fin quand le Wi-Fi est connecté mais sans Internet.
// Réseau d'abord (version à jour), mais au-delà de quelques secondes la copie de l'appareil est servie ;
// le téléchargement continue en arrière-plan et sera utilisé au prochain chargement.
const PAGE_TIMEOUT = 4000, ASSET_TIMEOUT = 8000;
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // APIs et CDN : jamais de cache de données sensibles
  if (url.pathname.includes('/rest/v1/') || url.pathname.includes('/auth/v1/')) return;
  const nav = req.mode === 'navigate';
  const cacheable = nav || ['document', 'style', 'script', 'image', 'font'].includes(req.destination) || url.pathname.endsWith('.webmanifest');
  event.respondWith((async () => {
    const cached = (await caches.match(req)) || (!nav ? await caches.match(req, { ignoreSearch: true }) : null);
    const network = fetch(req).then(fresh => {
      if (fresh && fresh.ok && cacheable) { const copy = fresh.clone(); event.waitUntil(caches.open(RUNTIME_CACHE).then(c => c.put(req, copy)).catch(() => {})); }
      return fresh;
    });
    event.waitUntil(network.then(() => {}, () => {}));
    const fallback = async () => cached || (nav ? (await caches.match('./index.html')) || (await caches.match('./')) : null);
    if (!cached && !nav) { try { return await network; } catch (_) { return Response.error(); } }
    try {
      return await Promise.race([network, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), nav ? PAGE_TIMEOUT : ASSET_TIMEOUT))]);
    } catch (_) {
      const local = await fallback();
      if (local) return local;
      try { return await network; } catch (__) { return Response.error(); }
    }
  })());
});

/* ---------- V33 : notifications push (même application fermée) ---------- */
self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (_) { d = { body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'LSM Business Manager';
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: './assets/favicon.png',
    badge: './assets/badge-notification.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    silent: false,
    // V41 : nouvelle commande et paiement à vérifier restent affichés jusqu'à ce qu'on les touche
    requireInteraction: ['orders', 'payments', 'team'].includes(d.kind),
    vibrate: ['orders', 'payments'].includes(d.kind) ? [200, 100, 200, 100, 300] : [120, 60, 120],
    actions: d.kind === 'orders' ? [{ action: 'open', title: 'Voir la commande' }] : [],
    timestamp: Date.now(),
    data: { url: d.url || './', kind: d.kind || '' }
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = wins.find(w => new URL(w.url).pathname === new URL(target).pathname) || wins.find(w => w.url.startsWith(self.registration.scope));
    if (app) { app.postMessage({ type: 'myra-open', url: target }); return app.focus(); }
    return self.clients.openWindow(target);
  })());
});
self.addEventListener('pushsubscriptionchange', event => {
  // Le navigateur a renouvelé l'abonnement : l'application le réenregistre à la prochaine ouverture.
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => ws.forEach(w => w.postMessage({ type: 'myra-resubscribe' }))));
});
