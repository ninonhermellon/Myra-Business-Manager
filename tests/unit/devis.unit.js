// Essai unitaire de js/ext/devis.js dans jsdom (le navigateur automatique n'est pas disponible ici).
// Charge les vrais fichiers js/ext/core.js et js/ext/devis.js, avec une application et une base simulées.
const fs = require('fs'); const { JSDOM } = require('jsdom'); const crypto = require('crypto');
const REPO = process.argv[2];
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM(`<!doctype html><body><div id="modalRoot"></div><div id="toastRoot"></div></body>`, { runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window; w.crypto.randomUUID = () => crypto.randomUUID();
const toasts = []; let printed = null; let navigated = [], opened = [], rendered = [];
const P = [{ id: 'p1', name: 'Marinade Universelle 500g', unit: 'pot', sale_price: 3000, is_active: true }, { id: 'p2', name: 'Marinade Universelle 1Kg', unit: 'pot', sale_price: 5500, is_active: true }, { id: 'p3', name: 'Ancien produit', unit: 'pot', sale_price: 100, is_active: false }];
const C = [{ id: 'c1', full_name: 'Awa Ngoma', phone: '06 000 00 00' }];
const DB = { products: P, customers: C, quotes: [], quote_items: [], sales: [], sale_items: [] };
const lt = l => Math.round((l.quantity * l.unit_price - (l.discount || 0)) * 100) / 100;
const recompute = id => { const q = DB.quotes.find(x => x.id === id); if (!q) return; const st = DB.quote_items.filter(i => i.quote_id === id).reduce((n, i) => n + i.line_total, 0); q.subtotal = st; q.total = Math.max(0, st - (q.discount || 0)); };
let failNextItemsInsert = false; let role = 'owner';
function from(table) {
  const st = { table, filters: [], op: 'select', body: null, sel: '*', single: false };
  const run = () => {
    let rows = DB[table];
    const match = r => st.filters.every(([k, v]) => String(r[k]) === String(v));
    if (st.op === 'insert') {
      const list = (Array.isArray(st.body) ? st.body : [st.body]).map(r => ({ id: r.id || crypto.randomUUID(), ...r }));
      if (table === 'quote_items') { if (failNextItemsInsert) { failNextItemsInsert = false; return { error: { message: 'échec simulé' } }; } if (list.some(r => lt(r) < 0)) return { error: { message: 'remise ligne' } }; list.forEach(r => { r.line_total = lt(r); }); }
      if (table === 'quotes' && list.some(r => DB.quotes.some(q => q.quote_number === r.quote_number))) return { error: { message: 'duplicate key value violates unique constraint "quotes_quote_number_key"' } };
      rows.push(...list); if (table === 'quote_items') [...new Set(list.map(r => r.quote_id))].forEach(recompute);
      return { data: list, error: null };
    }
    if (st.op === 'update') { rows.filter(match).forEach(r => { Object.assign(r, st.body); if (table === 'quotes') recompute(r.id); }); return { data: [], error: null }; }
    if (st.op === 'delete') { const gone = rows.filter(match); DB[table] = rows.filter(r => !match(r)); if (table === 'quote_items') [...new Set(gone.map(r => r.quote_id))].forEach(recompute); return { data: [], error: null }; }
    let out = rows.filter(match).map(r => ({ ...r }));
    if (table === 'quotes' && /quote_items\(/.test(st.sel)) out = out.map(q => ({ ...q, customers: C.find(c => c.id === q.customer_id) || null, quote_items: DB.quote_items.filter(i => i.quote_id === q.id).map(i => ({ ...i, products: P.find(p => p.id === i.product_id) })) }));
    return { data: st.single ? out[0] || null : out, error: st.single && !out[0] ? { message: 'introuvable' } : null };
  };
  const b = {
    select(s) { st.sel = s || '*'; return b; }, eq(k, v) { st.filters.push([k, v]); return b; }, order() { return b; },
    single() { st.single = true; return b; }, maybeSingle() { st.single = true; return b; },
    insert(x) { st.op = 'insert'; st.body = x; return b; }, update(x) { st.op = 'update'; st.body = x; return b; }, delete() { st.op = 'delete'; return b; },
    then(res, rej) { return Promise.resolve(run()).then(res, rej); }
  };
  return b;
}
const sb = { from, async rpc(name, a) {
  if (name !== 'convert_quote_to_sale') return { error: { message: 'rpc inconnue' } };
  if (!['owner', 'admin', 'manager', 'sales'].includes(role)) return { error: { message: 'Accès refusé.' } };
  const q = DB.quotes.find(x => x.id === a.p_quote_id); if (!q) return { error: { message: 'Devis introuvable.' } };
  if (!['draft', 'sent', 'accepted'].includes(q.status)) return { error: { message: 'Ce devis ne peut plus être transformé (statut : ' + q.status + ').' } };
  const id = crypto.randomUUID(); DB.sales.push({ id, sale_number: 'VTE-T', status: 'draft', total: q.total });
  DB.quote_items.filter(i => i.quote_id === q.id).forEach(i => DB.sale_items.push({ sale_id: id, ...i }));
  q.status = 'converted'; q.converted_sale_id = id; return { data: { sale_id: id, sale_number: 'VTE-T' }, error: null };
} };
w.MyraApp = { sb, fetchAll: f => f(), toast: (m, bad) => toasts.push([m, !!bad]), state: { page: 'quotes', profile: { role: 'owner' }, user: { id: 'u1' } },
  renderTable: p => rendered.push(p), navigate: async p => { navigated.push(p); w.MyraApp.state.page = p; }, openSaleDetail: async id => opened.push(id),
  openPrintWindow: () => ({}), getCompanyDocumentInfo: async () => ({ name: 'Les saveurs de Myra' }), readOffline: () => null, writeOffline: () => {} };
w.MyraUI = { confirm: async () => true };
w.MyraDoc = { write: (win, d) => { printed = d; } };
for (const f of ['js/ext/core.js', 'js/ext/devis.js']) w.eval(fs.readFileSync(REPO + '/' + f, 'utf8'));
const $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const setSel = (el, v) => { el.value = v; el.onchange && el.onchange(); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const submit = async () => { $('#modalRoot form').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await tick(60); };
const lastToast = () => toasts[toasts.length - 1] || ['', false];
const runHook = (name, ...a) => (w.MyraExt.hooks[name] || []).map(fn => fn(...a));

(async () => {
  try {
    // 1. Nouveau devis
    await w.MyraQuotes.open({}); await tick();
    check('Éditeur ouvert avec une ligne', $$('.quote-line').length === 1);
    const l1 = $$('.quote-line')[0];
    check('Produit inactif absent de la liste', ![...l1.querySelector('.q-product').options].some(o => o.value === 'p3'));
    check('Prix du catalogue pré-rempli', l1.querySelector('.q-price').value === '3000', l1.querySelector('.q-price').value);
    check('Numéro automatique DEV-AAAAMMJJ-XXXX', /^DEV-\d{8}-[0-9A-F]{4}$/.test($('input[name="quote_number"]').value), $('input[name="quote_number"]').value);
    setVal(l1.querySelector('.q-qty'), '3');
    $('#qAddLine').click(); await tick(); const l2 = $$('.quote-line')[1];
    setSel(l2.querySelector('.q-product'), 'p2'); check('Changer de produit remet son prix', l2.querySelector('.q-price').value === '5500');
    setVal(l2.querySelector('.q-qty'), '2'); setVal(l2.querySelector('.q-disc'), '100');
    check('Total de ligne affiché', l2.querySelector('.q-line-total').value === '10900', l2.querySelector('.q-line-total').value);
    const sub = 9000 + 10900;
    setVal($('input[name="discount"]'), String(sub + 1)); await submit();
    check('Remise globale > sous-total : refusée, rien envoyé', DB.quotes.length === 0 && /remise globale/i.test(lastToast()[0]), lastToast()[0]);
    setVal(l2.querySelector('.q-disc'), '20000'); setVal($('input[name="discount"]'), '0'); await submit();
    check('Remise de ligne > montant : refusée, rien envoyé', DB.quotes.length === 0 && /remise d’une ligne/i.test(lastToast()[0]), lastToast()[0]);
    setVal(l2.querySelector('.q-disc'), '100'); setVal($('input[name="discount"]'), '500');
    check('Totaux en direct', $('#qSub').textContent.replace(/\s/g, '').includes(String(sub)) && $('#qTotal').textContent.replace(/\s/g, '').includes(String(sub - 500)), $('#qSub').textContent + ' / ' + $('#qTotal').textContent);
    setSel($('select[name="customer_id"]'), 'c1');
    await submit();
    const q = DB.quotes[0];
    check('Devis enregistré : en-tête + 2 lignes', !!q && DB.quote_items.filter(i => i.quote_id === q.id).length === 2);
    check('Totaux enregistrés = lignes − remise', q && q.subtotal === sub && q.total === sub - 500 && q.discount === 500 && q.customer_id === 'c1' && q.status === 'draft' && q.created_by === 'u1', JSON.stringify(q));
    check('Fenêtre fermée, message, liste rafraîchie', !$('#qLines') && /enregistré/.test(lastToast()[0]) && rendered.includes('quotes'));

    // 2. Numéro en double
    await w.MyraQuotes.open({}); await tick(); setVal($('input[name="quote_number"]'), q.quote_number); await submit();
    check('Numéro déjà utilisé : message clair, fenêtre gardée', /existe déjà/.test(lastToast()[0]) && !!$('#qLines') && DB.quotes.length === 1, lastToast()[0]);
    $('#modalRoot').innerHTML = '';

    // 3. Modification : lignes rechargées puis remplacées
    await w.MyraQuotes.open({ ...q }); await tick();
    const ls = $$('.quote-line');
    check('Modification : 2 lignes rechargées avec leurs valeurs', ls.length === 2 && ls.some(l => l.querySelector('.q-qty').value === '3') && ls.some(l => l.querySelector('.q-disc').value === '100'));
    setVal(ls[0].querySelector('.q-qty'), '5'); ls[1].querySelector('.q-remove').click(); setVal($('input[name="discount"]'), '0'); await submit();
    const items = DB.quote_items.filter(i => i.quote_id === q.id);
    check('Modification : lignes remplacées et totaux recalculés', items.length === 1 && items[0].quantity === 5 && q.total === 15000 && q.subtotal === 15000, JSON.stringify({ n: items.length, total: q.total }));

    // 4. Échec à l'envoi des nouvelles lignes : anciennes lignes remises en place
    await w.MyraQuotes.open({ ...q }); await tick(); setVal($$('.quote-line')[0].querySelector('.q-qty'), '9'); failNextItemsInsert = true; await submit();
    const items2 = DB.quote_items.filter(i => i.quote_id === q.id);
    check('Échec des nouvelles lignes : anciennes lignes remises, message d’erreur', items2.length === 1 && items2[0].quantity === 5 && q.total === 15000 && lastToast()[1], JSON.stringify({ n: items2.length, total: q.total }));
    $('#modalRoot').innerHTML = '';

    // 5. Fiche : actions
    let acts = runHook('detailActions', 'quotes', q).join('');
    check('Fiche : imprimer et transformer en vente', /q-print/.test(acts) && /q-convert/.test(acts));
    check('Autres fiches inchangées', runHook('detailActions', 'sales', {}).join('') === '');
    runHook('detailAction', 'q-print', 'quotes', q); await tick(80);
    check('Impression : gabarit MyraDoc avec numéro, produit, total, bon pour accord', printed && printed.kicker === 'DEVIS' && printed.number === q.quote_number && printed.items.some(i => i.name === 'Marinade Universelle 500g') && /15/.test(printed.grand[1].replace(/\s/g, '')) && /accord/.test(printed.signatures[0]), JSON.stringify(printed?.grand));

    // 6. Transformer en vente
    runHook('detailAction', 'q-convert', 'quotes', q); await tick(80);
    check('Transformer : vente brouillon créée, devis converti', DB.sales.length === 1 && q.status === 'converted' && q.converted_sale_id === DB.sales[0].id);
    check('Transformer : ouverture de Ventes puis de la fiche de la vente', navigated.includes('sales') && opened.includes(DB.sales[0].id));
    acts = runHook('detailActions', 'quotes', q).join('');
    check('Devis converti : plus de « Transformer », impression gardée', /q-print/.test(acts) && !/q-convert/.test(acts));
    await w.MyraQuotes.open({ ...q }); await tick();
    check('Devis converti : modification refusée', !$('#qLines') && /déjà été transformé/.test(lastToast()[0]));

    // 7. Droits
    w.MyraApp.state.profile.role = 'accountant';
    check('Comptable : pas de « Transformer en vente »', !/q-convert/.test(runHook('detailActions', 'quotes', { ...q, status: 'sent' }).join('')));
    w.MyraApp.state.profile.role = 'sales';
    check('Vendeur : « Transformer en vente » proposé', /q-convert/.test(runHook('detailActions', 'quotes', { ...q, status: 'sent' }).join('')));

    // 8. Hors connexion
    Object.defineProperty(w.navigator, 'onLine', { value: false, configurable: true });
    await w.MyraQuotes.open({}); await tick();
    check('Hors connexion : message clair, pas d’éditeur', !$('#qLines') && /Internet/.test(lastToast()[0]));
  } catch (e) { check('Exécution', false, e.stack); }
  const ok = results.filter(r => r[0] === 'OK ').length; results.forEach(r => console.log(r[0], r[1], r[2] ? '— ' + r[2] : ''));
  console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
})();
