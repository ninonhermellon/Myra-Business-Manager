/* LSM Business Manager V63, précommandes par fournée :
   - l'équipe planifie une fournée (date, produits, places au plus par produit, fin des réservations) ;
   - les clients réservent depuis la boutique (« Réserver sur la prochaine fournée ») ou par l'équipe ;
   - l'écran montre ce qui est réservé, ce qu'il reste, et prépare la production (lots planifiés) ;
   - « Fournée prête » passe les réservations confirmées en « prête » et prépare le message de chaque client
     (retrait : message « commande prête » habituel ; livraison : « précommande prête » avec le lien de suivi).
   Toutes les écritures passent par les fonctions de la base (migration myra_v64), qui contrôlent rôle et places. */
(() => {
  const X = window.MyraX, { EXT, A, esc, money, num, today, iso, addDays } = X;
  const MANAGE = ['owner', 'admin', 'manager', 'stock_manager'];
  const BOOK = ['owner', 'admin', 'manager', 'sales'];
  const role = () => A()?.state.profile?.role || '';
  const can = list => list.includes(role());
  const fday = d => d ? String(d).slice(0, 10).split('-').reverse().join('/') : 'Non renseignée';
  const fdt = d => d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  const qty = n => num(Number(n || 0));
  const ST = { open: ['Réservations ouvertes', 'ok'], closed: ['Réservations closes', 'warn'], ready: ['Prête', 'info'], cancelled: ['Annulée', 'neutral'] };
  const OST = { draft: 'À confirmer', confirmed: 'Confirmée', processing: 'En préparation', ready: 'Prête', out_for_delivery: 'En route', delivered: 'Livrée', converted: 'Facturée', cancelled: 'Annulée' };
  const ask = (msg, opts) => window.MyraUI ? window.MyraUI.confirm(msg, opts) : Promise.resolve(window.confirm(msg));

  X.menu('GESTION COMMERCIALE', [['preorders', 'Précommandes', 'fa-calendar-check']]);

  async function load(app, all) {
    const { data, error } = await app.sb.rpc('get_preorder_batches', { p_all: !!all });
    if (error) throw error;
    return data || [];
  }

  EXT.pages.preorders = {
    title: 'Précommandes',
    async render(host, app) {
      X.loading(host);
      const all = !!this._all; let batches;
      try { batches = await load(app, all); } catch (e) { return X.errorPanel(host, e); }
      const live = batches.filter(b => ['open', 'closed'].includes(b.status));
      const booked = live.reduce((n, b) => n + Number(b.orders_count || 0), 0);
      const units = live.reduce((n, b) => n + b.items.reduce((m, i) => m + Number(i.reserved || 0), 0), 0);
      const next = live.slice().sort((a, b) => String(a.ready_date).localeCompare(String(b.ready_date)))[0];
      host.innerHTML = '<div class="po-page">' + X.head('Précommandes', 'Planifiez une fournée, laissez les clients réserver en boutique ou par l’équipe, suivez les quantités et prévenez-les quand c’est prêt.',
          `<button type="button" class="btn light" id="poAll">${all ? 'Masquer les anciennes' : 'Voir les anciennes'}</button>${can(MANAGE) ? '<button type="button" class="btn primary" id="poNew"><i class="fa-solid fa-plus" aria-hidden="true"></i> Nouvelle fournée</button>' : ''}`)
        + X.kpis([['fa-calendar-check', 'Fournées en cours', String(live.length), next ? `Prochaine le ${fday(next.ready_date)}` : 'Aucune fournée planifiée', 'k-green'],
                  ['fa-clipboard-list', 'Réservations', String(booked), 'Commandes rattachées', 'k-blue'],
                  ['fa-jar', 'Quantités réservées', qty(units), 'Tous produits confondus', 'k-amber']])
        + (batches.length ? batches.map(b => card(b)).join('') : `<section class="card po-empty"><p><b>Aucune fournée pour l’instant.</b></p><p class="muted">${can(MANAGE) ? 'Créez la prochaine fournée : date, produits et nombre de places. Elle s’affiche dans la boutique tant que les réservations sont ouvertes.' : 'La direction ou la production crée les fournées.'}</p></section>`) + '</div>';
      const again = () => app.navigate('preorders', { silent: true });
      host.querySelector('#poAll').onclick = () => { this._all = !all; again(); };
      host.querySelector('#poNew')?.addEventListener('click', () => editor(app, null, again));
      /* écouteur posé sur le contenu de la page (renouvelé à chaque affichage), pas sur le conteneur commun */
      host.querySelector('.po-page').addEventListener('click', async e => {
        const btn = e.target.closest('button[data-act]'); if (!btn || btn.disabled) return;
        const b = batches.find(x => x.id === btn.closest('[data-batch]')?.dataset.batch); if (!b) return;
        const act = btn.dataset.act;
        if (act === 'edit') return editor(app, b, again);
        if (act === 'book') return book(app, b, again);
        if (act === 'attach') return attachExisting(app, b, again);
        if (act === 'plan') return plan(app, b);
        if (act === 'order') { const o = b.orders.find(x => x.id === btn.dataset.id); return o && orderBox(app, b, o, again); }
        if (act === 'close' || act === 'open' || act === 'cancel') {
          const txt = { close: 'Fermer les réservations ? La fournée disparaît de la boutique ; l’équipe peut encore ajouter des réservations.', open: 'Rouvrir les réservations ? La fournée réapparaît dans la boutique (si l’option est cochée).', cancel: 'Annuler cette fournée ? Elle n’a aucune réservation.' }[act];
          if (!await ask(txt)) return;
          btn.disabled = true;
          const { error } = await app.sb.rpc('set_preorder_batch_status', { p_id: b.id, p_status: act === 'close' ? 'closed' : act === 'open' ? 'open' : 'cancelled' });
          btn.disabled = false; if (error) return app.toast(X.explain(error), true);
          app.toast(act === 'close' ? 'Réservations fermées.' : act === 'open' ? 'Réservations rouvertes.' : 'Fournée annulée.'); return again();
        }
        if (act === 'ready') return ready(app, b, again);
      });
    }
  };

  function card(b) {
    const st = ST[b.status] || ST.open, liveB = ['open', 'closed'].includes(b.status);
    const drafts = (b.orders || []).filter(o => o.status === 'draft').length;
    const todo = (b.orders || []).filter(o => ['confirmed', 'processing'].includes(o.status)).length;
    const late = liveB && String(b.ready_date) <= today();
    const rows = b.items.map(i => {
      const rest = i.capacity == null ? null : Math.max(0, Number(i.capacity) - Number(i.reserved || 0));
      return `<tr><td data-role="title"><b>${esc(i.name)}</b>${i.unit ? ` <small class="muted">${esc(i.unit)}</small>` : ''}</td>
        <td data-label="Réservé"><b>${qty(i.reserved)}</b></td>
        <td data-label="Places">${i.capacity == null ? 'Sans limite' : qty(i.capacity)}</td>
        <td data-label="Reste">${rest == null ? 'Non limité' : rest === 0 ? '<span class="tone bad">Complet</span>' : qty(rest)}</td>
        <td data-label="En stock">${qty(i.stock)}</td></tr>`;
    });
    const orders = (b.orders || []);
    const showPeople = can(BOOK);
    return `<section class="card po-batch ${late ? 'is-due' : ''}" data-batch="${esc(b.id)}">
      <div class="po-head"><div><h3>${esc(b.title)}</h3>
        <p class="muted">Prête le <b>${fday(b.ready_date)}</b>${b.closes_at ? `, réservations jusqu’au ${esc(fdt(b.closes_at))}` : ''}${b.show_on_shop ? ', visible dans la boutique' : ', réservée à l’équipe'}</p></div>
        <span class="tone ${st[1]}">${st[0]}</span></div>
      ${b.notes ? `<p class="po-notes">${esc(b.notes)}</p>` : ''}
      ${late ? `<div class="po-due"><i class="fa-solid fa-bell" aria-hidden="true"></i> Fournée prévue ${String(b.ready_date) < today() ? 'le ' + fday(b.ready_date) : 'aujourd’hui'} : quand elle est prête, touchez « Fournée prête » pour prévenir les clients.</div>` : ''}
      ${drafts ? `<div class="po-warn"><i class="fa-solid fa-circle-exclamation" aria-hidden="true"></i> ${drafts} réservation${drafts > 1 ? 's' : ''} à confirmer dans Commandes (les commandes à confirmer ne passent pas « prêtes »).</div>` : ''}
      ${X.table(['Produit', 'Réservé', 'Places', 'Reste', 'En stock'], rows, 'Aucun produit.')}
      ${showPeople ? `<h4 class="po-sub">Réservations (${orders.length})</h4>${orders.length ? `<div class="po-orders">${orders.map(o => `<button type="button" class="po-order" data-act="order" data-id="${esc(o.id)}"><b>${esc(o.order_number)}</b><span>${esc(o.customer || 'Client')}</span><small>${o.items.map(i => esc(i.name) + ' x ' + qty(i.quantity)).join(', ')}</small><span class="tone ${o.status === 'draft' ? 'warn' : o.status === 'ready' ? 'info' : 'neutral'}">${esc(OST[o.status] || o.status)}</span>${o.source === 'web' ? '<small class="muted">Boutique</small>' : ''}</button>`).join('')}</div>` : '<p class="muted small">Aucune réservation pour l’instant.</p>'}`
        : `<p class="muted small">${Number(b.orders_count || 0)} réservation(s).</p>`}
      ${liveB ? `<div class="po-actions">
        ${can(BOOK) ? '<button type="button" class="btn light sm" data-act="book"><i class="fa-solid fa-plus" aria-hidden="true"></i> Nouvelle réservation</button><button type="button" class="btn light sm" data-act="attach"><i class="fa-solid fa-link" aria-hidden="true"></i> Rattacher une commande</button>' : ''}
        ${can(MANAGE) ? `<button type="button" class="btn light sm" data-act="plan"><i class="fa-solid fa-industry" aria-hidden="true"></i> Préparer la production</button>
          <button type="button" class="btn light sm" data-act="edit"><i class="fa-solid fa-pen" aria-hidden="true"></i> Modifier</button>
          ${b.status === 'open' ? '<button type="button" class="btn light sm" data-act="close">Fermer les réservations</button>' : '<button type="button" class="btn light sm" data-act="open">Rouvrir les réservations</button>'}
          ${!Number(b.orders_count) ? '<button type="button" class="btn danger-outline sm" data-act="cancel">Annuler la fournée</button>' : ''}
          <button type="button" class="btn primary sm" data-act="ready" ${todo ? '' : 'title="Aucune réservation confirmée"'}><i class="fa-solid fa-bell" aria-hidden="true"></i> Fournée prête</button>` : ''}
      </div>` : b.ready_at ? `<p class="muted small">Marquée prête le ${esc(fdt(b.ready_at))}.</p>` : ''}
    </section>`;
  }

  /* ---------- Créer / modifier une fournée ---------- */
  async function editor(app, b, done) {
    const { data: prods, error } = await app.fetchAll(() => app.sb.from('products').select('id,name,unit,sale_price,is_active').eq('is_active', true).order('name'));
    if (error) return app.toast(X.explain(error), true);
    const items = new Map((b?.items || []).map(i => [i.product_id, i]));
    const def = iso(addDays(new Date(), 3));
    const closes = b?.closes_at ? new Date(new Date(b.closes_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
    const m = X.modal(b ? 'Modifier la fournée' : 'Nouvelle fournée', `<div class="form-grid">
        <label class="field">Nom de la fournée<input name="title" required minlength="2" maxlength="120" value="${esc(b?.title || '')}" placeholder="Ex. Fournée du samedi"></label>
        <label class="field">Prête le<input name="ready_date" type="date" required min="${b ? '' : today()}" value="${esc(b?.ready_date || def)}"></label>
        <label class="field">Fin des réservations (facultatif)<input name="closes_at" type="datetime-local" value="${esc(closes)}"></label>
        <label class="field check-field"><input name="show" type="checkbox" ${!b || b.show_on_shop ? 'checked' : ''}> Proposer la réservation dans la boutique</label></div>
      <label class="field">Note pour l’équipe et les clients (facultatif)<textarea name="notes" rows="2" maxlength="1000">${esc(b?.notes || '')}</textarea></label>
      <h4 class="po-sub">Produits de la fournée</h4><p class="muted small">Cochez les produits et indiquez, si besoin, le nombre de places (pots) au plus. Laissez vide pour ne pas limiter.</p>
      <div class="po-pick">${(prods || []).map(p => { const it = items.get(p.id); return `<div class="po-pick-row"><label><input type="checkbox" name="p_${esc(p.id)}" ${it ? 'checked' : ''} ${it && Number(it.reserved) > 0 ? 'data-locked="1"' : ''}> <span>${esc(p.name)} <small class="muted">${money(p.sale_price)}${p.unit ? ', ' + esc(p.unit) : ''}</small></span></label>
          <input type="number" name="c_${esc(p.id)}" min="1" step="1" placeholder="Sans limite" aria-label="Places au plus pour ${esc(p.name)}" value="${it?.capacity != null ? Number(it.capacity) : ''}">${it && Number(it.reserved) > 0 ? `<small class="muted">${qty(it.reserved)} réservé(s)</small>` : ''}</div>`; }).join('') || '<p class="muted">Aucun produit actif dans le catalogue.</p>'}</div>`,
      `<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary">${b ? 'Enregistrer' : 'Créer la fournée'}</button>`, { form: true, wide: true });
    const f = m.el;
    f.querySelectorAll('input[data-locked]').forEach(c => c.addEventListener('change', () => { if (!c.checked) { c.checked = true; app.toast('Ce produit a déjà des réservations : il reste dans la fournée.', true); } }));
    f.addEventListener('submit', async e => {
      e.preventDefault(); const el = f.elements;
      const picked = (prods || []).filter(p => el['p_' + p.id]?.checked).map(p => ({ product_id: p.id, capacity: el['c_' + p.id].value ? Number(el['c_' + p.id].value) : null }));
      if (!picked.length) return app.toast('Cochez au moins un produit.', true);
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      const { error: er } = await app.sb.rpc('save_preorder_batch', { p_id: b?.id || null, p_title: el.title.value.trim(), p_ready_date: el.ready_date.value,
        p_closes_at: el.closes_at.value ? new Date(el.closes_at.value).toISOString() : null, p_show: el.show.checked, p_notes: el.notes.value.trim() || null, p_items: picked });
      btn.disabled = false; if (er) return app.toast(X.explain(er), true);
      m.close(); app.toast(b ? 'Fournée enregistrée.' : 'Fournée créée.' + (el.show.checked ? ' Elle est proposée dans la boutique.' : '')); done?.();
    });
  }

  /* ---------- Réservation par l'équipe : nouvelle commande rattachée à la fournée ---------- */
  function book(app, b, done) {
    if (!navigator.onLine) return app.toast('Les réservations se font en ligne : les places sont vérifiées par la base.', true);
    app.openOrderWorkflow({ title: 'Réservation : ' + b.title, date: b.ready_date + 'T12:00', productIds: b.items.map(i => i.product_id),
      onDone: async created => {
        if (!created) { app.toast('Commande gardée sur l’appareil : rattachez-la à la fournée une fois envoyée.', true); return done?.(); }
        const { error } = await app.sb.rpc('attach_order_to_preorder', { p_order: created.id, p_batch: b.id });
        if (error) app.toast('Commande ' + created.order_number + ' enregistrée mais pas rattachée : ' + X.explain(error), true);
        else app.toast('Réservation ' + created.order_number + ' rattachée à « ' + b.title + ' ». Pensez à la confirmer dans Commandes.');
        done?.();
      } });
  }

  /* ---------- Rattacher une commande existante ---------- */
  async function attachExisting(app, b, done) {
    const { data, error } = await app.sb.from('customer_orders').select('id,order_number,status,total,requested_delivery_at,customers(full_name)')
      .is('preorder_batch_id', null).in('status', ['draft', 'confirmed', 'processing']).order('created_at', { ascending: false }).limit(100);
    if (error) return app.toast(X.explain(error), true);
    if (!data?.length) return app.toast('Aucune commande en cours à rattacher.', true);
    const m = X.modal('Rattacher une commande', `<p class="muted">La commande doit contenir uniquement des produits de « ${esc(b.title)} ». Les places restantes sont vérifiées.</p>
      <label class="field">Commande<select name="o" required><option value="">Choisir…</option>${data.map(o => `<option value="${esc(o.id)}">${esc(o.order_number)}, ${esc(o.customers?.full_name || 'Client')}, ${money(o.total)}</option>`).join('')}</select></label>
      <p class="muted small">La date souhaitée de la commande devient celle de la fournée (${fday(b.ready_date)}).</p>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary">Rattacher</button>', { form: true });
    m.el.addEventListener('submit', async e => {
      e.preventDefault(); const id = m.el.elements.o.value; if (!id) return;
      const { error: er } = await app.sb.rpc('attach_order_to_preorder', { p_order: id, p_batch: b.id });
      if (er) return app.toast(X.explain(er), true);
      m.close(); app.toast('Commande rattachée à la fournée.'); done?.();
    });
  }

  /* ---------- Une réservation : détail rapide ---------- */
  function orderBox(app, b, o, done) {
    const wa = o.phone ? X.waNumber(o.phone) : '';
    const m = X.modal('Réservation ' + o.order_number, `<div class="kv-grid">
        <div class="kv"><span>Client</span><b>${esc(o.customer || 'Non renseigné')}</b></div><div class="kv"><span>Téléphone</span><b>${esc(o.phone || 'Non renseigné')}</b></div>
        <div class="kv"><span>Statut</span><b>${esc(OST[o.status] || o.status)}</b></div><div class="kv"><span>Total</span><b>${money(o.total)}</b></div>
        <div class="kv"><span>Mode</span><b>${o.fulfillment === 'pickup' ? 'Retrait' : 'Livraison'}</b></div><div class="kv"><span>Provenance</span><b>${o.source === 'web' ? 'Boutique en ligne' : 'Équipe'}</b></div></div>
      <ul class="po-lines">${o.items.map(i => `<li>${esc(i.name)} <b>x ${qty(i.quantity)}</b></li>`).join('')}</ul>
      <p class="muted small">Pour confirmer, encaisser ou changer le statut, ouvrez l’écran Commandes.</p>`,
      `<button type="button" class="btn light" id="poDetach">Retirer de la fournée</button>${wa ? `<a class="btn light" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i> WhatsApp</a>` : ''}<button type="button" class="btn primary" id="poGo">Ouvrir Commandes</button>`);
    m.el.querySelector('#poGo').onclick = () => { m.close(); app.navigate('commandes'); };
    m.el.querySelector('#poDetach').onclick = async () => {
      if (!await ask('Retirer la commande ' + o.order_number + ' de la fournée ? La commande elle-même est gardée.')) return;
      const { error } = await app.sb.rpc('attach_order_to_preorder', { p_order: o.id, p_batch: null });
      if (error) return app.toast(X.explain(error), true);
      m.close(); app.toast('Commande retirée de la fournée.'); done?.();
    };
  }

  /* ---------- Production : lots planifiés à partir des quantités réservées ---------- */
  function plan(app, b) {
    const day = String(b.ready_date) > today() ? iso(addDays(new Date(b.ready_date + 'T12:00:00'), -1)) : today();
    const m = X.modal('Préparer la production', `<p class="muted">Un lot « planifié » est créé par produit dans Production, avec la recette active. La quantité produite se renseigne ensuite avec « Terminer ».</p>
      <label class="field">Date de production<input name="d" type="date" required value="${esc(day < today() ? today() : day)}"></label>
      <div class="po-pick">${b.items.map(i => `<div class="po-pick-row"><span>${esc(i.name)} <small class="muted">${qty(i.reserved)} réservé(s), ${qty(i.stock)} en stock</small></span>
        <input type="number" name="q_${esc(i.product_id)}" min="0" step="1" value="${Math.max(0, Math.ceil(Number(i.reserved || 0)))}" aria-label="Quantité à produire pour ${esc(i.name)}"></div>`).join('')}</div>`,
      '<button type="button" class="btn light" data-close>Annuler</button><button type="submit" class="btn primary">Créer les lots</button>', { form: true });
    m.el.addEventListener('submit', async e => {
      e.preventDefault(); const el = m.el.elements;
      const items = b.items.map(i => ({ product_id: i.product_id, quantity: Number(el['q_' + i.product_id].value || 0), date: el.d.value })).filter(x => x.quantity > 0);
      if (!items.length) return app.toast('Indiquez au moins une quantité.', true);
      const { data: n, error } = await app.sb.rpc('create_production_batches', { p_items: items });
      if (error) return app.toast(X.explain(error), true);
      m.close(); app.toast(`${n} lot${n > 1 ? 's' : ''} planifié${n > 1 ? 's' : ''} dans Production.`);
    });
  }

  /* ---------- Fournée prête : prévenir les clients ---------- */
  async function ready(app, b, done) {
    const todo = (b.orders || []).filter(o => ['confirmed', 'processing'].includes(o.status)).length;
    const drafts = (b.orders || []).filter(o => o.status === 'draft').length;
    const msg = `Marquer « ${b.title} » comme prête ? ${todo} réservation${todo > 1 ? 's' : ''} confirmée${todo > 1 ? 's' : ''} passe${todo > 1 ? 'nt' : ''} « prête » et chaque client reçoit son message (dans « Messages automatiques »).${drafts ? ` ${drafts} réservation${drafts > 1 ? 's' : ''} à confirmer ne ${drafts > 1 ? 'sont' : 'est'} pas concernée${drafts > 1 ? 's' : ''}.` : ''} La fournée sera terminée.`;
    if (!await ask(msg, { title: 'Fournée prête', confirmText: 'Oui, prévenir les clients' })) return;
    const { data, error } = await app.sb.rpc('mark_preorder_batch_ready', { p_batch: b.id });
    if (error) return app.toast(X.explain(error), true);
    app.toast(`${data.ready} réservation${data.ready > 1 ? 's' : ''} prête${data.ready > 1 ? 's' : ''}, ${data.messages} message${data.messages > 1 ? 's' : ''} préparé${data.messages > 1 ? 's' : ''}.${data.drafts ? ` ${data.drafts} à confirmer restent dans Commandes.` : ''}`);
    done?.();
  }

  /* ---------- Fiche d'une commande : fournée rattachée ou à rattacher ---------- */
  X.on('orderDetail', async (o, body, close) => {
    if (!body || !can(BOOK) || !navigator.onLine) return;
    if (!o.preorder_batch_id && ['cancelled', 'delivered', 'converted'].includes(o.status)) return;
    let batches; try { batches = await load(A(), false); } catch (_) { return; }
    if (!body.isConnected) return;
    const mine = o.preorder_batch_id ? batches.find(b => b.id === o.preorder_batch_id) : null;
    const open = batches.filter(b => ['open', 'closed'].includes(b.status));
    if (!mine && !open.length) return;
    const box = document.createElement('div'); box.className = 'po-od';
    box.innerHTML = mine ? `<i class="fa-solid fa-calendar-check" aria-hidden="true"></i> <span>Précommande : <b>${esc(mine.title)}</b>, prête le ${fday(mine.ready_date)}</span>`
      : `<label class="field">Réserver sur une fournée<select><option value="">Choisir une fournée…</option>${open.map(b => `<option value="${esc(b.id)}">${esc(b.title)}, prête le ${fday(b.ready_date)}</option>`).join('')}</select></label><button type="button" class="btn light sm">Rattacher</button>`;
    body.append(box);
    box.querySelector('button')?.addEventListener('click', async () => {
      const id = box.querySelector('select').value; if (!id) return A().toast('Choisissez une fournée.', true);
      const { error } = await A().sb.rpc('attach_order_to_preorder', { p_order: o.id, p_batch: id });
      if (error) return A().toast(X.explain(error), true);
      close?.(); A().toast('Commande rattachée à la fournée.');
    });
  });

  /* ---------- Tableau de bord : fournée du jour ---------- */
  X.on('dashboard', async slot => {
    const app = A(); if (!slot || !can(MANAGE.concat(BOOK)) || !app.canSee('preorders') || !navigator.onLine) return;
    try {
      const due = (await load(app, false)).filter(b => ['open', 'closed'].includes(b.status) && String(b.ready_date) <= today());
      if (!due.length) return;
      const b = due[0], n = due.reduce((s, x) => s + Number(x.orders_count || 0), 0);
      const el = document.createElement('button'); el.type = 'button'; el.className = 'ext-alert info';
      el.innerHTML = `<i class="fa-solid fa-calendar-check" aria-hidden="true"></i><span><b>Fournée « ${esc(b.title)} » prévue ${String(b.ready_date) < today() ? 'le ' + fday(b.ready_date) : 'aujourd’hui'}</b><small>${n} réservation${n > 1 ? 's' : ''}. Quand elle est prête, prévenez les clients en un toucher.</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true"></i>`;
      el.onclick = () => app.navigate('preorders'); slot.append(el);
    } catch (_) {}
  });
})();
