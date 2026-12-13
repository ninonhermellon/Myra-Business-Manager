// Tests V58 : encaisser une vente à crédit (« payer plus tard ») quand le client vient régler.
// - Fiche de la vente : bouton « Encaisser <reste> » (action principale) qui ouvre l'encaissement habituel,
//   vente et montant déjà remplis ; la fiche se rouvre à jour (« Payée » ou nouveau reste).
// - Liste des ventes : toucher la ligne ouvre la fiche avec « Encaisser » ; après l'encaissement la liste est à jour.
// - Droits : mêmes rôles que la fonction register_sale_payment et même règle que « + → Encaissement » (rubrique Finances).
// La fonction register_sale_payment de la base simulée reproduit les contrôles de la vraie (statut, reste, clé d'idempotence).
// Aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,customers,sales,PROFILE};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, customers, sales, PROFILE } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v58'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = s => String(s || '').replace(/[\s  ]+/g, ' ').trim();
const digits = s => String(s || '').replace(/[\s  ]/g, '');

// Ventes à crédit de test, comme VTE-20261124-550F0F : confirmées, rien d'encaissé
const model = sales.find(s => s.status === 'confirmed');
const mk = (n, total) => ({ ...model, id: `aaaaaaaa-0000-4000-8000-00000000580${n}`, sale_number: `VTE-20261211-TEST5${n}`, status: 'confirmed', subtotal: total, discount: 0, total, amount_paid: 0, shipping_fee: 0,
  customer_id: customers[0].id, sale_date: new Date().toISOString(), created_at: new Date(Date.now() + n * 1000).toISOString(), receipt_token: String(n).repeat(32) });
const C1 = mk(1, 1500), C2 = mk(2, 9000), C3 = mk(3, 4500);
sales.unshift(C1, C2, C3);
check('Banc d’essai : ventes et paiements partagés avec la base simulée', DB.sales === sales && Array.isArray(DB.payments));

// register_sale_payment : mêmes contrôles que la fonction de la base (statut, montant, reste, double envoi)
const PAYLOG = [];
async function payRoute(ctx) {
  await ctx.route(/\/rest\/v1\/rpc\/register_sale_payment/, route => {
    const a = JSON.parse(route.request().postData() || '{}'); PAYLOG.push(a);
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const dup = DB.payments.find(p => p.idempotency_key && p.idempotency_key === a.p_idempotency_key);
    if (dup) return json(200, { success: true, duplicate_request: true, payment_id: dup.id });
    const s = sales.find(x => x.id === a.p_sale_id); if (!s) return json(400, { message: 'Vente introuvable' });
    if (!['confirmed', 'partially_paid'].includes(s.status)) return json(400, { message: 'Le paiement est impossible pour une vente au statut ' + s.status });
    if (!(a.p_amount > 0)) return json(400, { message: 'Le montant du paiement doit être supérieur à zéro' });
    if (a.p_amount > s.total - s.amount_paid) return json(400, { message: 'Le paiement dépasse le solde restant : ' + (s.total - s.amount_paid) });
    const id = require('crypto').randomUUID(), now = new Date().toISOString();
    DB.payments.unshift({ id, sale_id: s.id, amount: a.p_amount, payment_method: a.p_payment_method, direction: 'incoming', payment_date: now, reference: a.p_reference, notes: a.p_notes, idempotency_key: a.p_idempotency_key, cash_account_id: a.p_cash_account_id, created_at: now });
    s.amount_paid += a.p_amount; s.status = s.amount_paid >= s.total ? 'paid' : 'partially_paid';
    return json(200, { success: true, duplicate_request: false, payment_id: id, sale_id: s.id, amount_paid: s.amount_paid, remaining_balance: s.total - s.amount_paid });
  });
}

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const open = async (role, dev) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true); await payRoute(c);
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const p = await c.newPage(); const e = []; p.on('pageerror', x => e.push(x.message)); p.on('dialog', d => d.accept());
    await p.goto(base); await p.waitForTimeout(2500); return { c, p, e }; };
  const detail = async (p, id) => { await p.evaluate(id => window.MyraApp.openSaleDetail(id), id); await p.waitForSelector('#closeSaleDetail2', { timeout: 8000 }); await p.waitForTimeout(300); };
  const foot = p => p.evaluate(() => [...document.querySelectorAll('#modalRoot .modal-foot button')].map(x => ({ id: x.id, cls: x.className, txt: x.innerText.trim() })));
  const toastTxt = p => p.evaluate(() => document.getElementById('toastRoot')?.innerText || '');
  try {
    // ================= 1. Propriétaire sur ordinateur : fiche de la vente
    let R = await open('owner', { viewport: { width: 1280, height: 900 } }); const { p } = R;
    await p.evaluate(() => window.MyraApp.navigate('sales')); await p.waitForTimeout(1500);
    await detail(p, C1.id);
    let f = await foot(p); const pay = f.find(x => x.id === 'sdPay');
    check('Fiche d’une vente à crédit : bouton « Encaisser » avec le reste à payer', !!pay && /Encaisser/.test(pay.txt) && /1500/.test(digits(pay.txt)) && /\bprimary\b/.test(pay.cls), JSON.stringify(pay));
    const inv = f.find(x => x.id === 'saleDetailInvoice');
    check('La facture reste disponible (bouton secondaire tant qu’il reste à payer)', !!inv && /\blight\b/.test(inv.cls) && !/\bprimary\b/.test(inv.cls));
    check('Les autres boutons de la fiche sont conservés (bon de commande, reçu, retour, lien de paiement, supprimer, fermer)', ['sdSlip', 'sdShare', 'sdReturn', 'sdPayLink', 'sdDelete', 'closeSaleDetail2'].every(id => f.some(x => x.id === id)), f.map(x => x.id).join(', '));
    await p.screenshot({ path: OUT + '/fiche-ordinateur.png' });

    await p.click('#sdPay'); await p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 });
    let form = await p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { sale: f.elements.sale_id.value, amount: f.elements.amount.value, opt: f.elements.sale_id.selectedOptions[0]?.textContent || '' }; });
    check('« Encaisser » ouvre l’encaissement avec la vente et tout le reste à payer déjà remplis', form.sale === C1.id && form.amount === '1500' && /TEST51/.test(form.opt), JSON.stringify(form));
    await p.screenshot({ path: OUT + '/encaissement-ordinateur.png' });

    await p.fill('#paymentWorkflowForm [name=amount]', '2000'); await p.click('#paymentWorkflowForm [type=submit]'); await p.waitForTimeout(500);
    check('Montant supérieur au reste : refusé avant tout envoi', PAYLOG.length === 0 && /dépasse le reste/.test(await toastTxt(p)) && !!(await p.$('#paymentWorkflowForm')));

    await p.fill('#paymentWorkflowForm [name=amount]', '500'); await p.selectOption('#paymentWorkflowForm [name=payment_method]', 'cash');
    await p.click('#paymentWorkflowForm [type=submit]'); await p.waitForSelector('#closeSaleDetail2', { timeout: 8000 }); await p.waitForTimeout(800);
    f = await foot(p);
    const body1 = flat(await p.textContent('#modalRoot'));
    check('Paiement partiel : enregistré une fois, la fiche se rouvre avec le nouveau reste (« Encaisser 1 000 »)', PAYLOG.length === 1 && PAYLOG[0].p_sale_id === C1.id && PAYLOG[0].p_amount === 500 && C1.status === 'partially_paid'
      && /1000/.test(digits(f.find(x => x.id === 'sdPay')?.txt)) && /Encaissements \(1\)/.test(body1), JSON.stringify({ n: PAYLOG.length, st: C1.status, pay: f.find(x => x.id === 'sdPay')?.txt }));

    await p.click('#sdPay'); await p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 });
    form = await p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { sale: f.elements.sale_id.value, amount: f.elements.amount.value }; });
    check('Deuxième passage : le montant proposé est le nouveau reste (1 000)', form.sale === C1.id && form.amount === '1000', JSON.stringify(form));
    await p.selectOption('#paymentWorkflowForm [name=payment_method]', 'mtn_momo');
    await p.click('#paymentWorkflowForm [type=submit]'); await p.waitForSelector('#closeSaleDetail2', { timeout: 8000 }); await p.waitForTimeout(800);
    f = await foot(p); const body2 = flat(await p.textContent('#modalRoot'));
    check('Solde réglé : la vente passe à « Payée », le bouton « Encaisser » disparaît et la facture redevient l’action principale', C1.status === 'paid' && C1.amount_paid === 1500 && !f.some(x => x.id === 'sdPay')
      && /\bprimary\b/.test(f.find(x => x.id === 'saleDetailInvoice')?.cls || '') && /Encaissements \(2\)/.test(body2), JSON.stringify({ st: C1.status, ids: f.map(x => x.id) }));
    check('Deux encaissements distincts (clés d’idempotence différentes), mode de paiement transmis', PAYLOG.length === 2 && PAYLOG[0].p_idempotency_key !== PAYLOG[1].p_idempotency_key
      && /^[0-9a-f-]{36}$/.test(PAYLOG[1].p_idempotency_key) && PAYLOG[1].p_payment_method === 'mtn_momo' && PAYLOG[1].p_amount === 1000);
    await p.screenshot({ path: OUT + '/fiche-payee-ordinateur.png' });
    await p.click('#closeSaleDetail2'); await p.waitForTimeout(1200);
    const listState = await p.evaluate(id => ({ page: window.MyraApp.state.page, title: document.getElementById('pageTitle')?.textContent, row: document.querySelector(`#tableRows tr[data-id="${id}"]`)?.innerText || '' }), C1.id);
    check('Après l’encaissement, l’écran Ventes reste affiché et à jour (la vente y apparaît « Payée »)', listState.page === 'sales' && listState.title === 'Ventes' && /TEST51/.test(listState.row) && /Payée/.test(listState.row), JSON.stringify(listState));

    // ================= 2. Depuis la liste des ventes : toucher la ligne ouvre la fiche, avec « Encaisser »
    await p.click(`#tableRows tr[data-id="${C2.id}"]`); await p.waitForSelector('#sdPay', { timeout: 8000 });
    check('Liste des ventes : la ligne d’une vente à crédit ouvre sa fiche avec « Encaisser 9 000 »', /9000/.test(digits(await p.textContent('#sdPay'))));
    await p.click('#sdPay'); await p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 });
    form = await p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { sale: f.elements.sale_id.value, amount: f.elements.amount.value }; });
    check('Encaissement pré-rempli (vente et reste de 9 000)', form.sale === C2.id && form.amount === '9000', JSON.stringify(form));
    await p.click('#paymentWorkflowForm [type=submit]'); await p.waitForSelector('#closeSaleDetail2', { timeout: 8000 }); await p.waitForTimeout(800);
    const st2 = flat(await p.evaluate(() => document.querySelector('#modalRoot .customer-stats').innerText));
    check('Fiche rouverte : statut « Payée », reste à payer 0', C2.status === 'paid' && /Payée/.test(st2) && /Reste à payer 0 FCFA/.test(st2) && !(await p.$('#sdPay')), st2);
    await p.click('#closeSaleDetail2'); await p.waitForTimeout(1200);
    const row2 = flat(await p.evaluate(id => document.querySelector(`#tableRows tr[data-id="${id}"]`)?.innerText || '', C2.id));
    check('Liste des ventes rafraîchie : la vente apparaît « Payée »', /Payée/.test(row2), row2);
    const noPay = [];
    for (const s of [sales.find(x => x.status === 'paid' && x.id !== C1.id && x.id !== C2.id), sales.find(x => x.status === 'draft')].filter(Boolean)) { await detail(p, s.id); if (await p.$('#sdPay')) noPay.push(s.sale_number); await p.click('#closeSaleDetail2'); await p.waitForTimeout(200); }
    check('Pas de bouton « Encaisser » sur une vente payée ni sur un brouillon', !noPay.length, noPay.join(', '));

    // ================= 3. Vente déjà réglée entre-temps : pas de second encaissement
    const before = PAYLOG.length;
    await p.evaluate(id => window.MyraApp.openPaymentWorkflow({ saleId: id }), C1.id); await p.waitForTimeout(1200);
    check('Vente déjà réglée : message clair, aucun formulaire ni envoi', !(await p.$('#paymentWorkflowForm')) && /plus de reste à payer/.test(await toastTxt(p)) && PAYLOG.length === before);
    // L'encaissement ouvert sans vente (menu Paiements, « + ») reste inchangé
    await p.evaluate(() => window.MyraApp.openPaymentWorkflow()); await p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 });
    form = await p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { sale: f.elements.sale_id.value, amount: f.elements.amount.value }; });
    check('Encaissement sans vente choisie (menu Paiements, « + ») : inchangé, rien de pré-rempli', form.sale === '' && form.amount === '', JSON.stringify(form));
    await p.click('#cancelWorkflow');
    check('Propriétaire : aucune erreur JavaScript', !R.e.length, R.e.join(' | ')); await R.c.close();

    // ================= 4. Droits par rôle (base simulée : vendeur sans la rubrique Finances, gérant avec)
    for (const [role, label, expect] of [['sales', 'Vendeur', false], ['manager', 'Gérant', true], ['accountant', 'Comptable', true], ['employee', 'Employé', false]]) {
      R = await open(role, { viewport: { width: 1280, height: 900 } });
      await detail(R.p, C3.id); f = await foot(R.p);
      const has = f.some(x => x.id === 'sdPay');
      check(`${label} : bouton « Encaisser » ${expect ? 'présent' : 'absent'} (même règle que « + → Encaissement »)`, has === expect, f.map(x => x.id).join(', '));
      if (!expect) check(`${label} : la facture reste l’action principale`, /\bprimary\b/.test(f.find(x => x.id === 'saleDetailInvoice')?.cls || ''));
      check(`${label} : aucune erreur JavaScript`, !R.e.length, R.e.join(' | ')); await R.c.close();
    }

    // ================= 5. Téléphone (comme la capture de la propriétaire)
    R = await open('owner', devices['Pixel 7']);
    await R.p.evaluate(() => window.MyraApp.navigate('sales')); await R.p.waitForTimeout(1200);
    await detail(R.p, C3.id);
    const geo = await R.p.evaluate(() => { const r = id => document.getElementById(id)?.getBoundingClientRect(); const ft = document.querySelector('#modalRoot .modal-foot').getBoundingClientRect(); const pay = r('sdPay'), slip = r('sdSlip'), inv = r('saleDetailInvoice'), close = r('closeSaleDetail2');
      return { pay: pay && [Math.round(pay.top), Math.round(pay.width), Math.round(pay.bottom)], foot: [Math.round(ft.width), Math.round(ft.bottom)], slip: slip && Math.round(slip.top), inv: inv && [Math.round(inv.top), Math.round(inv.width)], close: close && Math.round(close.top), vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth }; });
    check('Téléphone : « Encaisser » en haut des boutons, sur toute la largeur', geo.pay && geo.pay[0] < geo.slip && geo.pay[1] > geo.foot[0] * 0.85, JSON.stringify(geo));
    check('Téléphone : facture à côté du bon de commande, « Fermer » en dernier, tout visible à l’écran, aucun débordement', geo.inv && geo.inv[0] === geo.slip && geo.close >= geo.inv[0] && geo.foot[1] <= geo.vh + 1 && geo.over <= 0, JSON.stringify(geo));
    await R.p.screenshot({ path: OUT + '/fiche-telephone.png' });
    await R.p.click('#sdPay'); await R.p.waitForSelector('#paymentWorkflowForm', { timeout: 8000 }); await R.p.waitForTimeout(300);
    form = await R.p.evaluate(() => { const f = document.getElementById('paymentWorkflowForm'); return { sale: f.elements.sale_id.value, amount: f.elements.amount.value }; });
    check('Téléphone : encaissement pré-rempli (4 500)', form.sale === C3.id && form.amount === '4500', JSON.stringify(form));
    await R.p.screenshot({ path: OUT + '/encaissement-telephone.png' });
    await R.p.click('#paymentWorkflowForm [type=submit]'); await R.p.waitForSelector('#closeSaleDetail2', { timeout: 8000 }); await R.p.waitForTimeout(800);
    f = await foot(R.p);
    check('Téléphone : vente réglée, la fiche se rouvre sans bouton « Encaisser »', C3.status === 'paid' && !f.some(x => x.id === 'sdPay'), C3.status);
    await R.p.screenshot({ path: OUT + '/fiche-payee-telephone.png' });
    check('Téléphone : aucune erreur JavaScript', !R.e.length, R.e.join(' | ')); await R.c.close();

    // ================= 6. Fichiers
    const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    check('Encaissement : toujours par la fonction sécurisée register_sale_payment avec une clé d’idempotence (aucune écriture directe)', /rpc\('register_sale_payment'/.test(app) && !/from\('payments'\)\.(insert|update|upsert)/.test(app) && !/from\('sales'\)\.update\(\{[^}]*amount_paid/.test(app));
    { const v = /myra-manager-shell-v(\d+)/.exec(sw)?.[1]; check('Mise à jour de l’application : cache du service worker renouvelé (v47 ou plus récent, même numéro pour les deux caches)', Number(v) >= 47 && new RegExp('myra-manager-runtime-v' + v + "'").test(sw), 'v' + v); }
  } catch (e) { check('Déroulement du test', false, e.stack); }
  console.log(results.map(r => r.join(' — ')).join('\n'));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`\n${results.length - ko}/${results.length} vérifications réussies`);
  await b.close(); srv.close(); process.exit(ko ? 1 : 0);
});
