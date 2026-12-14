// Tests V47 : bouton « + » de la barre du bas (et du haut sur ordinateur) → panneau « Tout ajouter »
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB } = mod.exports;
DB.suppliers.push({ id: '11111111-0000-0000-0000-00000000f001', name: 'Marché Total' }); DB.raw_materials.push({ id: '11111111-0000-0000-0000-00000000a001', name: 'Gingembre', unit: 'kg', average_cost: 1500, is_active: true, stock_quantity: 4 }); const OUT = path.join(__dirname, 'output', 'v47'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block' }); await setup(ctx, true);
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(2500);
  const plus = async () => { await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; }); await p.click('#bnPlus'); await p.waitForTimeout(400); };
  await plus();
  const box = await p.locator('#qaSheet .qa-sheet').boundingBox(); const vp = p.viewportSize();
  check('Téléphone : le « + » ouvre le panneau, entièrement visible à l’écran', !!box && box.y >= 0 && box.y + box.height <= vp.height + 1 && box.width <= vp.width);
  const titles = await p.$$eval('.qa-item b', a => a.map(x => x.textContent));
  check('Tout ajouter : ventes, commandes, clients, produits, stock, production, achats, dépenses…', ['Vente', 'Caisse rapide', 'Commande client', 'Encaissement', 'Client', 'Devis', 'Retour client', 'Produit', 'Entrée / sortie de stock', 'Lot de production', 'Inventaire', 'Matière première', 'Approvisionnement', 'Fournisseur', 'Dépense', 'Apport / retrait'].every(t => titles.includes(t)), titles.join(', '));
  check('Groupés par thème', (await p.$$eval('.qa-group', a => a.map(x => x.textContent))).join('|') === 'Ventes et clients|Produits et stock|Achats et argent');
  await p.screenshot({ path: OUT + '/panneau-mobile.png' });
  await p.fill('#qaQ', 'stock'); await p.waitForTimeout(150);
  check('Recherche « stock »', (await p.$$('.qa-item')).length >= 1 && (await p.$$eval('.qa-item b', a => a.map(x => x.textContent))).includes('Entrée / sortie de stock') && !(await p.$$eval('.qa-item b', a => a.map(x => x.textContent))).includes('Client'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  check('Échap / croix : le panneau se ferme', !(await p.$('#qaSheet')));

  const tryItem = async (label, sel, name) => { await plus(); await p.click(`.qa-item:has(b:text-is("${label}"))`); await p.waitForTimeout(1500); const ok = !!(await p.$(sel)) && await p.isVisible(sel); check(`« ${label} » ouvre ${name}`, ok && !(await p.$('#qaSheet'))); };
  await tryItem('Vente', '#saleWorkflowForm', 'le formulaire de vente');
  await tryItem('Commande client', '#orderForm', 'le formulaire de commande');
  await tryItem('Client', '#recordForm', 'la fiche client');
  await tryItem('Produit', '#recordForm #galBox', 'la fiche produit (photos)');
  await tryItem('Entrée / sortie de stock', '#recordForm [name=product_id]', 'le mouvement de stock');
  await tryItem('Lot de production', '#recordForm [name=batch_number]', 'le lot de production');
  await tryItem('Dépense', '#recordForm [name=amount]', 'la dépense');
  await tryItem('Approvisionnement', '#purchaseOfflineForm', 'l’approvisionnement');
  await tryItem('Retour client', '.modal [name=n]', 'le retour client');
  await plus(); await p.click('.qa-item:has(b:text-is("Caisse rapide"))'); await p.waitForTimeout(1500);
  check('« Caisse rapide » ouvre l’écran de caisse', await p.isVisible('.pos-p') || /pos/.test(p.url()));
  // Droits : un vendeur ne voit que ses écrans
  await p.evaluate(() => { window.MyraPerm.data = { role: 'sales', all: false, pages: ['dashboard', 'sales', 'customers', 'commandes', 'deliveries', 'products', 'cash_closing', 'pos', 'returns'] }; });
  await plus();
  const t2 = await p.$$eval('.qa-item b', a => a.map(x => x.textContent));
  check('Droits du rôle respectés (vendeur : vente, client, commande, retour ; pas de dépense, fournisseur, stock…)', ['Vente', 'Caisse rapide', 'Commande client', 'Client', 'Devis', 'Retour client'].every(x => t2.includes(x)) && !['Dépense', 'Fournisseur', 'Lot de production', 'Produit', 'Entrée / sortie de stock', 'Apport / retrait', 'Encaissement'].some(x => t2.includes(x)), t2.join(', '));
  await p.click('[data-qa-close]');
  await p.evaluate(() => { window.MyraPerm.data = { role: 'stock_manager', all: false, pages: ['dashboard', 'products', 'inventory', 'finances'] }; });
  await plus();
  const t3 = await p.$$eval('.qa-item b', a => a.map(x => x.textContent));
  check('Gestionnaire de stock : produit, stock, production, achats ; pas de vente', ['Produit', 'Entrée / sortie de stock', 'Lot de production', 'Inventaire', 'Approvisionnement', 'Fournisseur'].every(x => t3.includes(x)) && !t3.includes('Vente') && !t3.includes('Dépense'), t3.join(', '));
  await p.evaluate(() => { window.MyraPerm.data = null; });
  await p.click('[data-qa-close]');
  check('Téléphone : aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // Ordinateur : le « + » du haut ouvre le même panneau
  const d = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await setup(d, true);
  await d.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const q = await d.newPage(); const derr = []; q.on('pageerror', e => derr.push(e.message));
  await q.goto(base); await q.waitForTimeout(2500);
  await q.click('#quickCreateBtn'); await q.waitForTimeout(400);
  check('Ordinateur : le « + » du haut ouvre le panneau « Tout ajouter »', await q.isVisible('#qaSheet') && (await q.$$('.qa-item')).length >= 16);
  await q.screenshot({ path: OUT + '/panneau-ordinateur.png' });
  await q.fill('#qaQ', 'client'); await q.keyboard.press('Enter'); await q.waitForTimeout(1200);
  check('Ordinateur : recherche + Entrée ouvre le 1er résultat', await q.isVisible('#recordForm, #orderForm'));
  check('Ordinateur : aucune erreur JavaScript', derr.length === 0, derr.join(' | '));
  await d.close(); await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
