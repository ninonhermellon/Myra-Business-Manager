/* Myra V74, client d'une vente, d'une commande ou de la caisse.
   Deux façons : choisir un client enregistré dans la liste (recherche par nom ou téléphone),
   ou saisir un nouveau client (nom, téléphone, adresse, adresse électronique).
   À l'enregistrement, le nouveau client est créé dans la base par save_sale_customer :
   un téléphone déjà connu renvoie la fiche existante, sans doublon.
   Sans client choisi, la vente est enregistrée comme client de passage. */
(() => {
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const clean = (s, n = 120) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  /* Même clé que la base : chiffres seuls, sans 00 ni 242, 9 derniers chiffres */
  const telKey = s => { let d = String(s || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); if (d.startsWith('242') && d.length > 9) d = d.slice(3); return d.slice(-9); };
  const initials = n => clean(n).split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
  const mailOk = s => !s || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

  function html(key, { label = 'Client' } = {}) {
    const k = esc(key);
    return `<div class="cpk" data-cpk="${k}"><div class="cpk-top"><span class="cpk-label">${esc(label)}</span>
      <div class="cpk-tabs" role="tablist" aria-label="Client de la vente"><button type="button" role="tab" data-mode="list" aria-selected="true" class="on"><i class="fa-solid fa-address-book" aria-hidden="true"></i> Client enregistré</button><button type="button" role="tab" data-mode="new" aria-selected="false"><i class="fa-solid fa-user-plus" aria-hidden="true"></i> Nouveau client</button></div></div>
      <div class="cpk-pane" data-pane="list">
        <div class="cpk-chosen" hidden></div>
        <div class="cpk-find"><label class="search-wrap"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input class="search-input cpk-q" type="search" autocomplete="off" placeholder="Nom ou téléphone du client" aria-label="Rechercher un client" aria-controls="cpkList-${k}" role="combobox" aria-expanded="true"></label>
        <ul class="cpk-list" id="cpkList-${k}" role="listbox" aria-label="Clients enregistrés"></ul></div>
      </div>
      <div class="cpk-pane" data-pane="new" hidden><div class="cpk-grid">
        <label class="field">Nom complet<input class="cpk-name" maxlength="120" autocomplete="off" placeholder="Prénom et nom"></label>
        <label class="field">Téléphone<input class="cpk-tel" type="tel" inputmode="tel" maxlength="30" autocomplete="off" placeholder="06 900 70 22"></label>
        <label class="field">Adresse ou quartier<input class="cpk-addr" maxlength="300" autocomplete="off" placeholder="Quartier, rue, repère"></label>
        <label class="field">Adresse électronique<input class="cpk-mail" type="email" inputmode="email" maxlength="160" autocomplete="off" placeholder="Facultatif"></label></div>
        <p class="cpk-dup" hidden></p></div>
      <input type="hidden" name="customer_id" value=""><p class="cp-hint cpk-hint" aria-live="polite"></p></div>`;
  }

  /* deps : { sb, isNetworkError, queueOfflineCustomer, readOffline, writeOffline } */
  function bind(root, customers, { source = 'Nouvelle vente', deps = {} } = {}) {
    const box = root.querySelector('.cpk'); const $ = s => box.querySelector(s);
    const hidden = $('input[name="customer_id"]'), hint = $('.cpk-hint'), list = $('.cpk-list'), q = $('.cpk-q'), chosenBox = $('.cpk-chosen'), find = $('.cpk-find');
    const F = { name: $('.cpk-name'), tel: $('.cpk-tel'), addr: $('.cpk-addr'), mail: $('.cpk-mail') }; const dup = $('.cpk-dup');
    const all = customers; let mode = 'list', chosen = null, pending = null, active = -1, shown = [];
    const setHidden = id => { if (hidden.value !== (id || '')) { hidden.value = id || ''; hidden.dispatchEvent(new Event('change', { bubbles: true })); } };
    const sub = c => [c.phone, c.address].filter(Boolean).map(x => esc(clean(x, 60))).join(', ');
    const search = () => {
      const t = norm(q.value), d = q.value.replace(/\D/g, '');
      shown = all.filter(c => !t || norm(c.full_name).includes(t) || norm(c.company_name).includes(t) || (d.length >= 3 && telKey(c.phone).includes(d.slice(-9))));
      const total = shown.length; shown = shown.slice(0, 40); active = Math.min(active, shown.length - 1);
      list.innerHTML = shown.length ? shown.map((c, i) => `<li role="option" id="cpkO-${i}" data-i="${i}" aria-selected="${i === active}" class="${i === active ? 'on' : ''}"><span class="cpk-ava">${esc(initials(c.full_name))}</span><span class="cpk-txt"><b>${esc(c.full_name)}</b><small>${sub(c) || 'Sans téléphone'}</small></span></li>`).join('')
        + (total > shown.length ? `<li class="cpk-more" aria-disabled="true">${total - shown.length} autres clients : précisez la recherche</li>` : '')
        : `<li class="cpk-empty" aria-disabled="true">${all.length ? 'Aucun client trouvé.' : 'Aucun client enregistré pour le moment.'} <button type="button" class="link-btn" data-go-new>Ajouter ce client</button></li>`;
      list.querySelectorAll('li[data-i]').forEach(li => li.onclick = () => choose(shown[Number(li.dataset.i)]));
      list.querySelector('[data-go-new]')?.addEventListener('click', () => { setMode('new'); if (!/\d{3}/.test(q.value)) F.name.value = clean(q.value); else F.tel.value = q.value.trim(); paint(); F.name.focus(); });
    };
    const choose = c => { chosen = c; q.value = ''; paint(); };
    const setMode = m => { mode = m; box.querySelectorAll('[data-mode]').forEach(b => { const on = b.dataset.mode === m; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }); box.querySelectorAll('[data-pane]').forEach(p => p.hidden = p.dataset.pane !== m); paint(); };
    const resolve = () => {
      if (mode === 'list') return chosen ? { kind: 'existing', customer: chosen } : { kind: 'none' };
      const name = clean(F.name.value); const k = telKey(F.tel.value);
      if (!name && !k) return { kind: 'none' };
      if (k.length >= 6) { const same = all.find(c => telKey(c.phone) === k); if (same) return { kind: 'existing', customer: same, byPhone: true, name }; }
      if (!name) return { kind: 'incomplete', why: 'Indiquez le nom du nouveau client.' };
      if (k && k.length < 6) return { kind: 'incomplete', why: 'Numéro de téléphone trop court.' };
      if (!mailOk(clean(F.mail.value, 160))) return { kind: 'incomplete', why: 'Adresse électronique invalide.' };
      const homonyms = all.filter(c => norm(c.full_name) === norm(name));
      if (homonyms.length && !k) return { kind: 'ambiguous', name, count: homonyms.length, customer: homonyms[0] };
      return { kind: 'new', name, phone: clean(F.tel.value, 30) || null, address: clean(F.addr.value, 300) || null, email: clean(F.mail.value, 160).toLowerCase() || null };
    };
    function paint() {
      const r = resolve();
      chosenBox.hidden = !(mode === 'list' && chosen); find.hidden = mode === 'list' && !!chosen;
      if (mode === 'list' && chosen) chosenBox.innerHTML = `<span class="cpk-ava lg">${esc(initials(chosen.full_name))}</span><span class="cpk-txt"><b>${esc(chosen.full_name)}</b><small>${sub(chosen) || 'Sans téléphone'}</small></span><button type="button" class="btn light sm" data-change>Changer</button>`;
      chosenBox.querySelector('[data-change]')?.addEventListener('click', () => { chosen = null; paint(); search(); q.focus(); });
      dup.hidden = !(mode === 'new' && (r.byPhone || r.kind === 'ambiguous'));
      if (r.byPhone) dup.innerHTML = `<i class="fa-solid fa-circle-info" aria-hidden="true"></i> Ce numéro est déjà celui de <b>${esc(r.customer.full_name)}</b> : sa fiche sera utilisée, sans doublon. <button type="button" class="link-btn" data-use>Voir sa fiche</button>`;
      else if (r.kind === 'ambiguous') dup.innerHTML = `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> Un client s’appelle déjà <b>${esc(r.name)}</b>. Choisissez le dans la liste, ou ajoutez le téléphone de ce nouveau client. <button type="button" class="link-btn" data-use>Choisir ce client</button>`;
      dup.querySelector('[data-use]')?.addEventListener('click', () => { const c = r.customer; F.name.value = F.tel.value = F.addr.value = F.mail.value = ''; setMode('list'); choose(c); });
      hint.className = 'cp-hint cpk-hint' + (r.kind === 'new' ? ' new' : r.kind === 'existing' ? ' ok' : r.kind === 'none' ? '' : ' warn');
      hint.innerHTML = r.kind === 'none' ? '<i class="fa-solid fa-person-walking" aria-hidden="true"></i> Aucun client choisi : vente enregistrée comme client de passage.'
        : r.kind === 'new' ? '<i class="fa-solid fa-user-plus" aria-hidden="true"></i> Nouveau client : sa fiche sera enregistrée avec la vente.'
        : r.kind === 'existing' ? `<i class="fa-solid fa-user-check" aria-hidden="true"></i> Client enregistré : ${esc(r.customer.full_name)}`
        : r.kind === 'incomplete' ? `<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> ${esc(r.why)}` : '';
      setHidden(r.kind === 'existing' ? r.customer.id : '');
    }
    box.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    q.addEventListener('input', () => { active = -1; search(); });
    q.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!shown.length) return; active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; search(); list.querySelector('li.on')?.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', 'cpkO-' + active); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const c = shown[active >= 0 ? active : 0]; if (c && (active >= 0 || shown.length === 1)) choose(c); }
    });
    Object.values(F).forEach(i => i.addEventListener('input', paint));
    search(); paint();

    /* Enregistrement : renvoie { id, customer, created, queued }. id null = client de passage. */
    const ensure = async ({ address = null } = {}) => {
      const r = resolve();
      if (r.kind === 'none') return { id: null, customer: null };
      if (r.kind === 'existing') return { id: r.customer.id, customer: r.customer, queued: !!r.customer._offline };
      if (r.kind === 'incomplete') throw new Error(r.why);
      if (r.kind === 'ambiguous') throw new Error(`Un client s’appelle déjà « ${r.name} » : choisissez le dans la liste, ou ajoutez le téléphone du nouveau client.`);
      if (pending) return pending;
      pending = (async () => {
        const id = crypto.randomUUID(); const addr = r.address || clean(address, 300) || null; const now = new Date().toISOString();
        let c = null, queued = !navigator.onLine, created = true;
        if (!queued && deps.sb) {
          const res = await deps.sb.rpc('save_sale_customer', { p_name: r.name, p_phone: r.phone, p_address: addr, p_email: r.email, p_id: id, p_source: source });
          if (res.error && (res.error.code === 'PGRST202' || /save_sale_customer/.test(res.error.message || ''))) {
            /* Base pas encore en V74 : création directe, comme avant */
            const rec = { id, full_name: r.name, phone: r.phone, address: addr, email: r.email, notes: `Client ajouté depuis « ${source} » le ${new Date().toLocaleDateString('fr-FR')}.`, created_at: now, updated_at: now };
            const ins = await deps.sb.from('customers').insert(rec);
            if (ins.error && !deps.isNetworkError?.(ins.error)) throw new Error('Nouveau client non enregistré : ' + ins.error.message);
            if (ins.error) queued = true; else c = { id, full_name: rec.full_name, phone: rec.phone, address: rec.address, email: rec.email };
          } else if (res.error) {
            if (!deps.isNetworkError?.(res.error)) throw new Error('Nouveau client non enregistré : ' + res.error.message);
            queued = true;
          } else { const d = res.data || {}; created = !d.existing; c = { id: d.id, full_name: d.full_name, phone: d.phone || null, address: d.address || null, email: d.email || null }; }
        }
        if (queued) {
          const rec = { id, full_name: r.name, phone: r.phone, address: addr, email: r.email, notes: `Client ajouté depuis « ${source} » le ${new Date().toLocaleDateString('fr-FR')}.`, created_at: now, updated_at: now };
          await deps.queueOfflineCustomer?.(rec); c = { id, full_name: rec.full_name, phone: rec.phone, address: rec.address, email: rec.email, _offline: true };
        } else {
          const cached = deps.readOffline?.('sale:customers');
          if (Array.isArray(cached)) deps.writeOffline?.('sale:customers', [...cached.filter(x => x.id !== c.id), { id: c.id, full_name: c.full_name, address: c.address, phone: c.phone }]);
        }
        const known = all.find(x => x.id === c.id); if (known) Object.assign(known, c); else all.push(c);
        F.name.value = F.tel.value = F.addr.value = F.mail.value = ''; setMode('list'); choose(known || c);
        return { id: c.id, customer: known || c, created, queued };
      })();
      try { return await pending; } finally { pending = null; }
    };
    const reset = () => { chosen = null; q.value = ''; Object.values(F).forEach(i => i.value = ''); setMode('list'); search(); };
    return { resolve, paint, ensure, reset, input: q, setMode, choose };
  }
  window.MyraCustomerPicker = { html, bind, telKey };
})();
