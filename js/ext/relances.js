/* LSM Business Manager V63, relance des ventes à crédit :
   date de paiement promise (choisie à la vente, modifiable ensuite), retard visible, relance WhatsApp en un toucher
   avec un lien de paiement du reste dû, et encaissement direct depuis « Crédit clients ».
   Chaque matin, la base (migration myra_v64) prépare les relances dues dans « Messages automatiques »
   et prévient l'équipe. Aucun paiement n'est considéré comme reçu ici : l'encaissement passe toujours
   par l'enregistrement habituel ou par le lien de paiement vérifié. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, iso, today, addDays } = X;
  const ROLES = ['owner', 'admin', 'manager', 'sales', 'accountant'];
  const allowed = () => ROLES.includes(A()?.state.profile?.role);
  const canCollect = app => allowed() && (!window.MyraPerm || window.MyraPerm.all() || app.canSee('finances'));
  const fday = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : 'Non renseignée';
  const lateDays = d => d ? Math.round((new Date(today()) - new Date(String(d).slice(0, 10))) / 864e5) : null;
  function badge(due, rest) {
    if (!due || !(rest > 0)) return '';
    const n = lateDays(due);
    if (n > 0) return `<span class="tone bad">En retard de ${n} j</span>`;
    if (n === 0) return '<span class="tone warn">À payer aujourd’hui</span>';
    return `<span class="tone neutral">Dans ${-n} j</span>`;
  }

  /* ---------- Relance : message prêt avec lien de paiement du reste ---------- */
  async function remind(app, saleId, done) {
    const { data, error } = await app.sb.rpc('prepare_unpaid_reminder', { p_sale: saleId });
    if (error) return app.toast(X.explain(error), true);
    const wa = X.waNumber(data.phone);
    const m = X.modal('Relance prête', `<p class="muted">Le message contient un lien sécurisé pour payer <b>${money(data.amount)}</b>. Il a été noté dans l’historique des relances.</p>
      <div class="rl-preview">${esc(data.text)}</div>`,
      `<button type="button" class="btn light" data-close>Fermer</button><button type="button" class="btn light" id="rlCopy"><i class="fa-solid fa-copy"></i> Copier</button><a class="btn primary" id="rlSend" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(data.text)}"><i class="fa-brands fa-whatsapp"></i> Envoyer sur WhatsApp</a>`);
    m.el.querySelector('#rlCopy').onclick = async e => { try { await navigator.clipboard.writeText(data.text); e.currentTarget.textContent = 'Copié'; } catch (_) { app.toast('Copie impossible : sélectionnez le texte.', true); } };
    m.el.querySelector('#rlSend').addEventListener('click', () => setTimeout(() => { m.close(); done?.(); }, 300));
  }

  /* ---------- Date promise : modifier ou retirer ---------- */
  function editDue(app, s, done) {
    const min = String(s.sale_date || '').slice(0, 10) || today();
    const m = X.modal('Date de paiement promise', `<p class="muted">Vente ${esc(s.sale_number)}, reste ${money(s.remaining)}.</p>
      <label class="field">Le client a promis de payer le<input name="d" type="date" min="${esc(min)}" value="${esc(s.due_date || iso(addDays(new Date(), 7)))}"></label>
      <p class="muted small">Ce jour-là, s’il reste à payer, une relance est préparée dans « Messages automatiques » et l’équipe est prévenue. Une relance déjà préparée et pas encore envoyée est retirée.</p>`,
      `<button type="button" class="btn light" data-close>Annuler</button>${s.due_date ? '<button type="button" class="btn light" id="dueClear">Sans date (pas de relance)</button>' : ''}<button type="submit" class="btn primary">Enregistrer</button>`, { form: true });
    const save = async v => {
      const { error } = await app.sb.rpc('set_sale_due_date', { p_sale: s.id, p_date: v || null });
      if (error) return app.toast(X.explain(error), true);
      m.close(); app.toast(v ? 'Date promise : ' + fday(v) + '.' : 'Date retirée : plus de relance automatique pour cette vente.'); done?.();
    };
    m.el.querySelector('#dueClear')?.addEventListener('click', () => save(null));
    m.el.addEventListener('submit', e => { e.preventDefault(); const v = m.el.elements.d.value; if (!v) return app.toast('Choisissez une date.', true); save(v); });
  }

  /* ---------- Nouvelle vente : « Paiement promis le » pour une vente à crédit ---------- */
  X.on('saleForm', ctx => {
    const f = ctx.form, type = f.elements.sale_type; if (!type || f.querySelector('#dueField')) return;
    const lab = document.createElement('label'); lab.className = 'field'; lab.id = 'dueField'; lab.hidden = true;
    lab.innerHTML = 'Paiement promis le<input name="payment_due_date" type="date"><small class="muted">Une relance est préparée ce jour-là s’il reste à payer.</small>';
    type.closest('label').after(lab);
    const input = lab.querySelector('input'); ctx.dueInput = input;
    let days = 7, touched = false;
    const saleDay = () => String(f.elements.sale_date?.value || '').slice(0, 10) || today();
    const fill = () => { input.min = saleDay(); if (!touched) input.value = iso(addDays(new Date(saleDay() + 'T12:00:00'), days)); };
    input.addEventListener('input', () => { touched = true; });
    const sync = () => { lab.hidden = type.value !== 'credit'; if (!lab.hidden) fill(); };
    type.addEventListener('change', sync); f.elements.sale_date?.addEventListener('change', () => { if (!lab.hidden) fill(); });
    const app = A();
    if (navigator.onLine) app.sb.from('message_settings').select('unpaid_default_days').limit(1).maybeSingle().then(({ data }) => { if (data?.unpaid_default_days != null) { days = Number(data.unpaid_default_days); if (!lab.hidden) fill(); } }).catch(() => {});
    f.elements.customer_id?.addEventListener('change', async () => {
      const id = f.elements.customer_id.value; if (!id || !navigator.onLine) return;
      const { data } = await app.sb.from('customers').select('payment_terms_days').eq('id', id).maybeSingle();
      if (data?.payment_terms_days != null) { days = Math.max(0, Number(data.payment_terms_days)); touched = false; if (!lab.hidden) fill(); }
    });
    sync();
  });
  /* Enregistrée juste après la création du brouillon ; sans réponse, la date par défaut de la base s'applique. Ne bloque jamais la vente. */
  X.on('saleDraftCreated', async (ctx, sale) => {
    try {
      if (ctx.form?.elements.sale_type?.value !== 'credit' || !ctx.dueInput?.value || !allowed()) return;
      const { error } = await A().sb.rpc('set_sale_due_date', { p_sale: sale.sale_id, p_date: ctx.dueInput.value });
      if (error) console.warn('Date promise non enregistrée :', error.message);
    } catch (e) { console.warn('Date promise non enregistrée :', e); }
  });

  /* ---------- Fiche d'une vente à crédit : date promise, retard, Relancer ---------- */
  X.on('saleDetail', d => {
    const { modal, sale, remaining, id } = d; const app = A();
    if (!allowed() || !(remaining > 0) || !['confirmed', 'partially_paid'].includes(sale.status)) return;
    const due = sale.payment_due_date || null;
    modal.querySelector('.customer-stats')?.insertAdjacentHTML('beforeend', `<div class="due-stat"><span>Paiement promis le</span><b>${esc(fday(due))}</b>${badge(due, remaining)}</div>`);
    const foot = modal.querySelector('.modal-foot'); if (!foot) return;
    const html = '<button type="button" class="btn light" id="sdRemind"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Relancer</button><button type="button" class="btn light" id="sdDue"><i class="fa-solid fa-calendar-day" aria-hidden="true"></i> Date promise</button>';
    const pay = foot.querySelector('#sdPay'); if (pay) pay.insertAdjacentHTML('beforebegin', html); else foot.insertAdjacentHTML('beforeend', html);
    const reopen = () => d.reopen ? d.reopen() : app.openSaleDetail(id);
    modal.querySelector('#sdRemind').onclick = () => remind(app, id, reopen);
    modal.querySelector('#sdDue').onclick = () => editDue(app, { id, sale_number: sale.sale_number, sale_date: sale.sale_date, due_date: due, remaining }, reopen);
  });

  /* ---------- Crédit clients : ventes à encaisser, une par une ---------- */
  const baseCredit = EXT.pages.credit && EXT.pages.credit.render;
  if (baseCredit) EXT.pages.credit.render = async function (host, app) {
    await baseCredit.call(this, host, app);
    if (!host.isConnected || !allowed() || !host.querySelector('.ext-kpis')) return;
    const { data, error } = await app.sb.rpc('get_credit_sales');
    if (error) { if (!X.isMissing(error)) app.toast(X.explain(error), true); return; }
    const rows = data || []; const collect = canCollect(app);
    const late = rows.filter(r => r.days_late > 0), now = rows.filter(r => r.days_late === 0);
    const sec = document.createElement('section'); sec.className = 'cr-sales'; sec.id = 'crSales';
    sec.innerHTML = `<div class="cr-sales-head"><h3><i class="fa-solid fa-hand-holding-dollar" aria-hidden="true"></i> Ventes à encaisser (${rows.length})</h3><small class="muted">${late.length} en retard, ${now.length} à payer aujourd’hui. Touchez une vente pour ouvrir sa fiche.</small></div>`
      + X.table(['Vente', 'Client', 'Reste à payer', 'Paiement promis', 'Relances', ''], rows.map(r => `<tr data-id="${esc(r.id)}" class="ext-click"><td data-role="title"><b>${esc(r.sale_number)}</b><br><small class="muted">${X.fdate(r.sale_date)}</small></td>
          <td data-label="Client">${esc(r.customer_name || 'Client comptant')}${r.phone ? '' : ' <small class="muted">(sans téléphone)</small>'}</td>
          <td data-role="amount">${money(r.remaining)}</td>
          <td data-label="Paiement promis">${esc(fday(r.due_date))} ${badge(r.due_date, r.remaining)}</td>
          <td data-label="Relances">${r.reminders ? `${r.reminders}, dernière le ${X.fdate(r.last_reminder_at)}` : 'Aucune'}${r.pending_reminder ? ' <span class="tone warn">à envoyer</span>' : ''}${r.to_verify ? ' <span class="tone warn">paiement à vérifier</span>' : ''}</td>
          <td class="cr-act">${collect ? `<button type="button" class="btn primary sm" data-pay>Encaisser</button> ` : ''}${r.phone && !r.to_verify ? '<button type="button" class="btn light sm" data-remind><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> Relancer</button> ' : ''}<button type="button" class="btn light sm" data-due title="Date promise" aria-label="Changer la date promise"><i class="fa-solid fa-calendar-day" aria-hidden="true"></i></button></td></tr>`),
        'Aucune vente à crédit en attente : tout est encaissé.');
    host.querySelector('.ext-kpis').after(sec);
    const again = () => app.navigate('credit', { silent: true });
    const row = el => rows.find(r => r.id === el.closest('tr[data-id]')?.dataset.id);
    sec.addEventListener('click', e => {
      const r = row(e.target); if (!r) return;
      if (e.target.closest('[data-pay]')) return app.openPaymentWorkflow({ saleId: r.id, onDone: again });
      if (e.target.closest('[data-remind]')) return remind(app, r.id, again);
      if (e.target.closest('[data-due]')) return editDue(app, r, again);
      if (!e.target.closest('a,button')) app.openSaleDetail(r.id);
    });
  };

  /* ---------- Tableau de bord : ventes à crédit dues ---------- */
  X.on('dashboard', async slot => {
    const app = A(); if (!slot || !allowed() || !app.canSee('credit') || !navigator.onLine) return;
    try {
      const { data, error } = await app.sb.rpc('get_credit_sales'); if (error) return;
      const due = (data || []).filter(r => r.days_late != null && r.days_late >= 0); if (!due.length) return;
      const late = due.filter(r => r.days_late > 0).length, sum = due.reduce((n, r) => n + Number(r.remaining || 0), 0);
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert ' + (late ? 'warn' : 'info');
      el.innerHTML = `<i class="fa-solid fa-hand-holding-dollar" aria-hidden="true"></i><span><b>${due.length} vente${due.length > 1 ? 's' : ''} à crédit à encaisser : ${money(sum)}</b><small>${late ? late + ' en retard' : 'Paiement promis aujourd’hui'}, relance en un toucher</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => app.navigate('credit'); slot.append(el);
    } catch (_) {}
  });

  window.MyraRelances = { remind, editDue, badge, fday };
})();
