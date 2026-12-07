// V53 : saisir librement le nom du client (commande reçue par WhatsApp…) dans « Nouvelle commande », « Nouvelle vente »
// et la caisse rapide. Un nom nouveau crée la fiche client dans la base (en ligne comme hors connexion) ;
// un nom ou un téléphone déjà connu réutilise la fiche existante (pas de doublon).
const fs = require('fs'); const path = require('path'); const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,customers};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, customers } = mod.exports; const OUT = path.join(__dirname, 'output', 'v53'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Serveur simulé : caisse rapide et envoi différé (comme en base), avec l'ordre des appels
const SRV = { calls: [], pos: [] };
async function routes(ctx) {
  await ctx.route(/supabase\.co/, async route => {
    const req = route.request(), u = new URL(req.url());
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u.pathname)?.[1];
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST' && u.pathname.endsWith('/rest/v1/customers')) SRV.calls.push(['customer', JSON.parse(req.postData() || '{}').id]);
    if (req.method() === 'POST' && u.pathname.endsWith('/rest/v1/customer_orders')) SRV.calls.push(['order', JSON.parse(req.postData() || '{}').id]);
    if (rpc === 'myra_sync_offline_sale') {
      const a = JSON.parse(req.postData() || '{}'); SRV.calls.push(['sale', a.p_sale.id, a.p_sale.customer_id]);
      const total = a.p_items.reduce((n, i) => n + i.quantity * i.unit_price, 0);
      return json({ sale_id: a.p_sale.id, sale_number: a.p_sale.sale_number, status: 'paid', total, amount_paid: total, remaining: 0, created: true, confirm_error: null, payment_error: null, payment_dated: true, receipt_token: null });
    }
    if (rpc === 'pos_checkout') {
      const a = JSON.parse(req.postData() || '{}'); SRV.pos.push(a);
      if (a.p_method === 'credit' && !a.p_customer) return json({ code: 'P0001', message: 'Choisissez le client pour une vente à crédit.' }, 400);
      const total = a.p_items.reduce((n, i) => n + i.quantity * Number(products.find(p => p.id === i.product_id)?.sale_price || 0), 0) - Number(a.p_discount || 0);
      const paid = a.p_method === 'credit' ? 0 : total;
      return json({ id: a.p_client_id, sale_number: 'VTE-POS-0053', subtotal: total, discount: 0, total, paid, change: 0, remaining: total - paid, receipt_token: null });
    }
    return route.fallback();
  });
}
const toasts = p => p.evaluate(() => window.__toasts || []);
const watchToasts = ctx => ctx.addInitScript(() => { window.__toasts = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && /toast/.test(n.className || '')) window.__toasts.push(n.textContent); }))).observe(document, { childList: true, subtree: true }); });
async function waitFor(p, fn, arg, ms = 15000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn, arg).catch(() => false)) return Date.now() - t0; await p.waitForTimeout(250); } return -1; }
const field = (p, form) => p.evaluate(f => { const r = document.querySelector(f); const h = r.querySelector('.cp-hint'); return { id: r.querySelector('input[name="customer_id"]').value, hint: h.textContent.trim(), cls: h.className, phone: getComputedStyle(r.querySelector('.cp-phone')).display !== 'none', options: [...r.querySelectorAll('datalist option')].map(o => o.value) }; }, form);
const byName = n => DB.customers.filter(c => c.full_name === n);

async function openOrder(p) {
  await p.evaluate(() => window.MyraApp.openOrderWorkflow()); await p.waitForSelector('#orderForm', { timeout: 8000 });
  const opt = await p.locator('#orderLines .oprod option').nth(1).getAttribute('value');
  await p.selectOption('#orderLines .oprod', opt); return opt;
}
async function openSale(p) {
  await p.evaluate(() => window.MyraApp.openSaleWorkflow()); await p.waitForSelector('#saleWorkflowForm', { timeout: 8000 });
  await p.selectOption('#saleWorkflowForm select[name=fulfillment]', 'onsite');
  const opt = await p.locator('#saleItemRows .item-product option').nth(1).getAttribute('value');
  await p.selectOption('#saleItemRows .item-product', opt); return opt;
}
const submit = (p, form) => p.evaluate(f => document.querySelector(f).requestSubmit(), form);
const tap = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);
// Téléphone du nouveau client : on attend que le champ apparaisse et on le touche avant d'écrire (comme au doigt)
async function typeTel(p, root, tel) { const sel = root + ' .cp-tel'; await p.waitForSelector(sel, { state: 'visible', timeout: 5000 }); await p.click(sel); await p.fill(sel, tel); await p.waitForTimeout(150); }

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await setup(ctx, true); await routes(ctx); await watchToasts(ctx);
  await ctx.addInitScript(() => { try { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); } catch (_) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(1500);
  await waitFor(p, () => (window.MyraApp?.readOffline('sale:products') || []).length > 0 && !!window.MyraApp.readOffline('sale:account'), null, 12000);

  // ---------- 1. Nouvelle commande : le champ Client accepte un nom tapé ----------
  await openOrder(p);
  let f = await field(p, '#orderForm');
  check('Commande : champ « Client » à saisir, avec la liste des clients en suggestion (nom · téléphone)', f.options.length === customers.length && f.options.includes(customers[0].full_name + ' · ' + customers[0].phone) && /tapez le nom/.test(await p.getAttribute('#orderForm .cp-name', 'placeholder')) && f.id === '', `${f.options.length} suggestions`);
  check('Commande : vide = « Client comptant » (comme avant)', f.id === '' && f.hint === '' && !f.phone);
  const c4 = customers[4];
  await p.fill('#orderForm .cp-name', c4.full_name); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Client existant tapé : reconnu, sa fiche est utilisée et son adresse reprise', f.id === c4.id && /Client enregistré/.test(f.hint) && !f.phone && await p.inputValue('#orderForm [name=delivery_address]') === c4.address, f.hint);
  await p.fill('#orderForm [name=delivery_address]', '');
  await p.fill('#orderForm .cp-name', 'Maman Clarisse'); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Nom nouveau : « Nouveau client : il sera ajouté à vos clients », téléphone proposé', f.id === '' && /Nouveau client/.test(f.hint) && /new/.test(f.cls) && f.phone, f.hint);
  await typeTel(p, '#orderForm', '06 777 88 99'); await p.fill('#orderForm [name=delivery_address]', 'Rue Mbochi, Poto-Poto');
  await p.screenshot({ path: path.join(OUT, 'commande-nouveau-client.png') });
  const nCust0 = DB.customers.length, nOrd0 = DB.customer_orders.length;
  await submit(p, '#orderForm'); await p.waitForTimeout(1200);
  const mc = byName('Maman Clarisse')[0]; const o1 = DB.customer_orders[DB.customer_orders.length - 1];
  check('Commande enregistrée et nouveau client ajouté à la base (nom, téléphone, adresse de livraison)', DB.customers.length === nCust0 + 1 && !!mc && mc.phone === '06 777 88 99' && mc.address === 'Rue Mbochi, Poto-Poto' && UUID.test(mc.id), JSON.stringify(mc));
  check('La fiche indique d’où vient le client', /Nouvelle commande/.test(mc?.notes || ''), mc?.notes);
  check('La commande est rattachée au nouveau client', DB.customer_orders.length === nOrd0 + 1 && o1.customer_id === mc?.id);
  check('La fiche client est créée AVANT la commande', SRV.calls.findIndex(c => c[0] === 'customer' && c[1] === mc?.id) > -1 && SRV.calls.findIndex(c => c[0] === 'customer' && c[1] === mc?.id) < SRV.calls.findIndex(c => c[0] === 'order' && c[1] === o1.id), JSON.stringify(SRV.calls));
  check('Message : « Fiche client créée : Maman Clarisse »', (await toasts(p)).some(t => /Fiche client créée : Maman Clarisse/.test(t)));

  // ---------- 2. Pas de doublon : même nom (casse, espaces), ou même téléphone ----------
  await openOrder(p);
  f = await field(p, '#orderForm');
  check('Le nouveau client apparaît tout de suite dans les suggestions', f.options.includes('Maman Clarisse · 06 777 88 99'));
  await p.fill('#orderForm .cp-name', '  maman   CLARISSE '); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Même nom tapé autrement (majuscules, espaces) : fiche existante reprise', f.id === mc?.id && /Client enregistré/.test(f.hint), f.hint);
  await submit(p, '#orderForm'); await p.waitForTimeout(1200);
  check('Aucun doublon créé', byName('Maman Clarisse').length === 1 && DB.customer_orders[DB.customer_orders.length - 1].customer_id === mc?.id);

  await openOrder(p);
  const c0 = customers[0];
  await p.fill('#orderForm .cp-name', 'Grace'); await typeTel(p, '#orderForm', '+242 ' + c0.phone); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Téléphone déjà connu (écrit avec +242) : « Ce numéro est déjà celui de … », sa fiche est utilisée', f.id === c0.id && /déjà celui de/.test(f.hint) && f.hint.includes(c0.full_name) && f.phone, f.hint);
  const nCust1 = DB.customers.length;
  await submit(p, '#orderForm'); await p.waitForTimeout(1200);
  check('Commande rattachée au client existant, aucune nouvelle fiche', DB.customers.length === nCust1 && DB.customer_orders[DB.customer_orders.length - 1].customer_id === c0.id);

  // Homonymes : on demande de choisir le bon
  DB.customers.push({ id: '00000000-0000-4000-8000-000000005301', full_name: 'Paul Mba', phone: '06 111 11 11', created_at: new Date().toISOString() }, { id: '00000000-0000-4000-8000-000000005302', full_name: 'Paul Mba', phone: '05 222 22 22', created_at: new Date().toISOString() });
  await openOrder(p);
  await p.fill('#orderForm .cp-name', 'Paul Mba'); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  const nOrd2 = DB.customer_orders.length, nCust2 = DB.customers.length;
  check('Deux clients du même nom : avertissement, choisir dans la liste', f.id === '' && /2 clients portent ce nom/.test(f.hint) && /warn/.test(f.cls), f.hint);
  await submit(p, '#orderForm'); await p.waitForTimeout(900);
  check('Homonymes : rien n’est enregistré tant que le bon client n’est pas choisi', DB.customer_orders.length === nOrd2 && DB.customers.length === nCust2 && (await toasts(p)).some(t => /Plusieurs clients s’appellent « Paul Mba »/.test(t)));
  await p.fill('#orderForm .cp-name', 'Paul Mba · 05 222 22 22'); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Homonymes : la suggestion « nom · téléphone » désigne le bon client', f.id === '00000000-0000-4000-8000-000000005302');
  await submit(p, '#orderForm'); await p.waitForTimeout(1200);
  check('Commande enregistrée pour le bon Paul Mba', DB.customer_orders[DB.customer_orders.length - 1].customer_id === '00000000-0000-4000-8000-000000005302');

  // ---------- 3. Nouvelle vente ----------
  await openSale(p);
  await p.fill('#saleWorkflowForm .cp-name', 'Tantine Bijou'); await typeTel(p, '#saleWorkflowForm', '05 444 55 66'); await p.waitForTimeout(250);
  f = await field(p, '#saleWorkflowForm');
  check('Vente : nom nouveau accepté (indication + téléphone)', /Nouveau client/.test(f.hint) && f.phone);
  await p.screenshot({ path: path.join(OUT, 'vente-nouveau-client.png') });
  const nSales = DB.sales.length;
  await submit(p, '#saleWorkflowForm'); await p.waitForTimeout(1600);
  const tb = byName('Tantine Bijou')[0]; const s1 = DB.sales.find(s => s.customer_id && s.customer_id === tb?.id);
  check('Vente enregistrée et nouveau client créé (téléphone gardé)', !!tb && tb.phone === '05 444 55 66' && DB.sales.length === nSales + 1 && !!s1 && /Nouvelle vente/.test(tb.notes || ''), JSON.stringify(tb));
  check('Vente : message « Fiche client créée »', (await toasts(p)).some(t => /encaissée/.test(t) && /Fiche client créée : Tantine Bijou/.test(t)));

  await openSale(p);
  await p.selectOption('#saleWorkflowForm select[name=sale_type]', 'credit');
  await p.fill('#saleWorkflowForm .cp-name', 'Oncle Fidèle'); await p.waitForTimeout(250);
  await submit(p, '#saleWorkflowForm'); await p.waitForTimeout(1600);
  const of = byName('Oncle Fidèle')[0];
  check('Vente à crédit possible pour un client tapé à la main (fiche créée puis vente à son nom)', !!of && DB.sales.some(s => s.customer_id === of.id) && (await toasts(p)).some(t => /Vente à crédit/.test(t)), JSON.stringify(of));

  // ---------- 4. Caisse rapide ----------
  await p.evaluate(() => window.MyraApp.navigate('pos')); await p.waitForTimeout(1500);
  check('Caisse rapide : même champ Client (suggestions + saisie libre), téléphone masqué tant qu’il n’y a pas de nouveau client', await p.evaluate(() => !!document.querySelector('.pos-cust .cp-name') && document.querySelectorAll('.pos-cust datalist option').length > 10 && getComputedStyle(document.querySelector('.pos-cust .cp-phone')).display === 'none'));
  check('Caisse rapide en ligne : pas de bandeau « Hors connexion » affiché', await p.evaluate(() => navigator.onLine && getComputedStyle(document.querySelector('#posNet')).display === 'none'));
  await tap(p, '.pos-p'); await p.fill('.pos-cust .cp-name', 'Papa Roger'); await p.waitForTimeout(250);
  check('Caisse rapide : indication « Nouveau client » et téléphone proposé', await p.evaluate(() => /Nouveau client/.test(document.querySelector('.pos-cust .cp-hint').textContent) && getComputedStyle(document.querySelector('.pos-cust .cp-phone')).display !== 'none'));
  await typeTel(p, '.pos-cust', '06 123 45 67');
  await p.screenshot({ path: path.join(OUT, 'caisse-nouveau-client.png') });
  await tap(p, '#posGo'); await p.waitForTimeout(1200);
  const pr = byName('Papa Roger')[0];
  check('Caisse rapide : client créé puis vente encaissée à son nom', !!pr && pr.phone === '06 123 45 67' && SRV.pos.length === 1 && SRV.pos[0].p_customer === pr.id && /Caisse rapide/.test(pr.notes || ''), JSON.stringify(SRV.pos[0] || {}).slice(0, 200));
  check('Caisse rapide : champ vidé pour la vente suivante', await p.evaluate(() => document.querySelector('.pos-cust .cp-name').value === '' && getComputedStyle(document.querySelector('.pos-cust .cp-phone')).display === 'none'));
  await p.evaluate(() => { document.querySelector('#modalRoot').innerHTML = ''; });
  await tap(p, '.pos-p'); await tap(p, '[data-pay="credit"]'); await tap(p, '#posGo'); await p.waitForTimeout(600);
  check('Caisse rapide : vente à crédit sans client refusée avec un message clair', SRV.pos.length === 1 && (await toasts(p)).some(t => /tapez le nom du client pour une vente à crédit/.test(t)));
  await p.fill('.pos-cust .cp-name', 'Papa Roger'); await p.waitForTimeout(200);
  const nCustPos = DB.customers.length;
  await tap(p, '#posGo'); await p.waitForTimeout(1200);
  check('Caisse rapide : client tapé à nouveau = même fiche (pas de doublon), crédit accepté', DB.customers.length === nCustPos && SRV.pos.length === 2 && SRV.pos[1].p_customer === pr?.id && SRV.pos[1].p_method === 'credit');
  await p.evaluate(() => { document.querySelector('#modalRoot').innerHTML = ''; });

  // ---------- 5. Sans Internet : la fiche est gardée sur l'appareil et part AVANT la vente ----------
  await ctx.setOffline(true); await p.waitForTimeout(600);
  await openSale(p);
  await p.fill('#saleWorkflowForm .cp-name', 'Cliente Hors Ligne'); await typeTel(p, '#saleWorkflowForm', '06 909 09 09'); await p.waitForTimeout(250);
  await submit(p, '#saleWorkflowForm'); await p.waitForTimeout(1000);
  let ob = await p.evaluate(() => window.MyraApp.outboxAll());
  const rec = ob.find(o => o.kind === 'record' && o.table === 'customers'); const sb1 = ob.find(o => o.kind === 'sale_bundle');
  check('Hors connexion : fiche client gardée sur l’appareil', !!rec && rec.record.full_name === 'Cliente Hors Ligne' && rec.record.phone === '06 909 09 09' && UUID.test(rec.record.id), JSON.stringify(rec?.record || {}));
  check('Hors connexion : vente gardée au nom de ce client', !!sb1 && sb1.sale.customer_id === rec?.record.id && sb1.sale.customer_name === 'Cliente Hors Ligne');
  await openOrder(p);
  await p.fill('#orderForm .cp-name', 'cliente hors ligne'); await p.waitForTimeout(250);
  f = await field(p, '#orderForm');
  check('Hors connexion : le client saisi est déjà proposé pour la commande suivante (pas de doublon)', f.id === rec?.record.id, f.hint);
  await p.selectOption('#orderForm select[name=fulfillment]', 'pickup');
  await submit(p, '#orderForm'); await p.waitForTimeout(1000);
  ob = await p.evaluate(() => window.MyraApp.outboxAll());
  const ord = ob.find(o => o.kind === 'order_bundle');
  check('Hors connexion : commande gardée, 1 seule fiche client en attente', !!ord && ord.order.customer_id === rec?.record.id && ob.filter(o => o.kind === 'record' && o.table === 'customers').length === 1, JSON.stringify(ob.map(o => o.kind)));
  SRV.calls.length = 0;
  await ctx.setOffline(false);
  const sent = await waitFor(p, async () => (await window.MyraApp.outboxAll()).length === 0, null, 25000);
  if (sent < 0) { await p.evaluate(() => window.MyraApp.syncOutbox()); await waitFor(p, async () => (await window.MyraApp.outboxAll()).length === 0, null, 10000); }
  const order = SRV.calls.map(c => c[0]);
  const ch = byName('Cliente Hors Ligne');
  check('Retour d’Internet : client créé dans la base, une seule fois', ch.length === 1 && ch[0].id === rec?.record.id, JSON.stringify(ch));
  check('Retour d’Internet : la fiche client part avant la vente et la commande', order.indexOf('customer') > -1 && order.indexOf('customer') < order.indexOf('sale') && order.indexOf('customer') < order.indexOf('order') && SRV.calls.find(c => c[0] === 'sale')?.[2] === rec?.record.id, order.join(','));

  // ---------- 6. Affichage téléphone (390 px) ----------
  await p.setViewportSize({ width: 390, height: 844 });
  await openOrder(p); await p.fill('#orderForm .cp-name', 'Nouvelle cliente WhatsApp'); await p.waitForTimeout(250);
  const lay = await p.evaluate(() => { const m = document.querySelector('#orderForm'); const n = m.querySelector('.cp-name').getBoundingClientRect(), t = m.querySelector('.cp-tel').getBoundingClientRect(); return { over: m.scrollWidth - m.clientWidth, n: n.width, t: t.width, page: document.documentElement.scrollWidth - innerWidth }; });
  check('Téléphone 390 px : champ Client et téléphone lisibles, sans débordement', lay.over <= 1 && lay.page <= 1 && lay.n > 250 && lay.t > 250, JSON.stringify(lay));
  await p.screenshot({ path: path.join(OUT, 'commande-nouveau-client-390.png') });
  await p.evaluate(() => { document.querySelector('#modalRoot').innerHTML = ''; });

  check('Aucune erreur JavaScript', errs.length === 0, errs.join(' | ').slice(0, 400));
  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const n = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${n}/${results.length} vérifications réussies`); process.exit(n === results.length ? 0 : 1);
});
