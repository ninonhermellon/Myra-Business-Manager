/* LSM Business Manager V48, Hygiène et sécurité alimentaire : relevés de températures, plan de nettoyage,
   allergènes et composition des produits, rappel de lot ; déclaration des pertes. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, fdate, today } = X;
  X.menu('TRAÇABILITÉ', [['hygiene', 'Hygiène et températures', 'fa-temperature-half']]);
  X.menu('CATALOGUE et STOCK', [['losses', 'Pertes et gaspillage', 'fa-trash-can-arrow-up']]);

  const ALLERGENS = ['Gluten', 'Crustacés', 'Œufs', 'Poisson', 'Arachides', 'Soja', 'Lait', 'Fruits à coque', 'Céleri', 'Moutarde', 'Sésame', 'Sulfites', 'Lupin', 'Mollusques', 'Piment fort'];
  const LOSS = { expired: 'Date dépassée', damaged: 'Cassé / abîmé', spoiled: 'Avarié', tasting: 'Dégustation / échantillon', theft: 'Vol / disparition', recall: 'Rappel de lot', other: 'Autre' };
  const FREQ = { daily: 'Chaque jour', weekly: 'Chaque semaine', monthly: 'Chaque mois' };
  window.MyraAllergens = ALLERGENS;

  X.whenReady(app => {
    X.addField(app, 'products', ['ingredients', 'Composition / ingrédients', 'textarea'], 'Nom et description');
    X.addField(app, 'products', ['allergens', 'Allergènes (séparés par des virgules)', 'text'], 'Nom et description');
    X.addField(app, 'products', ['storage_instructions', 'Conservation (ex. au frais après ouverture)', 'text'], 'Nom et description');
    X.addField(app, 'products', ['shelf_life_days', 'Durée de conservation (jours)', 'number'], 'Nom et description');
  });

  const periodStart = f => { const d = new Date(); if (f === 'weekly') { const x = new Date(d); x.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return X.iso(x); } if (f === 'monthly') return X.monthStart(); return today(); };
  const tempTxt = v => (v == null ? 'Non renseigné' : String(v).replace('.', ',') + ' °C');

  EXT.pages.hygiene = {
    title: 'Hygiène et températures',
    async render(host, app, tab = 'today') {
      host.innerHTML = X.head('Hygiène et sécurité alimentaire', 'Relevés de températures, plan de nettoyage, allergènes et rappel de lot : le registre d’hygiène de votre cuisine, toujours à jour.')
        + `<div class="v48-tabs" role="tablist">${[['today', 'Aujourd’hui'], ['history', 'Registre des températures'], ['allergens', 'Allergènes et composition'], ['recall', 'Rappel de lot']].map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}" aria-selected="${k === tab}">${l}</button>`).join('')}</div><div id="hyBody"></div>`;
      host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => EXT.pages.hygiene.render(host, app, b.dataset.tab));
      const body = host.querySelector('#hyBody'); X.loading(body);
      try { await ({ today: drawToday, history: drawHistory, allergens: drawAllergens, recall: drawRecall })[tab](body, app); } catch (e) { X.errorPanel(body, e); }
    }
  };

  async function drawToday(body, app) {
    const [eq, tasks, logs, temps] = await Promise.all([X.load('equipment', '*', 'name', true), X.load('cleaning_tasks', '*', 'sort_order', true),
      app.sb.from('cleaning_logs').select('*').gte('done_on', X.monthStart()), app.sb.from('temperature_logs').select('*').gte('taken_at', today() + 'T00:00:00').order('taken_at', { ascending: false })]);
    const cold = eq.filter(e => e.is_active && e.check_temperature); const T = temps.data || [], LG = logs.data || [];
    const lastOf = id => T.find(t => t.equipment_id === id); const doneOf = t => LG.find(l => l.task_id === t.id && l.done_on >= periodStart(t.frequency));
    const active = tasks.filter(t => t.is_active); const todo = active.filter(t => !doneOf(t));
    body.innerHTML = X.kpis([['fa-temperature-half', 'Relevés du jour', `${cold.filter(e => lastOf(e.id)).length}/${cold.length}`, 'appareils contrôlés', cold.every(e => lastOf(e.id)) ? 'k-green' : 'k-amber'],
        ['fa-triangle-exclamation', 'Anomalies du jour', num(T.filter(t => t.is_ok === false).length), 'températures hors limites', T.some(t => t.is_ok === false) ? 'k-pink' : 'k-green'],
        ['fa-broom', 'Nettoyage', `${active.length - todo.length}/${active.length}`, 'tâches faites sur la période', todo.length ? 'k-amber' : 'k-green']])
      + `<section class="card"><div class="card-head"><h3><i class="fa-solid fa-snowflake"></i> Températures</h3><button type="button" class="btn light sm" data-go-eq><i class="fa-solid fa-plus"></i> Appareils</button></div>
        ${cold.length ? cold.map(e => { const l = lastOf(e.id); return `<form class="hy-temp ${l ? (l.is_ok ? 'ok' : 'bad') : ''}" data-eq="${e.id}"><span class="m-txt"><b>${esc(e.name)}</b><small>attendu ${tempTxt(e.temp_min)} à ${tempTxt(e.temp_max)}${l ? `, dernier relevé ${tempTxt(l.reading)} à ${new Date(l.taken_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ', pas encore relevé aujourd’hui'}</small></span>
          <input name="r" type="number" step="0.1" inputmode="decimal" required placeholder="°C" aria-label="Température de ${esc(e.name)}"><button class="btn primary sm" type="submit">Noter</button></form>`; }).join('')
          : '<p class="muted">Ajoutez vos réfrigérateurs et congélateurs (menu Équipements, case « Relever la température ») pour tenir le registre.</p>'}</section>
      <section class="card"><div class="card-head"><h3><i class="fa-solid fa-broom"></i> Plan de nettoyage</h3><button type="button" class="btn light sm" id="hyTasks"><i class="fa-solid fa-pen"></i> Modifier le plan</button></div>
        ${Object.keys(FREQ).map(f => { const list = active.filter(t => t.frequency === f); return list.length ? `<h4 class="v48-sub">${FREQ[f]}</h4>${list.map(t => { const d = doneOf(t); return `<label class="hy-task ${d ? 'done' : ''}"><input type="checkbox" data-task="${t.id}" ${d ? 'checked disabled' : ''}><span><b>${esc(t.name)}</b><small>${esc([t.zone, t.instructions].filter(Boolean).join(', '))}${d ? `, fait le ${fdate(d.done_on)}` : ''}</small></span></label>`; }).join('')}` : ''; }).join('')}</section>`;
    body.querySelector('[data-go-eq]').onclick = () => app.navigate('equipment');
    body.querySelectorAll('form[data-eq]').forEach(f => f.onsubmit = async e => { e.preventDefault(); const v = Number(String(f.elements.r.value).replace(',', '.'));
      const eqp = cold.find(x => x.id === f.dataset.eq); const bad = (eqp.temp_min != null && v < eqp.temp_min) || (eqp.temp_max != null && v > eqp.temp_max);
      let action = null; if (bad) { action = prompt(`${tempTxt(v)} : hors limites. Action corrective (ex. produits déplacés, thermostat réglé, réparateur appelé) :`, ''); if (action === null) return; }
      const { error } = await app.sb.from('temperature_logs').insert({ equipment_id: f.dataset.eq, reading: v, corrective_action: action || null }); if (error) return app.toast(X.explain(error), true);
      app.toast(bad ? 'Anomalie enregistrée : l’équipe est alertée.' : 'Relevé enregistré', bad); drawToday(body, app); });
    body.querySelectorAll('[data-task]').forEach(c => c.onchange = async () => { const { error } = await app.sb.from('cleaning_logs').insert({ task_id: c.dataset.task, done_on: today() }); if (error) { c.checked = false; return app.toast(X.explain(error), true); } drawToday(body, app); });
    body.querySelector('#hyTasks').onclick = () => app.navigate('cleaning_tasks');
  }

  async function drawHistory(body, app) {
    const from = X.iso(X.addDays(new Date(), -30));
    const [eq, { data, error }] = await Promise.all([X.load('equipment', 'id,name,temp_min,temp_max', 'name', true), app.sb.from('temperature_logs').select('*').gte('taken_at', from).order('taken_at', { ascending: false })]);
    if (error) throw error; const N = Object.fromEntries(eq.map(e => [e.id, e.name])); const rows = data || [];
    body.innerHTML = `<div class="ext-inline v48-actions"><button type="button" class="btn light" id="hyPdf"><i class="fa-solid fa-print"></i> Registre (PDF) des 30 derniers jours</button></div>`
      + X.table(['Date', 'Appareil', 'Température', 'Conforme', 'Action corrective'], rows.map(t => `<tr class="${t.is_ok === false ? 'hy-bad' : ''}"><td data-label="Date">${new Date(t.taken_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</td><td data-role="title">${esc(N[t.equipment_id] || 'Non renseigné')}</td><td data-label="Température"><b>${tempTxt(t.reading)}</b></td><td data-label="Conforme">${t.is_ok === false ? 'Non' : 'Oui'}</td><td data-label="Action">${esc(t.corrective_action || '')}</td></tr>`), 'Aucun relevé sur les 30 derniers jours.');
    body.querySelector('#hyPdf').onclick = () => X.printDoc({ title: 'Registre des températures', kicker: 'Hygiène', subtitle: `Du ${fdate(from)} au ${fdate(today())}`, wide: true,
      sections: [{ title: rows.length + ' relevé(s)', table: { head: ['Date', 'Appareil', 'Température', 'Conforme', 'Action corrective'], align: ['', '', 'r', '', ''], rows: rows.map(t => [new Date(t.taken_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), N[t.equipment_id] || '', tempTxt(t.reading), t.is_ok === false ? 'Non' : 'Oui', t.corrective_action || '']) } }], signatures: ['Responsable hygiène'] });
  }

  async function drawAllergens(body, app) {
    const prods = (await X.load('products', 'id,name,ingredients,allergens,storage_instructions,shelf_life_days,is_active', 'name', true)).filter(p => p.is_active !== false);
    const has = (p, a) => String(p.allergens || '').toLowerCase().split(/\s*,\s*/).includes(a.toLowerCase());
    body.innerHTML = `<p class="muted">Cochez les allergènes de chaque produit : ils apparaissent sur la boutique, les fiches et les étiquettes. Pensez à préciser la composition et la conservation.</p>
      <div class="table-wrap hy-grid"><table><thead><tr><th>Produit</th>${ALLERGENS.map(a => `<th><span>${esc(a)}</span></th>`).join('')}<th></th></tr></thead><tbody>${prods.map(p => `<tr data-id="${p.id}"><td><b>${esc(p.name)}</b>${p.ingredients ? '' : '<br><small class="hy-miss">composition à compléter</small>'}</td>${ALLERGENS.map(a => `<td><input type="checkbox" aria-label="${esc(a)} dans ${esc(p.name)}" data-a="${esc(a)}" ${has(p, a) ? 'checked' : ''}></td>`).join('')}<td><button type="button" class="btn light sm" data-edit>Composition</button></td></tr>`).join('')}</tbody></table></div>`;
    body.querySelectorAll('tr[data-id] input[data-a]').forEach(c => c.onchange = async () => { const tr = c.closest('tr'); const list = [...tr.querySelectorAll('input[data-a]:checked')].map(x => x.dataset.a).join(', ');
      const { error } = await app.sb.from('products').update({ allergens: list || null, updated_at: new Date().toISOString() }).eq('id', tr.dataset.id); if (error) { c.checked = !c.checked; return app.toast(X.explain(error), true); } });
    body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const p = prods.find(x => x.id === b.closest('tr').dataset.id);
      const m = X.modal('Composition, ' + p.name, `<div class="form-grid"><label class="field full-span">Ingrédients (par ordre d’importance)<textarea name="i" rows="3">${esc(p.ingredients || '')}</textarea></label><label class="field full-span">Conservation<input name="s" value="${esc(p.storage_instructions || '')}" placeholder="Ex. À conserver au frais après ouverture, à consommer sous 15 jours"></label><label class="field">Durée de conservation (jours)<input name="d" type="number" min="1" value="${p.shelf_life_days || ''}"></label></div>`,
        '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Enregistrer</button>', { form: true });
      m.el.onsubmit = async e => { e.preventDefault(); const f = m.el.elements; const { error } = await app.sb.from('products').update({ ingredients: f.i.value.trim() || null, storage_instructions: f.s.value.trim() || null, shelf_life_days: f.d.value ? Number(f.d.value) : null, updated_at: new Date().toISOString() }).eq('id', p.id);
        if (error) return app.toast(X.explain(error), true); m.close(); app.toast('Composition enregistrée.'); drawAllergens(body, app); }; });
  }

  async function drawRecall(body, app) {
    const [lots, prods] = await Promise.all([X.load('product_lots', 'id,lot_number,product_id,production_date,expiry_date,quantity_remaining', 'production_date', false), X.load('products', 'id,name', 'name', true)]);
    const P = Object.fromEntries(prods.map(p => [p.id, p.name]));
    body.innerHTML = `<p class="muted">En cas de doute sur un lot (goût, odeur, emballage, plainte) : retrouvez en un clic les clients qui l’ont probablement reçu, prévenez-les et retirez le stock restant.</p>
      <div class="ext-inline"><label class="field">Lot<select id="rcLot"><option value="">Choisir un lot…</option>${lots.map(l => `<option value="${l.id}">${esc(l.lot_number)}, ${esc(P[l.product_id] || '')}, fabriqué le ${fdate(l.production_date)}</option>`).join('')}</select></label></div><div id="rcOut"></div>`;
    const out = body.querySelector('#rcOut');
    body.querySelector('#rcLot').onchange = async e => {
      if (!e.target.value) { out.innerHTML = ''; return; } X.loading(out);
      const { data, error } = await app.sb.rpc('get_lot_customers', { p_lot: e.target.value }); if (error) return X.errorPanel(out, error);
      const lot = data.lot; const cs = data.customers || [];
      const { data: recalls } = await app.sb.from('lot_recalls').select('*').eq('lot_id', lot.id).order('created_at', { ascending: false }); const open = (recalls || []).find(r => r.status === 'open');
      out.innerHTML = X.kpis([['fa-users', 'Clients concernés', num(cs.length), `achats du ${fdate(data.from)} au ${fdate(data.to)}`, cs.length ? 'k-amber' : 'k-green'], ['fa-box', 'Stock restant du lot', num(lot.quantity_remaining), esc(data.product), 'k-blue'], ['fa-bell', 'Rappel', open ? 'En cours' : 'Aucun', open ? esc(open.reason) : 'aucun rappel ouvert', open ? 'k-pink' : 'k-green']])
        + `<div class="ext-inline v48-actions">${open ? `<button type="button" class="btn light" id="rcClose"><i class="fa-solid fa-check"></i> Clôturer le rappel</button>` : `<button type="button" class="btn danger-outline" id="rcStart"><i class="fa-solid fa-triangle-exclamation"></i> Lancer un rappel de ce lot</button>`}<button type="button" class="btn light" id="rcPdf"><i class="fa-solid fa-print"></i> Liste (PDF)</button></div>`
        + X.table(['Client', 'Téléphone', 'Quantité', 'Dernier achat', ''], cs.map(c => `<tr data-c="${c.id}"><td data-role="title">${esc(c.name)}</td><td data-label="Téléphone">${esc(c.phone || 'Non renseigné')}</td><td data-label="Quantité">${num(c.quantity)}</td><td data-label="Dernier achat">${fdate(c.last)}</td><td>${c.phone && open ? `<a class="btn ${c.contacted ? 'light' : 'primary'} sm" target="_blank" rel="noopener" data-wa href="https://wa.me/${X.waNumber(c.phone)}?text=${encodeURIComponent(`Bonjour ${String(c.name || '').split(' ')[0]}, Les saveurs de Myra : par précaution, nous rappelons le lot ${lot.lot_number} de « ${data.product} » (${open.reason}). Merci de ne pas le consommer et de nous contacter : nous vous le remplaçons ou vous remboursons.`)}"><i class="fa-brands fa-whatsapp"></i> ${c.contacted ? 'Prévenu' : 'Prévenir'}</a>` : ''}</td></tr>`), 'Aucun client identifié pour ce lot.');
      out.querySelector('#rcPdf').onclick = () => X.printDoc({ title: 'Rappel lot ' + lot.lot_number, kicker: 'Rappel de lot', subtitle: `${data.product}, lot ${lot.lot_number}`, wide: true, sections: [{ title: cs.length + ' client(s)', table: { head: ['Client', 'Téléphone', 'Quantité', 'Dernier achat', 'Prévenu'], align: ['', '', 'r', '', ''], rows: cs.map(c => [c.name, c.phone || '', num(c.quantity), fdate(c.last), c.contacted ? 'Oui' : '']) } }] });
      out.querySelectorAll('[data-wa]').forEach(a => a.addEventListener('click', async () => { await app.sb.from('lot_recall_contacts').upsert({ recall_id: open.id, customer_id: a.closest('tr').dataset.c }, { onConflict: 'recall_id,customer_id' }); a.classList.replace('primary', 'light'); a.innerHTML = '<i class="fa-brands fa-whatsapp"></i> Prévenu'; }));
      out.querySelector('#rcStart')?.addEventListener('click', async () => {
        const reason = prompt('Motif du rappel (ex. goût anormal, emballage défectueux) :'); if (!reason) return;
        const { error: er } = await app.sb.from('lot_recalls').insert({ lot_id: lot.id, reason: reason.trim() }); if (er) return app.toast(X.explain(er), true);
        if (Number(lot.quantity_remaining) > 0 && confirm(`Retirer du stock les ${num(lot.quantity_remaining)} unité(s) restantes de ce lot (déclarées en perte « Rappel de lot ») ?`)) {
          const { error: e3 } = await app.sb.rpc('declare_loss', { p_product: lot.product_id, p_quantity: Math.min(Number(lot.quantity_remaining), 1e9), p_reason: 'recall', p_lot: lot.id, p_note: 'Rappel : ' + reason.trim() }); if (e3) app.toast(X.explain(e3), true);
        }
        app.toast('Rappel lancé : prévenez chaque client avec le bouton WhatsApp.'); e.target.dispatchEvent(new Event('change'));
      });
      out.querySelector('#rcClose')?.addEventListener('click', async () => { const { error: er } = await app.sb.from('lot_recalls').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', open.id); if (er) return app.toast(X.explain(er), true); e.target.dispatchEvent(new Event('change')); });
    };
  }

  /* Plan de nettoyage modifiable (liste simple) */
  EXT.config.cleaning_tasks = { title: 'Plan de nettoyage', desc: 'Les tâches à cocher chaque jour, chaque semaine ou chaque mois.', table: 'cleaning_tasks', search: ['name', 'zone'],
    fields: [['name', 'Tâche', 'text', true], ['zone', 'Zone', 'text'], ['frequency', 'Fréquence', 'select', ['daily', 'weekly', 'monthly']], ['instructions', 'Consignes', 'textarea'], ['sort_order', 'Ordre', 'number'], ['is_active', 'Active', 'checkbox']] };
  EXT.listViews.cleaning_tasks = { cols: ['name', 'zone', 'frequency', 'is_active'], title: 'name' };
  Object.assign(EXT.labels, { daily: 'Chaque jour', weekly: 'Chaque semaine', monthly: 'Chaque mois' });

  /* ---------- Pertes et gaspillage ---------- */
  EXT.pages.losses = {
    title: 'Pertes et gaspillage',
    async render(host, app, month = X.monthStart()) {
      X.loading(host);
      const end = (() => { const d = new Date(month); return X.iso(new Date(d.getFullYear(), d.getMonth() + 1, 1)); })();
      const [{ data, error }, prods] = await Promise.all([app.sb.from('product_movements').select('id,product_id,quantity,unit_cost,loss_reason,notes,created_at').not('loss_reason', 'is', null).gte('created_at', month).lt('created_at', end).order('created_at', { ascending: false }),
        X.load('products', 'id,name,stock_quantity,is_active', 'name', true)]);
      if (error) return X.errorPanel(host, error);
      const P = Object.fromEntries(prods.map(p => [p.id, p.name])); const rows = data || []; const val = r => Number(r.quantity) * Number(r.unit_cost || 0);
      const total = rows.reduce((n, r) => n + val(r), 0); const byR = {}, byP = {}; rows.forEach(r => { byR[r.loss_reason] = (byR[r.loss_reason] || 0) + val(r); byP[r.product_id] = (byP[r.product_id] || 0) + val(r); });
      const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); const m = new Date(d.getFullYear(), d.getMonth() - i, 1); return [X.iso(m), m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })]; });
      host.innerHTML = X.head('Pertes et gaspillage', 'Produits jetés, cassés, périmés ou offerts en dégustation : chaque perte est retirée du stock et chiffrée au coût de revient.',
          `<select class="ext-month" id="lsM" aria-label="Mois">${months.map(([v, l]) => `<option value="${v}" ${v === month ? 'selected' : ''}>${l}</option>`).join('')}</select><button type="button" class="btn primary" id="lsNew"><i class="fa-solid fa-plus"></i> Déclarer une perte</button>`)
        + X.kpis([['fa-trash-can', 'Valeur perdue', money(total), 'au coût de revient', total ? 'k-pink' : 'k-green'], ['fa-list', 'Déclarations', num(rows.length), 'ce mois', 'k-blue'],
          ['fa-tag', 'Première cause', Object.keys(byR).length ? LOSS[Object.entries(byR).sort((a, b) => b[1] - a[1])[0][0]] : 'Non renseigné', '', 'k-amber']])
        + `<div class="ext-cards"><section class="card"><div class="card-head"><h3>Par motif</h3></div>${Object.entries(byR).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="m-row"><span class="m-txt"><b>${esc(LOSS[k] || k)}</b></span><b>${money(v)}</b></div>`).join('') || '<p class="muted">Aucune perte ce mois-ci.</p>'}</section>
          <section class="card"><div class="card-head"><h3>Par produit</h3></div>${Object.entries(byP).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="m-row"><span class="m-txt"><b>${esc(P[k] || 'Non renseigné')}</b></span><b>${money(v)}</b></div>`).join('') || '<p class="muted">Aucune donnée</p>'}</section></div>`
        + X.table(['Date', 'Produit', 'Quantité', 'Motif', 'Valeur', 'Note'], rows.map(r => `<tr><td data-label="Date">${fdate(r.created_at)}</td><td data-role="title">${esc(P[r.product_id] || 'Non renseigné')}</td><td data-label="Quantité">${num(r.quantity)}</td><td data-label="Motif">${esc(LOSS[r.loss_reason] || r.loss_reason)}</td><td data-label="Valeur">${money(val(r))}</td><td data-label="Note">${esc(r.notes || '')}</td></tr>`), 'Aucune perte déclarée ce mois-ci.');
      host.querySelector('#lsM').onchange = e => EXT.pages.losses.render(host, app, e.target.value);
      host.querySelector('#lsNew').onclick = () => openLoss(app, prods.filter(p => p.is_active !== false), () => EXT.pages.losses.render(host, app, month));
    }
  };
  async function openLoss(app, prods, done, preset = {}) {
    let lots = []; try { lots = await X.load('product_lots', 'id,lot_number,product_id,quantity_remaining,expiry_date', 'expiry_date', true); } catch (_) {}
    const m = X.modal('Déclarer une perte', `<div class="form-grid"><label class="field full-span">Produit<select name="p" required><option value="">Choisir…</option>${prods.map(p => `<option value="${p.id}" ${p.id === preset.product ? 'selected' : ''}>${esc(p.name)} (stock ${num(p.stock_quantity)})</option>`).join('')}</select></label>
      <label class="field">Quantité<input name="q" type="number" min="0.001" step="0.001" required value="${preset.quantity || ''}"></label><label class="field">Motif<select name="r">${Object.entries(LOSS).filter(([k]) => k !== 'recall').map(([k, v]) => `<option value="${k}" ${k === preset.reason ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field">Lot (facultatif)<select name="l"><option value="">Choisir</option></select></label><label class="field full-span">Note<input name="n" maxlength="300" placeholder="Ex. pot tombé pendant la livraison"></label></div>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button class="btn primary" type="submit">Déclarer</button>', { form: true });
    const f = m.el.elements; const fill = () => { f.l.innerHTML = '<option value="">Choisir</option>' + lots.filter(l => l.product_id === f.p.value && Number(l.quantity_remaining) > 0).map(l => `<option value="${l.id}" ${l.id === preset.lot ? 'selected' : ''}>${esc(l.lot_number)}, DLC ${fdate(l.expiry_date)}</option>`).join(''); };
    f.p.onchange = fill; fill();
    m.el.onsubmit = async e => { e.preventDefault(); const { data, error } = await app.sb.rpc('declare_loss', { p_product: f.p.value, p_quantity: Number(f.q.value), p_reason: f.r.value, p_lot: f.l.value || null, p_note: f.n.value || null });
      if (error) return app.toast(X.explain(error), true); m.close(); app.toast(`Perte enregistrée (${money(data.value)}) et retirée du stock.`); done?.(); };
  }
  window.MyraLoss = { open: openLoss, reasons: LOSS };

  /* Lots : déclarer un lot périmé en perte directement depuis sa fiche */
  X.on('detailActions', (page, r) => page === 'product_lots' && Number(r.quantity_remaining) > 0 ? `<button type="button" class="icon-action" title="Déclarer en perte" data-ext="lot-loss"><i class="fa-solid fa-trash-can-arrow-up"></i></button>` : '');
  X.on('detailAction', async (action, page, row) => { if (action !== 'lot-loss') return; const app = A();
    const prods = await X.load('products', 'id,name,stock_quantity,is_active', 'name', true);
    openLoss(app, prods, null, row ? { product: row.product_id, lot: row.id, quantity: row.quantity_remaining, reason: 'expired' } : {}); });

  /* Tableau de bord : relevés manquants et nettoyage du jour */
  X.on('dashboard', async slot => {
    if (!slot) return; const app = A(); const role = app.state.profile?.role; if (!['owner', 'admin', 'manager', 'stock_manager', 'employee'].includes(role)) return;
    try {
      const [{ data: eq }, { data: t }] = await Promise.all([app.sb.from('equipment').select('id').eq('is_active', true).eq('check_temperature', true), app.sb.from('temperature_logs').select('equipment_id').gte('taken_at', today() + 'T00:00:00')]);
      const missing = (eq || []).filter(e => !(t || []).some(x => x.equipment_id === e.id)).length; if (!missing) return;
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert warn';
      el.innerHTML = `<i class="fa-solid fa-temperature-half" aria-hidden="true"></i><span><b>${missing} relevé${missing > 1 ? 's' : ''} de température à faire</b><small>Registre d’hygiène du jour</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => app.navigate('hygiene'); slot.append(el);
    } catch (_) {}
  });
})();
