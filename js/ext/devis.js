/* Myra V59 — Devis à lignes de produits
   - Éditeur de devis : client, dates, statut, lignes de produits (prix du catalogue pré-rempli), remise par ligne
     et remise globale, totaux calculés en direct. La base recalcule aussi les totaux (déclencheurs V61).
   - Impression / PDF du devis au gabarit unique MyraDoc.
   - « Transformer en vente » : fonction convert_quote_to_sale (vente brouillon avec les mêmes lignes) ; le stock
     et la facture suivent ensuite la confirmation habituelle de la vente.
   Le formulaire générique (montants saisis à la main) n'est plus utilisé pour les devis. */
(() => {
  const X = window.MyraX, { A, esc, money, fdate, today, addDays, iso } = X;
  const UI = () => window.MyraUI || {};
  const OPEN = ['draft', 'sent', 'accepted'];
  const STATUS = [['draft', 'Brouillon'], ['sent', 'Envoyé'], ['accepted', 'Accepté'], ['rejected', 'Refusé'], ['expired', 'Expiré']];
  const round2 = n => Math.round(Number(n || 0) * 100) / 100;
  const lineTotal = l => round2(Math.max(0, Number(l.quantity) || 0) * Math.max(0, Number(l.unit_price) || 0) - Math.max(0, Number(l.discount) || 0));
  const newNumber = () => 'DEV-' + today().replaceAll('-', '') + '-' + crypto.randomUUID().replace(/-/g, '').slice(0, 4).toUpperCase();
  const canConvert = () => ['owner', 'admin', 'manager', 'sales'].includes(A()?.state?.profile?.role);

  async function ask(msg) { const ui = UI(); return ui.confirm ? ui.confirm(msg) : window.confirm(msg); }

  async function loadRefs() {
    const app = A();
    const [p, c] = await Promise.all([
      app.fetchAll(() => app.sb.from('products').select('id,name,unit,sale_price,is_active').order('name')),
      app.fetchAll(() => app.sb.from('customers').select('id,full_name,company_name,phone').order('full_name'))
    ]);
    if (p.error || c.error) throw new Error((p.error || c.error).message);
    return { products: p.data || [], customers: c.data || [] };
  }

  /* ---------- Éditeur ---------- */
  async function open(row = {}) {
    const app = A();
    if (!navigator.onLine) return app.toast('Les devis se préparent avec Internet : les totaux et les lignes sont vérifiés par la base.', true);
    if (row.id && !OPEN.includes(row.status)) return app.toast(row.status === 'converted' ? 'Ce devis a déjà été transformé en vente : il ne peut plus être modifié.' : 'Ce devis est clos : il ne peut plus être modifié.', true);
    let refs, lines = [];
    try {
      refs = await loadRefs();
      if (row.id) {
        const { data, error } = await app.sb.from('quote_items').select('id,product_id,quantity,unit_price,discount,line_total').eq('quote_id', row.id);
        if (error) throw new Error(error.message); lines = data || [];
      }
    } catch (e) { return app.toast('Chargement impossible : ' + e.message, true); }
    const products = refs.products, active = products.filter(p => p.is_active !== false);
    if (!active.length) return app.toast('Ajoutez d’abord un produit au catalogue.', true);
    const prodById = Object.fromEntries(products.map(p => [p.id, p]));
    const prodOpts = sel => products.filter(p => p.is_active !== false || p.id === sel).map(p => `<option value="${esc(p.id)}" data-price="${Number(p.sale_price || 0)}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}${p.unit ? ' · ' + esc(p.unit) : ''}</option>`).join('');
    const custOpts = refs.customers.map(c => `<option value="${esc(c.id)}"${c.id === row.customer_id ? ' selected' : ''}>${esc(c.company_name ? c.company_name + ' — ' + c.full_name : c.full_name)}${c.phone ? ' · ' + esc(c.phone) : ''}</option>`).join('');
    const d0 = row.quote_date || today(), v0 = row.valid_until || iso(addDays(new Date(), 15));
    const m = X.modal(row.id ? 'Modifier le devis ' + row.quote_number : 'Nouveau devis', `
      <div class="form-grid">
        <label class="field">N° de devis<input name="quote_number" required maxlength="40" value="${esc(row.quote_number || newNumber())}"></label>
        <label class="field">Client<select name="customer_id"><option value="">Client non précisé</option>${custOpts}</select></label>
        <label class="field">Date du devis<input name="quote_date" type="date" required value="${esc(String(d0).slice(0, 10))}"></label>
        <label class="field">Valable jusqu’au<input name="valid_until" type="date" value="${esc(String(v0).slice(0, 10))}"></label>
        <label class="field">Statut<select name="status">${STATUS.map(([k, l]) => `<option value="${k}"${(row.status || 'draft') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field">Remise globale (FCFA)<input name="discount" type="number" min="0" step="1" value="${Number(row.discount || 0)}"></label>
        <label class="field full-span">Notes<textarea name="notes" maxlength="2000">${esc(row.notes || '')}</textarea></label>
      </div>
      <div class="line-items"><div class="line-items-head"><b>Produits proposés</b><button type="button" class="btn light" id="qAddLine"><i class="fa-solid fa-plus"></i> Ajouter une ligne</button></div>
        <div id="qLines"></div>
        <div class="sale-total q-totals"><span>Sous-total : <strong id="qSub">0 FCFA</strong></span><span>Remise : <strong id="qDisc">0 FCFA</strong></span><span>Total du devis : <strong id="qTotal">0 FCFA</strong></span></div>
      </div>
      <p class="muted">Le prix du catalogue est proposé : vous pouvez l’ajuster ligne par ligne. Aucun stock n’est réservé par un devis.</p>`,
      `<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary" id="qSave"><i class="fa-solid fa-floppy-disk"></i> Enregistrer le devis</button>`, { form: true, wide: true, sub: 'Proposition de prix au client' });
    const form = m.el, host = form.querySelector('#qLines');
    const read = () => [...host.querySelectorAll('.quote-line')].map(x => ({ product_id: x.querySelector('.q-product').value, quantity: Number(x.querySelector('.q-qty').value), unit_price: Number(x.querySelector('.q-price').value), discount: Number(x.querySelector('.q-disc').value || 0) }));
    function calc() {
      let sub = 0;
      host.querySelectorAll('.quote-line').forEach(x => { const t = lineTotal({ quantity: x.querySelector('.q-qty').value, unit_price: x.querySelector('.q-price').value, discount: x.querySelector('.q-disc').value }); x.querySelector('.q-line-total').value = t; sub += t; });
      const disc = Math.max(0, Number(form.elements.discount.value) || 0);
      form.querySelector('#qSub').textContent = money(sub); form.querySelector('#qDisc').textContent = disc ? '− ' + money(disc) : money(0);
      form.querySelector('#qTotal').textContent = money(Math.max(0, sub - disc));
      return { sub: round2(sub), disc, total: round2(Math.max(0, sub - disc)) };
    }
    function addLine(l = {}) {
      const div = document.createElement('div'); div.className = 'form-grid quote-line';
      div.innerHTML = `<label class="field">Produit<select class="q-product">${prodOpts(l.product_id)}</select></label><label class="field">Quantité<input class="q-qty" type="number" min="0.001" step="0.001" value="${l.quantity ?? 1}"></label><label class="field">Prix unitaire (FCFA)<input class="q-price" type="number" min="0" step="1" value="${l.unit_price ?? ''}"></label><label class="field">Remise ligne (FCFA)<input class="q-disc" type="number" min="0" step="1" value="${Number(l.discount || 0)}"></label><label class="field">Total ligne<input class="q-line-total" type="number" readonly value="0" tabindex="-1"></label><button type="button" class="btn light q-remove" aria-label="Retirer la ligne">Retirer</button>`;
      host.append(div);
      const sel = div.querySelector('.q-product'), price = div.querySelector('.q-price');
      if (l.unit_price == null) price.value = sel.selectedOptions[0]?.dataset.price || 0;
      sel.onchange = () => { price.value = sel.selectedOptions[0]?.dataset.price || 0; calc(); };
      div.querySelectorAll('input').forEach(x => x.addEventListener('input', calc));
      div.querySelector('.q-remove').onclick = () => { div.remove(); calc(); };
      calc();
    }
    form.querySelector('#qAddLine').onclick = () => addLine();
    form.elements.discount.addEventListener('input', calc);
    (lines.length ? lines : [{}]).forEach(addLine);

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const items = read(), t = calc(), fd = new FormData(form);
      if (!items.length) return app.toast('Ajoutez au moins une ligne au devis.', true);
      if (items.some(l => !l.product_id || !(l.quantity > 0) || !(l.unit_price >= 0) || l.discount < 0)) return app.toast('Vérifiez les produits, quantités et prix de chaque ligne.', true);
      if (items.some(l => l.discount > l.quantity * l.unit_price)) return app.toast('La remise d’une ligne ne peut pas dépasser son montant.', true);
      if (t.disc > t.sub) return app.toast('La remise globale ne peut pas dépasser le sous-total.', true);
      const number = String(fd.get('quote_number') || '').trim(); if (!number) return app.toast('Indiquez un numéro de devis.', true);
      const btn = form.querySelector('#qSave'); btn.disabled = true;
      const head = { quote_number: number, customer_id: fd.get('customer_id') || null, quote_date: fd.get('quote_date'), valid_until: fd.get('valid_until') || null, status: fd.get('status'), discount: t.disc, notes: String(fd.get('notes') || '').trim() || null, updated_at: new Date().toISOString() };
      try {
        const id = await save(row, head, items, t);
        m.close(); app.toast(row.id ? 'Devis mis à jour.' : 'Devis ' + number + ' enregistré.');
        if (app.state.page === 'quotes') app.renderTable('quotes');
        else if (app.state.page === 'finance') app.navigate('finance');
        return id;
      } catch (err) {
        btn.disabled = false;
        app.toast('Enregistrement refusé : ' + (/quote_number|duplicate/i.test(err.message) ? 'ce numéro de devis existe déjà.' : err.message), true);
      }
    });
  }

  /* Enregistrement : en-tête puis lignes. La base recalcule chaque total de ligne et les totaux du devis.
     En modification, les anciennes lignes sont remises en place si l'envoi des nouvelles échoue. */
  async function save(row, head, items, t) {
    const sb = A().sb;
    if (!row.id) {
      const id = crypto.randomUUID();
      const { error } = await sb.from('quotes').insert({ id, ...head, subtotal: t.sub, total: t.total, created_by: A().state.user?.id || null });
      if (error) throw new Error(error.message);
      const ins = await sb.from('quote_items').insert(items.map(l => ({ ...l, quote_id: id, line_total: lineTotal(l) })));
      if (ins.error) { await sb.from('quotes').delete().eq('id', id); throw new Error(ins.error.message); }
      return id;
    }
    const old = await sb.from('quote_items').select('product_id,quantity,unit_price,discount').eq('quote_id', row.id);
    if (old.error) throw new Error(old.error.message);
    const del = await sb.from('quote_items').delete().eq('quote_id', row.id); if (del.error) throw new Error(del.error.message);
    const up = await sb.from('quotes').update({ ...head, subtotal: 0, total: 0 }).eq('id', row.id);
    const ins = up.error ? up : await sb.from('quote_items').insert(items.map(l => ({ ...l, quote_id: row.id, line_total: lineTotal(l) })));
    if (up.error || ins.error) {
      if (!up.error) await sb.from('quotes').update({ discount: Number(row.discount || 0) }).eq('id', row.id);
      if ((old.data || []).length) await sb.from('quote_items').insert(old.data.map(l => ({ ...l, quote_id: row.id })));
      throw new Error((up.error || ins.error).message);
    }
    return row.id;
  }

  /* ---------- Impression ---------- */
  async function print(r) {
    const app = A();
    const { data: q, error } = await app.sb.from('quotes').select('*,customers(full_name,company_name,phone,email,address),quote_items(quantity,unit_price,discount,line_total,products(name,unit))').eq('id', r.id).single();
    if (error || !q) return app.toast('Impossible de charger le devis : ' + (error?.message || 'introuvable'), true);
    const c = q.customers || {}, items = q.quote_items || [];
    if (!items.length) return app.toast('Ce devis n’a pas encore de lignes : modifiez-le pour ajouter les produits.', true);
    const expired = q.valid_until && q.valid_until < today() && OPEN.includes(q.status);
    X.printDoc({ title: 'Devis ' + q.quote_number, kicker: 'DEVIS', number: q.quote_number,
      status: q.status === 'converted' ? ['Accepté · transformé en vente', 'ok'] : q.status === 'accepted' ? ['Accepté', 'ok'] : expired || q.status === 'expired' ? ['Expiré', 'due'] : q.status === 'rejected' ? ['Refusé', 'due'] : ['En attente de votre accord', 'warn'],
      parties: [{ label: 'Devis pour', main: c.company_name || c.full_name || 'Client', lines: [c.company_name ? c.full_name : '', c.phone, c.email, c.address] },
        { label: 'Date du devis', main: fdate(q.quote_date), lines: [q.valid_until ? 'Valable jusqu’au ' + fdate(q.valid_until) : ''] },
        { label: 'Total proposé', main: money(q.total), lines: [] }],
      items: items.map(i => ({ name: i.products?.name || 'Article', unit: i.products?.unit, meta: Number(i.discount) ? 'Remise ' + money(i.discount) : '', qty: i.quantity, price: i.unit_price, total: i.line_total })),
      blocks: [['Validité', q.valid_until ? 'Jusqu’au ' + fdate(q.valid_until) : '15 jours'], ['Note', q.notes || ''], ['Conditions', 'Prix en FCFA. Les quantités sont préparées à réception de votre accord.']],
      totals: [['Sous-total', money(q.subtotal)], ...(Number(q.discount) ? [['Remise', '− ' + money(q.discount)]] : [])],
      grand: ['Total du devis', money(q.total)],
      signatures: ['Bon pour accord — date et signature du client'] });
  }

  /* ---------- Devis -> vente ---------- */
  async function convert(r) {
    const app = A();
    if (!navigator.onLine) return app.toast('La transformation en vente se fait avec Internet.', true);
    if (!await ask(`Transformer le devis ${r.quote_number} en vente ? Une vente brouillon est créée avec les mêmes produits et prix. Le stock ne bouge qu’à la confirmation de la vente.`)) return;
    const { data, error } = await app.sb.rpc('convert_quote_to_sale', { p_quote_id: r.id });
    if (error) return app.toast('Transformation refusée : ' + error.message, true);
    app.toast(`Vente brouillon ${data.sale_number} créée depuis le devis ${r.quote_number}.`);
    await app.navigate('sales');
    try { await app.openSaleDetail(data.sale_id); } catch (_) {}
  }

  window.MyraQuotes = { open, print, convert, lineTotal };
  window.MyraForms = window.MyraForms || {}; window.MyraForms.quotes = open;

  X.on('detailActions', (page, r) => {
    if (page !== 'quotes') return '';
    return `<button type="button" class="icon-action" title="Imprimer le devis" data-ext="q-print"><i class="fa-solid fa-file-signature"></i></button>`
      + (OPEN.includes(r.status) && canConvert() ? `<button type="button" class="icon-action" title="Transformer en vente" data-ext="q-convert"><i class="fa-solid fa-cart-arrow-down"></i></button>` : '');
  });
  X.on('detailAction', (action, page, r) => { if (action === 'q-print') print(r); if (action === 'q-convert') convert(r); });
})();
