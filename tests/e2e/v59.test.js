// Tests V59 : devis à lignes de produits (base V61).
// - Éditeur : prix du catalogue pré-rempli, remise par ligne et remise globale, totaux en direct, contrôles avant envoi.
// - Enregistrement : en-tête + lignes ; modification : les lignes sont remplacées ; devis transformé : plus modifiable.
// - Fiche : « Imprimer le devis » (gabarit unique) et « Transformer en vente » (fonction convert_quote_to_sale simulée
//   avec les mêmes contrôles que la vraie : statut, lignes, rôle).
// - Droits, téléphone, aucune erreur JavaScript. Aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,customers,sales,products,PROFILE};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, customers, sales, products, PROFILE } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v59'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const digits = s => String(s || '').replace(/[\s  ]/g, '');
DB.quotes = []; DB.quote_items = []; DB.sale_items = DB.sale_items || [];
const P1 = products[0], P2 = products[1];
const lt = l => Math.round((l.quantity * l.unit_price - (l.discount || 0)) * 100) / 100;
// Mêmes règles que les déclencheurs V61 : total de ligne, puis sous-total / total du devis
const recompute = qid => { const q = DB.quotes.find(x => x.id === qid); if (!q) return; const st = DB.quote_items.filter(i => i.quote_id === qid).reduce((n, i) => n + i.line_total, 0); q.subtotal = st; q.total = Math.max(0, st - (q.discount || 0)); };
const RPCLOG = [];

async function routes(ctx) {
  await ctx.route(/\/rest\/v1\/quote_items/, async route => {
    const req = route.request(); const u = new URL(req.url());
    if (req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '[]'); const list = (Array.isArray(body) ? body : [body]).map(r => ({ id: require('crypto').randomUUID(), discount: 0, ...r }));
      if (list.some(r => lt(r) < 0)) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'La remise d\'une ligne ne peut pas dépasser son montant.' }) });
      list.forEach(r => { r.line_total = lt(r); DB.quote_items.push(r); }); [...new Set(list.map(r => r.quote_id))].forEach(recompute);
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify(list) });
    }
    if (req.method() === 'DELETE') { const qid = (u.searchParams.get('quote_id') || '').replace('eq.', ''); DB.quote_items = DB.quote_items.filter(i => i.quote_id !== qid); recompute(qid); return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }); }
    const qid = (u.searchParams.get('quote_id') || '').replace('eq.', ''); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DB.quote_items.filter(i => i.quote_id === qid)) });
  });
  await ctx.route(/\/rest\/v1\/quotes\?/, async route => {
    const req = route.request(); const u = new URL(req.url()); const sel = u.searchParams.get('select') || '';
    if (req.method() === 'GET' && /quote_items\(/.test(sel)) {
      const q = DB.quotes.find(x => x.id === (u.searchParams.get('id') || '').replace('eq.', ''));
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...q, customers: customers.find(c => c.id === q.customer_id) || null, quote_items: DB.quote_items.filter(i => i.quote_id === q.id).map(i => ({ ...i, products: products.find(p => p.id === i.product_id) })) }) });
    }
    if (req.method() === 'PATCH') { const id = (u.searchParams.get('id') || '').replace('eq.', ''); const q = DB.quotes.find(x => x.id === id); Object.assign(q, JSON.parse(req.postData() || '{}')); recompute(id); return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }); }
    return route.fallback();
  });
  await ctx.route(/\/rest\/v1\/rpc\/convert_quote_to_sale/, route => {
    const a = JSON.parse(route.request().postData() || '{}'); RPCLOG.push(a);
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (!['owner', 'admin', 'manager', 'sales'].includes(PROFILE.role)) return json(400, { message: 'Accès refusé.' });
    const q = DB.quotes.find(x => x.id === a.p_quote_id); if (!q) return json(400, { message: 'Devis introuvable.' });
    if (!['draft', 'sent', 'accepted'].includes(q.status)) return json(400, { message: 'Ce devis ne peut plus être transformé (statut : ' + q.status + ').' });
    const items = DB.quote_items.filter(i => i.quote_id === q.id); if (!items.length) return json(400, { message: 'Le devis ne contient aucune ligne.' });
    const id = require('crypto').randomUUID(), num = 'VTE-20261211-' + id.slice(0, 6).toUpperCase(), now = new Date().toISOString();
    sales.unshift({ id, sale_number: num, customer_id: q.customer_id, status: 'draft', subtotal: q.subtotal, discount: q.discount, total: q.total, amount_paid: 0, shipping_fee: 0, notes: 'Issue du devis ' + q.quote_number, sale_date: now, created_at: now, receipt_token: 'f'.repeat(32) });
    items.forEach(i => DB.sale_items.push({ id: require('crypto').randomUUID(), sale_id: id, product_id: i.product_id, quantity: i.quantity, unit_price: i.unit_price, discount: i.discount, line_total: i.line_total }));
    Object.assign(q, { status: 'converted', converted_sale_id: id });
    return json(200, { sale_id: id, sale_number: num });
  });
}

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const open = async (role, dev) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true); await routes(c);
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const p = await c.newPage(); const e = []; p.on('pageerror', x => e.push(x.message)); p.on('dialog', d => d.accept());
    await p.goto(base); await p.waitForTimeout(2500);
    if (await p.$('#mfaLater')) { await p.click('#mfaLater'); await p.waitForTimeout(200); }   // rappel « validation en deux étapes » du propriétaire : « Plus tard »
    return { c, p, e }; };
  const toastTxt = p => p.evaluate(() => document.getElementById('toastRoot')?.innerText || '');
  // « Enregistrer » : le message précédent reste affiché tant que la souris le survole et couvre le bas de la fenêtre ; on le ferme d'abord
  const saveQ = async p => { await p.evaluate(() => document.querySelectorAll('#toastRoot .toast-close').forEach(b => b.click())); await p.waitForTimeout(250); await p.click('#qSave'); };
  const totals = p => p.evaluate(() => ({ sub: document.getElementById('qSub')?.textContent, disc: document.getElementById('qDisc')?.textContent, total: document.getElementById('qTotal')?.textContent }));
  const frameDoc = async p => { await p.waitForTimeout(1300); return p.frames().find(fr => fr !== p.mainFrame() && fr.url() === 'about:blank' && fr.parentFrame()); };
  const confirmDlg = async p => { await p.waitForSelector('[data-dlg]', { timeout: 5000 }); await p.click('[data-dlg]:not([data-dlg="cancel"])'); };
  try {
    // ================= 1. Propriétaire, ordinateur : nouveau devis
    let R = await open('owner', { viewport: { width: 1280, height: 900 } }); const { p } = R;
    await p.evaluate(() => window.MyraApp.navigate('quotes')); await p.waitForTimeout(1500);
    await p.click('#addBtn'); await p.waitForSelector('#qLines .quote-line', { timeout: 8000 });
    const first = await p.evaluate(() => { const l = document.querySelector('.quote-line'); return { prod: l.querySelector('.q-product').value, price: l.querySelector('.q-price').value, legacy: !!document.getElementById('recordForm') }; });
    const firstProd = products.find(x => x.id === first.prod);
    check('« Ajouter » ouvre l’éditeur de devis à lignes (plus le formulaire à montants tapés à la main)', !first.legacy && !!firstProd, JSON.stringify(first));
    check('Prix du catalogue pré-rempli sur la ligne', firstProd && Number(first.price) === Number(firstProd.sale_price), first.price + ' / ' + firstProd?.sale_price);
    await p.selectOption('.quote-line:nth-child(1) .q-product', P1.id); await p.fill('.quote-line:nth-child(1) .q-qty', '3');
    await p.click('#qAddLine'); await p.selectOption('.quote-line:nth-child(2) .q-product', P2.id);
    const price2 = await p.inputValue('.quote-line:nth-child(2) .q-price');
    check('Changer de produit remet le prix de ce produit', Number(price2) === Number(P2.sale_price), price2);
    await p.fill('.quote-line:nth-child(2) .q-qty', '2'); await p.fill('.quote-line:nth-child(2) .q-disc', '100');
    const sub = 3 * P1.sale_price + 2 * P2.sale_price - 100;
    // Remise globale supérieure au sous-total : refusée avant tout envoi
    await p.fill('input[name="discount"]', String(sub + 1)); const before = DB.quotes.length;
    await saveQ(p); await p.waitForTimeout(700);
    check('Remise globale plus grande que le sous-total : refusée avant envoi', DB.quotes.length === before && /remise globale/i.test(await toastTxt(p)));
    await p.fill('input[name="discount"]', '500');
    let t = await totals(p);
    check('Totaux en direct : sous-total, remise, total', digits(t.sub).includes(String(sub)) && digits(t.disc).includes('500') && digits(t.total).includes(String(sub - 500)), JSON.stringify(t));
    await p.selectOption('select[name="customer_id"]', customers[0].id);
    await p.screenshot({ path: OUT + '/editeur-ordinateur.png' });
    await saveQ(p); await p.waitForTimeout(1500);
    const q = DB.quotes[DB.quotes.length - 1]; const qi = q ? DB.quote_items.filter(i => i.quote_id === q.id) : [];
    check('Devis enregistré : en-tête et 2 lignes', !!q && qi.length === 2, JSON.stringify(q));
    check('Numéro automatique DEV-AAAAMMJJ-XXXX, statut brouillon, client', q && /^DEV-\d{8}-[0-9A-F]{4}$/.test(q.quote_number) && q.status === 'draft' && q.customer_id === customers[0].id, q?.quote_number);
    check('Totaux du devis = lignes − remise (comme la base)', q && q.subtotal === sub && q.total === sub - 500 && q.discount === 500, `${q?.subtotal} / ${q?.total}`);
    check('Fenêtre fermée et message de confirmation', !(await p.$('#qLines')) && /enregistré/i.test(await toastTxt(p)));

    // ================= 2. Modification : lignes rechargées puis remplacées
    await p.evaluate(qq => window.MyraApp.openForm('quotes', qq), { ...q }); await p.waitForSelector('#qLines .quote-line', { timeout: 8000 });
    const loaded = await p.$$eval('.quote-line', ls => ls.map(l => ({ prod: l.querySelector('.q-product').value, qty: l.querySelector('.q-qty').value, disc: l.querySelector('.q-disc').value })));
    check('Modifier : les 2 lignes du devis sont rechargées', loaded.length === 2 && loaded[0].qty === '3' && loaded[1].disc === '100', JSON.stringify(loaded));
    await p.fill('.quote-line:nth-child(1) .q-qty', '5'); await saveQ(p); await p.waitForTimeout(1500);
    const qi2 = DB.quote_items.filter(i => i.quote_id === q.id);
    check('Modifier : lignes remplacées (toujours 2), nouvelle quantité, totaux recalculés', qi2.length === 2 && qi2.some(i => i.quantity === 5) && q.total === 5 * P1.sale_price + 2 * P2.sale_price - 100 - 500, `${qi2.length} lignes, total ${q.total}`);

    // ================= 3. Fiche : impression
    await p.evaluate(() => window.MyraApp.navigate('quotes')); await p.waitForTimeout(1500);
    await p.evaluate(id => window.MyraApp.openRecordDetail('quotes', id), q.id); await p.waitForTimeout(500);
    const acts = await p.$$eval('.rd-actions [data-ext]', bs => bs.map(x => x.dataset.ext));
    check('Fiche du devis : « Imprimer le devis » et « Transformer en vente »', acts.includes('q-print') && acts.includes('q-convert'), acts.join(','));
    await p.click('.rd-actions [data-ext="q-print"]'); const f = await frameDoc(p);
    const doc = f ? await f.evaluate(() => ({ kit: !!document.querySelector('.paper .hero h1'), text: document.body.innerText })) : null;
    check('Devis imprimable au gabarit unique : numéro, produits, total, bon pour accord', !!doc && doc.kit && doc.text.includes(q.quote_number) && doc.text.includes(P1.name) && doc.text.includes(P2.name) && /bon pour accord/i.test(doc.text) && digits(doc.text).includes(String(q.total)), doc ? '' : 'aucun document');
    if (f) { await p.setViewportSize({ width: 1100, height: 1500 }); await p.screenshot({ path: OUT + '/devis-imprime.png' }); await p.setViewportSize({ width: 1280, height: 900 }); await f.evaluate(() => document.getElementById('mdClose').click()).catch(() => {}); await p.waitForTimeout(300); }

    // ================= 4. Transformer en vente
    await p.evaluate(id => window.MyraApp.openRecordDetail('quotes', id), q.id); await p.waitForTimeout(500);
    const nSales = sales.length; await p.click('.rd-actions [data-ext="q-convert"]'); await confirmDlg(p); await p.waitForTimeout(2500);
    const sale = sales[0];
    check('Transformer en vente : une vente brouillon avec les mêmes lignes et le même total', sales.length === nSales + 1 && sale.status === 'draft' && sale.total === q.total && DB.sale_items.filter(i => i.sale_id === sale.id).length === 2, sale?.sale_number);
    check('Le devis passe à « converti » et garde le lien vers la vente', q.status === 'converted' && q.converted_sale_id === sale.id);
    const sd = await p.evaluate(() => ({ page: window.MyraApp.state.page, detail: !!document.getElementById('closeSaleDetail2'), text: document.getElementById('modalRoot')?.innerText || '' }));
    check('On arrive sur Ventes, fiche de la nouvelle vente ouverte', sd.page === 'sales' && sd.detail && sd.text.includes(sale.sale_number), JSON.stringify({ page: sd.page, detail: sd.detail }));
    await p.screenshot({ path: OUT + '/vente-issue-du-devis.png' });

    // ================= 5. Devis transformé : plus modifiable ni transformable
    await p.evaluate(qq => window.MyraApp.openForm('quotes', qq), { ...q }); await p.waitForTimeout(700);
    check('Devis transformé : la modification est refusée avec un message clair', !(await p.$('#qLines')) && /déjà été transformé/.test(await toastTxt(p)));
    await p.evaluate(() => window.MyraApp.navigate('quotes')); await p.waitForTimeout(1200);
    await p.evaluate(id => window.MyraApp.openRecordDetail('quotes', id), q.id); await p.waitForTimeout(500);
    const acts2 = await p.$$eval('.rd-actions [data-ext]', bs => bs.map(x => x.dataset.ext));
    check('Devis transformé : impression gardée, plus de « Transformer en vente »', acts2.includes('q-print') && !acts2.includes('q-convert'), acts2.join(','));
    check('Aucune erreur JavaScript (propriétaire, ordinateur)', !R.e.length, R.e.join(' | '));
    await R.c.close();

    // ================= 6. Droits : comptable voit et imprime, sans transformer
    const q2 = { id: require('crypto').randomUUID(), quote_number: 'DEV-20261211-AB12', customer_id: customers[1].id, quote_date: '2026-12-11', valid_until: '2026-12-26', status: 'sent', subtotal: 3000, discount: 0, total: 3000, created_at: new Date().toISOString() };
    DB.quotes.push(q2); DB.quote_items.push({ id: require('crypto').randomUUID(), quote_id: q2.id, product_id: P1.id, quantity: 1, unit_price: 3000, discount: 0, line_total: 3000 });
    R = await open('accountant', { viewport: { width: 1280, height: 900 } });
    await R.p.evaluate(() => window.MyraApp.navigate('quotes')); await R.p.waitForTimeout(1500);
    await R.p.evaluate(id => window.MyraApp.openRecordDetail('quotes', id), q2.id); await R.p.waitForTimeout(500);
    const acts3 = await R.p.$$eval('.rd-actions [data-ext]', bs => bs.map(x => x.dataset.ext)).catch(() => []);
    check('Comptable : pas de « Transformer en vente » (réservé propriétaire, admin, gérant, vendeur)', !acts3.includes('q-convert'), acts3.join(','));
    await R.c.close();

    // ================= 7. Vendeur sur téléphone : éditeur lisible, sans débordement, transformation possible
    R = await open('sales', { ...devices['Pixel 7'] });
    await R.p.evaluate(() => window.MyraApp.openForm('quotes')); await R.p.waitForSelector('#qLines .quote-line', { timeout: 8000 });
    await R.p.click('#qAddLine'); await R.p.waitForTimeout(300);
    const ov = await R.p.evaluate(() => { const m = document.querySelector('#modalRoot .modal'); return { sw: m.scrollWidth, cw: m.clientWidth, doc: document.documentElement.scrollWidth, vw: innerWidth }; });
    check('Téléphone : éditeur sans débordement horizontal', ov.sw <= ov.cw + 1 && ov.doc <= ov.vw + 1, JSON.stringify(ov));
    await R.p.screenshot({ path: OUT + '/editeur-telephone.png', fullPage: true });
    await R.p.evaluate(() => document.querySelector('#modalRoot [data-close]').click()); await R.p.waitForTimeout(300);
    // Depuis la V62, fermer un formulaire modifié demande confirmation : on confirme la fermeture sans enregistrer
    if (await R.p.$('[data-dlg]')) { await R.p.click('[data-dlg]:not([data-dlg="cancel"])'); await R.p.waitForTimeout(300); }
    await R.p.evaluate(() => window.MyraApp.navigate('quotes')); await R.p.waitForTimeout(1500);
    await R.p.evaluate(id => window.MyraApp.openRecordDetail('quotes', id), q2.id); await R.p.waitForTimeout(500);
    const acts4 = await R.p.$$eval('.rd-actions [data-ext]', bs => bs.map(x => x.dataset.ext)).catch(() => []);
    check('Vendeur : « Transformer en vente » disponible', acts4.includes('q-convert'), acts4.join(','));
    check('Aucune erreur JavaScript (vendeur, téléphone)', !R.e.length, R.e.join(' | '));
    await R.c.close();

    // ================= 8. Hors connexion : message clair, rien d'envoyé
    R = await open('owner', { viewport: { width: 1280, height: 900 } });
    await R.c.setOffline(true); await R.p.waitForTimeout(300);
    await R.p.evaluate(() => window.MyraApp.openForm('quotes')); await R.p.waitForTimeout(500);
    check('Hors connexion : le devis n’est pas préparé, message clair', !(await R.p.$('#qLines')) && /Internet/.test(await toastTxt(R.p)));
    await R.c.close();
  } catch (e) { check('Exécution des tests', false, e.stack); }
  await b.close(); srv.close();
  const ok = results.filter(r => r[0] === 'OK ').length;
  results.forEach(r => console.log(r[0], r[1], r[2] ? '— ' + r[2] : ''));
  console.log(`\n${ok}/${results.length} vérifications réussies`);
  process.exit(ok === results.length ? 0 : 1);
});
