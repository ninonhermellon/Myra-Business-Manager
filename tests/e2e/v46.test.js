// Tests V46 : fiche produit avec description obligatoire et 2 à 5 photos (application + boutique en ligne)
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,REQLOG};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, REQLOG } = mod.exports; const OUT = path.join(__dirname, 'output', 'v46'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const FX = i => path.join(__dirname, 'fixtures', `p${i}.png`);

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' }); await setup(ctx, true);
  let k = 0; await ctx.route(/\/storage\/v1\/object\/public\//, r => r.fulfill({ status: 200, contentType: 'image/png', body: fs.readFileSync(FX(k++ % 8)) }));
  await ctx.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(base); await p.waitForTimeout(2500);
  await p.evaluate(() => window.MyraApp.navigate('products')); await p.waitForTimeout(1500);
  await p.click('#addBtn'); await p.waitForTimeout(1000);
  check('Formulaire produit : galerie photos et description obligatoire', await p.isVisible('#galBox .gal-add') && await p.getAttribute('#recordForm [name=description]', 'required') !== null);
  check('Indication « au moins 2 photos »', /0\/5/.test(await p.textContent('#galHint')) && /au moins 2 photos/.test(await p.textContent('#galHint')));
  await p.setInputFiles('#galFile', [FX(0), FX(1), FX(2)]); await p.waitForTimeout(2500);
  check('3 photos envoyées d’un coup, la 1re est « Principale »', (await p.$$('#galBox .gal-item')).length === 3 && /Principale/.test(await p.textContent('#galBox .gal-item.gal-main')) && (REQLOG.filter(r => r.startsWith('UPLOAD')).length >= 3));
  const before = JSON.parse(await p.inputValue('#recordForm [name=images]'));
  await p.click('#galBox [data-main="2"]'); await p.waitForTimeout(200);
  const after = JSON.parse(await p.inputValue('#recordForm [name=images]'));
  check('Changer la photo principale', after[0] === before[2] && after.length === 3);
  await p.setInputFiles('#galFile', [FX(3), FX(4), FX(5)]); await p.waitForTimeout(2500);
  check('5 photos au maximum (bouton « Ajouter » masqué)', (await p.$$('#galBox .gal-item')).length === 5 && !(await p.$('#galAdd')));
  await p.click('#galBox [data-del="4"]'); await p.click('#galBox [data-del="3"]'); await p.click('#galBox [data-del="2"]'); await p.waitForTimeout(200);
  check('Retirer des photos', (await p.$$('#galBox .gal-item')).length === 2 && !!(await p.$('#galAdd')));
  await p.fill('#recordForm [name=name]', 'Marinade Gingembre 250 g'); await p.fill('#recordForm [name=sale_price]', '2500');
  const n0 = products.length;
  await p.click('#recordForm [type=submit]'); await p.waitForTimeout(800);
  check('Sans description : enregistrement bloqué', products.length === n0 && DB.products === undefined || (DB.products || products).length === n0);
  await p.fill('#recordForm [name=description]', 'Marinade au gingembre frais et aux épices, faite maison. Idéale pour poisson et poulet.');
  await p.screenshot({ path: OUT + '/formulaire-produit.png', fullPage: true });
  await p.click('#recordForm [type=submit]'); await p.waitForTimeout(1500);
  const created = (DB.products || products).find(x => x.name === 'Marinade Gingembre 250 g');
  check('Produit enregistré : 2 photos, principale et description', created && Array.isArray(created.images) && created.images.length === 2 && created.image_url === created.images[0] && /gingembre frais/.test(created.description || ''), JSON.stringify(created && { n: created.images?.length, d: !!created.description }));
  await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; });
  // Ancien produit : sa photo actuelle devient la 1re de la galerie
  const old = products.find(x => x.id !== created?.id && !x.images);
  old.image_url = '/tests/e2e/fixtures/p6.png';
  await p.evaluate(() => window.MyraApp.navigate('products')); await p.waitForTimeout(1500);
  await p.evaluate(id => window.MyraApp.openForm('products', (window.MyraApp.state?.cache?.products || []).find(x => x.id === id) || { id }), old.id).catch(() => {});
  await p.waitForTimeout(1000);
  if (await p.isVisible('#galBox')) check('Produit existant : photo actuelle reprise dans la galerie', (await p.$$('#galBox .gal-item')).length >= 1);
  await p.evaluate(() => { const r = document.getElementById('modalRoot'); if (r) r.innerHTML = ''; });
  check('Application : aucune erreur JavaScript', errs.length === 0, errs.join(' | '));
  await ctx.close();

  // Boutique : galerie dans la fiche produit
  const shown = products.find(x => x.is_active !== false && x.sale_price > 0 && x.stock_quantity > 0);
  shown.images = ['/tests/e2e/fixtures/p1.png', '/tests/e2e/fixtures/p2.png', '/tests/e2e/fixtures/p3.png']; shown.description = 'Recette traditionnelle, préparée chaque matin.';
  for (const [name, dev] of [['mobile', devices['iPhone 13']], ['ordinateur', { viewport: { width: 1280, height: 900 } }]]) {
    const m = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(m, 'visitor');
    const w = await m.newPage(); const werr = []; w.on('pageerror', e => werr.push(e.message));
    await w.goto(base + 'boutique.html'); await w.waitForTimeout(1800);
    await w.click(`[data-open="${shown.id}"]`); await w.waitForTimeout(600);
    check(`Boutique (${name}) : galerie 3 photos + miniatures + description`, (await w.$$('.gal-slide')).length === 3 && (await w.$$('.gal-thumbs button')).length === 3 && /1 \/ 3/.test(await w.textContent('#galCount')) && /chaque matin/.test(await w.textContent('.pd-desc')));
    await w.click('.gal-thumbs [data-i="2"]'); await w.waitForTimeout(900);
    check(`Boutique (${name}) : changer de photo`, /3 \/ 3/.test(await w.textContent('#galCount')) && await w.getAttribute('.gal-thumbs [data-i="2"]', 'class') === 'on');
    check(`Boutique (${name}) : pas de défilement horizontal de la page`, await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await w.screenshot({ path: OUT + `/boutique-galerie-${name}.png` });
    check(`Boutique (${name}) : aucune erreur`, werr.length === 0, werr.join(' | '));
    await m.close();
  }
  await b.close(); srv.close();
  results.forEach(r => console.log(r.join(' · ')));
  const ok = results.filter(r => r[0].startsWith('OK')).length; console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
});
