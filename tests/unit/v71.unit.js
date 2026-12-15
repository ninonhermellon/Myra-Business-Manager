// Essai unitaire de l'écran Zones de livraison (V71) dans jsdom, avec une base simulée qui reproduit
// les règles de la vraie table (nom unique, prix positif, quartier dans une seule zone active, dédoublonnage).
const fs = require('fs'); const { JSDOM } = require('jsdom'); const crypto = require('crypto');
const REPO = process.argv[2];
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM(`<!doctype html><body><main id="page"></main><div id="modalRoot"></div></body>`, { runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window;
const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’\-_.]/g, ' ').replace(/\s+/g, ' ').trim();
const DB = { delivery_zones: [
  { id: 'za', name: 'Zone A', fee: 1000, delay: 'Le jour même', color: 'green', is_active: true, sort_order: 1, neighborhoods: ['Bacongo', 'Moungali', 'Poto-Poto'] },
  { id: 'zb', name: 'Zone B', fee: 1500, delay: 'Le jour même', color: 'orange', is_active: true, sort_order: 2, neighborhoods: ['Talangaï', 'Mpila'] },
  { id: 'zc', name: 'Zone C', fee: 2000, delay: 'Le jour même', color: 'red', is_active: true, sort_order: 3, neighborhoods: ['Madibou'] }],
  shop_settings: [{ id: true, free_delivery_from: null, pickup_enabled: true, pickup_address: null }], customer_orders: [{ id: 'o1', delivery_zone: 'Bacongo, Zone A', delivery_fee: 1000 }] };
function rules(row) {
  row.neighborhoods = [...new Map((row.neighborhoods || []).map(x => x.trim()).filter(Boolean).map(x => [norm(x), x])).values()];
  if (row.fee < 0) return { message: 'new row violates check constraint "delivery_zones_fee_check"' };
  if (DB.delivery_zones.some(z => z.id !== row.id && z.name === row.name)) return { message: 'duplicate key value violates unique constraint "delivery_zones_name_key"' };
  if (row.is_active) for (const n of row.neighborhoods) if (DB.delivery_zones.some(z => z.id !== row.id && z.is_active && z.neighborhoods.some(m => norm(m) === norm(n)))) return { message: `Le quartier « ${n} » appartient déjà à une autre zone.` };
  return null;
}
const writes = [];
function from(table) {
  const st = { filters: [], op: 'select', body: null };
  const run = () => {
    const rows = DB[table]; const match = r => st.filters.every(([k, v]) => String(r[k]) === String(v));
    if (st.op === 'insert') { const r = { id: crypto.randomUUID(), is_active: true, sort_order: 0, neighborhoods: [], ...st.body }; const e = rules(r); if (e) return { error: e }; rows.push(r); writes.push(['insert', r.name]); return { data: [{ id: r.id }], error: null }; }
    if (st.op === 'update') { for (const r of rows.filter(match)) { const c = { ...r, ...st.body }; if (table === 'delivery_zones') { const e = rules(c); if (e) return { error: e }; } Object.assign(r, c); writes.push(['update', r.name, Object.keys(st.body).join(',')]); } return { data: [], error: null }; }
    if (st.op === 'delete') { DB[table] = rows.filter(r => !match(r)); writes.push(['delete', table]); return { data: [], error: null }; }
    const out = rows.filter(match).map(r => JSON.parse(JSON.stringify(r))).sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return { data: st.single ? out[0] || null : out, error: null };
  };
  const b = { select() { return b; }, eq(k, v) { st.filters.push([k, v]); return b; }, order() { return b; }, limit() { return b; }, maybeSingle() { st.single = true; return b; },
    insert(x) { st.op = 'insert'; st.body = x; return b; }, update(x) { st.op = 'update'; st.body = x; return b; }, delete() { st.op = 'delete'; return b; }, then(res, rej) { return Promise.resolve(run()).then(res, rej); } };
  return b;
}
const toasts = []; let answer = true; const asked = [];
w.MyraApp = { sb: { from }, toast: (m, bad) => toasts.push([m, !!bad]), state: { page: 'delivery_zones', profile: { role: 'owner' } }, readOffline: () => null, writeOffline: () => {} };
w.MyraUI = { confirm: async (m) => { asked.push(m); return answer; } };
for (const f of ['js/ext/core.js', 'js/ext/livraisons.js']) w.eval(fs.readFileSync(REPO + '/' + f, 'utf8'));
const X = w.MyraX; const page = X.EXT.pages.delivery_zones;
const $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const cardOf = name => $$('.dzc').find(c => c.querySelector('.dzc-title span').textContent === name);
const submit = async el => { el.dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await tick(80); };
const zone = n => DB.delivery_zones.find(z => z.name === n);
(async () => {
  const host = $('#page'); await page.render(host, w.MyraApp); await tick(80);
  check('3 cartes affichées dans l’ordre', $$('.dzc').map(c => c.querySelector('.dzc-title span').textContent).join('|') === 'Zone A|Zone B|Zone C');
  const ca = cardOf('Zone A');
  check('Titre = zone puis prix', /1\s000\sFCFA/.test(ca.querySelector('.dzc-price').textContent.replace(/[  ]/g, ' ')), ca.querySelector('.dzc-price').textContent);
  check('Barre de prix : A 50 %, C 100 %', ca.querySelector('.dzc-bar span').style.width === '50%' && cardOf('Zone C').querySelector('.dzc-bar span').style.width === '100%');
  check('Sous la barre : nombre de quartiers', ca.querySelector('.dzc-meta').textContent === '3 quartiers desservis');
  check('Couleurs par zone', ca.classList.contains('dzc-green') && cardOf('Zone B').classList.contains('dzc-orange') && cardOf('Zone C').classList.contains('dzc-red'));
  check('Quartiers masqués au départ', cardOf('Zone A').querySelector('.dzc-areas').hidden);
  cardOf('Zone A').querySelector('[data-areas]').click(); await tick(80);
  check('Voir les quartiers', !cardOf('Zone A').querySelector('.dzc-areas').hidden && cardOf('Zone A').querySelectorAll('.dzc-areas li').length === 3 && cardOf('Zone A').querySelector('[data-areas]').textContent === 'Masquer les quartiers');

  // Prix
  cardOf('Zone A').querySelector('[data-fee]').click(); await tick();
  $('#modalRoot input[name=fee]').value = '1200'; await submit($('#modalRoot form'));
  check('Modifier le prix', zone('Zone A').fee === 1200 && !$('#modalRoot .modal'));
  check('Barre recalculée (1 200 sur 2 000 = 60 %)', cardOf('Zone A').querySelector('.dzc-bar span').style.width === '60%');

  // Ajouter un quartier
  let f = cardOf('Zone A').querySelector('[data-area-add]'); f.elements.a.value = '  Plateau  '; await submit(f);
  check('Ajouter un quartier', zone('Zone A').neighborhoods.includes('Plateau') && cardOf('Zone A').querySelectorAll('.dzc-areas li').length === 4);
  f = cardOf('Zone A').querySelector('[data-area-add]'); f.elements.a.value = 'talangai'; const n0 = writes.length; await submit(f);
  check('Refus : quartier déjà dans une autre zone', writes.length === n0 && /Zone B/.test(toasts.at(-1)[0]) && toasts.at(-1)[1]);
  f = cardOf('Zone A').querySelector('[data-area-add]'); f.elements.a.value = 'bacongo'; await submit(f);
  check('Refus : quartier déjà dans la zone', /déjà dans la Zone A/.test(toasts.at(-1)[0]));

  // Renommer un quartier
  cardOf('Zone A').querySelector('[data-area-ed="Moungali"]').click(); await tick();
  $('#modalRoot input[name=name]').value = 'Moungali 3'; await submit($('#modalRoot form'));
  check('Renommer un quartier', zone('Zone A').neighborhoods.includes('Moungali 3') && !zone('Zone A').neighborhoods.includes('Moungali'));

  // Changer de zone
  cardOf('Zone A').querySelector('[data-area-ed="Poto-Poto"]').click(); await tick();
  $('#modalRoot select[name=zone]').value = 'zc'; await submit($('#modalRoot form'));
  check('Déplacer un quartier vers une autre zone', !zone('Zone A').neighborhoods.includes('Poto-Poto') && zone('Zone C').neighborhoods.includes('Poto-Poto'));
  check('La zone d’arrivée s’ouvre', !cardOf('Zone C').querySelector('.dzc-areas').hidden);

  // Retirer un quartier : annuler puis confirmer
  answer = false; cardOf('Zone A').querySelector('[data-area-del="Plateau"]').click(); await tick(80);
  check('Retirer un quartier : confirmation demandée, rien sans accord', zone('Zone A').neighborhoods.includes('Plateau') && /Retirer Plateau/.test(asked.at(-1)));
  answer = true; cardOf('Zone A').querySelector('[data-area-del="Plateau"]').click(); await tick(80);
  check('Retirer un quartier après accord', !zone('Zone A').neighborhoods.includes('Plateau'));

  // Créer une zone
  $('#dzAdd').click(); await tick();
  let m = $('#modalRoot form'); m.elements.name.value = 'Zone D'; m.elements.fee.value = '3000'; m.elements.areas.value = 'Djiri, Kintélé\nDjiri'; await submit(m);
  check('Créer une zone avec quartiers (doublon retiré)', zone('Zone D') && zone('Zone D').fee === 3000 && zone('Zone D').neighborhoods.length === 2 && zone('Zone D').sort_order === 4);
  check('Nouvelle zone affichée et ouverte', cardOf('Zone D') && !cardOf('Zone D').querySelector('.dzc-areas').hidden);
  $('#dzAdd').click(); await tick();
  m = $('#modalRoot form'); m.elements.name.value = 'Zone B'; m.elements.fee.value = '100'; await submit(m);
  check('Refus : nom de zone déjà pris', toasts.at(-1)[0] === 'Une zone porte déjà ce nom.' && $('#modalRoot .modal'));
  $('#modalRoot [data-close]').click();

  // Modifier une zone
  cardOf('Zone D').querySelector('[data-ed]').click(); await tick();
  m = $('#modalRoot form'); check('Formulaire Modifier sans champ quartiers', !m.elements.areas);
  m.elements.name.value = 'Zone Nord'; m.elements.delay.value = 'Sous 24 h'; await submit(m);
  check('Modifier nom et délai', zone('Zone Nord')?.delay === 'Sous 24 h' && /sous 24 h/.test(cardOf('Zone Nord').querySelector('.dzc-sub').textContent));

  // Désactiver / activer
  answer = false; cardOf('Zone Nord').querySelector('[data-on]').click(); await tick(80);
  check('Désactiver : confirmation, rien sans accord', zone('Zone Nord').is_active === true);
  answer = true; cardOf('Zone Nord').querySelector('[data-on]').click(); await tick(80);
  check('Désactiver après accord', zone('Zone Nord').is_active === false && cardOf('Zone Nord').classList.contains('is-off') && cardOf('Zone Nord').querySelector('[data-on]').textContent === 'Activer');
  check('Zone désactivée retirée du calcul des frais', !w.MyraDelivery.quote('Djiri') && w.MyraDelivery.quote('Bacongo')?.fee === 1200);
  cardOf('Zone Nord').querySelector('[data-on]').click(); await tick(80);
  check('Réactiver (sans confirmation)', zone('Zone Nord').is_active === true && w.MyraDelivery.quote('Kintélé')?.fee === 3000);

  // Supprimer une zone
  answer = false; cardOf('Zone Nord').querySelector('[data-del]').click(); await tick(80);
  check('Supprimer : confirmation, rien sans accord', !!zone('Zone Nord') && /commandes déjà passées gardent/.test(asked.at(-1)));
  answer = true; cardOf('Zone Nord').querySelector('[data-del]').click(); await tick(80);
  check('Supprimer après accord', !zone('Zone Nord') && !cardOf('Zone Nord') && $$('.dzc').length === 3);
  check('Commandes passées intactes', DB.customer_orders[0].delivery_zone === 'Bacongo, Zone A' && DB.customer_orders[0].delivery_fee === 1000);

  // Testeur de quartier toujours là
  const q = $('#dzQ'); q.value = 'Rue 5, Talangaï'; q.dispatchEvent(new w.Event('input')); 
  check('Tester un quartier', /Zone B/.test($('#dzR').textContent));

  // Textes visibles : ni « & » ni tiret isolé
  const txt = w.document.body.textContent; check('Textes sans « & »', !txt.includes('&'));
  const allStrings = fs.readFileSync(REPO + '/js/ext/livraisons.js', 'utf8').split('/* V71')[1].split('/* ---------- Fiche commande')[0];
  check('Aucun tiret « - » ou « – » dans les textes V71', !/['`>][^'`<]*\s[-–—]\s[^'`<]*['`<]/.test(allStrings));

  // Lecture seule
  w.MyraApp.state.profile.role = 'sales'; await page.render(host, w.MyraApp); await tick(80);
  check('Lecture seule : ni croix, ni prix modifiable, ni ajout', !$('.dzc [data-del]') && !$('[data-fee]') && !$('#dzAdd') && !!$('.dzc [data-areas]'));

  for (const r of results) console.log(r.join(' | '));
  const bad = results.filter(r => r[0] !== 'OK ').length; console.log(`${results.length - bad}/${results.length}`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
