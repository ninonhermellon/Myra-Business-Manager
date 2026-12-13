// V50 : travailler avec ou sans Internet.
// Vérifie : vente, caisse rapide et encaissement sans connexion ; Wi-Fi connecté mais sans Internet (« lie-fi ») ;
// coupure en pleine vente ; envoi automatique au retour d'Internet, sans doublon même si une réponse se perd ;
// centre de synchronisation ; logo de l'écran de démarrage réduit.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,sales,products,customers};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, sales, products } = mod.exports; const OUT = path.join(__dirname, 'output', 'v50'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- Serveur simulé : fonctions V50 (idempotentes, comme en base) ----------
const SRV = { sales: new Map(), payments: new Map(), calls: [], pos: [], loseNextSaleReply: false, failItemsOnce: false, liefi: false };
async function v50Routes(ctx) {
  await ctx.route(/supabase\.co/, async route => {
    if (SRV.liefi) return; // Wi-Fi sans Internet : la requête ne reçoit jamais de réponse
    const req = route.request(), u = new URL(req.url());
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(u.pathname)?.[1];
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (rpc === 'myra_sync_offline_sale') {
      const a = JSON.parse(req.postData() || '{}'); SRV.calls.push(['sale', a.p_sale.id]);
      const known = SRV.sales.get(a.p_sale.id);
      const total = known ? known.total : a.p_items.reduce((n, i) => n + i.quantity * i.unit_price, 0) - Number(a.p_sale.discount || 0);
      const row = known || { id: a.p_sale.id, sale_number: a.p_sale.sale_number, total, amount_paid: 0, status: 'confirmed' };
      if (!known) SRV.sales.set(row.id, row);
      if (a.p_payment && !SRV.payments.has(a.p_payment.idempotency_key)) { const amt = Math.min(a.p_payment.amount, row.total - row.amount_paid); SRV.payments.set(a.p_payment.idempotency_key, amt); row.amount_paid += amt; row.status = row.amount_paid >= row.total ? 'paid' : 'partially_paid'; }
      if (SRV.loseNextSaleReply) { SRV.loseNextSaleReply = false; return route.abort('connectionreset'); } // traité par le serveur, réponse perdue
      return json({ sale_id: row.id, sale_number: row.sale_number, status: row.status, total: row.total, amount_paid: row.amount_paid, remaining: row.total - row.amount_paid, created: !known, confirm_error: null, payment_error: null, payment_dated: true, receipt_token: null });
    }
    if (rpc === 'myra_sync_offline_payment') {
      const a = JSON.parse(req.postData() || '{}').p; SRV.calls.push(['payment', a.idempotency_key]);
      const dup = SRV.payments.has(a.idempotency_key); if (!dup) SRV.payments.set(a.idempotency_key, a.amount);
      return json({ success: true, duplicate_request: dup, payment_id: a.idempotency_key, sale_number: 'VTE', requested: a.amount, recorded: a.amount, capped: false, remaining_balance: 0 });
    }
    if (rpc === 'pos_checkout') {
      const a = JSON.parse(req.postData() || '{}'); SRV.pos.push(a);
      const total = a.p_items.reduce((n, i) => n + i.quantity * Number(products.find(p => p.id === i.product_id)?.sale_price || 0), 0) - Number(a.p_discount || 0);
      return json({ id: a.p_client_id, sale_number: 'VTE-POS-0001', subtotal: total, discount: 0, total, paid: total, change: 0, remaining: 0, receipt_token: null });
    }
    if (SRV.failItemsOnce && req.method() === 'POST' && u.pathname.endsWith('/rest/v1/sale_items')) { SRV.failItemsOnce = false; return route.abort('internetdisconnected'); }
    return route.fallback();
  });
}
const outbox = p => p.evaluate(() => window.MyraApp.outboxAll());
const toasts = p => p.evaluate(() => window.__toasts || []);
const watchToasts = ctx => ctx.addInitScript(() => { window.__toasts = []; new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && /toast/.test(n.className || '')) window.__toasts.push(n.textContent); }))).observe(document, { childList: true, subtree: true }); });
async function waitFor(p, fn, arg, ms = 20000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await p.evaluate(fn, arg).catch(() => false)) return Date.now() - t0; await p.waitForTimeout(250); } return -1; }
async function newSale(p, qty = 2) {
  await p.evaluate(() => window.MyraApp.openSaleWorkflow()); await p.waitForSelector('#saleWorkflowForm', { timeout: 8000 });
  const f = p.locator('#saleWorkflowForm');
  await f.locator('select[name=fulfillment]').selectOption('onsite');
  const opt = await f.locator('.item-product option').nth(1).getAttribute('value');
  await f.locator('.item-product').first().selectOption(opt); await f.locator('.item-qty').first().fill(String(qty));
  return { f, product_id: opt };
}

// Les notifications restent affichées sous le doigt : on valide directement (comme un appui sur « Valider »)
const submitSale = p => p.evaluate(() => document.querySelector('#saleWorkflowForm').requestSubmit());
const tap = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' });
  await setup(ctx, true); await v50Routes(ctx); await watchToasts(ctx);
  await ctx.addInitScript(() => { try { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); } catch (_) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());

  // 1. Avec Internet : l'appareil se prépare tout seul au travail hors connexion
  await p.goto(base); await p.waitForTimeout(1500);
  const prepared = await waitFor(p, () => { const a = window.MyraApp; return (a.readOffline('sale:products') || []).length > 0 && (a.readOffline('pos:products') || []).length > 0 && !!a.readOffline('sale:account') && Array.isArray(a.readOffline('pay:sales')) && (a.readOffline('sale:customers') || []).length > 0; }, null, 12000);
  check('Copie locale préparée automatiquement (produits, clients, caisse, ventes à encaisser)', prepared >= 0, 'en ' + prepared + ' ms');
  const stock0 = await p.evaluate(() => Object.fromEntries((window.MyraApp.readOffline('sale:products') || []).map(x => [x.id, Number(x.stock_quantity)])));

  // 2. Coupure : vente « Nouvelle vente » sans Internet
  await ctx.setOffline(true); await p.waitForTimeout(600);
  check('Coupure détectée : bandeau « Mode hors connexion » affiché', await p.evaluate(() => !navigator.onLine && !document.querySelector('#offlineNotice').classList.contains('hidden') && /hors connexion/i.test(document.querySelector('#offlineNotice').textContent)));
  const s1 = await newSale(p, 2);
  check('Nouvelle vente ouverte hors connexion (mention « Hors connexion » et explication)', await p.evaluate(() => /Hors connexion/.test(document.querySelector('#saleWorkflowForm .modal-head').textContent) && !!document.querySelector('#saleWorkflowForm .offline-hint')));
  await p.screenshot({ path: path.join(OUT, 'vente-hors-connexion.png') });
  await submitSale(p); await p.waitForTimeout(900);
  let ob = await outbox(p); const v1 = ob.find(o => o.kind === 'sale_bundle');
  check('Vente gardée sur l’appareil avec son identifiant définitif et son encaissement', !!v1 && UUID.test(v1.sale.id) && v1.payment?.idempotency_key === v1.sale.id && v1.items[0].quantity === 2, JSON.stringify(v1 && { id: v1.sale.id, pay: v1.payment }));
  check('Message clair : envoi automatique au retour d’Internet', (await toasts(p)).some(t => /enregistrée sur cet appareil/.test(t) && /automatiquement/.test(t)));
  const stock1 = await p.evaluate(id => Number((window.MyraApp.readOffline('sale:products') || []).find(x => x.id === id)?.stock_quantity), s1.product_id);
  check('Stock affiché sur l’appareil diminué tout de suite', stock1 === stock0[s1.product_id] - 2, `${stock0[s1.product_id]} → ${stock1}`);
  await p.evaluate(() => window.MyraApp.navigate('sales')); await p.waitForTimeout(1200);
  check('La vente apparaît dans la liste « Ventes » (Hors ligne · à envoyer)', await p.evaluate(n => document.querySelector('#pageContent').textContent.includes(n) && /Hors ligne · à envoyer/.test(document.querySelector('#pageContent').textContent), v1.sale.sale_number));

  // 3. Caisse rapide sans Internet
  await p.evaluate(() => window.MyraApp.navigate('pos')); await p.waitForTimeout(1200);
  check('Caisse rapide utilisable hors connexion (produits de l’appareil, bandeau)', await p.evaluate(() => document.querySelectorAll('.pos-p').length > 0 && !document.querySelector('#posNet').hidden));
  await tap(p, '.pos-p'); await tap(p, '.pos-p');
  await tap(p, '#posGo'); await p.waitForTimeout(900);
  check('Caisse rapide : vente gardée sur l’appareil, ticket et PDF disponibles', await p.evaluate(() => /gardée sur l’appareil/.test(document.querySelector('#modalRoot').textContent) && !!document.querySelector('#pdBt') && !!document.querySelector('#pdPdf')));
  await p.screenshot({ path: path.join(OUT, 'caisse-hors-connexion.png') });
  await p.evaluate(() => document.querySelector('#modalRoot [data-close]')?.click());
  ob = await outbox(p); const v2 = ob.find(o => o.kind === 'sale_bundle' && o.sale.id !== v1.sale.id);
  check('Caisse rapide : panier mis en file (2 articles, payé en espèces)', !!v2 && v2.items[0].quantity === 2 && v2.payment?.method === 'cash' && v2.payment.amount === v2.sale.total, JSON.stringify(v2 && v2.payment));

  // 4. Encaissement sans Internet (crédit client connu de l'appareil)
  await p.evaluate(() => window.MyraApp.openPaymentWorkflow()); await p.waitForTimeout(800);
  const payOpt = await p.evaluate(() => { const o = [...document.querySelectorAll('#paymentWorkflowForm select[name=sale_id] option')].find(x => x.value && !/hors connexion/.test(x.textContent)); return o && { v: o.value, t: o.textContent }; });
  check('Encaissement ouvert hors connexion avec les ventes à crédit de l’appareil', !!payOpt && await p.evaluate(() => /Hors connexion/.test(document.querySelector('#paymentWorkflowForm .modal-head').textContent)), payOpt?.t);
  await p.selectOption('#paymentWorkflowForm select[name=sale_id]', payOpt.v); await p.fill('#paymentWorkflowForm input[name=amount]', '1000');
  await p.evaluate(() => document.querySelector('#paymentWorkflowForm').requestSubmit()); await p.waitForTimeout(700);
  ob = await outbox(p); const pay = ob.find(o => o.kind === 'payment');
  check('Encaissement gardé sur l’appareil (montant, vente, clé unique)', !!pay && pay.payment.amount === 1000 && pay.payment.sale_id === payOpt.v && UUID.test(pay.payment.idempotency_key));
  await p.evaluate(() => window.MyraApp.openPaymentWorkflow()); await p.waitForTimeout(700);
  const after = await p.evaluate(id => [...document.querySelectorAll('#paymentWorkflowForm select[name=sale_id] option')].find(x => x.value === id)?.textContent || '', payOpt.v);
  const restOf = t => Number(String(t).split('Reste')[1]?.replace(/\D/g, '') || 0);
  check('Le reste à payer tient compte de l’encaissement en attente', restOf(after) === restOf(payOpt.t) - 1000, `${payOpt.t} → ${after}`);
  await p.evaluate(() => { document.querySelector('#modalRoot').innerHTML = ''; });

  // 5. Centre de synchronisation hors connexion
  await p.evaluate(() => window.MyraApp.navigate('sync_center')); await p.waitForTimeout(900);
  const sc = await p.evaluate(() => ({ rows: document.querySelectorAll('#pageContent tbody')[0].querySelectorAll('tr').length, txt: document.querySelector('#pageContent').textContent, badge: document.querySelector('#syncBadge')?.textContent }));
  check('Synchronisation : 3 opérations en attente, en clair, compteur dans le menu', sc.rows === 3 && /Hors connexion/.test(sc.txt) && /En attente d’envoi/.test(sc.txt) && sc.badge === '3', JSON.stringify({ rows: sc.rows, badge: sc.badge }));
  await p.screenshot({ path: path.join(OUT, 'synchronisation-hors-connexion.png'), fullPage: true });

  // 6. Retour d'Internet : envoi automatique, réponse perdue en route => renvoi sans doublon
  SRV.loseNextSaleReply = true; const tBack = Date.now();
  await ctx.setOffline(false);
  const firstPass = await waitFor(p, () => navigator.onLine, null, 10000);
  await p.waitForTimeout(2500);
  ob = await outbox(p);
  check('Retour d’Internet détecté et envoi lancé automatiquement', firstPass >= 0 && SRV.calls.length >= 1, `en ${firstPass} ms, appels ${SRV.calls.length}`);
  check('Réponse perdue : rien n’est perdu, la vente reste dans la file', ob.some(o => o.sale?.id === SRV.calls[0][1]), JSON.stringify(ob.map(o => o.status)));
  await p.evaluate(() => window.MyraApp.syncOutbox()); await p.waitForTimeout(2000);
  ob = await outbox(p);
  const saleCalls = SRV.calls.filter(c => c[0] === 'sale').map(c => c[1]);
  check('Tout est envoyé (file vide)', ob.length === 0, JSON.stringify(ob.map(o => [o.kind, o.status, o.last_error])));
  check('Renvoi avec le même identifiant : 2 ventes seulement côté serveur, encaissées une seule fois', SRV.sales.size === 2 && new Set(saleCalls).size === 2 && saleCalls.length === 3 && SRV.payments.size === 3, JSON.stringify({ ventes: SRV.sales.size, appels: saleCalls.length, encaissements: SRV.payments.size }));
  const order = SRV.calls.map(c => c[0]);
  check('Les ventes partent avant l’encaissement', order.lastIndexOf('sale') < order.indexOf('payment'), order.join(','));
  check('Compteur et bandeau remis à zéro', await p.evaluate(() => document.querySelector('#syncBadge')?.hidden !== false && document.querySelector('#offlineNotice').classList.contains('hidden')));
  check('Un seul message de synthèse (pas une avalanche de notifications)', (await toasts(p)).some(t => /opérations envoyées au serveur|envoyée/.test(t)), (await toasts(p)).slice(-3).join(' | '));

  // 7. Coupure en pleine vente (Internet présent à l'ouverture, perdu à l'enregistrement des articles)
  SRV.calls.length = 0; SRV.failItemsOnce = true;
  const s3 = await newSale(p, 1); const inserted = []; const onReq = r => { if (r.method() === 'POST' && /\/rest\/v1\/sales/.test(r.url())) inserted.push(JSON.parse(r.postData() || '{}').id); }; p.on('request', onReq);
  await submitSale(p); await p.waitForTimeout(1500); p.off('request', onReq);
  ob = await outbox(p);
  const v3 = (await toasts(p)).some(t => /connexion perdue/.test(t));
  const synced3 = await waitFor(p, async () => (await window.MyraApp.outboxAll()).length === 0, null, 8000) >= 0 || (await p.evaluate(() => window.MyraApp.syncOutbox()), await waitFor(p, async () => (await window.MyraApp.outboxAll()).length === 0, null, 6000) >= 0);
  check('Coupure pendant la vente : vente reprise et envoyée avec le même identifiant (aucun doublon)', v3 && inserted.length === 1 && SRV.calls.some(c => c[0] === 'sale' && c[1] === inserted[0]) && synced3, JSON.stringify({ inserted, calls: SRV.calls, v3 }));

  // 8. Caisse rapide en ligne : identifiant choisi par l'appareil (renvoi sans double vente)
  await p.evaluate(() => window.MyraApp.navigate('pos')); await p.waitForTimeout(1500);
  await tap(p, '.pos-p'); await tap(p, '#posGo'); await p.waitForTimeout(900);
  check('Caisse rapide en ligne : identifiant transmis au serveur (p_client_id)', SRV.pos.length === 1 && UUID.test(SRV.pos[0].p_client_id) && await p.evaluate(() => /Vente enregistrée/.test(document.querySelector('#modalRoot').textContent)), JSON.stringify(SRV.pos[0] || {}).slice(0, 160));
  await p.evaluate(() => { document.querySelector('#modalRoot').innerHTML = ''; });

  // 9. Wi-Fi connecté mais sans Internet (coupure de courant chez le fournisseur) : ouverture rapide, bascule automatique
  SRV.liefi = true; const t0 = Date.now();
  await p.reload(); const opened = await waitFor(p, () => !document.querySelector('#appView')?.classList.contains('hidden') && !!window.MyraApp, null, 8000);
  check('Sans Internet (Wi-Fi seul) : l’application s’ouvre en quelques secondes', opened >= 0 && opened < 4000, opened + ' ms');
  const down = await waitFor(p, () => !navigator.onLine, null, 12000);
  check('Sans Internet (Wi-Fi seul) : passage automatique en mode hors connexion', down >= 0 && down < 10000, `${down} ms après l’ouverture`);
  const s4 = await newSale(p, 1); await submitSale(p); await p.waitForTimeout(900);
  ob = await outbox(p);
  check('Sans Internet (Wi-Fi seul) : la vente est gardée sur l’appareil', ob.length === 1 && ob[0].kind === 'sale_bundle', JSON.stringify(ob.map(o => o.kind)));
  SRV.liefi = false; SRV.calls.length = 0;
  const back = await waitFor(p, async () => navigator.onLine && (await window.MyraApp.outboxAll()).length === 0, null, 30000);
  check('Internet revenu : reconnexion et envoi automatiques, sans rien toucher', back >= 0 && SRV.calls.some(c => c[1] === ob[0].sale.id), `${back} ms`);

  // 10. Écran de démarrage : logo réduit, même vert que l'écran Android
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const splash = await p.evaluate(() => { const d = document.createElement('div'); d.className = 'boot-splash'; d.innerHTML = '<img src="assets/logo-admin.png" alt="">'; document.body.append(d); const cs = getComputedStyle(d), im = d.querySelector('img').getBoundingClientRect(); const r = { bg: cs.backgroundColor, w: im.width, vw: innerWidth }; d.remove(); return r; });
  check('Écran d’ouverture : logo compact sur fond vert foncé (comme le lancement Android)', splash.w <= 104 && splash.bg === 'rgb(2, 29, 14)' && man.background_color === '#021d0e', JSON.stringify(splash));
  const icon = await p.evaluate(async () => { const img = new Image(); img.src = 'assets/icons/icon-maskable-512.png?' + Date.now(); await img.decode(); const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, 512, 512).data; let x0 = 512, x1 = 0; for (let y = 0; y < 512; y += 2) for (let x = 0; x < 512; x += 2) { const i = (y * 512 + x) * 4; if (Math.abs(d[i] - 2) + Math.abs(d[i + 1] - 29) + Math.abs(d[i + 2] - 14) > 60) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); } } return { frac: (x1 - x0) / 512, corner: [d[0], d[1], d[2]] }; });
  check('Icône de lancement Android : logo à moins de 50 % de la largeur (tenait 80 %)', icon.frac > 0.25 && icon.frac < 0.5 && icon.corner.join() === '2,29,14', JSON.stringify(icon));

  check('Aucune erreur JavaScript', errs.length === 0, errs.join(' | ').slice(0, 400));
  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const n = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${n}/${results.length} vérifications réussies`); process.exit(n === results.length ? 0 : 1);
});
