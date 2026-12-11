// Essai unitaire de js/ext/recettes.js dans jsdom (le navigateur automatique n'est pas disponible ici).
// Charge les vrais fichiers js/ext/core.js et js/ext/recettes.js avec une application et une base simulées.
const fs = require('fs'); const { JSDOM } = require('jsdom'); const crypto = require('crypto');
const REPO = process.argv[2];
const results = []; const check = (n, ok, d = '') => results.push([ok ? 'OK ' : 'ÉCHEC', n, d]);
const dom = new JSDOM(`<!doctype html><body><div id="modalRoot"></div><div id="toastRoot"></div></body>`, { runScripts: 'outside-only', url: 'http://localhost/' });
const w = dom.window; w.crypto.randomUUID = () => crypto.randomUUID(); w.localStorage.setItem('myra_v29_ready', '1');
const toasts = []; let printed = null; const rendered = [];
const DB = {
  products: [{ id: 'p1', name: 'Marinade Universelle 500g', unit: 'pot', sale_price: 1500, is_active: true }, { id: 'p2', name: 'Marinade Universelle 1Kg', unit: 'pot', sale_price: 3000, is_active: true }],
  raw_materials: [{ id: 'm1', name: 'Persil', unit: 'botte', average_cost: 200, stock_quantity: 0, cost_only: true, is_active: true }, { id: 'm2', name: 'Sel', unit: 'kg', average_cost: 500, stock_quantity: 3, cost_only: false, is_active: true }, { id: 'm3', name: 'Ail', unit: 'kg', average_cost: 0, stock_quantity: 0, cost_only: true, is_active: true }],
  recipes: [], recipe_items: [], product_lots: []
};
let failNextItems = false;
function from(table) {
  const st = { filters: [], op: 'select', body: null, sel: '*', single: false };
  const run = () => {
    const match = r => st.filters.every(([k, v]) => String(r[k]) === String(v));
    if (st.op === 'insert') {
      const list = (Array.isArray(st.body) ? st.body : [st.body]).map(r => ({ id: r.id || crypto.randomUUID(), ...r }));
      if (table === 'recipe_items' && failNextItems) { failNextItems = false; return { error: { message: 'échec simulé' } }; }
      if (table === 'recipes' && list.some(r => DB.recipes.some(x => x.product_id === r.product_id && Number(x.version) === Number(r.version)))) return { error: { message: 'duplicate key value violates unique constraint "recipes_product_id_version_key"' } };
      DB[table].push(...list); return { data: list, error: null };
    }
    if (st.op === 'update') { DB[table].filter(match).forEach(r => Object.assign(r, st.body)); return { data: [], error: null }; }
    if (st.op === 'delete') { DB[table] = DB[table].filter(r => !match(r)); return { data: [], error: null }; }
    let out = DB[table].filter(match).map(r => ({ ...r }));
    if (table === 'recipes' && /recipe_items\(/.test(st.sel)) out = out.map(r => ({ ...r, products: DB.products.find(p => p.id === r.product_id), recipe_items: DB.recipe_items.filter(i => i.recipe_id === r.id).map(i => ({ ...i, raw_materials: DB.raw_materials.find(m => m.id === i.raw_material_id) })) }));
    return { data: st.single ? out[0] || null : out, error: st.single && !out[0] ? { message: 'introuvable' } : null };
  };
  const b = { select(s) { st.sel = s || '*'; return b; }, eq(k, v) { st.filters.push([k, v]); return b; }, order() { return b; }, limit() { return b; }, single() { st.single = true; return b; },
    insert(x) { st.op = 'insert'; st.body = x; return b; }, update(x) { st.op = 'update'; st.body = x; return b; }, delete() { st.op = 'delete'; return b; }, then(res, rej) { return Promise.resolve(run()).then(res, rej); } };
  return b;
}
const config = { raw_materials: { fields: [['name', 'Désignation', 'text', true], ['average_cost', 'Coût moyen', 'number']] }, production_batches: { fields: [['planned_quantity', 'Quantité prévue', 'number'], ['produced_quantity', 'Quantité produite', 'number']] }, recipes: { fields: [['yield_quantity', 'Rendement de la recette', 'number']] } };
const formSections = { raw_materials: [['Désignation', 'x', ['name']], ['Stock et coût', 'y', ['average_cost']]] };
w.MyraApp = { sb: { from }, config, formSections, fetchAll: f => f(), toast: (m, bad) => toasts.push([m, !!bad]), state: { page: 'recipes', profile: { role: 'owner' }, user: { id: 'u1' } },
  renderTable: p => rendered.push(p), navigate: async () => {}, openPrintWindow: () => ({}), getCompanyDocumentInfo: async () => ({}), readOffline: () => null, writeOffline: () => {} };
w.MyraUI = { confirm: async () => true }; w.MyraDoc = { write: (win, d) => { printed = d; } };
for (const f of ['js/ext/core.js', 'js/ext/devis.js', 'js/ext/recettes.js']) w.eval(fs.readFileSync(REPO + '/' + f, 'utf8'));
const $ = s => w.document.querySelector(s), $$ = s => [...w.document.querySelectorAll(s)];
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const setVal = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const setSel = (el, v) => { el.value = v; el.onchange && el.onchange(); el.dispatchEvent(new w.Event('change', { bubbles: true })); };
const submit = async () => { $('#modalRoot form').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await tick(60); };
const lastToast = () => toasts[toasts.length - 1] || ['', false];
const runHook = (name, ...a) => (w.MyraExt.hooks[name] || []).map(fn => fn(...a));
const digits = s => String(s || '').replace(/\s/g, '');

(async () => {
  try {
    // 0. Réglages des formulaires
    runHook('config', config);
    w.dispatchEvent(new w.Event('myra:navigate')); await tick(30);
    check('Matières premières : case « coût seulement » ajoutée dans « Stock et coût »', config.raw_materials.fields.some(f => f[0] === 'cost_only' && f[2] === 'checkbox') && formSections.raw_materials[1][2].includes('cost_only'));
    check('Production : la quantité produite indique qu’elle se renseigne avec « Terminer »', /Terminer/.test(config.production_batches.fields[1][1]));
    check('Recettes : rendement libellé « Pots obtenus par fournée »', config.recipes.fields[0][1] === 'Pots obtenus par fournée');
    check('Le formulaire Recettes passe par l’éditeur à lignes', typeof w.MyraForms.recipes === 'function' && typeof w.MyraForms.quotes === 'function');

    // 1. Sans ingrédient : message clair
    const saved = DB.raw_materials; DB.raw_materials = [];
    await w.MyraForms.recipes({}); await tick();
    check('Aucun ingrédient : message qui envoie vers « Matières premières »', !$('#rLines') && /Matières premières/.test(lastToast()[0]));
    DB.raw_materials = saved;

    // 2. Nouvelle recette
    await w.MyraForms.recipes({}); await tick();
    check('Éditeur ouvert : une ligne, version 1', $$('.recipe-line').length === 1 && $('input[name="version"]').value === '1');
    let L = $$('.recipe-line');
    setSel(L[0].querySelector('.r-mat'), 'm1'); setVal(L[0].querySelector('.r-qty'), '5');
    check('Unité reprise de l’ingrédient', L[0].querySelector('.r-unit').value === 'botte');
    check('Mode affiché : coût seulement', /Coût seulement/.test(L[0].querySelector('.r-mode').textContent));
    $('#rAddLine').click(); await tick(); L = $$('.recipe-line');
    setSel(L[1].querySelector('.r-mat'), 'm2'); setVal(L[1].querySelector('.r-qty'), '0.5');
    check('Mode affiché : stock disponible', /Stock : 3/.test(L[1].querySelector('.r-mode').textContent), L[1].querySelector('.r-mode').textContent);
    setVal($('input[name="yield_quantity"]'), '10');
    check('Coût de la fournée et d’un pot en direct', digits($('#rBatch').textContent).includes('1250') && digits($('#rUnit').textContent).includes('125'), $('#rBatch').textContent + ' / ' + $('#rUnit').textContent);
    check('Marge sur le prix de vente (1 500 − 125)', digits($('#rMargin').textContent).includes('1375') && /92 %/.test($('#rMargin').textContent), $('#rMargin').textContent);
    $('#rAddLine').click(); await tick(); L = $$('.recipe-line'); setSel(L[2].querySelector('.r-mat'), 'm1'); setVal(L[2].querySelector('.r-qty'), '1');
    await submit();
    check('Ingrédient en double : refusé avant envoi', DB.recipes.length === 0 && /deux fois/.test(lastToast()[0]));
    L[2].querySelector('.r-remove').click(); await tick();
    $('#rAddLine').click(); await tick(); L = $$('.recipe-line'); setSel(L[2].querySelector('.r-mat'), 'm3'); setVal(L[2].querySelector('.r-qty'), '1');
    check('Ingrédient sans coût signalé', /1 sans coût/.test($('#rBatch').textContent), $('#rBatch').textContent);
    setVal($('input[name="yield_quantity"]'), '0'); await submit();
    check('Rendement à 0 : refusé avant envoi', DB.recipes.length === 0 && /pots obtenus/.test(lastToast()[0]));
    setVal($('input[name="yield_quantity"]'), '10'); setVal($('textarea[name="instructions"]'), 'Cuire puis mixer.');
    await submit();
    const rec = DB.recipes[0], its = rec ? DB.recipe_items.filter(i => i.recipe_id === rec.id) : [];
    check('Recette enregistrée avec ses 3 ingrédients', !!rec && its.length === 3 && rec.product_id === 'p1' && rec.version === 1 && rec.yield_quantity === 10 && rec.is_active === true, JSON.stringify(rec));
    check('Lignes : ingrédient, quantité, unité', its.some(i => i.raw_material_id === 'm2' && i.quantity === 0.5 && i.unit === 'kg'));
    check('Fenêtre fermée, liste rafraîchie', !$('#rLines') && rendered.includes('recipes') && /enregistrée/.test(lastToast()[0]));

    // 3. Même produit : version suivante proposée ; version en double refusée avec message
    await w.MyraForms.recipes({}); await tick();
    check('Nouvelle recette du même produit : version 2 proposée', $('input[name="version"]').value === '2');
    setSel($$('.recipe-line')[0].querySelector('.r-mat'), 'm2'); setVal($$('.recipe-line')[0].querySelector('.r-qty'), '1'); setVal($('input[name="yield_quantity"]'), '5');
    setVal($('input[name="version"]'), '1'); await submit();
    check('Version déjà utilisée : message clair', /existe déjà/.test(lastToast()[0]) && DB.recipes.length === 1);
    $('#modalRoot').innerHTML = '';

    // 4. Modification
    await w.MyraForms.recipes({ ...rec }); await tick();
    check('Modification : 3 ingrédients rechargés', $$('.recipe-line').length === 3);
    $$('.recipe-line')[2].querySelector('.r-remove').click(); setVal($$('.recipe-line')[0].querySelector('.r-qty'), '6'); await submit();
    const its2 = DB.recipe_items.filter(i => i.recipe_id === rec.id);
    check('Modification : ingrédients remplacés', its2.length === 2 && its2.some(i => i.quantity === 6));
    await w.MyraForms.recipes({ ...rec }); await tick(); setVal($$('.recipe-line')[0].querySelector('.r-qty'), '9'); failNextItems = true; await submit();
    const its3 = DB.recipe_items.filter(i => i.recipe_id === rec.id);
    check('Échec à l’envoi : anciens ingrédients remis, message d’erreur', its3.length === 2 && its3.some(i => i.quantity === 6) && lastToast()[1]);
    $('#modalRoot').innerHTML = '';

    // 5. Fiche recette imprimable
    check('Fiche : « Imprimer la fiche recette »', /r-print/.test(runHook('detailActions', 'recipes', rec).join('')) && !/r-print/.test(runHook('detailActions', 'sales', {}).join('')));
    runHook('detailAction', 'r-print', 'recipes', rec); await tick(60);
    check('Impression : ingrédients, mode, coût d’un pot', printed && printed.kicker === 'FICHE RECETTE' && printed.items.length === 2 && printed.items.some(i => /Coût seulement/.test(i.meta)) && /145/.test(digits(printed.grand[1])), JSON.stringify(printed?.grand));

    // 6. Hors connexion
    Object.defineProperty(w.navigator, 'onLine', { value: false, configurable: true });
    await w.MyraForms.recipes({}); await tick();
    check('Hors connexion : message clair', !$('#rLines') && /Internet/.test(lastToast()[0]));
  } catch (e) { check('Exécution', false, e.stack); }
  const ok = results.filter(r => r[0] === 'OK ').length; results.forEach(r => console.log(r[0], r[1], r[2] ? '— ' + r[2] : ''));
  console.log(`\n${ok}/${results.length} vérifications réussies`); process.exit(ok === results.length ? 0 : 1);
})();
