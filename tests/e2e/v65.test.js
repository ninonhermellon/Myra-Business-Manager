// Tests V65 : « Clients » en liste (photo ou initiales, nom et téléphone), onglets de catégories automatiques
// (Nouveaux, Fidèles, Réguliers, À relancer, Crédit en cours) avec leur nombre, catégorie choisie (Restaurant, Particulier…)
// en filtres, champ photo et catégorie dans la fiche, menu « … », pagination, téléphone sans défilement horizontal, rôle vente.
// Faux Supabase du banc d'essai : aucune donnée réelle n'est lue ni modifiée.
const fs = require('fs'); const path = require('path'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const src = fs.readFileSync(__dirname + '/screens.js', 'utf8').replace(/srv\.listen\(0[\s\S]*$/, 'module.exports={srv,setup,DB,products,PROFILE,USER};');
const mod = { exports: {} }; new Function('require', 'module', 'process', '__dirname', src)(require, mod, { argv: ['', '', ROOT, path.join(__dirname, 'output')], env: {} }, __dirname);
const { srv, setup, DB, PROFILE } = mod.exports;
const OUT = path.join(__dirname, 'output', 'v65'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const flat = s => String(s || '').replace(/[\s  ]+/g, ' ').trim();
DB.user_ui_prefs = DB.user_ui_prefs || [];
const CATS = ['Restaurant', 'Particulier', 'Particulier', 'Hôtel', null, 'Restaurant', 'Revendeur', 'Particulier', null, 'Revendeur', 'Particulier', 'Particulier'];
DB.customers.forEach((c, i) => { c.category = CATS[i % 12]; c.photo_url = i % 3 === 1 ? '/apple-touch-icon.png' : null; });

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`; const b = await chromium.launch();
  const open = async (role, dev) => { PROFILE.role = role; const c = await b.newContext({ ...dev, serviceWorkers: 'block' }); await setup(c, true);
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const p = await c.newPage(); const e = []; p.on('pageerror', x => e.push(x.message)); p.on('dialog', d => d.dismiss());
    await p.goto(base); await p.waitForTimeout(2500);
    if (await p.$('#mfaLater')) { await p.click('#mfaLater'); await p.waitForTimeout(200); }
    return { c, p, e }; };
  const go = async p => { await p.evaluate(() => window.MyraApp.navigate('customers')); await p.waitForTimeout(1500); };
  const visible = (p, sel) => p.evaluate(s => { const el = document.querySelector(s); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }, sel);
  const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.table-card, .table-card .table-wrap')].every(x => x.scrollWidth <= x.clientWidth + 1));
  const tabs = p => p.$$eval('#custTabs .cl-tab', t => t.map(x => [x.dataset.seg, x.childNodes[0].textContent.trim(), Number(x.querySelector('em').textContent)]));
  const nRows = async p => (await p.$$('#tableRows tr[data-id]')).length;
  try {
    // ---------- Ordinateur, propriétaire ----------
    let { c, p, e } = await open('owner', { viewport: { width: 1440, height: 900 } });
    await go(p);
    check('Liste des clients : tableau visible', await visible(p, '.cust-table'));
    const heads = await p.$$eval('.cust-table thead th', t => t.map(x => x.innerText.trim().toLowerCase()));
    check('Colonnes : client, catégorie, dernier achat, achats, total acheté, reste à payer, statut, actions', JSON.stringify(heads) === JSON.stringify(['client', 'catégorie', 'dernier achat', 'achats', 'total acheté', 'reste à payer', 'statut', 'actions']), heads.join(','));
    check('Une ligne par client (12)', await nRows(p) === 12, String(await nRows(p)));
    const r0 = flat(await p.innerText('#tableRows tr[data-id]'));
    check('Ligne : nom, téléphone, catégorie, montant en FCFA', /Grâce Nkounkou/.test(r0) && /06 500 10 20/.test(r0) && /Restaurant/.test(r0) && /FCFA/.test(r0), r0);
    const av = await p.$$eval('#tableRows tr[data-id] .cc-name', t => t.map(x => x.querySelector('.cl-ph img') ? 'photo' : x.querySelector('.cl-av') ? 'ini:' + x.querySelector('.cl-av').textContent : '?'));
    check('Photo quand elle existe, initiales sinon', av[0] === 'ini:GN' && av[1] === 'photo' && av.every(x => x !== '?'), av.join(','));
    const t = await tabs(p);
    check('Onglets : Tous les clients, Nouveaux, Fidèles, Réguliers, À relancer, Crédit en cours', JSON.stringify(t.map(x => x[1])) === JSON.stringify(['Tous les clients', 'Nouveaux', 'Fidèles', 'Réguliers', 'À relancer', 'Crédit en cours']), JSON.stringify(t));
    check('Nombre de clients dans chaque onglet (les 4 statuts font le total)', t[0][2] === 12 && t.slice(1, 5).reduce((n, x) => n + x[2], 0) === 12, JSON.stringify(t));
    check('« Tous les clients » actif au départ', await p.getAttribute('#custTabs [data-seg=all]', 'aria-pressed') === 'true');
    for (const [seg, lab, n] of t.slice(1, 5)) {
      await p.click(`#custTabs [data-seg=${seg}]`); await p.waitForTimeout(150);
      const pills = await p.$$eval('#tableRows tr[data-id] .cc-seg .pstat', x => x.map(y => y.textContent));
      check(`Onglet « ${lab} » : ${n} client(s), tous avec la bonne pastille`, pills.length === n && pills.every(x => lab.startsWith(x.replace(/x$/, '')) || lab.startsWith(x)), pills.join(','));
    }
    await p.click('#custTabs [data-seg=credit]'); await p.waitForTimeout(150);
    const dues = await p.$$eval('#tableRows tr[data-id] .cc-due', x => x.map(y => y.innerText));
    check('Onglet « Crédit en cours » : seulement les clients qui doivent de l’argent', dues.length === t[5][2] && dues.every(x => /FCFA/.test(x)), dues.join(','));
    await p.click('#custTabs [data-seg=all]'); await p.waitForTimeout(150);
    const colors = await p.$$eval('.cust-table .pstat', x => [...new Set(x.map(y => getComputedStyle(y).backgroundColor))].length);
    check('Pastilles de couleurs différentes selon le statut', colors >= 2, String(colors));
    // catégories choisies
    const chips = (await p.$$eval('#catChips .chip', x => x.map(y => y.textContent))).map(flat);
    check('Filtres de catégorie : Toutes, Hôtel, Particulier, Restaurant, Revendeur, Sans catégorie', /Toutes 12/.test(chips.join('|')) && /Hôtel 1/.test(chips.join('|')) && /Particulier 5/.test(chips.join('|')) && /Restaurant 2/.test(chips.join('|')) && /Revendeur 2/.test(chips.join('|')) && /Sans catégorie 2/.test(chips.join('|')), chips.join('|'));
    await p.click('#catChips [data-cat="Particulier"]'); await p.waitForTimeout(150);
    check('Filtre « Particulier » : 5 clients', await nRows(p) === 5 && (await p.$$eval('#tableRows .cc-cat', x => x.every(y => y.innerText.trim() === 'Particulier'))));
    await p.click('#custTabs [data-seg=credit]'); await p.waitForTimeout(150);
    const both = await nRows(p) + (await p.$$('#tableRows tr.empty-row')).length;
    check('Onglet et catégorie se combinent', both >= 1 && await p.$$eval('#tableRows tr[data-id] .cc-cat', x => x.every(y => y.innerText.trim() === 'Particulier')));
    await p.click('#catChips [data-cat="Particulier"]'); await p.click('#custTabs [data-seg=all]'); await p.waitForTimeout(150);
    check('Nouveau clic sur la catégorie : filtre retiré', await nRows(p) === 12);
    // tri
    await p.click('.th-sort[data-sort=_spent]'); await p.waitForTimeout(150);
    const spent = await p.$$eval('#tableRows .cc-spent', x => x.map(y => Number(y.innerText.replace(/\D/g, ''))));
    check('Tri par total acheté', spent.every((v, i) => !i || spent[i - 1] <= v), spent.join(','));
    await p.click('.th-sort[data-sort=full_name]'); await p.waitForTimeout(150);
    const names = await p.$$eval('#tableRows .pl-txt b', x => x.map(y => y.textContent));
    check('Tri par nom', names.every((v, i) => !i || names[i - 1].localeCompare(v, 'fr') <= 0), names.join(','));
    await p.fill('#tableSearch', 'restaurant'); await p.waitForTimeout(300);
    check('Recherche aussi par catégorie', await nRows(p) >= 2, String(await nRows(p)));
    await p.fill('#tableSearch', ''); await p.waitForTimeout(300);
    // menu
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.waitForTimeout(150);
    const items = await p.$$eval('.row-menu button', x => x.map(y => y.innerText.trim()));
    check('Menu « … » : Voir la fiche, Écrire sur WhatsApp, Modifier, Supprimer', JSON.stringify(items) === JSON.stringify(['Voir la fiche', 'Écrire sur WhatsApp', 'Modifier', 'Supprimer']), items.join(','));
    await p.click('.row-menu [data-act=view]'); await p.waitForTimeout(600);
    check('« Voir la fiche » ouvre la fiche client', await visible(p, '#modalRoot .customer-profile-head'));
    await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
    const photoRow = await p.$('#tableRows tr[data-id]:has(.cl-ph):has(.cc-cat .cl-cat) .cc-last'); await photoRow.click(); await p.waitForSelector('#modalRoot .customer-profile-head', { timeout: 4000 }).catch(() => {}); await p.waitForTimeout(300);
    check('Fiche client : photo et catégorie affichées', await visible(p, '#modalRoot .customer-avatar.has-photo img') && await visible(p, '#modalRoot .customer-profile-head .cl-cat'), await p.evaluate(() => (document.querySelector('#modalRoot .customer-profile-head') || document.getElementById('modalRoot')).outerHTML.slice(0, 400)));
    await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
    await p.screenshot({ path: path.join(OUT, 'ordinateur-liste.png') });
    // formulaire
    await p.click('#addBtn'); await p.waitForTimeout(500);
    check('Formulaire : bouton « Choisir une photo »', await visible(p, '#recordForm #imgPick'));
    const dl = await p.$$eval('#recordForm datalist#dl-category option', x => x.map(y => y.value));
    check('Formulaire : champ Catégorie avec propositions (Particulier, Restaurant, Hôtel, Revendeur…)', await visible(p, '#recordForm input[name=category]') && ['Particulier', 'Restaurant', 'Hôtel', 'Revendeur', 'Entreprise'].every(x => dl.includes(x)), dl.join(','));
    await p.fill('#recordForm input[name=full_name]', 'Boulangerie Test'); await p.fill('#recordForm input[name=phone]', '06 999 00 11'); await p.fill('#recordForm input[name=category]', '  Traiteur  ');
    await p.click('#recordForm [type=submit]'); await p.waitForTimeout(800);
    const saved = DB.customers.find(x => x.full_name === 'Boulangerie Test');
    check('Client créé avec sa catégorie (espaces retirés)', !!saved && saved.category === 'Traiteur' && saved.photo_url == null, JSON.stringify(saved || {}));
    await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; }); await go(p);
    check('Nouvelle catégorie proposée en filtre', /Traiteur 1/.test(flat(await p.textContent('#catChips'))));
    await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.click('.row-menu [data-act=edit]'); await p.waitForTimeout(500);
    check('« Modifier » : formulaire avec la catégorie du client', await visible(p, '#recordForm input[name=category]'));
    await p.evaluate(() => { document.getElementById('modalRoot').innerHTML = ''; });
    // pagination
    for (let i = 0; i < 20; i++) DB.customers.push({ ...DB.customers[i % 12], id: `cccccccc-0000-4000-8000-${String(i).padStart(12, '0')}`, full_name: 'Client essai ' + String(i + 1).padStart(2, '0'), created_at: new Date(Date.now() - 9e9).toISOString() });
    await p.evaluate(() => localStorage.setItem('myra_page_size', '10')); await go(p);
    check('Pagination : 10 lignes par page', await nRows(p) === 10 && /1 à 10 sur 33/.test(flat(await p.textContent('#pager'))), flat(await p.textContent('#pager')));
    await p.click('#pager [data-pg="2"]'); await p.waitForTimeout(300);
    check('Page 2', /11 à 20 sur 33/.test(flat(await p.textContent('#pager'))));
    check('Ordinateur : aucune erreur JavaScript, pas de débordement', !e.length && await noOverflow(p), e.join(' | '));
    await c.close();

    // ---------- Téléphones et tablette ----------
    for (const [label, dev] of [['iPhone 13 (390 px)', devices['iPhone 13']], ['320 px', { viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true }], ['360 px', { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }], ['430 px', { viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true }], ['tablette 820 px', { viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true }], ['portable 1024 px', { viewport: { width: 1024, height: 768 } }]]) {
      ({ c, p, e } = await open('owner', dev)); await p.evaluate(() => localStorage.setItem('myra_page_size', '10')); await go(p);
      const name = label.replace(/[^a-z0-9]+/gi, '-'); const w = dev.viewport?.width || 390;
      check(`${label} : nom, téléphone, photo ou initiales, total et menu visibles`, await visible(p, '#tableRows tr[data-id] .pl-txt b') && await visible(p, '#tableRows tr[data-id] .cl-phone') && await visible(p, '#tableRows tr[data-id] .cl-av, #tableRows tr[data-id] .cl-ph') && await visible(p, '#tableRows tr[data-id] .cc-spent') && await visible(p, '#tableRows tr[data-id] [data-row-menu]'));
      check(`${label} : onglets visibles`, await visible(p, '#custTabs [data-seg=all]'));
      if (w <= 760) check(`${label} : ${w <= 400 ? 'statut écrit sous le nom' : 'statut en pastille'}`, w <= 400 ? await visible(p, '#tableRows tr[data-id] .cl-seg-s') : await visible(p, '#tableRows tr[data-id] .cc-seg .pstat'));
      const nameW = await p.$eval('#tableRows tr[data-id] .pl-txt b', x => x.getBoundingClientRect().width);
      check(`${label} : nom du client lisible (au moins 90 px)`, nameW >= 90, String(Math.round(nameW)));
      check(`${label} : pas de défilement horizontal`, await noOverflow(p));
      await p.click('#custTabs [data-seg=credit]'); await p.waitForTimeout(150);
      check(`${label} : onglet « Crédit en cours » utilisable`, await p.getAttribute('#custTabs [data-seg=credit]', 'aria-pressed') === 'true' && await noOverflow(p));
      await p.click('#custTabs [data-seg=all]'); await p.waitForTimeout(150);
      await p.screenshot({ path: path.join(OUT, name + '.png') });
      await p.click('#tableRows tr[data-id] [data-row-menu]'); await p.waitForTimeout(150);
      check(`${label} : menu d’actions dans l’écran`, await p.evaluate(() => { const r = document.querySelector('.row-menu')?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth; }));
      await p.keyboard.press('Escape');
      check(`${label} : aucune erreur JavaScript`, !e.length, e.join(' | '));
      await c.close();
    }

    // ---------- Rôle vente ----------
    ({ c, p, e } = await open('sales', devices['iPhone 13'])); await go(p);
    check('Vente : liste des clients, sans erreur', await visible(p, '#tableRows tr[data-id]') && !e.length, e.join(' | '));
    await c.close();
  } catch (err) { check('Exécution sans exception', false, err.stack); }
  await b.close(); srv.close();
  for (const r of results) console.log(r[0], r[1], r[2] ? '\n      ' + String(r[2]).slice(0, 400) : '');
  const ok = results.filter(r => r[0] === 'OK ').length; console.log(`\n${ok}/${results.length} vérifications réussies`);
  process.exit(ok === results.length ? 0 : 1);
});
