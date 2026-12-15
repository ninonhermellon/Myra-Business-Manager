// V68 : écran « Exercices comptables », bandeau de la Trésorerie et règles de texte, dans jsdom.
// Usage : node tests/unit/v68.unit.js <dossier de l'app>   (jsdom installé à côté)
const fs = require('fs'); const { JSDOM } = require('jsdom');
const REPO = process.argv[2] || '.';
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM('<!doctype html><body><div id="modalRoot"></div><div id="page"></div></body>', { runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window; const toasts = []; const calls = []; let printed = null; const navigated = [];
const acc = (name, type, carried, inn, out) => ({ id: name, name, type, carried, opening: 0, in: inn, out, balance: carried + inn - out, is_active: true });
const FY = {
  2026: { year: 2026, status: 'closing', carried_total: 0, in_total: 57000, out_total: 56000, balance_total: 1000, receivables: 3000, payables: 0, result: 7000,
    totals: { sales: 60000, sales_count: 18, collected: 57000, expenses: 53000, expenses_count: 7, returns: 0 }, accounts: [acc('Caisse principale', 'cash', 0, 57000, 56000), acc('MTN MoMo', 'mobile_money', 0, 0, 0)], can_close: true },
  2027: { year: 2027, status: 'open', carried_total: 1000, in_total: 3000, out_total: 0, balance_total: 4000, receivables: 0, payables: 0, result: null,
    totals: { sales: 0, sales_count: 0, collected: 3000, expenses: 0, expenses_count: 0, returns: 0 }, accounts: [acc('Caisse principale', 'cash', 1000, 3000, 0)], can_close: false }
};
const years = () => [{ year: 2027, status: 'open' }, { year: 2026, status: FY[2026].status }];
const sb = { async rpc(name, a = {}) {
  calls.push([name, a]);
  if (name === 'get_fiscal_year') { const y = a.p_year || 2027; return { data: { ...FY[y], years: years(), current_year: 2027 }, error: null }; }
  if (name === 'close_fiscal_year') { FY[a.p_year].status = 'closed'; FY[a.p_year].can_close = false; FY[a.p_year].closed_at = '2027-01-10T10:00:00Z'; FY[a.p_year].closed_by = 'Propriétaire'; return { data: { status: 'closed' }, error: null }; }
  return { error: { message: 'rpc inconnue ' + name } };
} };
w.MyraApp = { sb, toast: (m, bad) => toasts.push([m, !!bad]), state: { profile: { role: 'owner' } }, navigate: p => navigated.push(p),
  openPrintWindow: () => ({}), getCompanyDocumentInfo: async () => ({}), readOffline: () => null, writeOffline: () => {} };
w.MyraDoc = { write: (win, d) => { printed = d; } };
for (const f of ['js/ext/core.js', 'js/ext/exercice.js']) w.eval(fs.readFileSync(REPO + '/' + f, 'utf8'));
const X = w.MyraX; const $ = s => w.document.querySelector(s); const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const seen = []; const text = () => { const t = $('#page').textContent.replace(/\s+/g, ' '); seen.push(t); return t; };

(async () => {
  try {
    check('Menu « Exercices comptables » dans Suivi financier', X.EXT.groups.some(g => g.label === 'SUIVI FINANCIER' && g.items.some(i => i[0] === 'fiscal')));
    const host = $('#page');
    await X.EXT.pages.fiscal.render(host, w.MyraApp); await tick();
    check('Exercice en cours affiché par défaut (2027)', /Exercice 2027 en cours/.test(text()), text().slice(0, 200));
    check('Verrou automatique annoncé pour minuit', /sera clôturé et verrouillé automatiquement/.test(text()));
    check('Solde reporté de 2026 visible', /Solde reporté au 1er janvier/.test(text()) && /report à nouveau de 2026/.test(text()));
    check('Pas de bouton de clôture sur l’exercice en cours', !$('#fyClose'));
    check('Liste des exercices dans le sélecteur', [...$('#fyYear').options].map(o => o.value).join() === '2027,2026');
    const sel = $('#fyYear'); sel.value = '2026'; sel.onchange(); await tick();
    check('Exercice 2026 en clôture', /Exercice 2026 en clôture/.test(text()));
    check('Bouton « Clôturer 2026 » pour le propriétaire', !!$('#fyClose'));
    check('Résultat comptable affiché', /Bénéfice comptable/.test(text()));
    $('#fyPdf').click(); await tick();
    check('PDF de l’exercice', printed && printed.title === 'Exercice 2026' && printed.sections.length === 2);
    $('#fyClose').click(); await tick();
    seen.push($('#modalRoot').textContent); check('Fenêtre de confirmation explique le verrou', /plus aucune opération datée de 2026/.test($('#modalRoot').textContent));
    $('#modalRoot form').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await tick(80);
    check('Clôture demandée à la base', calls.some(([n, a]) => n === 'close_fiscal_year' && a.p_year === 2026));
    check('Message de confirmation', /Exercice 2026 clôturé/.test((toasts[toasts.length - 1] || [''])[0]));
    check('Exercice affiché comme clôturé', /Exercice 2026 clôturé le/.test(text()) && !$('#fyClose'));
    // Bandeau Trésorerie
    const strip = X.fiscalStrip({ ...FY[2027], years: [{ year: 2027, status: 'open' }, { year: 2026, status: 'closing' }] });
    check('Bandeau : solde reporté et rappel de clôture', /Solde reporté de 2026/.test(strip) && /attend sa clôture définitive/.test(strip));
    check('Date minimale d’un mouvement = 1er janvier du plus ancien exercice ouvert', X.fiscalMinDate({ years: [{ year: 2027, status: 'open' }, { year: 2026, status: 'closed' }] }) === '2027-01-01'
      && X.fiscalMinDate({ years: [{ year: 2027, status: 'open' }, { year: 2026, status: 'closing' }] }) === '2026-01-01');
    // Gérant : pas de bouton de clôture même si la base répond can_close faux
    // Règles d'écriture de l'utilisatrice sur les nouveaux textes
    seen.push(strip, JSON.stringify(printed), ...toasts.map(t => t[0]));
    const sql = fs.readFileSync(REPO + '/supabase/myra_v68_exercice_ohada.sql', 'utf8').split('\n').filter(l => !/^\s*--/.test(l)).join('\n');
    const visible = seen.join('\n') + '\n' + [...sql.matchAll(/(?:exception|warning) '([^']+)'/g)].map(m => m[1]).join('\n');
    check('Aucun « & » dans les textes', !/[A-Za-zÀ-ÿ] &(amp;)? [A-Za-zÀ-ÿ]/.test(visible));
    check('Aucun tiret comme séparateur dans les textes', !/ [-–—] /.test(visible), (visible.match(/.{20} [-–—] .{20}/) || [''])[0]);
    check('Aucun « · » dans les textes', !/ · /.test(visible));
    const app = fs.readFileSync(REPO + '/js/app.js', 'utf8');
    check('Finances : totaux de l’exercice', app.includes('Encaissements de l’exercice ${fyYear}') && app.includes('Dépenses de l’exercice'));
    const tr = fs.readFileSync(REPO + '/js/ext/tresorerie.js', 'utf8');
    check('Trésorerie : bandeau d’exercice', tr.includes('X.fiscalStrip(fy)') && tr.includes('X.fiscalMinDate(fy)'));
    const ca = fs.readFileSync(REPO + '/js/ext/compta.js', 'utf8');
    check('Comptabilité : périodes « Exercice » et bilan depuis le 1er janvier', ca.includes("'Exercice ' + y") && ca.includes('byExercice ? exStart : null'));
    const sw = fs.readFileSync(REPO + '/sw.js', 'utf8'); const html = fs.readFileSync(REPO + '/index.html', 'utf8');
    check('Fichier chargé et mis en cache (sw v56)', html.includes('js/ext/exercice.js') && sw.includes('./js/ext/exercice.js') && sw.includes('shell-v56'));
  } catch (e) { check('Exécution sans erreur', false, e.stack); }
  results.forEach(r => console.log(r.join(' | ')));
  const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`${results.length - ko}/${results.length}`); process.exit(ko ? 1 : 0);
})();
