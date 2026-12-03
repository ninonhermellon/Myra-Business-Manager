/* LSM Business Manager V48 — Liens de paiement : un lien à envoyer par WhatsApp pour régler une vente, une commande ou un acompte
   (MTN MoMo, Airtel Money, carte bancaire selon ce qui est activé ; sinon code marchand + référence vérifiée par l'équipe). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate } = X;
  X.menu('SUIVI FINANCIER', [['payment_links', 'Liens de paiement', 'fa-link']]);
  const ST = { open: ['En attente', 'info'], to_verify: ['À vérifier', 'warn'], paid: ['Payé', 'ok'], cancelled: ['Annulé', 'off'], expired: ['Expiré', 'off'] };
  const MT = { mtn_momo: 'MTN MoMo', airtel_money: 'Airtel Money', card: 'Carte bancaire', cash: 'Espèces', bank_transfer: 'Virement' };
  const base = () => location.origin + location.pathname.replace(/[^/]*$/, '');
  const linkUrl = t => base() + 'pay.html?t=' + t;

  async function share(app, l, customerName) {
    const text = `Bonjour${customerName ? ' ' + String(customerName).split(' ')[0] : ''}, voici le lien pour régler « ${l.label} » (${money(l.amount)}) en toute sécurité :`;
    if (window.MyraShare) return window.MyraShare.link({ title: 'Paiement · ' + l.label, url: linkUrl(l.token), phone: l.phone || '', text });
    window.open(`https://wa.me/${X.waNumber(l.phone)}?text=${encodeURIComponent(text + ' ' + linkUrl(l.token))}`, '_blank', 'noopener');
  }
  async function create(app, { sale, order, customer, label, amount } = {}, done) {
    let customers = []; try { customers = await X.load('customers', 'id,full_name,phone', 'full_name', true); } catch (_) {}
    const m = X.modal('Nouveau lien de paiement', `<div class="form-grid"><label class="field full-span">Objet<input name="l" required maxlength="160" value="${esc(label || '')}" placeholder="Ex. Acompte mariage du 20/12"></label>
        <label class="field">Montant (FCFA)${sale || order ? '<small class="muted"> · vide = reste à payer</small>' : ''}<input name="a" type="number" min="5" step="5" ${sale || order ? '' : 'required'} value="${amount || ''}"></label>
        <label class="field">Valable (jours)<input name="d" type="number" min="1" max="60" value="7"></label>
        ${sale || order ? '' : `<label class="field full-span">Client<select name="c"><option value="">— Choisir —</option>${customers.map(c => `<option value="${c.id}" ${c.id === customer ? 'selected' : ''}>${esc(c.full_name)}${c.phone ? ' · ' + esc(c.phone) : ''}</option>`).join('')}</select></label>`}</div>
        <p class="muted small">Le client ouvre le lien, choisit MTN MoMo, Airtel Money ou la carte (selon ce qui est activé) et paie. Le paiement est enregistré automatiquement ou vérifié par l’équipe.</p>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit"><i class="fa-solid fa-link"></i> Créer et envoyer</button>', { form: true });
    m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements;
      const { data, error } = await app.sb.rpc('create_payment_link', { p_label: f.l.value.trim(), p_amount: f.a.value ? Number(f.a.value) : null, p_sale: sale || null, p_order: order || null, p_customer: f.c?.value || customer || null, p_phone: null, p_days: Number(f.d.value || 7) });
      if (error) return app.toast(X.explain(error), true); m.close();
      const name = customers.find(c => c.id === (data.customer_id))?.full_name;
      share(app, { ...data, label: f.l.value.trim() }, name); app.toast('Lien de paiement créé.'); done?.(); };
  }
  window.MyraPay = { create, share, url: linkUrl };

  EXT.pages.payment_links = {
    title: 'Liens de paiement',
    async render(host, app, filter = 'open') {
      X.loading(host);
      const [{ data, error }, opts] = await Promise.all([app.sb.from('payment_links').select('*,customers(full_name)').order('created_at', { ascending: false }).limit(300), app.sb.rpc('get_public_payment_options')]);
      if (error) return X.errorPanel(host, error);
      const now = new Date(); const st = l => l.status === 'open' && new Date(l.expires_at) < now ? 'expired' : l.status;
      const rows = (data || []).filter(l => filter === 'all' || st(l) === filter || (filter === 'open' && st(l) === 'to_verify'));
      const o = opts.data || {}; const sum = k => (data || []).filter(l => st(l) === k).reduce((n, l) => n + Number(l.amount), 0);
      host.innerHTML = X.head('Liens de paiement', 'Envoyez un lien par WhatsApp pour faire payer une vente, une commande ou un acompte (traiteur, commande spéciale…).', '<button type="button" class="btn primary" id="plNew"><i class="fa-solid fa-plus"></i> Nouveau lien</button>')
        + X.kpis([['fa-hourglass-half', 'En attente', money(sum('open') + sum('to_verify')), (data || []).filter(l => ['open', 'to_verify'].includes(st(l))).length + ' lien(s)', 'k-amber'], ['fa-circle-check', 'Payés', money(sum('paid')), (data || []).filter(l => l.status === 'paid').length + ' lien(s)', 'k-green'],
          ['fa-plug', 'Paiement automatique', [o.momo_api && 'MoMo', o.airtel_api && 'Airtel', o.card && 'Carte'].filter(Boolean).join(' · ') || 'Code marchand', o.momo_api || o.airtel_api || o.card ? 'validé sans intervention' : 'référence vérifiée par l’équipe', 'k-blue']])
        + `<div class="v48-tabs" role="tablist">${[['open', 'En cours'], ['paid', 'Payés'], ['expired', 'Expirés'], ['all', 'Tous']].map(([k, l]) => `<button type="button" data-f="${k}" class="${k === filter ? 'on' : ''}">${l}</button>`).join('')}</div>`
        + X.table(['Objet', 'Client', 'Montant', 'Statut', 'Créé le', ''], rows.map(l => { const s = ST[st(l)] || ST.open; return `<tr data-id="${l.id}"><td data-role="title"><b>${esc(l.label)}</b>${l.reference ? `<br><small class="muted">réf. ${esc(l.reference)}${l.payer ? ' · ' + esc(l.payer) : ''}</small>` : ''}</td><td data-label="Client">${esc(l.customers?.full_name || l.phone || '—')}</td><td data-label="Montant"><b>${money(l.amount)}</b></td><td data-label="Statut"><span class="tm-state ${s[1]}">${s[0]}${l.method ? ' · ' + esc(MT[l.method] || l.method) : ''}</span></td><td data-label="Créé le">${fdate(l.created_at)}</td>
          <td>${['open', 'to_verify'].includes(st(l)) ? `<button type="button" class="btn light sm" data-share><i class="fa-brands fa-whatsapp"></i></button> <button type="button" class="btn ${l.status === 'to_verify' ? 'primary' : 'light'} sm" data-paid>Paiement reçu</button> <button type="button" class="icon-action" data-cancel title="Annuler" aria-label="Annuler"><i class="fa-solid fa-ban"></i></button>` : ''}</td></tr>`; }), 'Aucun lien ici.');
      const go = f => EXT.pages.payment_links.render(host, app, f);
      host.querySelectorAll('[data-f]').forEach(b => b.onclick = () => go(b.dataset.f));
      host.querySelector('#plNew').onclick = () => create(app, {}, () => go(filter));
      const row = b => (data || []).find(l => l.id === b.closest('tr').dataset.id);
      host.querySelectorAll('[data-share]').forEach(b => b.onclick = () => share(app, row(b), row(b).customers?.full_name));
      host.querySelectorAll('[data-cancel]').forEach(b => b.onclick = async () => { if (!confirm('Annuler ce lien ? Le client ne pourra plus payer avec.')) return; const { error: e } = await app.sb.from('payment_links').update({ status: 'cancelled' }).eq('id', row(b).id); if (e) return app.toast(X.explain(e), true); go(filter); });
      host.querySelectorAll('[data-paid]').forEach(b => b.onclick = () => { const l = row(b);
        const m = X.modal('Paiement reçu · ' + l.label, `<p>Vérifiez d’abord l’arrivée de <b>${money(l.amount)}</b> sur votre compte${l.reference ? ` (référence <b>${esc(l.reference)}</b>)` : ''}.</p><label class="field">Reçu par<select name="m">${Object.entries(MT).map(([k, v]) => `<option value="${k}" ${k === (l.method || 'mtn_momo') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Confirmer l’encaissement</button>', { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const { error: er } = await app.sb.rpc('settle_payment_link', { p_link: l.id, p_method: m.el.elements.m.value, p_reference: l.reference || null }); if (er) return app.toast(X.explain(er), true); m.close(); app.toast('Paiement enregistré ✔'); go(filter); }; });
    }
  };

  /* Fiche commande : lien de paiement */
  X.on('orderDetail', (o, body, close) => {
    if (!body || o.payment_status === 'paid' || ['cancelled', 'converted'].includes(o.status)) return;
    if (!['owner', 'admin', 'manager', 'sales', 'accountant'].includes(A().state.profile?.role)) return;
    const b = document.createElement('div'); b.className = 'actions';
    b.innerHTML = '<button type="button" class="btn light sm"><i class="fa-solid fa-link"></i> Envoyer un lien de paiement</button>';
    b.querySelector('button').onclick = () => { close?.(); create(A(), { order: o.id, label: 'Commande ' + o.order_number }); };
    body.append(b);
  });
})();
