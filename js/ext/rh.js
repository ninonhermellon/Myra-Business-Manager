/* LSM Business Manager V48, Ressources humaines : bulletins de paie (CNSS et impôt sur salaire paramétrables),
   demandes de congés, planning des équipes, contrats et leurs échéances. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, iso, today, monthStart } = X;
  X.menu('ÉQUIPE', [['payslips', 'Bulletins de paie', 'fa-file-invoice-dollar'], ['leaves', 'Congés', 'fa-umbrella-beach'], ['shifts', 'Planning des équipes', 'fa-calendar-week'], ['contracts', 'Contrats', 'fa-file-signature']]);
  const role = () => A()?.state?.profile?.role;
  const isHr = () => ['owner', 'admin', 'manager', 'accountant'].includes(role());
  const LEAVE = { paid: 'Congé payé', sick: 'Maladie', unpaid: 'Sans solde', maternity: 'Maternité', family: 'Événement familial', other: 'Autre' };
  const LST = { pending: ['En attente', 'warn'], approved: ['Accepté', 'ok'], refused: ['Refusé', 'off'], cancelled: ['Annulé', 'off'] };
  const PST = { draft: ['Brouillon', 'info'], validated: ['Validé', 'warn'], paid: ['Payé', 'ok'] };
  const mLabel = m => new Date(m).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const monthOpts = sel => Array.from({ length: 12 }, (_, i) => { const d = new Date(); const m = iso(new Date(d.getFullYear(), d.getMonth() - i, 1)); return `<option value="${m}" ${m === sel ? 'selected' : ''}>${mLabel(m)}</option>`; }).join('');

  X.whenReady(app => {
    X.addField(app, 'employees', ['cnss_number', 'N° CNSS', 'text']);
    X.addField(app, 'employees', ['id_number', 'N° pièce d’identité', 'text']);
    X.addField(app, 'employees', ['momo_number', 'N° Mobile Money (paiement du salaire)', 'tel']);
    X.addField(app, 'employees', ['birth_date', 'Date de naissance', 'date']);
    X.addField(app, 'employees', ['address', 'Adresse', 'text']);
    X.addField(app, 'employees', ['emergency_contact', 'Personne à prévenir (nom, téléphone)', 'text']);
  });

  /* ---------- Bulletins de paie ---------- */
  function slipDoc(p, e, company, month) {
    const L = (l, v) => [l, v];
    return { title: `Bulletin ${e.full_name} ${mLabel(month)}`, kicker: 'Bulletin de paie', subtitle: mLabel(month), number: 'PAIE-' + month.slice(0, 7).replace('-', '') + '-' + e.full_name.split(' ')[0].toUpperCase(),
      parties: [{ label: 'Salarié', main: e.full_name, lines: [e.job_title, e.cnss_number ? 'CNSS ' + e.cnss_number : '', e.hired_at ? 'Embauché le ' + fdate(e.hired_at) : ''] }, { label: 'Employeur', main: company.name || 'Les saveurs de Myra', lines: [company.taxId ? 'NIU ' + company.taxId : '', company.address] }, { label: 'Période', main: mLabel(month), lines: [`${num(p.worked_days)} j travaillés, ${num(p.absent_days)} j d’absence, ${num(p.leave_days)} j de congé`] }],
      sections: [{ title: 'Rémunération', table: { head: ['Élément', 'Montant'], align: ['', 'r'], rows: [L('Salaire de base', money(p.base_salary)), ...(Number(p.absence_deduction) ? [L(`Retenue absences (${num(p.absent_days)} j)`, '− ' + money(p.absence_deduction))] : []), ...(Number(p.bonuses) ? [L('Primes', money(p.bonuses))] : []), ...(Number(p.overtime) ? [L('Heures supplémentaires', money(p.overtime))] : []), L('Salaire brut', money(p.gross))] } },
        { title: 'Retenues', table: { head: ['Élément', 'Montant'], align: ['', 'r'], rows: [L('CNSS (part salariale)', '− ' + money(p.cnss_employee)), L('Impôt sur salaire (ITS)', '− ' + money(p.its)), ...(Number(p.advances) ? [L('Avances sur salaire', '− ' + money(p.advances))] : []), ...(Number(p.other_deductions) ? [L('Autres retenues', '− ' + money(p.other_deductions))] : [])] } },
        { title: 'Charges patronales (pour information)', rows: [['CNSS part employeur', money(p.employer_charges)], ['Coût total employeur', money(Number(p.gross) + Number(p.employer_charges))]] },
        ...(p.note ? [{ title: 'Note', text: p.note }] : [])],
      grand: ['Net à payer', money(p.net)], signatures: ['L’employeur', 'Le salarié'], status: [PST[p.status][0], p.status === 'paid' ? 'ok' : 'warn'] };
  }

  EXT.pages.payslips = {
    title: 'Bulletins de paie',
    async render(host, app, month = iso(new Date(new Date().getFullYear(), new Date().getMonth(), 1))) {
      X.loading(host);
      const [{ data: hs }, { data: slips, error }, emps, { data: accs }] = await Promise.all([app.sb.from('hr_settings').select('*').limit(1).maybeSingle(), app.sb.from('payslips').select('*').eq('month', month),
        X.load('employees', '*', 'full_name', true).catch(() => []), app.sb.from('cash_accounts').select('id,name').eq('is_active', true).order('name')]);
      if (error) return X.errorPanel(host, error);
      const E = Object.fromEntries(emps.map(e => [e.id, e])); const S = (slips || []).sort((a, b) => (E[a.employee_id]?.full_name || '').localeCompare(E[b.employee_id]?.full_name || ''));
      const tot = k => S.reduce((n, p) => n + Number(p[k] || 0), 0);
      host.innerHTML = X.head('Bulletins de paie', 'Préparés à partir du salaire, du pointage (absences, congés) et des avances. Ajoutez primes et heures supplémentaires, validez, payez, imprimez.',
          `<select class="ext-month" id="psM" aria-label="Mois">${monthOpts(month)}</select>${isHr() ? '<button type="button" class="btn primary" id="psGen"><i class="fa-solid fa-rotate"></i> Préparer / mettre à jour</button><button type="button" class="btn light" id="psSet"><i class="fa-solid fa-sliders"></i> Taux</button>' : ''}`)
        + (hs && !hs.validated ? `<p class="ext-alert warn"><i class="fa-solid fa-user-tie"></i><span><b>Taux de cotisation et barème d’impôt à faire valider par votre comptable</b><small>CNSS pré-remplie (salarié ${num(hs.cnss_employee_rate)} %, employeur ${num(hs.cnss_employer_rate)} %, plafond ${money(hs.cnss_ceiling)}) ; barème de l’ITS ${Array.isArray(hs.its_brackets) && hs.its_brackets.length ? 'saisi' : '<b>vide (impôt = 0 tant qu’il n’est pas renseigné)</b>'}. Bouton « Taux ».</small></span></p>` : '')
        + X.kpis([['fa-users', 'Bulletins', num(S.length), mLabel(month), 'k-blue'], ['fa-sack-dollar', 'Masse salariale brute', money(tot('gross')), '', 'k-amber'], ['fa-hand-holding-dollar', 'Net à payer', money(tot('net')), `${S.filter(p => p.status === 'paid').length}/${S.length} payé(s)`, 'k-green'], ['fa-building-columns', 'Charges CNSS + ITS', money(tot('cnss_employee') + tot('employer_charges') + tot('its')), 'à déclarer et reverser', 'k-pink']])
        + X.table(['Employé', 'Brut', 'Primes / HS', 'CNSS', 'ITS', 'Avances', 'Net', 'Statut', ''], S.map(p => { const e = E[p.employee_id] || {}; const st = PST[p.status]; return `<tr data-id="${p.id}"><td data-role="title"><b>${esc(e.full_name || 'Non renseigné')}</b><br><small class="muted">${esc(e.job_title || '')}${Number(p.absent_days) ? `, ${num(p.absent_days)} j d’absence` : ''}</small></td><td data-label="Brut">${money(p.gross)}</td><td data-label="Primes / HS">${money(Number(p.bonuses) + Number(p.overtime))}</td><td data-label="CNSS">${money(p.cnss_employee)}</td><td data-label="ITS">${money(p.its)}</td><td data-label="Avances">${money(p.advances)}</td><td data-label="Net"><b>${money(p.net)}</b></td><td data-label="Statut"><span class="tm-state ${st[1]}">${st[0]}</span></td>
          <td><button type="button" class="icon-action" data-print title="Imprimer le bulletin" aria-label="Imprimer"><i class="fa-solid fa-print"></i></button>${isHr() && p.status === 'draft' ? '<button type="button" class="icon-action" data-edit title="Primes et retenues" aria-label="Modifier"><i class="fa-solid fa-pen"></i></button>' : ''}</td></tr>`; }), 'Aucun bulletin pour ce mois : touchez « Préparer ».')
        + (isHr() && S.length ? `<div class="ext-inline v48-actions">${S.some(p => p.status === 'draft') ? '<button type="button" class="btn light" id="psVal"><i class="fa-solid fa-check"></i> Valider le mois</button>' : ''}${S.some(p => p.status !== 'paid') ? `<label class="field">Payer depuis<select id="psAcc">${(accs || []).map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label><button type="button" class="btn primary" id="psPay"><i class="fa-solid fa-money-bill-wave"></i> Marquer payés (crée les dépenses)</button>` : ''}<button type="button" class="btn light" id="psAll"><i class="fa-solid fa-print"></i> Tous les bulletins</button></div>` : '');
      const go = () => EXT.pages.payslips.render(host, app, month);
      host.querySelector('#psM').onchange = e => EXT.pages.payslips.render(host, app, e.target.value);
      host.querySelector('#psGen')?.addEventListener('click', async () => { const { data: n, error: er } = await app.sb.rpc('generate_payslips', { p_month: month }); if (er) return app.toast(X.explain(er), true); app.toast(`${n} bulletin(s) préparé(s).`); go(); });
      host.querySelector('#psVal')?.addEventListener('click', async () => { const { error: er } = await app.sb.rpc('set_payslips_status', { p_month: month, p_status: 'validated' }); if (er) return app.toast(X.explain(er), true); go(); });
      host.querySelector('#psPay')?.addEventListener('click', async () => { if (!confirm(`Marquer les salaires de ${mLabel(month)} comme payés ? Une dépense « Salaires » est créée pour chaque employé (sortie du compte choisi).`)) return;
        const { data: n, error: er } = await app.sb.rpc('set_payslips_status', { p_month: month, p_status: 'paid', p_account: host.querySelector('#psAcc').value }); if (er) return app.toast(X.explain(er), true); app.toast(`${n} salaire(s) payé(s).`); go(); });
      const company = await app.getCompanyDocumentInfo().catch(() => ({}));
      host.querySelectorAll('[data-print]').forEach(b => b.onclick = () => { const p = S.find(x => x.id === b.closest('tr').dataset.id); X.printDoc(slipDoc(p, E[p.employee_id] || {}, company, month)); });
      host.querySelector('#psAll')?.addEventListener('click', () => X.printDoc({ title: 'Paie ' + mLabel(month), kicker: 'Livre de paie', subtitle: mLabel(month), wide: true,
        sections: [{ title: S.length + ' salarié(s)', table: { head: ['Salarié', 'Brut', 'CNSS sal.', 'ITS', 'Avances', 'Net', 'CNSS empl.'], align: ['', 'r', 'r', 'r', 'r', 'r', 'r'], rows: S.map(p => [E[p.employee_id]?.full_name || '', money(p.gross), money(p.cnss_employee), money(p.its), money(p.advances), money(p.net), money(p.employer_charges)]) } }],
        totals: [['Brut', money(tot('gross'))], ['CNSS à reverser', money(tot('cnss_employee') + tot('employer_charges'))], ['ITS à reverser', money(tot('its'))]], grand: ['Net à payer', money(tot('net'))] }));
      host.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const p = S.find(x => x.id === b.closest('tr').dataset.id);
        const m = X.modal('Bulletin, ' + (E[p.employee_id]?.full_name || ''), `<div class="form-grid"><label class="field">Primes (FCFA)<input name="b" type="number" min="0" step="5" value="${Number(p.bonuses)}"></label><label class="field">Heures supplémentaires (FCFA)<input name="o" type="number" min="0" step="5" value="${Number(p.overtime)}"></label><label class="field">Autres retenues (FCFA)<input name="r" type="number" min="0" step="5" value="${Number(p.other_deductions)}"></label><label class="field full-span">Note sur le bulletin<input name="n" maxlength="200" value="${esc(p.note || '')}"></label></div>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Recalculer</button>', { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements; const { error: er } = await app.sb.rpc('update_payslip', { p_id: p.id, p_bonuses: Number(f.b.value || 0), p_overtime: Number(f.o.value || 0), p_other: Number(f.r.value || 0), p_note: f.n.value }); if (er) return app.toast(X.explain(er), true); m.close(); go(); }; });
      host.querySelector('#psSet')?.addEventListener('click', () => settings(app, hs, go));
    }
  };
  function settings(app, hs, done) {
    const br = Array.isArray(hs?.its_brackets) ? hs.its_brackets : [];
    const row = (b = {}) => `<div class="v48-line"><input data-up type="number" min="0" step="1" placeholder="Jusqu’à (FCFA/mois), vide si au-delà" value="${b.upto ?? ''}" aria-label="Plafond de la tranche"><input data-rate type="number" min="0" max="100" step="0.01" placeholder="Taux %" value="${b.rate ?? ''}" aria-label="Taux"></div>`;
    const m = X.modal('Taux de paie', `<p class="ext-alert warn"><i class="fa-solid fa-user-tie"></i><span><b>À remplir ou vérifier avec votre comptable</b><small>Les taux légaux changent : l’application n’invente rien, elle applique ce que vous saisissez ici.</small></span></p>
      <div class="form-grid"><label class="field">CNSS part salariale (%)<input name="ce" type="number" step="0.001" min="0" max="50" value="${hs?.cnss_employee_rate ?? 4}"></label><label class="field">CNSS part employeur totale (%)<input name="cr" type="number" step="0.001" min="0" max="60" value="${hs?.cnss_employer_rate ?? 20.285}"></label>
      <label class="field">Plafond mensuel CNSS (FCFA)<input name="cp" type="number" min="0" step="1000" value="${hs?.cnss_ceiling ?? 1200000}"></label><label class="field">Jours ouvrés par mois<input name="wd" type="number" min="1" max="31" step="0.5" value="${hs?.working_days_per_month ?? 26}"></label>
      <label class="field">Jours de congé par an<input name="ld" type="number" min="0" max="60" step="0.5" value="${hs?.leave_days_per_year ?? 26}"></label></div>
      <h4 class="v48-sub">Barème mensuel de l’impôt sur salaire (ITS), par tranches</h4><p class="muted small">Chaque ligne : plafond de la tranche et taux appliqué à la partie du salaire (brut − CNSS) dans cette tranche. Dernière ligne sans plafond.</p>
      <div id="itsRows">${(br.length ? br : [{}]).map(row).join('')}</div><button type="button" class="btn light sm" id="itsAdd"><i class="fa-solid fa-plus"></i> Tranche</button>
      <label class="field"><span><input type="checkbox" name="ok" ${hs?.validated ? 'checked' : ''}> Taux vérifiés par le comptable</span></label>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true, wide: true });
    m.el.querySelector('#itsAdd').onclick = () => m.el.querySelector('#itsRows').insertAdjacentHTML('beforeend', row());
    m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements;
      const its = [...m.el.querySelectorAll('#itsRows .v48-line')].map(r => ({ upto: r.querySelector('[data-up]').value === '' ? null : Number(r.querySelector('[data-up]').value), rate: Number(r.querySelector('[data-rate]').value || 0) })).filter((b, i, a) => b.rate || b.upto != null || a.length === 1);
      const { error } = await app.sb.from('hr_settings').upsert({ id: true, cnss_employee_rate: Number(f.ce.value), cnss_employer_rate: Number(f.cr.value), cnss_ceiling: Number(f.cp.value), working_days_per_month: Number(f.wd.value), leave_days_per_year: Number(f.ld.value), its_brackets: its.filter(b => b.rate || b.upto != null), validated: f.ok.checked, updated_at: new Date().toISOString() });
      if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Taux enregistrés : touchez « Préparer / mettre à jour » pour recalculer les bulletins.'); done?.(); };
  }

  /* ---------- Congés ---------- */
  EXT.pages.leaves = {
    title: 'Congés',
    async render(host, app) {
      X.loading(host);
      const [{ data, error }, emps, { data: hs }] = await Promise.all([app.sb.from('leave_requests').select('*').order('start_date', { ascending: false }).limit(300), X.load('employees', 'id,full_name,profile_id,is_active', 'full_name', true).catch(() => []), app.sb.from('hr_settings').select('leave_days_per_year').limit(1).maybeSingle()]);
      if (error) return X.errorPanel(host, error);
      const E = Object.fromEntries(emps.map(e => [e.id, e])); const me = emps.find(e => e.profile_id === app.state.user?.id); const year = String(new Date().getFullYear());
      const mine = isHr() ? emps.filter(e => e.is_active) : me ? [me] : []; const L = data || [];
      const taken = id => L.filter(l => l.employee_id === id && l.status === 'approved' && l.kind === 'paid' && l.start_date.startsWith(year)).reduce((n, l) => n + Number(l.days), 0);
      const allow = Number(hs?.leave_days_per_year || 26);
      host.innerHTML = X.head('Congés', 'Demandes de congé, validation par la gérance et solde de chaque employé. Un congé accepté est inscrit automatiquement au pointage.', mine.length ? '<button type="button" class="btn primary" id="lvNew"><i class="fa-solid fa-plus"></i> Demander un congé</button>' : '')
        + (L.some(l => l.status === 'pending') && ['owner', 'admin', 'manager'].includes(role()) ? `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-inbox"></i> À valider</h3></div>${L.filter(l => l.status === 'pending').map(l => `<div class="m-row" data-id="${l.id}"><span class="m-txt"><b>${esc(E[l.employee_id]?.full_name || 'Non renseigné')}, ${esc(LEAVE[l.kind])}</b><small>du ${fdate(l.start_date)} au ${fdate(l.end_date)}, ${num(l.days)} jour(s)${l.reason ? ', ' + esc(l.reason) : ''}</small></span><span><button type="button" class="btn primary sm" data-ok>Accepter</button> <button type="button" class="btn light sm" data-no>Refuser</button></span></div>`).join('')}</section>` : '')
        + `<div class="ext-cards"><section class="card"><div class="card-head"><h3>Soldes ${year} (congés payés)</h3></div>${(isHr() ? emps.filter(e => e.is_active) : mine).map(e => `<div class="m-row"><span class="m-txt"><b>${esc(e.full_name)}</b><small>${num(taken(e.id))} j pris sur ${num(allow)}</small></span><b>${num(Math.max(0, allow - taken(e.id)))} j</b></div>`).join('') || '<p class="muted">Votre fiche employé n’est pas reliée à votre compte : demandez à la gérance.</p>'}</section></div>`
        + X.table(['Employé', 'Type', 'Période', 'Jours', 'Statut'], L.filter(l => isHr() || l.employee_id === me?.id).map(l => `<tr><td data-role="title">${esc(E[l.employee_id]?.full_name || 'Non renseigné')}</td><td data-label="Type">${esc(LEAVE[l.kind])}</td><td data-label="Période">${fdate(l.start_date)} → ${fdate(l.end_date)}</td><td data-label="Jours">${num(l.days)}</td><td data-label="Statut"><span class="tm-state ${LST[l.status][1]}">${LST[l.status][0]}</span></td></tr>`), 'Aucune demande.');
      const go = () => EXT.pages.leaves.render(host, app);
      host.querySelectorAll('[data-ok],[data-no]').forEach(b => b.onclick = async () => { const ok = b.hasAttribute('data-ok'); const note = ok ? null : prompt('Motif du refus (facultatif) :', ''); if (!ok && note === null) return;
        const { error: er } = await app.sb.rpc('decide_leave', { p_id: b.closest('[data-id]').dataset.id, p_approve: ok, p_note: note }); if (er) return app.toast(X.explain(er), true); app.toast(ok ? 'Congé accepté et inscrit au pointage.' : 'Demande refusée.'); go(); });
      host.querySelector('#lvNew')?.addEventListener('click', () => {
        const m = X.modal('Demande de congé', `<div class="form-grid"><label class="field full-span">Employé<select name="e">${mine.map(e => `<option value="${e.id}">${esc(e.full_name)}</option>`).join('')}</select></label><label class="field">Type<select name="k">${Object.entries(LEAVE).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><span></span>
          <label class="field">Du<input name="s" type="date" required value="${today()}"></label><label class="field">Au<input name="t" type="date" required value="${today()}"></label><label class="field full-span">Motif<input name="r" maxlength="200"></label></div>`,
          '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Envoyer la demande</button>', { form: true });
        m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements; const { error: er } = await app.sb.rpc('request_leave', { p_employee: f.e.value, p_kind: f.k.value, p_start: f.s.value, p_end: f.t.value, p_reason: f.r.value }); if (er) return app.toast(X.explain(er), true); m.close(); app.toast('Demande envoyée à la gérance.'); go(); };
      });
    }
  };

  /* ---------- Planning des équipes ---------- */
  const monday = d => { const x = new Date(d); x.setHours(12); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
  EXT.pages.shifts = {
    title: 'Planning des équipes',
    async render(host, app, week = monday(new Date())) {
      X.loading(host);
      const days = Array.from({ length: 7 }, (_, i) => iso(X.addDays(new Date(week + 'T12:00'), i)));
      const [{ data, error }, emps] = await Promise.all([app.sb.from('shifts').select('*').gte('shift_date', days[0]).lte('shift_date', days[6]).order('start_time'), X.load('employees', 'id,full_name,job_title,is_active', 'full_name', true).catch(() => [])]);
      if (error) return X.errorPanel(host, error);
      const S = data || []; const can = ['owner', 'admin', 'manager'].includes(role()); const act = emps.filter(e => e.is_active);
      const hrs = s => { const [a, b] = [s.start_time, s.end_time].map(t => { const [h, m] = t.split(':').map(Number); return h + m / 60; }); return Math.max(0, b - a); };
      host.innerHTML = X.head('Planning des équipes', 'Qui travaille quand, à quel poste. À imprimer ou à partager sur le groupe WhatsApp de l’équipe.',
          `<span class="v48-weeknav"><button type="button" class="icon-action" data-w="-7" aria-label="Semaine précédente"><i class="fa-solid fa-chevron-left"></i></button><b class="v48-week">Semaine du ${fdate(days[0])}</b><button type="button" class="icon-action" data-w="7" aria-label="Semaine suivante"><i class="fa-solid fa-chevron-right"></i></button></span>${can ? '<button type="button" class="btn light" id="shCopy"><i class="fa-solid fa-copy"></i> Copier la semaine précédente</button>' : ''}<button type="button" class="btn light" id="shPrint"><i class="fa-solid fa-print"></i> Imprimer / partager</button>`)
        + `<p class="sh-hint"><i class="fa-solid fa-hand-pointer" aria-hidden="true"></i> Faites glisser le tableau pour voir toute la semaine <i class="fa-solid fa-arrow-right" aria-hidden="true"></i></p><div class="table-wrap sh-grid"><table><thead><tr><th>Employé</th>${days.map(d => `<th>${new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}</th>`).join('')}<th>Heures</th></tr></thead><tbody>${act.map(e => `<tr><td><b>${esc(e.full_name)}</b><br><small class="muted">${esc(e.job_title || '')}</small></td>${days.map(d => `<td class="sh-cell" data-e="${e.id}" data-d="${d}">${S.filter(s => s.employee_id === e.id && s.shift_date === d).map(s => `<button type="button" class="sh-shift" data-id="${s.id}" ${can ? '' : 'disabled'}>${s.start_time.slice(0, 5)} à ${s.end_time.slice(0, 5)}${s.post ? `<small>${esc(s.post)}</small>` : ''}</button>`).join('')}${can ? `<button type="button" class="sh-add" aria-label="Ajouter un créneau"><i class="fa-solid fa-plus"></i></button>` : ''}</td>`).join('')}<td><b>${num(S.filter(s => s.employee_id === e.id).reduce((n, s) => n + hrs(s), 0))} h</b></td></tr>`).join('')}</tbody></table></div>`;
      const go = w => EXT.pages.shifts.render(host, app, w);
      host.querySelectorAll('[data-w]').forEach(b => b.onclick = () => go(iso(X.addDays(new Date(week + 'T12:00'), Number(b.dataset.w)))));
      host.querySelector('#shCopy')?.addEventListener('click', async () => { const { data: n, error: er } = await app.sb.rpc('copy_week_shifts', { p_from_monday: iso(X.addDays(new Date(week + 'T12:00'), -7)), p_to_monday: week }); if (er) return app.toast(X.explain(er), true); app.toast(`${n} créneau(x) copié(s).`); go(week); });
      host.querySelector('#shPrint').onclick = () => X.printDoc({ title: 'Planning semaine du ' + fdate(days[0]), kicker: 'Planning des équipes', subtitle: `Du ${fdate(days[0])} au ${fdate(days[6])}`, wide: true,
        sections: [{ title: act.length + ' employé(s)', table: { head: ['Employé', ...days.map(d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }))], rows: act.map(e => [e.full_name, ...days.map(d => S.filter(s => s.employee_id === e.id && s.shift_date === d).map(s => `${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}${s.post ? ' ' + s.post : ''}`).join(' / ') || 'Non renseigné')]) } }] });
      const edit = (s = {}, e, d) => { const m = X.modal(s.id ? 'Modifier le créneau' : 'Nouveau créneau', `<div class="form-grid"><label class="field">Début<input name="a" type="time" required value="${(s.start_time || '08:00').slice(0, 5)}"></label><label class="field">Fin<input name="b" type="time" required value="${(s.end_time || '16:00').slice(0, 5)}"></label><label class="field full-span">Poste<input name="p" maxlength="60" value="${esc(s.post || '')}" placeholder="Cuisine, livraison, caisse…"></label></div>`,
        `${s.id ? '<button type="button" class="btn danger-outline" data-del>Supprimer</button>' : ''}<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>`, { form: true });
        m.el.querySelector('[data-del]')?.addEventListener('click', async () => { await app.sb.from('shifts').delete().eq('id', s.id); m.close(); go(week); });
        m.el.onsubmit = async ev => { ev.preventDefault(); const f = m.el.elements; if (f.b.value <= f.a.value) return app.toast('L’heure de fin doit être après le début.', true);
          const row = { employee_id: s.employee_id || e, shift_date: s.shift_date || d, start_time: f.a.value, end_time: f.b.value, post: f.p.value.trim() || null };
          const { error: er } = s.id ? await app.sb.from('shifts').update(row).eq('id', s.id) : await app.sb.from('shifts').insert(row); if (er) return app.toast(X.explain(er), true); m.close(); go(week); }; };
      host.querySelectorAll('.sh-add').forEach(b => b.onclick = () => { const c = b.closest('.sh-cell'); edit({}, c.dataset.e, c.dataset.d); });
      host.querySelectorAll('.sh-shift').forEach(b => b.onclick = () => edit(S.find(s => s.id === b.dataset.id)));
    }
  };

  /* ---------- Contrats ---------- */
  Object.assign(EXT.relations, { 'relation-employee': ['employees', 'id,full_name', 'full_name'] });
  Object.assign(EXT.labels, { cdi: 'CDI', cdd: 'CDD', stage: 'Stage', journalier: 'Journalier', prestataire: 'Prestataire', apprentissage: 'Apprentissage' });
  EXT.config.contracts = { title: 'Contrats', desc: 'Type de contrat, dates, période d’essai : les fins de CDD et de période d’essai apparaissent dans les échéances.', table: 'employee_contracts', search: ['kind', 'notes'],
    fields: [['employee_id', 'Employé', 'relation-employee', true], ['kind', 'Type de contrat', 'select', ['cdi', 'cdd', 'stage', 'journalier', 'prestataire', 'apprentissage']], ['start_date', 'Début', 'date', true], ['end_date', 'Fin (CDD, stage…)', 'date'], ['trial_end', 'Fin de la période d’essai', 'date'], ['salary', 'Salaire convenu (FCFA)', 'number'], ['document_url', 'Lien du contrat scanné', 'url'], ['notes', 'Notes', 'textarea']] };
  EXT.listViews.contracts = { cols: ['employee_id', 'kind', 'start_date', 'end_date', 'trial_end'], title: 'employee_id', amount: 'salary' };
  EXT.moneyKeys.push('salary');

  /* Tableau de bord : congés à valider */
  X.on('dashboard', async slot => {
    if (!slot || !['owner', 'admin', 'manager'].includes(role())) return;
    try { const { count } = await A().sb.from('leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'); if (!count) return;
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert info';
      el.innerHTML = `<i class="fa-solid fa-umbrella-beach" aria-hidden="true"></i><span><b>${count} demande${count > 1 ? 's' : ''} de congé à valider</b><small>Équipe</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => A().navigate('leaves'); slot.append(el); } catch (_) {}
  });
})();
