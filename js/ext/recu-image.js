/* LSM Business Manager V45, Reçu de vente en image JPEG (ex. VTE011226-001.jpeg), envoyé au client par WhatsApp
   ou toute autre application. L'image est dessinée sur l'appareil (aucun service extérieur) : logo, n° de reçu,
   articles, livraison, total, paiements, reste à payer et un QR code pour vérifier le reçu en ligne. */
(() => {
  const X = window.MyraX, { A, esc, money } = X;
  const C = { green: '#033B02', gold: '#DB820A', leaf: '#348907', lime: '#84C70E', yellow: '#F4BE2B', red: '#D11A05', cream: '#F4F0E3', ink: '#1b241d', muted: '#66756b', line: '#e3e7df' };
  const METHOD = { cash: 'Espèces', mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', bank_transfer: 'Virement', card: 'Carte', other: 'Autre', credit: 'Crédit' };
  const F = (w, s) => `${w} ${s}px Inter, 'DM Sans', 'Segoe UI', Roboto, Arial, sans-serif`;
  const fcfa = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(Number(n || 0))).replace(/[  ]/g, ' ') + ' FCFA';
  const qty = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(Number(n || 0)).replace(/[  ]/g, ' ');
  const pad = n => String(n).padStart(2, '0');
  const dayBounds = d => { const a = new Date(d); a.setHours(0, 0, 0, 0); const b = new Date(a); b.setDate(b.getDate() + 1); return [a, b]; };
  const loadImg = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

  /* Données du reçu */
  async function data(saleId) {
    const sb = A().sb;
    const { data: sale, error } = await sb.from('sales').select('*, customers(full_name, phone, address)').eq('id', saleId).single();
    if (error || !sale) throw new Error('Vente introuvable.');
    const [{ data: items }, { data: pays }, company] = await Promise.all([
      sb.from('sale_items').select('quantity, unit_price, line_total, products(name, unit)').eq('sale_id', saleId),
      sb.from('payments').select('amount, payment_method, payment_date, direction').eq('sale_id', saleId).order('payment_date'),
      A().getCompanyDocumentInfo().catch(() => ({}))]);
    // Numéro du reçu : VTE + jour (JJMMAA) + rang de la vente dans la journée (001, 002…)
    const when = new Date(sale.sale_date || sale.created_at); const [d0, d1] = dayBounds(when);
    const { count } = await sb.from('sales').select('id', { count: 'exact', head: true }).gte('sale_date', d0.toISOString()).lt('sale_date', d1.toISOString()).lte('created_at', sale.created_at);
    const seq = Math.max(1, Number(count || 1));
    const no = `VTE${pad(when.getDate())}${pad(when.getMonth() + 1)}${String(when.getFullYear()).slice(2)}-${String(seq).padStart(3, '0')}`;
    let shop = {}; try { ({ data: shop } = await sb.from('shop_settings').select('whatsapp, facebook_url, instagram_url').limit(1).maybeSingle()); } catch (_) {}
    const url = sale.receipt_token ? (window.MyraShare?.receiptUrl(sale.receipt_token) || new URL('recu.html?t=' + sale.receipt_token, location.href).href) : '';
    return { sale, customer: sale.customers || {}, items: (items || []).map(i => ({ name: i.products?.name || 'Article', unit: i.products?.unit || '', q: Number(i.quantity), pu: Number(i.unit_price), t: Number(i.line_total) })),
      payments: (pays || []).filter(p => p.direction !== 'outgoing'), company: company || {}, shop: shop || {}, no, file: no + '.jpeg', url, when };
  }

  /* Dessin du reçu (1080 px de large, hauteur selon le nombre d'articles) */
  function wrap(ctx, text, max) {
    const words = String(text || '').split(/\s+/); const out = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > max && cur) { out.push(cur); cur = w; } else cur = t; }
    if (cur) out.push(cur); return out.length ? out : [''];
  }
  async function render(d) {
    const W = 1080, P = 64; const s = d.sale; const paid = Number(s.amount_paid || 0), total = Number(s.total || 0), rest = Math.max(0, total - paid);
    const probe = document.createElement('canvas').getContext('2d'); probe.font = F(500, 30);
    const rows = d.items.map(i => ({ ...i, lines: wrap(probe, i.name, 470) }));
    const itemsH = rows.reduce((n, r) => n + 30 + r.lines.length * 38 + 14, 0);
    const totals = [['Sous-total', fcfa(s.subtotal)], ...(Number(s.discount) ? [['Remise', '− ' + fcfa(s.discount)]] : [])];
    const ship = Number(s.shipping_fee || 0);
    const H = 600 + 230 + 90 + itemsH + totals.length * 50 + 130 + (ship > 0 ? 70 : 0) + 70 * Math.max(1, d.payments.length) + 120 + 340 + 170;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    // Bandeaux de couleur
    ctx.fillStyle = C.green; ctx.fillRect(0, 0, W, 18); ctx.fillStyle = C.gold; ctx.fillRect(0, 18, W, 6);
    // Logo et coordonnées
    const logo = await loadImg('assets/icons/public-512.png');
    if (logo) ctx.drawImage(logo, (W - 230) / 2, 44, 230, 230);
    ctx.textAlign = 'center'; ctx.fillStyle = C.green; ctx.font = F(800, 46); ctx.fillText(d.company.name || 'Les saveurs de Myra', W / 2, 322);
    ctx.fillStyle = C.muted; ctx.font = F(500, 26);
    ctx.fillText([d.company.address, d.company.phone].filter(Boolean).join(', ') || 'Brazzaville, République du Congo', W / 2, 364);
    if (d.shop.whatsapp) ctx.fillText('WhatsApp : ' + d.shop.whatsapp, W / 2, 400);
    // Titre et numéro
    let y = 460; ctx.fillStyle = C.cream; roundRect(ctx, P, y, W - 2 * P, 150, 28); ctx.fill();
    ctx.fillStyle = C.gold; ctx.font = F(800, 26); ctx.fillText('REÇU DE VENTE', W / 2, y + 46);
    ctx.fillStyle = C.green; ctx.font = F(800, 52); ctx.fillText(d.no, W / 2, y + 104);
    ctx.fillStyle = C.muted; ctx.font = F(500, 24);
    ctx.fillText(`${d.when.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })} à ${pad(d.when.getHours())} h ${pad(d.when.getMinutes())}, Vente ${s.sale_number}`, W / 2, y + 138);
    // Statut
    y += 210; const st = rest <= 0 && total > 0 ? ['PAYÉ', C.leaf] : paid > 0 ? ['PARTIELLEMENT PAYÉ', C.gold] : ['À PAYER', C.red];
    ctx.font = F(800, 28); const sw = ctx.measureText(st[0]).width + 70; ctx.fillStyle = st[1]; roundRect(ctx, (W - sw) / 2, y - 40, sw, 58, 29); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(st[0], W / 2, y - 1);
    // Client
    y += 70; ctx.textAlign = 'left'; ctx.fillStyle = C.muted; ctx.font = F(600, 22); ctx.fillText('CLIENT', P, y);
    ctx.fillStyle = C.ink; ctx.font = F(700, 32); ctx.fillText(d.customer.full_name || 'Client comptant', P, y + 42);
    ctx.fillStyle = C.muted; ctx.font = F(500, 24); if (d.customer.phone) ctx.fillText(d.customer.phone, P, y + 78);
    // Articles
    y += 130; ctx.fillStyle = C.green; roundRect(ctx, P, y, W - 2 * P, 60, 14); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = F(700, 24); ctx.fillText('ARTICLE', P + 24, y + 39); ctx.textAlign = 'right';
    ctx.fillText('QTÉ', 690, y + 39); ctx.fillText('P.U.', 840, y + 39); ctx.fillText('TOTAL', W - P - 24, y + 39);
    y += 60;
    rows.forEach((r, i) => { const h = 30 + r.lines.length * 38 + 14;
      if (i % 2) { ctx.fillStyle = '#f7f8f5'; ctx.fillRect(P, y, W - 2 * P, h); }
      ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = F(600, 30); r.lines.forEach((l, k) => ctx.fillText(l, P + 24, y + 50 + k * 38));
      ctx.textAlign = 'right'; ctx.font = F(500, 28); ctx.fillStyle = C.ink; ctx.fillText(qty(r.q), 690, y + 50);
      ctx.fillStyle = C.muted; ctx.fillText(fcfa(r.pu).replace(' FCFA', ''), 840, y + 50);
      ctx.fillStyle = C.ink; ctx.font = F(700, 28); ctx.fillText(fcfa(r.t).replace(' FCFA', ''), W - P - 24, y + 50);
      y += h; ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(P, y); ctx.lineTo(W - P, y); ctx.stroke(); });
    // Totaux
    y += 30; ctx.font = F(500, 28);
    totals.forEach(([k, v]) => { ctx.textAlign = 'left'; ctx.fillStyle = C.muted; ctx.fillText(k, 560, y + 30); ctx.textAlign = 'right'; ctx.fillStyle = C.ink; ctx.fillText(v, W - P - 24, y + 30); y += 50; });
    y += 10; ctx.fillStyle = C.green; roundRect(ctx, 520, y, W - P - 520, 90, 18); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = F(700, 28); ctx.fillText('TOTAL', 550, y + 56);
    ctx.textAlign = 'right'; ctx.font = F(800, 40); ctx.fillStyle = C.yellow; ctx.fillText(fcfa(total), W - P - 26, y + 60);
    // Livraison : payée directement au livreur, hors total
    if (ship > 0) { y += 90; ctx.textAlign = 'left'; ctx.font = F(500, 26); ctx.fillStyle = C.muted; ctx.fillText('Livraison, à régler au livreur (hors total)', P, y + 40);
      ctx.textAlign = 'right'; ctx.font = F(700, 28); ctx.fillStyle = C.ink; ctx.fillText(fcfa(ship), W - P - 24, y + 40); y -= 20; }
    // Paiements
    y += 130; ctx.textAlign = 'left'; ctx.fillStyle = C.muted; ctx.font = F(600, 22); ctx.fillText('PAIEMENTS', P, y);
    y += 14;
    if (!d.payments.length) { y += 46; ctx.fillStyle = C.ink; ctx.font = F(500, 28); ctx.fillText('Aucun paiement enregistré', P, y); y += 24; }
    d.payments.forEach(p => { y += 46; const dt = new Date(p.payment_date);
      ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = F(500, 28); ctx.fillText(`${METHOD[p.payment_method] || p.payment_method || 'Paiement'}, ${dt.toLocaleDateString('fr-FR')}`, P, y);
      ctx.textAlign = 'right'; ctx.font = F(700, 28); ctx.fillStyle = C.leaf; ctx.fillText(fcfa(p.amount), W - P - 24, y); y += 24; });
    y += 40; ctx.textAlign = 'left'; ctx.font = F(700, 30); ctx.fillStyle = C.ink; ctx.fillText('Payé : ' + fcfa(paid), P, y);
    ctx.textAlign = 'right'; ctx.fillStyle = rest > 0 ? C.red : C.leaf; ctx.fillText(rest > 0 ? 'Reste à payer : ' + fcfa(rest) : 'Soldé', W - P - 24, y);
    // QR code de vérification
    y += 60; ctx.strokeStyle = C.line; ctx.setLineDash([10, 8]); ctx.beginPath(); ctx.moveTo(P, y); ctx.lineTo(W - P, y); ctx.stroke(); ctx.setLineDash([]);
    y += 40;
    if (d.url && typeof window.qrcode === 'function') {
      window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      const q = window.qrcode(0, 'M'); q.addData(d.url); q.make(); const n = q.getModuleCount(), size = 240, cell = size / n;
      ctx.fillStyle = '#fff'; ctx.fillRect(P, y, size, size); ctx.fillStyle = C.green;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect(P + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
      ctx.textAlign = 'left'; ctx.fillStyle = C.ink; ctx.font = F(700, 30); ctx.fillText('Reçu vérifiable en ligne', P + size + 40, y + 70);
      ctx.fillStyle = C.muted; ctx.font = F(500, 25);
      wrap(ctx, 'Scannez ce code pour consulter l’original de ce reçu, enregistré dans notre système de gestion.', W - P - (P + size + 40)).forEach((l, k) => ctx.fillText(l, P + size + 40, y + 114 + k * 34));
    }
    // Pied
    y = H - 150; ctx.fillStyle = C.cream; ctx.fillRect(0, y, W, 150);
    ctx.textAlign = 'center'; ctx.fillStyle = C.green; ctx.font = F(800, 34); ctx.fillText('Merci pour votre confiance !', W / 2, y + 60);
    ctx.fillStyle = C.muted; ctx.font = F(500, 23); ctx.fillText('Les saveurs de Myra, Le secret de nos marmites, Made in Congo, Brazzaville', W / 2, y + 102);
    ctx.fillStyle = C.gold; ctx.fillRect(0, H - 10, W, 10);
    return await new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', 0.92));
  }
  function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  const waNum = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.length === 9 && d.startsWith('0')) d = '242' + d; return d.length >= 11 ? d : ''; };

  /* Fenêtre d'envoi : aperçu de l'image + envoi direct (WhatsApp, Messenger, e-mail… via le partage du téléphone) */
  async function open(saleId) {
    const app = A(); const m = X.modal('Reçu à envoyer', '<div class="ri-load"><i class="fa-solid fa-circle-notch fa-spin"></i> Préparation de l’image du reçu…</div>', '', { wide: false });
    let d, blob;
    try { d = await data(saleId); blob = await render(d); if (!blob) throw new Error('Image impossible à créer sur cet appareil.'); }
    catch (e) { m.el.querySelector('.modal-body').innerHTML = `<p class="muted">${esc(e.message || e)}</p>`; return; }
    const file = new File([blob], d.file, { type: 'image/jpeg' }); const url = URL.createObjectURL(blob);
    const first = (d.customer.full_name || '').split(' ')[0];
    const text = `Bonjour${first ? ' ' + first : ''}, merci pour votre achat chez Les saveurs de Myra ! Voici votre reçu ${d.no} : total ${fcfa(d.sale.total)}${Number(d.sale.total) - Number(d.sale.amount_paid) > 0 ? ', reste à payer ' + fcfa(Number(d.sale.total) - Number(d.sale.amount_paid)) : ', payé'}.${d.url ? '\nVérifiez-le en ligne : ' + d.url : ''}`;
    const canFiles = !!(navigator.canShare && navigator.canShare({ files: [file] }));
    const phone = waNum(d.customer.phone);
    m.el.querySelector('.modal-body').innerHTML = `<div class="ri-wrap"><img class="ri-img" src="${url}" alt="Reçu ${esc(d.no)}"><div class="ri-side">
      <p class="ri-name"><i class="fa-regular fa-image"></i> <b>${esc(d.file)}</b> <small class="muted">${Math.round(blob.size / 1024)} Ko</small></p>
      ${canFiles ? `<button type="button" class="btn primary full" id="riShare"><i class="fa-brands fa-whatsapp"></i> Envoyer l’image (WhatsApp…)</button>` : ''}
      ${phone ? `<button type="button" class="btn ${canFiles ? 'light' : 'primary'} full" id="riWa"><i class="fa-brands fa-whatsapp"></i> WhatsApp de ${esc(d.customer.full_name || 'ce client')}</button>` : ''}
      <button type="button" class="btn light full" id="riDl"><i class="fa-solid fa-download"></i> Télécharger l’image (JPEG)</button>
      ${d.url ? '<button type="button" class="btn light full" id="riLink"><i class="fa-solid fa-link"></i> Envoyer plutôt un lien</button>' : ''}
      <p class="muted small" id="riHelp">${canFiles ? 'Choisissez WhatsApp puis le client : l’image du reçu part avec un message de remerciement.' : 'Sur ordinateur : l’image est téléchargée, puis WhatsApp s’ouvre sur la discussion du client ; glissez-y l’image (ou cliquez sur le trombone).'}</p></div></div>`;
    const download = () => { const a = document.createElement('a'); a.href = url; a.download = d.file; document.body.appendChild(a); a.click(); a.remove(); };
    m.el.querySelector('#riShare')?.addEventListener('click', async () => { try { await navigator.share({ files: [file], title: 'Reçu ' + d.no, text }); } catch (e) { if (e?.name !== 'AbortError') app.toast('Partage impossible : ' + (e.message || e), true); } });
    m.el.querySelector('#riWa')?.addEventListener('click', async () => {
      if (canFiles) { try { await navigator.share({ files: [file], title: 'Reçu ' + d.no, text }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
      download(); window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text + '\n(Reçu en image ci-joint : ' + d.file + ')')}`, '_blank', 'noopener');
      m.el.querySelector('#riHelp').innerHTML = `<b>${esc(d.file)}</b> est dans vos téléchargements : joignez-la dans la discussion WhatsApp qui vient de s’ouvrir.`;
    });
    m.el.querySelector('#riDl').addEventListener('click', download);
    m.el.querySelector('#riLink')?.addEventListener('click', () => { m.close(); window.MyraShare?.link({ title: 'Reçu ' + d.no, url: d.url, phone: d.customer.phone || '', text }); });
    window.__myraLastReceipt = { file: d.file, size: blob.size, type: blob.type, no: d.no };
  }

  window.MyraReceipt = { data, render, open };
})();
