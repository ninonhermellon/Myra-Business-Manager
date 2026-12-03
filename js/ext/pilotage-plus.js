/* LSM Business Manager V48 — Pilotage : échéances administratives (licences, autorisations sanitaires, assurances, loyers,
   impôts, fins de contrat, entretiens…) et rapport mensuel automatique (préparé le 1er de chaque mois, notifié). */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, today } = X;
  X.menu('PILOTAGE', [['deadlines', 'Échéances', 'fa-calendar-days']]);
  const CAT = { licence: ['Licence / patente', 'fa-id-card'], sanitary: ['Autorisation sanitaire', 'fa-shield-heart'], insurance: ['Assurance', 'fa-umbrella'], rent: ['Loyer', 'fa-house'], tax: ['Impôt / taxe', 'fa-landmark'],
    social: ['CNSS / salaires', 'fa-users'], contract: ['Contrat', 'fa-file-signature'], vehicle: ['Véhicule', 'fa-motorcycle'], subscription: ['Abonnement', 'fa-wifi'], other: ['Autre', 'fa-bell'] };
  const REC = { none: 'Une seule fois', monthly: 'Chaque mois', quarterly: 'Chaque trimestre', yearly: 'Chaque année' };
  const SRC = { deadline: 'Échéance', contract: 'Contrat', trial: 'Période d’essai', equipment: 'Équipement', payslips: 'Paie' };
  const canEdit = () => ['owner', 'admin', 'manager', 'accountant'].includes(A()?.state?.profile?.role);

  function form(app, d = {}, done) {
    const m = X.modal(d.id ? 'Modifier l’échéance' : 'Nouvelle échéance', `<div class="form-grid"><label class="field full-span">Intitulé<input name="t" required maxlength="160" value="${esc(d.title || '')}" placeholder="Ex. Loyer de la cuisine, Autorisation sanitaire, Assurance moto"></label>
      <label class="field">Catégorie<select name="c">${Object.entries(CAT).map(([k, v]) => `<option value="${k}" ${k === (d.category || 'other') ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label><label class="field">Date limite<input name="d" type="date" required value="${d.due_date || today()}"></label>
      <label class="field">Montant (FCFA)<input name="a" type="number" min="0" value="${d.amount ?? ''}"></label><label class="field">Répétition<select name="r">${Object.entries(REC).map(([k, v]) => `<option value="${k}" ${k === (d.recurrence || 'none') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field">Me prévenir (jours avant)<input name="p" type="number" min="0" max="120" value="${d.remind_days ?? 7}"></label><label class="field">Lien du document<input name="u" type="url" value="${esc(d.document_url || '')}"></label>
      <label class="field full-span">Notes<textarea name="n" rows="2">${esc(d.notes || '')}</textarea></label></div>`,
      `${d.id ? '<button type="button" class="btn danger-outline" data-del>Supprimer</button>' : ''}<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>`, { form: true, wide: true });
    m.el.querySelector('[data-del]')?.addEventListener('click', async () => { if (!confirm('Supprimer cette échéance ?')) return; const { error } = await app.sb.from('admin_deadlines').delete().eq('id', d.id); if (error) return app.toast(X.explain(error), true); m.close(); done?.(); });
    m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements;
      const row = { title: f.t.value.trim(), category: f.c.value, due_date: f.d.value, amount: f.a.value ? Number(f.a.value) : null, recurrence: f.r.value, remind_days: Number(f.p.value || 7), document_url: f.u.value.trim() || null, notes: f.n.value.trim() || null };
      const { error } = d.id ? await app.sb.from('admin_deadlines').update(row).eq('id', d.id) : await app.sb.from('admin_deadlines').insert(row); if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Échéance enregistrée : vous serez prévenu à temps.'); done?.(); };
  }

  EXT.pages.deadlines = {
    title: 'Échéances',
    async render(host, app, days = 90) {
      X.loading(host);
      const [{ data: up, error }, { data: all }] = await Promise.all([app.sb.rpc('get_upcoming_deadlines', { p_days: days }), app.sb.from('admin_deadlines').select('*').order('due_date')]);
      if (error) return X.errorPanel(host, error);
      const U = up || []; const late = U.filter(x => x.due < today()); const soon = U.filter(x => x.due >= today() && X.daysBetween(today(), x.due) <= 7);
      const badge = d => { const n = X.daysBetween(today(), d); return n < 0 ? `<span class="tag warn">en retard de ${-n} j</span>` : n === 0 ? '<span class="tag warn">aujourd’hui</span>' : n <= 7 ? `<span class="tag warn">dans ${n} j</span>` : `<span class="tag">dans ${n} j</span>`; };
      host.innerHTML = X.head('Échéances', 'Ne plus rien oublier : licences, autorisations sanitaires, assurances, loyers, impôts, fins de contrat, entretiens et salaires. Rappel par notification quelques jours avant.',
          `<select class="ext-month" id="dlDays" aria-label="Horizon">${[30, 90, 180, 365].map(n => `<option value="${n}" ${n === days ? 'selected' : ''}>${n} jours</option>`).join('')}</select>${canEdit() ? '<button type="button" class="btn primary" id="dlNew"><i class="fa-solid fa-plus"></i> Nouvelle échéance</button>' : ''}`)
        + X.kpis([['fa-triangle-exclamation', 'En retard', num(late.length), 'à régulariser', late.length ? 'k-pink' : 'k-green'], ['fa-hourglass-half', 'Cette semaine', num(soon.length), 'dans 7 jours au plus', soon.length ? 'k-amber' : 'k-green'], ['fa-calendar', 'À venir', num(U.length), `sur ${days} jours`, 'k-blue'], ['fa-coins', 'Montants à prévoir', money(U.reduce((n, x) => n + Number(x.amount || 0), 0)), `sur ${days} jours`, 'k-amber']])
        + (U.length ? `<section class="card">${U.map(x => { const c = CAT[x.category] || CAT.other; return `<div class="m-row dl-row ${x.due < today() ? 'late' : ''}" data-src="${x.source}" data-id="${x.id || ''}"><span class="dl-ico"><i class="fa-solid ${c[1]}"></i></span><span class="m-txt"><b>${esc(x.title)}</b><small>${esc(SRC[x.source] || '')} · ${fdate(x.due)}${x.recurrence && x.recurrence !== 'none' ? ' · ' + REC[x.recurrence].toLowerCase() : ''}${x.amount ? ' · ' + money(x.amount) : ''}</small></span>${badge(x.due)}${x.source === 'deadline' && canEdit() ? '<button type="button" class="btn light sm" data-done><i class="fa-solid fa-check"></i> Fait</button>' : x.source === 'equipment' ? '<button type="button" class="btn light sm" data-go="equipment">Voir</button>' : x.source === 'payslips' ? '<button type="button" class="btn light sm" data-go="payslips">Voir</button>' : x.source === 'contract' || x.source === 'trial' ? '<button type="button" class="btn light sm" data-go="contracts">Voir</button>' : ''}</div>`; }).join('')}</section>`
          : '<div class="empty"><span class="empty-ico"><i class="fa-solid fa-calendar-check"></i></span><b>Rien à l’horizon</b><p>Ajoutez vos échéances (loyer, assurance, licence, autorisation sanitaire…) pour être prévenu à temps.</p></div>')
        + ((all || []).length ? `<h4 class="ac-day">Toutes les échéances enregistrées</h4>` + X.table(['Intitulé', 'Catégorie', 'Date', 'Répétition', 'Statut', ''], (all || []).map(d => `<tr data-id="${d.id}"><td data-role="title">${esc(d.title)}</td><td data-label="Catégorie">${esc((CAT[d.category] || CAT.other)[0])}</td><td data-label="Date">${fdate(d.due_date)}</td><td data-label="Répétition">${REC[d.recurrence]}</td><td data-label="Statut">${d.status === 'done' ? '<span class="tm-state ok">Fait</span>' : '<span class="tm-state warn">À faire</span>'}</td><td>${canEdit() ? '<button type="button" class="icon-action" data-edit aria-label="Modifier"><i class="fa-solid fa-pen"></i></button>' : ''}</td></tr>`)) : '');
      const go = () => EXT.pages.deadlines.render(host, app, days);
      host.querySelector('#dlDays').onchange = e => EXT.pages.deadlines.render(host, app, Number(e.target.value));
      host.querySelector('#dlNew')?.addEventListener('click', () => form(app, {}, go));
      host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => app.navigate(b.dataset.go));
      host.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => form(app, (all || []).find(d => d.id === b.closest('tr').dataset.id), go));
      host.querySelectorAll('[data-done]').forEach(b => b.onclick = async () => { const { data: next, error: er } = await app.sb.rpc('complete_deadline', { p_id: b.closest('[data-id]').dataset.id }); if (er) return app.toast(X.explain(er), true); app.toast(next ? 'Fait ✔ La prochaine échéance est déjà programmée.' : 'Fait ✔'); go(); });
    }
  };

  /* Rapport du mois : indicateurs préparés automatiquement (pertes, clients perdus, livraisons, commandes en ligne, résultat) */
  const prev = EXT.pages.report?.render;
  if (prev) EXT.pages.report.render = async function (host, app, month) {
    await prev.call(this, host, app, month);
    const sel = host.querySelector('#rpMonth'); const m = sel?.value || month; if (!m) return;
    const { data: r, error } = await app.sb.rpc('get_monthly_report', { p_month: m, p_refresh: m >= X.monthStart() });
    if (error || !r) return;
    const box = document.createElement('section'); box.className = 'card rp-auto';
    box.innerHTML = `<div class="card-head"><h3><i class="fa-solid fa-robot"></i> Indicateurs automatiques</h3><span class="muted">préparés le 1er du mois et notifiés</span></div>`
      + X.kpis([['fa-scale-balanced', 'Résultat estimé', money(r.net_result), 'ventes − coût des produits − dépenses − pertes − retours', Number(r.net_result) >= 0 ? 'k-green' : 'k-pink'], ['fa-trash-can', 'Pertes', money(r.losses), Object.keys(r.losses_by_reason || {}).length ? Object.keys(r.losses_by_reason).length + ' motif(s)' : 'aucune', Number(r.losses) ? 'k-amber' : 'k-green'],
        ['fa-user-slash', 'Clients perdus', num(r.lost_customers), 'clients réguliers sans achat ce mois', Number(r.lost_customers) ? 'k-amber' : 'k-green'], ['fa-user-plus', 'Nouveaux clients', num(r.new_customers), '', 'k-blue']])
      + X.kpis([['fa-motorcycle', 'Livraisons', num(r.deliveries), money(r.delivery_fees) + ' de frais payés aux livreurs (hors caisse)', 'k-blue'], ['fa-globe', 'Commandes en ligne', num(r.web_orders), 'boutique', 'k-green'], ['fa-basket-shopping', 'Panier moyen', money(r.average_basket), num(r.sales_count) + ' ventes', 'k-blue'], ['fa-vault', 'Trésorerie', money(r.treasury), 'tous comptes', 'k-green']]);
    const anchor = host.querySelector('.ext-cards') || host.lastElementChild; anchor?.parentNode?.insertBefore(box, anchor);
    if (Number(r.lost_customers)) { const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn light sm'; btn.innerHTML = '<i class="fa-brands fa-whatsapp"></i> Relancer les clients inactifs'; btn.onclick = () => app.navigate('messages'); box.querySelector('.card-head').append(btn); }
  };

  /* Tableau de bord : échéances proches */
  X.on('dashboard', async slot => {
    if (!slot || !canEdit()) return;
    try { const { data } = await A().sb.rpc('get_upcoming_deadlines', { p_days: 7 }); const n = (data || []).length; if (!n) return;
      const late = (data || []).filter(x => x.due < today()).length;
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert ' + (late ? 'warn' : 'info');
      el.innerHTML = `<i class="fa-solid fa-calendar-days" aria-hidden="true"></i><span><b>${n} échéance${n > 1 ? 's' : ''} cette semaine${late ? ` dont ${late} en retard` : ''}</b><small>${esc((data || []).slice(0, 2).map(x => x.title).join(' · '))}</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => A().navigate('deadlines'); slot.append(el); } catch (_) {}
  });
})();
