/* LSM Business Manager V48 — Équipements (motos, frigos, congélateurs, matériel de cuisine) : entretien, pannes, carburant ;
   coût réel des livraisons (carburant, entretien, salaires des livreurs) comparé aux frais encaissés. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, today } = X;
  X.menu('TRAÇABILITÉ', [['equipment', 'Équipements', 'fa-screwdriver-wrench']]);
  X.menu('GESTION COMMERCIALE', [['delivery_costs', 'Coût des livraisons', 'fa-gas-pump']]);
  const KIND = { fridge: ['Réfrigérateur', 'fa-snowflake'], freezer: ['Congélateur', 'fa-icicles'], vehicle: ['Moto / véhicule', 'fa-motorcycle'], kitchen: ['Matériel de cuisine', 'fa-fire-burner'], other: ['Autre', 'fa-toolbox'] };
  const EV = { fuel: ['Carburant', 'fa-gas-pump'], maintenance: ['Entretien', 'fa-wrench'], repair: ['Réparation', 'fa-screwdriver-wrench'], breakdown: ['Panne', 'fa-triangle-exclamation'], inspection: ['Contrôle', 'fa-clipboard-check'], other: ['Autre', 'fa-circle-info'] };
  const canEdit = () => ['owner', 'admin', 'manager', 'stock_manager'].includes(A()?.state?.profile?.role);

  function form(app, e = {}, done) {
    const m = X.modal(e.id ? 'Modifier · ' + e.name : 'Nouvel équipement', `<div class="form-grid"><label class="field">Nom<input name="name" required maxlength="120" value="${esc(e.name || '')}" placeholder="Ex. Moto Haojue 1, Frigo cuisine"></label>
      <label class="field">Type<select name="kind">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${k === (e.kind || 'fridge') ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      <label class="field">Plaque / n° de série<input name="identifier" maxlength="60" value="${esc(e.identifier || '')}"></label><label class="field">Emplacement<input name="location" maxlength="80" value="${esc(e.location || '')}"></label>
      <label class="field full-span"><span><input type="checkbox" name="check_temperature" ${e.check_temperature ?? ['fridge', 'freezer'].includes(e.kind || 'fridge') ? 'checked' : ''}> Relever la température chaque jour (registre d’hygiène)</span></label>
      <label class="field">Température mini (°C)<input name="temp_min" type="number" step="0.5" value="${e.temp_min ?? ''}" placeholder="frigo 0 · congélateur −25"></label><label class="field">Température maxi (°C)<input name="temp_max" type="number" step="0.5" value="${e.temp_max ?? ''}" placeholder="frigo 4 · congélateur −18"></label>
      <label class="field">Entretien tous les (jours)<input name="maintenance_every_days" type="number" min="1" value="${e.maintenance_every_days ?? ''}" placeholder="Ex. 60"></label><label class="field">Prochain entretien<input name="next_maintenance" type="date" value="${e.next_maintenance || ''}"></label>
      <label class="field">Date d’achat<input name="purchase_date" type="date" value="${e.purchase_date || ''}"></label><label class="field">Prix d’achat (FCFA)<input name="purchase_cost" type="number" min="0" value="${e.purchase_cost ?? ''}"></label>
      <label class="field full-span">Notes<textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label><label class="field"><span><input type="checkbox" name="is_active" ${e.is_active !== false ? 'checked' : ''}> En service</span></label></div>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true, wide: true });
    const f = m.el.elements; f.kind.onchange = () => { const cold = ['fridge', 'freezer'].includes(f.kind.value); f.check_temperature.checked = cold; if (!f.temp_max.value && cold) { f.temp_min.value = f.kind.value === 'fridge' ? 0 : -25; f.temp_max.value = f.kind.value === 'fridge' ? 4 : -18; } };
    m.el.onsubmit = async ev => { ev.preventDefault(); const n = k => f[k].value === '' ? null : Number(f[k].value);
      const row = { name: f.name.value.trim(), kind: f.kind.value, identifier: f.identifier.value.trim() || null, location: f.location.value.trim() || null, check_temperature: f.check_temperature.checked, temp_min: n('temp_min'), temp_max: n('temp_max'),
        maintenance_every_days: n('maintenance_every_days'), next_maintenance: f.next_maintenance.value || null, purchase_date: f.purchase_date.value || null, purchase_cost: n('purchase_cost'), notes: f.notes.value.trim() || null, is_active: f.is_active.checked };
      const { error } = e.id ? await app.sb.from('equipment').update(row).eq('id', e.id) : await app.sb.from('equipment').insert(row); if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Équipement enregistré.'); done?.(); };
  }
  function eventForm(app, e, done, kind) {
    const m = X.modal(e.name, `<div class="form-grid"><label class="field">Type<select name="kind">${Object.entries(EV).filter(([k]) => e.kind === 'vehicle' || k !== 'fuel').map(([k, v]) => `<option value="${k}" ${k === (kind || (e.kind === 'vehicle' ? 'fuel' : 'maintenance')) ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
      <label class="field">Date<input name="date" type="date" value="${today()}" required></label><label class="field">Coût (FCFA)<input name="cost" type="number" min="0" step="5" value="0"></label>
      ${e.kind === 'vehicle' ? `<label class="field">Kilométrage<input name="km" type="number" min="0" step="1" value="${e.odometer ?? ''}"></label>` : ''}
      <label class="field full-span">Description<input name="desc" maxlength="200" placeholder="Ex. vidange, pneu arrière, compresseur bruyant…"></label>
      <label class="field full-span"><span><input type="checkbox" name="exp" checked> Enregistrer le coût en dépense (sortie de la Caisse principale)</span></label></div>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
    m.el.onsubmit = async ev => { ev.preventDefault(); const f = m.el.elements;
      const { error } = await app.sb.from('equipment_events').insert({ equipment_id: e.id, kind: f.kind.value, event_date: f.date.value, cost: Number(f.cost.value || 0), odometer: f.km?.value ? Number(f.km.value) : null, description: f.desc.value.trim() || null, create_expense: f.exp.checked });
      if (error) return app.toast(X.explain(error), true); m.close(); app.toast(f.kind.value === 'breakdown' ? 'Panne signalée : l’équipe est prévenue.' : 'Enregistré ✔'); done?.(); };
  }

  EXT.pages.equipment = {
    title: 'Équipements',
    async render(host, app, sel = null) {
      X.loading(host);
      let eq, ev; try { [eq, ev] = await Promise.all([X.load('equipment', '*', 'name', true), app.sb.from('equipment_events').select('*').gte('event_date', X.iso(X.addDays(new Date(), -365))).order('event_date', { ascending: false })]); } catch (e) { return X.errorPanel(host, e); }
      if (ev.error) return X.errorPanel(host, ev.error); const E = ev.data || []; const month = X.monthStart();
      const due = e => e.next_maintenance && X.daysBetween(today(), e.next_maintenance) <= 7; const broken = e => { const last = E.find(x => x.equipment_id === e.id && ['breakdown', 'repair'].includes(x.kind)); return last?.kind === 'breakdown'; };
      host.innerHTML = X.head('Équipements', 'Motos, réfrigérateurs, congélateurs et matériel : entretiens, pannes, carburant et coûts, au même endroit.', canEdit() ? '<button type="button" class="btn primary" id="eqNew"><i class="fa-solid fa-plus"></i> Nouvel équipement</button>' : '')
        + X.kpis([['fa-screwdriver-wrench', 'Équipements', num(eq.filter(e => e.is_active).length), 'en service', 'k-blue'], ['fa-wrench', 'Entretiens à prévoir', num(eq.filter(e => e.is_active && due(e)).length), 'dans les 7 jours', eq.some(e => e.is_active && due(e)) ? 'k-amber' : 'k-green'],
          ['fa-triangle-exclamation', 'En panne', num(eq.filter(e => e.is_active && broken(e)).length), 'signalés non réparés', eq.some(e => e.is_active && broken(e)) ? 'k-pink' : 'k-green'], ['fa-coins', 'Coûts du mois', money(E.filter(x => x.event_date >= month).reduce((n, x) => n + Number(x.cost), 0)), 'carburant, entretien, réparations', 'k-amber']])
        + `<div class="eq-grid">${eq.map(e => { const k = KIND[e.kind] || KIND.other; const ev12 = E.filter(x => x.equipment_id === e.id); return `<section class="card eq-card ${e.is_active ? '' : 'eq-off'} ${broken(e) ? 'eq-broken' : ''}" data-id="${e.id}">
            <div class="eq-head"><span class="eq-ico"><i class="fa-solid ${k[1]}"></i></span><div><h3>${esc(e.name)}</h3><small class="muted">${esc([k[0], e.identifier, e.location].filter(Boolean).join(' · '))}</small></div></div>
            <div class="eq-tags">${broken(e) ? '<span class="tag warn">En panne</span>' : ''}${e.next_maintenance ? `<span class="tag ${due(e) ? 'warn' : ''}">Entretien ${fdate(e.next_maintenance)}</span>` : ''}${e.check_temperature ? `<span class="tag">🌡️ ${e.temp_min ?? '…'} à ${e.temp_max ?? '…'} °C</span>` : ''}${e.odometer ? `<span class="tag">${num(e.odometer)} km</span>` : ''}</div>
            <p class="muted small">12 derniers mois : ${money(ev12.reduce((n, x) => n + Number(x.cost), 0))} · ${ev12.length} opération(s)</p>
            <div class="eq-act">${e.kind === 'vehicle' ? '<button type="button" class="btn light sm" data-ev="fuel"><i class="fa-solid fa-gas-pump"></i> Plein</button>' : ''}<button type="button" class="btn light sm" data-ev="maintenance"><i class="fa-solid fa-wrench"></i> Entretien</button><button type="button" class="btn light sm" data-ev="breakdown"><i class="fa-solid fa-triangle-exclamation"></i> Panne</button><button type="button" class="btn light sm" data-hist>Historique</button>${canEdit() ? '<button type="button" class="icon-action" data-edit aria-label="Modifier"><i class="fa-solid fa-pen"></i></button>' : ''}</div></section>`; }).join('')
          || '<div class="empty"><span class="empty-ico"><i class="fa-solid fa-motorcycle"></i></span><b>Aucun équipement</b><p>Ajoutez vos motos de livraison, réfrigérateurs et congélateurs.</p></div>'}</div>`;
      const go = () => EXT.pages.equipment.render(host, app);
      host.querySelector('#eqNew')?.addEventListener('click', () => form(app, {}, go));
      host.querySelectorAll('.eq-card').forEach(c => { const e = eq.find(x => x.id === c.dataset.id);
        c.querySelector('[data-edit]')?.addEventListener('click', () => form(app, e, go));
        c.querySelectorAll('[data-ev]').forEach(b => b.onclick = () => eventForm(app, e, go, b.dataset.ev));
        c.querySelector('[data-hist]').onclick = () => { const list = E.filter(x => x.equipment_id === e.id);
          X.modal('Historique · ' + e.name, list.length ? list.map(x => `<div class="m-row"><span class="m-txt"><b><i class="fa-solid ${(EV[x.kind] || EV.other)[1]}"></i> ${(EV[x.kind] || EV.other)[0]}</b><small>${fdate(x.event_date)}${x.odometer ? ' · ' + num(x.odometer) + ' km' : ''}${x.description ? ' · ' + esc(x.description) : ''}</small></span><b>${Number(x.cost) ? money(x.cost) : ''}</b></div>`).join('') : '<p class="muted">Aucune opération sur 12 mois.</p>'); }; });
    }
  };

  EXT.pages.delivery_costs = {
    title: 'Coût des livraisons',
    async render(host, app, month = X.monthStart()) {
      X.loading(host);
      const d0 = new Date(month); const to = X.iso(new Date(d0.getFullYear(), d0.getMonth() + 1, 0));
      const { data: r, error } = await app.sb.rpc('get_delivery_costs', { p_from: month, p_to: to }); if (error) return X.errorPanel(host, error);
      const months = Array.from({ length: 12 }, (_, i) => { const m = new Date(new Date().getFullYear(), new Date().getMonth() - i, 1); return [X.iso(m), m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })]; });
      host.innerHTML = X.head('Coût des livraisons', 'Ce que vos livraisons coûtent à la boutique (carburant, entretien des motos, salaires des livreurs). Les frais de livraison payés par les clients vont directement aux livreurs : ils ne sont ni encaissés ni comptés comme un gain.', `<select class="ext-month" id="dcM" aria-label="Mois">${months.map(([v, l]) => `<option value="${v}" ${v === month ? 'selected' : ''}>${l}</option>`).join('')}</select>`)
        + X.kpis([['fa-motorcycle', 'Livraisons', num(r.deliveries), 'effectuées', 'k-blue'], ['fa-hand-holding-dollar', 'Frais payés aux livreurs', money(r.fees), (r.fee_per_delivery != null ? money(r.fee_per_delivery) + ' en moyenne · ' : '') + 'hors caisse', 'k-green'],
          ['fa-gas-pump', 'Coût pour la boutique', money(r.total_cost), r.cost_per_delivery != null ? money(r.cost_per_delivery) + ' par livraison' : 'aucun coût saisi', Number(r.total_cost) > 0 ? 'k-amber' : 'k-green']])
        + `<div class="ext-cards"><section class="card"><div class="card-head"><h3>Détail des coûts</h3></div><div class="m-row"><span class="m-txt"><b>Carburant et frais des motos</b><small>saisis dans Équipements</small></span><b>${money(r.vehicle_costs)}</b></div>
            <div class="m-row"><span class="m-txt"><b>Autres dépenses « Transport »</b><small>taxis, courses, péages…</small></span><b>${money(r.transport_expenses)}</b></div>
            <div class="m-row"><span class="m-txt"><b>Salaires des livreurs</b><small>employés dont le poste contient « livr »</small></span><b>${money(r.driver_salaries)}</b></div></section>
          <section class="card"><div class="card-head"><h3>Par véhicule</h3></div>${(r.by_vehicle || []).map(v => `<div class="m-row"><span class="m-txt"><b>${esc(v.name)}</b><small>carburant ${money(v.fuel)} · autres ${money(v.other)}${v.odometer ? ' · ' + num(v.odometer) + ' km' : ''}</small></span><b>${money(Number(v.fuel) + Number(v.other))}</b></div>`).join('') || '<p class="muted">Ajoutez vos motos dans Équipements pour suivre leurs coûts.</p>'}</section></div>
        <p class="ext-alert"><i class="fa-solid fa-circle-info"></i><span><b>Les frais de livraison ne passent jamais par la caisse</b><small>Le client les règle directement au livreur. La boutique n’encaisse que le prix des produits : ventes, caisse, « encaissé aujourd’hui », comptabilité et rapports ne contiennent aucun frais de livraison.</small></span></p>
        ${r.cost_per_delivery != null && Number(r.cost_per_delivery) > 0 ? `<p class="ext-alert warn"><i class="fa-solid fa-lightbulb"></i><span><b>Chaque livraison coûte en moyenne ${money(r.cost_per_delivery)} à la boutique</b><small>Pistes : regrouper les tournées par zone, fixer un minimum de commande.</small></span></p>` : ''}`;
      host.querySelector('#dcM').onchange = e => EXT.pages.delivery_costs.render(host, app, e.target.value);
    }
  };
})();
