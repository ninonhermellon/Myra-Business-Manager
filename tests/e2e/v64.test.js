// Tests V64 : « Produits et stocks » en liste (une ligne par produit) avec bascule liste / grille.
// Liste par défaut, colonnes (photo et nom, référence, prix, stock, catégorie, statut, actions), tri, menu d'actions,
// pagination, choix mémorisé par utilisateur, téléphone et tablette sans défilement horizontal, rôle vente.
// Faux Supabase du banc d'essai : aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,PROFILE,USER};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, products, PROFILE, USER } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v64'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = s => String(s || '').replace(/[\s  ]+/g, ' ').trim();
DB.user_ui_prefs = DB.user_ui_prefs || [];

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const open = async (role, dev, init) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true);
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    if (init) await c.addInitScript(init);
    const p = await c.newPage(); const e = []; p.on('pageerror', x => e.push(x.message)); p.on('dialog', d => d.dismiss());
    await p.goto(base); await p.waitForTimeout(2500);
    if (await p.$('#mfaLater')) { await p.click('#mfaLater'); await p.waitForTimeout(200); }
    return { c, p, e }; };
  const go = async p => { await p.evaluate(() => window.MyraApp.navigate('products')); await p.waitForTimeout(1500); };
  const visible = (p, sel) => p.evaluate(s => { const el = document.querySelector(s); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }, sel);
  const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.table-card, .table-card .table-wrap')].every(x => x.scrollWidth <= x.clientWidth + 1));
  try {
    // ---------- Ordinateur, propriétaire ----------
    let { c, p, e } = await open('owner', { viewport: { width: 1440, height: 900 } }, () => localStorage.setItem('myra_view_products:autre-utilisateur', 'cards'));
    await go(p);
    check('Liste par défaut : tableau visible, grille masquée', await visible(p, '.prod-table') && !(await visible(p, '#prodGrid')));
    check('Bouton « Liste » enfoncé, « Grille » proposé', await p.getAttribute('#viewMode [data-mode=list]', 'aria-pressed') === 'true' && await p.getAttribute('#viewMode [data-mode=cards]', 'aria-pressed') === 'false' && flat(await p.innerText('#viewMode')) === 'Liste Grille');
    check('Le choix d’un autre utilisateur sur le même appareil n’a pas d’effet', await visible(p, '.prod-table'));
    const heads = await p.$$eval('.prod-table thead th', t => t.map(x => x.innerText.trim().toLowerCase()));
    check('Colonnes : produit, référence, prix, stock, catégorie, statut, actions', JSON.stringify(heads) === JSON.stringify(['produit', 'référence', 'prix', 'stock', 'catégorie', 'statut', 'actions']), heads.join(','));
    const rows = await p.$$('#tableRows tr[data-id]'); check('Une ligne par produit (10)', rows.length === 10, String(rows.length));
    const r0 = flat(await rows[0].innerText());
    check('Ligne : nom, référence, prix en FCFA, stock et conditionnement, catégorie', /Saka-saka au poisson salé/.test(r0) && /MYR-001/.test(r0) && /4 ?500 FCFA/.test(r0) && /42/.test(r0) && /Pot 500 g/.test(r0) && /Plats cuisinés/.test(r0), r0);
    check('Photo ou vignette au début de la ligne', !!(await rows[0].$('.pc-name .thumb')));
    const stat = await p.$$eval('#tableRows tr[data-id]', t => t.map(r => [r.querySelector('.pl-txt b').textContent, r.querySelector('.pstat').textContent, r.querySelector('.pstat').className]));
    const st = n => stat.find(x => x[0].startsWith(n)) || [];
    check('Statut en pastille : Disponible (vert), Stock bas (orange), Rupture (rouge)', st('Saka')[1] === 'Disponible' && /ok/.test(st('Saka')[2]) && st('Pondu')[1] === 'Stock bas' && /low/.test(st('Pondu')[2]) && st('Moambé')[1] === 'Rupture' && /out/.test(st('Moambé')[2]), JSON.stringify(stat.slice(0, 4)));
    const colors = await p.$$eval('.pstat', t => [...new Set(t.map(x => getComputedStyle(x).backgroundColor))].length);
    check('Pastilles de couleurs différentes selon le statut', colors >= 3, String(colors));
    await p.click('.th-sort[data-sort=sale_price]'); await p.waitForTimeout(200);
    const prices = await p.$$eval('#tableRows .pc-price-col', t => t.map(x => Number(x.innerText.replace(/\D/g, ''))));
    check('Tri par prix croissant', prices.every((v, i) => !i || prices[i - 1] <= v), prices.join(','));
    await p.click('.th-sort[data-sort=_rank]'); await p.waitForTimeout(200);
    await p.click('.th-sort[data-sort=_rank]'); await p.waitForTimeout(200);
    check('Tri par statut : ruptures et stocks bas en premier (ordre décroissant)', flat(await p.textContent('#tableRows tr[data-id] .pstat')) === 'Rupture');
    await p.click('.th-sort[data-sort=_cat]'); await p.waitForTimeout(200);
    const cats = await p.$$eval('#tableRows .pc-cat', t => t.map(x => x.innerText.trim()));
    check('Tri par catégorie (nom)', cats.every((v, i) => !i || cats[i - 1].localeCompare(v, 'fr') <= 0), cats.join(','));
    // menu d'actions
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.waitForTimeout(150);
    const items = await p.$$eval('.row-menu button', t => t.map(x => x.innerText.trim()));
    check('Menu « … » : Voir la fiche, Modifier, Supprimer', JSON.stringify(items) === JSON.stringify(['Voir la fiche', 'Modifier', 'Supprimer']), items.join(','));
    check('Menu visible dans l’écran', await p.evaluate(() => { const r = document.querySelector('.row-menu').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; }));
    await p.keyboard.press('Escape'); await p.waitForTimeout(100);
    check('Échap ferme le menu', !(await p.$('.row-menu')));
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.click('.page-head h2'); await p.waitForTimeout(100);
    check('Clic ailleurs ferme le menu, sans ouvrir de fiche', !(await p.$('.row-menu')) && !(await p.$('#modalRoot .modal')));
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.click('.row-menu [data-act=view]'); await p.waitForTimeout(300);
    check('« Voir la fiche » ouvre la fiche du produit', await visible(p, '#modalRoot .record-detail'));
    await p.click('#rdClose'); await p.waitForTimeout(100);
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.click('.row-menu [data-act=edit]'); await p.waitForTimeout(400);
    check('« Modifier » ouvre le formulaire du produit', await visible(p, '#recordForm'));
    await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.click('.row-menu [data-act=delete]'); await p.waitForTimeout(300);
    check('« Supprimer » demande confirmation', await p.evaluate(() => !!document.querySelector('[data-dlg]')));
    await p.click('[data-dlg="cancel"]').catch(() => {}); await p.waitForTimeout(150);
    check('Suppression annulée : les 10 produits restent', (await p.$$('#tableRows tr[data-id]')).length === 10);
    await p.click('#tableRows tr[data-id] .pc-cat'); await p.waitForTimeout(300);
    check('Clic sur une ligne : fiche du produit', await visible(p, '#modalRoot .record-detail'));
    await p.click('#rdClose');
    await p.fill('#tableSearch', 'MYR-004'); await p.waitForTimeout(300);
    check('Recherche par référence', (await p.$$('#tableRows tr[data-id]')).length === 1);
    await p.fill('#tableSearch', ''); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, 'ordinateur-liste.png') });
    // bascule grille, mémorisée
    await p.click('#viewMode [data-mode=cards]'); await p.waitForTimeout(200);
    check('« Grille » : cartes visibles, tableau masqué', await visible(p, '#prodGrid .prod-card') && !(await visible(p, '.prod-table')));
    check('Choix gardé pour cet utilisateur', await p.evaluate(id => localStorage.getItem('myra_view_products:' + id), USER.id) === 'cards');
    await p.screenshot({ path: path.join(OUT, 'ordinateur-grille.png') });
    await p.reload(); await p.waitForTimeout(2500); if (await p.$('#mfaLater')) await p.click('#mfaLater'); await go(p);
    check('Après rechargement : grille gardée', await visible(p, '#prodGrid .prod-card') && !(await visible(p, '.prod-table')));
    await p.click('#viewMode [data-mode=list]'); await p.waitForTimeout(200);
    check('Retour en liste', await visible(p, '.prod-table') && await p.evaluate(id => localStorage.getItem('myra_view_products:' + id), USER.id) === 'list');
    // pagination
    for (let i = 0; i < 26; i++) products.push({ ...products[i % 10], id: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, '0')}`, name: 'Produit essai ' + String(i + 1).padStart(2, '0'), sku: 'ESS-' + (i + 1), created_at: new Date(Date.now() - 9e9).toISOString() });
    await p.evaluate(() => localStorage.setItem('myra_page_size', '10')); await go(p);
    check('Pagination : 10 lignes par page sur 36 produits', (await p.$$('#tableRows tr[data-id]')).length === 10 && /1 à 10 sur 36/.test(flat(await p.textContent('#pager'))), flat(await p.textContent('#pager')));
    await p.click('#pager [data-pg="2"]'); await p.waitForTimeout(300);
    check('Page 2', /11 à 20 sur 36/.test(flat(await p.textContent('#pager'))));
    await p.click('#pager [data-pg=next]'); await p.waitForTimeout(300); await p.click('#pager [data-pg=next]'); await p.waitForTimeout(300);
    check('Dernière page (6 produits), « Suivant » désactivé', (await p.$$('#tableRows tr[data-id]')).length === 6 && await p.$eval('#pager [data-pg=next]', x => x.disabled));
    await p.click('#viewMode [data-mode=cards]'); await p.waitForTimeout(200);
    check('Grille : même pagination', (await p.$$('#prodGrid .prod-card')).length === 6);
    await p.click('#viewMode [data-mode=list]');
    check('Ordinateur : aucune erreur JavaScript, pas de débordement', !e.length && await noOverflow(p), e.join(' | '));
    await c.close();

    // ---------- Téléphones et tablette ----------
    for (const [label, dev] of [['iPhone 13 (390 px)', devices['iPhone 13']], ['320 px', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['360 px', { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }], ['430 px', { viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true }], ['tablette 820 px', { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }], ['portable 1024 px', { viewport: { width: 1024, height: 768 } }]]) {
      ({ c, p, e } = await open('owner', dev)); await p.evaluate(() => localStorage.setItem('myra_page_size', '10')); await go(p);
      const name = label.replace(/[^a-z0-9]+/gi, '-');
      const okList = await visible(p, '#tableRows tr[data-id] .pl-txt b') && await visible(p, '#tableRows tr[data-id] .pc-price-col') && await visible(p, '#tableRows tr[data-id] [data-row-menu]');
      check(`${label} : liste par défaut (nom, prix, actions visibles)`, okList && !(await visible(p, '#prodGrid .prod-card')));
      check(`${label} : bouton liste / grille visible`, await visible(p, '#viewMode [data-mode=cards]'));
      const narrow = (dev.viewport?.width || 390) <= 400;
      if ((dev.viewport?.width || 390) <= 760) check(`${label} : ${narrow ? 'état du stock écrit sous le nom' : 'statut en pastille'}`, narrow ? /Rupture/.test(flat(await p.textContent('#tableRows'))) : await visible(p, '#tableRows tr[data-id] .pstat'));
      const nameW = await p.$eval('#tableRows tr[data-id] .pl-txt b', x => x.getBoundingClientRect().width);
      check(`${label} : nom du produit lisible (au moins 90 px)`, nameW >= 90, String(Math.round(nameW)));
      if ((dev.viewport?.width || 390) > 760) check(`${label} : référence lisible (dans le tableau ou sous le nom)`, await visible(p, '#tableRows tr[data-id] .pl-sku') || await visible(p, '#tableRows tr[data-id] .pl-ref'));
      check(`${label} : pas de défilement horizontal`, await noOverflow(p));
      await p.screenshot({ path: path.join(OUT, name + '-liste.png') });
      await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.waitForTimeout(150);
      check(`${label} : menu d’actions dans l’écran`, await p.evaluate(() => { const r = document.querySelector('.row-menu')?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth; }));
      await p.keyboard.press('Escape');
      await p.click('#viewMode [data-mode=cards]'); await p.waitForTimeout(200);
      check(`${label} : grille`, await visible(p, '#prodGrid .prod-card') && await noOverflow(p));
      await p.screenshot({ path: path.join(OUT, name + '-grille.png') });
      check(`${label} : aucune erreur JavaScript`, !e.length, e.join(' | '));
      await c.close();
    }

    // ---------- Rôle vente ----------
    ({ c, p, e } = await open('sales', devices['iPhone 13'])); await go(p);
    check('Vente : liste par défaut, sans erreur', await visible(p, '#tableRows tr[data-id]') && !e.length, e.join(' | '));
    await c.close();
  } catch (err) { check('Exécution sans exception', false, err.stack); }
  await b.close(); srv.close();
  for (const r of results) console.log(r[0], r[1], r[2] ? '\n      ' + String(r[2]).slice(0, 400) : '');
  const ok = results.filter(r => r[0] === 'OK ').length; console.log(`\n${ok}/${results.length} vérifications réussies`);
  process.exit(ok === results.length ? 0 : 1);
});
