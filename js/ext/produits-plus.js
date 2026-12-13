/* LSM Business Manager V63, ajout de produits facilité pour la boutique :
   - « Dupliquer (nouveau format) » sur la fiche d'un produit : reprend la description, la composition, les allergènes,
     la conservation et la catégorie ; le nom du format, le conditionnement et le prix sont saisis par vous
     (aucun prix n'est inventé), le stock part de 0. Les photos d'origine peuvent être reprises en attendant
     celle du nouveau format : ce ne sont que des liens, aucune photo n'est copiée, remplacée ni supprimée.
   - « Fiches boutique à compléter » dans Boutique en ligne : ce qu'il manque à chaque produit en vente
     (photo, description, prix, conditionnement, composition, allergènes, conservation). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money } = X;
  const EDIT = ['owner', 'admin', 'manager', 'stock_manager'];
  const canEdit = () => EDIT.includes(A()?.state.profile?.role);
  const hasPhoto = p => !!(p.image_url || (Array.isArray(p.images) && p.images.length));

  /* ---------- Nouveau format à partir d'un produit existant ---------- */
  async function duplicate(app, id) {
    if (!navigator.onLine) return app.toast('La création d’un produit se fait en ligne.', true);
    const { data: p, error } = await app.sb.from('products').select('*').eq('id', id).maybeSingle();
    if (error || !p) return app.toast(error ? X.explain(error) : 'Produit introuvable.', true);
    const m = X.modal('Nouveau format', `<p class="muted">À partir de <b>${esc(p.name)}</b>${p.unit ? ` (${esc(p.unit)})` : ''}, ${money(p.sale_price)}. Repris : description, composition, allergènes, conservation et catégorie. À saisir : le nom, le conditionnement et le prix du nouveau format. Le stock commence à 0.</p>
      <div class="form-grid">
        <label class="field">Nom du nouveau format *<input name="name" required minlength="2" maxlength="120" placeholder="Ex. ${esc(p.name)} 250 g"></label>
        <label class="field">Conditionnement *<input name="unit" required maxlength="60" placeholder="Ex. pot de 250 g"></label>
        <label class="field">Prix de vente (FCFA) *<input name="sale_price" type="number" min="1" step="1" required placeholder="Prix fixé par la direction"></label>
        <label class="field">Référence (facultatif)<input name="sku" maxlength="60"></label>
      </div>
      ${hasPhoto(p) ? '<label class="field check-field"><input type="checkbox" name="photos"> Reprendre les photos du produit d’origine en attendant la photo du nouveau format</label>' : '<p class="muted small">Le produit d’origine n’a pas de photo : ajoutez celle du nouveau format juste après.</p>'}
      <label class="field check-field"><input type="checkbox" name="active"> Mettre en vente tout de suite (caisse et boutique)</label>
      <p class="muted small">Si vous le produisez, pensez à lui créer sa recette (pots obtenus par fournée) dans Recettes.</p>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary"><i class="fa-solid fa-copy" aria-hidden="true"></i> Créer le format</button>', { form: true });
    m.el.addEventListener('submit', async e => {
      e.preventDefault(); const f = m.el.elements;
      const name = f.name.value.trim(), price = Number(f.sale_price.value);
      if (name.toLowerCase() === String(p.name).trim().toLowerCase()) return app.toast('Donnez un nom différent du produit d’origine (ex. avec le poids).', true);
      if (!(price > 0)) return app.toast('Indiquez le prix de vente du nouveau format.', true);
      const row = { name, unit: f.unit.value.trim(), sale_price: price, sku: f.sku.value.trim() || null, stock_quantity: 0,
        is_active: f.active.checked, description: p.description, category_id: p.category_id, min_stock: p.min_stock ?? null };
      for (const k of ['ingredients', 'allergens', 'storage_instructions', 'shelf_life_days', 'target_margin_pct']) if (k in p) row[k] = p[k];
      if (f.photos?.checked) { if ('images' in p) row.images = Array.isArray(p.images) ? p.images : []; row.image_url = p.image_url || (Array.isArray(p.images) ? p.images[0] : null) || null; }
      const btn = m.el.querySelector('button[type=submit]'); btn.disabled = true;
      const { data: made, error: er } = await app.sb.from('products').insert(row).select('*').single();
      btn.disabled = false; if (er) return app.toast(X.explain(er), true);
      m.close(); app.toast(`« ${made.name} » créé${made.is_active ? ' et en vente' : ' (pas encore en vente)'}. Complétez sa fiche : photo du format, poids exact.`);
      if (app.state.page === 'products') app.renderTable?.('products');
      app.openForm('products', made);
    });
  }

  X.on('detailActions', (page, r) => page === 'products' && canEdit() && r?.id && !r._offline
    ? '<button type="button" class="icon-action" title="Dupliquer (nouveau format)" aria-label="Dupliquer (nouveau format)" data-ext="p-dup"><i class="fa-solid fa-clone"></i></button>' : '');
  X.on('detailAction', (action, page, row) => { if (action === 'p-dup' && page === 'products' && row?.id) duplicate(A(), row.id); });

  /* ---------- Boutique en ligne : fiches à compléter ---------- */
  const CHECKS = [
    ['photo', 'Photo', hasPhoto],
    ['description', 'Description', p => String(p.description || '').trim().length >= 30],
    ['price', 'Prix de vente', p => Number(p.sale_price) > 0],
    ['unit', 'Conditionnement', p => !!String(p.unit || '').trim()],
    ['ingredients', 'Composition', p => !('ingredients' in p) || !!String(p.ingredients || '').trim()],
    ['allergens', 'Allergènes', p => !('allergens' in p) || !!String(p.allergens || '').trim()],
    ['storage', 'Conservation', p => !('storage_instructions' in p) || !!String(p.storage_instructions || '').trim()]
  ];
  const baseShop = EXT.pages.shop && EXT.pages.shop.render;
  if (baseShop) EXT.pages.shop.render = async function (host, app) {
    await baseShop.call(this, host, app);
    if (!host.isConnected || !host.querySelector('.ext-kpis') || host.querySelector('#shopChecklist')) return;
    const { data, error } = await app.sb.from('products').select('*').eq('is_active', true).order('name');
    if (error) return;
    const list = (data || []).map(p => ({ p, miss: CHECKS.filter(c => !c[2](p)) }));
    const todo = list.filter(x => x.miss.length);
    const edit = canEdit();
    const sec = document.createElement('section'); sec.className = 'card pp-check'; sec.id = 'shopChecklist';
    sec.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-list-check" aria-hidden="true"></i> Fiches boutique à compléter</h3><span class="tone ${todo.length ? 'warn' : 'ok'}">${todo.length ? todo.length + ' à compléter' : 'Toutes complètes'}</span></div>
      <p class="muted" style="margin-top:0">Une fiche complète rassure et fait vendre. Les informations viennent de vous : rien n’est rempli à votre place.${edit ? ' Pour un nouveau poids ou un nouveau pot, ouvrez le produit puis touchez « Dupliquer (nouveau format) ».' : ''}</p>
      ${list.length ? `<div class="pp-list">${list.map(({ p, miss }) => {
        const done = CHECKS.length - miss.length;
        return `<div class="pp-row" data-id="${esc(p.id)}"><div class="pp-name"><b>${esc(p.name)}</b><small class="muted">${money(p.sale_price)}${p.unit ? ', ' + esc(p.unit) : ''}${Number(p.sale_price) > 0 ? '' : ', invisible dans la boutique tant qu’il n’a pas de prix'}</small>
            <div class="ext-bar ${miss.length ? 'warn' : 'ok'}" role="progressbar" aria-valuemin="0" aria-valuemax="${CHECKS.length}" aria-valuenow="${done}" aria-label="Fiche remplie à ${Math.round(done / CHECKS.length * 100)} %"><i style="width:${Math.round(done / CHECKS.length * 100)}%"></i></div></div>
          <div class="pp-miss">${miss.length ? miss.map(c => `<span class="tone warn">${esc(c[1])}</span>`).join(' ') : '<span class="tone ok">Complète</span>'}</div>
          ${edit ? `<div class="pp-act">${miss.length ? '<button type="button" class="btn light sm" data-fill>Compléter</button>' : ''}<button type="button" class="btn light sm" data-dup title="Dupliquer (nouveau format)"><i class="fa-solid fa-clone" aria-hidden="true"></i> Nouveau format</button></div>` : ''}</div>`;
      }).join('')}</div>` : '<p class="muted">Aucun produit en vente pour l’instant.</p>'}`;
    host.querySelector('.ext-kpis').after(sec);
    sec.addEventListener('click', e => {
      const id = e.target.closest('[data-id]')?.dataset.id; if (!id) return;
      if (e.target.closest('[data-dup]')) return duplicate(app, id);
      if (e.target.closest('[data-fill]')) { const r = (data || []).find(x => x.id === id); if (r) app.openForm('products', r); }
    });
  };

  window.MyraProducts = { duplicate: id => duplicate(A(), id) };
})();
