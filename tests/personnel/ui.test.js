// Tests navigateur V66 « Gestion du personnel » branchés sur la copie LOCALE de Supabase (vraie base, vraie Auth,
// vraie fonction myra-team lancée en local). Aucune donnée réelle. Usage : node tests/personnel/ui.test.js
// Prérequis : comme api.test.js (base locale migrée, fonction sur FN_URL).
const http = require('http'); const fs = require('fs'); const path = require('path');
const { execSync } = require('child_process'); const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '../..');
const API = process.env.SB_URL || 'http://127.0.0.1:54321'; const FN = process.env.FN_URL || 'http://127.0.0.1:8000/';
const ANON = process.env.SB_ANON; const DB = process.env.DB_URL || 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const sql = q => execSync(`psql "${DB}" -Atqc ${JSON.stringify(q)}`, { encoding: 'utf8' }).trim();
const cut = { next: false };
const OUT = path.join(__dirname, 'captures'); fs.mkdirSync(OUT, { recursive: true });
const results = []; const check = (n, ok, d = '') => { results.push([ok ? 'OK ' : 'ÉCHEC', n, d]); console.log(ok ? 'OK    ' : 'ÉCHEC ', n, ok ? '' : d); };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

srv.listen(0, async () => {
  const base = `http://localhost:${srv.address().port}/`;
  const b = await chromium.launch();
  const open = async (dev = { viewport: { width: 1440, height: 900 } }) => {
    const c = await b.newContext({ ...dev, serviceWorkers: 'block', acceptDownloads: true });
    await c.route('**/js/config.js', r => r.fulfill({ contentType: 'text/javascript', body: `window.MYRA_CONFIG={SUPABASE_URL:'${API}',SUPABASE_PUBLISHABLE_KEY:'${ANON}',STAFF_LOGIN_DOMAIN:'lsm.invalid',MAP_TILES:{url:'',attribution:'',maxZoom:19}};` }));
    // la fonction tourne en local hors du conteneur Supabase : on y redirige les appels
    await c.route('**/functions/v1/myra-team', async r => {
      if (cut.next && r.request().method() === 'POST') { cut.next = false; return r.abort('internetdisconnected'); } // coupure de réseau simulée
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }, body: 'ok' });
      const resp = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', authorization: r.request().headers().authorization || '' }, body: r.request().postData() });
      r.fulfill({ status: resp.status, headers: { 'content-type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: await resp.text() });
    });
    await c.addInitScript(() => { localStorage.setItem('myra_v29_ready', '1'); localStorage.setItem('myra_push_ask_later', String(Date.now())); });
    const p = await c.newPage(); const errs = []; p.on('pageerror', x => errs.push(x.message)); p.on('dialog', d => d.accept());
    await p.goto(base); await p.waitForSelector('#loginForm', { state: 'visible', timeout: 15000 });
    return { c, p, errs };
  };
  const login = async (p, id, pw) => { await p.fill('#email', id); await p.fill('#password', pw); await p.click('#loginBtn'); await p.waitForTimeout(3500); if (await p.$('#mfaLater')) await p.click('#mfaLater'); };
  const goStaff = async p => { await p.evaluate(() => window.MyraApp.navigate('staff')); await p.waitForSelector('#psRows table, #psRows .empty', { timeout: 15000 }); await p.waitForTimeout(400); };
  const kpi = async (p, label) => p.evaluate(l => { const k = [...document.querySelectorAll('#psKpis .kpi')].find(x => x.querySelector('small')?.textContent === l); return k ? Number(k.querySelector('strong, b, .kpi-value')?.textContent || k.innerText.match(/\d+/)?.[0]) : null; }, label);
  const flat = s => String(s || '').replace(/\s+/g, ' ').trim();
  try {
    // ---------- Données : base locale remise à zéro, 1 super administrateur + 3 fiches sans compte ----------
    sql(`delete from public.staff_import_batches; delete from public.employees; delete from auth.users; delete from public.audit_logs; delete from public.staff_roles where not is_system; delete from public.stock_locations where name = 'Dépôt Bacongo';`);
    const r = await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: { apikey: process.env.SB_SERVICE, Authorization: 'Bearer ' + process.env.SB_SERVICE, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'patronne@test.cg', password: 'Motdepasse-1', email_confirm: true, user_metadata: { full_name: 'Myra Patronne' } }) });
    const ownerId = (await r.json()).id; sql(`update public.profiles set job_role = 'owner', account_status = 'active', full_name = 'Myra Patronne' where id = '${ownerId}'`);
    sql(`insert into public.employees (first_name, last_name, full_name, phone, job_title, department) values ('Albert','SAMBA','Albert SAMBA','06 500 00 01','Cuisinier','Cuisine'), ('Béa','KOUBA','Béa KOUBA','06 500 00 02','Caissière','Vente'), ('Carine','MOUANDA','Carine MOUANDA','06 500 00 03','Plongeuse','Cuisine')`);

    let { c, p, errs } = await open();
    await p.screenshot({ path: path.join(OUT, '01-connexion.png') });
    check('Écran de connexion : champ « E-mail ou identifiant »', flat(await p.innerText('label[for=email]')).startsWith('E-mail ou identifiant') && await p.getAttribute('#email', 'type') === 'text');
    await login(p, 'patronne@test.cg', 'Motdepasse-1');
    check('Connexion du super administrateur', await p.isVisible('#appView'), flat(await p.innerText('#authMessage')));
    check('Rôle affiché : Super administrateur', flat(await p.innerText('#userRole')) === 'Super administrateur', await p.innerText('#userRole'));
    check('Menu : rubrique « Gestion du personnel »', await p.evaluate(() => [...document.querySelectorAll('nav *')].some(x => /GESTION DU PERSONNEL/i.test(x.textContent) && x.children.length === 0)));
    await goStaff(p);
    const btns = flat(await p.innerText('.page-head .actions'));
    check('Boutons : Ajouter, Importer, Créer les comptes en masse, Exporter', ['Ajouter un employé', 'Importer des employés', 'Créer les comptes en masse', 'Exporter la liste'].every(t => btns.includes(t)), btns);
    check('Indicateurs : 3 employés, 1 compte actif, 3 sans accès', await kpi(p, 'Employés') === 3 && await kpi(p, 'Comptes actifs') === 1 && await kpi(p, 'Sans accès') === 3, JSON.stringify([await kpi(p, 'Employés'), await kpi(p, 'Comptes actifs'), await kpi(p, 'Sans accès')]));
    await p.screenshot({ path: path.join(OUT, '02-liste.png'), fullPage: true });

    // ---------- Ajouter un employé (avec accès) ----------
    await p.click('#psAdd'); await p.waitForSelector('.modal [name=last_name]');
    await p.fill('.modal [name=last_name]', 'NKOUKA'); await p.fill('.modal [name=first_name]', 'Daniel'); await p.fill('.modal [name=phone]', '06 600 11 22');
    await p.fill('.modal [name=job_title]', 'Responsable boutique'); await p.fill('.modal [name=department]', 'Vente');
    await p.selectOption('.modal [name=site_id]', { label: 'Boutique Poto-Poto' }); await p.selectOption('.modal [name=contract_type]', 'cdi');
    await p.selectOption('.modal [name=role]', 'site_manager'); await p.screenshot({ path: path.join(OUT, '03-ajout.png') });
    await p.click('.modal [type=submit]'); await p.waitForSelector('.modal .tm-cred', { timeout: 15000 });
    const cred = await p.innerText('.modal .tm-cred');
    check('Ajout : identifiants affichés une fois (identifiant + mot de passe provisoire)', /Identifiant : daniel\.nkouka/.test(cred) && /Mot de passe provisoire : \S{12}/.test(cred), cred);
    const danielPw = cred.match(/Mot de passe provisoire : (\S+)/)[1];
    await p.screenshot({ path: path.join(OUT, '04-identifiants.png') });
    await p.click('.modal [data-close]'); await p.waitForTimeout(1200);
    check('Ajout : visible dans le tableau avec rôle et site', /Daniel NKOUKA[\s\S]*Responsable de site/.test(flat(await p.innerText('#psRows'))) && flat(await p.innerText('#psRows')).includes('Boutique Poto-Poto'));

    // ---------- Recherche et filtres ----------
    await p.fill('#psSearch', '600 11'); await p.waitForTimeout(200);
    check('Recherche par téléphone', (await p.$$('#psRows tbody tr')).length === 1);
    await p.fill('#psSearch', 'LSM-0'); await p.waitForTimeout(200);
    check('Recherche par matricule', (await p.$$('#psRows tbody tr')).length === 4, String((await p.$$('#psRows tbody tr')).length));
    await p.fill('#psSearch', 'plongeuse'); await p.waitForTimeout(200);
    check('Recherche par poste', (await p.$$('#psRows tbody tr')).length === 1);
    await p.fill('#psSearch', ''); await p.selectOption('#psDept', 'Cuisine'); await p.waitForTimeout(200);
    check('Filtre par département', (await p.$$('#psRows tbody tr')).length === 2);
    await p.selectOption('#psDept', ''); await p.selectOption('#psStatus', 'none'); await p.waitForTimeout(200);
    check('Filtre « Sans accès »', (await p.$$('#psRows tbody tr')).length === 3);
    await p.selectOption('#psStatus', ''); await p.selectOption('#psRole', 'site_manager'); await p.waitForTimeout(200);
    check('Filtre par rôle', (await p.$$('#psRows tbody tr')).length === 1);
    await p.selectOption('#psRole', '');

    // ---------- Créer les comptes en masse (fiches existantes) ----------
    await p.click('#psBulk'); await p.waitForSelector('.modal .ps-bulk');
    check('Création en masse : 3 fiches sans accès proposées, rôle deviné du poste', (await p.$$('.modal .ps-bulk [data-id]')).length === 3 && await p.$eval('.modal .ps-bulk [data-id] select', s => s.value) === 'cook');
    await p.screenshot({ path: path.join(OUT, '05-masse.png') });
    await p.click('.modal #psGo'); await p.waitForSelector('.modal .ps-cred-list', { timeout: 30000 });
    check('Création en masse : 3 comptes créés, liste des identifiants', (await p.$$('.modal .ps-cred-list > div')).length === 3);
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('.modal #psDl')]);
    const credCsv = fs.readFileSync(await dl.path(), 'utf8');
    check('Identifiants téléchargeables (CSV)', /albert\.samba/.test(credCsv) && credCsv.split('\n').length === 4, credCsv.slice(0, 200));
    await p.click('.modal [data-close]'); await p.waitForTimeout(1500);
    check('Indicateurs mis à jour : 5 comptes créés, 0 sans accès', await kpi(p, 'Comptes créés') === 5 && await kpi(p, 'Sans accès') === 0);

    // ---------- Import Excel puis CSV avec erreurs, doublons et reprise ----------
    await p.click('#psImport'); await p.setInputFiles('.modal #psFile', path.join(__dirname, 'exemple-import.xlsx'));
    await p.waitForSelector('.modal #psGo');
    check('Import Excel : 4 lignes prêtes', /4 prêtes/.test(flat(await p.innerText('.modal .ps-res-kpis'))), await p.innerText('.modal .ps-res-kpis'));
    await p.click('.modal #psGo'); await p.waitForSelector('.modal [data-creds]', { timeout: 30000 });
    check('Import Excel : 4 créés', /4 créés/.test(flat(await p.innerText('.modal #psRun'))), await p.innerText('.modal #psRun'));
    await p.click('.modal [data-close]'); await p.waitForTimeout(800);
    await p.click('#psImport'); await p.setInputFiles('.modal #psFile', path.join(__dirname, 'exemple-import.csv'));
    await p.waitForSelector('.modal #psGo'); await p.screenshot({ path: path.join(OUT, '06-import-apercu.png') });
    const k = flat(await p.innerText('.modal .ps-res-kpis'));
    check('Import CSV : aperçu 4 prêtes, 1 doublon, 3 à corriger', /4 prêtes/.test(k) && /1 doublon/.test(k) && /3 à corriger/.test(k), k);
    check('Import CSV : motif affiché par ligne', /Prénom manquant/.test(await p.innerText('.modal .ps-prev')) && /en double \(ligne 2\)/.test(await p.innerText('.modal .ps-prev')));
    cut.next = true; // la connexion tombe pendant l'envoi
    await p.click('.modal #psGo'); await p.waitForSelector('.modal [data-retry]', { timeout: 30000 });
    const run = flat(await p.innerText('.modal #psRun'));
    check('Import CSV : coupure de réseau, 4 échecs signalés sans rien perdre', /0 créé/.test(run) && /4 échecs/.test(run) && /Envoi interrompu/.test(run), run);
    await p.click('.modal [data-retry]'); await p.waitForFunction(() => /4 créés/.test(document.querySelector('.modal #psRun')?.innerText || '') && !document.querySelector('.modal #psRun .fa-spin'), null, { timeout: 30000 });
    check('Reprise des seuls échecs : les 4 lignes passent', /0 échec/.test(flat(await p.innerText('.modal #psRun'))), flat(await p.innerText('.modal #psRun')));
    check('Import CSV : la ligne au site inconnu est restée écartée', sql(`select count(*) from public.employees where last_name = 'NSONDE'`) === '0');
    await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, '07-import-resultat.png') });
    await p.click('.modal [data-close]'); await p.waitForTimeout(1200);
    check('Total : 12 employés en poste, 13 comptes', await kpi(p, 'Employés') === 12 && await kpi(p, 'Comptes créés') === 13, JSON.stringify([await kpi(p, 'Employés'), await kpi(p, 'Comptes créés')]));

    // ---------- Actions sur un compte ----------
    const menuFor = async name => { await p.fill('#psSearch', name); await p.waitForTimeout(200); await p.click('#psRows tbody tr [data-menu]'); await p.waitForSelector('.ps-menu'); };
    await menuFor('Béa KOUBA'); await p.screenshot({ path: path.join(OUT, '08-menu.png') });
    check('Menu d’une ligne : réinitialiser, suspendre, désactiver', /Réinitialiser[\s\S]*Suspendre[\s\S]*Désactiver/.test(await p.innerText('.ps-menu')));
    await p.click('.ps-menu [data-a=pw]'); await p.waitForSelector('.modal .tm-cred');
    const beaPw = (await p.innerText('.modal .tm-cred')).match(/Mot de passe provisoire : (\S+)/)[1]; await p.click('.modal [data-close]');
    check('Réinitialisation depuis l’écran', !!beaPw);
    await menuFor('Béa KOUBA'); await p.click('.ps-menu [data-a=suspend]'); await p.fill('.modal [name=reason]', 'Test'); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
    check('Suspension depuis l’écran : statut « Suspendu »', /Suspendu/.test(await p.innerText('#psRows tbody tr')));
    await menuFor('Béa KOUBA'); await p.click('.ps-menu [data-a=activate]'); await p.waitForTimeout(1500);
    check('Réactivation depuis l’écran', /Actif/.test(await p.innerText('#psRows tbody tr')));
    await menuFor('Carine MOUANDA'); await p.click('.ps-menu [data-a=disable]'); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
    await p.selectOption('#psStatus', 'left'); await p.waitForTimeout(200);
    check('Départ : fiche « Parti », accès désactivé', /Carine MOUANDA[\s\S]*Parti[\s\S]*Désactivé/.test(flat(await p.innerText('#psRows'))), flat(await p.innerText('#psRows')));
    await p.selectOption('#psStatus', ''); await p.fill('#psSearch', '');

    // ---------- Modifier une fiche (rôle) ----------
    await menuFor('Albert SAMBA'); await p.click('.ps-menu [data-a=edit]'); await p.waitForSelector('.modal [name=role]');
    await p.selectOption('.modal [name=role]', 'manager'); await p.fill('.modal [name=job_title]', 'Chef de cuisine'); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
    check('Modification : poste et rôle enregistrés', /Chef de cuisine[\s\S]*Gérant/.test(flat(await p.innerText('#psRows'))) && sql(`select p.role from public.profiles p join public.employees e on e.profile_id = p.id where e.last_name = 'SAMBA'`) === 'manager');
    await p.fill('#psSearch', '');

    // ---------- Export ----------
    const [ex] = await Promise.all([p.waitForEvent('download'), p.click('#psExport')]);
    const csv = fs.readFileSync(await ex.path(), 'utf8');
    check('Export de la liste (CSV Excel, 13 collaborateurs)', csv.startsWith('﻿Matricule;Nom;Prénom') && csv.trim().split('\r\n').length === 14 && !/Motdepasse|provisoire :/i.test(csv), String(csv.trim().split('\r\n').length));

    // ---------- Rôles ----------
    await p.click('[data-tab=roles]'); await p.waitForTimeout(300);
    check('Onglet Rôles : 10 rôles prévus', (await p.$$('#psRoles .ps-roles > div')).length === 10);
    await p.click('#psRoleAdd'); await p.fill('.modal [name=label]', 'Pâtissier'); await p.selectOption('.modal [name=base_role]', 'employee'); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
    check('Super administrateur : nouveau rôle « Pâtissier »', /Pâtissier[\s\S]*personnalisé/.test(flat(await p.innerText('#psRoles'))));
    await p.screenshot({ path: path.join(OUT, '09-roles.png'), fullPage: true });
    await p.click('[data-tab=imports]'); await p.waitForSelector('#psImports .ps-imports');
    check('Historique des imports : 3 lots', (await p.$$('#psImports .ps-imports > div')).length === 3);
    await p.click('[data-tab=list]');
    check('Aucune erreur JavaScript (super administrateur)', !errs.filter(e => !/Failed to fetch|relation .* does not exist|schema cache/i.test(e)).length, errs.join(' | '));
    await c.close();

    // ---------- Connexion d'un employé avec son identifiant + changement de mot de passe ----------
    ({ c, p, errs } = await open());
    await login(p, 'daniel.nkouka', danielPw);
    check('Connexion avec l’identifiant « daniel.nkouka »', await p.isVisible('#appView'), flat(await p.innerText('#authMessage')));
    await p.waitForSelector('.modal [name=pw]', { timeout: 8000 }).catch(() => {});
    check('Première connexion : choix du mot de passe demandé', await p.isVisible('.modal [name=pw]'));
    await p.screenshot({ path: path.join(OUT, '10-premier-mot-de-passe.png') });
    await p.fill('.modal [name=pw]', 'Daniel2026!'); await p.fill('.modal [name=pw2]', 'Daniel2026!'); await p.click('.modal [type=submit]'); await p.waitForTimeout(1500);
    check('Mot de passe personnel enregistré', sql(`select must_change_password from public.profiles where login = 'daniel.nkouka'`) === 'f');
    check('Rôle affiché : Responsable de site', flat(await p.innerText('#userRole')) === 'Responsable de site', await p.innerText('#userRole'));
    check('Responsable de site : pas d’accès à la gestion du personnel', !(await p.evaluate(() => window.MyraPerm.page('staff'))));
    await c.close();
    ({ c, p, errs } = await open());
    await login(p, 'bea.kouba', 'mauvais'); check('Mauvais mot de passe : message clair', /Identifiant ou mot de passe incorrect/.test(await p.innerText('#authMessage')));
    sql(`update auth.users set banned_until = now() + interval '1 day' where email = 'carine.mouanda@lsm.invalid'`);
    await login(p, 'carine.mouanda', 'x'); check('Compte désactivé : connexion refusée', !(await p.isVisible('#appView')));
    await c.close();

    // ---------- Téléphone ----------
    ({ c, p, errs } = await open(devices['iPhone 13']));
    await login(p, 'patronne@test.cg', 'Motdepasse-1'); await goStaff(p);
    check('Téléphone : pas de défilement horizontal', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await p.screenshot({ path: path.join(OUT, '11-telephone.png'), fullPage: false });
    await p.click('#psImport'); await p.waitForSelector('.modal #psDrop'); await p.screenshot({ path: path.join(OUT, '12-telephone-import.png') });
    await c.close();
  } catch (e) { check('Exécution sans interruption', false, e.stack); }
  await b.close(); srv.close();
  const ko = results.filter(x => x[0] !== 'OK ');
  console.log(`\n${results.length - ko.length}/${results.length} vérifications réussies`);
  fs.writeFileSync(path.join(__dirname, 'resultats-ui.txt'), results.map(x => x.join(' | ')).join('\n') + `\n\n${results.length - ko.length}/${results.length} réussies\n`);
  process.exit(ko.length ? 1 : 0);
});
