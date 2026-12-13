// V49 : les frais de livraison sont payés directement au livreur ; la boutique n'encaisse que le prix des produits.
// Vérifie : documents (facture, bons de commande), fiche commande, reçu en ligne, espace client, suivi de commande,
// écran du livreur, coût des livraisons, rapport du mois, zones de livraison.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,sales,products,customers};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, sales, products, customers } = mod.exports; const OUT = path.join(__dirname, 'output', 'v49'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = t => String(t || '').replace(/[\s  ]+/g, '');

// Vente livrée : 6 000 FCFA de produits + 1 500 FCFA de livraison payés au livreur
const cust = customers[0], prod = products[0];
const S = { id: 'aaaaaaaa-4900-4000-8000-000000000001', sale_number: 'VTE-T49-0001', invoice_number: 'FAC-2026-00049', customer_id: cust.id, customers: { full_name: cust.full_name, phone: cust.phone },
  sale_date: new Date().toISOString(), created_at: new Date().toISOString(), status: 'paid', subtotal: 6000, discount: 0, shipping_fee: 1500, total: 6000, amount_paid: 6000, receipt_token: '4'.repeat(32),
  notes: 'Livraison : Bacongo · Zone A — frais 1 500 FCFA payés directement au livreur (hors caisse)' };
sales.unshift(S);
DB.sale_items.push({ id: 'si49', sale_id: S.id, product_id: prod.id, quantity: 2, unit_price: 3000, discount: 0, line_total: 6000, products: { name: prod.name, unit: prod.unit } });
DB.payments.unshift({ id: 'pay49', sale_id: S.id, amount: 6000, direction: 'incoming', payment_method: 'cash', payment_date: S.sale_date, created_at: S.sale_date, reference: null });
// Commande livrée : total = produits, livraison 1 500 à part
const O = DB.customer_orders.find(o => o.status === 'confirmed');
DB.customer_order_items.push({ id: 'oi49', order_id: O.id, product_name: prod.name, unit: prod.unit, quantity: 1, unit_price: O.subtotal, line_total: O.subtotal });

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true);
  await ctx.addInitScript(() => { try { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); } catch (_) {} });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(2200);
  const go = async pg => { await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(1300); };
  const doc = async () => { await p.waitForTimeout(1300); const f = p.frames().find(fr => fr !== p.mainFrame() && fr.url() === 'about:blank' && fr.parentFrame()); if (!f) return ''; const t = await f.evaluate(() => document.body.innerText); return { f, t }; };
  const closeDoc = async f => { await f.evaluate(() => document.getElementById('mdClose').click()).catch(() => {}); await p.waitForTimeout(300); };
  const after = (t, first, then) => { const a = t.indexOf(first), z = t.indexOf(then); return a >= 0 && z > a; };

  // 1. Facture
  await p.evaluate(id => window.MyraApp.printInvoice(id), S.id); let d = await doc();
  check('Facture : total = prix des produits (6 000), jamais 7 500', d && flat(d.t).includes('TotalTTC6000FCFA') && !flat(d.t).includes('7500'), d && d.t.slice(0, 0));
  check('Facture : livraison affichée APRÈS le total, « à régler au livreur »', d && after(d.t, 'Total TTC', 'Livraison (à régler au livreur)') && flat(d.t).includes('1500FCFA') && /non comprise dans la facture/.test(d.t));
  if (d) { await p.screenshot({ path: OUT + '/facture-livraison.png' }); await closeDoc(d.f); }
  // 2. Bon de commande de la vente
  await p.evaluate(id => window.MyraApp.printOrderSlip(id), S.id); d = await doc();
  check('Bon de commande (vente) : livraison hors total', d && after(d.t, 'Total à payer', 'Livraison (à régler au livreur)') && flat(d.t).includes('Totalàpayer6000FCFA'));
  if (d) await closeDoc(d.f);
  // 3. Fiche commande + bon de commande client
  await go('commandes'); await p.click(`#orderRows tr[data-id="${O.id}"]`); await p.waitForTimeout(1200);
  const stats = await p.textContent('.record-detail .customer-stats');
  check('Fiche commande : « Total à encaisser » et « Livraison (au livreur) »', /Total à encaisser/.test(stats) && /Livraison \(au livreur\)/.test(stats) && flat(stats).includes(flat(new Intl.NumberFormat('fr-FR').format(O.total))), stats.replace(/\s+/g, ' '));
  await p.click('#odPrint'); d = await doc();
  check('Bon de commande client : total = produits, livraison à part', d && after(d.t, 'Total à payer', 'Livraison (à régler au livreur)') && !flat(d.t).includes(flat(new Intl.NumberFormat('fr-FR').format(O.subtotal + 1500)) + 'FCFA'));
  if (d) await closeDoc(d.f);
  await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });

  // 4. Écran du livreur
  await go('deliveries');
  const card = p.locator(`.dv-card[data-id="${O.id}"]`);
  const ctext = await card.textContent().catch(() => '');
  check('Livreur : « Produits » + course à part « pour le livreur »', /Produits/.test(ctext) && /Course\s*1[\s  ]?500/.test(ctext) && /pour le livreur/.test(ctext), ctext.replace(/\s+/g, ' ').slice(0, 220));
  check('Livreur : « À remettre à la boutique » = prix des produits', /À remettre à la boutique/.test(ctext) && flat(ctext).includes('Àremettreàlaboutique:' + flat(new Intl.NumberFormat('fr-FR').format(O.total))));
  await card.locator('[data-done]').click(); await p.waitForTimeout(500);
  const modal = await p.textContent('.modal');
  check('Livraison : saisie « prix des produits seulement », rappel que la course revient au livreur', /prix des produits seulement/.test(modal) && /reviennent au livreur/.test(modal));
  await p.screenshot({ path: OUT + '/livreur-encaissement.png' });
  await p.fill('.modal [name=cash]', String(O.total + 1500)); await p.click('.modal [type=submit]'); await p.waitForTimeout(600);
  check('Livraison : montant « produits + livraison » refusé', O.status !== 'delivered' && await p.evaluate(() => document.querySelector('.modal [name=cash]')?.validity.rangeOverflow === true));
  await p.fill('.modal [name=cash]', String(O.total)); await p.click('.modal [type=submit]'); await p.waitForTimeout(1200);
  check('Livraison : prix des produits accepté et noté comme encaissé', O.status === 'delivered' && Number(O.cash_collected) === O.total, JSON.stringify({ s: O.status, c: O.cash_collected }));

  // 5. Coût des livraisons, rapport du mois, zones
  await go('delivery_costs'); let t = await p.textContent('#content, main');
  check('Coût des livraisons : « Frais payés aux livreurs · hors caisse », plus de gain/perte', /Frais payés aux livreurs/.test(t) && /hors caisse/.test(t) && /ne passent jamais par la caisse/.test(t) && !/Gain sur la livraison|Perte sur la livraison|Frais encaissés/.test(t));
  await p.screenshot({ path: OUT + '/cout-livraisons.png' });
  await go('report'); await p.waitForTimeout(800); t = await p.textContent('#content, main');
  check('Rapport du mois : frais de livraison « payés aux livreurs (hors caisse) »', /payés aux livreurs \(hors caisse\)/.test(t));
  await go('delivery_zones'); t = await p.textContent('#content, main');
  check('Zones de livraison : frais jamais comptés dans la caisse', /ne comptent jamais dans la caisse/.test(t));

  // 6. Pages publiques (téléphone)
  const m = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(m, 'visitor');
  const q = await m.newPage(); const qerr = []; q.on('pageerror', e => qerr.push(e.message));
  await q.goto(base + 'recu.html?t=' + S.receipt_token); await q.waitForTimeout(1500); t = await q.textContent('#rcApp');
  check('Reçu en ligne : total 6 000, livraison « à régler au livreur (hors total) »', flat(t).includes('Total6000FCFA') && /Livraison · à régler au livreur \(hors total\)/.test(t) && !flat(t).includes('7500'), t.replace(/\s+/g, ' ').slice(0, 200));
  await q.screenshot({ path: OUT + '/recu-en-ligne.png', fullPage: true });
  await q.goto(base + 'client.html?t=' + 'a'.repeat(64)); await q.waitForTimeout(1500);
  await q.click('[data-i="0"]').catch(() => {}); await q.waitForTimeout(300); t = await q.textContent('body');
  check('Espace client : facture 6 000, livraison hors total', flat(t).includes('6000FCFA') && /Livraison · à régler au livreur \(hors total\)/.test(t));
  const oc = customers.find(c => c.id === O.customer_id);
  await q.goto(base + 'commande.html'); await q.waitForTimeout(1000);
  await q.fill('[name=number]', O.order_number); await q.fill('[name=phone]', oc.phone); await q.click('#trackForm [type=submit]'); await q.waitForTimeout(1000);
  t = await q.textContent('#result');
  check('Suivi de commande : « Total à payer à la boutique » + livraison au livreur', /Total à payer à la boutique/.test(t) && /à régler directement au livreur/.test(t) && flat(t).includes('Totalàpayeràlaboutique' + flat(new Intl.NumberFormat('fr-FR').format(O.total))), t.replace(/\s+/g, ' ').slice(0, 200));
  await q.screenshot({ path: OUT + '/suivi-commande.png', fullPage: true });
  check('Aucune erreur JavaScript', errs.length === 0 && qerr.length === 0, errs.concat(qerr).join(' | ').slice(0, 300));

  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
