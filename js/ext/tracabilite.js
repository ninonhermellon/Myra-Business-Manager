/* Myra V29, 1. Lots et dates limites, 2. Étiquettes QR, 3. Retours et réclamations */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, today, daysBetween } = X;

  /* ---------- Tables gérées par les écrans génériques ---------- */
  Object.assign(EXT.relations, {
    'relation-lot': ['product_lots', 'id,lot_number', 'lot_number'],
    'relation-sale': ['sales', 'id,sale_number', 'sale_number']
  });
  Object.assign(EXT.labels, {
    damaged: 'Produit abîmé', quality: 'Qualité / goût', delivery: 'Livraison', missing: 'Article manquant',
    none: 'Aucune', refund: 'Remboursement', voucher: 'Bon d’achat', replacement: 'Remplacement'
  });
  Object.assign(EXT.statusLabels, { open: 'Ouverte', resolved: 'Résolue' });
  EXT.moneyKeys.push('resolution_amount');

  EXT.config.product_lots = {
    title: 'Lots et dates limites', desc: 'Numéro de lot, date de fabrication et date limite de chaque production.', table: 'product_lots',
    search: ['lot_number', 'notes'],
    fields: [['product_id', 'Produit', 'relation-product', true], ['lot_number', 'Numéro de lot', 'text', true], ['production_date', 'Date de fabrication', 'date', true], ['expiry_date', 'Date limite (DLC)', 'date'], ['quantity_initial', 'Quantité produite', 'number'], ['quantity_remaining', 'Quantité restante', 'number'], ['notes', 'Notes', 'textarea']]
  };
  EXT.listViews.product_lots = { cols: ['lot_number', 'product_id', 'production_date', 'expiry_date', 'quantity_remaining'], title: 'product_id' };

  EXT.config.complaints = {
    title: 'Retours et réclamations', desc: 'Produits abîmés, clients mécontents : suivi et solution apportée.', table: 'complaints',
    search: ['description', 'category', 'status'],
    fields: [['customer_id', 'Client', 'relation-customer'], ['sale_id', 'Vente concernée', 'relation-sale'], ['product_id', 'Produit', 'relation-product'], ['lot_id', 'Lot concerné', 'relation-lot'], ['category', 'Type de problème', 'select', ['damaged', 'quality', 'delivery', 'missing', 'other'], true], ['description', 'Description', 'textarea', true], ['resolution', 'Solution apportée', 'select', ['none', 'refund', 'voucher', 'replacement']], ['resolution_amount', 'Montant remboursé / bon (FCFA)', 'number'], ['status', 'Statut', 'select', ['open', 'resolved', 'rejected']]]
  };
  EXT.listViews.complaints = { cols: ['created_at', 'customer_id', 'category', 'product_id', 'status', 'resolution_amount'], title: 'customer_id', amount: 'resolution_amount' };
  X.menu('TRAÇABILITÉ', [['lots', 'Lots et dates limites', 'fa-calendar-xmark'], ['labels', 'Étiquettes', 'fa-barcode'], ['complaints', 'Réclamations', 'fa-triangle-exclamation']], 3);

  const expiryState = l => {
    if (!l.expiry_date) return ['none', 'Sans date', 'neutral'];
    const d = daysBetween(today(), l.expiry_date);
    if (d < 0) return ['expired', `Expiré depuis ${-d} j`, 'bad'];
    if (d <= 7) return ['soon', d === 0 ? 'Expire aujourd’hui' : `Expire dans ${d} j`, 'warn'];
    if (d <= 30) return ['month', `Dans ${d} j`, 'info'];
    return ['ok', `Dans ${d} j`, 'ok'];
  };

  /* ---------- Page « Lots et dates limites » : vendre d'abord les plus anciens ---------- */
  EXT.pages.lots = {
    title: 'Lots et dates limites',
    async render(host, app) {
      X.loading(host, 'Chargement des lots…');
      let lots, products;
      try { [lots, products] = await Promise.all([X.load('product_lots', '*', 'expiry_date', true), X.load('products', 'id,name,unit,stock_quantity', 'name', true)]); } catch (e) { return X.errorPanel(host, e); }
      const pmap = new Map(products.map(p => [p.id, p]));
      const active = lots.filter(l => Number(l.quantity_remaining) > 0);
      const expired = active.filter(l => expiryState(l)[0] === 'expired'), soon = active.filter(l => expiryState(l)[0] === 'soon');
      const byProduct = new Map(); active.forEach(l => { if (!byProduct.has(l.product_id)) byProduct.set(l.product_id, l); });
      host.innerHTML = X.head('Lots et dates limites', 'Les lots sont classés du plus ancien au plus récent : vendez toujours le premier de la liste.', `<button class="btn light" type="button" id="lotLabels"><i class="fa-solid fa-qrcode"></i> Étiquettes</button><button class="btn primary" type="button" id="lotAdd"><i class="fa-solid fa-plus"></i> Nouveau lot</button>`)
        + X.kpis([['fa-boxes-stacked', 'Lots en stock', String(active.length), `${num(active.reduce((n, l) => n + Number(l.quantity_remaining), 0))} unités`, 'k-green'], ['fa-hourglass-half', 'À vendre en priorité', String(soon.length), 'Date limite dans 7 jours ou moins', 'k-amber'], ['fa-ban', 'Expirés', String(expired.length), expired.length ? 'À retirer de la vente' : 'Aucun lot expiré', 'k-pink'], ['fa-calendar-check', 'Produits suivis', String(byProduct.size), 'avec au moins un lot', 'k-blue']])
        + (byProduct.size ? `<section class="card ext-fefo"><div class="card-head"><h3>À vendre en premier</h3><span>un lot par produit</span></div><div class="fefo-list">${[...byProduct.values()].map(l => { const [, label, tone] = expiryState(l); const p = pmap.get(l.product_id); return `<button type="button" class="m-row" data-lot="${esc(l.id)}"><span class="m-ico i-${tone === 'bad' ? 'red' : tone === 'warn' ? 'amber' : 'green'}"><i class="fa-solid fa-jar"></i></span><span class="m-txt"><b>${esc(p?.name || 'Produit')}</b><small>Lot ${esc(l.lot_number)}, ${num(l.quantity_remaining)} restant(s)</small></span><span class="tone ${tone}">${esc(label)}</span></button>`; }).join('')}</div></section>` : '')
        + X.table(['Lot', 'Produit', 'Fabrication', 'Date limite', 'Restant', 'État'], lots.map(l => { const [, label, tone] = expiryState(l); return `<tr data-id="${esc(l.id)}" class="ext-click"><td data-role="title">${esc(l.lot_number)}</td><td data-role="meta">${esc(pmap.get(l.product_id)?.name || 'Non renseigné')}</td><td data-role="meta">${fdate(l.production_date)}</td><td data-role="meta">${fdate(l.expiry_date)}</td><td data-role="amount">${num(l.quantity_remaining)}</td><td data-role="meta">${Number(l.quantity_remaining) > 0 ? `<span class="tone ${tone}">${esc(label)}</span>` : '<span class="tone neutral">Épuisé</span>'}</td></tr>`; }), 'Aucun lot enregistré. Créez un lot à chaque production.');
      app.state.cache.product_lots = lots;
      app.state.names = app.state.names || {}; products.forEach(p => { app.state.names[p.id] = p.name; });
      host.querySelector('#lotAdd').onclick = () => app.openForm('product_lots', { lot_number: nextLotNumber(lots), production_date: today(), quantity_initial: '', quantity_remaining: '' });
      host.querySelector('#lotLabels').onclick = () => app.navigate('labels');
      host.querySelectorAll('[data-id],[data-lot]').forEach(el => el.addEventListener('click', () => app.openRecordDetail('product_lots', el.dataset.id || el.dataset.lot, lots)));
    }
  };
  function nextLotNumber(lots) {
    const base = 'LOT-' + today().replaceAll('-', ''); const n = lots.filter(l => String(l.lot_number).startsWith(base)).length + 1;
    return `${base}-${String(n).padStart(2, '0')}`;
  }

  /* ---------- 2. Étiquettes à code barre (V74) ----------
     Un code EAN 13 par produit et par format, attribué par la base et qui ne change jamais.
     Formats : planche A4 de 24 (70 × 37 mm), planche A4 de 65 petits autocollants (38 × 21 mm)
     à coller sur une étiquette existante, rouleau 50 × 30 mm, imprimante Bluetooth de la caisse. */
  const FORMATS = {
    a4_24: { name: 'Planche A4, 24 étiquettes', size: '70 × 37 mm', use: 'Étiquette complète : nom, format, prix, code barre, lot et date limite.', perPage: 24, icon: 'fa-table-cells' },
    a4_65: { name: 'Planche A4, 65 autocollants', size: '38 × 21 mm', use: 'Petit autocollant (nom, prix, code barre) à coller sur vos étiquettes actuelles.', perPage: 65, icon: 'fa-grip' },
    roll: { name: 'Rouleau d’étiquettes', size: '50 × 30 mm', use: 'Imprimante d’étiquettes thermique branchée à l’ordinateur.', perPage: 1, icon: 'fa-tape' },
    bt58: { name: 'Imprimante de la caisse', size: 'Rouleau 58 mm', use: 'Petite imprimante Bluetooth des tickets, sur papier adhésif.', perPage: 1, icon: 'fa-print' }
  };
  const LBL_CSS = {
    common: `*{box-sizing:border-box}.lb>*{flex-shrink:0}body{margin:0;font-family:Inter,'DM Sans',Arial,sans-serif;color:#111}.lb{overflow:hidden;display:flex;flex-direction:column;justify-content:center;break-inside:avoid}.lb-brand{font-size:6.5pt;letter-spacing:.06em;text-transform:uppercase;color:#033102;font-weight:700}.lb-name{font-weight:700;line-height:1.1}.lb-meta{color:#333}.lb-price{font-weight:800}.lb-code svg{display:block;width:100%;height:100%;shape-rendering:crispEdges}.lb-foot{font-size:6pt;color:#333;line-height:1.2}.lb-qr svg{width:100%;height:100%}`,
    a4_24: `@page{size:A4;margin:0}.sheet{display:grid;grid-template-columns:repeat(3,70mm);grid-auto-rows:37mm;padding:0.5mm 0 0}.lb{width:70mm;height:37mm;padding:2mm 4mm}.lb-top{display:flex;justify-content:space-between;align-items:baseline;gap:2mm}.lb-name{font-size:9.5pt}.lb-meta{font-size:7pt}.lb-price{font-size:12pt;white-space:nowrap}.lb-row{display:flex;gap:3mm;align-items:flex-end;margin-top:1mm}.lb-code{width:34mm;height:13mm;flex:none}.lb-side{flex:1;min-width:0}.lb-qr{width:13mm;height:13mm;margin-left:auto}`,
    a4_65: `@page{size:A4;margin:0}.sheet{display:grid;grid-template-columns:repeat(5,38.1mm);column-gap:2.5mm;grid-auto-rows:21.2mm;padding:10.7mm 4.7mm 0}.lb{width:38.1mm;height:21.2mm;padding:1.2mm 1.6mm;align-items:center;text-align:center}.lb-name{font-size:6.5pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.lb-price{font-size:7.5pt}.lb-code{width:31mm;height:11.5mm;margin-top:.6mm}`,
    roll: `@page{size:50mm 30mm;margin:0}.lb{width:50mm;height:30mm;padding:1.5mm 2.5mm;align-items:center;text-align:center;page-break-after:always}.lb:last-child{page-break-after:auto}.lb-name{font-size:8pt;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.lb-price{font-size:9pt}.lb-meta{font-size:6.5pt}.lb-code{width:38mm;height:12mm;margin-top:.6mm}`
  };
  EXT.pages.labels = {
    title: 'Étiquettes',
    async render(host, app) {
      X.loading(host);
      let products, lots = [], company = {};
      const base = 'id,name,unit,sale_price,sku,is_active,barcode';
      try { products = await X.load('products', base + ',allergens,storage_instructions', 'name', true).catch(() => X.load('products', base, 'name', true)); } catch (e) { return X.errorPanel(host, e); }
      try { lots = await X.load('product_lots', 'id,lot_number,product_id,expiry_date,production_date', 'production_date', false); } catch (_) { lots = []; }
      try { company = await app.getCompanyDocumentInfo(); } catch (_) {}
      const B = window.MyraBarcode; const brand = company.name || 'Les saveurs de Myra';
      const st = (() => { try { return JSON.parse(localStorage.getItem('myra_labels') || '{}'); } catch (_) { return {}; } })();
      const S = { fmt: FORMATS[st.fmt] ? st.fmt : 'a4_24', price: st.price !== false, brand: st.brand !== false, start: 1, showOff: false, qty: {}, lot: {} };
      const save = () => { try { localStorage.setItem('myra_labels', JSON.stringify({ fmt: S.fmt, price: S.price, brand: S.brand })); } catch (_) {} };
      const ok = p => B && B.isEan13(p.barcode);
      const list = () => products.filter(p => S.showOff || p.is_active !== false);
      host.innerHTML = X.head('Étiquettes à code barre', 'Un code par produit et par format, qui ne change jamais : imprimez autant d’étiquettes que de pots, la caisse les reconnaît au scan.')
        + `<section class="card lbx-card"><div class="card-head"><h3><i class="fa-solid fa-barcode" aria-hidden="true"></i> 1. Produits et quantités</h3><label class="lbx-off"><input type="checkbox" id="lbxOff"> Produits désactivés</label></div><div id="lbxRows" class="lbx-rows"></div></section>
        <section class="card lbx-card"><div class="card-head"><h3><i class="fa-solid fa-print" aria-hidden="true"></i> 2. Format d’impression</h3></div>
          <div class="lbx-fmts" role="radiogroup" aria-label="Format d’impression">${Object.entries(FORMATS).map(([k, f]) => `<button type="button" role="radio" class="lbx-fmt" data-fmt="${k}" aria-checked="false"><i class="fa-solid ${f.icon}" aria-hidden="true"></i><b>${esc(f.name)}</b><small>${esc(f.size)}</small><span>${esc(f.use)}</span></button>`).join('')}</div>
          <div class="lbx-opts"><label class="lbx-chk"><input type="checkbox" id="lbxPrice"> Afficher le prix</label><label class="lbx-chk"><input type="checkbox" id="lbxBrand"> Afficher le nom de la marque</label><label class="field lbx-start">Commencer à l’étiquette n°<input type="number" id="lbxStart" min="1" value="1" inputmode="numeric"></label></div>
          <div class="lbx-bottom"><div class="lbx-prev"><span class="muted small">Aperçu</span><div id="lbxPrev"></div></div><div class="lbx-go"><p id="lbxSum" class="lbx-sum"></p><button type="button" class="btn primary" id="lbxPrint"><i class="fa-solid fa-print" aria-hidden="true"></i> Imprimer</button></div></div></section>
        <section class="card lbx-tip"><i class="fa-solid fa-lightbulb" aria-hidden="true"></i><div><b>Vous gardez votre maquette ?</b><p>Téléchargez une seule fois l’image du code barre de chaque produit (bouton « Image du code ») et placez la sur votre maquette. Le code ne change jamais : vous réimprimez ensuite comme d’habitude, et chaque pot passe au scan en caisse.</p></div></section>`;
      const $ = s => host.querySelector(s);
      const meta = p => [p.unit].filter(Boolean).join(' ');
      const lotOf = p => lots.find(l => l.id === S.lot[p.id]);
      const one = (p, fmt) => {
        const l = lotOf(p); const code = ok(p) ? B.svg(p.barcode, { height: fmt === 'a4_65' ? 40 : 46 }) : (X.qrSvg ? `<span class="lb-qr">${X.qrSvg('MYRA:PRODUIT:' + p.id, 2)}</span>` : '');
        const price = S.price && Number(p.sale_price) ? `<span class="lb-price">${money(p.sale_price)}</span>` : '';
        if (fmt === 'a4_65') return `<div class="lb"><span class="lb-name">${esc(p.name)}</span>${price}<span class="lb-code">${code}</span></div>`;
        if (fmt === 'roll') return `<div class="lb">${S.brand ? `<span class="lb-brand">${esc(brand)}</span>` : ''}<span class="lb-name">${esc(p.name)}</span>${price}<span class="lb-code">${code}</span>${l ? `<span class="lb-foot">Lot ${esc(l.lot_number)}${l.expiry_date ? ', à consommer avant le ' + fdate(l.expiry_date) : ''}</span>` : ''}</div>`;
        return `<div class="lb">${S.brand ? `<span class="lb-brand">${esc(brand)}</span>` : ''}<div class="lb-top"><span class="lb-name">${esc(p.name)}</span>${price}</div><span class="lb-meta">${esc(meta(p))}</span><div class="lb-row"><span class="lb-code">${code}</span><span class="lb-side lb-foot">${p.allergens ? `<b>Allergènes : ${esc(p.allergens)}</b><br>` : ''}${p.storage_instructions ? esc(p.storage_instructions) + '<br>' : ''}${l ? `Lot ${esc(l.lot_number)}${l.expiry_date ? '<br>À consommer avant le ' + fdate(l.expiry_date) : ''}` : ''}</span></div></div>`;
      };
      const chosen = () => list().filter(p => Number(S.qty[p.id]) > 0);
      const count = () => chosen().reduce((n, p) => n + Number(S.qty[p.id]), 0);
      const rows = () => {
        $('#lbxRows').innerHTML = list().length ? list().map(p => { const pl = lots.filter(l => l.product_id === p.id); return `<div class="lbx-row ${p.is_active === false ? 'off' : ''}" data-id="${esc(p.id)}">
          <div class="lbx-prod"><b>${esc(p.name)}</b><small>${money(p.sale_price)}${p.is_active === false ? ', désactivé' : ''}</small></div>
          <div class="lbx-code">${ok(p) ? `<span class="lbx-svg">${B.svg(p.barcode, { height: 34 })}</span>` : `<span class="lbx-wait"><i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> Code en attente de la mise à jour</span>`}</div>
          ${pl.length ? `<label class="field lbx-lot">Lot<select data-lot><option value="">Sans lot</option>${pl.map(l => `<option value="${esc(l.id)}" ${S.lot[p.id] === l.id ? 'selected' : ''}>${esc(l.lot_number)}${l.expiry_date ? ', DLC ' + fdate(l.expiry_date) : ''}</option>`).join('')}</select></label>` : '<span class="lbx-lot muted small">Aucun lot</span>'}
          <label class="field lbx-qty">Étiquettes<input type="number" min="0" max="2000" step="1" inputmode="numeric" data-qty value="${Number(S.qty[p.id]) || 0}"></label>
          <div class="lbx-acts">${ok(p) ? `<button type="button" class="btn light sm" data-png><i class="fa-solid fa-image" aria-hidden="true"></i> Image du code</button>` : ''}</div></div>`; }).join('') : '<p class="muted">Ajoutez d’abord vos produits.</p>';
        host.querySelectorAll('.lbx-row').forEach(r => { const id = r.dataset.id; const p = products.find(x => x.id === id);
          r.querySelector('[data-qty]').oninput = e => { S.qty[id] = Math.max(0, Math.min(2000, Math.floor(Number(e.target.value) || 0))); paint(); };
          r.querySelector('[data-lot]')?.addEventListener('change', e => { S.lot[id] = e.target.value; paint(); });
          r.querySelector('[data-png]')?.addEventListener('click', async () => { try { B.download(await B.png(p.barcode), `Code barre ${p.name} ${p.barcode}.png`.replace(/[\\/:*?"<>|]/g, '')); app.toast('Image du code téléchargée : ajoutez la à votre maquette.'); } catch (e) { app.toast(e.message || 'Téléchargement impossible.', true); } }); });
      };
      const paint = () => {
        host.querySelectorAll('[data-fmt]').forEach(b => { const on = b.dataset.fmt === S.fmt; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
        $('#lbxPrice').checked = S.price; $('#lbxBrand').checked = S.brand;
        const pages = ['a4_24', 'a4_65'].includes(S.fmt); $('.lbx-start').hidden = !pages; $('#lbxBrand').closest('label').hidden = S.fmt === 'a4_65' || S.fmt === 'bt58'; $('#lbxStart').max = FORMATS[S.fmt].perPage;
        const p = chosen()[0] || list()[0];
        $('#lbxPrev').innerHTML = p ? `<div class="lbx-paper f-${S.fmt}">${S.fmt === 'bt58' ? `<div class="lb"><span class="lb-name">${esc(p.name)}</span>${S.price ? `<span class="lb-price">${money(p.sale_price)}</span>` : ''}<span class="lb-code">${ok(p) ? B.svg(p.barcode, { height: 40 }) : ''}</span></div>` : one(p, S.fmt)}</div>` : '';
        const n = count(), per = FORMATS[S.fmt].perPage, start = pages ? Math.max(1, Math.min(per, Number($('#lbxStart').value) || 1)) : 1;
        const sheets = pages ? Math.ceil((n + start - 1) / per) : 0;
        $('#lbxSum').innerHTML = n ? `<b>${num(n)} étiquette${n > 1 ? 's' : ''}</b>${pages ? `, ${sheets} planche${sheets > 1 ? 's' : ''} A4` : ''}${chosen().some(x => !ok(x)) ? '<br><span class="txt-warn">Un produit sans code barre recevra un QR code à la place.</span>' : ''}` : 'Indiquez le nombre d’étiquettes de chaque produit.';
        $('#lbxPrint').disabled = !n; $('#lbxPrint').innerHTML = `<i class="fa-solid fa-print" aria-hidden="true"></i> Imprimer${n ? ' ' + num(n) + ' étiquette' + (n > 1 ? 's' : '') : ''}`;
      };
      host.querySelectorAll('[data-fmt]').forEach(b => b.onclick = () => { S.fmt = b.dataset.fmt; save(); paint(); });
      $('#lbxPrice').onchange = e => { S.price = e.target.checked; save(); paint(); };
      $('#lbxBrand').onchange = e => { S.brand = e.target.checked; save(); paint(); };
      $('#lbxStart').oninput = paint;
      $('#lbxOff').onchange = e => { S.showOff = e.target.checked; rows(); paint(); };
      $('#lbxPrint').onclick = async () => {
        const items = chosen().flatMap(p => Array.from({ length: Number(S.qty[p.id]) }, () => p)); if (!items.length) return;
        if (S.fmt === 'bt58') {
          const Pr = window.MyraPrinter; if (!Pr) return app.toast('Imprimante de la caisse indisponible sur cet écran.', true);
          if (items.length > 60 && !confirm(`Imprimer ${items.length} étiquettes sur l’imprimante de la caisse ?`)) return;
          try { for (let i = 0; i < items.length; i += 10) { const parts = []; items.slice(i, i + 10).forEach(p => { const l = lotOf(p); parts.push({ align: 'center', bold: true, text: p.name }, ...(S.price ? [{ align: 'center', text: num(p.sale_price) + ' FCFA' }] : []), ...(ok(p) ? [{ align: 'center', raw: B.escpos(p.barcode) }] : []), ...(l ? [{ align: 'center', text: 'Lot ' + l.lot_number + (l.expiry_date ? '  DLC ' + fdate(l.expiry_date) : '') }] : []), { text: '\n' }); }); await Pr.print(parts); }
            app.toast('Étiquettes envoyées à l’imprimante.'); } catch (e) { if (e?.name !== 'NotFoundError') app.toast(e.message || 'Impression impossible.', true); }
          return;
        }
        const start = ['a4_24', 'a4_65'].includes(S.fmt) ? Math.max(1, Math.min(FORMATS[S.fmt].perPage, Number($('#lbxStart').value) || 1)) : 1;
        const blanks = Array.from({ length: start - 1 }, () => '<div class="lb"></div>').join('');
        const inner = S.fmt === 'roll' ? items.map(p => one(p, 'roll')).join('') : `<div class="sheet">${blanks}${items.map(p => one(p, S.fmt)).join('')}</div>`;
        X.printHtml('Étiquettes', inner, LBL_CSS.common + LBL_CSS[S.fmt] + '@media screen{body{background:#eef1ee}.sheet,.lb{background:#fff}.sheet{margin:12px auto;width:210mm;min-height:297mm;box-shadow:0 2px 12px rgba(0,0,0,.12)}}@media print{.lb{outline:none}}');
      };
      // Quantité proposée : une planche du premier produit actif
      const first = list().find(p => p.is_active !== false); if (first) S.qty[first.id] = FORMATS[S.fmt].perPage > 1 ? FORMATS[S.fmt].perPage : 1;
      rows(); paint();
    }
  };

  /* ---------- Tableau de bord : alerte dates limites ---------- */
  X.on('dashboard', async slot => {
    if (!slot) return;
    try {
      const lots = await X.load('product_lots', 'id,lot_number,product_id,expiry_date,quantity_remaining', 'expiry_date', true);
      const urgent = lots.filter(l => Number(l.quantity_remaining) > 0 && l.expiry_date && daysBetween(today(), l.expiry_date) <= 7);
      if (!urgent.length) return;
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert warn';
      el.innerHTML = `<i class="fa-solid fa-hourglass-half" aria-hidden="true"></i><span><b>${urgent.length} lot${urgent.length > 1 ? 's' : ''} à écouler en priorité</b><small>Date limite dépassée ou dans 7 jours au plus</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => A().navigate('lots'); slot.append(el);
    } catch (_) { /* module non activé : rien à afficher */ }
  });

  /* ---------- Fiche d'un lot : imprimer ses étiquettes ---------- */
  X.on('detailActions', (page, r) => page === 'product_lots' ? `<button type="button" class="icon-action" title="Étiquettes de ce lot" data-ext="lot-labels"><i class="fa-solid fa-qrcode"></i></button>` : '');
  X.on('detailAction', (action) => { if (action === 'lot-labels') A().navigate('labels'); });
})();
