// Tests V56 : suivi GPS en temps réel, 100 % gratuit (Leaflet hébergé + fonds OpenStreetMap + Supabase).
// - Les en-têtes de vercel.json (CSP) sont appliqués par le serveur de test : la carte doit fonctionner avec la vraie politique.
// - Les tuiles OpenStreetMap ne sont jamais téléchargées (tuile locale neutre) ; la position GPS est simulée par Playwright.
// Couvre : « Carte en direct » (direction), carte et envoi de position du livreur, suivi en direct du client (commande.html),
// position de la boutique, droits (livreur), repli si la migration V56 n'est pas encore installée, téléphone 320 px.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const VERCEL = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const headersFor = p => { const h = {}; for (const rule of VERCEL.headers) if (new RegExp('^' + rule.source + '$').test(p)) rule.headers.forEach(x => { h[x.key] = x.value; }); return h; };
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8')
  .replace("r.writeHead(200, { 'Content-Type'", "r.writeHead(200, { ...__H(decodeURIComponent(q.url.split('?')[0])), 'Content-Type'")
  .replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,customers,PROFILE,PROFILES,USER,TILELOG,REQLOG};');
if (!src.includes('__H(')) throw new Error('Banc d’essai : point d’injection des en-têtes introuvable');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', '__H', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname, headersFor);
const { srv, setup, DB, customers, PROFILE, PROFILES, USER, TILELOG, REQLOG } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v56'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const nowIso = () => new Date().toISOString();

// Données : un livreur (Junior) en tournée, une commande en route avec position du client, une sans position
const JUNIOR = { id: 'dddddddd-0000-4000-8000-000000000001', full_name: 'Junior Livreur', role: 'driver', is_active: true, phone: '+242 05 111 22 33' };
PROFILES.push(JUNIOR);
const oLive = DB.customer_orders[3], oNoGeo = DB.customer_orders[2], oMine = DB.customer_orders[5];
Object.assign(oLive, { status: 'out_for_delivery', fulfillment: 'delivery', driver_id: JUNIOR.id, delivery_lat: -4.2700, delivery_lng: 15.2800, out_for_delivery_at: nowIso() });
Object.assign(oNoGeo, { status: 'ready', fulfillment: 'delivery', driver_id: null, delivery_lat: null, delivery_lng: null });
Object.assign(oMine, { status: 'ready', fulfillment: 'delivery', driver_id: USER.id });
DB.driver_locations.push({ profile_id: JUNIOR.id, lat: -4.2500, lng: 15.2500, accuracy: 12, speed: 6, heading: 120, sharing: true, updated_at: nowIso() });
for (let i = 0; i < 6; i++) DB.driver_location_points.push({ profile_id: JUNIOR.id, lat: -4.2400 - i * 0.002, lng: 15.2400 + i * 0.002, recorded_at: new Date(Date.now() - (6 - i) * 60000).toISOString() });

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1360, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true);
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation({ latitude: -4.2600, longitude: 15.2450, accuracy: 15 });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const csp = []; p.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) csp.push(m.text().slice(0, 160)); });
  p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(2500);
  const nav = async pg => { await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(1500); };
  const txt = async sel => (await p.textContent(sel).catch(() => '')) || '';

  // ================= 1. Carte en direct (direction)
  check('Menu : « Carte en direct » dans Gestion commerciale', /Carte en direct/.test(await txt('nav, #sidebar, .sidebar, body')));
  await nav('live_map'); await p.waitForTimeout(1500);
  check('Carte en direct : carte Leaflet affichée (bibliothèque hébergée avec l’application)', !!(await p.$('#lmMap.leaflet-container')) && await p.evaluate(() => !!window.L && window.L.version === '1.9.4'));
  check('Fonds de carte OpenStreetMap demandés (autorisés par la CSP de vercel.json)', TILELOG.length > 0 && TILELOG.every(u => /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(u)), `${TILELOG.length} tuile(s)`);
  const attr = await txt('#lmMap .leaflet-control-attribution');
  check('Attribution « © OpenStreetMap » et lien « Signaler une erreur de carte » (règles OSM)', /© OpenStreetMap/.test(attr) && /Signaler une erreur de carte/.test(attr), attr);
  check('Livreur en direct sur la carte (moto) + trace du trajet', !!(await p.$('#lmMap .mm-driver.live')) && (await p.$$('#lmMap .leaflet-overlay-pane path')).length >= 1);
  check('Commandes à livrer sur la carte (position exacte du client)', (await p.$$('#lmMap .mm-order')).length >= 1);
  const side = await txt('.lm-side');
  check('Liste des livreurs : en direct, vitesse, commandes en route', /Junior Livreur/.test(side) && /En direct/.test(side) && /22 km\/h/.test(side) && /1 en route/.test(side), side.replace(/\s+/g, ' ').slice(0, 300));
  check('Indicateurs : livreurs en direct, en route, à livrer, sans position', /Livreurs en direct\s*1/.test(await txt('#lmKpis')) && /En route\s*1/.test(await txt('#lmKpis')) && /Sans position exacte/.test(await txt('#lmKpis')));
  const ask = await p.getAttribute(`.lm-row[data-o="${oNoGeo.id}"] a[href*="wa.me"]`, 'href').catch(() => null);
  check('Commande sans position : lien WhatsApp pour demander la position au client (page de suivi)', !!ask && /commande\.html%3Fn%3D/.test(ask), ask || '');
  await p.click(`.lm-row[data-d="${JUNIOR.id}"] [data-center]`); await p.waitForTimeout(900);
  check('Centrer sur un livreur : fiche avec appel et WhatsApp', /Junior Livreur/.test(await txt('#lmMap .leaflet-popup')) && !!(await p.$('#lmMap .leaflet-popup a[href^="tel:"]')));
  await p.screenshot({ path: OUT + '/carte-en-direct.png' });
  // Nouvelle position reçue → actualisation
  Object.assign(DB.driver_locations.find(d => d.profile_id === JUNIOR.id), { lat: -4.2550, lng: 15.2600, speed: 10, updated_at: nowIso() });
  await p.click('#lmRefresh'); await p.waitForTimeout(1500);
  check('Actualisation : nouvelle vitesse et position du livreur', /36 km\/h/.test(await txt('.lm-side')));
  await p.selectOption('#lmTrail', '30'); await p.waitForTimeout(1200);
  check('Durée de la trace modifiable (mémorisée sur l’appareil)', await p.evaluate(() => localStorage.getItem('myra_lm_trail')) === '30');
  // Position de la boutique
  await p.click('#lmShop'); await p.waitForTimeout(400); await p.click('#lmOnMap'); await p.waitForTimeout(400);
  const box = await p.locator('#lmMap').boundingBox(); await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await p.waitForTimeout(1500);
  const sh = DB.shop_settings[0];
  check('Placer la boutique sur la carte (enregistrée, marqueur affiché)', sh.shop_lat != null && sh.shop_lat > -6 && sh.shop_lat < 5 && sh.shop_lng > 10 && sh.shop_lng < 20 && !!(await p.$('#lmMap .mm-shop')), `${sh.shop_lat}, ${sh.shop_lng}`);
  await nav('dashboard');
  check('Quitter l’écran : carte et minuteries arrêtées', await p.evaluate(() => !document.querySelector('#lmMap')));

  // ================= 2. Livreur : envoi de position et carte de la tournée
  await nav('deliveries'); await p.waitForTimeout(800);
  const before = DB.driver_location_points.filter(x => x.profile_id === USER.id).length;
  await p.click('#dvGpsBtn'); await p.waitForTimeout(2500);
  const me = DB.driver_locations.find(d => d.profile_id === USER.id);
  check('Partage activé : position envoyée par push_driver_position (précision comprise)', !!me && me.sharing && Math.abs(me.lat - -4.26) < 0.001 && me.accuracy === 15 && REQLOG.includes('RPC push_driver_position'));
  check('Trace enregistrée côté serveur', DB.driver_location_points.filter(x => x.profile_id === USER.id).length === before + 1);
  check('Panneau : heure d’envoi et précision affichées', /Envoyée à/.test(await txt('#dvGps')) && /précision ± 15 m/.test(await txt('#dvGps')), await txt('#dvGps'));
  // Cadence : un déplacement de ~110 m n'est pas renvoyé avant 8 s, puis il l'est
  const n0 = DB.driver_location_points.filter(x => x.profile_id === USER.id).length;
  await ctx.setGeolocation({ latitude: -4.2610, longitude: 15.2450, accuracy: 10 }); await p.waitForTimeout(2000);
  const n1 = DB.driver_location_points.filter(x => x.profile_id === USER.id).length;
  await p.waitForTimeout(8500);
  const n2 = DB.driver_location_points.filter(x => x.profile_id === USER.id).length;
  check('Économie : pas d’envoi plus d’une fois toutes les 8 s, puis envoi du déplacement', n1 === n0 && n2 === n0 + 1 && Math.abs(me.lat - -4.261) < 0.0005, `${n0} → ${n1} → ${n2}`);
  await p.click('#dvMapBtn'); await p.waitForTimeout(1800);
  check('Carte de la tournée : arrêts numérotés et ma position', !!(await p.$('#dvMapEl.leaflet-container')) && (await p.$$('#dvMapEl .mm-order b')).length >= 1 && !!(await p.$('#dvMapEl .mm-me')));
  await p.evaluate(() => document.querySelector('#dvMapEl .leaflet-marker-icon .mm-order').closest('.leaflet-marker-icon').dispatchEvent(new MouseEvent('click', { bubbles: true }))); await p.waitForTimeout(700);
  const nav1 = await p.getAttribute('#dvMapEl .leaflet-popup a[href*="google.com/maps/dir"]', 'href').catch(() => '');
  check('Point de livraison : itinéraire Google Maps (gratuit) depuis ma position', /api=1&origin=-4\.26/.test(nav1 || '') && /destination=-?\d/.test(nav1 || ''), nav1 || '');
  await p.screenshot({ path: OUT + '/livreur-carte.png' });
  // Arrêt puis « Je pars » : partage relancé automatiquement
  await p.click('#dvGpsBtn'); await p.waitForTimeout(800);
  check('Arrêter : le partage est coupé côté serveur', me.sharing === false && /Partager ma position/.test(await txt('#dvGps')));
  await p.click(`.dv-card[data-id="${oMine.id}"] [data-start]`); await p.waitForTimeout(2500);
  check('« Je pars » : statut En route et partage de position relancé automatiquement', oMine.status === 'out_for_delivery' && me.sharing === true && /Position partagée/.test(await txt('#dvGps')));
  // Dernière livraison terminée : proposition d'arrêter le partage (acceptée)
  DB.customer_orders.filter(o => o.driver_id === USER.id && o.status === 'out_for_delivery' && o !== oMine).forEach(o => { o.driver_id = null; });
  await p.click(`.dv-card[data-id="${oMine.id}"] [data-done]`); await p.waitForTimeout(500);
  await p.click('.modal [type=submit]'); await p.waitForTimeout(2500);
  check('Dernière livraison terminée : partage de position arrêté (après confirmation)', oMine.status === 'delivered' && me.sharing === false, `${oMine.status} / ${me.sharing}`);
  check('Application : aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  check('Application : aucune violation de la CSP', csp.length === 0, csp.join(' | '));
  await ctx.close();

  // ================= 3. Rôle livreur : pas d'accès à la carte de l'équipe
  PROFILE.role = 'driver';
  const dc = await b.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: 'block' }); await setup(dc, true);
  await dc.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const dp = await dc.newPage(); await dp.goto(base); await dp.waitForTimeout(2500);
  await dp.evaluate(() => window.MyraApp.navigate('live_map')); await dp.waitForTimeout(1500);
  const dtxt = await dp.textContent('#pageContent').catch(() => '');
  check('Livreur : « Carte en direct » refusée (positions de l’équipe réservées à la direction)', !(await dp.$('#lmMap.leaflet-container')) && /(réservée|pas ouverte|Réservée)/i.test(dtxt + await dp.textContent('#toastRoot').catch(() => '')), dtxt.replace(/\s+/g, ' ').slice(0, 160));
  await dc.close(); PROFILE.role = 'owner';

  // ================= 4. Client : suivi en direct (commande.html, téléphone)
  const v = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(v, 'visitor');
  const w = await v.newPage(); const werr = []; w.on('pageerror', e => werr.push(e.message));
  const wcsp = []; w.on('console', m => { if (/Content Security Policy|Refused to/i.test(m.text())) wcsp.push(m.text().slice(0, 160)); });
  const wrpc = []; w.on('request', r => { const m = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(r.url()); if (m) wrpc.push(m[1]); });
  const lc = customers.find(c => c.id === oLive.customer_id);
  const track = async (num, phone) => { await w.goto(base + 'commande.html?n=' + num); await w.waitForTimeout(700); await w.fill('[name=phone]', phone); await w.click('#trackForm [type=submit]'); await w.waitForTimeout(2500); };
  Object.assign(DB.driver_locations.find(d => d.profile_id === JUNIOR.id), { lat: -4.2500, lng: 15.2500, sharing: true, updated_at: nowIso() });
  await track(oLive.order_number, lc.phone);
  const eta = await w.textContent('#trkEta').catch(() => '');
  check('Client : carte en direct avec le livreur et son adresse', !!(await w.$('#trkMap.leaflet-container')) && !!(await w.$('#trkMap .mm-driver')) && !!(await w.$('#trkMap .mm-home')));
  check('Client : heure d’arrivée estimée, distance et fraîcheur de la position', /Arrivée estimée dans ≈ \d+ min/.test(eta) && /Junior/.test(eta) && /km/.test(eta) && /mise à jour/.test(eta), eta);
  check('Client : attribution OpenStreetMap visible', /OpenStreetMap/.test(await w.textContent('#trkMap .leaflet-control-attribution').catch(() => '')));
  await w.screenshot({ path: OUT + '/client-suivi-en-direct.png', fullPage: true });
  const calls0 = REQLOG.filter(x => x === 'RPC get_public_tracking').length;
  Object.assign(DB.driver_locations.find(d => d.profile_id === JUNIOR.id), { lat: -4.2695, lng: 15.2795, updated_at: nowIso() });
  await w.waitForTimeout(11000);
  const eta2 = await w.textContent('#trkEta').catch(() => '');
  check('Client : position actualisée toute seule (toutes les 10 s) → « tout près de chez vous »', REQLOG.filter(x => x === 'RPC get_public_tracking').length > calls0 && /tout près de chez vous/.test(eta2), eta2);
  check('Client : seules les fonctions publiques sont appelées (jamais la carte de l’équipe ni les traces ; compteur de visites anonyme autorisé)', wrpc.length > 0 && wrpc.every(n => ['get_public_catalog', 'get_public_order', 'get_public_order_payment', 'get_public_tracking', 'set_order_location', 'track_site_event'].includes(n)), [...new Set(wrpc)].join(', '));
  oLive.status = 'delivered'; oLive.delivered_at = nowIso();
  await w.waitForTimeout(11000);
  check('Client : livraison terminée → la page se met à jour et la carte disparaît', /Commande livrée/.test(await w.textContent('#result').catch(() => '')) && !(await w.$('#trkMap')));
  // Retrait sur place : carte de la boutique
  const oPick = DB.customer_orders[6]; Object.assign(oPick, { status: 'ready', fulfillment: 'pickup' }); const pc = customers.find(c => c.id === oPick.customer_id);
  await track(oPick.order_number, pc.phone);
  check('Retrait : carte de la boutique et itinéraire', !!(await w.$('#trkBox:not([hidden]) #trkMap .mm-shop')) && /google\.com\/maps\/dir/.test(await w.getAttribute('#trkLinks a', 'href').catch(() => '') || ''));
  // Repli : fonction V56 absente (migration pas encore exécutée) → affichage V48 conservé
  Object.assign(oLive, { status: 'out_for_delivery', delivered_at: null });
  await w.route(/rest\/v1\/rpc\/get_public_tracking/, r => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.get_public_tracking(p_number, p_phone) in the schema cache' }) }));
  await w.evaluate(() => location.reload()); await w.waitForTimeout(300);
  await track(oLive.order_number, lc.phone);
  check('Sans la migration V56 : le suivi V48 (livreur, distance) reste affiché', /Junior/.test(await w.textContent('#trkEta').catch(() => '')) && /km|m\b/.test(await w.textContent('#trkEta').catch(() => '')));
  await w.unroute(/rest\/v1\/rpc\/get_public_tracking/);
  await w.setViewportSize({ width: 320, height: 700 }); await w.waitForTimeout(600);
  const over = await w.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('Téléphone 320 px : suivi avec carte sans débordement', over <= 0, String(over));
  await w.screenshot({ path: OUT + '/client-320.png', fullPage: true });
  check('Pages publiques : aucune erreur JavaScript', werr.length === 0, werr.join(' | '));
  check('Pages publiques : aucune violation de la CSP', wcsp.length === 0, wcsp.join(' | '));
  check('Aucune tuile demandée en dehors de tile.openstreetmap.org', TILELOG.every(u => u.startsWith('https://tile.openstreetmap.org/')));
  await v.close();

  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`); process.exit(ko ? 1 : 0);
});
