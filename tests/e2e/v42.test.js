// Tests V42 : frais de livraison calculés automatiquement (zones A / B / C de Brazzaville) et retrait sur place,
// dans la boutique en ligne (client) et dans l'application (nouvelle commande, zones, suivi).
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,customers,LAST_ORDER_ARGS};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, customers, LAST_ORDER_ARGS } = mod.exports; const OUT = path.join(__dirname, 'output', 'v42'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const num = t => Number(String(t || '').replace(/\D/g, ''));

DB.delivery_zones.splice(0, DB.delivery_zones.length,
  { id: 'za', name: 'Zone A', fee: 1000, delay: 'Le jour même', color: 'green', is_active: true, sort_order: 1, neighborhoods: ['Makélékélé', 'Bacongo', 'Moungali', 'Poto-Poto', 'Centre-ville', 'Ouenzé', 'Bifouti', "Château d'eau Sud", 'Rond-point Mouhoumi', 'La Poudrière', 'Total'] },
  { id: 'zb', name: 'Zone B', fee: 1500, delay: 'Le jour même', color: 'orange', is_active: true, sort_order: 2, neighborhoods: ['Kinsoundi', 'PK', 'Massina', 'Talangaï', 'Mpila', 'Moukondo', 'La Base', 'Mfilou', 'Mikalou', 'Petit Chose', 'Matour', 'La Tiémé', 'Kingouari'] },
  { id: 'zc', name: 'Zone C', fee: 2000, delay: 'Le jour même', color: 'red', is_active: true, sort_order: 3, neighborhoods: ['Massengo', 'Kombo', 'Manianga', 'Madibou', 'Makabandilou', 'Rage', 'Ngamakosso', 'Sadelmi', "Château d'eau Nord", 'Lycée', 'Soprogie'] });
Object.assign(DB.shop_settings[0], { pickup: true, pickup_enabled: true, pickup_address: 'Poto-Poto, rue Mbochis', free_delivery_from: null, cash_on_delivery: true, accept_cash_on_delivery: true });

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const prod = products.find(x => x.is_active !== false && x.sale_price > 0 && x.stock_quantity > 0);

  // ================= Boutique en ligne (client, téléphone)
  const m = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(m, 'visitor');
  const w = await m.newPage(); const werr = []; w.on('pageerror', e => werr.push(e.message));
  await w.goto(base + 'boutique.html'); await w.waitForTimeout(1800);
  const tar = await w.textContent('#tarifs');
  check('Accueil : tarifs de livraison (zones A, B, C + retrait)', /Zone A/.test(tar) && /1[\s  ]?000/.test(tar) && /Zone B/.test(tar) && /Zone C/.test(tar) && /2[\s  ]?000/.test(tar) && /Retrait sur place/.test(tar));
  await w.click('#tarifs [data-tarifs] >> nth=-1'); await w.waitForTimeout(300);
  const all = await w.textContent('.sheet');
  check('Tous les quartiers affichés par zone', ['Makélékélé', 'Rond-point Mouhoumi', 'Kingouari', 'La Tiémé', 'Soprogie', "Château d'eau Nord"].every(q => all.includes(q)));
  await w.screenshot({ path: OUT + '/boutique-tarifs.png', fullPage: true });
  await w.click('.sheet [data-close]'); await w.waitForTimeout(200);

  const order = async () => { await w.click(`[data-open="${prod.id}"]`); await w.waitForTimeout(300); await w.click('#pdAdd'); await w.waitForTimeout(200); await w.click('#cartBar'); await w.waitForTimeout(300); };
  await order();
  check('Panier : tarifs par zone et retrait gratuit annoncés', /Zone A/.test(await w.textContent('.hint')) && /retrait gratuit/.test(await w.textContent('.hint')));
  await w.click('#toCheckout'); await w.waitForTimeout(400);
  check('Choix : livraison ou « Je viens la récupérer »', await w.isVisible('[name=mode][value=delivery]') && await w.isChecked('[name=mode][value=delivery]') && /récupérer/.test(await w.textContent('.mode')));
  const sub = prod.sale_price;
  await w.selectOption('[name=zone]', 'Talangaï'); await w.waitForTimeout(200);
  check('Talangaï → Zone B : 1 500 FCFA à régler au livreur, hors total', /Zone B/.test(await w.textContent('#zoneFee')) && /1[\s  ]?500/.test(await w.textContent('#zoneFee')) && /livreur/.test(await w.textContent('#zoneFee')) && num(await w.textContent('.recap-total b')) === sub && num(await w.textContent('.recap-ship b')) === 1500);
  await w.selectOption('[name=zone]', 'Kombo'); await w.waitForTimeout(200);
  check('Kombo → Zone C : 2 000 FCFA (hors total)', num(await w.textContent('.recap-total b')) === sub && num(await w.textContent('.recap-ship b')) === 2000 && /Kombo \(Zone C\)/.test(await w.textContent('#recap')));
  await w.selectOption('[name=zone]', 'Bacongo'); await w.waitForTimeout(200);
  check('Bacongo → Zone A : 1 000 FCFA (hors total)', num(await w.textContent('.recap-total b')) === sub && num(await w.textContent('.recap-ship b')) === 1000);
  check('Bouton d’envoi : prix des produits seulement', num(await w.textContent('#sendOrder')) === sub);
  await w.selectOption('[name=zone]', '__other'); await w.waitForTimeout(200);
  check('Autre quartier : nom demandé, frais « à confirmer »', await w.isVisible('[name=other]') && /à confirmer/.test(await w.textContent('#recap')));
  await w.screenshot({ path: OUT + '/boutique-autre-quartier.png', fullPage: true });
  await w.selectOption('[name=zone]', 'Bacongo'); await w.waitForTimeout(150);
  await w.fill('[name=name]', 'Grâce Mabiala'); await w.fill('[name=phone]', '06 77 88 99 01'); await w.fill('[name=address]', 'Rue Mbochi n°12');
  await w.screenshot({ path: OUT + '/boutique-livraison.png', fullPage: true });
  await w.click('#sendOrder'); await w.waitForTimeout(1500);
  let a = LAST_ORDER_ARGS[LAST_ORDER_ARGS.length - 1] || {};
  const o1 = DB.customer_orders[0];
  check('Commande livrée : quartier envoyé, frais calculés par le serveur', a.p_zone === 'Bacongo' && !a.p_fulfillment && o1.delivery_fee === 1000 && o1.delivery_zone === 'Bacongo · Zone A' && o1.total === sub, JSON.stringify({ z: a.p_zone, f: o1.delivery_fee, dz: o1.delivery_zone }));
  check('Confirmation : total = produits, livraison à régler au livreur', num(await w.textContent('.ok-total b')) === sub && /Livraison\s*:\s*1[\s  ]?000[\s  ]*FCFA à régler directement au livreur/.test(await w.textContent('.ok')), await w.textContent('.ok-total'));
  await w.click('.ok [data-close]').catch(() => {}); await w.waitForTimeout(300);

  // Retrait sur place
  await order(); await w.click('#toCheckout'); await w.waitForTimeout(400);
  await w.check('[name=mode][value=pickup]'); await w.waitForTimeout(200);
  check('Retrait : quartier et adresse masqués, adresse du point de retrait affichée', !(await w.isVisible('[name=address]')) && !(await w.isVisible('[name=zone]')) && /Poto-Poto, rue Mbochis/.test(await w.textContent('#pickupBox')));
  check('Retrait : gratuit, paiement « Au retrait »', /Retrait sur place/.test(await w.textContent('#recap')) && num(await w.textContent('.recap-total b')) === sub && /Au retrait/.test(await w.textContent('.pay-opts')) && /Retrait souhaité/.test(await w.textContent('#dateLbl')));
  await w.screenshot({ path: OUT + '/boutique-retrait.png', fullPage: true });
  await w.click('#sendOrder'); await w.waitForTimeout(1500);
  a = LAST_ORDER_ARGS[LAST_ORDER_ARGS.length - 1] || {}; const o2 = DB.customer_orders[0];
  check('Commande retrait : envoyée sans adresse, sans frais', a.p_fulfillment === 'pickup' && a.p_address === '' && o2.fulfillment === 'pickup' && o2.delivery_fee === 0 && o2.total === sub);
  check('Confirmation : retrait sur place', /Retrait sur place/.test(await w.textContent('.ok')) && /heure de retrait/.test(await w.textContent('.ok')));
  await w.click('.ok [data-close]').catch(() => {}); await w.waitForTimeout(300);

  // Mémorisation du choix
  await order(); await w.click('#toCheckout'); await w.waitForTimeout(400);
  check('Le choix « retrait » est mémorisé pour la prochaine commande', await w.isChecked('[name=mode][value=pickup]'));
  await w.check('[name=mode][value=delivery]'); await w.waitForTimeout(150);
  check('…et le dernier quartier aussi', await w.inputValue('[name=zone]') === 'Bacongo');
  // Livraison offerte
  DB.shop_settings[0].free_delivery_from = 1000;
  await w.goto(base + 'boutique.html'); await w.waitForTimeout(1500); await w.click('#cartBar'); await w.waitForTimeout(300); await w.click('#toCheckout'); await w.waitForTimeout(400);
  await w.check('[name=mode][value=delivery]'); await w.selectOption('[name=zone]', 'Kombo'); await w.waitForTimeout(200);
  check('Livraison offerte au-delà du seuil', /offerte/.test(await w.textContent('#zoneFee')) && /offerte/.test(await w.textContent('#recap')));
  DB.shop_settings[0].free_delivery_from = null;

  // Suivi de la commande retrait
  await w.goto(base + 'commande.html?n=' + o2.order_number); await w.waitForTimeout(800);
  if (await w.isVisible('[name=phone]')) { await w.fill('[name=phone]', '06 77 88 99 01'); await w.click('form [type=submit]'); await w.waitForTimeout(1200); }
  const tr = await w.textContent('body');
  check('Suivi : « Retrait sur place » et étape « Récupérée » (pas « En livraison »)', /Retrait sur place/.test(tr) && /Récupérée/.test(tr) && !/En livraison/.test(tr));
  await w.screenshot({ path: OUT + '/suivi-retrait.png', fullPage: true });
  check('Boutique : aucune erreur JavaScript', werr.length === 0, werr.join(' | '));
  await m.close();

  // ================= Application (admin)
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true);
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  const go = async (pg, t = 1500) => { await p.evaluate(x => window.MyraApp.navigate(x), pg); await p.waitForTimeout(t); };
  await p.goto(base); await p.waitForTimeout(2500);

  await go('delivery_zones');
  check('Zones : 3 cartes avec prix et quartiers', (await p.$$('.dz-card')).length === 3 && /Rond-point Mouhoumi/.test(await p.textContent('#dzList')) && /2[\s  ]?000/.test(await p.textContent('#dzList')));
  await p.fill('#dzQ', 'chateau d eau sud'); await p.waitForTimeout(150);
  check('Tester un quartier (sans accents) : Château d’eau Sud → Zone A 1 000', /Zone A/.test(await p.textContent('#dzR')) && /1[\s  ]?000/.test(await p.textContent('#dzR')));
  await p.fill('#dzQ', 'Rue 5 près du marché Total'); await p.waitForTimeout(150);
  check('Tester une adresse : quartier reconnu dans le texte', /Total/.test(await p.textContent('#dzR')) && /Zone A/.test(await p.textContent('#dzR')));
  await p.screenshot({ path: OUT + '/zones.png', fullPage: true });
  await p.click('.dz-card[data-id="zc"] [data-ed]'); await p.waitForTimeout(300);
  await p.fill('.modal [name=areas]', (await p.inputValue('.modal [name=areas]')) + ', Djiri'); await p.click('.modal [type=submit]'); await p.waitForTimeout(800);
  check('Modifier une zone : quartier ajouté', DB.delivery_zones.find(z => z.id === 'zc').neighborhoods.includes('Djiri'));
  await p.fill('#dzFreeForm [name=addr]', 'Moungali, avenue de la Paix'); await p.click('#dzFreeForm [type=submit]'); await p.waitForTimeout(600);
  check('Adresse de retrait enregistrée', DB.shop_settings[0].pickup_address === 'Moungali, avenue de la Paix');

  // Nouvelle commande client
  await go('commandes'); await p.click('#newOrder'); await p.waitForTimeout(1200);
  const cust = customers.find(c => /Talangaï/.test(c.address || ''));
  await p.selectOption('#orderForm [name=customer_id]', cust.id); await p.waitForTimeout(300);
  check('Client choisi : adresse reprise et quartier reconnu (Talangaï → Zone B)', await p.inputValue('#orderForm [name=delivery_zone]') === 'Talangaï' && await p.inputValue('#orderForm [name=delivery_fee]') === '1500' && /Zone B/.test(await p.textContent('#ofFee')));
  await p.selectOption('#orderLines .oprod', prod.id); await p.waitForTimeout(200);
  check('Total de la commande = produits seulement, livraison affichée à part', num(await p.textContent('#orderTotal')) === prod.sale_price && num(await p.textContent('#orderDelivery')) === 1500 && /livreur/.test(await p.textContent('#orderShipLine')));
  await p.selectOption('#orderForm [name=delivery_zone]', 'Djiri'); await p.waitForTimeout(200);
  check('Changement de quartier : frais recalculés (Djiri → Zone C 2 000)', await p.inputValue('#orderForm [name=delivery_fee]') === '2000');
  await p.fill('#orderForm [name=delivery_fee]', '2500'); await p.waitForTimeout(150);
  check('Frais modifiables à la main', num(await p.textContent('#orderDelivery')) === 2500 && /à la main/.test(await p.textContent('#ofFee')));
  await p.screenshot({ path: OUT + '/nouvelle-commande-livraison.png', fullPage: true });
  const before = new Set(DB.customer_orders.map(o => o.id));
  await p.click('#orderForm [type=submit]'); await p.waitForTimeout(1200);
  const d1 = DB.customer_orders.find(o => !before.has(o.id));
  check('Commande enregistrée : quartier, zone et frais', d1 && d1.fulfillment === 'delivery' && d1.delivery_zone === 'Djiri · Zone C' && Number(d1.delivery_fee) === 2500 && Number(d1.total) === prod.sale_price, JSON.stringify(d1 && { z: d1.delivery_zone, f: d1.delivery_fee }));

  await p.click('#newOrder'); await p.waitForTimeout(1200);
  await p.selectOption('#orderLines .oprod', prod.id); await p.selectOption('#orderForm [name=delivery_zone]', 'Mpila'); await p.waitForTimeout(150);
  await p.selectOption('#orderForm [name=fulfillment]', 'pickup'); await p.waitForTimeout(200);
  check('Retrait : quartier, adresse et frais masqués, total sans livraison', !(await p.isVisible('#orderForm [name=delivery_zone]')) && !(await p.isVisible('#orderForm [name=delivery_address]')) && num(await p.textContent('#orderTotal')) === prod.sale_price);
  await p.click('#orderForm [type=submit]'); await p.waitForTimeout(1200);
  const d2 = DB.customer_orders.find(o => !before.has(o.id) && o.fulfillment === 'pickup');
  check('Commande retrait enregistrée (0 FCFA de livraison)', d2 && Number(d2.delivery_fee) === 0 && d2.delivery_zone === 'Retrait sur place' && !d2.delivery_address);
  await go('commandes');
  check('Liste des commandes : badge « Retrait »', /Retrait/.test(await p.textContent('#orderRows, table')));
  await p.click('#newOrder'); await p.waitForTimeout(1200);
  await p.selectOption('#orderForm [name=delivery_zone]', '__other'); await p.waitForTimeout(150);
  check('Quartier hors zones : nom à saisir, frais libres', await p.isVisible('#orderForm [name=other_zone]') && /hors zones/.test(await p.textContent('#ofFee')));
  await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
  // ---------- Nouvelle vente : frais de livraison ajoutés
  await go('sales'); await p.click('#addBtn'); await p.waitForTimeout(1200);
  check('Nouvelle vente : bloc Livraison (livraison par défaut)', await p.inputValue('#saleWorkflowForm [name=fulfillment]') === 'delivery' && await p.isVisible('#saleWorkflowForm [name=delivery_zone]'));
  await p.selectOption('#saleWorkflowForm [name=customer_id]', cust.id); await p.waitForTimeout(300);
  await p.selectOption('#saleItemRows .item-product', prod.id); await p.waitForTimeout(200);
  check('Vente : quartier du client reconnu, frais à part (au livreur), total = produits', await p.inputValue('#saleWorkflowForm [name=delivery_zone]') === 'Talangaï' && num(await p.textContent('#saleShipping')) === 1500 && await p.isVisible('#saleShipLine') && num(await p.textContent('#saleGrandTotal')) === prod.sale_price);
  await p.screenshot({ path: OUT + '/nouvelle-vente-livraison.png', fullPage: true });
  const nSales = DB.sales.length;
  await p.click('#saleWorkflowForm [type=submit]'); await p.waitForTimeout(1500);
  const sv = DB.sales.find(x => !x._seen && x.shipping_fee !== undefined && Number(x.shipping_fee) === 1500);
  check('Vente enregistrée : total = produits, frais notés à part', DB.sales.length === nSales + 1 && sv && Number(sv.total) === prod.sale_price && /Talangaï · Zone B/.test(sv.notes || '') && /payés directement au livreur/.test(sv.notes || ''), JSON.stringify(sv && { t: sv.total, f: sv.shipping_fee }));
  const pv = sv && (DB._salePays || []).find(x => x.sale_id === sv.id);
  check('Encaissement en caisse : prix des produits seulement', pv && Number(pv.amount) === prod.sale_price, JSON.stringify(pv && pv.amount));
  await p.click('#addBtn'); await p.waitForTimeout(1200);
  await p.selectOption('#saleWorkflowForm [name=fulfillment]', 'onsite'); await p.waitForTimeout(150);
  await p.selectOption('#saleItemRows .item-product', prod.id); await p.waitForTimeout(200);
  check('Vente sur place : pas de frais, champs masqués', !(await p.isVisible('#saleWorkflowForm [name=delivery_zone]')) && !(await p.isVisible('#saleShipLine')) && num(await p.textContent('#saleGrandTotal')) === prod.sale_price);
  await p.click('#saleWorkflowForm [type=submit]'); await p.waitForTimeout(1500);
  check('Vente sur place enregistrée sans frais', Number(DB.sales[0].shipping_fee || 0) === 0 && Number(DB.sales[0].total) === prod.sale_price || DB.sales.some(x => Number(x.shipping_fee) === 0 && Number(x.total) === prod.sale_price));
  await p.click('#addBtn'); await p.waitForTimeout(1200);
  check('Le dernier choix (sur place) est mémorisé', await p.inputValue('#saleWorkflowForm [name=fulfillment]') === 'onsite');
  await p.selectOption('#saleWorkflowForm [name=fulfillment]', 'delivery'); await p.selectOption('#saleItemRows .item-product', prod.id); await p.click('#saleWorkflowForm [type=submit]'); await p.waitForTimeout(600);
  check('Livraison sans quartier : refus avec message clair', await p.isVisible('#saleWorkflowForm') && (await p.textContent('body')).includes('Choisissez le quartier'));
  await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
  check('Application : aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // Formulaire admin sur téléphone
  const t = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(t, true);
  await t.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const tp = await t.newPage(); await tp.goto(base); await tp.waitForTimeout(2500); await tp.evaluate(() => window.MyraApp.navigate('delivery_zones')); await tp.waitForTimeout(1500);
  check('Zones (téléphone) : lisible, sans défilement horizontal', await tp.isVisible('.dz-card') && await tp.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tp.screenshot({ path: OUT + '/zones-mobile.png', fullPage: true });
  await t.close(); await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
