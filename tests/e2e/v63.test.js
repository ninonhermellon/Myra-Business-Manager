// Tests V63 (base myra_v64) : les quatre ajouts, avec le faux Supabase du banc d'essai.
// 1. Relance des ventes à crédit : date promise, retard, « Relancer » (message WhatsApp avec lien de paiement),
//    « Date promise », « Ventes à encaisser » dans Crédit clients, alerte du tableau de bord, champ de la nouvelle vente.
// 2. Menu personnalisé : « Mes écrans » (5 au plus, ordre), écrans masqués, menu gardé dans la base et relu, menu d'origine.
// 3. Précommandes par fournée : créer, rattacher, préparer la production, « Fournée prête », droits par rôle,
//    boutique (bandeau, choix de la fournée, date imposée, rattachement après la commande).
// 4. Produits : « Dupliquer (nouveau format) » (prix saisi, stock 0, pas en vente par défaut), fiches boutique à compléter.
// Les fonctions de la base sont simulées avec les mêmes contrôles que supabase/myra_v64_relances_menu_fournees.sql
// (les vrais contrôles ont été vérifiés sur la base par supabase/tests/v64_test.sql, transaction annulée).
// Aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const { step, send, zone1 } = require('./etapes');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,customers,sales,products,PROFILE,USER};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, customers, sales, products, PROFILE, USER } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v63'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = s => String(s || '').replace(/[\s  ]+/g, ' ').trim();
const digits = s => String(s || '').replace(/[\s  ]/g, '');
const uuid = () => require('crypto').randomUUID();
const isoDay = d => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4 + d * 864e5).toISOString().slice(0, 10);
const TODAY = isoDay(0);

// ---------- Données de test (en mémoire)
DB.user_ui_prefs = []; DB.preorder_batches = []; DB.preorder_batch_items = [];
['sales', 'stock_manager'].forEach(r => DB.role_permissions.find(x => x.role === r).pages.push('preorders'));   // comme la migration v64
const model = sales.find(s => s.status === 'confirmed');
const mkSale = (n, total, paid, due, cust) => ({ ...model, id: `aaaaaaaa-0000-4000-8000-00000000630${n}`, sale_number: `VTE-20261211-REL6${n}`, status: paid ? 'partially_paid' : 'confirmed',
  subtotal: total, discount: 0, total, amount_paid: paid, shipping_fee: 0, customer_id: cust.id, sale_date: new Date(Date.now() - 10 * 864e5).toISOString(),
  created_at: new Date(Date.now() + n * 1000).toISOString(), payment_due_date: due, receipt_token: String(n).repeat(32) });
const noPhone = { id: uuid(), full_name: 'Client Sans Numéro', phone: null }; customers.push(noPhone);
const S1 = mkSale(1, 12000, 2000, isoDay(-3), customers[1]), S2 = mkSale(2, 6000, 0, null, customers[2]), S3 = mkSale(3, 3000, 0, isoDay(2), noPhone);
sales.unshift(S1, S2, S3);
const REM = [];        // relances notées (customer_messages kind = unpaid)
const LOG = [];        // appels aux fonctions V63
const P0 = products[0], P1 = products[1], P2 = products[2];
const staff = ['owner', 'admin', 'manager', 'sales', 'accountant'];

function batchView(b, people) {
  const orders = DB.customer_orders.filter(o => o.preorder_batch_id === b.id && o.status !== 'cancelled');
  const items = DB.preorder_batch_items.filter(i => i.batch_id === b.id).map(i => { const p = products.find(x => x.id === i.product_id);
    const reserved = orders.reduce((n, o) => n + DB.customer_order_items.filter(oi => oi.order_id === o.id && oi.product_id === p.id).reduce((m, oi) => m + oi.quantity, 0), 0);
    return { product_id: p.id, name: p.name, unit: p.unit, price: p.sale_price, stock: p.stock_quantity, capacity: i.capacity, reserved }; });
  return { ...b, items, orders_count: orders.length, orders: people ? orders.map(o => { const c = customers.find(x => x.id === o.customer_id) || {};
    return { id: o.id, order_number: o.order_number, status: o.status, fulfillment: o.fulfillment || 'delivery', total: o.total, source: o.source || 'staff', customer: c.full_name, phone: c.phone,
      items: DB.customer_order_items.filter(oi => oi.order_id === o.id).map(oi => ({ product_id: oi.product_id, name: oi.product_name, quantity: oi.quantity })) }; }) : [] };
}
function fits(bId, oId) {
  for (const oi of DB.customer_order_items.filter(x => x.order_id === oId)) {
    const bi = DB.preorder_batch_items.find(x => x.batch_id === bId && x.product_id === oi.product_id);
    if (!bi) return '« ' + oi.product_name + ' » ne fait pas partie de cette fournée.';
    if (bi.capacity != null) { const used = DB.customer_orders.filter(o => o.preorder_batch_id === bId && o.id !== oId && o.status !== 'cancelled').reduce((n, o) => n + DB.customer_order_items.filter(x => x.order_id === o.id && x.product_id === oi.product_id).reduce((m, x) => m + x.quantity, 0), 0);
      if (used + oi.quantity > bi.capacity) return 'Plus assez de places pour « ' + oi.product_name + ' ».'; }
  }
  return null;
}
async function routes(ctx) {
  await ctx.route(/\/rest\/v1\/rpc\/(get_credit_sales|prepare_unpaid_reminder|set_sale_due_date|get_preorder_batches|save_preorder_batch|set_preorder_batch_status|mark_preorder_batch_ready|attach_order_to_preorder|create_production_batches|get_public_preorders|attach_public_preorder)\b/, route => {
    const name = /rpc\/([a-z_]+)/.exec(route.request().url())[1]; const a = JSON.parse(route.request().postData() || '{}'); LOG.push([name, a, PROFILE.role]);
    const ok = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    const ko = message => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message }) });
    const role = PROFILE.role;
    if (name === 'get_credit_sales') {
      if (!staff.includes(role)) return ko('Accès refusé.');
      return ok(sales.filter(s => ['confirmed', 'partially_paid'].includes(s.status) && s.total - s.amount_paid > 0).map(s => { const c = customers.find(x => x.id === s.customer_id) || {}; const mine = REM.filter(r => r.sale === s.id);
        return { id: s.id, sale_number: s.sale_number, sale_date: s.sale_date, customer_id: s.customer_id, customer_name: c.full_name, phone: c.phone, total: s.total, amount_paid: s.amount_paid, remaining: s.total - s.amount_paid,
          due_date: s.payment_due_date || null, days_late: s.payment_due_date ? Math.round((new Date(TODAY) - new Date(s.payment_due_date)) / 864e5) : null, reminders: mine.length, last_reminder_at: mine.length ? mine[mine.length - 1].at : null, pending_reminder: false, to_verify: false }; })
        .sort((x, y) => String(x.due_date || '9999').localeCompare(String(y.due_date || '9999'))));
    }
    if (name === 'prepare_unpaid_reminder') {
      if (!staff.includes(role)) return ko('Accès refusé.');
      const s = sales.find(x => x.id === a.p_sale); if (!s) return ko('Vente introuvable.');
      if (!['confirmed', 'partially_paid'].includes(s.status) || s.total - s.amount_paid <= 0) return ko('Cette vente est déjà réglée.');
      const c = customers.find(x => x.id === s.customer_id) || {}; const ph = String(c.phone || '').replace(/\D/g, '');
      if (ph.length < 8) return ko('Numéro de téléphone du client manquant : ajoutez-le dans sa fiche.');
      const url = 'https://lessaveursdemyra.vercel.app/pay.html?t=' + 'b'.repeat(32), rest = s.total - s.amount_paid;
      const text = `Bonjour ${String(c.full_name).split(' ')[0]}, petit rappel de Les Saveurs de Myra : il reste ${rest.toLocaleString('fr-FR')} FCFA à régler pour ${s.sale_number} (paiement prévu le ${String(s.payment_due_date || TODAY).split('-').reverse().join('/')}). Vous pouvez payer ici : ${url} Merci !`;
      REM.push({ sale: s.id, at: new Date().toISOString() }); return ok({ phone: ph, text, url, amount: rest, message_id: uuid() });
    }
    if (name === 'set_sale_due_date') {
      if (!staff.includes(role)) return ko('Accès refusé.');
      const s = sales.find(x => x.id === a.p_sale); if (!s) return ko('Vente introuvable.');
      if (a.p_date && a.p_date < String(s.sale_date).slice(0, 10)) return ko('Date invalide : choisissez une date entre le jour de la vente et dans un an au plus.');
      s.payment_due_date = a.p_date || null; return ok(a.p_date || null);
    }
    if (name === 'get_preorder_batches') {
      if (!['owner', 'admin', 'manager', 'sales', 'stock_manager'].includes(role)) return ko('Accès refusé.');
      return ok(DB.preorder_batches.filter(b => a.p_all || ['open', 'closed'].includes(b.status) || b.ready_date >= isoDay(-14)).map(b => batchView(b, role !== 'stock_manager')));
    }
    if (name === 'save_preorder_batch') {
      if (!['owner', 'admin', 'manager', 'stock_manager'].includes(role)) return ko('Accès refusé.');
      if (!Array.isArray(a.p_items) || !a.p_items.length) return ko('Ajoutez au moins un produit à la fournée.');
      if (!a.p_id && a.p_ready_date < TODAY) return ko('La date de la fournée est passée.');
      let b = a.p_id && DB.preorder_batches.find(x => x.id === a.p_id);
      if (!b) { b = { id: uuid(), status: 'open', created_at: new Date().toISOString(), ready_at: null }; DB.preorder_batches.push(b); }
      Object.assign(b, { title: a.p_title, ready_date: a.p_ready_date, closes_at: a.p_closes_at, show_on_shop: a.p_show, notes: a.p_notes });
      DB.preorder_batch_items = DB.preorder_batch_items.filter(i => i.batch_id !== b.id).concat(a.p_items.map(i => ({ batch_id: b.id, product_id: i.product_id, capacity: i.capacity })));
      return ok(b.id);
    }
    if (name === 'set_preorder_batch_status') { const b = DB.preorder_batches.find(x => x.id === a.p_id); if (!b) return ko('Fournée introuvable.'); b.status = a.p_status; return ok(a.p_status); }
    if (name === 'attach_order_to_preorder') {
      if (!['owner', 'admin', 'manager', 'sales'].includes(role)) return ko('Accès refusé.');
      const o = DB.customer_orders.find(x => x.id === a.p_order); if (!o) return ko('Commande introuvable.');
      if (!a.p_batch) { o.preorder_batch_id = null; return ok(null); }
      const why = fits(a.p_batch, o.id); if (why) return ko(why);
      o.preorder_batch_id = a.p_batch; return ok(a.p_batch);
    }
    if (name === 'create_production_batches') {
      if (!['owner', 'admin', 'manager', 'stock_manager'].includes(role)) return ko('Accès refusé.');
      (a.p_items || []).forEach(i => DB.production_batches.push({ id: uuid(), product_id: i.product_id, planned_quantity: i.quantity, production_date: i.date, status: 'planned' }));
      return ok((a.p_items || []).length);
    }
    if (name === 'mark_preorder_batch_ready') {
      if (!['owner', 'admin', 'manager', 'stock_manager'].includes(role)) return ko('Accès refusé : réservé à la direction et à la production.');
      const b = DB.preorder_batches.find(x => x.id === a.p_batch); if (!b) return ko('Fournée introuvable.');
      if (!['open', 'closed'].includes(b.status)) return ko('Cette fournée est déjà prête ou annulée.');
      const os = DB.customer_orders.filter(o => o.preorder_batch_id === b.id);
      const todo = os.filter(o => ['confirmed', 'processing'].includes(o.status)); todo.forEach(o => { o.status = 'ready'; });
      Object.assign(b, { status: 'ready', ready_at: new Date().toISOString() });
      return ok({ ready: todo.length, drafts: os.filter(o => o.status === 'draft').length, messages: todo.length });
    }
    if (name === 'get_public_preorders') {
      return ok(DB.preorder_batches.filter(b => b.status === 'open' && b.show_on_shop && b.ready_date >= TODAY).map(b => { const v = batchView(b, false);
        return { id: b.id, title: b.title, ready_date: b.ready_date, closes_at: b.closes_at, notes: b.notes, items: v.items.map(i => ({ product_id: i.product_id, name: i.name, unit: i.unit, price: i.price, image: null, remaining: i.capacity == null ? null : Math.max(0, i.capacity - i.reserved) })) }; }));
    }
    if (name === 'attach_public_preorder') {
      const ph = String(a.p_phone || '').replace(/\D/g, '').slice(-8);
      const o = DB.customer_orders.find(x => x.order_number === String(a.p_number || '').toUpperCase()); const c = o && customers.find(x => x.id === o.customer_id);
      if (!o || !c || String(c.phone || '').replace(/\D/g, '').slice(-8) !== ph) return ko('Commande introuvable.');
      const b = DB.preorder_batches.find(x => x.id === a.p_batch);
      if (!b || b.status !== 'open' || !b.show_on_shop) return ok({ attached: false, message: 'Les réservations de cette fournée sont closes : nous vous confirmons la date par téléphone.' });
      const why = fits(b.id, o.id); if (why) return ok({ attached: false, message: why + ' Nous vous confirmons la date par téléphone.' });
      o.preorder_batch_id = b.id; o.requested_delivery_at = b.ready_date + 'T12:00:00+01:00'; return ok({ attached: true, title: b.title, ready_date: b.ready_date });
    }
    return route.fallback();
  });
}

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const open = async (role, dev, keep) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true); await routes(c);
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const p = await c.newPage(); const e = []; p.on('pageerror', x => e.push(x.message)); p.on('dialog', d => d.accept());
    await p.goto(base); await p.waitForTimeout(2500);
    if (await p.$('#mfaLater')) { await p.click('#mfaLater'); await p.waitForTimeout(200); }   // rappel « validation en deux étapes » du propriétaire : « Plus tard »
    return { c, p, e }; };
  const toastTxt = p => p.evaluate(() => document.getElementById('toastRoot')?.innerText || '');
  const go = async (p, page) => { await p.evaluate(pg => window.MyraApp.navigate(pg), page); await p.waitForTimeout(1500); };
  const confirmDlg = async p => { await p.waitForSelector('[data-dlg]', { timeout: 5000 }); await p.click('[data-dlg]:not([data-dlg="cancel"])'); };
  const navIds = p => p.evaluate(() => [...document.querySelectorAll('#navigation .nav-item[data-page]')].filter(x => !x.hidden).map(x => x.dataset.page));
  const calls = n => LOG.filter(x => x[0] === n);
  try {
    // ================= A. Propriétaire, ordinateur
    let R = await open('owner', { viewport: { width: 1280, height: 900 } }); let { p } = R;
    check('Application chargée avec les 4 nouveaux modules (aucune erreur JavaScript)', await p.evaluate(() => !!(window.MyraRelances && window.MyraMenu && window.MyraProducts && window.MyraX.EXT.pages.preorders)) && !R.e.length, R.e.join(' | '));
    const ids0 = await navIds(p);
    check('Menu : « Précommandes » dans Gestion commerciale, bouton « Personnaliser le menu »', ids0.includes('preorders') && !!(await p.$('#navCustom')) && await p.evaluate(() => document.querySelector('#navigation .nav-item[data-page="preorders"]')?.closest('.nav-section')?.dataset.group || ''), '');

    // ----- 2. Menu personnalisé
    await p.click('#navCustom'); await p.waitForSelector('#mpBody .mp-row', { timeout: 5000 });
    const pin = async id => { await p.click(`#mpBody .mp-row[data-id="${id}"] [data-pin]`); await p.waitForTimeout(80); };
    for (const id of ['commandes', 'preorders', 'customers', 'products', 'sales']) await pin(id);
    const lock = await p.evaluate(() => [...document.querySelectorAll('#mpBody .mp-row [data-pin]')].filter(x => x.getAttribute('aria-pressed') === 'false').every(x => x.disabled));
    check('Mes écrans : 5 au plus (les autres étoiles se grisent)', lock && /5 sur 5/.test(await p.textContent('#mpBody .mp-pins h4')));
    await p.click('#mpBody .mp-pins li[data-id="sales"] [data-unpin]'); await p.click('#mpBody .mp-pins li[data-id="customers"] [data-unpin]'); await p.click('#mpBody .mp-pins li[data-id="products"] [data-unpin]');
    await p.click('#mpBody .mp-pins li[data-id="preorders"] [data-up]');
    const hideId = ids0.find(x => !['dashboard', 'commandes', 'preorders', 'sales', 'customers', 'products'].includes(x) && x !== 'shop');
    await p.click(`#mpBody .mp-row[data-id="${hideId}"] [data-hide]`);
    const pinnedHide = await p.evaluate(() => document.querySelector('#mpBody .mp-row[data-id="preorders"] [data-hide]').disabled);
    await p.click('#mpSave'); await p.waitForTimeout(800);
    let pins = await p.evaluate(() => [...document.querySelectorAll('#navigation .nav-pins [data-pin-page]')].map(x => x.dataset.pinPage));
    check('Mes écrans en haut du menu, dans l’ordre choisi (flèche ↑)', JSON.stringify(pins) === '["preorders","commandes"]' && await p.evaluate(() => document.querySelector('#navigation > .nav-section')?.classList.contains('nav-pins')), JSON.stringify(pins));
    check('Écran masqué : retiré du menu, compté sur « Personnaliser le menu », un écran épinglé ne peut pas être masqué', !(await navIds(p)).includes(hideId) && /1 masqué/.test(await p.textContent('#navCustom')) && pinnedHide, hideId);
    const row = DB.user_ui_prefs.find(x => x.user_id === USER.id);
    check('Menu gardé dans la base pour cet utilisateur (user_ui_prefs, une ligne)', DB.user_ui_prefs.length === 1 && JSON.stringify(row?.menu) === JSON.stringify({ pins: ['preorders', 'commandes'], hidden: [hideId] }), JSON.stringify(DB.user_ui_prefs));
    check('Rien n’est supprimé : l’écran masqué reste ouvert à ce rôle', await p.evaluate(id => window.MyraApp.canSee(id), hideId));
    await p.click('#navigation .nav-pins [data-pin-page="preorders"]'); await p.waitForTimeout(1500);
    check('Toucher un écran épinglé l’ouvre', await p.evaluate(() => window.MyraApp.state.page) === 'preorders');
    await R.c.close();
    // Autre appareil (rien sur l'appareil) : menu relu depuis la base
    R = await open('owner', { viewport: { width: 1280, height: 900 } }); p = R.p; await p.waitForTimeout(800);
    pins = await p.evaluate(() => [...document.querySelectorAll('#navigation .nav-pins [data-pin-page]')].map(x => x.dataset.pinPage));
    check('Autre appareil : le menu personnalisé est relu depuis la base', JSON.stringify(pins) === '["preorders","commandes"]' && !(await navIds(p)).includes(hideId), JSON.stringify(pins));
    await p.click('#navCustom'); await p.waitForSelector('#mpReset'); await p.click('#mpReset'); await p.waitForTimeout(800);
    check('« Menu d’origine » : plus d’écran épinglé ni masqué (appareil et base)', !(await p.$('#navigation .nav-pins')) && (await navIds(p)).includes(hideId) && JSON.stringify(DB.user_ui_prefs[0].menu) === '{"pins":[],"hidden":[]}');

    // ----- 1. Relances des ventes à crédit
    await go(p, 'sales'); await p.evaluate(id => window.MyraApp.openSaleDetail(id), S1.id); await p.waitForSelector('#sdRemind', { timeout: 8000 }); await p.waitForTimeout(300);
    const due = flat(await p.textContent('#modalRoot .due-stat'));
    const order = await p.evaluate(() => [...document.querySelectorAll('#modalRoot .modal-foot button')].map(x => x.id));
    check('Fiche d’une vente à crédit : date promise et badge « En retard de 3 j »', /Paiement promis le/.test(due) && due.includes(isoDay(-3).split('-').reverse().join('/')) && /En retard de 3 j/.test(due), due);
    check('Boutons « Relancer » et « Date promise » juste avant « Encaisser »', order.indexOf('sdRemind') >= 0 && order.indexOf('sdDue') === order.indexOf('sdRemind') + 1 && order.indexOf('sdPay') === order.indexOf('sdDue') + 1, order.join(','));
    await p.screenshot({ path: OUT + '/fiche-credit.png' });
    await p.click('#sdRemind'); await p.waitForSelector('#rlSend', { timeout: 5000 });
    const wa = await p.getAttribute('#rlSend', 'href'); const prev = await p.textContent('.rl-preview');
    check('« Relancer » : message prêt avec le reste dû et le lien de paiement, WhatsApp vers le client', calls('prepare_unpaid_reminder').length === 1 && /10\s?000 FCFA/.test(prev) && /pay\.html\?t=/.test(prev)
      && wa.startsWith('https://wa.me/242') && decodeURIComponent(wa.split('text=')[1] || '') === prev, wa.slice(0, 60));
    await p.screenshot({ path: OUT + '/relance.png' });
    await p.click('#modalRoot [data-close]'); await p.waitForTimeout(300);
    await p.evaluate(id => window.MyraApp.openSaleDetail(id), S1.id); await p.waitForSelector('#sdDue'); await p.click('#sdDue'); await p.waitForSelector('#modalRoot [name=d]');
    await p.fill('#modalRoot [name=d]', isoDay(5)); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(1500);
    const due2 = flat(await p.evaluate(() => document.querySelector('#modalRoot .due-stat')?.innerText || ''));
    check('« Date promise » : enregistrée, la fiche se rouvre avec « Dans 5 j »', S1.payment_due_date === isoDay(5) && /Dans 5 j/.test(due2), due2);
    await p.evaluate(() => document.getElementById('modalRoot').innerHTML = '');
    await go(p, 'credit'); await p.waitForSelector('#crSales', { timeout: 8000 });
    const cr = await p.evaluate(() => [...document.querySelectorAll('#crSales tr[data-id]')].map(r => ({ id: r.dataset.id, t: r.innerText, pay: !!r.querySelector('[data-pay]'), rem: !!r.querySelector('[data-remind]') })));
    check('Crédit clients : « Ventes à encaisser » avec date promise, « Encaisser » et « Relancer »', [S1, S2, S3].every(s => cr.some(r => r.id === s.id)) && cr.find(r => r.id === S1.id).pay && cr.find(r => r.id === S1.id).rem && /1 relance|^1,|\b1, dernière/.test(cr.find(r => r.id === S1.id).t.replace(/\s+/g, ' ')), JSON.stringify(cr.map(r => r.t.replace(/\s+/g, ' ').slice(0, 90))));
    check('Client sans téléphone : pas de « Relancer » (signalé « sans téléphone »)', !cr.find(r => r.id === S3.id).rem && /sans téléphone/.test(cr.find(r => r.id === S3.id).t));
    await p.screenshot({ path: OUT + '/credit-clients.png', fullPage: true });
    await p.click(`#crSales tr[data-id="${S2.id}"] [data-pay]`); await p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 });
    const pf = await p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { s: f.elements.sale_id.value, a: f.elements.amount.value }; });
    check('« Encaisser » depuis la liste : encaissement habituel, vente et reste pré-remplis', pf.s === S2.id && pf.a === '6000', JSON.stringify(pf));
    await p.click('#cancelWorkflow').catch(() => {}); await p.waitForTimeout(300);
    S2.payment_due_date = TODAY;
    await go(p, 'dashboard'); await p.waitForTimeout(1500);
    const alert = flat(await p.evaluate(() => [...document.querySelectorAll('.ext-alert')].map(x => x.innerText).join(' | ')));
    check('Tableau de bord : alerte « vente à crédit à encaisser » (paiement promis aujourd’hui, pas les dates à venir)', /1 vente à crédit à encaisser : 6\s?000 FCFA/.test(digits(alert).replace(/(\d)FCFA/, '$1 FCFA').replace(/ventesà/, 'ventes à')) || (/1 vente à crédit à encaisser/.test(alert) && /6\s?000/.test(alert) && /Paiement promis aujourd’hui/.test(alert)), alert.slice(alert.indexOf('crédit') - 20, alert.indexOf('crédit') + 140));
    await p.evaluate(() => window.MyraApp.openSaleWorkflow()); await p.waitForSelector('#saleWorkflowForm', { timeout: 8000 }); await p.waitForTimeout(400);
    const hid = await p.evaluate(() => document.getElementById('dueField')?.hidden);
    await p.selectOption('#saleWorkflowForm [name=sale_type]', 'credit'); await p.waitForTimeout(200);
    const fld = await p.evaluate(() => { const i = document.querySelector('#dueField input'); return { hidden: document.getElementById('dueField').hidden, v: i.value, min: i.min }; });
    check('Nouvelle vente à crédit : « Paiement promis le » (7 jours par défaut), caché pour une vente comptant', hid === true && fld.hidden === false && fld.v === isoDay(7) && fld.min === TODAY, JSON.stringify(fld));
    await p.click('#cancelSale').catch(() => {}); await p.waitForTimeout(300);

    // ----- 3. Précommandes par fournée
    await go(p, 'preorders');
    check('Précommandes : écran vide expliqué, « Nouvelle fournée »', /Aucune fournée/.test(await p.textContent('#pageContent')) && !!(await p.$('#poNew')));
    await p.click('#poNew'); await p.waitForSelector('#modalRoot [name=title]', { timeout: 8000 });
    await p.fill('#modalRoot [name=title]', 'Fournée du samedi'); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(400);
    check('Fournée sans produit : refusée avant tout envoi', !calls('save_preorder_batch').length && /Cochez au moins un produit/.test(await toastTxt(p)));
    await p.check(`#modalRoot [name="p_${P0.id}"]`); await p.fill(`#modalRoot [name="c_${P0.id}"]`, '3'); await p.check(`#modalRoot [name="p_${P1.id}"]`);
    await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(1600);
    const sv = calls('save_preorder_batch')[0]?.[1] || {};
    check('Fournée créée : produits, places (3, sans limite), date à J+3, proposée dans la boutique', sv.p_title === 'Fournée du samedi' && sv.p_ready_date === isoDay(3) && sv.p_show === true
      && sv.p_items?.length === 2 && sv.p_items.find(i => i.product_id === P0.id)?.capacity === 3 && sv.p_items.find(i => i.product_id === P1.id)?.capacity === null, JSON.stringify(sv));
    const card = flat(await p.textContent('.po-batch'));
    check('Carte de la fournée : Réservé / Places / Reste, « Sans limite »', /Fournée du samedi/.test(card) && /Réservations ouvertes/.test(card) && /Sans limite/.test(card) && /Non limité/.test(card), card.slice(0, 200));
    const B = DB.preorder_batches[0];
    // Commande existante à rattacher (Saka x 2, à confirmer)
    const O1 = { id: uuid(), order_number: 'CMD-6301', customer_id: customers[3].id, status: 'confirmed', total: P0.sale_price * 2, subtotal: P0.sale_price * 2, discount: 0, delivery_fee: 0, created_at: new Date().toISOString(), order_date: new Date().toISOString(), preorder_batch_id: null, fulfillment: 'pickup', source: 'staff' };
    DB.customer_orders.unshift(O1); DB.customer_order_items.push({ id: uuid(), order_id: O1.id, product_id: P0.id, product_name: P0.name, unit: P0.unit, quantity: 2, unit_price: P0.sale_price, line_total: P0.sale_price * 2 });
    await p.click('.po-batch [data-act="attach"]'); await p.waitForSelector('#modalRoot select[name=o]', { timeout: 8000 });
    await p.selectOption('#modalRoot select[name=o]', O1.id); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(1600);
    const card2 = flat(await p.textContent('.po-batch'));
    check('« Rattacher une commande » : la réservation apparaît, réservé 2, reste 1', O1.preorder_batch_id === B.id && /Réservations \(1\)/.test(card2) && /CMD-6301/.test(card2), card2.slice(0, 260));
    // Trop de places : refus clair de la base
    const O2 = { ...O1, id: uuid(), order_number: 'CMD-6302', preorder_batch_id: null, status: 'draft' }; DB.customer_orders.unshift(O2);
    DB.customer_order_items.push({ id: uuid(), order_id: O2.id, product_id: P0.id, product_name: P0.name, unit: P0.unit, quantity: 2, unit_price: P0.sale_price, line_total: P0.sale_price * 2 });
    await p.click('.po-batch [data-act="attach"]'); await p.waitForSelector('#modalRoot select[name=o]'); await p.selectOption('#modalRoot select[name=o]', O2.id); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(800);
    check('Plus assez de places : refusé avec le message de la base, rien de rattaché', !O2.preorder_batch_id && /Plus assez de places/.test(await toastTxt(p)));
    await p.click('#modalRoot [data-close]').catch(() => {}); await p.waitForTimeout(200);
    await p.click('.po-batch [data-act="plan"]'); await p.waitForSelector(`#modalRoot [name="q_${P0.id}"]`);
    const q0 = await p.inputValue(`#modalRoot [name="q_${P0.id}"]`); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(800);
    const cp = calls('create_production_batches')[0]?.[1]?.p_items || [];
    check('« Préparer la production » : un lot planifié par produit réservé, quantité = réservations, la veille de la fournée', q0 === '2' && cp.length === 1 && cp[0].product_id === P0.id && cp[0].quantity === 2 && cp[0].date === isoDay(2) && /1 lot planifié/.test(await toastTxt(p)), JSON.stringify(cp));
    await p.screenshot({ path: OUT + '/precommandes.png', fullPage: true });
    await p.click('.po-batch [data-act="ready"]'); await confirmDlg(p); await p.waitForTimeout(1600);
    check('« Fournée prête » : réservations confirmées passées « prête », message préparé, fournée terminée', O1.status === 'ready' && B.status === 'ready' && /1 réservation prête, 1 message préparé/.test(await toastTxt(p)), await toastTxt(p));
    // Fournée du jour (équipe seulement) : alerte du tableau de bord
    DB.preorder_batches.push({ id: uuid(), title: 'Fournée du jour', ready_date: TODAY, closes_at: null, status: 'open', show_on_shop: false, notes: null, created_at: new Date().toISOString() });
    DB.preorder_batch_items.push({ batch_id: DB.preorder_batches[1].id, product_id: P2.id, capacity: null });
    await go(p, 'dashboard'); await p.waitForTimeout(1500);
    check('Tableau de bord : alerte « Fournée prévue aujourd’hui »', /Fournée « Fournée du jour » prévue aujourd’hui/.test(flat(await p.evaluate(() => [...document.querySelectorAll('.ext-alert')].map(x => x.innerText).join(' | ')))));

    // ----- 4. Produits : nouveau format, fiches à compléter
    const SRC = products[0]; Object.assign(SRC, { description: 'Feuilles de manioc pilées, cuites longuement avec du poisson salé et de l’huile de palme.', ingredients: 'Feuilles de manioc, poisson salé, huile de palme', allergens: 'Poisson', storage_instructions: 'Au frais', image_url: '/tests/e2e/fixtures/p0.png' });
    await go(p, 'products'); await p.evaluate(id => window.MyraApp.openRecordDetail('products', id), SRC.id); await p.waitForTimeout(800);
    check('Fiche produit : bouton « Dupliquer (nouveau format) »', !!(await p.$('#modalRoot [data-ext="p-dup"]')));
    await p.click('#modalRoot [data-ext="p-dup"]'); await p.waitForSelector('#modalRoot [name=sale_price]', { timeout: 8000 });
    const nb = products.length;
    await p.fill('#modalRoot [name=name]', SRC.name); await p.fill('#modalRoot [name=unit]', 'Pot 250 g'); await p.fill('#modalRoot [name=sale_price]', '2500'); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(500);
    check('Même nom que l’original : refusé, rien de créé', products.length === nb && /nom différent/.test(await toastTxt(p)));
    await p.fill('#modalRoot [name=name]', 'Saka-saka au poisson salé 250 g'); await p.click('#modalRoot button[type=submit]'); await p.waitForTimeout(1500);
    const made = products.find(x => x.name === 'Saka-saka au poisson salé 250 g');
    check('Nouveau format créé : prix saisi, stock 0, pas en vente par défaut, composition reprise', products.length === nb + 1 && made && made.sale_price === 2500 && made.stock_quantity === 0 && made.is_active === false
      && made.description === SRC.description && made.allergens === 'Poisson' && made.category_id === SRC.category_id && made.unit === 'Pot 250 g', JSON.stringify(made && { p: made.sale_price, s: made.stock_quantity, a: made.is_active }));
    check('Photo d’origine non reprise sans le demander (aucune photo copiée ni remplacée)', made && !made.image_url && SRC.image_url === '/tests/e2e/fixtures/p0.png');
    check('La fiche du nouveau format s’ouvre pour la compléter', !!(await p.$('#recordForm')));
    await p.evaluate(() => document.getElementById('modalRoot').innerHTML = '');
    await go(p, 'shop'); await p.waitForSelector('#shopChecklist', { timeout: 8000 });
    const ck = await p.evaluate(() => [...document.querySelectorAll('#shopChecklist .pp-row')].map(r => ({ id: r.dataset.id, miss: [...r.querySelectorAll('.pp-miss .tone')].map(x => x.textContent) })));
    const actives = products.filter(x => x.is_active).length;
    check('Boutique en ligne : « Fiches boutique à compléter », un produit en vente par ligne', ck.length === actives && ck.find(r => r.id === SRC.id)?.miss.join() === 'Complète' && ck.find(r => r.id === products[1].id)?.miss.includes('Photo'), `${ck.length}/${actives} ` + JSON.stringify(ck.slice(0, 2)));
    await p.screenshot({ path: OUT + '/fiches-boutique.png', fullPage: true });
    check('Aucune erreur JavaScript (propriétaire, ordinateur)', !R.e.length, R.e.join(' | '));
    await R.c.close();

    // ================= B. Droits par rôle
    const B2 = { id: uuid(), title: 'Fournée de Noël', ready_date: isoDay(10), closes_at: null, status: 'open', show_on_shop: true, notes: null, created_at: new Date().toISOString() };
    DB.preorder_batches.push(B2); DB.preorder_batch_items.push({ batch_id: B2.id, product_id: P0.id, capacity: 4 }, { batch_id: B2.id, product_id: P1.id, capacity: null });
    O2.preorder_batch_id = B2.id;
    R = await open('sales', { viewport: { width: 1280, height: 900 } }); p = R.p; await go(p, 'preorders');
    let st = await p.evaluate(() => ({ nw: !!document.getElementById('poNew'), book: !!document.querySelector('[data-act="book"]'), ready: !!document.querySelector('[data-act="ready"]'), people: !!document.querySelector('.po-order') }));
    check('Vendeur : réserve et voit les clients, ne crée pas de fournée et ne la marque pas prête', !st.nw && st.book && !st.ready && st.people, JSON.stringify(st));
    // « Nouvelle réservation » : la commande habituelle, limitée aux produits de la fournée et datée du jour de la fournée, puis rattachée
    await p.click(`.po-batch[data-batch="${B2.id}"] [data-act="book"]`); await p.waitForSelector('#orderForm', { timeout: 8000 }); await p.waitForTimeout(300);
    const of = await p.evaluate(() => ({ title: document.querySelector('#orderForm .modal-head h3')?.textContent, opts: [...document.querySelectorAll('#orderForm .oprod option')].map(o => o.value).filter(Boolean), date: document.querySelector('#orderForm [name=requested_delivery_at]').value }));
    check('« Nouvelle réservation » : commande habituelle titrée, seulement les produits de la fournée, date de la fournée', of.title === 'Réservation : Fournée de Noël' && of.opts.length === 2 && of.opts.includes(P0.id) && of.opts.includes(P1.id) && of.date === isoDay(10) + 'T12:00', JSON.stringify(of));
    await p.fill('#orderForm .cp-name', customers[4].full_name); await p.waitForTimeout(250);
    await p.selectOption('#orderForm .oprod', P1.id); await p.fill('#orderForm .oqty', '2');
    if (await p.$('#orderForm [name=delivery_address]')) await p.fill('#orderForm [name=delivery_address]', 'Rue 12, Poto-Poto');
    const nOrd = DB.customer_orders.length; await p.evaluate(() => document.getElementById('orderForm').requestSubmit()); await p.waitForTimeout(2000);
    const booked = DB.customer_orders.find(o => o.preorder_batch_id === B2.id && o.customer_id === customers[4].id);
    const at = calls('attach_order_to_preorder').filter(x => x[1].p_batch === B2.id);
    check('Réservation enregistrée puis rattachée à la fournée', DB.customer_orders.length === nOrd + 1 && !!booked && at.length === 1 && at[0][1].p_order === booked.id && /rattachée à « Fournée de Noël »/.test(await toastTxt(p)), JSON.stringify({ n: DB.customer_orders.length - nOrd, at: at.length, t: (await toastTxt(p)).slice(-120) }));
    check('Après la réservation, l’écran Précommandes est à jour', await p.evaluate(() => window.MyraApp.state.page) === 'preorders' && /Réservations \(2\)/.test(flat(await p.textContent(`.po-batch[data-batch="${B2.id}"]`))));
    await p.evaluate(id => window.MyraApp.openRecordDetail('products', id), products[1].id).catch(() => {}); await p.waitForTimeout(600);
    check('Vendeur : pas de « Dupliquer (nouveau format) »', !(await p.$('#modalRoot [data-ext="p-dup"]')));
    check('Aucune erreur JavaScript (vendeur)', !R.e.length, R.e.join(' | ')); await R.c.close();
    R = await open('stock_manager', { viewport: { width: 1280, height: 900 } }); p = R.p; await go(p, 'preorders');
    st = await p.evaluate(() => ({ nw: !!document.getElementById('poNew'), book: !!document.querySelector('[data-act="book"]'), ready: !!document.querySelector('[data-act="ready"]'), people: !!document.querySelector('.po-order'), txt: document.querySelector('.po-batch')?.innerText || '' }));
    check('Production : crée et marque prête, voit les quantités mais pas les coordonnées des clients', st.nw && !st.book && st.ready && !st.people && /réservation\(s\)/.test(st.txt), JSON.stringify({ ...st, txt: '' }));
    check('Aucune erreur JavaScript (production)', !R.e.length, R.e.join(' | ')); await R.c.close();
    R = await open('accountant', { viewport: { width: 1280, height: 900 } }); p = R.p;
    check('Comptable : pas d’écran Précommandes dans le menu', !(await navIds(p)).includes('preorders'));
    await R.c.close();

    // ================= C. Téléphone (390 px)
    R = await open('owner', devices['iPhone 13']); p = R.p;
    for (const pg of ['preorders', 'credit']) { await go(p, pg); const ov = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); check(`Téléphone : écran « ${pg} » sans défilement horizontal`, ov <= 0, String(ov)); await p.screenshot({ path: OUT + `/mobile-${pg}.png`, fullPage: true }); }
    await p.click('#bnMenu').catch(() => {}); await p.waitForTimeout(500);
    check('Téléphone : « Personnaliser le menu » dans le menu', await p.isVisible('#navCustom'));
    check('Aucune erreur JavaScript (téléphone)', !R.e.length, R.e.join(' | ')); await R.c.close();

    // ================= D. Boutique en ligne
    const ctx = await b.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' }); await setup(ctx, 'visitor'); await routes(ctx);
    const page = await ctx.newPage(); const berr = []; page.on('pageerror', e => berr.push(e.message));
    await page.goto(base + 'boutique.html'); await page.waitForTimeout(2000);
    const ban = flat(await page.evaluate(() => document.getElementById('preBanner')?.innerText || ''));
    check('Boutique : bandeau « Prochaine fournée » (titre, date, places restantes)', /Prochaine fournée : Fournée de Noël, prête le/.test(ban) && ban.includes(isoDay(10).split('-').reverse().join('/')) && /plus que 2/.test(ban), ban);
    check('Fournée réservée à l’équipe ou terminée : absente de la boutique', !/Fournée du jour|Fournée du samedi/.test(ban));
    await page.click(`#grid [data-add="${P0.id}"]`); await page.waitForTimeout(300);
    await page.click('#cartBar'); await page.waitForTimeout(300); await page.click('#toCheckout'); await page.waitForTimeout(400);
    check('Commande : choix « Réserver sur une fournée » proposé (le panier tient dans la fournée)', !!(await page.$('select[name=batch]')) && (await page.$$eval('select[name=batch] option', o => o.map(x => x.value))).includes(B2.id));
    await zone1(page); await step(page, 'info');
    await page.selectOption('select[name=batch]', B2.id); await page.waitForTimeout(200);
    const dt = await page.evaluate(() => { const d = document.querySelector('#orderForm [name=date]'); return d ? { v: d.value, ro: d.readOnly } : null; });
    check('Fournée choisie : la date de la commande est celle de la fournée (non modifiable)', !dt || (dt.v === isoDay(10) && dt.ro), JSON.stringify(dt));
    await page.fill('[name=name]', 'Grâce Test'); await page.fill('[name=phone]', '+242 ' + customers[1].phone); await page.fill('[name=address]', '12 rue de la Paix').catch(() => {});
    await step(page, 'recap'); const recap = flat(await page.textContent('#ckSum').catch(() => ''));
    check('Récapitulatif : ligne « Précommande »', /Précommande/.test(recap) && /Fournée de Noël/.test(recap), recap.slice(0, 200));
    await send(page); await page.waitForTimeout(1800);
    const placed = DB.customer_orders.find(o => o.preorder_batch_id === B2.id && o.order_number.startsWith('WEB-'));
    const ap = calls('attach_public_preorder');
    check('Commande envoyée puis rattachée à la fournée (numéro + téléphone, places revérifiées par la base)', ap.length === 1 && ap[0][1].p_batch === B2.id && !!placed, JSON.stringify(ap.map(x => x[1])));
    const done = flat(await page.evaluate(() => document.querySelector('.ok')?.innerText || ''));
    check('Écran de fin : « Précommande réservée sur Fournée de Noël »', /Précommande réservée sur Fournée de Noël/.test(done), done.slice(0, 200));
    await page.screenshot({ path: OUT + '/boutique-precommande.png', fullPage: true });
    await page.click('.ok [data-close]').catch(() => {}); await page.waitForTimeout(800);
    for (let i = 0; i < 3; i++) await page.click(`#grid [data-add="${P0.id}"]`);
    await page.waitForTimeout(300); await page.click('#cartBar'); await page.waitForTimeout(300); await page.click('#toCheckout'); await page.waitForTimeout(400);
    check('Panier plus grand que les places restantes : la fournée n’est pas proposée', !(await page.$('select[name=batch]')));
    check('Boutique : pas de défilement horizontal, aucune erreur JavaScript', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && !berr.length, berr.join(' | '));
    await ctx.close();
    DB.preorder_batches.forEach(x => { x.status = 'cancelled'; });
    const c2 = await b.newContext({ viewport: { width: 1366, height: 860 }, serviceWorkers: 'block' }); await setup(c2, 'visitor'); await routes(c2);
    const p2 = await c2.newPage(); const e2 = []; p2.on('pageerror', e => e2.push(e.message)); await p2.goto(base + 'boutique.html'); await p2.waitForTimeout(1800);
    check('Aucune fournée ouverte : pas de bandeau, boutique inchangée', !(await p2.$('#preBanner')) && (await p2.$$('#grid .card')).length > 0 && !e2.length, e2.join(' | '));
    await c2.close();
  } catch (e) { check('Exécution sans exception', false, e.stack); }
  await b.close(); srv.close();
  for (const r of results) console.log(r[0], r[1], r[2] ? '\n      ' + String(r[2]).slice(0, 400) : '');
  const ok = results.filter(r => r[0] === 'OK ').length; console.log(`\n${ok}/${results.length} vérifications réussies`);
  process.exit(ok === results.length ? 0 : 1);
});
