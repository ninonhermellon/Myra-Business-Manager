// Essais V74 dans jsdom : codes barres EAN 13, choix du client de la vente, caisse (douchette, quantités,
// monnaie, encaissement) et page Étiquettes. Base simulée. Lancer : NODE_PATH=<dossier avec jsdom> node tests/unit/v74.unit.js <dépôt>
const fs = require('fs'); const { JSDOM } = require('jsdom'); const crypto = require('crypto');
const REPO = process.argv[2] || '.';
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM(`<!doctype html><body><main id="page"></main><div id="modalRoot"></div></body>`, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
const w = dom.window; w.crypto.randomUUID = () => crypto.randomUUID(); w.matchMedia = () => ({ matches: false });
w.navigator.vibrate = () => true;
const DB = {
  products: [
    { id: 'p500', name: 'Marinade Universelle 500g', unit: 'Pot', sale_price: 1500, stock_quantity: 30, barcode: '2000000000015', alt_barcodes: ['MYR-MU-500-001'], sku: 'MU500', is_active: true, category_id: 'c1' },
    { id: 'p1k', name: 'Marinade Universelle 1Kg', unit: 'Pot', sale_price: 3000, stock_quantity: 12, barcode: '2000000000022', alt_barcodes: [], sku: 'MU1000', is_active: true, category_id: 'c1' }],
  product_categories: [{ id: 'c1', name: 'Marinades' }],
  customers: [{ id: 'k1', full_name: 'Awa Test', phone: '+242 06 900 70 22', address: 'Moungali' }, { id: 'k2', full_name: 'Jean Essai', phone: '05 555 12 34', address: null }],
  product_lots: [{ id: 'l1', lot_number: '151226', product_id: 'p500', expiry_date: '2027-03-15', production_date: '2026-12-15' }]
};
const rpcs = [];
function from(table) {
  const st = { op: 'select', f: [] };
  const run = () => { if (st.op === 'insert') { DB[table].push(st.body); return { data: null, error: null }; } if (st.op === 'update') { DB[table].filter(r => st.f.every(([k, v]) => r[k] === v)).forEach(r => Object.assign(r, st.body)); return { data: null, error: null }; } return { data: JSON.parse(JSON.stringify(DB[table] || [])), error: null }; };
  const b = { select() { return b; }, eq(k, v) { st.f.push([k, v]); return b; }, gt() { return b; }, order() { return b; }, limit() { return b; }, range() { return b; }, maybeSingle() { return b; }, insert(x) { st.op = 'insert'; st.body = x; return b; }, update(x) { st.op = 'update'; st.body = x; return b; }, then(a, c) { return Promise.resolve(run()).then(a, c); } };
  return b;
}
const key = s => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length > 9) d = d.slice(3); return d.slice(-9); };
async function rpc(name, args) {
  rpcs.push([name, args]);
  if (name === 'save_sale_customer') {
    const same = args.p_phone && DB.customers.find(c => key(c.phone) === key(args.p_phone));
    if (same) return { data: { ...same, existing: true }, error: null };
    const c = { id: args.p_id, full_name: args.p_name, phone: args.p_phone, address: args.p_address, email: args.p_email }; DB.customers.push(c); return { data: { ...c, existing: false }, error: null };
  }
  if (name === 'pos_checkout') { const tot = args.p_items.reduce((n, i) => n + DB.products.find(p => p.id === i.product_id).sale_price * i.quantity, 0) - args.p_discount; return { data: { id: args.p_client_id, sale_number: 'VTE 1', total: tot, paid: Math.min(tot, args.p_received ?? tot), change: Math.max(0, (args.p_received || 0) - tot), remaining: 0, receipt_token: 't' }, error: null }; }
  return { data: null, error: { code: 'PGRST202', message: 'unknown' } };
}
const toasts = []; let printed = null;
const off = {};
w.MyraApp = { sb: { from, rpc }, toast: (m, bad) => toasts.push([m, !!bad]), state: { page: 'pos', profile: { role: 'owner' } }, readOffline: k => off[k] || null, writeOffline: (k, v) => { off[k] = v; }, isNetworkError: () => false, getCompanyDocumentInfo: async () => ({ name: 'Les saveurs de Myra' }), navigate: () => {}, fetchAll: async f => f(), queueOfflineSale: async () => {}, offlineSaleData: async () => ({ customers: [] }) };
for (const f of ['js/ext/core.js', 'js/ext/codebarre.js', 'js/ext/client-vente.js', 'js/ext/tracabilite.js', 'js/ext/caisse-rapide.js']) w.eval(fs.readFileSync(REPO + '/' + f, 'utf8'));
const X = w.MyraX; const B = w.MyraBarcode; const CP = w.MyraCustomerPicker;
X.printHtml = (t, inner, css) => { printed = { t, inner, css }; };
w.MyraApp.customerPickerHtml = k => CP.html(k);
w.MyraApp.bindCustomerPicker = (root, list, o) => CP.bind(root, list, { ...o, deps: { sb: w.MyraApp.sb, isNetworkError: () => false, readOffline: w.MyraApp.readOffline, writeOffline: w.MyraApp.writeOffline } });
const tick = () => new Promise(r => setTimeout(r, 0));
const type = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const visibleText = root => root.textContent;

(async () => {
  // ---------- 1. Codes barres ----------
  check('EAN 13 valide', B.isEan13('2000000000015') && !B.isEan13('2000000000016'));
  check('Code par code barre', B.findByCode(DB.products, '2000000000022')?.id === 'p1k');
  check('Ancien code toujours reconnu', B.findByCode(DB.products, 'MYR-MU-500-001')?.id === 'p500');
  check('Référence reconnue', B.findByCode(DB.products, 'mu500')?.id === 'p500');
  check('QR Myra reconnu', B.findByCode([{ id: '038c1927-210a-43df-b7bc-74f791975920' }], 'MYRA:PRODUIT:038c1927-210a-43df-b7bc-74f791975920')?.id);
  check('Code inconnu', B.findByCode(DB.products, '5901234123457') === null);
  check('ESC/POS EAN 13', B.escpos('2000000000015').slice(-14, -12).join(',') === '67,12');

  // ---------- 2. Choix du client ----------
  const host = w.document.getElementById('page');
  host.innerHTML = `<form class="form-grid">${CP.html('t')}</form>`;
  const pk = CP.bind(host, DB.customers.map(c => ({ ...c })), { source: 'Nouvelle vente', deps: { sb: w.MyraApp.sb, isNetworkError: () => false } });
  check('Liste des clients affichée', host.querySelectorAll('.cpk-list li[data-i]').length === 2);
  check('Sans choix : client de passage', pk.resolve().kind === 'none' && /client de passage/.test(host.querySelector('.cpk-hint').textContent));
  type(host.querySelector('.cpk-q'), '0690');
  check('Recherche par téléphone', host.querySelectorAll('.cpk-list li[data-i]').length === 1 && /Awa/.test(host.querySelector('.cpk-list').textContent));
  host.querySelector('.cpk-list li[data-i]').click();
  check('Client choisi', pk.resolve().kind === 'existing' && host.querySelector('input[name="customer_id"]').value === 'k1' && !host.querySelector('.cpk-chosen').hidden);
  let r = await pk.ensure(); check('Client existant : pas d’appel', r.id === 'k1' && !rpcs.length);
  pk.reset(); host.querySelector('[data-mode="new"]').click();
  type(host.querySelector('.cpk-name'), 'Awa T'); type(host.querySelector('.cpk-tel'), '069007022');
  check('Téléphone connu : fiche existante proposée', pk.resolve().byPhone && !host.querySelector('.cpk-dup').hidden);
  r = await pk.ensure(); check('Téléphone connu : pas de doublon', r.id === 'k1' && !rpcs.length && DB.customers.length === 2);
  pk.reset(); host.querySelector('[data-mode="new"]').click();
  type(host.querySelector('.cpk-name'), 'Jean Essai');
  check('Même nom sans téléphone : bloqué', pk.resolve().kind === 'ambiguous');
  let err = null; try { await pk.ensure(); } catch (e) { err = e; } check('Même nom : message clair', err && /déjà/.test(err.message));
  type(host.querySelector('.cpk-name'), 'Grace Nouvelle'); type(host.querySelector('.cpk-tel'), '06 444 33 22'); type(host.querySelector('.cpk-addr'), 'Bacongo'); type(host.querySelector('.cpk-mail'), 'grace@exemple.cg');
  check('Nouveau client prêt', pk.resolve().kind === 'new');
  r = await pk.ensure();
  const call = rpcs.find(x => x[0] === 'save_sale_customer');
  check('Nouveau client enregistré en base', r.created && call && call[1].p_address === 'Bacongo' && call[1].p_email === 'grace@exemple.cg' && DB.customers.some(c => c.full_name === 'Grace Nouvelle'));
  check('Nouveau client sélectionné ensuite', host.querySelector('input[name="customer_id"]').value === r.id);
  pk.reset(); host.querySelector('[data-mode="new"]').click(); type(host.querySelector('.cpk-name'), 'Ab Cd'); type(host.querySelector('.cpk-mail'), 'pas un mail');
  check('Adresse électronique vérifiée', pk.resolve().kind === 'incomplete');

  // ---------- 3. Caisse ----------
  rpcs.length = 0; host.innerHTML = '';
  await X.EXT.pages.pos.render(host, w.MyraApp); await tick();
  check('Caisse affichée', host.querySelectorAll('.pos-p').length === 2 && !!host.querySelector('.cpk'));
  const scan = code => { for (const ch of code + '\n') w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: ch === '\n' ? 'Enter' : ch, bubbles: true })); };
  scan('2000000000015');scan('2000000000015'); scan('2000000000022');
  check('Douchette : produits ajoutés', host.querySelectorAll('.pos-line').length === 2 && /3 articles/.test(host.querySelector('#posCount').textContent));
  check('Total calculé', /6\s000 FCFA/.test(host.querySelector('#posTotal').textContent.replace(/ | /g, ' ')));
  scan('MYR-MU-500-001'); check('Ancien code ajouté', /4 articles/.test(host.querySelector('#posCount').textContent));
  scan('5901234123457'); await tick(); check('Code inconnu : association proposée', /Code inconnu/.test(w.document.getElementById('modalRoot').textContent)); w.document.getElementById('modalRoot').innerHTML = '';
  const q = host.querySelector('.pos-line[data-id="p500"] .pos-step input'); q.value = '5'; q.dispatchEvent(new w.Event('change'));
  check('Quantité saisie', /6 articles/.test(host.querySelector('#posCount').textContent));
  host.querySelector('.pos-line[data-id="p1k"] [data-del]').click();
  check('Ligne supprimée', host.querySelectorAll('.pos-line').length === 1);
  const quick = [...host.querySelectorAll('[data-recv]')].map(b => b.textContent);
  check('Montants rapides', quick[0] === 'Montant exact' && quick.length >= 2, quick.join(' | '));
  host.querySelectorAll('[data-recv]')[1].click();
  check('Monnaie à rendre', /Monnaie à rendre/.test(host.querySelector('#posChange').textContent));
  host.querySelector('.cpk-list li[data-i]').click();
  check('Bouton Encaisser avec montant', /Encaisser 7\s500 FCFA/.test(host.querySelector('#posGo').textContent.replace(/ | /g, ' ')));
  host.querySelector('#posGo').click(); for (let i = 0; i < 5; i++) await tick();
  const co = rpcs.find(x => x[0] === 'pos_checkout');
  check('Encaissement avec le client', co && co[1].p_customer && co[1].p_items[0].quantity === 5 && co[1].p_method === 'cash', JSON.stringify(co && co[1]));
  check('Fenêtre de vente enregistrée', /Vente enregistrée/.test(w.document.getElementById('modalRoot').textContent));
  w.document.getElementById('modalRoot').innerHTML = '';
  check('Vente vidée', host.querySelectorAll('.pos-line').length === 0 && host.querySelector('input[name="customer_id"]').value === '');

  // ---------- 4. Étiquettes ----------
  host.innerHTML = ''; await X.EXT.pages.labels.render(host, w.MyraApp); await tick();
  check('Étiquettes : produits listés', host.querySelectorAll('.lbx-row').length === 2 && host.querySelectorAll('.lbx-svg svg').length === 2);
  check('Étiquettes : planche proposée', /24 étiquettes/.test(host.querySelector('#lbxSum').textContent));
  const qty = host.querySelector('.lbx-row[data-id="p1k"] [data-qty]'); type(qty, '30');
  check('Étiquettes : 2 planches', /54 étiquettes, 3 planches A4/.test(host.querySelector('#lbxSum').textContent), host.querySelector('#lbxSum').textContent);
  host.querySelector('.lbx-row[data-id="p500"] [data-lot]').value = 'l1'; host.querySelector('.lbx-row[data-id="p500"] [data-lot]').dispatchEvent(new w.Event('change'));
  host.querySelector('#lbxPrint').click();
  check('Impression A4 24', printed && (printed.inner.match(/class="lb"/g) || []).length === 54 && /Lot 151226/.test(printed.inner) && /size:A4/.test(printed.css));
  host.querySelector('[data-fmt="a4_65"]').click(); host.querySelector('#lbxStart').value = '10'; host.querySelector('#lbxStart').dispatchEvent(new w.Event('input'));
  host.querySelector('#lbxPrint').click();
  check('Planche 65 avec départ au n° 10', (printed.inner.match(/<div class="lb"><\/div>/g) || []).length === 9 && /38\.1mm/.test(printed.css));
  host.querySelector('[data-fmt="roll"]').click(); host.querySelector('#lbxPrint').click();
  check('Rouleau 50 × 30', /size:50mm 30mm/.test(printed.css) && !/sheet/.test(printed.inner));

  // ---------- 5. Règles d'écriture des textes visibles ----------
  check('Messages sans « & » ni tiret', !toasts.some(([m]) => / & |\s[-–—]\s/.test(m)), toasts.map(t => t[0]).join(' / '));
  const shown = host.textContent + visibleText(w.document.body);
  check('Page sans tiret visible', !/\s[-–—]\s|&amp;| & /.test(shown));

  const fails = results.filter(r => r[0] !== 'OK ');
  results.forEach(r => console.log(r.join('  ')));
  console.log(`${results.length - fails.length}/${results.length} essais réussis`);
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
