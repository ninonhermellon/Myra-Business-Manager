/* Myra V60, Recettes à lignes d'ingrédients et production (base V62)
   - Éditeur de recette : produit, version, pots obtenus par fournée, ingrédients ligne par ligne (quantité, unité),
     coût estimé de la fournée et d'un pot, marge sur le prix de vente.
   - Deux modes par ingrédient (Matières premières) : suivi du stock (achat enregistré avant de produire) ou
     « coût seulement » pour les ingrédients frais achetés au marché (case à cocher sur la fiche de l'ingrédient).
   - Production : la quantité produite se renseigne avec « Terminer » ; la base refuse une saisie à la main. */
(() => {
  const X = window.MyraX, { A, esc, money, num } = X;
  const round2 = n => Math.round(Number(n || 0) * 100) / 100;
  const lineCost = (qty, m) => round2(Math.max(0, Number(qty) || 0) * Math.max(0, Number(m?.average_cost) || 0));

  /* Matières premières : case « coût seulement » ; Production : libellé de la quantité produite */
  X.on('config', config => {
    const pb = config.production_batches?.fields?.find(f => f[0] === 'produced_quantity');
    if (pb) pb[1] = 'Quantité produite (se renseigne avec « Terminer »)';
    const rc = config.recipes?.fields?.find(f => f[0] === 'yield_quantity'); if (rc) rc[1] = 'Pots obtenus par fournée';
  });
  X.whenReady(app => X.addField(app, 'raw_materials', ['cost_only', 'Ingrédient frais : compté au coût seulement, sans suivi du stock', 'checkbox'], 'Stock et coût'));
  Object.assign(X.EXT.labels, { cost_only: 'Coût seulement' });

  async function loadRefs() {
    const app = A();
    const [p, m] = await Promise.all([
      app.fetchAll(() => app.sb.from('products').select('id,name,unit,sale_price,is_active').order('name')),
      app.fetchAll(() => app.sb.from('raw_materials').select('id,name,unit,average_cost,stock_quantity,cost_only,is_active').order('name'))
    ]);
    if (p.error || m.error) throw new Error((p.error || m.error).message);
    return { products: p.data || [], materials: m.data || [] };
  }

  async function open(row = {}) {
    const app = A();
    if (!navigator.onLine) return app.toast('Les recettes se préparent avec Internet.', true);
    let refs, lines = [], versions = [];
    try {
      refs = await loadRefs();
      const v = await app.sb.from('recipes').select('id,product_id,version'); if (v.error) throw new Error(v.error.message); versions = v.data || [];
      if (row.id) { const r = await app.sb.from('recipe_items').select('raw_material_id,quantity,unit').eq('recipe_id', row.id); if (r.error) throw new Error(r.error.message); lines = r.data || []; }
    } catch (e) { return app.toast('Chargement impossible : ' + e.message, true); }
    const mats = refs.materials.filter(x => x.is_active !== false || lines.some(l => l.raw_material_id === x.id));
    if (!mats.length) return app.toast('Ajoutez d’abord vos ingrédients dans « Matières premières » (bouton « + »), puis revenez à la recette.', true);
    const prods = refs.products.filter(p => p.is_active !== false || p.id === row.product_id);
    const matById = Object.fromEntries(mats.map(x => [x.id, x])), prodById = Object.fromEntries(refs.products.map(x => [x.id, x]));
    const nextVersion = pid => Math.max(0, ...versions.filter(v => v.product_id === pid && v.id !== row.id).map(v => Number(v.version) || 0)) + 1;
    const pid0 = row.product_id || prods[0]?.id;
    const matOpts = sel => mats.map(x => `<option value="${esc(x.id)}"${x.id === sel ? ' selected' : ''}>${esc(x.name)}, ${esc(x.unit || '')}${x.cost_only ? ', coût seulement' : ''}</option>`).join('');
    const m = X.modal(row.id ? 'Modifier la recette' : 'Nouvelle recette', `
      <div class="form-grid">
        <label class="field">Produit<select name="product_id" required>${prods.map(p => `<option value="${esc(p.id)}"${p.id === pid0 ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
        <label class="field">Version<input name="version" type="number" min="1" step="1" required value="${Number(row.version || nextVersion(pid0))}"></label>
        <label class="field">Pots obtenus par fournée<input name="yield_quantity" type="number" min="0.001" step="any" required value="${row.yield_quantity ?? ''}" placeholder="ex. 20"></label>
        <label class="field check-field"><input name="is_active" type="checkbox"${row.id ? (row.is_active !== false ? ' checked' : '') : ' checked'}> Recette active (utilisée pour la production)</label>
        <label class="field full-span">Instructions de préparation<textarea name="instructions" maxlength="5000">${esc(row.instructions || '')}</textarea></label>
      </div>
      <div class="line-items"><div class="line-items-head"><b>Ingrédients pour une fournée</b><button type="button" class="btn light" id="rAddLine"><i class="fa-solid fa-plus"></i> Ajouter un ingrédient</button></div>
        <div id="rLines"></div>
        <div class="sale-total r-totals"><span>Coût de la fournée : <strong id="rBatch">0 FCFA</strong></span><span>Coût d’un pot : <strong id="rUnit">0 FCFA</strong></span><span id="rMarginBox">Marge : <strong id="rMargin">0 FCFA</strong></span></div>
      </div>
      <p class="muted">Les coûts viennent du coût moyen de chaque ingrédient (fiche « Matières premières »). Un ingrédient « coût seulement » n’a pas besoin d’achat enregistré pour produire ; les autres doivent être en stock.</p>`,
      `<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary" id="rSave"><i class="fa-solid fa-floppy-disk"></i> Enregistrer la recette</button>`, { form: true, wide: true, sub: 'Ingrédients, quantités et coût d’un pot' });
    const form = m.el, host = form.querySelector('#rLines');
    const read = () => [...host.querySelectorAll('.recipe-line')].map(x => ({ raw_material_id: x.querySelector('.r-mat').value, quantity: Number(x.querySelector('.r-qty').value), unit: x.querySelector('.r-unit').value.trim() }));
    function calc() {
      let batch = 0, missing = 0;
      host.querySelectorAll('.recipe-line').forEach(x => { const mt = matById[x.querySelector('.r-mat').value]; const c = lineCost(x.querySelector('.r-qty').value, mt); if (!Number(mt?.average_cost)) missing++; x.querySelector('.r-cost').value = c; x.querySelector('.r-mode').textContent = mt?.cost_only ? 'Coût seulement' : 'Stock : ' + num(mt?.stock_quantity) + ' ' + (mt?.unit || ''); batch += c; });
      const y = Number(form.elements.yield_quantity.value) || 0, unit = y > 0 ? round2(batch / y) : null, price = Number(prodById[form.elements.product_id.value]?.sale_price) || 0;
      form.querySelector('#rBatch').textContent = money(batch) + (missing ? ` (${missing} sans coût)` : '');
      form.querySelector('#rUnit').textContent = unit == null ? 'Non renseigné' : money(unit);
      form.querySelector('#rMargin').textContent = unit == null || !price ? 'Non renseigné' : money(price - unit) + ' (' + Math.round((price - unit) / price * 100) + ' %)';
      return { batch, unit };
    }
    function addLine(l = {}) {
      const div = document.createElement('div'); div.className = 'form-grid recipe-line';
      div.innerHTML = `<label class="field">Ingrédient<select class="r-mat">${matOpts(l.raw_material_id)}</select></label><label class="field">Quantité<input class="r-qty" type="number" min="0.001" step="any" value="${l.quantity ?? ''}"></label><label class="field">Unité<input class="r-unit" maxlength="20" value="${esc(l.unit || '')}"></label><label class="field">Coût<input class="r-cost" type="number" readonly value="0" tabindex="-1"></label><small class="r-mode muted"></small><button type="button" class="btn light r-remove" aria-label="Retirer l’ingrédient">Retirer</button>`;
      host.append(div);
      const sel = div.querySelector('.r-mat'), unit = div.querySelector('.r-unit');
      if (!l.unit) unit.value = matById[sel.value]?.unit || '';
      sel.onchange = () => { unit.value = matById[sel.value]?.unit || ''; calc(); };
      div.querySelectorAll('input').forEach(x => x.addEventListener('input', calc));
      div.querySelector('.r-remove').onclick = () => { div.remove(); calc(); };
      calc();
    }
    form.querySelector('#rAddLine').onclick = () => addLine();
    form.elements.yield_quantity.addEventListener('input', calc);
    form.elements.product_id.addEventListener('change', () => { if (!row.id) form.elements.version.value = nextVersion(form.elements.product_id.value); calc(); });
    (lines.length ? lines : [{}]).forEach(addLine);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const items = read(), fd = new FormData(form);
      if (!items.length) return app.toast('Ajoutez au moins un ingrédient.', true);
      if (items.some(l => !l.raw_material_id || !(l.quantity > 0) || !l.unit)) return app.toast('Vérifiez l’ingrédient, la quantité et l’unité de chaque ligne.', true);
      if (new Set(items.map(l => l.raw_material_id)).size !== items.length) return app.toast('Un même ingrédient apparaît deux fois : regroupez ses quantités sur une seule ligne.', true);
      const yieldQ = Number(fd.get('yield_quantity')); if (!(yieldQ > 0)) return app.toast('Indiquez le nombre de pots obtenus par fournée.', true);
      const head = { product_id: fd.get('product_id'), version: Number(fd.get('version')) || 1, yield_quantity: yieldQ, instructions: String(fd.get('instructions') || '').trim() || null, is_active: !!form.elements.is_active.checked, updated_at: new Date().toISOString() };
      const btn = form.querySelector('#rSave'); btn.disabled = true;
      try {
        await save(row, head, items);
        m.close(); app.toast(row.id ? 'Recette mise à jour.' : 'Recette enregistrée.');
        if (app.state.page === 'recipes') app.renderTable('recipes');
      } catch (err) {
        btn.disabled = false;
        app.toast('Enregistrement refusé : ' + (/recipes_product_id_version|duplicate/i.test(err.message) ? 'cette version existe déjà pour ce produit.' : err.message), true);
      }
    });
  }

  /* En-tête puis ingrédients ; en modification, les anciens ingrédients sont remis si l'envoi des nouveaux échoue. */
  async function save(row, head, items) {
    const sb = A().sb;
    if (!row.id) {
      const id = crypto.randomUUID();
      const { error } = await sb.from('recipes').insert({ id, ...head }); if (error) throw new Error(error.message);
      const ins = await sb.from('recipe_items').insert(items.map(l => ({ ...l, recipe_id: id })));
      if (ins.error) { await sb.from('recipes').delete().eq('id', id); throw new Error(ins.error.message); }
      return id;
    }
    const old = await sb.from('recipe_items').select('raw_material_id,quantity,unit,notes').eq('recipe_id', row.id); if (old.error) throw new Error(old.error.message);
    const up = await sb.from('recipes').update(head).eq('id', row.id); if (up.error) throw new Error(up.error.message);
    const del = await sb.from('recipe_items').delete().eq('recipe_id', row.id); if (del.error) throw new Error(del.error.message);
    const ins = await sb.from('recipe_items').insert(items.map(l => ({ ...l, recipe_id: row.id })));
    if (ins.error) { if ((old.data || []).length) await sb.from('recipe_items').insert(old.data.map(l => ({ ...l, recipe_id: row.id }))); throw new Error(ins.error.message); }
    return row.id;
  }

  /* Fiche recette imprimable */
  async function print(r) {
    const app = A();
    const { data: rec, error } = await app.sb.from('recipes').select('*,products(name,sale_price),recipe_items(quantity,unit,raw_materials(name,average_cost,cost_only))').eq('id', r.id).single();
    if (error || !rec) return app.toast('Impossible de charger la recette : ' + (error?.message || 'introuvable'), true);
    const items = rec.recipe_items || []; const batch = items.reduce((n, i) => n + lineCost(i.quantity, i.raw_materials), 0); const unit = rec.yield_quantity ? round2(batch / rec.yield_quantity) : 0;
    X.printDoc({ title: 'Recette ' + (rec.products?.name || ''), kicker: 'FICHE RECETTE', subtitle: (rec.products?.name || '') + ', version ' + rec.version,
      itemsTitle: 'Ingrédients pour une fournée',
      items: items.map(i => ({ name: i.raw_materials?.name || 'Ingrédient', meta: i.raw_materials?.cost_only ? 'Coût seulement' : 'Suivi du stock', qty: i.quantity, unit: i.unit, price: i.raw_materials?.average_cost || 0, total: lineCost(i.quantity, i.raw_materials) })),
      blocks: [['Pots par fournée', num(rec.yield_quantity)], ['Statut', rec.is_active ? 'Active' : 'Inactive']],
      sections: rec.instructions ? [{ title: 'Préparation', text: rec.instructions }] : [],
      totals: [['Coût de la fournée', money(batch)]], grand: ['Coût d’un pot', money(unit)] });
  }

  window.MyraRecipes = { open, print, lineCost };
  window.MyraForms = window.MyraForms || {}; window.MyraForms.recipes = open;
  X.on('detailActions', page => page === 'recipes' ? `<button type="button" class="icon-action" title="Imprimer la fiche recette" data-ext="r-print"><i class="fa-solid fa-print"></i></button>` : '');
  X.on('detailAction', (action, page, r) => { if (action === 'r-print') print(r); });
})();
