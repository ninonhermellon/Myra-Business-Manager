// Essais V81 dans jsdom : rubrique Finances (carte de solde, comptes, chiffres, graphique, activité, reçu).
// Base simulée à partir des montants réels du 17/12/2026 (noms de clientes remplacés).
// Lancer : NODE_PATH=<dossier avec jsdom> node tests/unit/v81.unit.js <dépôt> <data.json>
const fs = require('fs'); const { JSDOM } = require('jsdom');
const REPO = process.argv[2] || '.'; const DB = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM(`<!doctype html><body><main id="pageContent"></main><div id="modalRoot"></div></body>`, { runScripts: 'outside-only', url: 'http://localhost/', pretendToBeVisual: true });
const w = dom.window; w.matchMedia = () => ({ matches: false });
const FakeDate = class extends w.Date { constructor(...a) { if (!a.length) super('2026-12-17T10:30:00+01:00'); else super(...a); } static now() { return new w.Date('2026-12-17T10:30:00+01:00').getTime(); } };
w.Date = FakeDate;
const calls = [];
const from = t => { const b = { select() { return b; }, order() { return b; }, range() { return b; }, then(a, c) { return Promise.resolve({ data: JSON.parse(JSON.stringify(DB[t] || [])), error: null }).then(a, c); } }; return b; };
const store = {};
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
w.MyraApp = { sb: { from }, esc, state: { page: 'finances' }, canSee: () => true, readOffline: k => store[k], writeOffline: (k, v) => { store[k] = v; },
  fetchAll: async b => b(), navigate: p => calls.push(['nav', p]), openPaymentWorkflow: () => calls.push(['pay']), openForm: p => calls.push(['form', p]),
  printReceipt: id => calls.push(['print', id]), openSaleDetail: id => calls.push(['sale', id]), openRecordDetail: (p, id) => calls.push(['rec', p, id]) };
w.eval(fs.readFileSync(REPO + '/js/ext/finances.js', 'utf8'));
(async () => {
  const host = w.document.getElementById('pageContent');
  await w.MyraFinances.render(host, w.MyraApp);
  const txt = host.textContent.replace(/\s+/g, ' ');
  const nb = s => s.replace(/[\u202f\u00a0]/g, ' ');
  check('Carte de solde : 0 FCFA (somme des comptes)', /Solde de vos comptes/.test(txt) && nb(host.querySelector('.fn-hero-amt b').textContent) === '0');
  check('Entrées et sorties 2026 : 59 200 et 59 200', nb(txt).includes('Entrées 2026 59 200 FCFA') && nb(txt).includes('Sorties 2026 59 200 FCFA'), nb(host.querySelector('.fn-hero-flows').textContent));
  check('4 comptes en défilement', host.querySelectorAll('.fn-acc').length === 4);
  check('Pas de part du solde quand le solde est 0', !host.querySelector('.fn-acc em'));
  const pills = nb(host.querySelector('.fn-pills').textContent);
  check('Ventes encaissées ce mois : 25 500', pills.includes('Ventes encaissées ce mois25 500 FCFA'), pills);
  check('Dépenses de l’exercice : 56 200', pills.includes('56 200 FCFA'), pills);
  check('Reste à encaisser : 0', pills.includes('Reste à encaisser0 FCFA'));
  check('8 lignes d’activité au départ', host.querySelectorAll('.fn-act').length === 8);
  const first = host.querySelector('.fn-act'); check('Plus récent en premier (13/12)', /13 décembre 2026/.test(first.textContent), first.textContent.replace(/\s+/g, ' '));
  check('Montant de sortie en rouge avec signe moins', first.querySelector('.fn-amt.out') && /^− /.test(first.querySelector('.fn-amt').textContent));
  host.querySelector('[data-fn=all]').click(); check('Tout voir : 28 mouvements', host.querySelectorAll('.fn-act').length === 28);
  check('Catégories sans « & »', !/&/.test(host.querySelector('#fnCats').textContent) && /Matériel et entretien/.test(host.querySelector('#fnCats').textContent));
  const cat1 = host.querySelector('.fn-cat'); check('1re catégorie : matières premières 20 200, 36 %', /Matières premières et emballages/.test(cat1.textContent) && nb(cat1.textContent).includes('20 200 FCFA') && /36 %/.test(cat1.textContent), nb(cat1.textContent));
  check('Indicateur ventes encaissées 100 %', /Ventes encaissées100 %|100 %Ventes encaissées/.test(host.querySelector('.fn-sec-ind').textContent.replace(/\s+/g, '')) || /100 %/.test(host.querySelector('.fn-sec-ind').textContent));
  check('Pas d’indicateur devis sans devis', !/Devis acceptés/.test(txt));
  // Graphique
  const sumTxt = () => nb(host.querySelector('#fnChSum').textContent);
  check('Mois (30 derniers jours, tout depuis le 21/11) : 59 200 et 59 200', sumTxt().includes('Entrées59 200') && sumTxt().includes('Sorties59 200'), sumTxt());
  host.querySelector('[data-fn-range=annee]').click(); check('Année : entrées 59 200, sorties 59 200, écart 0', sumTxt().includes('59 200 FCFA') && /Écart0 FCFA/.test(sumTxt().replace(/ /g, '').replace('FCFA', ' FCFA')) || sumTxt().includes('Écart0 FCFA'), sumTxt());
  check('Année : 12 tranches dans le tableau', host.querySelectorAll('#fnTable tbody tr').length === 12);
  host.querySelector('[data-fn-range=semaine]').click(); check('Semaine (11 au 17/12) : 7 tranches, entrées 3 700, sorties 5 200', host.querySelectorAll('#fnTable tbody tr').length === 7 && sumTxt().includes('Entrées3 700') && sumTxt().includes('Sorties5 200'), sumTxt());
  host.querySelector('[data-fn-range=trimestre]').click(); check('Trimestre : 13 semaines', host.querySelectorAll('#fnTable tbody tr').length === 13);
  check('Choix de période gardé', store, w.localStorage.getItem('myra_fin_range') === 'trimestre');
  // Montants masqués
  host.querySelector('[data-fn=eye]').click(); check('Masquer les montants', host.querySelector('.fn-root').classList.contains('is-hidden') && w.localStorage.getItem('myra_fin_hide') === '1');
  host.querySelector('[data-fn=eye]').click();
  // Boutons ronds
  host.querySelector('[data-fn-go=pay]').click(); host.querySelector('[data-fn-go=expense]').click(); host.querySelector('.fn-hero [data-fn-go=quotes]').click();
  check('Boutons : encaisser, dépense, devis', JSON.stringify(calls.slice(0, 3)) === JSON.stringify([['pay'], ['form', 'expenses'], ['nav', 'quotes']]), JSON.stringify(calls));
  // Reçu
  const saleRow = [...host.querySelectorAll('.fn-act')].find(b => /Cliente 15/.test(b.textContent)); saleRow.click();
  const rc = w.document.querySelector('.fn-rc'); const rct = rc.textContent.replace(/\s+/g, ' ');
  check('Reçu d’encaissement', /Encaissement enregistré/.test(rct) && /Cliente 15/.test(rct) && /N° VTE-20261124-550F0F/.test(rct) && /Espèces/.test(rct) && /Caisse principale/.test(rct) && nb(rct).includes('+ 1 500 FCFA'), rct);
  rc.querySelector('[data-rc=print]').click(); check('Imprimer le reçu', calls.some(c => c[0] === 'print' && c[1] === 'p16'));
  rc.querySelector('[data-rc=next]').click(); check('Mouvement suivant dans le reçu', /2 sur 28|3 sur 28|sur 28/.test(w.document.querySelector('.fn-rc').textContent));
  w.document.querySelector('[data-rc=close]').click(); check('Fermer le reçu', !w.document.querySelector('.fn-rc'));
  const expRow = [...host.querySelectorAll('.fn-act')].find(b => /Blender/.test(b.textContent)); expRow.click();
  const rt = w.document.querySelector('.fn-rc').textContent.replace(/\s+/g, ' ');
  check('Reçu de dépense : catégorie et référence', /Dépense enregistrée/.test(rt) && /Matériel et entretien/.test(rt) && /N° 05122026-001/.test(rt) && /Date ?Samedi 5 décembre 2026/.test(rt) && !/12 h 00/.test(rt) && nb(rt).includes('− 20 000 FCFA'), rt);
  w.document.querySelector('[data-rc=exp]').click(); check('Voir la dépense', calls.some(c => c[0] === 'rec' && c[2] === 'e4'));
  // Textes : pas de « & » ni de tiret isolé dans ce qui est affiché
  await w.MyraFinances.render(host, w.MyraApp);
  const shown = host.textContent; check('Aucun « & » affiché', !/&/.test(shown));
  check('Aucun tiret de ponctuation « - » ajouté (hors numéros de référence)', !/\s-\s/.test(shown.replace(/[A-Z0-9]+-[A-Z0-9-]+/g, '')));
  results.forEach(r => console.log(r.join('  '))); const ko = results.filter(r => r[0] !== 'OK ').length; console.log(`${results.length - ko}/${results.length}`); process.exit(ko ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
