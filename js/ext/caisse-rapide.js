/* LSM Business Manager V41, Caisse au comptoir (grands boutons, scan, encaissement en 2 touches). V74 : douchette, lecture continue, codes EAN 13
   et ticket sur petite imprimante thermique Bluetooth (ESC/POS, 58 ou 80 mm). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num } = X;
  const PAY = [['cash', 'Espèces', 'fa-money-bill-wave'], ['mtn_momo', 'MTN MoMo', 'fa-mobile-screen'], ['airtel_money', 'Airtel', 'fa-mobile-screen-button'], ['credit', 'À crédit', 'fa-handshake']];
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (_) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };
  X.menu('GESTION COMMERCIALE', [['pos', 'Caisse rapide', 'fa-store']]);

  /* ---------- Imprimante thermique Bluetooth (ESC/POS) ---------- */
  const SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455', '0000ff00-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb'];
  const P = window.MyraPrinter = {
    ch: null, name: store.get('myra_printer', {}).name || '', width: store.get('myra_printer', {}).width || 32,
    supported: () => !!navigator.bluetooth,
    async connect() {
      if (!navigator.bluetooth) throw new Error('Bluetooth non disponible : utilisez Chrome sur Android (ou un ordinateur avec Bluetooth).');
      const dev = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
      const gatt = await dev.gatt.connect(); let ch = null;
      for (const s of await gatt.getPrimaryServices()) { for (const c of await s.getCharacteristics()) { if (c.properties.write || c.properties.writeWithoutResponse) { ch = c; break; } } if (ch) break; }
      if (!ch) throw new Error('Imprimante non reconnue (aucune sortie d’impression).');
      P.ch = ch; P.name = dev.name || 'Imprimante'; store.set('myra_printer', { name: P.name, width: P.width });
      dev.addEventListener('gattserverdisconnected', () => { P.ch = null; });
      return P.name;
    },
    setWidth(w) { P.width = w; store.set('myra_printer', { name: P.name, width: w }); },
    /* Texte sans accents (jeu de caractères des petites imprimantes) */
    plain: s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'").replace(/[«»]/g, '"').replace(/[^\x20-\x7E\n]/g, ''),
    line(l, r = '') { const w = P.width; l = P.plain(l); r = P.plain(r); if (l.length + r.length + 1 > w) l = l.slice(0, Math.max(1, w - r.length - 1)); return l + ' '.repeat(Math.max(1, w - l.length - r.length)) + r; },
    async print(parts) {
      if (!P.ch) await P.connect();
      const enc = new TextEncoder(); const bytes = [];
      const push = a => bytes.push(...a); const text = t => push(enc.encode(P.plain(t) + '\n'));
      push([0x1b, 0x40]);                                  // initialisation
      for (const p of parts) {
        if (p.align) push([0x1b, 0x61, { left: 0, center: 1, right: 2 }[p.align] || 0]);
        if (p.big) push([0x1d, 0x21, 0x11]); if (p.bold) push([0x1b, 0x45, 1]);
        if (p.raw) push(p.raw);
        if (p.text != null) String(p.text).split('\n').forEach(text);
        if (p.hr) text('-'.repeat(P.width));
        if (p.big) push([0x1d, 0x21, 0x00]); if (p.bold) push([0x1b, 0x45, 0]);
        if (p.align) push([0x1b, 0x61, 0]);
      }
      push([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x42, 0x00]);  // avance + coupe (si disponible)
      const data = new Uint8Array(bytes);
      for (let i = 0; i < data.length; i += 120) {
        const chunk = data.slice(i, i + 120);
        if (P.ch.properties.writeWithoutResponse && P.ch.writeValueWithoutResponse) await P.ch.writeValueWithoutResponse(chunk); else await P.ch.writeValue(chunk);
        await new Promise(r => setTimeout(r, 25));
      }
    }
  };
  async function ticketParts(r, lines, company) {
    const parts = [{ align: 'center', big: true, text: company.name || 'Les saveurs de Myra' }, { align: 'center', text: [company.address, company.phone].filter(Boolean).join('\n') }, { hr: true },
      { text: `Ticket ${r.sale_number}\n${new Date().toLocaleString('fr-FR')}` }, { hr: true }];
    lines.forEach(l => parts.push({ text: P.plain(l.name) }, { text: P.line(`  ${num(l.qty)} x ${num(l.price)}`, num(l.qty * l.price)) }));
    parts.push({ hr: true });
    if (Number(r.discount)) parts.push({ text: P.line('Remise', '-' + num(r.discount)) });
    parts.push({ bold: true, text: P.line('TOTAL', num(r.total) + ' FCFA') });
    if (Number(r.paid)) parts.push({ text: P.line('Paye', num(r.paid)) });
    if (Number(r.change)) parts.push({ text: P.line('Monnaie rendue', num(r.change)) });
    if (Number(r.remaining)) parts.push({ bold: true, text: P.line('Reste a payer', num(r.remaining)) });
    parts.push({ hr: true }, { align: 'center', text: 'Merci pour votre achat !\nLe secret de nos marmites' });
    return parts;
  }

  /* ---------- Bip de lecture (douchette ou caméra) ---------- */
  let audio = null;
  const beep = (ok = true) => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = ok ? 1760 : 220; g.gain.value = 0.06; o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.08 : 0.25)); } catch (_) {} navigator.vibrate?.(ok ? 30 : [60, 40, 60]); };
  const role = () => A()?.state?.profile?.role || '';
  const CAN_LINK = () => ['owner', 'admin', 'manager', 'stock_manager'].includes(role());

  /* Lecture continue par la caméra : chaque code lu est ajouté, la fenêtre reste ouverte */
  function continuousScan(onCode) {
    const typed = () => { const v = prompt('La lecture par caméra n’est pas disponible sur ce navigateur.\nSaisissez le code barre :'); if (v && v.trim()) onCode(v.trim()); };
    if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) return typed();
    const m = X.modal('Scanner les produits', `<div class="scan-box"><video playsinline muted></video><div class="scan-frame"></div></div><p class="muted">Passez les étiquettes devant la caméra, une par une : chaque produit lu s’ajoute à la vente.</p><p class="muted scan-torch-note" hidden></p><p class="pos-scan-last" aria-live="polite"></p>`, `<button type="button" class="btn primary" data-close>Terminer</button>`);
    const video = m.el.querySelector('video'), last = m.el.querySelector('.pos-scan-last'); let stream, stopped = false, prev = '', prevAt = 0, lamp = null;
    const stop = () => { stopped = true; lamp && lamp.off(); try { stream && stream.getTracks().forEach(t => t.stop()); } catch (_) {} };
    m.el.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', stop));
    new MutationObserver((_, o) => { if (!document.body.contains(video)) { stop(); o.disconnect(); } }).observe(document.getElementById('modalRoot'), { childList: true });
    const det = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'] });
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(s => {
      stream = s; video.srcObject = s; video.play();
      if (stopped) { s.getTracks().forEach(t => t.stop()); return; }
      if (X.torch) lamp = X.torch(m.el.querySelector('.scan-box'), s, m.el.querySelector('.scan-torch-note'));
      const tick = async () => { if (stopped) return; try { const c = (await det.detect(video))[0]?.rawValue; const now = Date.now(); if (c && (c !== prev || now - prevAt > 1500)) { prev = c; prevAt = now; last.innerHTML = onCode(c) || ''; } } catch (_) {} setTimeout(tick, 120); };
      tick();
    }).catch(() => { m.el.querySelector('.scan-box').innerHTML = '<p class="muted">Accès à la caméra refusé : autorisez la caméra pour ce site, ou utilisez une douchette.</p>'; });
  }

  EXT.pages.pos = {
    title: 'Caisse rapide',
    async render(host, app) {
      X.loading(host);
      /* V50 : la caisse fonctionne aussi sans Internet (copie locale des produits, clients et catégories) */
      let offline = !navigator.onLine, prods = [], cats = [], custs = [], company = {};
      if (!offline) {
        const cols = 'id,name,unit,sale_price,stock_quantity,image_url,category_id,barcode,sku';
        const getProds = async () => { const r = await app.sb.from('products').select(cols + ',alt_barcodes').eq('is_active', true).gt('sale_price', 0).order('name'); return r.error && r.error.code === '42703' ? app.sb.from('products').select(cols).eq('is_active', true).gt('sale_price', 0).order('name') : r; };
        const [pr, ca, cu, co] = await Promise.all([getProds(),
          app.sb.from('product_categories').select('id,name').order('name'), app.sb.from('customers').select('id,full_name,phone,address,company_name').order('full_name').limit(5000),
          app.getCompanyDocumentInfo().catch(() => ({}))]);
        if (pr.error && !app.isNetworkError(pr.error)) return X.errorPanel(host, pr.error);
        if (pr.error) offline = true;
        else {
          prods = pr.data || []; cats = ca.data || []; custs = cu.data || []; company = co || {};
          app.writeOffline('pos:products', prods); if (!ca.error) app.writeOffline('pos:categories', cats); if (!cu.error) app.writeOffline('pos:customers', custs.map(c => ({ id: c.id, full_name: c.full_name, phone: c.phone || null })));
        }
      }
      if (offline) {
        const rd = k => app.readOffline(k);
        prods = (rd('pos:products') || (rd('sale:products') || []).filter(p => Number(p.sale_price) > 0)).map(p => ({ ...p }));
        cats = rd('pos:categories') || [];
        const phones = new Map((rd('pos:customers') || []).map(c => [c.id, c.phone]));
        custs = (await app.offlineSaleData()).customers.map(c => ({ id: c.id, full_name: c.full_name, address: c.address || null, phone: c.phone || phones.get(c.id) || null, ...(c._offline ? { _offline: true } : {}) }));
        company = await app.getCompanyDocumentInfo().catch(() => ({}));
        if (!prods.length) { host.innerHTML = X.head('Caisse rapide', 'Hors connexion : les produits ne sont pas encore enregistrés sur cet appareil. Ouvrez l’application une fois avec Internet : elle préparera automatiquement la caisse pour travailler sans connexion.'); return; }
      }
      const S = { cart: [], cat: '', q: '', pay: 'cash', discount: 0 };
      const coded = prods.filter(p => p.barcode).length;
      host.innerHTML = `<div class="pos-head"><div><h2>Caisse rapide</h2><p>Scannez l’étiquette du produit ou touchez sa vignette, choisissez le paiement, encaissez.</p></div>
        <div class="pos-status"><span class="pos-badge ${navigator.onLine ? 'ok' : 'warn'}" id="posNetBadge"><i class="fa-solid ${navigator.onLine ? 'fa-wifi' : 'fa-plug-circle-xmark'}" aria-hidden="true"></i> ${navigator.onLine ? 'En ligne' : 'Hors connexion'}</span><span class="pos-badge" title="Une douchette USB ou Bluetooth fonctionne directement : scannez, le produit s’ajoute."><i class="fa-solid fa-barcode" aria-hidden="true"></i> Douchette prête</span>${coded < prods.length ? `<button type="button" class="pos-badge warn" data-go-labels><i class="fa-solid fa-tags" aria-hidden="true"></i> ${prods.length - coded} produit${prods.length - coded > 1 ? 's' : ''} sans code barre</button>` : ''}</div></div>
        <div class="pos">
        <section class="pos-left card"><div class="pos-tools"><label class="search-wrap"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input class="search-input" id="posQ" type="search" placeholder="Nom du produit ou code barre" aria-label="Rechercher un produit ou saisir un code barre" autocomplete="off" enterkeyhint="done"></label><button type="button" class="btn primary" id="posScan"><i class="fa-solid fa-camera" aria-hidden="true"></i><span> Scanner</span></button></div>
          <div class="chip-row pos-cats"><button type="button" class="chip on" data-cat="">Tous</button>${(cats || []).map(c => `<button type="button" class="chip" data-cat="${c.id}">${esc(c.name)}</button>`).join('')}</div>
          <div class="pos-grid" id="posGrid"></div></section>
        <section class="pos-right card"><div class="pos-cart-head"><h3><i class="fa-solid fa-receipt" aria-hidden="true"></i> Vente en cours <span class="pos-count" id="posCount"></span></h3><button type="button" class="btn light sm" id="posClear"><i class="fa-solid fa-trash-can" aria-hidden="true"></i> Vider</button></div>
          <div id="posLines" class="pos-lines" aria-live="polite"></div>
          <div class="pos-sums"><div><span>Sous total</span><b id="posSub">0 FCFA</b></div><label class="pos-disc"><span>Remise</span><input type="number" min="0" step="50" id="posDisc" value="0" inputmode="numeric" aria-label="Remise en FCFA"></label><div class="pos-total"><span>Total à payer</span><b id="posTotal">0 FCFA</b></div></div>
          <div class="pos-cust">${app.customerPickerHtml('pos')}</div>
          <div class="pos-pay" role="radiogroup" aria-label="Paiement">${PAY.map(([k, l, i]) => `<button type="button" role="radio" data-pay="${k}" class="${k === 'cash' ? 'on' : ''}" aria-checked="${k === 'cash'}"><i class="fa-solid ${i}"></i>${l}</button>`).join('')}</div>
          <div id="posRecvWrap" class="pos-recv"><label class="field">Montant reçu<input type="number" min="0" step="50" id="posRecv" inputmode="numeric" placeholder="Pour calculer la monnaie"></label><div class="pos-quick" id="posQuick"></div></div>
          <p class="pos-change" id="posChange" aria-live="polite"></p>
          <p class="offline-hint pos-net" id="posNet" hidden><i class="fa-solid fa-wifi" aria-hidden="true"></i> Hors connexion : chaque vente est gardée sur cet appareil et envoyée automatiquement au retour d’Internet (stock et caisse mis à jour à ce moment).</p>
          <button type="button" class="btn primary full pos-go" id="posGo" disabled><i class="fa-solid fa-check"></i> Encaisser</button>
          <p class="muted small" id="posPrn"></p></section></div>`;
      // Client enregistré ou nouveau client (fiche créée à l'encaissement, sans doublon de téléphone)
      const picker = app.bindCustomerPicker(host.querySelector('.pos-cust'), custs || [], { source: 'Caisse rapide' });
      host.querySelector('[data-go-labels]')?.addEventListener('click', () => app.navigate('labels'));
      const sub = () => S.cart.reduce((n, l) => n + l.price * l.qty, 0);
      const total = () => Math.max(0, sub() - S.discount);
      const grid = () => { const q = S.q.toLowerCase().trim(); const list = (prods || []).filter(p => (!S.cat || p.category_id === S.cat) && (!q || `${p.name} ${p.barcode || ''} ${p.sku || ''}`.toLowerCase().includes(q)));
        host.querySelector('#posGrid').innerHTML = list.map(p => { const inCart = S.cart.find(l => l.id === p.id); return `<button type="button" class="pos-p ${p.stock_quantity <= 0 ? 'out' : ''} ${inCart ? 'in' : ''}" data-id="${p.id}">${inCart ? `<span class="pos-q">${num(inCart.qty)}</span>` : ''}${p.image_url && navigator.onLine ? `<img src="${esc(p.image_url)}" alt="" loading="lazy">` : `<span class="pos-ini">${esc(p.name.slice(0, 2).toUpperCase())}</span>`}<b>${esc(p.name)}</b><small>${money(p.sale_price)}</small><em>${p.stock_quantity <= 0 ? 'Rupture' : num(p.stock_quantity) + ' en stock'}</em></button>`; }).join('') || '<p class="muted pos-none">Aucun produit ne correspond.</p>';
        host.querySelectorAll('.pos-p').forEach(b => b.onclick = () => add(b.dataset.id)); };
      const add = (id, n = 1) => { const p = prods.find(x => x.id === id); if (!p) return; const l = S.cart.find(x => x.id === id); if (l) l.qty += n; else S.cart.unshift({ id, name: p.name, price: Number(p.sale_price), qty: n, stock: Number(p.stock_quantity) }); draw(); grid(); host.querySelector(`.pos-line[data-id="${id}"]`)?.classList.add('flash'); navigator.vibrate?.(15); };
      const roundUps = t => { const out = new Set([t]); for (const step of [500, 1000, 2000, 5000, 10000]) { const v = Math.ceil(t / step) * step; if (v > t) out.add(v); } return [...out].sort((a, b) => a - b).slice(0, 4); };
      const draw = () => {
        const lines = host.querySelector('#posLines');
        lines.innerHTML = S.cart.length ? S.cart.map(l => `<div class="pos-line" data-id="${l.id}"><span class="pos-ln"><b>${esc(l.name)}</b><small>${money(l.price)} l’unité${l.qty > l.stock ? ', <span class="txt-bad">stock insuffisant</span>' : ''}</small></span><span class="pos-step"><button type="button" data-d="-1" aria-label="Retirer un ${esc(l.name)}"><i class="fa-solid fa-minus"></i></button><input type="number" min="1" step="1" inputmode="numeric" value="${l.qty}" aria-label="Quantité de ${esc(l.name)}"><button type="button" data-d="1" aria-label="Ajouter un ${esc(l.name)}"><i class="fa-solid fa-plus"></i></button></span><b class="pos-lt">${money(l.price * l.qty)}</b><button type="button" class="pos-del" data-del aria-label="Supprimer la ligne ${esc(l.name)}"><i class="fa-solid fa-xmark"></i></button></div>`).join('')
          : '<div class="pos-empty"><i class="fa-solid fa-barcode" aria-hidden="true"></i><p>Scannez une étiquette ou touchez un produit pour commencer.</p></div>';
        const lineOf = el => S.cart.find(x => x.id === el.closest('.pos-line').dataset.id);
        lines.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const l = lineOf(b); l.qty += Number(b.dataset.d); if (l.qty <= 0) S.cart = S.cart.filter(x => x !== l); draw(); grid(); });
        lines.querySelectorAll('.pos-step input').forEach(i => i.onchange = () => { const l = lineOf(i); const v = Math.floor(Number(i.value)); if (v > 0) l.qty = v; else S.cart = S.cart.filter(x => x !== l); draw(); grid(); });
        lines.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const l = lineOf(b); S.cart = S.cart.filter(x => x !== l); draw(); grid(); });
        const items = S.cart.reduce((n, l) => n + l.qty, 0);
        host.querySelector('#posCount').textContent = items ? `${num(items)} article${items > 1 ? 's' : ''}` : '';
        host.querySelector('#posSub').textContent = money(sub());
        host.querySelector('#posTotal').textContent = money(total());
        const recvEl = host.querySelector('#posRecv'); const recv = Number(recvEl.value || 0); const ch = host.querySelector('#posChange');
        host.querySelector('#posQuick').innerHTML = S.pay === 'cash' && total() > 0 ? roundUps(total()).map((v, k) => `<button type="button" class="chip ${recv === v ? 'on' : ''}" data-recv="${v}">${k === 0 ? 'Montant exact' : money(v)}</button>`).join('') : '';
        host.querySelectorAll('[data-recv]').forEach(b => b.onclick = () => { recvEl.value = b.dataset.recv; draw(); });
        ch.innerHTML = S.pay === 'cash' && recv ? (recv >= total() ? `Monnaie à rendre : <b>${money(recv - total())}</b>` : `<span class="txt-warn">Il manque ${money(total() - recv)} : le reste sera à crédit.</span>`) : S.pay === 'credit' ? 'Le client paiera plus tard (suivi dans « Crédit clients »). Choisissez son nom ci dessus.' : '';
        host.querySelector('#posRecvWrap').hidden = S.pay !== 'cash';
        host.querySelector('#posGo').disabled = !S.cart.length || total() <= 0;
        host.querySelector('#posGo').innerHTML = `<i class="fa-solid fa-check"></i> Encaisser${total() > 0 ? ' ' + money(total()) : ''}`;
        host.querySelector('#posNet').hidden = navigator.onLine;
        host.querySelector('#posPrn').innerHTML = P.supported() ? `<i class="fa-brands fa-bluetooth-b"></i> Imprimante : ${P.ch ? esc(P.name) + ' (connectée)' : P.name ? esc(P.name) + ' (reconnectée au ticket)' : 'aucune, elle sera demandée au premier ticket'}` : 'Ticket : impression ou partage (Bluetooth non disponible sur ce navigateur).';
      };
      /* Un code lu (douchette, caméra ou saisie) : ajoute le produit, ou propose de l'associer */
      const onCode = code => {
        const p = (window.MyraBarcode?.findByCode || X.findProduct)(prods, code);
        if (p && p.id) { add(p.id); beep(true); return `<i class="fa-solid fa-circle-check txt-ok" aria-hidden="true"></i> Ajouté : <b>${esc(p.name)}</b>`; }
        beep(false); unknown(code); return `<i class="fa-solid fa-triangle-exclamation txt-warn" aria-hidden="true"></i> Code ${esc(code)} inconnu`;
      };
      const unknown = code => {
        if (!CAN_LINK() || !navigator.onLine) return app.toast(`Code ${code} : aucun produit. Imprimez les étiquettes depuis la page Étiquettes.`, true);
        const m = X.modal('Code inconnu', `<p>Le code <b>${esc(code)}</b> ne correspond à aucun produit. S’il est imprimé sur l’emballage d’un de vos produits, associez le : il sera reconnu à chaque passage en caisse.</p><label class="field">Produit<select id="lkP">${prods.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>`, `<button type="button" class="btn light" data-close>Annuler</button><button type="button" class="btn primary" id="lkGo">Associer ce code</button>`);
        m.el.querySelector('#lkGo').onclick = async () => { const p = prods.find(x => x.id === m.el.querySelector('#lkP').value); if (!p) return; if (!('alt_barcodes' in p)) return app.toast('Association disponible après la mise à jour de la base.', true);
          const next = [...new Set([...(p.alt_barcodes || []), code])]; const { error } = await app.sb.from('products').update({ alt_barcodes: next }).eq('id', p.id);
          if (error) return app.toast(X.explain(error), true); p.alt_barcodes = next; m.close(); add(p.id); app.toast(`Code associé à ${p.name}.`); };
      };
      /* Douchette (clavier rapide) : capte les codes tapés en rafale suivis de Entrée, où que soit le curseur */
      let buf = '', bufAt = 0;
      const wedge = e => {
        if (!document.body.contains(host.querySelector('#posGrid'))) return document.removeEventListener('keydown', wedge, true);
        if (document.getElementById('modalRoot')?.children.length) return;
        const t = e.target, inField = t && t.matches?.('input,textarea,select') && t.id !== 'posQ';
        const now = Date.now(); if (now - bufAt > 60) buf = ''; bufAt = now;
        if (inField) return;
        if (e.key === 'Enter') { if (buf.length >= 6) { e.preventDefault(); e.stopPropagation(); const c = buf; buf = ''; if (t.id === 'posQ') t.value = ''; S.q = ''; onCode(c); grid(); } return; }
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) buf += e.key;
      };
      document.addEventListener('keydown', wedge, true);
      host.querySelector('#posQ').oninput = e => { S.q = e.target.value; grid(); };
      host.querySelector('#posQ').onkeydown = e => { if (e.key !== 'Enter') return; const code = e.target.value.trim(); if (!code) return; const p = (window.MyraBarcode?.findByCode || X.findProduct)(prods, code) || prods.filter(x => x.name.toLowerCase().includes(code.toLowerCase())).sort((a, b) => a.name.length - b.name.length)[0]; if (p && p.id) { add(p.id); beep(true); e.target.value = ''; S.q = ''; grid(); } else if (/^\d{8,14}$/.test(code)) { onCode(code); e.target.value = ''; S.q = ''; grid(); } };
      host.querySelector('#posScan').onclick = () => continuousScan(onCode);
      host.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { S.cat = b.dataset.cat; host.querySelectorAll('[data-cat]').forEach(x => x.classList.toggle('on', x === b)); grid(); });
      host.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { S.pay = b.dataset.pay; host.querySelectorAll('[data-pay]').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }); if (S.pay === 'credit') picker.input?.focus(); draw(); });
      host.querySelector('#posDisc').oninput = e => { S.discount = Math.max(0, Number(e.target.value || 0)); draw(); };
      host.querySelector('#posRecv').oninput = draw;
      host.querySelector('#posClear').onclick = () => { if (S.cart.length && !confirm('Vider la vente en cours ?')) return; S.cart = []; draw(); grid(); };
      host.querySelector('#posGo').onclick = async e => {
        const b = e.currentTarget; const pick = picker.resolve(); const label = b.innerHTML;
        if (S.pay === 'credit' && pick.kind === 'none') return app.toast('Choisissez ou saisissez le client pour une vente à crédit.', true);
        b.disabled = true; b.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Encaissement…';
        let custRes;
        try { custRes = await picker.ensure(); } catch (err) { b.disabled = false; b.innerHTML = label; return app.toast(err.message || 'Client non enregistré.', true); }
        const cust = custRes.customer;
        const recv = S.pay === 'cash' && host.querySelector('#posRecv').value !== '' ? Number(host.querySelector('#posRecv').value) : null;
        const lines = S.cart.map(l => ({ ...l }));
        const subT = lines.reduce((n, l) => n + l.price * l.qty, 0);
        if (S.discount < 0 || S.discount >= subT) { b.disabled = false; b.innerHTML = label; return app.toast('Remise invalide : elle doit rester inférieure au total des articles.', true); }
        // Identifiant choisi par l'appareil : un renvoi après coupure ne crée jamais de double vente
        const clientId = crypto.randomUUID();
        const queueSale = async why => {
          const tot = Math.max(0, subT - S.discount), paid = S.pay === 'credit' ? 0 : Math.min(tot, recv ?? tot);
          const ymd = new Date().toLocaleDateString('sv-SE').replaceAll('-', '');
          const sn = 'VTE-' + ymd + '-' + clientId.replaceAll('-', '').slice(0, 6).toUpperCase();
          await app.queueOfflineSale({ sale: { id: clientId, sale_number: sn, customer_id: cust?.id || null, customer_name: cust?.full_name || null, sale_date: new Date().toISOString(), status: 'draft', subtotal: subT, discount: S.discount, shipping_fee: 0, total: tot, amount_paid: 0, notes: 'Caisse rapide' },
            items: lines.map(l => ({ product_id: l.id, quantity: l.qty, unit_price: l.price, name: l.name })),
            payment: paid > 0 ? { method: S.pay, amount: paid, cash_account_id: null, idempotency_key: clientId } : null, label: 'Caisse ' + sn });
          return { id: clientId, sale_number: sn, subtotal: subT, discount: S.discount, total: tot, paid, change: Math.max(0, (recv || 0) - tot), remaining: tot - paid, receipt_token: null, offline: true, why };
        };
        let r = null, er = null;
        try {
          if (!navigator.onLine) r = await queueSale('');
          else if (custRes.queued) r = await queueSale('la fiche du nouveau client part d’abord');
          else {
            const args = { p_items: lines.map(l => ({ product_id: l.id, quantity: l.qty })), p_customer: cust?.id || null, p_discount: S.discount, p_method: S.pay, p_received: recv, p_note: null, p_client_id: clientId };
            let res = await app.sb.rpc('pos_checkout', args);
            if (res.error && (res.error.code === 'PGRST202' || /p_client_id/.test(res.error.message || ''))) { delete args.p_client_id; res = await app.sb.rpc('pos_checkout', args); } // base pas encore en V50
            if (res.error && app.isNetworkError(res.error)) r = await queueSale('connexion perdue'); else { r = res.data; er = res.error; }
          }
        } catch (err) { er = err; }
        if (er || !r) { b.disabled = false; b.innerHTML = label; return app.toast(X.explain(er || new Error('Encaissement impossible.')), true); }
        lines.forEach(l => { const p = prods.find(x => x.id === l.id); if (p) p.stock_quantity -= l.qty; });
        S.cart = []; S.discount = 0; host.querySelector('#posDisc').value = 0; host.querySelector('#posRecv').value = ''; picker.reset(); grid(); draw();
        done(r, lines, cust);
        if (custRes.created) app.toast(`Fiche client enregistrée : ${cust.full_name}.`);
      };
      function done(r, lines, cust) {
        const receiptUrl = window.MyraShare?.receiptUrl(r.receipt_token);
        const m = X.modal(r.offline ? 'Vente gardée sur l’appareil' : 'Vente enregistrée', `<div class="pos-done">${r.offline ? `<p class="offline-hint"><i class="fa-solid fa-wifi" aria-hidden="true"></i> ${r.why ? 'Connexion perdue : ' : 'Hors connexion : '}la vente sera envoyée automatiquement au retour d’Internet.</p>` : ''}<span class="pos-done-ico"><i class="fa-solid fa-check" aria-hidden="true"></i></span><p class="pos-big">${money(r.total)}</p>${Number(r.change) ? `<p class="pos-change-big">Monnaie à rendre : <b>${money(r.change)}</b></p>` : ''}${Number(r.remaining) ? `<p class="txt-warn">Reste à payer : <b>${money(r.remaining)}</b></p>` : ''}<p class="muted">${cust ? esc(cust.full_name) + ', ' : ''}vente n° ${esc(r.sale_number)}</p></div>`,
          `<button type="button" class="btn light" id="pdBt"><i class="fa-brands fa-bluetooth-b"></i> Ticket</button><button type="button" class="btn light" id="pdPdf"><i class="fa-solid fa-print"></i> PDF</button><button type="button" class="btn light" id="pdWa"><i class="fa-brands fa-whatsapp"></i> Reçu</button><button type="button" class="btn primary" data-close>Nouvelle vente</button>`);
        m.el.querySelector('#pdBt').onclick = async () => { try { await P.print(await ticketParts(r, lines, company || {})); app.toast('Ticket imprimé.'); } catch (err) { if (err?.name !== 'NotFoundError') app.toast(err.message || 'Impression impossible.', true); } draw(); };
        m.el.querySelector('#pdPdf').onclick = () => X.printDoc({ title: 'Ticket ' + r.sale_number, kicker: 'Ticket de caisse', subtitle: new Date().toLocaleString('fr-FR'), sharePhone: cust?.phone || null,
          sections: [{ table: { head: ['Produit', 'Qté', 'Prix', 'Total'], align: ['', 'r', 'r', 'r'], rows: lines.map(l => [l.name, num(l.qty), money(l.price), money(l.price * l.qty)]) } }],
          totals: [...(Number(r.discount) ? [['Remise', money(r.discount)]] : []), ['Total', money(r.total)], ['Payé', money(r.paid)], ...(Number(r.remaining) ? [['Reste à payer', money(r.remaining)]] : [])], pill: Number(r.remaining) ? 'Reste ' + money(r.remaining) : 'Payé' });
        m.el.querySelector('#pdWa').onclick = () => r.offline ? app.toast('Le reçu en ligne sera disponible une fois la vente envoyée (au retour d’Internet). Le ticket et le PDF fonctionnent dès maintenant.', true) : window.MyraReceipt ? window.MyraReceipt.open(r.id) : window.MyraShare?.link({ title: 'Reçu ' + r.sale_number, url: receiptUrl, phone: cust?.phone || '', text: `Merci pour votre achat${cust ? ' ' + cust.full_name.split(' ')[0] : ''} ! Total ${money(r.total)}.` });
      }
      grid(); draw(); if (matchMedia('(min-width: 981px)').matches) host.querySelector('#posQ').focus();
    }
  };
})();
