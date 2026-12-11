// V61 : essai dans jsdom des corrections d'affichage (alertes du tableau de bord posées d'un seul coup,
// empreinte des données, bouton « + » centré). Usage : node tests/unit/v61.unit.js <dossier de l'app>
const fs = require('fs'); const path = require('path'); const { JSDOM } = require('jsdom');
const REPO = process.argv[2] || '.';
const app = fs.readFileSync(path.join(REPO, 'js/app.js'), 'utf8');
const pick = name => { const i = app.indexOf('function ' + name + '('); if (i < 0) throw new Error(name); let d = 0, j = app.indexOf('{', i); for (let k = j; k < app.length; k++) { if (app[k] === '{') d++; else if (app[k] === '}' && --d === 0) return app.slice(i, k + 1); } };
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM('<!doctype html><body><div id="extDash" class="ext-dash"></div></body>', { runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window;
w.HOOKS = [];
w.eval(`const runHooks=(n,...a)=>window.HOOKS.map(fn=>fn(...a));const DASH_ALERTS_H='myra_dash_alerts_h';${pick('fillDashAlerts')};${pick('dashSig')};window.fill=fillDashAlerts;window.sig=dashSig;`);
const alert = (txt, ms) => slot => new Promise(r => setTimeout(() => { const b = w.document.createElement('button'); b.className = 'ext-alert'; b.textContent = txt; slot.append(b); r(); }, ms));
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const slot = w.document.getElementById('extDash');
  // 1. Premier affichage : rien n'apparaît tant que toutes les alertes ne sont pas prêtes, puis tout arrive ensemble
  w.HOOKS = [alert('A', 20), alert('B', 60), () => undefined];
  w.fill(slot, null);
  await wait(35); check('Alertes retenues tant que les modules répondent', slot.childElementCount === 0, slot.textContent);
  await wait(60); check('Alertes posées ensemble', slot.textContent === 'AB', slot.textContent);
  check('Hauteur mémorisée pour la prochaine ouverture', w.localStorage.getItem('myra_dash_alerts_h') !== null);
  // 2. Place réservée à l'ouverture suivante
  w.localStorage.setItem('myra_dash_alerts_h', '120');
  const s2 = w.document.createElement('div'); s2.className = 'ext-dash'; w.document.body.append(s2);
  w.HOOKS = [alert('C', 30)]; w.fill(s2, null);
  check('Place réservée pendant le chargement', s2.style.minHeight === '120px' && s2.classList.contains('is-pending'));
  await wait(50); check('Réserve retirée une fois les alertes posées', s2.style.minHeight === '' && !s2.classList.contains('is-pending') && s2.textContent === 'C');
  // 3. Nouvel affichage : les anciennes alertes restent visibles jusqu'aux nouvelles
  const s3 = w.document.createElement('div'); w.document.body.append(s3);
  const old = [...s2.childNodes];
  w.HOOKS = [alert('D', 30)]; w.fill(s3, old);
  check('Anciennes alertes gardées pendant l’actualisation', s3.textContent === 'C');
  await wait(50); check('Remplacées d’un coup par les nouvelles', s3.textContent === 'D', s3.textContent);
  // 4. Une alerte en retard (plus de 4 s) n'est pas perdue — simulé avec un module qui échoue
  const s4 = w.document.createElement('div'); w.document.body.append(s4);
  w.HOOKS = [() => Promise.reject(new Error('module absent')), alert('E', 10)]; w.fill(s4, null);
  await wait(30); check('Un module en erreur ne bloque pas les autres', s4.textContent === 'E', s4.textContent);
  // 5. Empreinte des données
  const d1 = { sales: [{ id: 1, total: 1500 }], customers: [], products: [], payments: [], cash_accounts: [], customer_orders: [] };
  const d2 = JSON.parse(JSON.stringify(d1)); const d3 = JSON.parse(JSON.stringify(d1)); d3.sales[0].total = 3000;
  check('Mêmes données : pas de nouvel affichage', w.sig(d1) === w.sig(d2));
  check('Données changées : nouvel affichage', w.sig(d1) !== w.sig(d3));
  // 6. Navigation silencieuse : pas de retour en haut
  check('Mise à jour en direct sans retour en haut', /keep=opts\.silent&&host\?\{y:window\.scrollY/.test(app) && /finally\{host\.style\.minHeight='';window\.scrollTo\(\{top:keep\.y/.test(app));
  // 7. Bouton « + » centré
  const css = fs.readFileSync(path.join(REPO, 'css/app.css'), 'utf8');
  check('Bouton « + » : icône centrée dans le cercle', /\.bottom-nav \.bn-plus:not\(\[hidden\]\)\{display:grid!important;place-items:center!important;padding:0!important/.test(css));
  // 8. Polices locales, plus d'appel à Google Fonts sur l'application
  const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  check('Polices servies par l’application', html.includes('css/app.css') && fs.readFileSync(path.join(REPO, 'css/app.css'), 'utf8').includes('dm-sans-latin.woff2') && !html.includes('fonts.googleapis.com') && fs.existsSync(path.join(REPO, 'assets/fonts/dm-sans-latin.woff2')));
  check('Images du haut avec taille connue', !/<img (?![^>]*width=)[^>]*logo/.test(html));
  results.forEach(r => console.log(r.join(' · ')));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`${results.length - ko}/${results.length}`); process.exit(ko ? 1 : 0);
})();
