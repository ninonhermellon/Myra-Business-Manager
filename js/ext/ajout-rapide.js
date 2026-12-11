/* LSM Business Manager V47, Bouton « + » : tout ajouter depuis n'importe quel écran
   (vente, caisse rapide, commande, encaissement, devis, retour, client, produit, stock, production, inventaire,
   matières premières, recette, approvisionnement, fournisseur, dépense, trésorerie, bon cadeau).
   Chaque raccourci n'apparaît que si le rôle de l'utilisateur a accès à l'écran correspondant. */
(() => {
  const A = () => window.MyraApp;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  /* Ouvre un écran puis clique sur son bouton d'ajout dès qu'il apparaît */
  function goAndClick(page, sel) {
    A().navigate(page);
    if (!sel) return;
    const t0 = Date.now();
    const tick = () => { const b = document.querySelector(sel); if (b) return b.click(); if (Date.now() - t0 < 5000) setTimeout(tick, 120); };
    setTimeout(tick, 150);
  }
  const form = page => () => A().openForm(page);

  // [groupe, icône, titre, détail, écran, action, couleur, rubrique des droits, rôles qui peuvent créer (vide = tous ceux qui voient la rubrique)]
  const STOCK = ['manager', 'stock_manager'];
  const ITEMS = () => [
    ['Ventes et clients', 'fa-receipt', 'Vente', 'Facture, livraison, encaissement', 'sales', () => A().openSaleWorkflow(), 'green', 'sales'],
    ['Ventes et clients', 'fa-cash-register', 'Caisse rapide', 'Vente au comptoir en 1 clic', 'pos', () => A().navigate('pos'), 'green', 'pos'],
    ['Ventes et clients', 'fa-bag-shopping', 'Commande client', 'À préparer et livrer', 'commandes', () => A().openOrderWorkflow(), 'green', 'commandes'],
    ['Ventes et clients', 'fa-money-bill-transfer', 'Encaissement', 'Paiement d’une vente', 'payments', () => A().openPaymentWorkflow(), 'green', 'finances', ['manager', 'sales', 'accountant']],
    ['Ventes et clients', 'fa-user-plus', 'Client', 'Fiche client et fidélité', 'customers', form('customers'), 'green', 'customers'],
    ['Ventes et clients', 'fa-file-signature', 'Devis', 'Proposition de prix', 'quotes', form('quotes'), 'green', 'sales'],
    ['Ventes et clients', 'fa-rotate-left', 'Retour client', 'Remboursement ou avoir', 'returns', () => goAndClick('returns', '#rtNew'), 'green', 'returns', ['manager', 'sales']],
    ['Produits et stock', 'fa-box', 'Produit', 'Photos, prix, description', 'products', form('products'), 'gold', 'products', STOCK],
    ['Produits et stock', 'fa-right-left', 'Entrée / sortie de stock', 'Ajustement, perte, réception', 'product_movements', form('product_movements'), 'gold', 'products', STOCK],
    ['Produits et stock', 'fa-industry', 'Lot de production', 'Fabrication du jour', 'production_batches', form('production_batches'), 'gold', 'products', [...STOCK, 'employee']],
    ['Produits et stock', 'fa-clipboard-check', 'Inventaire', 'Compter le stock réel', 'inventory', () => A().navigate('inventory'), 'gold', 'inventory', STOCK],
    ['Produits et stock', 'fa-wheat-awn', 'Matière première', 'Ingrédient, emballage', 'raw_materials', form('raw_materials'), 'gold', 'products', STOCK],
    ['Produits et stock', 'fa-dolly', 'Mouvement de matière', 'Entrée ou sortie d’ingrédient', 'raw_material_movements', form('raw_material_movements'), 'gold', 'products', STOCK],
    ['Produits et stock', 'fa-book-open', 'Recette', 'Composition d’un produit', 'recipes', form('recipes'), 'gold', 'products', STOCK],
    ['Achats et argent', 'fa-truck-ramp-box', 'Approvisionnement', 'Commande fournisseur', 'purchase_orders', () => A().openPurchaseWorkflow(), 'blue', 'products', [...STOCK, 'accountant']],
    ['Achats et argent', 'fa-handshake', 'Fournisseur', 'Nouveau fournisseur', 'suppliers', form('suppliers'), 'blue', 'products', [...STOCK, 'accountant']],
    ['Achats et argent', 'fa-wallet', 'Dépense', 'Charge ou sortie d’argent', 'expenses', form('expenses'), 'blue', 'finances', ['manager', 'accountant']],
    ['Achats et argent', 'fa-vault', 'Apport / retrait', 'Mouvement de trésorerie', 'treasury', () => A().navigate('treasury'), 'blue', 'treasury', ['accountant']],
    ['Achats et argent', 'fa-gift', 'Bon cadeau', 'Carte cadeau client', 'gift_cards', () => goAndClick('gift_cards', '#addBtn'), 'blue', 'gift_cards']
  ].filter(i => {
    if (A().isPage && !A().isPage(i[4]) && !A().config?.[i[4]]) return false;     // écran absent de cette version
    const P = window.MyraPerm; if (!P || P.all()) return true;                     // propriétaire / administrateur : tout
    const role = P.data?.role || A().state?.profile?.role;
    return P.page(i[7]) && (!i[8] || i[8].includes(role));                         // rubrique autorisée + rôle qui peut créer
  });

  let el = null, prevFocus = null;
  function close() { if (!el) return; el.remove(); el = null; document.body.classList.remove('has-dialog', 'qa-open'); try { prevFocus?.focus?.(); } catch (_) {} }
  function open() {
    if (!A()?.state?.user) return; if (el) return close();
    prevFocus = document.activeElement;
    el = document.createElement('div'); el.className = 'qa-back'; el.id = 'qaSheet';
    el.innerHTML = `<section class="qa-sheet" role="dialog" aria-modal="true" aria-labelledby="qaTitle">
        <span class="qa-grip" aria-hidden="true"></span>
        <div class="qa-head"><h2 id="qaTitle">Que voulez-vous ajouter ?</h2><button type="button" class="icon-action" data-qa-close aria-label="Fermer"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
        <label class="qa-search"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input id="qaQ" type="search" placeholder="Rechercher : vente, stock, client…" autocomplete="off" aria-label="Rechercher un raccourci"></label>
        <div class="qa-body" id="qaBody"></div></section>`;
    document.body.appendChild(el); document.body.classList.add('has-dialog', 'qa-open');
    const body = el.querySelector('#qaBody'), q = el.querySelector('#qaQ'); const items = ITEMS();
    const paint = () => {
      const f = norm(q.value); const list = items.map((it, i) => ({ it, i })).filter(({ it }) => !f || norm(it[2] + ' ' + it[3]).includes(f));
      if (!list.length) { body.innerHTML = '<p class="qa-empty">Aucun raccourci ne correspond.</p>'; return; }
      let last = ''; body.innerHTML = list.map(({ it, i }) => { const h = it[0] !== last ? `${last ? '</div>' : ''}<h3 class="qa-group">${esc(it[0])}</h3><div class="qa-grid">` : ''; last = it[0];
        return `${h}<button type="button" class="qa-item qa-${it[6]}" data-qa="${i}"><span class="qa-ico"><i class="fa-solid ${it[1]}" aria-hidden="true"></i></span><b>${esc(it[2])}</b><small>${esc(it[3])}</small></button>`; }).join('') + '</div>';
    };
    paint();
    q.addEventListener('input', paint);
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = body.querySelector('[data-qa]'); if (b) { e.preventDefault(); b.click(); } } });
    body.addEventListener('click', e => { const b = e.target.closest('[data-qa]'); if (!b) return; const it = items[Number(b.dataset.qa)]; close(); setTimeout(() => { try { it[5](); } catch (err) { A().toast?.('Ouverture impossible : ' + (err.message || err), true); } }, 30); });
    el.querySelector('[data-qa-close]').onclick = close;
    el.addEventListener('mousedown', e => { if (e.target === el) close(); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
    // Glisser vers le bas pour fermer (téléphone)
    const sheet = el.querySelector('.qa-sheet'); let y0 = null;
    sheet.addEventListener('touchstart', e => { if (body.scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
    sheet.addEventListener('touchend', e => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 90) close(); y0 = null; }, { passive: true });
    if (matchMedia('(min-width: 761px)').matches) q.focus(); else el.querySelector('[data-qa-close]').focus();
  }
  window.MyraQuick = { open, close, items: ITEMS };
  window.addEventListener('myra:navigate', close);
})();
